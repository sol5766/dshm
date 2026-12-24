#!/usr/bin/env node
/**
 * 门禁：build() 内的集合运算只能"不增加"。
 *
 * 【为什么】ArkUI 的 `build()` 每次状态变化都会重跑。里面的 `filter/sort/map/reduce/join/
 * stringify` 如果作用在随数据增长的状态数组上，就是每帧 O(n)；这类退化没有任何报错，
 * 只能靠"数字"发现。2026-12-09 人工审计过 16 处（3 处已修），本文件把那次的数字固化成基线。
 *
 * 判据：
 *  - 逐文件、逐算子统计 `build() { ... }` 体内的调用次数；
 *  - 与 `tools/build-recompute-baseline.json` 比较，任何 (文件, 算子) 超出基线即判红；
 *  - 减少是允许的（并提示更新基线）。
 *
 * 用法：
 *   node tools/check-build-recompute.mjs            # 校验
 *   node tools/check-build-recompute.mjs --table    # 打印当前计数表
 *   node tools/check-build-recompute.mjs --update   # 用当前计数重写基线（需人工确认确实合理）
 */

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(ROOT, 'tools', 'build-recompute-baseline.json');
const ROOTS = ['entry/src/main/ets/desktop', 'entry/src/main/ets/pages', 'entry/src/main/ets/view'];
const OPS = ['filter', 'sort', 'map', 'reduce', 'join', 'stringify'];

/** 把 `build() { ... }` 的体内文本按大括号配平取出来（可多处）。 */
function buildBodies(source) {
  const bodies = [];
  let from = 0;
  while (true) {
    const at = source.indexOf('build() {', from);
    if (at < 0) { return bodies; }
    let depth = 0;
    let index = at + 'build()'.length;
    const start = index + 1;
    for (; index < source.length; index++) {
      const ch = source[index];
      if (ch === '{') { depth++; } else if (ch === '}') {
        depth--;
        if (depth === 0) { break; }
      }
    }
    bodies.push(source.slice(start, index));
    from = index + 1;
  }
}

/** 统计一个 build 体内的算子调用次数。 */
function countOps(body) {
  const counts = {};
  for (const op of OPS) {
    const pattern = new RegExp('\\.' + op + '\\(', 'g');
    const hits = body.match(pattern);
    if (hits !== null && hits.length > 0) { counts[op] = hits.length; }
  }
  return counts;
}

function collect() {
  const table = {};
  for (const root of ROOTS) {
    const dir = join(ROOT, root);
    if (!existsSync(dir)) { continue; }
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.ets')) { continue; }
      const rel = root + '/' + name;
      const source = readFileSync(join(ROOT, rel), 'utf8');
      for (const body of buildBodies(source)) {
        const counts = countOps(body);
        for (const [op, n] of Object.entries(counts)) {
          const key = rel + '|' + op;
          table[key] = (table[key] ?? 0) + n;
        }
      }
    }
  }
  return table;
}

const current = collect();
const argv = process.argv.slice(2);

if (argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify(current, Object.keys(current).sort(), 2) + '\n');
  console.log(`已写入基线：${Object.keys(current).length} 条（文件×算子）`);
  process.exit(0);
}

if (argv.includes('--table')) {
  const rows = Object.entries(current).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [key, n] of rows) { console.log(String(n).padStart(3) + '  ' + key); }
  console.log(`合计 ${rows.length} 条、${rows.reduce((sum, row) => sum + row[1], 0)} 次调用`);
  process.exit(0);
}

if (!existsSync(BASELINE)) {
  console.error('缺少基线：先跑 node tools/check-build-recompute.mjs --update');
  process.exit(3);
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const regressions = [];
for (const [key, n] of Object.entries(current)) {
  const was = baseline[key] ?? 0;
  if (n > was) { regressions.push(`${key}：${was} → ${n}`); }
}
const shrinks = [];
for (const [key, was] of Object.entries(baseline)) {
  const now = current[key] ?? 0;
  if (now < was) { shrinks.push(`${key}：${was} → ${now}`); }
}

if (regressions.length > 0) {
  console.error('❌ build() 内新增了集合运算（每次状态变化都会重算）：');
  for (const line of regressions) { console.error('  · ' + line); }
  console.error('若确属有界小集合，请量化依据后执行 --update 并说明理由。');
  process.exit(1);
}

console.log(`✅ 通过：build() 内集合运算未增加（基线 ${Object.keys(baseline).length} 条）。`);
if (shrinks.length > 0) {
  console.log('提示：以下计数下降，可执行 --update 收紧基线：');
  for (const line of shrinks) { console.log('  · ' + line); }
}
