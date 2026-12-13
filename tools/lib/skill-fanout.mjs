/**
 * Agent 技能扇出的**唯一实现**（`tools/sync-agent-skills.mjs` 与
 * `tools/check-deveco-skill.mjs` 共用）。
 *
 * 【为什么需要扇出】本仓同时被 DevEco Code / DSH / OpenCode / CodeArts / Qoder 等
 * 多个 Agent 打开，各自的技能根不同（`.dsh/skills`、`.opencode/skills`、`.deveco/skills`、
 * `.codeartsdoer/skills`、`.qoder/skills`、`.agents/skills`）。而**技能文本必须单源**：
 * 六个副本各自维护必然漂移 —— 真机上的 ohos-skills 就是这么栽过一次
 * （`tools/check-skill-single-source.mjs` 的由来）。
 *
 * 【判据】`tools/skills/<name>/` 是唯一真源；各技能根下的同名目录是**逐字副本**。
 * 门禁只比对**已存在的根**：干净克隆里 `.dsh/`、`.opencode/` 这些目录不入库
 * （见 .gitignore），不存在就跳过，不能因此判红。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

/** 技能真源根（相对仓库根）。 */
export const CANONICAL_DIR = join('tools', 'skills')

/**
 * 各 Agent 的技能根（相对仓库根，按发现优先级排）。
 * 与 `.dsh/skills/README.md` 的 roots() 顺序一致；新增 Agent 就在这里补一行。
 */
export const AGENT_SKILL_ROOTS = [
  join('.dsh', 'skills'),
  join('.agents', 'skills'),
  join('.opencode', 'skills'),
  join('.deveco', 'skills'),
  join('.codeartsdoer', 'skills'),
  join('.qoder', 'skills'),
]

/** 递归列出目录下所有文件（相对路径，排序后返回，保证比较稳定）。 */
function listFiles(dir) {
  const out = []
  const walk = (current) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name)
      if (statSync(full).isDirectory()) walk(full)
      else out.push(relative(dir, full))
    }
  }
  walk(dir)
  return out
}

/**
 * 计算**一个技能**在各根下的扇出状态（纯函数，不写盘）。
 *
 * @returns {{name: string, canonical: string, targets: Array<{dir: string, state: string, files: string[]}>}}
 *   state：`absent`（该 Agent 根不存在，跳过）/ `missing`（根在、副本缺）/
 *   `stale`（副本有差异）/ `ok`（逐字一致）。
 */
export function inspectSkill(repoRoot, name) {
  const canonical = join(repoRoot, CANONICAL_DIR, name)
  const files = existsSync(canonical) ? listFiles(canonical).sort() : []
  const targets = []
  for (const rel of AGENT_SKILL_ROOTS) {
    const rootDir = join(repoRoot, rel)
    if (!existsSync(rootDir)) {
      targets.push({ dir: join(rootDir, name), state: 'absent', files: [] })
      continue
    }
    const target = join(rootDir, name)
    if (!existsSync(target)) {
      targets.push({ dir: target, state: 'missing', files: [] })
      continue
    }
    const targetFiles = listFiles(target).sort()
    const same = files.length === targetFiles.length
      && files.every((f, i) => f === targetFiles[i]
        && readFileSync(join(canonical, f)).equals(readFileSync(join(target, f))))
    targets.push({ dir: target, state: same ? 'ok' : 'stale', files: targetFiles })
  }
  return { name, canonical, files, targets }
}

/** 把技能写进所有**已存在的** Agent 技能根（副本内容与真源逐字一致）。 */
export function syncSkill(repoRoot, name) {
  const info = inspectSkill(repoRoot, name)
  const written = []
  for (const target of info.targets) {
    if (target.state === 'absent') continue
    for (const file of info.files) {
      const to = join(target.dir, file)
      mkdirSync(dirname(to), { recursive: true })
      const text = readFileSync(join(info.canonical, file))
      if (existsSync(to) && readFileSync(to).equals(text)) continue
      writeFileSync(to, text)
      written.push(relative(repoRoot, to))
    }
  }
  return { info, written }
}

/** 仓库里现有的全部技能名（`tools/skills/*`，只看含 SKILL.md 的目录）。 */
export function listSkills(repoRoot) {
  const base = join(repoRoot, CANONICAL_DIR)
  if (!existsSync(base)) return []
  return readdirSync(base)
    .filter((name) => existsSync(join(base, name, 'SKILL.md')))
    .sort()
}
