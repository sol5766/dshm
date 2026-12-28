#!/usr/bin/env node
// Offline source permission and reason checks.
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { permissions, assertPermissions } from './lib/permission-surface.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO = join(HERE, '..')

/**
 * 【2026-10-29 补齐 phone】此前本门禁**只读 entry** ⇒ phone 权限增删、乱序、改 reason、
 * reason 指向空资源，全部可以静默通过（CI 也只跑这一个脚本）。而 AGENTS.md 的口径是
 * "entry / tablet / phone 的权限面逐条钉死"——两侧都必须各有自己的 EXPECTED。
 */
const MODULES = {
  entry: {
    moduleJson5: 'entry/src/main/module.json5',
    stringJson: 'entry/src/main/resources/base/element/string.json',
  },
  phone: {
    moduleJson5: 'phone/src/main/module.json5',
    stringJson: 'phone/src/main/resources/base/element/string.json',
  },
  /*
   * 【2026-11-27 三端拆分】entry 只承载 2in1；tablet 独立成 HAP（deviceTypes=tablet）。
   * tablet 独立权限面 17 条（与 entry 共享大部分常规权限，无 2in1-only 项）。
   */
  tablet: {
    moduleJson5: 'tablet/src/main/module.json5',
    stringJson: 'tablet/src/main/resources/base/element/string.json',
  },
}
// 保留旧名给自检与其它引用（都指 entry）
const MODULE_JSON5 = MODULES.entry.moduleJson5
const STRING_JSON = MODULES.entry.stringJson

const {entry: EXPECTED, phone: PHONE_EXPECTED, tablet: TABLET_EXPECTED} = permissions

/** 未获批准的全盘路径权限（片段拼接 ⇒ 本文件源码里没有完整字面量）。 */
const RETIRED = [
  'ohos.permission.' + 'READ_WRITE_' + 'USER_FILE',
  /*
   * 2026-11-11：`ACCESS_USER_FULL_DISK` 已获批并从退役词表移除。
   * 判据改为「entry 声明必须在发布 Profile 的 allowed-acls 里」——由 build-agc 按 Profile 实测校验，
   * 不再用「这一条永远不许出现」的静态禁令（那会把已批准的权限也挡掉）。
   */
]

/** 全仓文本扫描的范围与跳过项（产物目录不进判据：它们是生成物，源码面才是唯一事实源）。 */
const SCAN_EXTS = new Set([
  '.mjs', '.cjs', '.js', '.mts', '.cts', '.ts', '.ets', '.json', '.json5', '.md',
  '.ps1', '.sh', '.py', '.yml', '.yaml', '.txt', '.css', '.html', '.gitignore', '.h', '.cpp', '.cmake',
])
const SCAN_SKIP_DIRS = new Set([
  '.git', 'dist', 'build', 'oh_modules', 'node_modules', 'third_party', '.hvigor', '.idea', '.research',
])
const SCAN_MAX_BYTES = 4 * 1024 * 1024

/**
 * 把 JSON5 揉成 JSON.parse 能吃的东西：剥 `/* *\/` 与 `//` 注释、去尾随逗号。
 * 故意只做这两件事（本仓的 `module.json5` 就用到这两样），不做通用 JSON5 实现。
 */
export function toStrictJson(text) {
  let out = ''
  let i = 0
  let quote = null
  while (i < text.length) {
    const c = text[i]
    if (quote) {
      out += c
      if (c === '\\') {
        out += text[i + 1] ?? ''
        i += 2
        continue
      }
      if (c === quote) quote = null
      i++
      continue
    }
    if (c === '"' || c === "'") {
      quote = c
      out += c
      i++
      continue
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end === -1 ? text.length : end + 2
      // 块注释替换成等量空白里的一个换行，避免把相邻 token 粘起来
      out += '\n'
      continue
    }
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end
      continue
    }
    out += c
    i++
  }
  // 去尾随逗号（`, }` / `, ]`）
  return out.replace(/,(\s*[}\]])/g, '$1')
}

/**
 * 判据 ①②：纯函数，真跑与自检走**同一份**。返回问题串数组（空 = 绿）。
 * `permKeys` = `base/element/string.json` 里 `perm_*` 的键集合。
 */
export function checkModuleText(moduleText, stringEntries, expected = EXPECTED) {
  const problems = []
  let mod
  try {
    mod = JSON.parse(toStrictJson(moduleText))
  } catch (e) {
    return [`module.json5 解析失败（注释/尾随逗号剥完仍不是合法 JSON）：${String(e)}`]
  }
  const list = mod?.module?.requestPermissions
  if (!Array.isArray(list)) return ['module.requestPermissions 不是数组']

  const names = list.map((p) => p?.name)
  if (list.length !== expected.length) {
    problems.push(`requestPermissions 条数 = ${list.length}，必须是 ${expected.length} 条`)
  }
  for (let i = 0; i < Math.max(list.length, expected.length); i++) {
    if (names[i] !== expected[i]) {
      problems.push(`第 ${i + 1} 条 = ${JSON.stringify(names[i] ?? null)}，期望 ${JSON.stringify(expected[i] ?? null)}`)
    }
  }

  const referenced = new Set()
  for (const [i, p] of list.entries()) {
    const at = `第 ${i + 1} 条（${p?.name ?? '?'}）`
    const reason = p?.reason
    if (typeof reason !== 'string' || !reason.startsWith('$string:')) {
      problems.push(`${at} 的 reason 不是 "$string:<key>" 形态：${JSON.stringify(reason ?? null)}`)
    } else {
      const key = reason.slice('$string:'.length)
      referenced.add(key)
      const value = stringEntries.get(key)
      if (!value) problems.push(`${at} 的 reason 指向的字符串资源 ${key} 不存在或为空（装得上但解释不了，且会留孤儿）`)
    }
    const scene = p?.usedScene
    if (!scene || !Array.isArray(scene.abilities) || scene.abilities.length === 0) {
      problems.push(`${at} 缺 usedScene.abilities`)
    }
    if (!scene || (scene.when !== 'always' && scene.when !== 'inuse')) {
      problems.push(`${at} 的 usedScene.when 既不是 always 也不是 inuse：${JSON.stringify(scene?.when ?? null)}`)
    }
  }

  const permKeys = [...stringEntries.keys()].filter((k) => k.startsWith('perm_'))
  for (const k of permKeys) {
    if (!referenced.has(k)) problems.push(`string.json 里的 ${k} 是孤儿（没有任何权限引用它）—— 撤条目时要把 reason 一起删掉`)
  }
  return problems
}

/** 判据 ③：纯函数，返回命中的禁用标识符。 */
export function findRetired(text) {
  return RETIRED.filter((name) => text.includes(name))
}

/** 递归收集待扫文本文件（相对 REPO 的 posix 路径）。 */
function listTextFiles(dir, out = [], depth = 0) {
  if (depth > 12) return out
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      if (SCAN_SKIP_DIRS.has(e.name)) continue
      listTextFiles(full, out, depth + 1)
      continue
    }
    if (!e.isFile()) continue
    if (e.name.startsWith('.') && e.name !== '.gitignore') continue
    if (!SCAN_EXTS.has(extname(e.name).toLowerCase())) continue
    try {
      if (statSync(full).size > SCAN_MAX_BYTES) continue
    } catch {
      continue
    }
    out.push(relative(REPO, full).replace(/\\/g, '/'))
  }
  return out
}

function readStringEntries(stringJson = STRING_JSON) {
  const raw = readFileSync(join(REPO, stringJson), 'utf8')
  const parsed = JSON.parse(raw)
  const map = new Map()
  for (const it of parsed?.string ?? []) map.set(it.name, it.value ?? '')
  return map
}

function selfTest() {
  const reasonKeys = [
    'perm_watch_nearby',
    'perm_writable_code_memory_reason',
    'perm_internet_reason',
    'perm_keep_background_reason',
    'perm_prepare_terminate_reason',
    'perm_external_native_reason',
    'perm_file_access_persist_reason',
    'perm_custom_sandbox_reason',
    'perm_ignore_library_validation_reason',
    'perm_executable_memory_reason',
    'perm_store_persist_reason',
    'perm_vibrate_reason',
    'perm_read_pasteboard_reason',
    'perm_documents_directory_reason',
    'perm_download_directory_reason',
    'perm_desktop_directory_reason',
    /* 2026-12-15：entry（2in1）全盘权限评审通过。 */
    'perm_full_disk_reason',
    'perm_microphone_reason',
    'perm_get_network_info_reason',
    'perm_running_lock_reason',
    /* 2026-11-20：WINDOW_TOPMOST 的 reason（自检样本必须同步，否则「真条数」用例自红）。 */
    'perm_pet_topmost_reason',
    /* 2026-12-07：USE_FLOAT_BALL（三端新增，追加在期望列表末尾）。 */
    'perm_float_ball_reason',
    /* 2026-12-11：PRIVACY_WINDOW（normal/system_grant，声明即授）。 */
    'perm_privacy_window_reason',
    /* 2026-12-20：悬浮球握持感知（DETECT_GESTURE，entry 与 tablet 各一条，normal 无需 ACL）。 */
    'perm_detect_gesture_reason',
    /* 2026-12-16：电脑控制 CUA（CONTROL_DEVICE、CUSTOM_SCREEN_CAPTURE 均仅 entry/2in1）。 */
    'perm_computer_control_reason',
    'perm_screen_capture_reason',
    /* 2026-12-19：SET_WINDOW_TRANSPARENT（entry/tablet 追加在末尾，normal/system_grant）。 */
    'perm_window_transparent_reason',
    /* 2026-12-22：PC/2in1 本地应用调测权限（ALLOW_USE_BM / LOCAL_DEBUG_OTHER_APPS，仅 entry）。 */
    'perm_allow_use_bm_reason',
    'perm_local_debug_other_apps_reason',
    /* 2026-12-23：EXEC_PUBLIC_CLI_TOOL（normal/system_grant，仅 entry/2in1，无需 ACL）。 */
    'perm_exec_public_cli_tool_reason',
  ]
  const strEntries = new Map(reasonKeys.map((key) => [key, 'x']))
  // Both nearby channels share the same permission explanation.
  const reasonIndex = i => Math.max(0, i - 1)
  const reason = (i) => [...strEntries.keys()][reasonIndex(i)]
  const synth = (names, reasonOf = (i) => reason(i)) => {
    const items = names.map((n, i) =>
      `{ "name": ${JSON.stringify(n)}, "reason": "$string:${reasonOf(i)}", "usedScene": { "abilities": ["EntryAbility"], "when": "always" } }`)
    return `{ "module": { "requestPermissions": [\n${items.join(',\n')}\n] } }`
  }

  const good = synth(EXPECTED)
  const cases = [
    { name: '真·' + EXPECTED.length + ' 条（必须判绿）', text: good, want: 0 },
    { name: '少一条（删 MICROPHONE ⇒ 必须判红）', text: synth(EXPECTED.slice(0, EXPECTED.length - 1)), want: 1 },
    { name: '多一条（再加一条 ⇒ 必须判红）', text: synth([...EXPECTED, 'ohos.permission.MANAGE_MISSIONS']), want: 1 },
    {
      name: '换一条（KEEP_BACKGROUND_RUNNING → 别的 ⇒ 必须判红）',
      text: synth(EXPECTED.map((n) => (n === 'ohos.permission.KEEP_BACKGROUND_RUNNING' ? 'ohos.permission.RUNNING_LOCK' : n))),
      want: 1,
    },
    { name: '全盘权限冒充受控 ACL ⇒ 必须判红', text: synth([...EXPECTED.slice(0, 7), RETIRED[0]]), want: 1 },
    { name: 'reason 指向不存在的字符串 ⇒ 必须判红', text: synth(EXPECTED, (i) => (i === 3 ? 'perm_gone_reason' : reason(i))), want: 1 },
  ]
  let failed = 0
  for (const c of cases) {
    const got = checkModuleText(c.text, strEntries).length
    const ok = c.want === 0 ? got === 0 : got > 0
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${c.name}（问题数 ${got}）`)
    if (!ok) failed++
  }
  /*
   * 【2026-10-29 新增】phone 侧变异体：这一侧此前完全不在判据里 ⇒ 必须证明
   * "phone 少一条 / 多一条"真的会判红，否则补进来的只是形式。
   */
  /*
   * phone 的 reason 表必须**恰好**覆盖 PHONE_EXPECTED 的下标（synth 按下标取 reason）。
   * 2026-10-31（docs/328）：删掉 GET/SET_NETWORK_INFO 后这里若不同步，
   * 合成用例会因计数错位把"真条数"判红 —— 自检当场抓到了。
   * 2026-11-04：17/9 收口后又漏了 GET_NETWORK_INFO / RUNNING_LOCK，自检再次判红。
   */
  const phoneStrEntries = new Map([
    ['perm_watch_nearby', 'x'],
    ['perm_internet_reason', 'x'], ['perm_keep_background_reason', 'x'],
    ['perm_file_access_persist_reason', 'x'], ['perm_store_persist_reason', 'x'],
    ['perm_vibrate_reason', 'x'], ['perm_read_pasteboard_reason', 'x'],
    ['perm_microphone_reason', 'x'],
    ['perm_get_network_info_reason', 'x'], ['perm_running_lock_reason', 'x'],
    /* 2026-12-07：USE_FLOAT_BALL（追加在 PHONE_EXPECTED 末尾）。 */
    ['perm_float_ball_reason', 'x'],
    ['perm_privacy_window_reason', 'x'],
  ])
  const phoneSynth = (names) => synth(names, (i) => [...phoneStrEntries.keys()][reasonIndex(i)])
  const phoneCases = [
    { name: 'phone 真·13 条（必须判绿）', text: phoneSynth(PHONE_EXPECTED), want: 0 },
    { name: 'phone 少一条（删 RUNNING_LOCK ⇒ 必须判红）', text: phoneSynth(PHONE_EXPECTED.slice(0, -1)), want: 1 },
    { name: 'phone 多一条（再加一条 ⇒ 必须判红）', text: phoneSynth([...PHONE_EXPECTED, 'ohos.permission.ACCESS_BLUETOOTH']), want: 1 },
    {
      name: 'phone 换序（VIBRATE 与 READ_PASTEBOARD 对调 ⇒ 必须判红）',
      text: phoneSynth(PHONE_EXPECTED.map((n) => (n === 'ohos.permission.VIBRATE' ? 'ohos.permission.READ_PASTEBOARD'
        : n === 'ohos.permission.READ_PASTEBOARD' ? 'ohos.permission.VIBRATE' : n))),
      want: 1,
    },
  ]
  for (const c of phoneCases) {
    const got = checkModuleText(c.text, phoneStrEntries, PHONE_EXPECTED).length
    const ok = c.want === 0 ? got === 0 : got > 0
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${c.name}（问题数 ${got}）`)
    if (!ok) failed++
  }

  // ③ 的变异体：禁用标识符自己（片段拼出来，写出去的样例里才是完整体）
  const hit = findRetired(`  { "name": "${RETIRED[0]}" }`)
  const miss = findRetired('  { "name": "ohos.permission.INTERNET" }')
  for (const [label, got, want] of [
    ['扫到禁用标识符（必须判红）', hit.length, 1],
    ['普通权限之一（必须判绿）', miss.length, 0],
  ]) {
    const ok = got === want
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}（命中 ${got}）`)
    if (!ok) failed++
  }
  if (failed > 0) {
    console.error(`\n❌ 自检失败：${failed} 个变异体没判对。`)
    process.exit(1)
  }
  console.log('\n✅ 自检通过：entry/phone 的少一条 / 加一条 / 换序 / 禁用条目 / 坏 reason / 禁用标识符 全部判红，真·' + EXPECTED.length + '/' + PHONE_EXPECTED.length + ' 条判绿。')
  process.exit(0)
}

if (process.argv.includes('--self-test')) selfTest()

console.log('# 门禁：entry/tablet/phone 权限面（三端含 USE_FLOAT_BALL）\n')

/*
 * 两个模块各判各的：EXPECTED 条目不同、reason 字符串在不同 string.json 里，
 * 任何一侧红都判红（以前只有 entry 进判据 ⇒ phone 是保护真空）。
 */
const MODULE_EXPECT = { entry: EXPECTED, tablet: TABLET_EXPECTED, phone: PHONE_EXPECTED }
const problems = []
const perModule = {}
for (const [name, cfg] of Object.entries(MODULES)) {
  const moduleText = readFileSync(join(REPO, cfg.moduleJson5), 'utf8')
  const stringEntries = readStringEntries(cfg.stringJson)
  const moduleProblems = checkModuleText(moduleText, stringEntries, MODULE_EXPECT[name])
  perModule[name] = moduleProblems
  for (const p of moduleProblems) problems.push(`[${name}] ${p}`)
}

assertPermissions('hostruntime', JSON.parse(toStrictJson(readFileSync(join(REPO, 'hostruntime/src/main/module.json5'), 'utf8'))).module)
const files = listTextFiles(REPO)
const banned = []
for (const rel of files) {
  let text
  try {
    text = readFileSync(join(REPO, rel), 'utf8')
  } catch {
    continue
  }
  /* 历史档豁免：2026-11-18 文档体系重整后，原 `docs/223-*` 移入 `docs/archive/`，
     两处路径都要认，否则归档当天就会假红。 */
  const docKey = rel.replace(/^docs\/archive\//, 'docs/')
  if (docKey === 'docs/223-ACCESS_USER_FULL_DISK权限申请回复（DSHM-PC本地AI编程工作台）.md') continue
  for (const name of findRetired(text)) banned.push({ rel, name })
}

for (const [name, list] of Object.entries(perModule)) {
  const countRed = list.some((p) => p.includes('条数'))
  const orphanRed = list.some((p) => p.includes('孤儿'))
  console.log(`  ① [${name}] requestPermissions：${countRed ? '红' : `${MODULE_EXPECT[name].length} 条、逐条对得上`}`
    + `　② reason：${orphanRed ? '有孤儿（红）' : '无孤儿'}`)
}
console.log(`  ③ 已删除标识符扫描：${files.length} 个文本文件，命中 ${banned.length} 处`)
console.log('')

if (problems.length === 0 && banned.length === 0) {
  console.log(`✅ 通过：entry ${EXPECTED.length} 条 / tablet ${TABLET_EXPECTED.length} 条 / phone ${PHONE_EXPECTED.length} 条、reason 无孤儿、退役词表 0 命中。`)
  console.log('   ACL/设备类型以发布 Profile 与 SDK 权限表为准，由 build-agc 实测校验（含 7014 越界）。')
  process.exit(0)
}
for (const p of problems) console.error(`❌ ${p}`)
for (const b of banned) console.error(`❌ ${b.rel}：出现了已永久删除的受限条目 ${b.name}`)
console.error('\n   当前权限面固定为 entry ' + EXPECTED.length + ' / tablet ' + TABLET_EXPECTED.length + ' / phone ' + PHONE_EXPECTED.length + '；不能声明未获批准的额外 ACL。')
process.exit(1)
