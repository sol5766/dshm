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
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  devecoCandidatesHint,
  resolveDevecoRoot,
  resolveDevecoSdkHome,
} from './lib/deveco-home.mjs'
import {
  commandVersion,
  firstExisting,
  nodeVersion,
  resolveDevecocli,
  resolveHvigor,
  resolveNode,
  resolveOhpm,
  toolEnv,
  versionOf,
} from './lib/deveco-components.mjs'

const ROOT_DIR = dirname(dirname(fileURLToPath(import.meta.url)))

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

/**
 * SDK 版本信息（兼容两种布局）：
 *   · 旧式/IDE 布局：sdk/default/openharmony/<数字 API 目录>
 *   · 鸿蒙 PC CLT 布局：sdk/default/openharmony/{ets,js,native,previewer,toolchains}，
 *     API 版本在 ets/oh-uni-package.json（apiVersion / platformVersion / version）。
 */
function sdkVersionInfo(sdkRoot) {
  const empty = { api: null, levels: [], version: null, source: '' }
  if (!sdkRoot) return empty
  const oh = join(sdkRoot, 'default', 'openharmony')
  try {
    const numeric = readdirSync(oh)
      .filter((n) => /^\d+$/.test(n))
      .sort((a, b) => Number(b) - Number(a))
    if (numeric.length > 0) {
      return { api: numeric[0], levels: numeric, version: null, source: 'versioned-dir' }
    }
  } catch {
    return empty
  }
  const candidates = [
    join(oh, 'ets', 'oh-uni-package.json'),
    join(oh, 'toolchains', 'oh-uni-package.json'),
    join(oh, 'native', 'oh-uni-package.json'),
  ]
  for (const file of candidates) {
    try {
      if (!existsSync(file)) continue
      const data = JSON.parse(readFileSync(file, 'utf8'))
      const api = data && data.apiVersion !== undefined && data.apiVersion !== null
        ? String(data.apiVersion) : null
      if (!api) continue
      return {
        api,
        levels: [api],
        version: data.version !== undefined && data.version !== null ? String(data.version) : null,
        source: 'oh-uni-package.json',
      }
    } catch {
      // 继续尝试下一个候选；CLT 缺元数据时让 doctor 显示 api=null 而不是猜版本
    }
  }
  return empty
}

/** 签名材料状态：devecocli auth status（只读，不触发登录/签名；不保存账号原文）。 */
function collectSignature(root, node, cli) {
  if (!cli) return { checked: false, ok: false, state: 'unavailable', exitCode: null, note: '未找到 devecocli' }
  let result
  try {
    result = spawnSync(node.path, [cli.realPath, 'auth', 'status'], {
      encoding: 'utf8', timeout: 15000, env: toolEnv(root),
    })
  } catch (error) {
    return { checked: true, ok: false, state: 'error', exitCode: null, note: String(error && error.message ? error.message : error).slice(0, 160) }
  }
  if (result.error) {
    return { checked: true, ok: false, state: 'error', exitCode: null, note: String(result.error.code || result.error.message || result.error).slice(0, 160) }
  }
  const exitCode = Number.isInteger(result.status) ? result.status : null
  if (exitCode !== 0) {
    return { checked: true, ok: false, state: 'error', exitCode, note: `auth status 退出码 ${exitCode === null ? '?' : exitCode}` }
  }
  const text = `${result.stdout || ''}\n${result.stderr || ''}`.trim()
  if (text.length === 0) {
    return { checked: true, ok: false, state: 'unknown', exitCode, note: 'auth status 无输出' }
  }
  if (/not logged in|not login|no login|login required|please log in|未登录|未认证/i.test(text)) {
    return { checked: true, ok: false, state: 'not_logged_in', exitCode, note: 'Not logged in' }
  }
  return { checked: true, ok: true, state: 'logged_in', exitCode, note: '已登录' }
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
  const sdkInfo = sdkVersionInfo(sdkRoot)
  if (target !== null && sdkInfo.levels.length > 0) {
    const major = target.split('.')[0]
    if (!sdkInfo.levels.includes(major)) {
      warnings.push(`项目 targetSdkVersion=${target}，CLT SDK 现有 API ${sdkInfo.levels.slice(0, 6).join('/')}，请确认 SDK 已含该版本`)
    }
  }
  const signature = collectSignature(root, node, cli)
  if (signature.checked && !signature.ok) {
    warnings.push(`签名材料未就绪（devecocli auth status: ${signature.note}）；真机安装前请先完成登录或配置签名材料`)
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
    sdk: {
      root: sdkRoot,
      api: sdkInfo.api,
      levels: sdkInfo.levels.slice(0, 8),
      version: sdkInfo.version,
      source: sdkInfo.source,
    },
    signature,
    java: { path: java },
    warnings,
    errors,
  }
}

/** 子进程环境：统一走 lib/deveco-components 的 toolEnv（与构建脚本同源）。 */
function childEnv(report, extra = {}) {
  return toolEnv(report.root, extra)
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
      console.log(`签名        ${report.signature.checked
        ? (report.signature.ok ? '已登录' : `未就绪（${report.signature.state}：${report.signature.note}）`)
        : '未找到 devecocli'}`)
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