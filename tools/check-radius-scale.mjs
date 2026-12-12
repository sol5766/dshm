#!/usr/bin/env node
/**
 * 门禁：原生圆角必须落在**随包 WebUI 真正用过的圆角集合**里（严格判据，不做棘轮）。
 *
 * 【为什么不是只看 token】WebUI 的圆角有两套来源：`--dsw-radius-*` token（4/8/12/16/20/28 这一档），
 * 以及各模块 CSS 里直接写的 `border-radius: Npx`（例如快捷键键帽 `.keyBadge` 就是 10px、圆形按钮是
 * `999px`）。只看 token 会把"照原版写 10px"判成错，反而把实现推离原版；所以这里取**两者并集**。
 *
 * 【判据】`entry/src/main/ets/**` 里的 `.borderRadius(<数字>)`：
 *   · 0 放行；
 *   · 出现在并集里放行；
 *   · 行尾写 `// radius-exempt: 理由` 放行（个别按几何算出来的半径）；
 *   · 其它一律判红，并打印文件:行号与取值。
 *
 * 读取顺序：有解包核心树时实时取并集；没有时用钉住的默认并集（与 0.2.3-alpha.3 一致），输出里标明来源。
 *
 * 用法：
 *   node tools/check-radius-scale.mjs                 # 检查
 *   node tools/check-radius-scale.mjs --list          # 列出现存取值分布
 *   node tools/check-radius-scale.mjs --self-test     # 判定函数变异自检
 *
 * 退出码：0 通过；1 判定失败；3 前置缺失。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreVersionOf, findCoreTrees } from './lib/webui-slot-surface.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIR = join(ROOT, 'entry', 'src', 'main', 'ets');
const PILL = 999;
/** 钉住的默认并集：token（4/8/12/16/20/28）+ 核心模块 CSS 里出现过的字面量。 */
const DEFAULT_ALLOWANCE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 16, 20, 24, 28, 32, 100, 999];

const RADIUS_CALL = /\.borderRadius\(\s*(\d+(?:\.\d+)?)\s*\)/g;
/** 对象形式：`.borderRadius({ topLeft: 12, … })` 与 `.border({ …, radius: 17 })`。 */
const RADIUS_OBJECT = /\.borderRadius\(\s*\{([^}]*)\}\s*\)/g;
const BORDER_OBJECT = /\.border\(\s*\{([^}]*)\}\s*\)/g;
const OBJECT_ENTRY = /\b(?:topLeft|topRight|bottomLeft|bottomRight|radius)\s*:\s*(\d+(?:\.\d+)?)/g;

/** 从对象字面量里取圆角数字（非数字/表达式一律跳过，不做猜测）。 */
export function extractObjectRadii(text) {
  const values = [];
  for (const hit of text.matchAll(OBJECT_ENTRY)) { values.push(Number(hit[1])); }
  return values;
}

/** 读随包 WebUI 实际用过的圆角集合（token ∪ 模块 CSS 字面量）。 */
export function readAllowance() {
  const trees = findCoreTrees(ROOT);
  for (const tree of trees.slice().reverse()) {
    const scoped = join(tree, 'node_modules', '@deepseek-ai');
    if (!existsSync(scoped)) { continue; }
    const values = new Set([0]);
    let cssFiles = 0;
    const walk = (current) => {
      for (const name of readdirSync(current)) {
        const full = join(current, name);
        const info = statSync(full);
        if (info.isDirectory()) { walk(full); continue; }
        if (!name.endsWith('.css')) { continue; }
        cssFiles += 1;
        const text = readFileSync(full, 'utf8');
        for (const hit of text.matchAll(/border-radius\s*:\s*(\d+)px/g)) { values.add(Number(hit[1])); }
      }
    };
    try {
      walk(scoped);
    } catch (_) {
      continue;
    }
    const tokens = [];
    for (const pkg of readdirSync(scoped)) {
      const base = join(scoped, pkg, 'src', 'styles', 'base.css');
      if (!existsSync(base)) { continue; }
      for (const hit of readFileSync(base, 'utf8').matchAll(/--dsw-radius-[a-z]+\s*:\s*(\d+)px/g)) {
        tokens.push(Number(hit[1]));
      }
    }
    for (const value of tokens) { values.add(value); }
    if (cssFiles > 0) {
      return { allowance: [...values].sort((left, right) => left - right), source: `core ${coreVersionOf(tree)}（${cssFiles} 份 CSS + token）` };
    }
  }
  return { allowance: [...DEFAULT_ALLOWANCE], source: '默认并集（未找到核心树）' };
}

/** 单个取值是否放行。`exempt` 为行尾豁免注释。 */
export function isAllowed(value, allowance, exempt) {
  if (exempt) { return true; }
  if (!Number.isFinite(value)) { return true; }
  if (value >= PILL) { return true; }
  return allowance.includes(value);
}

function listEts(dir) {
  const out = [];
  const walk = (current) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name);
      const info = statSync(full);
      if (info.isDirectory()) { walk(full); continue; }
      if (name.endsWith('.ets')) { out.push(full); }
    }
  };
  if (!existsSync(dir)) { return out; }
  walk(dir);
  return out.sort();
}

/** 扫描全部 `.ets`，返回 [{file, line, value}]。 */
export function scanRadii(allowance) {
  const found = [];
  for (const file of listEts(SCAN_DIR)) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('.borderRadius(') && !text.includes('.border(')) { continue; }
    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const exempt = /\/\/\s*radius-exempt\s*:/.test(line);
      if (exempt) { continue; }
      if (!line.includes('.borderRadius(') && !line.includes('.border(')) { continue; }
      const values = [];
      for (const hit of line.matchAll(RADIUS_CALL)) { values.push(Number(hit[1])); }
      for (const hit of line.matchAll(RADIUS_OBJECT)) { values.push(...extractObjectRadii(hit[1])); }
      for (const hit of line.matchAll(BORDER_OBJECT)) { values.push(...extractObjectRadii(hit[1])); }
      for (const value of values) {
        if (!isAllowed(value, allowance, false)) {
          found.push({ file: relative(ROOT, file).split('\\').join('/'), line: index + 1, value });
        }
      }
    }
  }
  return found;
}

function selfTest(allowance) {
  const cases = [
    ['并集内 8 放行', 8, false, true],
    ['并集内 10（键帽）放行', 10, false, true],
    ['并集内 20（token）放行', 20, false, true],
    ['并集内 28（panel）放行', 28, false, true],
    ['0 放行', 0, false, true],
    ['胶囊 999 放行', 999, false, true],
    ['并集外 9 判红', 9, false, false],
    ['并集外 15 判红', 15, false, false],
    ['豁免的 15 放行', 15, true, true]
  ];
  let failed = 0;
  for (const [name, value, exempt, expected] of cases) {
    const actual = isAllowed(value, allowance, exempt);
    if (actual === expected) { console.log(`  ok    ${name}`); } else { failed += 1; console.log(`  FAIL  ${name}（期望 ${expected} 实际 ${actual}）`); }
  }
  if (failed > 0) {
    console.error(`❌ 自检失败 ${failed} 项`);
    process.exit(1);
  }
  // 对象形式解析：`.borderRadius({ topLeft: 9 })` 与 `.border({ width: 1, radius: 17 })` 都要抓出来，
  // 非数字（表达式 / token）必须跳过，不能凭空判红。
  const objectCases = [
    ['对象形式抓到 9', '.borderRadius({ topLeft: 9 })', [9]],
    ['对象形式四个角', '.borderRadius({ topLeft: 12, topRight: 12 })', [12, 12]],
    ['border 形式抓到 17', '.border({ width: 1, radius: 17 })', [17]],
    ['非数字跳过', '.borderRadius({ topLeft: this.attached ? 0 : 12 })', []]
  ];
  for (const [name, source, expected] of objectCases) {
    const actual = extractObjectRadii(source);
    if (JSON.stringify(actual) === JSON.stringify(expected)) { console.log(`  ok    ${name}`); } else {
      failed += 1;
      console.log(`  FAIL  ${name}（期望 ${JSON.stringify(expected)} 实际 ${JSON.stringify(actual)}）`);
    }
  }
  if (failed > 0) {
    console.error(`❌ 自检失败 ${failed} 项`);
    process.exit(1);
  }
  console.log('自检通过：9 类取值判定 + 4 类对象形式解析符合预期');
}

function main() {
  const args = process.argv.slice(2);
  const { allowance, source } = readAllowance();
  if (args.includes('--self-test')) { selfTest(allowance); return; }
  const found = scanRadii(allowance);
  if (args.includes('--list')) {
    const tally = new Map();
    for (const row of found) { tally.set(row.value, (tally.get(row.value) ?? 0) + 1); }
    console.log(`并集外取值：${[...tally.entries()].map(([value, count]) => `${value}×${count}`).join(' ') || '（无）'}`);
  }
  if (found.length > 0) {
    for (const row of found.slice(0, 40)) { console.log(`  FAIL  ${row.file}:${row.line}  borderRadius(${row.value})`); }
    if (found.length > 40) { console.log(`  … 还有 ${found.length - 40} 处`); }
    console.error(`❌ ${found.length} 处圆角不在 WebUI 集合里（${source}：${allowance.join('/')}）；改成集合内的值或写 // radius-exempt: 理由`);
    process.exit(1);
  }
  console.log(`✅ 圆角对齐：全部落在 WebUI 用过的集合里（${source}：${allowance.join('/')}）`);
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-radius-scale.mjs')) { main(); }
