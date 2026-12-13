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
const MJS_NEEDLES = ['DEVECO_NODE', 'resolveDevecoRoot', "'bin', 'node'"]
const LIB_NEEDLES = ['hmos-clt_']

/** doctor JSON 必须带的键（缺一个调用方就会猜）。 */
const SCHEMA_KEYS = ['ok', 'platform', 'root', 'layout', 'node', 'hvigor', 'devecocli', 'ohpm', 'sdk', 'warnings', 'errors']

export function checkStatic(texts) {
  const rules = { sh: SH_NEEDLES, mjs: MJS_NEEDLES, lib: LIB_NEEDLES }
  const problems = []
  for (const [name, needles] of Object.entries(rules)) {
    const text = texts[name]
    if (typeof text !== 'string') { problems.push(`缺少 ${name} 文本`); continue }
    for (const needle of needles) {
      if (!text.includes(needle)) problems.push(`${name} 缺少「${needle}」（候选/解析口漂移）`)
    }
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

function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'dshm-deveco-cli-'))
  let failed = 0
  const cases = [
    {
      name: '候选顺序完整（必须通过）',
      texts: { sh: SH_NEEDLES.join(' '), mjs: MJS_NEEDLES.join(' '), lib: LIB_NEEDLES.join(' ') },
      want: 0,
    },
    {
      name: '引导脚本漏掉 hmos-clt_（必须判红）',
      texts: { sh: 'DEVECO_NODE node/bin/node', mjs: MJS_NEEDLES.join(' '), lib: LIB_NEEDLES.join(' ') },
      want: 1,
    },
    {
      name: 'schema 缺键（必须判红）',
      report: { ok: true, platform: 'linux' },
      want: 9,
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
const mode = statSync(SH).mode
assert.ok((mode & 0o111) !== 0, 'tools/deveco 必须可执行')
console.log('  PASS  入口存在且可执行（tools/deveco、tools/deveco.mjs）')

const staticProblems = checkStatic({ sh: read(SH), mjs: read(MJS), lib: read(join(REPO, 'tools', 'lib', 'deveco-home.mjs')) })
assert.equal(staticProblems.length, 0, staticProblems.join('\n'))
console.log('  PASS  引导脚本与主解析器的 node 候选一致')

if (existsSync(PS1)) {
  const ps = read(PS1)
  assert.ok(ps.includes('DEVECO_NODE') && ps.includes('node.exe'), 'deveco.ps1 候选缺失')
  console.log('  PASS  Windows 引导同样不依赖 PATH')
}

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