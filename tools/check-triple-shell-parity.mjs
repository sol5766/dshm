#!/usr/bin/env node
/**
 * 三端拆分防漂移闸（2026-11-27）。
 *
 * ── 为什么需要 ───────────────────────────────────────────────────────────
 * HarmonyOS 的 `deviceTypes` 是**模块级**属性，`build-profile` 的 product 覆盖不了它，
 * 所以 "2in1 / tablet / phone 三个独立 HAP" 必须各有一个模块目录。
 * 其中 `entry`（2in1）与 `tablet`（tablet）**共享同一份业务代码**，
 * 区别只有 `module.json5` 的 `deviceTypes` 与 `resources` 里的少量声明。
 *
 * 两份代码一旦分叉，就会出现"平板上能跑、PC 上报错"这类只在单一形态复现的问题，
 * 与本仓既有的 `check-dual-shell-parity`（entry vs phone 的 7 个共享 ArkTS 文件）同源。
 * 本闸把这条约束钉死在 CI 上。
 *
 * ── 判据 ─────────────────────────────────────────────────────────────────
 * `entry/src/main/ets` 与 `tablet/src/main/ets` 的**文件集合与内容逐字节一致**；
 * 允许的差异只有 module.json5 的 name / deviceTypes（不在 ets 内，天然不参与比对）。
 *
 * Usage: node tools/check-triple-shell-parity.mjs [--self-test]
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const PAIRS = [['entry', 'tablet']];
const EXTS = new Set(['.ets', '.ts', '.json', '.json5', '.txt']);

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

function compare(a, b) {
  const dirA = join(ROOT, a, 'src', 'main', 'ets');
  const dirB = join(ROOT, b, 'src', 'main', 'ets');
  const problems = [];
  if (!existsSync(dirA) || !existsSync(dirB)) {
    return [`缺少目录：${existsSync(dirA) ? '' : dirA} ${existsSync(dirB) ? '' : dirB}`.trim()];
  }
  const filesA = walk(dirA).filter((f) => EXTS.has(f.slice(f.lastIndexOf('.'))));
  const filesB = walk(dirB).filter((f) => EXTS.has(f.slice(f.lastIndexOf('.'))));
  const relA = new Set(filesA.map((f) => relative(dirA, f)));
  const relB = new Set(filesB.map((f) => relative(dirB, f)));
  // Only tablet changed filesDir. Its migration behavior has a dedicated gate.
  const migration = 'system/LegacyStorageMigration.ets';
  if (!relB.delete(migration)) problems.push(`tablet 缺少 ${migration}`);
  for (const rel of relA) {
    if (!relB.has(rel)) {
      problems.push(`${b} 缺少 ${rel}`);
      continue;
    }
    if (rel === 'entryability/EntryAbility.ets') {
      // Pin only the reviewed added lines, so shared edits can still move together.
      const diff = spawnSync('diff', ['-U0', join(dirA, rel), join(dirB, rel)], { encoding: 'utf8' });
      const delta = diff.stdout?.split('\n').slice(2).filter(line => /^[+-]/.test(line)).join('\n') ?? '';
      // Pin tablet-only storage and form substitutions, and require every other
      // shared diff to match the same reviewed delta set.
      const reviewed = new Set(['57111644ad4d1cef3d21fba909f82ac07d842cfa841a77ac344953cd619730be',
        '24854840f2078cf3a63efd56d255c367dc48eb37e17822afc1459a5c7f004bd0',
        '9787328f9fba8cf441a0da188b197a464c6ccba2f8eef5c9c4746e2a964fa335',
        // 2026-12-07：entry（PC 数据根 resolveHostDataDir / moduleName 取运行时）+ tablet（迁移接线）差异已审
        '0d143ff6f36ecc1cb4c9b01941d2ef33259f5f11e5faa685d803539ea9ea0a83']);
      if (diff.status !== 1 || !reviewed.has(createHash('sha256').update(delta).digest('hex'))) {
        problems.push(`${rel} 差异超出已审核的 tablet 迁移接线`);
      }
    } else if (rel.startsWith('insightintents/')) {
      // 意图实现按各壳 filesDir 写死路径（haps/<form>/files）；除形态名外必须完全一致。
      const norm = (p) => readFileSync(p, 'utf8').replace(/haps\/(entry|tablet|phone)\/files/g, 'haps/<form>/files');
      if (norm(join(dirA, rel)) !== norm(join(dirB, rel))) {
        problems.push(`${rel} 内容不一致（${a} 与 ${b}）`);
      }
    } else if (hashOf(join(dirA, rel)) !== hashOf(join(dirB, rel))) {
      problems.push(`${rel} 内容不一致（${a} 与 ${b}）`);
    }
  }
  for (const rel of relB) {
    if (!relA.has(rel)) {
      problems.push(`${a} 缺少 ${rel}`);
    }
  }
  return problems;
}

if (process.argv.includes('--self-test')) {
  /* 自检：造一份临时副本，改一个字节必须判红。 */
  const probe = compare('entry', 'tablet');
  if (probe.length > 0) {
    console.error('self-test 前置：当前两份已不一致，先修好再跑自检');
    process.exit(1);
  }
  const sample = walk(join(ROOT, 'entry', 'src', 'main', 'ets'))
    .filter((f) => f.endsWith('.ets'))[0];
  if (sample === undefined) {
    console.error('self-test：找不到样本文件');
    process.exit(1);
  }
  const target = join(ROOT, 'tablet', 'src', 'main', 'ets',
    relative(join(ROOT, 'entry', 'src', 'main', 'ets'), sample));
  const original = readFileSync(target);
  try {
    writeFileSyncProbe(target, Buffer.concat([original, Buffer.from('\n// probe\n')]));
    const mutated = compare('entry', 'tablet');
    if (mutated.length === 0) {
      console.error('self-test 失败：改动一个字节后仍未判红');
      process.exit(1);
    }
    console.log(`OK：self-test 通过（注入 1 处差异 → 判红 ${mutated.length} 条）`);
  } finally {
    writeFileSyncProbe(target, original);
  }
  process.exit(0);
}

function writeFileSyncProbe(file, data) {
  writeFileSync(file, data);
}

let failed = 0;
for (const [a, b] of PAIRS) {
  const problems = compare(a, b);
  if (problems.length === 0) {
    console.log(`OK：${a} 与 ${b} 除已审核的平板迁移差异外逐字节一致`);
  } else {
    failed += 1;
    console.error(`❌ ${a} 与 ${b} 已漂移（${problems.length} 处）：`);
    for (const p of problems.slice(0, 20)) console.error(`   - ${p}`);
    if (problems.length > 20) console.error(`   … 另有 ${problems.length - 20} 处`);
  }
}
process.exit(failed === 0 ? 0 : 1);
