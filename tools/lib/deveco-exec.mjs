/**
 * 构建脚本调用 DevEco 组件的**唯一出口**（M3）。
 *
 * 【为什么不再 `spawnSync('devecocli', …)`】那样要求 PATH 里有 `devecocli`，
 * 而它转手又要 PATH 里有 node（shebang `#!/usr/bin/env node`）。本机实测的两条断点：
 *   · CLT 的 node 不在 PATH ⇒ `env: node: No such file or directory`；
 *   · `devecocli` 只装在 `~/.deveco/bin`，非登录 shell 里根本找不到，
 *     `spawnSync` 于是 `status=null`，旧代码只报「失败（exit=null）」，看不出根因。
 * 这里统一走 `buildCommand()`：解析 → 用**显式 node + .js** 起进程，调用方与环境无关。
 *
 * 【纪律】本模块只负责"怎么起进程"，不替调用方决定跑什么参数：
 * 构建、签名、安装、发布仍由各构建脚本显式传参。
 */
import { spawn, spawnSync } from 'node:child_process'
import { buildCommand, toolEnv } from './deveco-components.mjs'

const TOOL_LABEL = {
  node: 'node',
  hvigor: 'hvigor',
  devecocli: 'devecocli',
  ohpm: 'ohpm',
}

/** 组件不可用时抛出的错误（带可执行的修复建议，而不是一个 null exit）。 */
function missingToolError(tool) {
  return new Error(
    `找不到 ${TOOL_LABEL[tool] || tool}：DevEco 安装根/组件不可用。`
    + '先跑 `./tools/deveco doctor` 看解析结果；可用 DEVECO_HOME / DEVECO_CLI 显式指定。')
}

/**
 * 同步执行（stdio inherit）。失败即抛错，错误信息区分「起不来」与「跑失败」。
 *
 * @param {'node'|'hvigor'|'devecocli'|'ohpm'} tool
 * @param {string[]} args
 * @param {{env?: NodeJS.ProcessEnv, cwd?: string, capture?: boolean}} [options]
 * @returns {{status: number, stdout: string, stderr: string}}
 */
export function runTool(tool, args, options = {}) {
  const cmd = buildCommand(tool, args)
  if (cmd === null) throw missingToolError(tool)
  const env = options.env ?? toolEnv()
  const r = spawnSync(cmd.command, cmd.args, {
    cwd: options.cwd,
    env,
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
  })
  if (r.error) throw new Error(`${TOOL_LABEL[tool]} 无法执行：${r.error.message}`)
  if (r.status !== 0) {
    throw new Error(`${TOOL_LABEL[tool]} ${args.join(' ')} 失败（exit=${r.status}）`)
  }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

/** 只探版本：成功返回版本行，失败返回 null（不抛错，供 doctor/门禁使用）。 */
export function probeTool(tool, args = ['--version']) {
  const cmd = buildCommand(tool, args)
  if (cmd === null) return null
  const r = spawnSync(cmd.command, cmd.args, {
    env: toolEnv(), encoding: 'utf8', timeout: 30000,
  })
  if (r.error || r.status !== 0) return null
  const text = String(r.stdout || r.stderr || '').trim()
  return text === '' ? null : text.split('\n')[0].trim()
}

/** 异步执行（长任务，保留流式输出）；返回 Promise<number>。 */
export function runToolAsync(tool, args, options = {}) {
  return new Promise((resolve, reject) => {
    const cmd = buildCommand(tool, args)
    if (cmd === null) { reject(missingToolError(tool)); return }
    const child = spawn(cmd.command, cmd.args, {
      cwd: options.cwd,
      env: options.env ?? toolEnv(),
      stdio: options.stdio ?? 'inherit',
    })
    child.on('error', (error) => reject(new Error(`${TOOL_LABEL[tool]} 无法执行：${error.message}`)))
    child.on('close', (code) => resolve(code === null ? 1 : code))
  })
}
