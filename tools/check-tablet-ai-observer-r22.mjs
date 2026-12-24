#!/usr/bin/env node
/**
 * 门禁 R22-7（2026-12-18 tablet AI 声明垫片观察器性能）：
 *
 * tablet 壳的 `AI_DISCLOSURE_SHIM_JS` 与 entry/phone（R22-6）对齐：
 * 1. 保留 1s 兜底 interval 与 visibilitychange 暂停/恢复契约，补齐 150ms 最小间隔合并
 *    （lastPlaceAt/pending），不再用旧的 setTimeout(..., 0) 每批变更都重排。
 * 2. MutationObserver 仍监听整文档的 data-* / role / hidden / inert / aria-* 与 childList 结构变更，
 *    但会话正文子树内（且不在弹窗/浮层内）的 class/style 抖动在 schedule(records) 里被忽略。
 * 3. place() 只扫描会话正文 host 内的 `[data-turn-tail]`；同拍缓存 getComputedStyle / getBoundingClientRect /
 *    visible 结论；visible() 先读廉价属性（isConnected/hidden/inert/aria-hidden），再用
 *    getClientRects().length 快速否决；占位节点不重复 append、重复 key 不留空占位。
 * 4. 保留 tablet 原有 AI 声明契约（11px/opacity:0.62 样式、role=note/aria-label、refresh 接口、
 *    resize/pagehide/pageshow/unload 生命周期）。
 *
 * 用法：node tools/check-tablet-ai-observer-r22.mjs [--self-test]
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SHELL = 'tablet/src/main/ets/pages/WebApp.ets'
const MARK = 'const AI_DISCLOSURE_SHIM_JS: string = `'

export function extract(src) {
  const start = src.indexOf(MARK)
  if (start < 0) return ''
  const from = start + MARK.length
  let end = from
  while (end < src.length) {
    if (src[end] === '\\') { end += 2; continue }
    if (src[end] === '`') break
    end++
  }
  if (end >= src.length) return ''
  const raw = src.slice(from, end)
  if (raw.includes('${')) return ''
  return runInNewContext('`' + raw + '`')
}

function slice(text, start, ends) {
  const from = text.indexOf(start)
  if (from < 0) return undefined
  let to = text.length
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length)
    if (at >= 0 && at < to) to = at
  }
  return text.slice(from, to)
}

export function staticProblems(code, shell = 'tablet') {
  const problems = []
  const need = (cond, msg) => { if (!cond) problems.push(`✗ ${shell}：${msg}`) }

  need(code.length > 0, 'AI_DISCLOSURE_SHIM_JS 缺失或未闭合（含模板插值）')
  if (!code.length) return problems

  // 1. 节流 / 兜底
  need(code.includes('var TICK_MS = 1000;') && /setInterval\(schedule, TICK_MS\)/.test(code),
    '缺少 1s 兜底 interval（TICK_MS=1000 + setInterval(schedule, TICK_MS)）')
  need(code.includes('var MIN_GAP_MS = 150;') && code.includes('var lastPlaceAt = 0;'),
    '缺少 150ms 最小间隔合并常量（MIN_GAP_MS=150 / lastPlaceAt）')
  need(code.includes("if (stopped || document.visibilityState === 'hidden' || pending !== 0) { return; }"),
    'schedule 缺少 stopped/hidden/pending 早退')
  need(code.includes('var wait = MIN_GAP_MS - (Date.now() - lastPlaceAt);') &&
    code.includes('if (wait < 0) { wait = 0; }') &&
    code.includes('pending = setTimeout(function () { pending = 0; tick(); }, wait);'),
  '缺少 mutation 最小间隔合并（wait = MIN_GAP_MS - (Date.now() - lastPlaceAt)）')
  need(!code.includes('pending = setTimeout(function () { pending = 0; tick(); }, 0);'),
    'schedule 仍为旧 setTimeout(..., 0)（无 150ms 合并）')
  need(code.includes('var pending = 0;'), '缺少 pending 合并槽')

  // 2. 观察器配置：结构 + 语义属性保留
  need(code.includes('new MutationObserver(schedule)'), '观察器回调必须直接为 schedule（接收 records）')
  need(/subtree:\s*true/.test(code) && /childList:\s*true/.test(code) && /attributes:\s*true/.test(code),
    '观察器必须保留 subtree/childList/attributes')
  const filterMatch = code.match(/attributeFilter:\s*\[([\s\S]*?)\]\s*\}\);/)
  need(Boolean(filterMatch), '缺少 observer.observe 的 attributeFilter')
  if (filterMatch) {
    const filter = filterMatch[1]
    const required = ['data-conversation-session', 'data-content-phase', 'data-phase', 'data-conversation-content',
      'data-conversation-scroll', 'data-conversation-header-leading', 'data-rightbar-col', 'data-slot',
      'data-global-panel', 'data-shell-overlay', 'data-sidebar-mask', 'data-dshm-panel', 'role',
      'data-turn-tail', 'data-chat-node-key', 'data-chat-flow-kind', 'data-chat-turn', 'data-actions-reveal',
      'aria-modal', 'data-shortcut-modal', 'hidden', 'inert', 'aria-hidden', 'class', 'style']
    const missing = required.filter((name) => !filter.includes(`'${name}'`))
    need(missing.length === 0, 'attributeFilter 丢失必需属性：' + missing.join(', '))
  }

  // 3. record 过滤：会话正文内的 class/style 不 schedule，弹窗/浮层仍 schedule
  need(code.includes('function ignoreRecord(rec)'), '缺少 ignoreRecord(rec) 过滤函数')
  const ignore = slice(code, 'function ignoreRecord(rec) {', ['\n  function schedule(']) || ''
  need(ignore.includes("rec.type !== 'attributes'"), 'ignoreRecord 必须放行 childList 等非属性变更')
  need(ignore.includes("name !== 'class' && name !== 'style'"), 'ignoreRecord 必须只针对 class/style')
  need(ignore.includes("typeof target.closest !== 'function'"), 'ignoreRecord 需防御非元素 target')
  need(ignore.includes("target.closest('[data-conversation-content]') !== null"),
    'ignoreRecord 未限定在 [data-conversation-content] 子树内')
  need(ignore.includes("target.closest('[data-shortcut-modal],[role=\"dialog\"],[aria-modal=\"true\"],[data-global-panel]') === null"),
    'ignoreRecord 未排除弹窗/浮层（dialog/global-panel 的 class/style 仍需 schedule）')
  need(code.includes('function schedule(records)'), 'schedule 未接收 records（旧全量 schedule）')
  need(code.includes("typeof records.length === 'number'") &&
    code.includes('if (!ignoreRecord(records[ri])) { relevant = true; break; }') &&
    code.includes('if (!relevant) { return; }'),
  'schedule 未逐条过滤 records（旧 class/style 全量 schedule）')

  // 4. 同拍缓存 + 廉价属性 / 快速否决
  for (const name of ['styleCache', 'rectCache', 'visibleCache']) {
    need(code.includes(`var ${name} = null;`), `缺少 ${name} 声明`)
    need(code.includes(`${name} = new Map();`), `tick 未在每拍建立 ${name}`)
    need((code.match(new RegExp(`${name} = null;`, 'g')) || []).length >= 2, `tick 未在拍末释放 ${name}`)
  }
  need(code.includes('styleCache.get(q)') && code.includes('styleCache.set(q, cs)') &&
    code.includes('getComputedStyle(q)'), 'computed style 未走同拍缓存')
  need(code.includes('rectCache.get(el)') && code.includes('rectCache.set(el, r)') &&
    code.includes('el.getBoundingClientRect()'), 'getBoundingClientRect 未走同拍缓存')
  need(code.includes('visibleCache.get(el)') && code.includes('visibleCache.set(el, ok)'),
    'visible() 结论未在同拍缓存（visibleCache）')
  need(code.includes("typeof el.getClientRects === 'function' && el.getClientRects().length === 0"),
    'visible() 缺少 getClientRects().length 快速否决（带 typeof 防御）')

  const visibleFn = slice(code, 'function visible(el) {', ['\n  function mainHost()']) || ''
  need(visibleFn.length > 0, '找不到 visible(el)')
  const attrAt = visibleFn.indexOf("hasAttribute('hidden')")
  const inertAt = visibleFn.indexOf("hasAttribute('inert')")
  const ariaAt = visibleFn.indexOf("getAttribute('aria-hidden') === 'true'")
  const connectedAt = visibleFn.indexOf('el.isConnected')
  const clientAt = visibleFn.indexOf('getClientRects()')
  const styleAt = visibleFn.indexOf('getComputedStyle(')
  const rectAt = visibleFn.indexOf('getBoundingClientRect()')
  need(connectedAt >= 0 && attrAt >= 0 && inertAt >= 0 && ariaAt >= 0,
    'visible() 缺少廉价属性读取（isConnected/hidden/inert/aria-hidden）')
  need(attrAt >= 0 && attrAt < styleAt && attrAt < rectAt && attrAt < clientAt,
    'visible() 未先读 hidden 属性（先于样式/几何）')
  need(connectedAt >= 0 && connectedAt < styleAt && connectedAt < rectAt,
    'visible() 未先读 isConnected（先于样式/几何）')

  // 5. 只扫 host 内 tail；不重复 append；重复 key 不留空占位
  const placeFn = slice(code, 'function place() {', ['\n  function tick()']) || ''
  need(placeFn.includes("host.querySelectorAll('[data-turn-tail]')"), 'place() 未限定只扫会话 host 内 tail')
  need(!placeFn.includes("document.querySelectorAll('[data-turn-tail]')"), 'place() 仍全文档 querySelectorAll([data-turn-tail])')
  need(placeFn.includes('if (wanted.has(key)) { wanted.set(key, null); } else { wanted.set(key, tail); }'),
    '重复 tail key 未置空（会留下无效/重复占位）')
  need(placeFn.includes('if (tail === null) { return; }'), '重复 key 未跳过占位')
  need(placeFn.includes('if (el.parentNode !== tail || el.nextElementSibling !== null) { tail.appendChild(el); }'),
    '占位节点缺少 parent/nextSibling 检查（会重复布局/搬动节点）')
  need(!placeFn.includes('tail.appendChild(ensure('), '占位节点仍无条件 appendChild(ensure(...))')
  need(placeFn.includes('if (inSidePanel(tail) || !visible(tail)) { continue; }'),
    'place() 未跳过侧栏/不可见 tail')

  // 6. 保留 tablet 原有 AI 声明契约（样式/可访问性/接口/生命周期）
  need(code.includes("found.style.cssText = 'display:block;flex:none;font-size:11px;line-height:16px;opacity:0.62;margin-top:-12px;pointer-events:none;user-select:none';"),
    'tablet 原有 11px/opacity:0.62 声明样式契约被改动')
  need(code.includes("found.setAttribute('role', 'note');") && code.includes("found.setAttribute('aria-label', TEXT);"),
    '缺少 role=note/aria-label 可访问性契约')
  need(code.includes('globalThis.__DSHM_AI_DISCLOSURE__ = { refresh: tick };'), 'refresh 接口或安装标记丢失')
  need(code.includes("document.addEventListener('visibilitychange', visibility);") &&
    code.includes("window.addEventListener('resize', schedule);") &&
    code.includes("window.addEventListener('pagehide', pause);") &&
    code.includes("window.addEventListener('pageshow', resume);") &&
    code.includes("window.addEventListener('unload', unload);"),
  'tablet 生命周期监听（visibilitychange/resize/pagehide/pageshow/unload）不完整')

  return problems
}

// ---------- 行为夹具：最小 DOM + 可计数样式/几何 + 可控时钟 ----------
function fixture(code, withFactory = true) {
  const stats = {
    style: new Map(), rect: new Map(), clients: new Map(),
    styleCalls: 0, rectCalls: 0, clientCalls: 0,
  }
  const observers = new Set(), timeouts = new Map(), intervals = new Map()
  let serial = 0, now = 1000
  function notify(target, attr = null) {
    for (const o of observers) {
      if (o.root && o.root.contains(target)) {
        if (attr === null) o.records.push({ type: 'childList', target })
        else if (o.options.attributeFilter.includes(attr)) o.records.push({ type: 'attributes', attributeName: attr, target })
      }
    }
  }
  function bump(map, key) { map.set(key, (map.get(key) || 0) + 1) }
  class Element {
    constructor(tag = 'div', attrs = {}) {
      this.tagName = tag.toUpperCase(); this.attrs = { ...attrs }; this.children = []; this.parentElement = null
      this.text = ''; this.rect = { width: 600, height: 100 }; this.clientRects = [{}]
      const store = {}
      this.style = new Proxy(store, {
        set: (o, k, v) => { o[k] = v; notify(this, 'style'); return true },
        get: (o, k) => o[k],
      })
    }
    get parentNode() { return this.parentElement }
    get firstElementChild() { return this.children[0] ?? null }
    get nextElementSibling() { const a = this.parentElement?.children ?? []; return a[a.indexOf(this) + 1] ?? null }
    get isConnected() { return html.contains(this) }
    get id() { return this.getAttribute('id') ?? '' }
    set id(v) { this.setAttribute('id', v) }
    get textContent() { return this.text + this.children.map((c) => c.textContent).join('') }
    set textContent(v) { this.text = v; this.children = []; notify(this) }
    getAttribute(k) { return this.attrs[k] ?? null }
    hasAttribute(k) { return Object.hasOwn(this.attrs, k) }
    setAttribute(k, v) { this.attrs[k] = String(v); notify(this, k) }
    removeAttribute(k) { delete this.attrs[k]; notify(this, k) }
    contains(el) { return el === this || this.children.some((c) => c.contains(el)) }
    appendChild(el) {
      el.parentElement?.removeChildNoNotify(el)
      this.children.push(el); el.parentElement = this; notify(this); return el
    }
    removeChildNoNotify(el) { const i = this.children.indexOf(el); if (i >= 0) this.children.splice(i, 1); el.parentElement = null }
    removeChild(el) { this.removeChildNoNotify(el); notify(this); return el }
    matches(selector) {
      return selector.split(',').some((raw) => {
        const s = raw.trim()
        if (/^[a-zA-Z][\w-]*$/.test(s)) return this.tagName === s.toUpperCase()
        const m = s.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/)
        if (!m) throw Error('Unsupported fixture selector: ' + s)
        return this.hasAttribute(m[1]) && (m[2] === undefined || this.getAttribute(m[1]) === m[2])
      })
    }
    closest(selector) { for (let e = this; e; e = e.parentElement) if (e.matches(selector)) return e; return null }
    querySelectorAll(selector) {
      return this.children.flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)])
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null }
    getBoundingClientRect() { stats.rectCalls++; bump(stats.rect, this); return this.rect }
    getClientRects() { stats.clientCalls++; bump(stats.clients, this); return this.clientRects }
  }
  function events(target) {
    const listeners = new Map()
    target.addEventListener = (n, f) => { if (!listeners.has(n)) listeners.set(n, new Set()); listeners.get(n).add(f) }
    target.removeEventListener = (n, f) => { listeners.get(n)?.delete(f) }
    target.emit = (n) => { for (const f of [...(listeners.get(n) ?? [])]) f() }
    target.listenerCount = () => [...listeners.values()].reduce((n, s) => n + s.size, 0)
    return target
  }
  const html = new Element('html'), body = html.appendChild(new Element('body'))
  const document = events({
    documentElement: html, body, visibilityState: 'visible',
    createElement: (tag) => new Element(tag),
    querySelectorAll: (s) => html.querySelectorAll(s),
    getElementById: (id) => html.querySelectorAll('[id]').find((e) => e.id === id) ?? null,
  })
  const window = events({})
  function getComputedStyle(el) {
    stats.styleCalls++; bump(stats.style, el)
    return { display: 'flex', visibility: 'visible', opacity: '1', ...el.style }
  }

  // 官方会话树（与 check-ai-disclosure-scope 相同的层叠约束）
  const frame = body.appendChild(new Element()), sidebar = frame.appendChild(new Element())
  const center = frame.appendChild(new Element()), panel = center.appendChild(new Element())
  const rightbar = frame.appendChild(new Element('div', { 'data-rightbar-col': '' }))
  const mainSlot = panel.appendChild(new Element('div', { 'data-slot': 'main' }))
  const conversationSlot = mainSlot.appendChild(new Element('div', { 'data-slot': 'main.conversation' }))
  const root = conversationSlot.appendChild(new Element('div', { 'data-phase': 'active' }))
  const headerSlot = root.appendChild(new Element('div', { 'data-slot': 'conversation.header' }))
  const header = headerSlot.appendChild(new Element('header'))
  header.appendChild(new Element('div', { 'data-conversation-header-leading': '' }))
  const wrapper = withFactory ? root.appendChild(new Element('div', { 'data-slot-factory': 'conversation.content' })) : root
  const content = wrapper.appendChild(new Element('div', {
    'data-conversation-content': '', 'data-conversation-region': 'chat',
    'data-conversation-session': 'session-1', 'data-content-phase': 'active',
  }))
  const scroll = content.appendChild(new Element('div', { 'data-conversation-scroll': '' }))
  const flow = scroll.appendChild(new Element('div', { 'data-chat-flow': '' }))

  function task(turn = 1, state = 'done') {
    const row = flow.appendChild(new Element('div', {
      'data-chat-node-key': 'tail-' + turn, 'data-chat-flow-kind': 'turn-tail', 'data-chat-turn': String(turn),
    }))
    const tail = row.appendChild(new Element('div', {
      'data-turn-tail': String(turn), 'data-actions-reveal': state === 'done' ? 'always' : 'hover',
    }))
    tail.appendChild(new Element('button', { 'aria-label': 'Copy' }))
    return { row, tail }
  }
  const first = task(1)

  const env = { document, window, MutationObserver: undefined }
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.records = []; this.root = null; this.options = null; observers.add(this) }
    observe(rootEl, options) { this.root = rootEl; this.options = options }
    disconnect() { this.root = null; this.records = [] }
  }
  env.MutationObserver = MutationObserver
  const context = {
    document, window, MutationObserver,
    console: { info() {} }, getComputedStyle,
    Date: { now: () => now },
    setTimeout: (fn, delay = 0) => { const id = ++serial; timeouts.set(id, { fn, delay }); return id },
    clearTimeout: (id) => timeouts.delete(id),
    setInterval: (fn, delay = 0) => { const id = ++serial; intervals.set(id, { fn, delay }); return id },
    clearInterval: (id) => intervals.delete(id),
  }
  runInNewContext(code, context, { timeout: 2000 })

  const labels = () => html.querySelectorAll('[data-dshm-ai-disclosure]')
  function resetStats() {
    stats.style.clear(); stats.rect.clear(); stats.clients.clear()
    stats.styleCalls = 0; stats.rectCalls = 0; stats.clientCalls = 0
  }
  function deliver() {
    for (const o of observers) {
      if (o.records.length) o.callback(o.records.splice(0))
    }
  }
  function fireNext() {
    if (!timeouts.size) return undefined
    const [id, t] = [...timeouts.entries()][0]
    timeouts.delete(id)
    now += t.delay
    t.fn()
    return t.delay
  }
  function drain() {
    for (let i = 0; i < 60; i++) {
      deliver()
      if (!timeouts.size) return
      fireNext()
    }
    throw Error('drain 超过 60 步')
  }
  return {
    ...env, Element, document, window, sidebar, center, panel, content, scroll, flow, first, task,
    labels, stats, timeouts, intervals, observers, context,
    get now() { return now }, set now(v) { now = v },
    resetStats, deliver, fireNext, drain,
  }
}

function maxCount(map) {
  let max = 0
  for (const n of map.values()) if (n > max) max = n
  return max
}

export function behaviorProblems(code, shell = 'tablet') {
  const problems = []
  const need = (cond, msg) => { if (!cond) problems.push(`✗ ${shell}（行为）：${msg}`) }
  if (!code) return problems
  let f
  try { f = fixture(code) } catch (error) {
    problems.push(`✗ ${shell}（行为）：脚本无法在夹具中安装：${error.message}`)
    return problems
  }
  try {
    // 1. 初始安装：一个已完成 tail 一个声明；1s 兜底存在；observer 已注册；tablet 样式契约保留
    need(fixture(code, false).labels().length === 0, '缺少 conversation.content 工厂时不得在非目标位置插入声明')
    need(f.labels().length === 1, `初始声明数量应为 1，实际 ${f.labels().length}`)
    need(f.intervals.size === 1 && [...f.intervals.values()][0].delay === 1000, '缺少 1s 兜底 interval')
    need([...f.observers].some((o) => o.root === f.document.documentElement) &&
      [...f.observers].every((o) => o.options && o.options.attributeFilter && o.options.attributeFilter.includes('class')),
    'observer 未在 documentElement 上按含 class/style 的 filter 注册')
    need(f.labels()[0].style.cssText === 'display:block;flex:none;font-size:11px;line-height:16px;opacity:0.62;margin-top:-12px;pointer-events:none;user-select:none',
      'tablet 声明样式不再是原有 11px/opacity:0.62 契约')

    // 2. 同拍缓存：多 tail 共享祖先时，每元素每拍只查一次 computed style / 几何
    f.task(2); f.task(3); f.drain()
    need(f.labels().length === 3, `三个 tail 应各有一个声明，实际 ${f.labels().length}`)
    f.resetStats()
    f.first.tail.setAttribute('data-actions-reveal', 'always')
    f.deliver()
    f.fireNext()
    need(f.stats.styleCalls > 0, 'tick 未读取 computed style（无法验证缓存）')
    need(maxCount(f.stats.style) <= 1, `同拍内同一元素 getComputedStyle 被重复调用 ${maxCount(f.stats.style)} 次（缺少 style/visible 缓存）`)
    need(maxCount(f.stats.rect) <= 1, `同拍内同一元素 getBoundingClientRect 被重复调用 ${maxCount(f.stats.rect)} 次（缺少 rect 缓存）`)
    need(maxCount(f.stats.clients) <= 1, `同拍内同一元素 getClientRects 被重复调用 ${maxCount(f.stats.clients)} 次`)
    need(f.labels().length === 3, 'tick 后声明数量回退')

    // 3. 会话正文内 class/style 抖动不 schedule；隐藏/dialog 排除
    f.drain()
    f.first.tail.setAttribute('class', 'hover-state')
    f.first.tail.setAttribute('style', 'opacity:1')
    f.first.tail.querySelector('button').setAttribute('class', 'btn-active')
    f.deliver()
    need(f.timeouts.size === 0, '会话正文内 class/style 变化仍触发 schedule（旧整文档全量重排）')
    const dialogInTail = f.first.tail.appendChild(new f.Element('div', { role: 'dialog' }))
    dialogInTail.style.display = 'none'
    f.drain()
    dialogInTail.setAttribute('class', 'inner-dialog-class')
    f.deliver()
    need(f.timeouts.size === 1, '会话正文内弹窗子树的 class 变化被误过滤（应照常 schedule）')
    f.drain()

    // 4. 语义属性 / childList 仍 schedule；hidden 廉价属性先否决
    f.resetStats()
    f.first.tail.setAttribute('hidden', '')
    f.deliver()
    need(f.timeouts.size === 1, 'hidden 属性变化未触发 schedule（语义属性丢失）')
    f.resetStats()
    f.fireNext()
    need(f.labels().length === 2, 'hidden tail 的声明未被移除')
    need((f.stats.style.get(f.first.tail) || 0) === 0 &&
      (f.stats.rect.get(f.first.tail) || 0) === 0 &&
      (f.stats.clients.get(f.first.tail) || 0) === 0,
    'hidden tail 仍走样式/几何读取（未先读廉价属性）')
    f.first.tail.removeAttribute('hidden')
    f.drain()
    need(f.labels().length === 3, '恢复 hidden 后声明未恢复')
    f.first.tail.setAttribute('inert', '')
    f.deliver()
    need(f.timeouts.size === 1, 'inert 属性变化未触发 schedule')
    f.drain()
    f.first.tail.removeAttribute('inert')
    f.drain()
    f.first.tail.appendChild(new f.Element('span'))
    f.deliver()
    need(f.timeouts.size === 1, '会话正文内 childList 结构变化未触发 schedule')
    f.drain()

    // 5. 会话正文外的 class/style 与弹窗仍 schedule
    const outside = f.document.body.appendChild(new f.Element('div'))
    f.drain()
    outside.setAttribute('class', 'outside-class')
    f.deliver()
    need(f.timeouts.size === 1, '会话正文外的 class 变化未触发 schedule')
    f.drain()
    const dialog = f.document.body.appendChild(new f.Element('div', { role: 'dialog' }))
    dialog.style.display = 'none'
    f.drain()
    dialog.setAttribute('style', 'display:none;color:red')
    f.deliver()
    need(f.timeouts.size === 1, '弹窗 role=dialog 的 style 变化被误过滤')
    f.drain()

    // 6. 150ms 最小间隔 + pending 合并 + 1s 兜底
    f.now = 10000
    f.first.tail.setAttribute('data-actions-reveal', 'always')
    f.drain()
    need(f.now === 10000, '同步 tick 不应推进时钟')
    f.resetStats()
    f.first.tail.setAttribute('data-actions-reveal', 'always') // 同值写入也会触发夹具 notify
    f.deliver()
    const firstDelay = f.timeouts.size ? [...f.timeouts.values()][0].delay : -1
    need(firstDelay === 150, `紧接上一拍后的首次合并等待应为 150ms，实际 ${firstDelay}`)
    if (f.timeouts.size) {
      const firstId = [...f.timeouts.keys()][0]
      f.first.tail.setAttribute('data-chat-turn', '1')
      f.deliver()
      need(f.timeouts.size === 1 && f.timeouts.has(firstId), 'pending 期间的新记录未合并（重复计时器）')
      f.fireNext()
      need(f.labels().length === 3, '合并后的 tick 未保持声明')
    }
    f.resetStats()
    f.now += 40
    f.first.tail.setAttribute('data-actions-reveal', 'always')
    f.deliver()
    const mergeDelay = f.timeouts.size ? [...f.timeouts.values()][0].delay : -1
    need(mergeDelay === 110, `距上一拍 40ms 时应补等 110ms，实际 ${mergeDelay}`)
    if (f.timeouts.size) f.fireNext()
    f.resetStats()
    f.now += 1000
    const interval = [...f.intervals.values()][0]
    if (interval) interval.fn()
    need(f.timeouts.size === 1 && [...f.timeouts.values()][0].delay === 0, '1s 兜底未在空闲超时后立即 schedule')
    f.fireNext()
    need(f.stats.styleCalls > 0, '1s 兜底 tick 未执行 place()')

    // 7. 重复 key 不留空占位；声明始终为 tail 尾子节点
    const dup = f.task(2)
    f.drain()
    need(f.labels().length === 2, `重复 turn key 应整体不占位（期望 2 个声明，实际 ${f.labels().length}）`)
    f.flow.removeChild(dup.row)
    f.drain()
    need(f.labels().length === 3, '移除重复 key 后声明未恢复')
    for (const label of f.labels()) {
      need(label.parentElement && label.parentElement.hasAttribute('data-turn-tail'), '声明未挂在 [data-turn-tail] 下')
      need(label.nextElementSibling === null, '声明不是 tail 的尾子节点（存在重复布局/搬动）')
    }

    // 8. 可见性样式回归 + visibilitychange 暂停/恢复契约 + tablet 生命周期
    f.center.style.display = 'none'
    f.drain()
    need(f.labels().length === 0, '主区 display:none 时声明未隐藏')
    f.center.style.display = ''
    f.drain()
    need(f.labels().length === 3, '主区恢复显示后声明未恢复')
    f.document.visibilityState = 'hidden'
    f.document.emit('visibilitychange')
    need(f.labels().length === 0, 'visibilitychange hidden 未清理声明')
    need(f.intervals.size === 0 && f.timeouts.size === 0, 'visibilitychange hidden 未清理定时器')
    need([...f.observers].every((o) => o.root === null), 'visibilitychange hidden 未 disconnect observer')
    f.document.visibilityState = 'visible'
    f.document.emit('visibilitychange')
    need(f.labels().length === 3 && f.intervals.size === 1, 'visibilitychange visible 未恢复')
    // tablet 原有 resize/pagehide/pageshow/unload 契约
    f.window.emit('resize'); f.window.emit('resize')
    need(f.timeouts.size === 1, 'resize 突发未合并为单个待执行 tick')
    f.drain()
    f.window.emit('pagehide')
    need(f.labels().length === 0 && f.intervals.size === 0, 'pagehide 未暂停清理')
    f.window.emit('pageshow')
    need(f.labels().length === 3 && f.intervals.size === 1, 'pageshow 未恢复')
    f.window.emit('unload')
    need(f.labels().length === 0 && f.intervals.size === 0 && f.timeouts.size === 0, 'unload 未彻底清理')
    f.context.__DSHM_AI_DISCLOSURE__.refresh()
    f.drain()
    need(f.labels().length === 0, 'unload 后 refresh 仍重新放置声明')
  } catch (error) {
    problems.push(`✗ ${shell}（行为）：${error.message}`)
  }
  return problems
}

export function judgeShim(code, shell = 'tablet') {
  return [...staticProblems(code, shell), ...behaviorProblems(code, shell)]
}

export function judge(texts) {
  const problems = []
  for (const [shell, text] of Object.entries(texts)) {
    const code = extract((text ?? '').replace(/\r\n/g, '\n'))
    problems.push(...judgeShim(code, shell))
  }
  return problems
}

function load() {
  return readFileSync(join(ROOT, SHELL), 'utf8').replace(/\r\n/g, '\n')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = load()
  const problems = judge({ tablet: text })
  if (problems.length) {
    for (const p of problems) console.error(p)
    process.exit(1)
  }
  console.log('PASS tablet-ai-observer-r22（tablet AI 声明垫片：正文 class/style 过滤、语义属性/childList 保留、同拍样式/几何/可见缓存、150ms 合并 + 1s 兜底、原 11px/opacity 契约）')

  if (process.argv.includes('--self-test')) {
    const base = extract(text)
    const oldVisible = `function visible(el) {
    if (!el.isConnected) { return false; }
    for (var p = el; p !== null; p = p.parentElement) {
      if (p.hasAttribute('hidden') || p.hasAttribute('inert') || p.getAttribute('aria-hidden') === 'true') { return false; }
      var cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.opacity === '0') { return false; }
    }
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }`
    const curVisible = slice(base, 'function visible(el) {', ['\n  function mainHost()'])
    const waitBlock = `var wait = MIN_GAP_MS - (Date.now() - lastPlaceAt);
    if (wait < 0) { wait = 0; }
    pending = setTimeout(function () { pending = 0; tick(); }, wait);`
    const mutations = [
      ['旧 setTimeout 0（无 150ms 合并）', (s) => s.replace(waitBlock,
        'pending = setTimeout(function () { pending = 0; tick(); }, 0);'), /150ms|MIN_GAP_MS|合并/],
      ['旧 class/style 全量 schedule（无 record 过滤）', (s) => s.replace(/if \(records !== null && records !== undefined && typeof records\.length === 'number'\) \{[\s\S]*?\n    \}/,
        '/* old: 任意 record 都 schedule */'), /ignoreRecord|class\/style|正文/],
      ['旧无缓存（tick 不建 styleCache/rectCache/visibleCache）', (s) => {
        const at = s.indexOf('    styleCache = new Map();\n    rectCache = new Map();\n    visibleCache = new Map();\n')
        return at < 0 ? undefined : s.slice(0, at) + s.slice(at + '    styleCache = new Map();\n    rectCache = new Map();\n    visibleCache = new Map();\n'.length)
      }, /styleCache|rectCache|visibleCache|缓存|重复调用/],
      ['旧 visible()（无缓存/无 getClientRects 快速否决）', (s) => {
        return curVisible ? s.replace(curVisible, oldVisible) : undefined
      }, /visible|getClientRects|缓存/],
      ['attributeFilter 丢失 hidden/inert/aria-hidden', (s) => s.replace("'data-shortcut-modal', 'hidden', 'inert', 'aria-hidden', 'class', 'style'",
        "'data-shortcut-modal', 'class', 'style'"), /attributeFilter|hidden|inert|aria-hidden/],
      ['observer 丢失 childList 结构变更', (s) => s.replace('childList: true', 'childList: false'), /childList|结构/],
      ['旧无 150ms 最小间隔', (s) => s.replace('var MIN_GAP_MS = 150;', 'var MIN_GAP_MS = 0;'), /150ms|MIN_GAP_MS/],
      ['旧无 pending 合并守卫', (s) => s.replace("if (stopped || document.visibilityState === 'hidden' || pending !== 0) { return; }",
        "if (stopped || document.visibilityState === 'hidden') { return; }"), /pending|合并|早退/],
      ['旧无 1s 兜底 interval', (s) => s.replace('if (timer === 0) { timer = setInterval(schedule, TICK_MS); }', 'if (timer === 0) { }'),
        /1s|兜底|setInterval/],
      ['旧占位无条件 appendChild（重复布局）', (s) => s.replace(
        'if (el.parentNode !== tail || el.nextElementSibling !== null) { tail.appendChild(el); }',
        'tail.appendChild(el);'), /appendChild|占位|nextSibling/],
      ['旧重复 key 留空占位', (s) => s.replace(
        'if (wanted.has(key)) { wanted.set(key, null); } else { wanted.set(key, tail); }',
        'wanted.set(key, tail);'), /重复|占位|wanted/],
      ['旧 tablet 样式契约被改（11px/opacity 丢失）', (s) => s.replace('font-size:11px;line-height:16px;opacity:0.62;', ''),
        /11px|opacity|样式|契约/],
    ]
    let bad = 0
    for (const [name, mutate, expect] of mutations) {
      const mutated = mutate(base)
      if (!mutated || mutated === base) {
        console.log(`  FAIL 自检变异未命中：${name}`)
        bad++
        continue
      }
      const hit = judgeShim(mutated, 'tablet')
      if (hit.length === 0 || !hit.some((p) => expect.test(p))) {
        console.log(`  FAIL 自检未判红：${name}（${hit.join('；') || '无问题'}）`)
        bad++
      } else {
        console.log(`  ok   ${name}（${hit.length} 条）`)
      }
    }
    if (bad > 0) {
      console.error(`✗ 自检失败：${bad} / ${mutations.length}`)
      process.exit(1)
    }
    console.log(`自检通过（${mutations.length} 个变异体全部判红）`)
  }
}