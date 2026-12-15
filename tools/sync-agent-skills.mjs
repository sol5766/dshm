#!/usr/bin/env node
/**
 * 把 `tools/skills/<name>/` 的技能扇出到各 Agent 的技能根。
 *
 * 【为什么】本仓被多个 Agent 打开（DSH / OpenCode / CodeArts / Qoder / DevEco Code），
 * 各有自己的技能根。真源只有一份，副本由本脚本生成；`tools/check-deveco-skill.mjs`
 * 守着「副本必须与真源逐字一致」。
 *
 * 用法：
 *   node tools/sync-agent-skills.mjs            # 写入（只写已存在的 Agent 根）
 *   node tools/sync-agent-skills.mjs --check    # 只检查，有漂移 exit 1
 *   node tools/sync-agent-skills.mjs --dry-run  # 只报会写哪些文件
 */
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspectSkill, listSkills, syncSkill } from './lib/skill-fanout.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const checkOnly = process.argv.includes('--check')
const dryRun = process.argv.includes('--dry-run')

const skills = listSkills(ROOT)
if (skills.length === 0) {
  console.error('未在 tools/skills/ 下找到任何技能（缺 SKILL.md）')
  process.exit(2)
}

let drift = 0
let written = 0
for (const name of skills) {
  const info = inspectSkill(ROOT, name)
  if (dryRun) {
    for (const target of info.targets) {
      if (target.state === 'missing' || target.state === 'stale') {
        console.log(`would sync  ${relative(ROOT, target.dir)}（${target.state}）`)
      }
    }
    continue
  }
  if (checkOnly) {
    for (const target of info.targets) {
      if (target.state === 'missing' || target.state === 'stale') {
        drift += 1
        console.error(`漂移  ${relative(ROOT, target.dir)}（${target.state}）`)
      }
    }
    continue
  }
  const result = syncSkill(ROOT, name)
  for (const file of result.written) {
    written += 1
    console.log(`写入  ${file}`)
  }
}

if (dryRun) {
  console.log('\n（dry-run：未写盘）')
  process.exit(0)
}
if (checkOnly) {
  if (drift > 0) {
    console.error(`\n❌ ${drift} 处副本与真源不一致：跑 node tools/sync-agent-skills.mjs 修复`)
    process.exit(1)
  }
  console.log(`✅ 技能副本与真源一致（${skills.length} 个技能）`)
  process.exit(0)
}
console.log(written === 0
  ? `✅ 已是最新（${skills.length} 个技能，无写入）`
  : `✅ 扇出完成：写入 ${written} 个文件（${skills.length} 个技能）`)
