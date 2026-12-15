#!/usr/bin/env node
/**
 * 门禁：`deveco-cli` 技能（M1）。
 *
 * 三条判据：
 *   ① 真源 `tools/skills/deveco-cli/SKILL.md` 存在，frontmatter 能被 DSH 的技能解析器
 *      接受（顶层 name/description 齐全、name 是 kebab-case）——不满足会被**静默跳过**，
 *      技能等于不存在，这种失败最难查；
 *   ② 正文必须钉住真正的事实：入口是 `tools/deveco`、退出码 3 的含义、不许写死安装根；
 *   ③ 各 Agent 技能根下的副本与真源**逐字一致**（只检查已存在的根，干净克隆跳过）。
 *
 * 用法：
 *   node tools/check-deveco-skill.mjs              # 主检
 *   node tools/check-deveco-skill.mjs --self-test  # 四个变异体
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspectSkill } from './lib/skill-fanout.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const NAME = 'deveco-cli'

/** 正文必须出现的事实（少一条就说明技能在教错东西）。 */
const NEEDLES = [
  'tools/deveco',
  'doctor',
  'devecocli',
  'hvigor',
  '退出码',
  '不要',
]

/** DSH 的 parseSkillFile() 口径：顶层 name/description 非空，name 为 kebab-case。 */
export function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)
  if (match === null) return { problems: ['缺少 --- 包围的 frontmatter'] }
  const body = match[1]
  const top = {}
  for (const line of body.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (m !== null) top[m[1]] = m[2].trim()
  }
  const problems = []
  if (!top.name) problems.push('frontmatter 缺顶层 name')
  if (!top.description) problems.push('frontmatter 缺顶层 description（注意描述行首不要多空格）')
  if (top.name && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(top.name)) {
    problems.push(`name「${top.name}」不是 kebab-case`)
  }
  return { problems, top }
}

export function checkSkillText(text) {
  const problems = parseFrontmatter(text).problems.slice()
  for (const needle of NEEDLES) {
    if (!text.includes(needle)) problems.push(`正文缺「${needle}」`)
  }
  return problems
}

// DevEco 可以仅创建空的 arkts-grammar-standards 目录。只识别这种空占位，
// 任何文件、链接、同名目标或其他技能目录都保留原有的 missing/stale 判据。
const ideRoot = join(ROOT, '.deveco', 'skills')
function emptyIdeRoot(target, list) {
  if (target.state !== 'missing' || target.dir !== join(ideRoot, NAME)) return false
  const entries = list(ideRoot, { withFileTypes: true })
  return entries.length === 0 || (entries.length === 1 &&
    entries[0].name === 'arkts-grammar-standards' && entries[0].isDirectory() &&
    list(join(ideRoot, entries[0].name)).length === 0)
}

export function checkFanout(info, list = readdirSync) {
  const problems = []
  for (const target of info.targets) {
    if (target.state === 'ok' || target.state === 'absent') continue
    if (emptyIdeRoot(target, list)) continue
    problems.push(`${target.dir} ${target.state === 'missing' ? '缺少副本' : '副本与真源不一致'}`)
  }
  return problems
}

function selfTest() {
  const good = readFileSync(join(ROOT, 'tools', 'skills', NAME, 'SKILL.md'), 'utf8')
  const cases = [
    ['缺 frontmatter', 'no frontmatter here', true],
    ['description 前多空格（DSH 会静默跳过）', good.replace(/\ndescription:/, '\n description:'), true],
    ['name 带下划线', good.replace(/^name: .*$/m, 'name: deveco_cli'), true],
    ['正文丢掉入口路径', good.split('tools/deveco').join('deveco'), true],
    ['正常文本', good, false],
  ]
  let failed = 0
  for (const [label, text, wantRed] of cases) {
    const isRed = checkSkillText(text).length > 0
    const ok = isRed === wantRed
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}（期望${wantRed ? '判红' : '判绿'}）`)
    if (!ok) failed += 1
  }
  /* 扇出变异：把某个副本内容改一个字节必须判红。 */
  const missing = { dir: join(ideRoot, NAME), state: 'missing' }
  const placeholder = { name: 'arkts-grammar-standards', isDirectory: () => true }
  const mock = (entries, children = []) => dir => dir === ideRoot ? entries : children
  for (const [target, list, violations] of [
    [missing, mock([]), 0],
    [missing, mock([placeholder]), 0],
    [missing, mock([placeholder], ['SKILL.md']), 1],
    [missing, mock([{ ...placeholder, name: NAME }]), 1],
    [missing, mock([{ ...placeholder, isDirectory: () => false }]), 1],
    [{ ...missing, dir: join(ROOT, '.agents', 'skills', NAME) }, mock([]), 1],
  ]) assert.equal(checkFanout({ targets: [target] }, list).length, violations)
  const mutated = { targets: [{ ...missing, state: 'stale' }] }
  const fanoutRed = checkFanout(mutated).length > 0
  console.log(`  ${fanoutRed ? 'ok  ' : 'FAIL'}  副本漂移（期望判红）`)
  if (!fanoutRed) failed += 1

  if (failed > 0) {
    console.error(`\n❌ 自检失败：${failed} 个变异体没判对。`)
    process.exit(1)
  }
  console.log('\n✅ 自检通过：frontmatter / 正文事实 / 副本漂移都能判红。')
  process.exit(0)
}

if (process.argv.includes('--self-test')) selfTest()

console.log('# 门禁：deveco-cli 技能（单源 + 扇出一致）\n')

const file = join(ROOT, 'tools', 'skills', NAME, 'SKILL.md')
assert.ok(existsSync(file), `缺少 ${relative(ROOT, file)}`)
const text = readFileSync(file, 'utf8')
const textProblems = checkSkillText(text)
assert.equal(textProblems.length, 0, textProblems.join('\n'))
console.log(`  PASS  ${relative(ROOT, file)}：frontmatter 合法、事实完整`)

const info = inspectSkill(ROOT, NAME)
const fanoutProblems = checkFanout(info)
assert.equal(fanoutProblems.length, 0,
  fanoutProblems.join('\n') + '\n修复：node tools/sync-agent-skills.mjs')
const checked = info.targets.filter((t) => t.state === 'ok').map((t) => relative(ROOT, t.dir))
console.log(checked.length === 0
  ? '  SKIP  本机没有 Agent 技能根（干净克隆属正常），仅校验真源'
  : `  PASS  ${checked.length} 个副本逐字一致：${checked.join('、')}`)

console.log('\n✅ 通过：技能单源可用，副本无漂移。')
