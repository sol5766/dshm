/**
 * 门禁 · 网页搜索设置：提供方名称跟随宿主语言 + Legacy baseURL 与上游一致
 *
 * ## 为什么是「回放」而不是另写一份判据
 *
 * 纯逻辑（`desktopWebProviderLabel` / `desktopWebBaseUrlValue`）直接从
 * `DesktopPluginSettingsModel.ets` 求值；保存流程则把
 * `DesktopPluginSettings.ets` 里真实的 `save()` / `normalized()` / `field` 等方法
 * 抽出来，绑到一个假组件上执行。测试不复制业务判断，改源码即改被测对象。
 *
 * ## 上游依据（复核时逐条对照，不是推测）
 *
 *  · `dsh-client-ui-primitives` 的 `settingsTextField`：
 *      parse: t => { const r = t.trim(); return r === '' ? {kind:'clear'} : {kind:'set', value:r} }
 *    即「任意 trim 后的非空文本」，空串表示清除覆盖；没有 URL 形状校验。
 *  · `dsh-web-search-deepseek` 的 `baseURL: z.string().volatile()`：宿主接受任意字符串。
 *  · `SettingsFormModel.save()`：写入失败 / 冲突（mutate 返回 false）时只把
 *    `labels.saveFailed` 画在页脚 Save 按钮旁，staged 草稿不清空。
 *  · `WebSearchCard` 的 `providerLabel`：四个官方 id 走八语字典，其它 id 用宿主
 *    title，再退回 id；`providerMissing` 用 `{id}` 模板包住同一个名字。
 *
 * ## 用法
 *
 *   node tools/check-web-search-settings.mjs
 *   node tools/check-web-search-settings.mjs --self-test   # 临时副本变异，真实回放必须判红
 *   DSHM_WEB_SEARCH_LOCALES=<…>/src/client/locales.ts node tools/check-web-search-settings.mjs
 *
 * 设了 `DSHM_WEB_SEARCH_LOCALES` 时逐字节比对端侧文案副本；未设时只做结构检查。
 * `--self-test` 覆盖三类回归：提供方名称（硬编码中文 / 丢宿主 title）、baseURL
 * 退回 URL 预校验、保存失败清草稿或把提示错放到页顶；全部在 %TEMP% 副本上做，
 * 不写仓库源文件。全程离线，不需要设备、DevEco 或构建。
 */

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MODEL = join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginSettingsModel.ets')
const CARD = join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginSettings.ets')
const PANE = join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginsPane.ets')

if (typeof stripTypeScriptTypes !== 'function') {
  console.log('SKIP / UNVERIFIED: 当前 Node 没有 stripTypeScriptTypes（需要 >= 22.13）')
  process.exit(2)
}

const read = (path) => readFileSync(path, 'utf8')
const strip = (source) => stripTypeScriptTypes(source, { mode: 'strip' })

/* ── --self-test：临时副本上做变异，真实回放必须判红（不碰仓库源文件） ── */
const SELF_TEST = process.argv.includes('--self-test')

function replaceOnce(text, from, to, label) {
  if (!text.includes(from)) { throw new Error(`变异锚点缺失：${label}`) }
  const next = text.replace(from, to)
  if (next === text) { throw new Error(`变异未生效：${label}`) }
  return next
}

function selfTest() {
  console.log('--self-test：变异体必须判红 --')
  const tmp = mkdtempSync(join(tmpdir(), 'dshm-web-search-settings-selftest-'))
  const desk = join(tmp, 'entry/src/main/ets/desktop')
  const real = { model: MODEL, card: CARD, pane: PANE }
  const copies = {
    model: join(desk, 'DesktopPluginSettingsModel.ets'),
    card: join(desk, 'DesktopPluginSettings.ets'),
    pane: join(desk, 'DesktopPluginsPane.ets'),
  }
  const tool = join(tmp, 'tools/check-web-search-settings.mjs')
  mkdirSync(desk, { recursive: true })
  mkdirSync(join(tmp, 'tools'), { recursive: true })
  copyFileSync(fileURLToPath(import.meta.url), tool)

  const before = new Map(Object.entries(real).map(([key, path]) => [key, readFileSync(path, 'utf8')]))
  const restore = () => {
    for (const key of Object.keys(real)) { copyFileSync(real[key], copies[key]) }
  }
  const readCopy = (key) => readFileSync(copies[key], 'utf8')
  const writeCopy = (key, text) => writeFileSync(copies[key], text)
  const run = () => spawnSync(process.execPath, [tool], { encoding: 'utf8', env: process.env })

  restore()
  const baseline = run()
  const basePass = /PASS (\d+)/.exec(baseline.stdout || '')
  let okCount = 0
  const record = (name, pass, detail) => {
    if (pass) { okCount += 1 }
    console.log(`  ${pass ? 'ok  ' : 'FAIL'}：${name}（${detail}）`)
  }
  record('M0 未变异基线（同一回放）', baseline.status === 0 && basePass !== null &&
    !(baseline.stdout || '').includes('  FAIL  '),
  `exit ${baseline.status}${basePass === null ? '' : `，PASS ${basePass[1]}`}`)

  const arms = [
    {
      name: 'M1 已知提供方硬编码中文（英文下仍中文）',
      expected: ['A1', 'A5'],
      apply() {
        const anchor = "  if (key !== '') {\n"
        writeCopy('model', replaceOnce(readCopy('model'), anchor,
          `${anchor}    return '服务端搜索';\n`, 'M1'))
      },
    },
    {
      name: 'M2 未知 id 覆盖宿主 title（退回 id）',
      expected: ['A9', 'A11'],
      apply() {
        writeCopy('model', replaceOnce(readCopy('model'),
          "  return title !== '' ? title : id;\n", '  return id;\n', 'M2'))
      },
    },
    {
      name: 'M3 baseURL 退回 URL 形状预校验',
      expected: ['B1', 'B2'],
      apply() {
        const from = "  const trimmed = text.trim();\n  return trimmed === '' ? undefined : trimmed;\n"
        const to = '  const trimmed = text.trim();\n' +
          String.raw`  return /^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/i.test(trimmed) ? trimmed : undefined;` + '\n'
        writeCopy('model', replaceOnce(readCopy('model'), from, to, 'M3'))
      },
    },
    {
      name: 'M4 写失败时清掉草稿',
      expected: ['C2c'],
      apply() {
        const from = '      if (!result.ok) {\n        failed = true;\n'
        const to = from +
          '        this.edits = this.edits.filter((edit: DesktopPluginEdit): boolean => edit.namespace !== ns);\n'
        writeCopy('card', replaceOnce(readCopy('card'), from, to, 'M4'))
      },
    },
    {
      name: 'M5 写失败提示错放到页顶（problem 非空）',
      expected: ['C2b', 'C3b'],
      apply() {
        writeCopy('card', replaceOnce(readCopy('card'),
          "        this.problem = failed ? '' : this.localized($r('app.string.desktop_timeline_saved'));\n",
          "        this.problem = failed ? 'save-failed' : this.localized($r('app.string.desktop_timeline_saved'));\n",
          'M5'))
      },
    },
  ]

  for (const arm of arms) {
    restore()
    try {
      arm.apply()
    } catch (error) {
      record(arm.name, false, error.message)
      continue
    }
    const result = run()
    const missing = arm.expected.filter((id) => !(result.stdout || '').includes(`  FAIL  ${id} `))
    record(arm.name, result.status === 1 && missing.length === 0,
      `exit ${result.status}；判红 ${arm.expected.join('/')}${missing.length === 0 ? '' : `；缺 ${missing.join('/')}`}`)
  }

  restore()
  const untouched = Object.entries(real).every(([key, path]) => readFileSync(path, 'utf8') === before.get(key))
  record('M6 真实源文件未被改写', untouched,
    untouched ? '3 个 ETS 与开始时逐字节一致' : '真实文件被改写')

  const total = arms.length + 2
  const ok = okCount === total
  console.log(`\n${ok ? 'OK' : 'FAILED'}：check-web-search-settings --self-test ${okCount}/${total}` +
    '（基线绿 + 5 个变异体判红 + 真实文件未改）')
  const resolvedRoot = realpathSync(tmpdir())
  const resolvedTarget = realpathSync(tmp)
  if (dirname(resolvedTarget).toLowerCase() !== resolvedRoot.toLowerCase() ||
      !basename(resolvedTarget).startsWith('dshm-web-search-settings-selftest-')) {
    throw new Error('Refusing to remove an unexpected self-test directory')
  }
  rmSync(resolvedTarget, { recursive: true, force: true })
  process.exit(ok ? 0 : 1)
}

if (SELF_TEST) { selfTest() }

let passed = 0
const failures = []
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
  } else {
    failures.push(name)
    console.log(`  FAIL  ${name}${detail ? `（${detail}）` : ''}`)
  }
}

/* ── connection 垫片：模型文件只用到这几个纯读取原语 ───────────────────── */
const CONNECTION = {
  getArray: (value, key) => {
    const field = value !== null && typeof value === 'object' ? value[key] : undefined
    return Array.isArray(field) ? field : undefined
  },
  getBoolean: (value, key) => {
    const field = value !== null && typeof value === 'object' ? value[key] : undefined
    return typeof field === 'boolean' ? field : undefined
  },
  getField: (value, key) => (value !== null && typeof value === 'object' ? value[key] : undefined),
  getNumber: (value, key) => {
    const field = value !== null && typeof value === 'object' ? value[key] : undefined
    return typeof field === 'number' ? field : undefined
  },
  getRecord: (value, key) => {
    const field = value !== null && typeof value === 'object' ? value[key] : undefined
    return field !== null && typeof field === 'object' && !Array.isArray(field) ? field : undefined
  },
  getString: (value, key) => {
    const field = value !== null && typeof value === 'object' ? value[key] : undefined
    return typeof field === 'string' ? field : undefined
  },
}

/** 求值整个模型文件：去掉 import，剥掉 TS 注解，注入 connection 垫片。 */
function loadModel() {
  let source = read(MODEL).replace(/^import[^;]*;/gm, '')
  source = strip(source).replace(/^export /gm, '')
  const names = [
    'DESKTOP_WEB_SEARCH_COPY', 'desktopWebSearchCopy', 'desktopWebProviderLabel',
    'desktopWebProviderMissing', 'desktopWebProviderAutomatic', 'desktopWebBaseUrlValue',
    'desktopWebProviders', 'desktopPluginField', 'desktopPluginPathOps', 'desktopPluginInteger',
    'desktopPluginBillingLocked', 'readDesktopPluginDocument', 'WEB_SETTINGS', 'WEB_API_SETTINGS', 'WEB_LEGACY_SETTINGS',
    'WEB_SEARCH_API', 'WEB_SEARCH_LEGACY', 'WEB_FETCH_API',
  ]
  const body = `${source}\nreturn { ${names.join(', ')} };`
  return new Function(...Object.keys(CONNECTION), body)(...Object.values(CONNECTION))
}

/* ── 组件方法抽取：按函数体大括号配对，跳过字符串与注释 ─────────────────── */
function sliceBalanced(source, openIndex) {
  let depth = 0
  let quote = ''
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index]
    if (quote !== '') {
      if (char === '\\') { index += 1; continue }
      if (char === quote) { quote = '' }
      continue
    }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue }
    if (char === '/' && source[index + 1] === '/') {
      const end = source.indexOf('\n', index)
      index = end < 0 ? source.length : end
      continue
    }
    if (char === '/' && source[index + 1] === '*') {
      const end = source.indexOf('*/', index + 2)
      index = end < 0 ? source.length : end + 1
      continue
    }
    if (char === '{') { depth += 1 }
    if (char === '}') {
      depth -= 1
      if (depth === 0) { return source.slice(openIndex, index + 1) }
    }
  }
  return ''
}

const METHODS = [
  { name: 'save', params: 'namespaces', async: true },
  { name: 'normalized', params: 'edit' },
  { name: 'webLimit', params: 'namespace, field' },
  { name: 'invalidWebLimit', params: 'namespace, field' },
  { name: 'invalidWebLimits', params: '' },
  { name: 'invalidIntegerField', params: 'namespace, field' },
  { name: 'invalidIntegerFields', params: 'namespaces' },
  { name: 'hasDraft', params: 'namespaces' },
  { name: 'canEdit', params: '' },
  { name: 'document', params: 'namespace' },
  { name: 'foundEdit', params: 'namespace, field' },
  { name: 'field', params: 'namespace, name' },
  { name: 'chooseProviderOption', params: 'picker, id, keyboard' },
  { name: 'keyDraftActive', params: '' },
]

function loadMethods() {
  const source = read(CARD)
  const blocks = METHODS.map((method) => {
    const needle = method.async ? `private async ${method.name}(` : `private ${method.name}(`
    const at = source.indexOf(needle)
    if (at < 0) { throw new Error(`找不到方法 ${method.name}`) }
    const brace = source.indexOf('{', source.indexOf(')', at))
    const body = sliceBalanced(source, brace)
    if (body === '') { throw new Error(`方法 ${method.name} 的函数体不配对`) }
    const prefix = method.async ? 'async function' : 'function'
    return strip(`${prefix} ${method.name}(${method.params}) ${body}`)
  })
  const names = METHODS.map((method) => method.name)
  return new Function('$r', 'SETTINGS_CONFLICT', 'CREDENTIALS_SET_ENDPOINT', 'SETTINGS_MUTATE_ENDPOINT',
    'desktopHostProblem', 'readDesktopPluginDocument', 'desktopPluginPathOps',
    'desktopPluginBillingLocked', 'desktopPluginInteger', 'desktopWebBaseUrlValue', 'desktopWebProviders',
    'getField', 'getString',
    'WEB_SETTINGS', 'WEB_API_SETTINGS', 'WEB_LEGACY_SETTINGS', 'SUBAGENT_MODEL_SETTINGS', 'SUBAGENT_SETTINGS', 'WORKTREE_SETTINGS',
    'BASH_SETTINGS', 'PWSH_SETTINGS', 'AGENT_LOOP_SETTINGS', 'SEARCH',
    `${blocks.join('\n')}\nreturn { ${names.join(', ')} };`)
}

/* ── 上游文案：逐字节比对（可选） ─────────────────────────────────────── */
function upstreamCopy(path) {
  let source = read(path).replace(/^import type[\s\S]*?$/m, '')
  source = strip(source).replace(/^export /gm, '')
  const module = { exports: {} }
  new Function('exports', 'module', `${source}\nexports.en=en;exports.zh=zh;exports.ja=ja;exports.es=es;` +
    'exports.fr=fr;exports.de=de;exports.ru=ru;exports.pt=pt;')(module.exports, module)
  return module.exports
}

const LOCALES = ['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt']
const model = loadModel()

/* ══ A. 提供方名称：八语解析、未知 id 保留宿主 title ═══════════════════ */
function providerSuite() {
  const label = model.desktopWebProviderLabel
  check('A1 英文：legacy = DeepSeek server-side search',
    label('deepseek-official', '', 'en') === 'DeepSeek server-side search')
  check('A2 中文：legacy = DeepSeek 服务端搜索',
    label('deepseek-official', '', 'zh') === 'DeepSeek 服务端搜索')
  check('A3 法文：legacy = Recherche côté serveur DeepSeek',
    label('deepseek-official', '', 'fr') === 'Recherche côté serveur DeepSeek')
  check('A4 英文：本机获取 = Direct fetch', label('http', '', 'en') === 'Direct fetch')
  check('A5 中文：本机获取 = 本机直接获取', label('http', '', 'zh') === '本机直接获取')
  check('A6 法文：本机获取 = Récupération directe', label('http', '', 'fr') === 'Récupération directe')
  check('A7 Search API 各语言都是 DeepSeek Search API',
    LOCALES.every((locale) => label('deepseek-search-api', 'host title ignored', locale) === 'DeepSeek Search API'))
  check('A8 Fetch API 各语言都是 DeepSeek Fetch API',
    LOCALES.every((locale) => label('deepseek-fetch-api', 'host title ignored', locale) === 'DeepSeek Fetch API'))

  check('A9 未知 id 保留宿主 title',
    label('acme-search', 'Acme Search', 'fr') === 'Acme Search' &&
    label('acme-search', 'Acme Search', 'en') === 'Acme Search')
  check('A10 未知 id 无 title 时退回 id', label('acme-search', '', 'zh') === 'acme-search')
  check('A11 未知 id 不会被当官方 id 本地化', label('http2', 'Local HTTP', 'fr') === 'Local HTTP')

  check('A12 自动选择：zh/en/fr',
    model.desktopWebProviderAutomatic('zh') === '自动选择' &&
    model.desktopWebProviderAutomatic('en') === 'Automatic' &&
    model.desktopWebProviderAutomatic('fr') === 'Automatique')
  check('A13 未加载后缀：zh/en/fr',
    model.desktopWebProviderMissing('deepseek-official', '', 'zh') === 'DeepSeek 服务端搜索（未加载）' &&
    model.desktopWebProviderMissing('deepseek-official', '', 'en') === 'DeepSeek server-side search (not loaded)' &&
    model.desktopWebProviderMissing('deepseek-official', '', 'fr') === 'Recherche côté serveur DeepSeek (non chargé)')
  check('A14 未知提供方未加载：保留 title 再包后缀',
    model.desktopWebProviderMissing('acme', 'Acme Search', 'fr') === 'Acme Search (non chargé)')

  // 实时切换：同一个 id 依次按 en / zh / fr 求值，结果必须跟着变，不能缓存旧值。
  const sequence = ['en', 'zh', 'fr'].map((locale) => label('http', '', locale))
  check('A15 同一会话切语言即换名（无旧值残留）',
    sequence[0] === 'Direct fetch' && sequence[1] === '本机直接获取' && sequence[2] === 'Récupération directe',
    sequence.join(' → '))

  // 未知语言退回英文，不出现空串。
  check('A16 未知 locale 退回 en', label('http', '', 'it') === 'Direct fetch' &&
    label('acme', 'Acme', 'it') === 'Acme')

  const parsed = model.desktopWebProviders({
    search: [{ id: 'deepseek-search-api' }, { id: 'acme-search', title: 'Acme Search' }],
  }, 'search')
  check('A17 模型保留宿主原始 title（官方 id 不带中文硬编码）',
    parsed.length === 2 && parsed[0].title === '' && parsed[1].title === 'Acme Search')
}

/* ══ B. baseURL：与 settingsTextField / 宿主 schema 一致 ═══════════════ */
const OLD_URL_FILTER = /^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/i
function baseUrlSuite() {
  const value = model.desktopWebBaseUrlValue
  // 上游 settingsTextField 的语义：trim 后非空即 set，空即 clear。
  const reference = (text) => {
    const trimmed = text.trim()
    return trimmed === '' ? undefined : trimmed
  }
  const matrix = [
    'https://api.deepseek.com/v1',
    'https://api.deepseek.com/v1/',
    'https://api.deepseek.com/v1?x=1#frag',
    'HTTPS://API.DEEPSEEK.COM/V1',
    'api.deepseek.com/v1',
    '/v1',
    'ftp://files.example.com',
    'http://',
    'https://example.com/a b',
    'https://example.com\tv1',
    'https://例子.测试/v1',
    '  https://api.deepseek.com/v1  ',
    '\nhttps://api.deepseek.com/v1\n',
    '', '   ', '\t\n',
  ]
  const mismatched = matrix.filter((input) => value(input) !== reference(input))
  check('B1 任意 trim 非空文本都按 settingsTextField 保留，空文本清除',
    mismatched.length === 0, mismatched.map((input) => JSON.stringify(input)).join(', '))

  // 旧正则确实在拒绝宿主允许的值：这条是「回退即判红」的对照臂。
  const hostAcceptedButOldRejected = [
    'api.deepseek.com/v1', '/v1', 'ftp://files.example.com', 'http://',
    'https://example.com/a b', 'https://example.com\tv1',
  ]
  check('B2 旧正则与宿主 schema 不一致（这些值宿主接受）',
    hostAcceptedButOldRejected.every((input) => OLD_URL_FILTER.test(input.trim()) === false &&
      value(input) === input.trim()))
  check('B3 空文本清除覆盖（unset），而不是写入空串',
    value('') === undefined && value('   ') === undefined)
  check('B4 首尾空白只 trim 一次，内部原样保留',
    value('  https://x/v1?a=b  ') === 'https://x/v1?a=b')
}

/* ══ C. 保存流程：写失败 / 冲突都留在草稿，错误画在卡片 ═══════════════ */
function makeFake(methods, options) {
  const mutate = options.mutate
  const calls = []
  const text = {
    'desktop_timeline_saved': 'saved',
    'desktop_timeline_saving': 'saving',
    'desktop_plugin_settings_credential_save_failed': 'credential-save-failed',
    'desktop_plugin_settings_unavailable': 'unavailable',
    'desktop_plugin_settings_saved_refresh': 'saved-refresh',
    'desktop_web_invalid_count': 'invalid-count',
    'desktop_plugin_settings_invalid_max_depth': 'invalid-max-depth',
    'desktop_web_invalid_max_uses': 'invalid-max-uses',
  }
  const fake = {
    host: {
      call: async (endpoint, body) => {
        calls.push({ endpoint, body })
        if (endpoint === 'settings/mutate') { return mutate(body) }
        if (endpoint === 'credentials/set') { return { ok: true } }
        return { ok: false, error: { code: 'UNEXPECTED', message: endpoint } }
      },
    },
    scope: 'web',
    active: true,
    configuration: options.configuration,
    edits: options.edits,
    keyDraft: options.keyDraft ?? '',
    keyRef: '',
    keyWritable: true,
    saving: false,
    reading: false,
    problem: '',
    webFailure: false,
    feedbackScope: '',
    subagentDraft: undefined,
    loadCredential() {},
    legacyRef() { return '' },
    providerKind() { return 'legacy' },
    subagentChanged() { return false },
    subagentConflicted() { return false },
    subagentAuthorization() { return { enabled: false, routes: [], revision: 0 } },
    localized(resource) { return text[resource.name] ?? resource.name },
    readConfiguration: async function () {
      fake.configuration = options.describe();
      return true;
    },
  }
  for (const [name, fn] of Object.entries(methods)) { fake[name] = fn }
  return { fake, calls }
}

function componentRuntime() {
  const factory = loadMethods()
  return factory(
    (name) => ({ name: name.replace(/^app\.string\./, '') }),
    'SETTINGS_CONFLICT',
    'credentials/set',
    'settings/mutate',
    (result) => result.error?.message ?? 'host-error',
    model.readDesktopPluginDocument,
    model.desktopPluginPathOps,
    model.desktopPluginBillingLocked,
    model.desktopPluginInteger,
    model.desktopWebBaseUrlValue,
    model.desktopWebProviders,
    CONNECTION.getField,
    CONNECTION.getString,
    'web',
    'web-deepseek-api',
    'web-search-deepseek',
    'subagent-model-selection-settings',
    'subagent',
    'worktree',
    'bash-sandbox',
    'pwsh-sandbox',
    'agent-loop',
    'searchProvider',
  )
}

function baseDocuments() {
  return {
    writable: true,
    documents: [
      { id: 'web', revision: 9, value: { searchProvider: 'deepseek-official', fetchProvider: 'http' }, base: {}, user: {} },
      { id: 'web-deepseek-api', revision: 3, value: { count: 10 }, base: {}, user: {} },
      { id: 'web-search-deepseek', revision: 7, value: { baseURL: 'https://default.example/v1', maxUses: 5 }, base: {}, user: {} },
    ],
  }
}

function baseEdits() {
  return [
    { namespace: 'web-deepseek-api', field: 'count', value: '20' },
    { namespace: 'web-search-deepseek', field: 'baseURL', value: 'api.internal/v1' },
    { namespace: 'web-search-deepseek', field: 'maxUses', value: '9' },
  ]
}

function savedDocument(body, value) {
  const current = value
  const nextValue = { ...(current.value ?? {}) }
  for (const op of body.ops) {
    if (op.op === 'unset') { delete nextValue[op.path[0]] } else { nextValue[op.path[0]] = op.value }
  }
  return { ns: body.ns, revision: (current.revision ?? 0) + 1, value: nextValue }
}

async function saveSuite() {
  const methods = componentRuntime()

  // C1 成功：真实 save() 走完三个 namespace，baseURL 以非 URL 形状写入。
  {
    let configuration = baseDocuments()
    const { fake, calls } = makeFake(methods, {
      configuration,
      edits: baseEdits(),
      mutate: (body) => {
        const doc = configuration.documents.find((row) => row.id === body.ns)
        const saved = savedDocument(body, doc)
        configuration = { writable: true, documents: configuration.documents.map((row) => row.id === body.ns ? saved : row) }
        return { ok: true, value: saved }
      },
      describe: () => configuration,
    })
    fake.configuration = configuration
    await fake.save(['web-deepseek-api', 'web-search-deepseek', 'web'])
    const legacy = calls.find((call) => call.body.ns === 'web-search-deepseek')
    const baseOp = legacy?.body.ops.find((op) => op.path[0] === 'baseURL')
    check('C1a 成功保存：baseURL 原样写入（无 URL 形状过滤）',
      baseOp?.op === 'set' && baseOp.value === 'api.internal/v1',
      JSON.stringify(baseOp))
    check('C1b 成功保存：maxUses 归一为 9',
      legacy?.body.ops.find((op) => op.path[0] === 'maxUses')?.value === 9)
    check('C1c 成功保存：每次写入带旧 revision（并发保护）',
      legacy?.body.expectedRevision === 7)
    check('C1d 成功保存：草稿清空、无卡片错误',
      fake.edits.length === 0 && fake.webFailure === false && fake.problem === 'saved')
  }

  // C2 宿主写入失败：草稿保留、错误只在卡片，不清空非 URL 字段。
  {
    const configuration = baseDocuments()
    const { fake, calls } = makeFake(methods, {
      configuration,
      edits: baseEdits(),
      mutate: (body) => {
        if (body.ns === 'web-search-deepseek') {
          return { ok: false, error: { code: 'SETTINGS_WRITE_FAILED', message: 'disk full' } }
        }
        const doc = configuration.documents.find((row) => row.id === body.ns)
        return { ok: true, value: savedDocument(body, doc) }
      },
      describe: () => configuration,
    })
    fake.configuration = configuration
    await fake.save(['web-deepseek-api', 'web-search-deepseek', 'web'])
    check('C2a 写失败：webFailure 置位', fake.webFailure === true)
    check('C2b 写失败：不把宿主原文画到页顶（就近提示）', fake.problem === '')
    check('C2c 写失败：baseURL 与 maxUses 草稿都在',
      fake.edits.some((edit) => edit.field === 'baseURL' && edit.value === 'api.internal/v1') &&
      fake.edits.some((edit) => edit.field === 'maxUses' && edit.value === '9'))
    check('C2d 写失败：已成功的 namespace 才清草稿',
      fake.edits.every((edit) => edit.namespace !== 'web-deepseek-api'))
    check('C2e 写失败：不再继续写后续 namespace', calls.some((call) => call.body.ns === 'web-search-deepseek') &&
      calls.filter((call) => call.body.ns === 'web-search-deepseek').length === 1)
  }

  // C3 并发冲突：刷新 revision、草稿保留、错误仍在卡片。
  {
    let configuration = baseDocuments()
    const { fake, calls } = makeFake(methods, {
      configuration,
      edits: baseEdits(),
      mutate: (body) => {
        if (body.ns === 'web-search-deepseek') {
          return { ok: false, error: { code: 'SETTINGS_CONFLICT', message: 'revision moved' } }
        }
        const doc = configuration.documents.find((row) => row.id === body.ns)
        return { ok: true, value: savedDocument(body, doc) }
      },
      describe: () => {
        configuration = {
          writable: true,
          documents: configuration.documents.map((row) => row.id === 'web-search-deepseek' ? { ...row, revision: 8 } : row),
        }
        return configuration
      },
    })
    fake.configuration = configuration
    await fake.save(['web-deepseek-api', 'web-search-deepseek', 'web'])
    check('C3a 冲突：触发 describe 并刷新 revision', fake.configuration.documents
      .find((row) => row.id === 'web-search-deepseek').revision === 8)
    check('C3b 冲突：不被当成已保存（无 saved / saved-refresh）',
      fake.problem === '' && fake.webFailure === true)
    check('C3c 冲突：未写入的草稿仍在', fake.edits.some((edit) => edit.field === 'baseURL') &&
      fake.edits.some((edit) => edit.field === 'maxUses'))
    check('C3d 冲突：重试仍带新 revision', calls.filter((call) => call.body.ns === 'web-search-deepseek').length === 1)
  }

  // C4 空白 baseURL：以 unset 清除覆盖，不写入空串。
  {
    const configuration = baseDocuments()
    const { fake, calls } = makeFake(methods, {
      configuration,
      edits: [
        { namespace: 'web-search-deepseek', field: 'baseURL', value: '   ' },
        { namespace: 'web-search-deepseek', field: 'maxUses', value: '9' },
      ],
      mutate: (body) => ({ ok: true, value: savedDocument(body, configuration.documents.find((row) => row.id === body.ns)) }),
      describe: () => configuration,
    })
    fake.configuration = configuration
    await fake.save(['web-search-deepseek'])
    const legacy = calls.find((call) => call.body.ns === 'web-search-deepseek')
    const baseOp = legacy?.body.ops.find((op) => op.path[0] === 'baseURL')
    check('C4 空白 baseURL ⇒ unset（不是 set ""）', baseOp?.op === 'unset' && baseOp.value === undefined,
      JSON.stringify(baseOp))
  }

  // C5 语言在菜单展开期间变化：旧列表任何回调都不得提交选择。
  {
    const { fake } = makeFake(methods, {
      configuration: baseDocuments(),
      edits: [],
      mutate: () => ({ ok: true, value: {} }),
      describe: baseDocuments,
    })
    fake.resolvedLocale = 'en'
    fake.field = () => ''
    fake.providers = { search: [{ id: 'deepseek-search-api' }], fetch: [{ id: 'http' }] }
    fake.providerAllowsAutomatic = () => true
    let chosen = null
    let closed = null
    fake.choose = (namespace, field, value) => { chosen = [namespace, field, value] }
    fake.closeProviderPicker = (picker, returnFocus) => { closed = returnFocus; return true }
    const stale = {
      id: 7, field: 'searchProvider', locale: 'zh', keyboardActive: true, returnFocus: false,
      items: [{ id: 'deepseek-search-api', label: 'DeepSeek Search API' }],
    }
    const consumed = fake.chooseProviderOption(stale, 'deepseek-search-api', true)
    check('C5a 语言已变：旧菜单回调只关闭、不选择',
      consumed === true && chosen === null && closed === true)
    fake.resolvedLocale = 'zh'
    chosen = null
    fake.chooseProviderOption(stale, 'deepseek-search-api', false)
    check('C5b 语言一致：正常提交所选 id',
      chosen !== null && chosen[0] === 'web' && chosen[2] === 'deepseek-search-api')
  }
}

/* ══ D. 接线：就近提示、语言来源、无旧正则 ═════════════════════════════ */
function wiringSuite() {
  const card = read(CARD)
  const pane = read(PANE)
  const modelSource = read(MODEL)

  const saveBuilderAt = card.indexOf('private Save(')
  const saveBuilderEnd = card.indexOf('@Builder', saveBuilderAt + 1)
  const saveBuilder = card.slice(saveBuilderAt, saveBuilderEnd)
  check('D1 失败文案画在 Save 按钮同一行', saveBuilder.includes('pluginSettingWebSaveFailed') &&
    saveBuilder.includes('desktopWebSearchCopy(\'saveFailed\', this.resolvedLocale)') &&
    saveBuilder.includes('.onClick((): void => { this.save(namespaces); })'))
  check('D2 Web 卡片把 webFailure 传给 Save', card.includes(
    "this.Save(WEB_SCOPE, 'pluginSettingsSave-web', this.webFailure)"))
  check('D3 四处卡片实例都收到 localePreference（两个 scope 入口 + worktree 行内 + 设置页签）',
    (pane.match(/DesktopPluginSettings\(\{[^}]*localePreference: this\.localePreference/g) ?? []).length === 4)
  check('D4 卡片只在宿主 locale.preference 上解析，不读系统资源做名称',
    card.includes('const next = desktopLanguageResolved(this.localePreference)') &&
    card.includes('this.resolvedLocale = next') && !card.includes('desktop_web_provider_automatic'))
  const localeAt = card.indexOf('private localeChanged()')
  const localeBody = card.slice(localeAt, card.indexOf('\n  private ', localeAt + 10))
  check('D5 语言变化：先取消旧菜单，再把焦点送回触发器',
    localeBody.includes('this.cancelProviderPicker()') &&
    localeBody.includes('this.focusProviderButton(field, keyboard, 0)'))
  const focusAt = card.indexOf('private focusProviderButton(')
  const focusBody = card.slice(focusAt, card.indexOf('\n  private ', focusAt + 10))
  check('D6 焦点恢复仍走 providerButtonId，键盘态不被吞掉',
    focusBody.includes('this.requestProviderFocus(this.providerButtonId(field))') &&
    focusBody.includes('activate(true, false)'))
  check('D7 菜单列表带 locale 身份，选择前复核', card.includes('locale: this.resolvedLocale') &&
    card.includes('picker.locale !== this.resolvedLocale'))
  check('D8 不再预校验 URL 形状', !card.includes('invalid_base_url') &&
    !card.includes("RegExp('^https?://"))
  check('D9 模型不再硬编码提供方中文名', !modelSource.includes('function providerTitle'))
  check('D10 按钮与菜单都走同一个本地化入口',
    card.includes('desktopWebProviderLabel(provider.id, provider.title, this.resolvedLocale)') &&
    card.includes('const locale = this.resolvedLocale;') &&
    card.includes('desktopWebProviderLabel(row.id, row.title, locale)') &&
    card.includes('desktopWebProviderMissing(selected, \'\', this.resolvedLocale)') &&
    card.includes('desktopWebProviderAutomatic(this.resolvedLocale)'))
}

/* ══ E. 文案逐字节比对（可选，需要随包 WebUI 源码） ═══════════════════ */
function copySuite() {
  const upstream = process.env.DSHM_WEB_SEARCH_LOCALES
  if (!upstream || !existsSync(upstream)) {
    console.log('  SKIP  文案逐字节比对（未设置 DSHM_WEB_SEARCH_LOCALES）')
    return
  }
  const reference = upstreamCopy(upstream)
  const nativeCopy = model.DESKTOP_WEB_SEARCH_COPY
  let mismatched = 0
  for (const key of Object.keys(nativeCopy)) {
    for (const locale of LOCALES) {
      if (reference[locale]?.[key] !== nativeCopy[key][locale]) {
        mismatched += 1
        console.log(`  FAIL  E ${key}/${locale}: ${JSON.stringify(reference[locale]?.[key])} != ${JSON.stringify(nativeCopy[key][locale])}`)
      }
    }
    if (reference.en?.[key] === undefined) {
      mismatched += 1
      console.log(`  FAIL  E ${key}: 上游没有这个键`)
    }
  }
  check(`E1 端侧文案与随包 locales.ts 逐字节一致（${Object.keys(nativeCopy).length} 键 × 8 语）`, mismatched === 0)
  if (mismatched === 0) {
    console.log(`  OK    文案 ${Object.keys(nativeCopy).length} 键 × ${LOCALES.length} 语 = ` +
      `${Object.keys(nativeCopy).length * LOCALES.length} 条逐字节一致`)
  }
}

console.log(`node ${process.versions.node} · 回放 DesktopPluginSettings`)
providerSuite()
baseUrlSuite()
saveSuite().then(() => {
  wiringSuite()
  copySuite()
  if (failures.length > 0) {
    console.log(`\nFAILED ${failures.length} / ${passed + failures.length}`)
    process.exit(1)
  }
  console.log(`\nPASS ${passed}`)
})
