#!/usr/bin/env node
/**
 * 三端拆分防漂移闸（2026-11-27 建，2026-12-14 改为「构建图感知」）。
 *
 * ── 为什么需要 ───────────────────────────────────────────────────────────
 * HarmonyOS 的 `deviceTypes` 是**模块级**属性，`build-profile` 的 product 覆盖不了它。
 * 2026-11-27 的形态是「entry（2in1）/ tablet（tablet）/ phone（phone）三个独立 HAP」，
 * 于是 `entry/src/main/ets` 与 `tablet/src/main/ets` 必须逐字节一致——两份代码一旦分叉，
 * 就会出现「平板上能跑、PC 上报错」这类只在单一形态复现的问题。
 *
 * ── 2026-12-14 为什么要改判据 ─────────────────────────────────────────────
 * 2026-12-01 起平板面并进 entry：`entry/src/main/module.json5` 的 `deviceTypes` 是
 * `["2in1","tablet","phone"]`，而 `tablet/` 目录**既不在 `build-profile.json5` 的
 * `modules` 里，也不在两份安装模板（`tools/build-profile.template.json5` /
 * `tools/build-profile.beta.template.json5`）里**——它已经不参与构建（最近一次产物
 * 是 2026-12-08 的 `tablet/build/tablet/outputs/default/tablet-default-signed.hap`）。
 *
 * 旧判据对着这个**未入构建图的历史目录**逐字节比对，必然恒红（2026-12-14 实测 458 处：
 * 372 个 desktop/ 文件「tablet 缺少」+ 64 个共享 view/* 内容漂移 + 22 个 entry 独有文件）。
 * 恒红的闸等于没有闸：它把「本轮引入的漂移」和「死目录的历史差异」混成同一个读数。
 *
 * 现在的判据分三层：
 *   1. **设备面覆盖**：entry 的 `deviceTypes` 必须含 `2in1` 与 `tablet`；phone 的必须含 `phone`。
 *      —— 平板面并进 entry 之后，这一条才是真正防「某个形态没包」的判据。
 *   2. **入图模块逐字节一致**：`PAIRS` 里的两个模块**只要都在构建图里**，就必须逐字节一致
 *      （保留 2026-12-07 审过的 EntryAbility tablet 迁移差异白名单）。
 *   3. **历史目录只告警不判红**：目录在、但不在构建图里（`LEGACY_MODULES` 显式登记 + 理由），
 *      打印漂移计数作为 WARN；一旦有人把它写回 `modules`，第 2 层立刻恢复生效并判红。
 *
 * Usage: node tools/check-triple-shell-parity.mjs [--self-test]
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const PAIRS = [['entry', 'tablet']];
const EXTS = new Set(['.ets', '.ts', '.json', '.json5', '.txt']);

/** 构建图取本机 build-profile 与两份安装模板的并集。移动端共享面另由 check-mobile-shell-parity 校验。 */
const PROFILE_FILES = ['build-profile.json5', 'tools/build-profile.template.json5', 'tools/build-profile.beta.template.json5'];

/**
 * 历史目录登记表：目录存在但**不在构建图**里。
 * 值 = 理由（写进输出，供后来人对账；不允许空理由）。
 */
const LEGACY_MODULES = new Map([
  ['tablet', '2026-12-01 起平板面并进 entry（deviceTypes 含 tablet）；tablet/ 未列入任何安装模板'],
]);

/** 各形态面必须由哪个模块的 deviceTypes 覆盖（并进 entry 之后的真实判据）。 */
const DEVICE_FACES = [
  ['entry', ['2in1', 'tablet']],
  ['phone', ['phone']],
];

/** Windows 的 `relative()` 给反斜杠，判据里的字符串全是正斜杠——必须先归一。 */
function toPosix(p) {
  return p.split(sep).join('/');
}

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function hashOf(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** 某个模块的 `src/main/ets` 文件表（键 = 正斜杠相对路径）；目录缺失回 undefined。 */
function relFiles(root, module) {
  const dir = join(root, module, 'src', 'main', 'ets');
  if (!existsSync(dir)) {
    return undefined;
  }
  const files = new Map();
  for (const full of walk(dir)) {
    if (!EXTS.has(full.slice(full.lastIndexOf('.')))) continue;
    files.set(toPosix(relative(dir, full)), full);
  }
  return files;
}

/** 从 build-profile 与安装模板里读「入图模块名」。读不到就返回空集（不猜）。 */
function buildGraph(root) {
  const graph = new Set();
  for (const rel of PROFILE_FILES) {
    const file = join(root, rel);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    // build-profile.json5 是 JSON5：键可裸写、值可单引号（本机 profile 就是这种写法），
    // 模板则是双引号。两种都要认，否则「有人把 tablet 写回 modules」会被漏判。
    for (const match of text.matchAll(/['"]?srcPath['"]?\s*:\s*['"]\.\/([A-Za-z0-9_]+)['"]/g)) {
      graph.add(match[1]);
    }
  }
  return graph;
}

/** 读某个模块的 `deviceTypes`（module.json5 是 json5，用正则取值，避免依赖注释语法）。 */
function deviceTypes(root, module) {
  const file = join(root, module, 'src', 'main', 'module.json5');
  if (!existsSync(file)) return undefined;
  const match = readFileSync(file, 'utf8').match(/"deviceTypes"\s*:\s*\[([^\]]*)\]/);
  if (match === null) return undefined;
  return match[1].split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
}

/** `diff -U0` 的差异行（只保留 ± 行），用于 EntryAbility 的白名单比对。 */
function diffDelta(pathA, pathB) {
  const diff = spawnSync('diff', ['-U0', pathA, pathB], { encoding: 'utf8' });
  if (diff.error !== undefined || diff.status === null) return undefined;
  return diff.stdout?.split('\n').slice(2).filter((line) => /^[+-]/.test(line)).join('\n') ?? '';
}

function compare(root, a, b) {
  const filesA = relFiles(root, a);
  const filesB = relFiles(root, b);
  if (filesA === undefined || filesB === undefined) {
    return [`缺少目录：${filesA === undefined ? join(root, a, 'src', 'main', 'ets') : ''} ` +
      `${filesB === undefined ? join(root, b, 'src', 'main', 'ets') : ''}`.trim()];
  }
  const problems = [];
  // Only tablet changed filesDir. Its migration behavior has a dedicated gate.
  const migration = 'system/LegacyStorageMigration.ets';
  if (!filesB.delete(migration)) problems.push(`tablet 缺少 ${migration}`);
  for (const [rel, pathA] of filesA) {
    // 迁移文件只允许出现在 tablet 侧（上面已从 B 移除）；A 侧这一条不参与比对，
    // 否则「删除 B 后继续遍历 A」会把它自己报成「tablet 缺少」——2026-12-14 修。
    if (rel === migration) continue;
    if (!filesB.has(rel)) {
      problems.push(`${b} 缺少 ${rel}`);
      continue;
    }
    const pathB = filesB.get(rel);
    if (rel === 'entryability/EntryAbility.ets') {
      // Pin only the reviewed added lines, so shared edits can still move together.
      const delta = diffDelta(pathA, pathB);
      // Pin tablet-only storage and form substitutions, and require every other
      // shared diff to match the same reviewed delta set.
      const reviewed = new Set(['57111644ad4d1cef3d21fba909f82ac07d842cfa841a77ac344953cd619730be',
        '24854840f2078cf3a63efd56d255c367dc48eb37e17822afc1459a5c7f004bd0',
        '9787328f9fba8cf441a0da188b197a464c6ccba2f8eef5c9c4746e2a964fa335',
        // 2026-12-07：entry（PC 数据根 resolveHostDataDir / moduleName 取运行时）+ tablet（迁移接线）差异已审
        '0d143ff6f36ecc1cb4c9b01941d2ef33259f5f11e5faa685d803539ea9ea0a83']);
      if (delta === undefined || !reviewed.has(createHash('sha256').update(delta).digest('hex'))) {
        problems.push(`${rel} 差异超出已审核的 tablet 迁移接线`);
      }
    } else if (rel.startsWith('insightintents/')) {
      // 意图实现按各壳 filesDir 写死路径（haps/<form>/files）；除形态名外必须完全一致。
      const norm = (p) => readFileSync(p, 'utf8').replace(/haps\/(entry|tablet|phone)\/files/g, 'haps/<form>/files');
      if (norm(pathA) !== norm(pathB)) {
        problems.push(`${rel} 内容不一致（${a} 与 ${b}）`);
      }
    } else if (hashOf(pathA) !== hashOf(pathB)) {
      problems.push(`${rel} 内容不一致（${a} 与 ${b}）`);
    }
  }
  for (const rel of filesB.keys()) {
    if (!filesA.has(rel)) {
      problems.push(`${a} 缺少 ${rel}`);
    }
  }
  return problems;
}

/** 历史目录告警：只统计，不判红。 */
function legacyCounts(root, a, b) {
  const filesA = relFiles(root, a);
  const filesB = relFiles(root, b);
  if (filesA === undefined || filesB === undefined) return undefined;
  let missingInB = 0;
  let differing = 0;
  let extraInB = 0;
  for (const [rel, pathA] of filesA) {
    if (!filesB.has(rel)) missingInB += 1;
    else if (hashOf(pathA) !== hashOf(filesB.get(rel))) differing += 1;
  }
  for (const rel of filesB.keys()) {
    if (!filesA.has(rel)) extraInB += 1;
  }
  return { missingInB, differing, extraInB };
}

/** 设备面覆盖：每个形态面必须被指定模块的 deviceTypes 覆盖。 */
function faceProblems(root) {
  const problems = [];
  for (const [module, faces] of DEVICE_FACES) {
    const types = deviceTypes(root, module);
    if (types === undefined) {
      problems.push(`${module}/src/main/module.json5 读不出 deviceTypes`);
      continue;
    }
    for (const face of faces) {
      if (!types.includes(face)) problems.push(`${module} 的 deviceTypes 缺少 ${face}（现为 ${types.join('/')}）`);
    }
  }
  return problems;
}

function run(root) {
  const graph = buildGraph(root);
  const problems = faceProblems(root);
  const warnings = [];
  for (const [a, b] of PAIRS) {
    const legacy = LEGACY_MODULES.get(b);
    if (legacy !== undefined) {
      if (graph.has(b)) {
        problems.push(`${b} 已在构建图里（${[...graph].join('/')}），历史目录登记失效——必须逐字节比对`);
        continue;
      }
      const counts = legacyCounts(root, a, b);
      if (counts === undefined) {
        problems.push(`历史目录 ${b} 存在但读不到文件（无法统计漂移）`);
        continue;
      }
      warnings.push(`WARN：${b}/ 未入构建图（${legacy}）；与 ${a} 的漂移计数 ` +
        `缺 ${counts.missingInB} / 内容差 ${counts.differing} / 多 ${counts.extraInB}（只告警，不判红）`);
      continue;
    }
    problems.push(...compare(root, a, b));
  }
  return { problems, warnings, graph };
}

function selfTest() {
  const failures = [];
  const tmp = mkdtempSync(join(tmpdir(), 'dshm-triple-'));
  /* 合成两棵树：entry 与 tablet 各一份同构文件（含 migration 与 insightintents），
     用来在不动真实仓库的前提下验证「逐字节」「形态名归一」「独有文件」三条。 */
  const build = (dir) => {
    const ets = join(tmp, dir, 'entry', 'src', 'main', 'ets');
    for (const sub of ['common', 'view', 'system', 'insightintents']) mkdirSync(join(ets, sub), { recursive: true });
    writeFileSync(join(ets, 'common', 'Shared.ets'), 'export const x = 1;\n');
    writeFileSync(join(ets, 'view', 'Pet.ets'), 'export const y = 2;\n');
    writeFileSync(join(ets, 'system', 'LegacyStorageMigration.ets'), 'export const m = 3;\n');
    writeFileSync(join(ets, 'insightintents', 'Q.ets'), "const p = 'haps/entry/files';\n");
    const tablet = join(tmp, dir, 'tablet', 'src', 'main', 'ets');
    for (const sub of ['common', 'view', 'system', 'insightintents']) mkdirSync(join(tablet, sub), { recursive: true });
    writeFileSync(join(tablet, 'common', 'Shared.ets'), 'export const x = 1;\n');
    writeFileSync(join(tablet, 'view', 'Pet.ets'), 'export const y = 2;\n');
    writeFileSync(join(tablet, 'system', 'LegacyStorageMigration.ets'), 'export const m = 3;\n');
    writeFileSync(join(tablet, 'insightintents', 'Q.ets'), "const p = 'haps/tablet/files';\n");
    mkdirSync(join(tmp, dir, 'entry', 'src', 'main'), { recursive: true });
    writeFileSync(join(tmp, dir, 'entry', 'src', 'main', 'module.json5'), '{"module":{"deviceTypes":["2in1","tablet"]}}');
    mkdirSync(join(tmp, dir, 'phone', 'src', 'main'), { recursive: true });
    writeFileSync(join(tmp, dir, 'phone', 'src', 'main', 'module.json5'), '{"module":{"deviceTypes":["phone"]}}');
  };
  try {
    build('a');
    build('b');
    /* ① 一致 → 零问题；② 共享文件改一字节 → 判红。 */
    if (compare(join(tmp, 'a'), 'entry', 'tablet').length !== 0) failures.push('合成树本应一致');
    writeFileSync(join(tmp, 'a', 'entry', 'src', 'main', 'ets', 'view', 'Pet.ets'), 'export const y = 9;\n');
    if (compare(join(tmp, 'a'), 'entry', 'tablet').length === 0) failures.push('共享文件改一字节后未判红');

    /* ③ insightintents 的 haps/<form> 归一：entry/tablet 形态名不同不算漂移。 */
    writeFileSync(join(tmp, 'a', 'entry', 'src', 'main', 'ets', 'view', 'Pet.ets'), 'export const y = 2;\n');
    writeFileSync(join(tmp, 'a', 'entry', 'src', 'main', 'ets', 'insightintents', 'Q.ets'), "const p = 'haps/tablet/files';\n");
    if (compare(join(tmp, 'a'), 'entry', 'tablet').some((p) => p.includes('insightintents'))) {
      failures.push('insightintents 的 haps/<form> 归一失效');
    }

    /* ④ 设备面缺失 → 判红；补回 → 绿。 */
    writeFileSync(join(tmp, 'a', 'entry', 'src', 'main', 'module.json5'), '{"module":{"deviceTypes":["2in1"]}}');
    if (faceProblems(join(tmp, 'a')).length === 0) failures.push('entry 缺 tablet 面未判红');
    writeFileSync(join(tmp, 'a', 'entry', 'src', 'main', 'module.json5'), '{"module":{"deviceTypes":["2in1","tablet"]}}');
    if (faceProblems(join(tmp, 'a')).length !== 0) failures.push('设备面齐全时误判红');

    /* ⑤ 历史目录被写回构建图 → 判红（历史登记失效）。 */
    writeFileSync(join(tmp, 'a', 'build-profile.json5'), '{"modules":[{"name":"tablet","srcPath":"./tablet"}]}');
    const regressed = run(join(tmp, 'a'));
    if (!regressed.problems.some((p) => p.includes('已在构建图里'))) {
      failures.push(`tablet 写回构建图后未判红（实际问题：${regressed.problems.join(' | ') || '无'}；` +
        `构建图：${[...regressed.graph].join('/') || '空'}）`);
    }

    /* ⑥ tablet 独有的文件在入图形态下必须判红（防「排除面无限扩大」）。 */
    writeFileSync(join(tmp, 'a', 'build-profile.json5'), '{"modules":[{"name":"entry","srcPath":"./entry"}]}');
    writeFileSync(join(tmp, 'a', 'tablet', 'src', 'main', 'ets', 'view', 'Extra.ets'), '// tablet only\n');
    if (compare(join(tmp, 'a'), 'entry', 'tablet').length === 0) failures.push('tablet 独有文件未判红');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`❌ self-test：${failure}`);
    process.exit(1);
  }
  console.log('OK：self-test 通过（共享字节漂移 / 形态名归一 / 设备面缺失 / 历史目录写回构建图 / 独有文件 五类变异体全部判红）');
  process.exit(0);
}

if (process.argv.includes('--self-test')) {
  selfTest();
}

const { problems, warnings, graph } = run(ROOT);
for (const warning of warnings) console.log(warning);
if (problems.length === 0) {
  console.log(`OK：设备面覆盖齐全（${DEVICE_FACES.map(([m, f]) => `${m}=${f.join('+')}`).join('，')}）；` +
    `入图模块逐字节一致（构建图：${[...graph].join('/') || '无可读构建图'}）`);
  process.exit(0);
}
for (const problem of problems.slice(0, 20)) console.error(`   - ${problem}`);
if (problems.length > 20) console.error(`   … 另有 ${problems.length - 20} 处`);
console.error(`❌ 三端判据未通过（${problems.length} 处）`);
process.exit(1);
