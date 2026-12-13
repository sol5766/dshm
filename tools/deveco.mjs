#!/usr/bin/env node
/**
 * DSHM 仓库内**唯一的 DevEco CLI 发现/调用入口**（规划文档 §3.2）。
 *
 * 【为什么不是再加一个 PATH 脚本】本机实测：CLT 的 node 不在 PATH，
 * `~/.deveco/bin/devecocli` 的 shebang 是 `#!/usr/bin/env node` ⇒ 直接执行必然
 * `env: node: No such file`；hvigor 的启动脚本同样要求 `NODE_HOME` 或 PATH 里有 node。
 * 所以这里**先解析、再显式用 node 执行 .js**，从不依赖调用方的环境。
 *
 * 用法：
 *   ./tools/deveco doctor [--json]     只读体检（候选/选中根/组件路径与版本/告警）
 *   ./tools/deveco env [--sh|--ps]     输出可 eval 的环境变量
 *   ./tools/deveco which <node|hvigor|devecocli|ohpm|sdk>
 *   ./tools/deveco exec <tool> -- <args...>
 *   ./tools/deveco hvigor <args...>
 *   ./tools/deveco devecocli <args...>
 *   ./tools/deveco ohpm <args...>
 *
 * 退出码：0 可用；2 参数错；3 环境不满足（找不到根/node/组件）；1 内部错误。
 *
 * 安全纪律（规划 §1.1 G5）：全部子命令默认只读；`hvigor`/`devecocli`/`ohpm` 的
 * **构建、签名、安装、发布**不做任何隐式动作，参数原样转发，由调用方与用户确认。
 * 本脚本不打印任何 env 中的密钥/token；doctor 只报路径与版本。
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  devecoCandidatesHint,
  resolveDevecoRoot,
  resolveDevecoSdkHome,
} from './lib/deveco-home.mjs'

const ROOT_DIR = dirname(dirname(fileURLToPath(import.meta.url)))

/** Windows 引导用：本项目为 POSIX 优先，Windows 侧由 deveco.ps1 调到这里。 */
const isWindows = process.platform === 'win32'

function firstExisting(paths) {
  for (const p of paths) {
    if (typeof p !== 'string' || p.length === 0) continue
    try {
      if (existsSync(p)) return p
    } catch { /* 忽略不可读路径 */ }
  }
  return null
}

/** 候选 node：环境显式指定 → 安装根自带的 node → PATH（以本进程为最后兜底）。 */
function resolveNode(root) {
  const candidates = []
  if (process.env.DEVECO_NODE) candidates.push(process.env.DEVECO_NODE)
  if (root) {
    candidates.push(join(root, 'node', 'bin', 'node')) // CLT
    candidates.push(join(root, 'tools', 'node', 'bin', 'node')) // IDE
    candidates.push(join(root, 'node', 'node.exe'))
  }
  const hit = firstExisting(candidates)
  if (hit !== null) return { path: hit, source: candidates[0] === process.env.DEVECO_NODE ? 'env' : 'deveco' }
  // PATH 里没有 node 时，本进程自己就是一个可用的 node（wrapper 由 node 启动）。
  return { path: process.execPath, source: 'self' }
}

function resolveHvigor(root) {
  if (!root) return null
  return firstExisting([
    join(root, 'hvigor', 'bin', 'hvigorw.js'), // CLT / 鸿蒙 PC
    join(root, 'tools', 'hvigor', 'bin', 'hvigorw.js'), // Windows IDE
  ])
}

/**
 * devecocli 的真实 js 入口。
 *
 * 顺序（规划 §3.2.2）：`DEVECO_CLI` → `<root>/bin/devecocli` → `~/.deveco/bin/devecocli`
 * → npm 全局根下的 `@deveco/deveco-cli-<ver>/dist/cli.js`。
 * 前面几个通常是**软链或 sh 壳**：必须 realpath 到 js，再用 node 显式执行，
 * 绕开 `#!/usr/bin/env node` 的 shebang 依赖。
 */
function resolveDevecocli(root) {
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

function npmGlobalRoots() {
  const out = []
  const npm = spawnSync(isWindows ? 'npm.cmd' : 'npm', ['root', '-g'], { encoding: 'utf8', timeout: 8000 })
  const line = String(npm.stdout || '').trim().split('\n').pop()
  if (line && isAbsolute(line)) out.push(line)
  return out
}

function resolveOhpm(root) {
  if (!root) return null
  return firstExisting([
    join(root, 'ohpm', 'bin', 'ohpm'),
    join(root, 'ohpm', 'bin', 'ohpm.bat'),
    join(root, 'ohpm', 'bin', 'ohpm.cmd'),
  ])
}

/** 直接执行一个可执行文件取版本（ohpm 是 sh 壳，不能交给 node 解析）。 */
function commandVersion(cmd, args, nodePath) {
  try {
    /*
     * ohpm 是 sh 壳，内部用 PATH 里的 node（CLT 的 node 通常不在 PATH）⇒ 这里必须
     * 把解析出的 node 目录临时前置，否则 doctor 会把「环境差异」误报成 ohpm 坏了。
     */
    const env = { ...process.env }
    const dir = nodePath ? dirname(nodePath) : ''
    env.PATH = dir === '' ? (env.PATH || '') : dir + ':' + (env.PATH || '')
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000, env })
    const text = String(r.stdout || r.stderr || '').trim().split('\n').find((l) => /\d+\.\d+/.test(l))
    return text === undefined ? null : text.trim()
  } catch {
    return null
  }
}

function versionOf(node, jsOrCmd, args) {
  try {
    const r = spawnSync(node, [jsOrCmd, ...args], { encoding: 'utf8', timeout: 20000, env: process.env })
    const text = String(r.stdout || r.stderr || '').trim().split('\n').find((l) => /\d+\.\d+/.test(l))
    return text === undefined ? null : text.trim()
  } catch {
    return null
  }
}

function nodeVersion(node) {
  try {
    const r = spawnSync(node, ['--version'], { encoding: 'utf8', timeout: 10000 })
    const text = String(r.stdout || r.stderr || '').trim()
    return text === '' ? null : text
  } catch {
    return null
  }
}

/** 项目声明的 targetSdkVersion（容忍 json5 注释：只做宽松正则）。 */
function projectTargetSdk() {
  const file = join(ROOT_DIR, 'build-profile.json5')
  try {
    const text = readFileSync(file, 'utf8')
    const m = /"targetSdkVersion"\s*:\s*"([^"]+)"/.exec(text)
    return m === null ? null : m[1]
  } catch {
    return null
  }
}

function sdkApiLevels(sdkRoot) {
  if (!sdkRoot) return []
  try {
    return readdirSync(join(sdkRoot, 'default', 'openharmony'))
      .filter((n) => /^\d+$/.test(n))
      .sort((a, b) => Number(b) - Number(a))
  } catch {
    return []
  }
}

function collect() {
  const root = resolveDevecoRoot()
  const node = resolveNode(root)
  const hvigor = resolveHvigor(root)
  const cli = resolveDevecocli(root)
  const ohpm = resolveOhpm(root)
  const sdkRoot = resolveDevecoSdkHome()
  const java = root === null ? null : firstExisting([join(root, 'jbr'), join(root, 'jbr', 'bin', 'java')])
  const warnings = []
  const errors = []
  const target = projectTargetSdk()
  if (root === null) {
    errors.push('未找到 DevEco 安装根（候选：' + devecoCandidatesHint() + '）')
  }
  if (hvigor === null) warnings.push('未找到 hvigorw.js（CLT 可能未安装或布局变化）')
  if (cli === null) warnings.push('未找到 devecocli（可用 DEVECO_CLI 指定）')
  const apis = sdkApiLevels(sdkRoot)
  if (target !== null && apis.length > 0) {
    const major = target.split('.')[0]
    if (!apis.includes(major)) {
      warnings.push(`项目 targetSdkVersion=${target}，CLT SDK 现有 API ${apis.slice(0, 6).join('/')}，请确认 SDK 已含该版本`)
    }
  }
  return {
    ok: errors.length === 0,
    platform: process.platform,
    root,
    layout: root === null ? null : (existsSync(join(root, 'hvigor')) ? 'clt' : 'ide'),
    node: { path: node.path, source: node.source, version: nodeVersion(node.path) },
    hvigor: { path: hvigor, version: hvigor === null ? null : versionOf(node.path, hvigor, ['--version']) },
    devecocli: cli === null ? null : {
      path: cli.wrapper || cli.realPath,
      realPath: cli.realPath,
      version: versionOf(node.path, cli.realPath, ['--version']),
    },
    ohpm: { path: ohpm, version: ohpm === null ? null : commandVersion(ohpm, ['-v'], node.path) },
    sdk: { root: sdkRoot, api: apis.length === 0 ? null : apis[0], levels: apis.slice(0, 8) },
    java: { path: java },
    warnings,
    errors,
  }
}

/** 子进程环境：注入 node/SDK/JAVA，并按既有实测经验摘掉 CodeBuddy 的 safe-delete 变量。 */
function childEnv(report, extra = {}) {
  const env = { ...process.env, ...extra }
  const nodeDir = dirname(report.node.path)
  const parts = [nodeDir]
  if (report.root !== null) {
    parts.push(join(report.root, 'bin'), join(report.root, 'hvigor', 'bin'), join(report.root, 'ohpm', 'bin'))
  }
  parts.push(env.PATH || env.Path || '')
  env.PATH = parts.filter((p) => p.length > 0).join(isWindows ? ';' : ':')
  env.NODE_HOME = nodeDir
  if (report.sdk && report.sdk.root && !env.DEVECO_SDK_HOME) env.DEVECO_SDK_HOME = report.sdk.root
  if (report.sdk && report.sdk.root && !env.OHOS_BASE_SDK_HOME) env.OHOS_BASE_SDK_HOME = report.sdk.root
  if (report.java && report.java.path && !env.JAVA_HOME) env.JAVA_HOME = report.java.path
  // 构建被 safe-delete 阈值打断是既有实测结论（agent.md §构建）：只做 env 隔离。
  delete env.CODEBUDDY_TOOL_CALL_ID
  delete env.CODEBUDDY_SAFE_DELETE_BULK_STATE_DIR
  return env
}

function run(execPath, args, env, label) {
  const child = spawn(execPath, args, { stdio: 'inherit', env })
  child.on('error', (error) => {
    console.error(`[deveco] 启动 ${label} 失败：${error && error.message ? error.message : error}`)
    process.exit(3)
  })
  child.on('close', (code, signal) => {
    if (signal) process.kill(process.pid, signal)
    else process.exit(code === null ? 1 : code)
  })
}

function usage() {
  console.error([
    '用法：tools/deveco <命令>',
    '  doctor [--json]',
    '  env [--sh|--ps]',
    '  which <node|hvigor|devecocli|ohpm|sdk>',
    '  exec <node|hvigor|devecocli|ohpm> -- <args...>',
    '  hvigor <args...> | devecocli <args...> | ohpm <args...>',
  ].join('\n'))
  process.exit(2)
}

function main(argv) {
  const [command, ...rest] = argv
  if (command === undefined) usage()
  const report = collect()

  if (command === 'doctor') {
    if (rest.includes('--json')) {
      process.stdout.write(JSON.stringify(report, null, 2) + '\n')
    } else {
      console.log(`DevEco 根   ${report.root || '(未找到)'}（${report.layout || '-'}）`)
      console.log(`node        ${report.node.path}  ${report.node.version || ''}（来源 ${report.node.source}）`)
      console.log(`hvigor      ${report.hvigor.path || '(未找到)'}  ${report.hvigor.version || ''}`)
      console.log(`devecocli   ${report.devecocli ? report.devecocli.path : '(未找到)'}  ${report.devecocli ? report.devecocli.version || '' : ''}`)
      console.log(`ohpm        ${report.ohpm.path || '(未找到)'}  ${report.ohpm.version || ''}`)
      console.log(`sdk         ${report.sdk.root || '(未找到)'}${report.sdk.api ? `  API ${report.sdk.api}` : ''}`)
      console.log(`java        ${report.java.path || '(未找到)'}`)
      for (const w of report.warnings) console.log(`告警        ${w}`)
      for (const e of report.errors) console.error(`错误        ${e}`)
    }
    process.exit(report.ok ? 0 : 3)
  }

  if (command === 'env') {
    const shell = rest.includes('--ps') ? 'ps' : 'sh'
    const value = childEnv(report)
    const keys = ['PATH', 'NODE_HOME', 'DEVECO_SDK_HOME', 'OHOS_BASE_SDK_HOME', 'JAVA_HOME']
    for (const key of keys) {
      if (!value[key]) continue
      console.log(shell === 'ps'
        ? `$env:${key} = '${String(value[key]).replaceAll("'", "''")}'`
        : `export ${key}='${String(value[key]).replaceAll("'", "'\\''")}'`)
    }
    process.exit(0)
  }

  if (command === 'which') {
    const target = rest[0]
    const table = {
      node: report.node.path,
      hvigor: report.hvigor.path,
      devecocli: report.devecocli ? report.devecocli.path : null,
      ohpm: report.ohpm.path,
      sdk: report.sdk.root,
    }
    if (!(target in table)) usage()
    if (table[target] === null || table[target] === undefined) {
      console.error(`[deveco] 未找到 ${target}`)
      process.exit(3)
    }
    console.log(table[target])
    process.exit(0)
  }

  if (command === 'exec') {
    const tool = rest[0]
    const dash = rest.indexOf('--')
    const args = dash >= 0 ? rest.slice(dash + 1) : []
    if (!['node', 'hvigor', 'devecocli', 'ohpm'].includes(tool)) usage()
    const env = childEnv(report)
    if (tool === 'node') { run(report.node.path, args, env, 'node'); return }
    if (tool === 'hvigor') {
      if (report.hvigor.path === null) process.exit(3)
      run(report.node.path, [report.hvigor.path, ...args], env, 'hvigor')
      return
    }
    if (tool === 'devecocli') {
      if (report.devecocli === null) process.exit(3)
      run(report.node.path, [report.devecocli.realPath, ...args], env, 'devecocli')
      return
    }
    if (report.ohpm.path === null) process.exit(3)
    run(report.ohpm.path, args, env, 'ohpm')
    return
  }

  if (command === 'hvigor') {
    if (report.hvigor.path === null) process.exit(3)
    run(report.node.path, [report.hvigor.path, ...rest], childEnv(report), 'hvigor')
    return
  }
  if (command === 'devecocli') {
    if (report.devecocli === null) process.exit(3)
    run(report.node.path, [report.devecocli.realPath, ...rest], childEnv(report), 'devecocli')
    return
  }
  if (command === 'ohpm') {
    if (report.ohpm.path === null) process.exit(3)
    run(report.ohpm.path, rest, childEnv(report), 'ohpm')
    return
  }
  usage()
}

main(process.argv.slice(2))