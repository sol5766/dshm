#!/usr/bin/env node
/**
 * 门禁：DevEco CLI 统一入口（`tools/deveco` / `tools/deveco.mjs`）。
 *
 * 规划文档要求（§6.2）：
 *   ① `doctor` 的 JSON schema 与退出码稳定；
 *   ② 引导脚本（sh/ps1）与主解析器的 **node 候选顺序**不许漂移；
 *   ③ 入口本身存在且可执行，不依赖 PATH。
 *
 * 只读、离线：不构建、不签名、不碰设备。`doctor` 只做路径/版本探测。
 *
 * 用法：
 *   node tools/check-deveco-cli.mjs              # 主检
 *   node tools/check-deveco-cli.mjs --self-test  # 三个变异体（候选漂移 / schema 缺键 / 缺入口）
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO = join(HERE, '..')
const SH = join(REPO, 'tools', 'deveco')
const PS1 = join(REPO, 'tools', 'deveco.ps1')
const MJS = join(REPO, 'tools', 'deveco.mjs')

const read = (p) => readFileSync(p, 'utf8')

/**
 * 引导脚本与主解析器的候选**分别**断言：sh 自己拼路径（必须含 hnp glob），
 * mjs 把 hnp 发现交给 tools/lib/deveco-home.mjs（必须 import 它，不能自己再写一份）。
 */
const SH_NEEDLES = ['DEVECO_NODE', 'node/bin/node', 'hmos-clt_']
/*
 * 【2026-12-13 M3】node 候选与组件解析从 deveco.mjs 抽到 lib/deveco-components.mjs，
 * 由 CLI 与构建脚本（lib/deveco-exec.mjs）共用。判据随之拆成三份：
 *   · mjs 只负责"调解析口"，不许自己再写候选；
 *   · components 必须持有候选顺序（含 DEVECO_NODE 与 CLT 的 node/bin/node）；
 *   · exec 必须经 buildCommand 起进程（不许回到 spawnSync('devecocli') 的 PATH 依赖）。
 */
const MJS_NEEDLES = ['resolveDevecoRoot', 'resolveNode', 'resolveDevecocli', 'toolEnv', 'oh-uni-package.json', 'collectSignature']
const COMPONENTS_NEEDLES = ['DEVECO_NODE', "'bin', 'node'", 'realPath', 'resolveHvigor']
const EXEC_NEEDLES = ['buildCommand', 'toolEnv', '无法执行']
const LIB_NEEDLES = ['hmos-clt_']

/**
 * 构建脚本判据（M3）：必须经 `runTool` 起构建进程；不许再 `run('devecocli', …)`
 * 或 `spawnSync('devecocli', …)` —— 那要求 PATH 里同时有 devecocli 与 node。
 * 负向判据只看**调用形态**，不看注释（注释里解释历史是必要的）。
 */
const BUILD_FILES = ['build-agc.mjs', 'build-beta.mjs']
const BUILD_FORBIDDEN = /(?:run|spawnSync)\(\s*(['"`])devecocli\1/

/** doctor JSON 必须带的键（缺一个调用方就会猜）。 */
const SCHEMA_KEYS = ['ok', 'platform', 'root', 'layout', 'node', 'hvigor', 'devecocli', 'ohpm', 'sdk', 'signature', 'warnings', 'errors']

/** 去掉注释再判调用形态：注释里写「不再 spawnSync('devecocli')」不该判红。 */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

export function checkStatic(texts) {
  const rules = {
    sh: SH_NEEDLES,
    mjs: MJS_NEEDLES,
    components: COMPONENTS_NEEDLES,
    exec: EXEC_NEEDLES,
    lib: LIB_NEEDLES,
  }
  const problems = []
  for (const [name, needles] of Object.entries(rules)) {
    const text = texts[name]
    if (typeof text !== 'string') { problems.push(`缺少 ${name} 文本`); continue }
    for (const needle of needles) {
      if (!text.includes(needle)) problems.push(`${name} 缺少「${needle}」（候选/解析口漂移）`)
    }
  }
  for (const [name, text] of Object.entries(texts.builds ?? {})) {
    if (typeof text !== 'string') { problems.push(`缺少 ${name} 文本`); continue }
    const code = stripComments(text)
    if (!code.includes('runTool(')) problems.push(`${name} 未走 lib/deveco-exec 的 runTool（PATH 依赖回归）`)
    const hit = BUILD_FORBIDDEN.exec(code)
    if (hit !== null) problems.push(`${name} 仍在 PATH 上直接调 devecocli（${hit[0]}）`)
  }
  return problems
}

export function checkSchema(report) {
  const problems = []
  for (const key of SCHEMA_KEYS) {
    if (!(key in report)) problems.push(`doctor JSON 缺键 ${key}`)
  }
  if (typeof report.ok !== 'boolean') problems.push('doctor.ok 必须是布尔')
  for (const part of ['node', 'hvigor', 'ohpm', 'sdk']) {
    if (report[part] && typeof report[part] !== 'object') problems.push(`doctor.${part} 必须是对象`)
  }
  return problems
}

// Windows 文件系统没有 POSIX 执行位。只接受 Git 索引中唯一、无冲突的可执行普通文件。
function executableIndexEntry(output) {
  return /^100755 (?:[0-9a-f]{40}|[0-9a-f]{64}) 0\ttools\/deveco\0$/.test(output)
}

function selfTest() {
  const entry = '100755 ' + 'a'.repeat(40) + ' 0\ttools/deveco\0'
  assert.ok(executableIndexEntry(entry))
  for (const wrong of ['', entry.replace('100755', '100644'), entry.replace(' 0\t', ' 2\t'),
    entry.replace('tools/deveco', 'tools/deveco.ps1'), entry + entry]) {
    assert.equal(executableIndexEntry(wrong), false)
  }
  const dir = mkdtempSync(join(tmpdir(), 'dshm-deveco-cli-'))
  let failed = 0
  const cases = [
    {
      name: '候选顺序完整（必须通过）',
      texts: {
        sh: SH_NEEDLES.join(' '),
        mjs: MJS_NEEDLES.join(' '),
        components: COMPONENTS_NEEDLES.join(' '),
        exec: EXEC_NEEDLES.join(' '),
        lib: LIB_NEEDLES.join(' '),
      },
      want: 0,
    },
    {
      name: '引导脚本漏掉 hmos-clt_（必须判红）',
      texts: {
        sh: 'DEVECO_NODE node/bin/node',
        mjs: MJS_NEEDLES.join(' '),
        components: COMPONENTS_NEEDLES.join(' '),
        exec: EXEC_NEEDLES.join(' '),
        lib: LIB_NEEDLES.join(' '),
      },
      want: 1,
    },
    {
      name: 'schema 缺键（必须判红）',
      report: { ok: true, platform: 'linux' },
      want: 10,
    },
    {
      name: '构建脚本回到 PATH 上的 devecocli（必须判红）',
      texts: {
        sh: SH_NEEDLES.join(' '),
        mjs: MJS_NEEDLES.join(' '),
        components: COMPONENTS_NEEDLES.join(' '),
        exec: EXEC_NEEDLES.join(' '),
        lib: LIB_NEEDLES.join(' '),
        builds: { 'build-agc.mjs': "run('devecocli', ['build'])" },
      },
      want: 2,
    },
  ]
  for (const c of cases) {
    const problems = c.texts ? checkStatic(c.texts) : checkSchema(c.report)
    const ok = problems.length === c.want
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${c.name}（期望 ${c.want} 条，实得 ${problems.length} 条）`)
    if (!ok) failed++
  }
  rmSync(dir, { recursive: true, force: true })
  if (failed > 0) {
    console.error(`\n❌ 自检失败：${failed} 个变异体没判对。`)
    process.exit(1)
  }
  console.log('\n✅ 自检通过：候选漂移、schema 缺键都能判红。')
  process.exit(0)
}

if (process.argv.includes('--self-test')) selfTest()

console.log('# 门禁：DevEco CLI 统一入口\n')

assert.ok(existsSync(SH), 'tools/deveco 缺失')
assert.ok(existsSync(MJS), 'tools/deveco.mjs 缺失')
if (process.platform === 'win32') {
  const index = spawnSync('git', ['ls-files', '--stage', '-z', '--', 'tools/deveco'],
    { cwd: REPO, encoding: 'utf8', windowsHide: true, timeout: 10000 })
  assert.equal(index.status, 0, '无法读取 tools/deveco 的 Git 索引')
  assert.ok(executableIndexEntry(index.stdout), 'tools/deveco 必须在 Git 索引登记为 100755')
} else {
  assert.ok((statSync(SH).mode & 0o111) !== 0, 'tools/deveco 必须可执行')
}
console.log('  PASS  入口存在且可执行（tools/deveco、tools/deveco.mjs）')

const builds = {}
for (const name of BUILD_FILES) builds[name] = read(join(REPO, 'tools', name))
const staticProblems = checkStatic({
  sh: read(SH),
  mjs: read(MJS),
  components: read(join(REPO, 'tools', 'lib', 'deveco-components.mjs')),
  exec: read(join(REPO, 'tools', 'lib', 'deveco-exec.mjs')),
  lib: read(join(REPO, 'tools', 'lib', 'deveco-home.mjs')),
  builds,
})
assert.equal(staticProblems.length, 0, staticProblems.join('\n'))
console.log('  PASS  引导脚本与主解析器的 node 候选一致')
console.log('  PASS  构建脚本经 runTool 起进程（不再依赖 PATH 里的 devecocli）')

if (existsSync(PS1)) {
  const ps = read(PS1)
  assert.ok(ps.includes('DEVECO_NODE') && ps.includes('node.exe'), 'deveco.ps1 候选缺失')
  console.log('  PASS  Windows 引导同样不依赖 PATH')
}

/*
 * 端侧接线（M4）：技能文档 + 运行期可见性探针必须成对存在。
 * 只有文档没有探针 ⇒ 模型只能猜；只有探针没有文档 ⇒ 探针结果没人读。
 */
const SKILL_MD = join(REPO, 'hostruntime/src/main/resources/resfile/ohos-skills/ohos-deveco.md')
assert.ok(existsSync(SKILL_MD), '缺少端侧技能 ohos-deveco.md')
const skillText = read(SKILL_MD)
for (const needle of ['name: ohos-deveco', 'host-ready.json', 'deveco-cli', 'tools/deveco']) {
  assert.ok(skillText.includes(needle), `ohos-deveco.md 缺「${needle}」`)
}
const hostMain = read(join(REPO, 'hostcore', 'app', 'main.js'))
assert.ok(hostMain.includes('facts.natives.push(probeDevecoCli())'),
  'Host 未把 deveco-cli 探针写进 runtime.natives（技能读不到读数）')
assert.ok(hostMain.includes("name: 'deveco-cli'"), 'Host 探针没写 name=deveco-cli')
console.log('  PASS  端侧技能与可见性探针成对（host-ready.json → runtime.natives）')

/** 真跑一次 doctor：JSON 可解析、schema 完整、退出码与 ok 对齐。 */
const run = spawnSync(process.execPath, [MJS, 'doctor', '--json'], { encoding: 'utf8', timeout: 60000 })
let report = null
try {
  report = JSON.parse(run.stdout)
} catch {
  console.error('doctor --json 输出不是合法 JSON：', String(run.stdout).slice(0, 400))
  process.exit(1)
}
const schemaProblems = checkSchema(report)
assert.equal(schemaProblems.length, 0, schemaProblems.join('\n'))
console.log('  PASS  doctor --json schema 完整')

const expectCode = report.ok ? 0 : 3
assert.equal(run.status, expectCode, `doctor 退出码应为 ${expectCode}，实得 ${run.status}`)
console.log(`  PASS  退出码与 ok 对齐（ok=${report.ok} → ${run.status}）`)

/** 参数错误必须是 2（与仓库既有脚本一致）。 */
const usage = spawnSync(process.execPath, [MJS], { encoding: 'utf8', timeout: 30000 })
assert.equal(usage.status, 2, `无参应 exit 2，实得 ${usage.status}`)
console.log('  PASS  无参数 → exit 2')

/** which node 必须给出一条真实存在的路径。 */
const which = spawnSync(process.execPath, [MJS, 'which', 'node'], { encoding: 'utf8', timeout: 30000 })
assert.equal(which.status, 0, 'which node 失败')
const nodePath = which.stdout.trim()
assert.ok(nodePath.length > 0 && existsSync(nodePath), 'which node 返回了不存在的路径：' + nodePath)
console.log(`  PASS  which node → ${nodePath}`)

if (!report.ok) {
  console.log(`  SKIP  doctor 报告环境不满足（${report.errors.join('；')}）—— 该机器没有 DevEco 安装根`)
}

console.log('\n✅ 通过：入口可执行、候选一致、doctor schema 与退出码稳定。')
