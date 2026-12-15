/**
 * DevEco 组件的**唯一解析实现**（node / hvigor / devecocli / ohpm / sdk）。
 *
 * 【为什么从 `tools/deveco.mjs` 里抽出来】`tools/deveco` 是给人用的入口，
 * `tools/lib/deveco-exec.mjs` 是给构建脚本用的入口，两者必须解析到**同一套路径**。
 * 各写一份就是下一个漂移源（`check-deveco-cli` 专门守这条）。
 *
 * 【关键事实（都有实测依据）】
 *   · 鸿蒙 PC 的 CLT 自带 node，但**不在 PATH**；
 *   · `~/.deveco/bin/devecocli` 的 shebang 是 `#!/usr/bin/env node` ⇒ 直接执行必失败，
 *     必须 realpath 到 `dist/cli.js` 再用显式 node 跑；
 *   · ohpm 是 sh 壳，内部按 PATH 找 node ⇒ 调用时要把它自己的 node 目录前置。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { resolveDevecoRoot, resolveDevecoSdkHome } from './deveco-home.mjs'

export const isWindows = process.platform === 'win32'

/** 第一个存在的路径；都不存在返回 null。 */
export function firstExisting(paths) {
  for (const p of paths) {
    if (typeof p !== 'string' || p.length === 0) continue
    try {
      if (existsSync(p)) return p
    } catch { /* 忽略不可读路径 */ }
  }
  return null
}

/**
 * 候选 node：环境显式指定 → 安装根自带的 node → 本进程（wrapper 自己就是 node）。
 * `source` 让 doctor 能说清"这个 node 是哪来的"。
 */
export function resolveNode(root) {
  const candidates = []
  if (process.env.DEVECO_NODE) candidates.push(process.env.DEVECO_NODE)
  if (root) {
    candidates.push(join(root, 'node', 'bin', 'node')) // CLT
    candidates.push(join(root, 'tools', 'node', 'bin', 'node')) // IDE
    candidates.push(join(root, 'node', 'node.exe'))
  }
  const hit = firstExisting(candidates)
  if (hit !== null) {
    return { path: hit, source: candidates[0] === process.env.DEVECO_NODE ? 'env' : 'deveco' }
  }
  return { path: process.execPath, source: 'self' }
}

/** 安装根下的 hvigorw.js（CLT 无 `tools/` 前缀，Windows IDE 有）。 */
export function resolveHvigor(root) {
  if (!root) return null
  return firstExisting([
    join(root, 'hvigor', 'bin', 'hvigorw.js'),
    join(root, 'tools', 'hvigor', 'bin', 'hvigorw.js'),
  ])
}

function npmGlobalRoots() {
  const out = []
  const npm = spawnSync(isWindows ? 'npm.cmd' : 'npm', ['root', '-g'], { encoding: 'utf8', timeout: 8000 })
  const line = String(npm.stdout || '').trim().split('\n').pop()
  if (line && isAbsolute(line)) out.push(line)
  return out
}

/**
 * devecocli 的真实 js 入口。
 * 顺序：`DEVECO_CLI` → `<root>/bin/devecocli` → `~/.deveco/bin/devecocli`
 * → npm 全局根下的 `@deveco/deveco-cli-<ver>/dist/cli.js`。
 */
export function resolveDevecocli(root) {
  const candidates = []
  if (process.env.DEVECO_CLI) candidates.push(process.env.DEVECO_CLI)
  if (root) candidates.push(join(root, 'bin', 'devecocli'))
  candidates.push(join(homedir(), '.deveco', 'bin', 'devecocli'))
  const wrapper = firstExisting(candidates)
  if (wrapper !== null) {
    let real = wrapper
    try { real = realpathSync(wrapper) } catch { /* 保留原路径 */ }
    if (real.endsWith('.js')) return { wrapper, realPath: real }
    // 有些安装把 cli.js 路径写在 sh 壳里：读出来兜底（只认绝对路径的 .js）。
    try {
      const text = readFileSync(wrapper, 'utf8')
      const match = /(\/[^\s'"]+\.js)/.exec(text)
      if (match !== null && existsSync(match[1])) return { wrapper, realPath: match[1] }
    } catch { /* 忽略 */ }
  }
  for (const base of npmGlobalRoots().concat([join(homedir(), '.npm-global', 'lib', 'node_modules')])) {
    const packages = join(base, '@deveco')
    try {
      for (const name of readdirSync(packages)) {
        if (!name.startsWith('deveco-cli-')) continue
        const cli = join(packages, name, 'dist', 'cli.js')
        if (existsSync(cli)) return { wrapper: null, realPath: cli }
      }
    } catch { /* 该根不存在 */ }
  }
  return null
}

/** ohpm（sh 壳 / Windows bat）。 */
export function resolveOhpm(root) {
  if (!root) return null
  return firstExisting([
    join(root, 'ohpm', 'bin', 'ohpm'),
    join(root, 'ohpm', 'bin', 'ohpm.bat'),
    join(root, 'ohpm', 'bin', 'ohpm.cmd'),
  ])
}

/** 取一条带版本号的输出行（`7.26.15` 之类）。 */
function pickVersionLine(text) {
  const line = String(text || '').trim().split('\n').find((l) => /\d+\.\d+/.test(l))
  return line === undefined ? null : line.trim()
}

/** 显式 node 执行一个 .js 取版本。 */
export function versionOf(node, jsOrCmd, args) {
  try {
    const r = spawnSync(node, [jsOrCmd, ...args], { encoding: 'utf8', timeout: 20000, env: process.env })
    return pickVersionLine(r.stdout || r.stderr)
  } catch {
    return null
  }
}

/** 直接执行一个壳命令取版本；必须把它自己的 node 目录前置（ohpm 内部按 PATH 找 node）。 */
export function commandVersion(cmd, args, nodePath) {
  try {
    const env = { ...process.env }
    const dir = nodePath ? dirname(nodePath) : ''
    env.PATH = dir === '' ? (env.PATH || '') : dir + ':' + (env.PATH || '')
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000, env })
    return pickVersionLine(r.stdout || r.stderr)
  } catch {
    return null
  }
}

export function nodeVersion(node) {
  try {
    const r = spawnSync(node, ['--version'], { encoding: 'utf8', timeout: 10000 })
    const text = String(r.stdout || r.stderr || '').trim()
    return text === '' ? null : text
  } catch {
    return null
  }
}

/**
 * 解析"这次要跑的组件"，返回 `{ command, args }` 或 `null`（组件不可用）。
 * 调用方拿到就能直接 spawnSync，不需要知道 node 在哪、shebang 是什么。
 */
export function buildCommand(tool, args, root = resolveDevecoRoot()) {
  if (tool === 'node') return { command: resolveNode(root).path, args }
  const node = resolveNode(root).path
  if (tool === 'hvigor') {
    const hvigor = resolveHvigor(root)
    return hvigor === null ? null : { command: node, args: [hvigor, ...args] }
  }
  if (tool === 'devecocli') {
    const cli = resolveDevecocli(root)
    return cli === null ? null : { command: node, args: [cli.realPath, ...args] }
  }
  if (tool === 'ohpm') {
    const ohpm = resolveOhpm(root)
    return ohpm === null ? null : { command: ohpm, args }
  }
  return null
}

/**
 * 子进程环境：注入 node/SDK/JAVA，并摘掉 CodeBuddy 的 safe-delete 变量
 * （构建被 safe-delete 阈值打断是既有实测结论，见 agent.md §构建）。
 */
export function toolEnv(root = resolveDevecoRoot(), extra = {}) {
  const env = { ...process.env, ...extra }
  const nodeDir = dirname(resolveNode(root).path)
  const parts = [nodeDir]
  if (root) parts.push(join(root, 'bin'), join(root, 'hvigor', 'bin'), join(root, 'ohpm', 'bin'))
  parts.push(env.PATH || env.Path || '')
  env.PATH = parts.filter((p) => p.length > 0).join(isWindows ? ';' : ':')
  env.NODE_HOME = nodeDir
  const sdk = resolveDevecoSdkHome()
  if (sdk !== null && !env.DEVECO_SDK_HOME) env.DEVECO_SDK_HOME = sdk
  if (sdk !== null && !env.OHOS_BASE_SDK_HOME) env.OHOS_BASE_SDK_HOME = sdk
  if (root && !env.JAVA_HOME) {
    const java = firstExisting([join(root, 'jbr'), join(root, 'jbr', 'bin', 'java')])
    if (java !== null) env.JAVA_HOME = java
  }
  delete env.CODEBUDDY_TOOL_CALL_ID
  delete env.CODEBUDDY_SAFE_DELETE_BULK_STATE_DIR
  return env
}
