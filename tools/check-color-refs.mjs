#!/usr/bin/env node
/**
 * 门禁：ArkTS 里每一处 `$r('app.color.X')` 都必须在**本模块**的颜色资源里存在。
 *
 * 【为什么需要】2026-12-14 02:30 的签名构建判红在最贵的那一步：
 * `Unknown resource name 'desktop_preview_badge_fill'`（ArkTS 编译器报的是
 * `DesktopConversationPane.ets:4299`）。当时 `.ets` 已经改成新名字，但
 * `base/element/color.json` 还没登记 —— 编码器要到打包资源时才解析 `$r`，
 * 于是"静态检查绿、门禁绿、构建红"，白等一次签名。
 * 表面令牌门禁（`check-native-surface-tokens.mjs`）只钉**已登记**的名字与取值，
 * 钉不住"引用了没登记的名字"。本门禁补这一格。
 *
 * 【钉什么】
 *   1. 从每个模块的 `src/main/ets/**\/*.ets` 抽出 `$r('app.color.<名字>')`；
 *   2. 该模块 `resources/base/element/*.json` 的 `color` 段必须有这个名字（base 是必需档）；
 *   3. 该模块 `resources/dark/element/*.json` 也要有（深色切过去不能掉色）；
 *   4. 只认 `app.color.*`；`sys.color.*` 是系统资源，不参与本门禁（负样本不许误报）；
 *   5. `--root <目录>` 指定受检根；`--self-test` 复制受检文件到临时目录做四类变异，
 *      每个变异体都必须判红，用完自清。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 *
 * 用法：
 *   node tools/check-color-refs.mjs
 *   node tools/check-color-refs.mjs --root <仓库根目录>
 *   node tools/check-color-refs.mjs --self-test
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

/** 收集某目录下所有 `.ets`（递归）。 */
function etsFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) etsFiles(full, out);
    else if (name.endsWith('.ets')) out.push(full);
  }
  return out;
}

/** 读一个 element 目录里所有 json 的 `color` 段，返回 name 集合。 */
function colorNames(dir, problems, relDir) {
  const names = new Set();
  if (!existsSync(dir)) return names;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const abs = join(dir, name);
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(abs, 'utf8'));
    } catch (err) {
      problems.push(`✗ ${join(relDir, name)}：不是合法 JSON（${err.message}）`);
      continue;
    }
    const rows = parsed?.color;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (row && typeof row.name === 'string') names.add(row.name);
    }
  }
  return names;
}

/** 找出仓库里带 `src/main/ets` 的模块目录。 */
function modules(root) {
  const found = [];
  if (!existsSync(root)) return found;
  for (const name of readdirSync(root)) {
    const etsRoot = join(root, name, 'src', 'main', 'ets');
    if (existsSync(etsRoot)) found.push({ name, etsRoot, resRoot: join(root, name, 'src', 'main', 'resources') });
  }
  return found;
}

const REF = /\$r\(\s*(['"])app\.color\.([A-Za-z0-9_]+)\1/g;

/** 跑全部判据，返回问题数组；空即通过。 */
function judge(root) {
  const problems = [];
  let referenceCount = 0;
  for (const mod of modules(root)) {
    const base = colorNames(join(mod.resRoot, 'base', 'element'), problems,
      `${mod.name}/src/main/resources/base/element`);
    const dark = colorNames(join(mod.resRoot, 'dark', 'element'), problems,
      `${mod.name}/src/main/resources/dark/element`);
    const missingBase = new Map();
    const missingDark = new Map();
    for (const file of etsFiles(mod.etsRoot)) {
      const rel = file.slice(root.length).replace(/\\/g, '/').replace(/^\//, '');
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(REF)) {
        referenceCount += 1;
        const name = match[2];
        if (!base.has(name)) {
          if (!missingBase.has(name)) missingBase.set(name, []);
          missingBase.get(name).push(rel);
        } else if (!dark.has(name)) {
          if (!missingDark.has(name)) missingDark.set(name, []);
          missingDark.get(name).push(rel);
        }
      }
    }
    for (const [name, files] of missingBase) {
      problems.push(`✗ ${mod.name}：\`${name}\` 被 \`$r('app.color.${name}')\` 引用，`
        + `但 base/element 里没有这个颜色（${files.slice(0, 3).join('、')}`
        + `${files.length > 3 ? ` 等 ${files.length} 个文件` : ''}）`);
    }
    for (const [name, files] of missingDark) {
      problems.push(`✗ ${mod.name}：\`${name}\` 在 base 里有、dark 里没有`
        + `（深色切过去会掉色；${files.slice(0, 3).join('、')}）`);
    }
  }
  return { problems, referenceCount };
}

/* ── 命令行入口 ─────────────────────────────────────────────── */

function parseArgv(argv) {
  const result = { root: null, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') {
      result.root = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--self-test') {
      result.selfTest = true;
    }
  }
  return result;
}

/** 自检准备：把受检模块的 ets 与资源复制进临时目录（只带最小样本，跑得快）。 */
function stage(root, dir) {
  for (const mod of modules(root)) {
    const etsDst = join(dir, mod.name, 'src', 'main', 'ets');
    const resDst = join(dir, mod.name, 'src', 'main', 'resources');
    mkdirSync(etsDst, { recursive: true });
    mkdirSync(resDst, { recursive: true });
    // ets 要递归复制：`app.color.*` 的引用大多在 deskto/、pages/、view/ 子目录里，
    // 只拷顶层会让 ②③④ 三个变异体"锚点未命中"（自检本身就会失去意义）。
    for (const file of etsFiles(mod.etsRoot)) {
      const rel = file.slice(mod.etsRoot.length).replace(/^[\\/]/, '');
      const dst = join(etsDst, rel);
      mkdirSync(dirname(dst), { recursive: true });
      writeFileSync(dst, readFileSync(file));
    }
    for (const [from, to] of [
      [join(mod.resRoot, 'base', 'element'), join(resDst, 'base', 'element')],
      [join(mod.resRoot, 'dark', 'element'), join(resDst, 'dark', 'element')],
    ]) {
      if (!existsSync(from)) continue;
      for (const name of readdirSync(from)) {
        const src = join(from, name);
        if (!statSync(src).isFile()) continue;
        const dst = join(to, name);
        mkdirSync(dirname(dst), { recursive: true });
        writeFileSync(dst, readFileSync(src));
      }
    }
  }
}

function selfTest(sourceRoot) {
  const mutants = [
    {
      name: '① 某模块 ets 新引用一个没登记的颜色名',
      mutate: (dir) => appendToFirstEts(dir,
        `\nconst probe = $r('app.color.desktop_token_never_registered');\n`),
    },
    {
      name: '② 深色档删掉一个被引用的颜色（只留 base）',
      mutate: (dir) => dropFromDark(dir, 'desktop_surface_layer2'),
    },
    {
      name: '③ 引用名大小写打错（desktop_surface_layer2 → Desktop_surface_layer2）',
      mutate: (dir) => rewriteFirstEts(dir, (text) => text
        .replace(/app\.color\.desktop_surface_layer2/g, 'app.color.Desktop_surface_layer2')),
    },
    {
      name: '④ base 与 dark 同时删掉一个被引用的颜色（两档都缺）',
      mutate: (dir) => {
        dropFromDark(dir, 'desktop_surface_layer2');
        dropFromBase(dir, 'desktop_surface_layer2');
        return true;
      },
    },
    {
      name: '⑤ 负样本：只引用 sys.color.* 不允许误报',
      mutate: (dir) => appendToFirstEts(dir, `\nconst sysProbe = $r('sys.color.brand');\n`),
      expectRed: false,
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（第 ⑤ 条是负样本，必须保持绿）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-color-refs-'));
    try {
      stage(sourceRoot, dir);
      const changed = mutant.mutate(dir);
      if (changed === false) {
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      const { problems } = judge(dir);
      const red = problems.length > 0;
      const wantRed = mutant.expectRed !== false;
      if (red === wantRed) {
        console.log(`  ✅ ${mutant.name} ⇒ ${wantRed ? `判红（${problems.length} 处）` : '保持绿'}`);
        passed += 1;
      } else {
        console.log(`  ❌ ${mutant.name} ⇒ ${wantRed ? '未判红（变异没被抓住）' : '误报（负样本被判红）'}`);
        failed += 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  console.log(`\n自检结果：通过 ${passed}/${mutants.length} 条变异体。`);
  if (failed === 0) {
    console.log('✅ 自检通过：每个变异都能被门禁判红，负样本不误报。');
    process.exit(0);
  }
  console.log('❌ 自检失败：有变异体没被判红，门禁不可信。');
  process.exit(3);
}

/** 找一个含 `app.color.` 的 ets 并把追加内容写进去；找不到就试任意 ets。 */
function appendToFirstEts(dir, suffix) {
  for (const mod of modules(dir)) {
    for (const file of etsFiles(mod.etsRoot)) {
      const text = readFileSync(file, 'utf8');
      if (text.includes('app.color.')) {
        writeFileSync(file, text + suffix);
        return true;
      }
    }
  }
  for (const mod of modules(dir)) {
    const files = etsFiles(mod.etsRoot);
    if (files.length > 0) {
      writeFileSync(files[0], readFileSync(files[0], 'utf8') + suffix);
      return true;
    }
  }
  return false;
}

/** 改写第一个含 `app.color.` 的 ets。 */
function rewriteFirstEts(dir, transform) {
  for (const mod of modules(dir)) {
    for (const file of etsFiles(mod.etsRoot)) {
      const text = readFileSync(file, 'utf8');
      const next = transform(text);
      if (next !== text) {
        writeFileSync(file, next);
        return true;
      }
    }
  }
  return false;
}

/** 从某档的所有 element json 里删掉一条颜色。 */
function dropFromAny(dir, sub, name) {
  let hit = false;
  for (const mod of modules(dir)) {
    const elementDir = join(mod.resRoot, sub, 'element');
    if (!existsSync(elementDir)) continue;
    for (const file of readdirSync(elementDir)) {
      if (!file.endsWith('.json')) continue;
      const abs = join(elementDir, file);
      const parsed = JSON.parse(readFileSync(abs, 'utf8'));
      if (!Array.isArray(parsed?.color)) continue;
      const before = parsed.color.length;
      parsed.color = parsed.color.filter((row) => row?.name !== name);
      if (parsed.color.length !== before) {
        writeFileSync(abs, JSON.stringify(parsed, null, 2));
        hit = true;
      }
    }
  }
  return hit;
}

const dropFromDark = (dir, name) => dropFromAny(dir, 'dark', name);
const dropFromBase = (dir, name) => dropFromAny(dir, 'base', name);

const { root: cliRoot, selfTest: runSelfTest } = parseArgv(process.argv.slice(2));
const root = resolve(cliRoot ?? DEFAULT_ROOT);

if (runSelfTest) selfTest(root);

console.log('# 颜色引用门禁（$r(app.color.*) 必须有同名资源）');
console.log(`根目录：${root}\n`);

const { problems, referenceCount } = judge(root);
if (problems.length === 0) {
  console.log(`✅ 通过：${referenceCount} 处 \`$r('app.color.*')\` 全部能在本模块 base/dark 两档找到同名资源。`);
  process.exit(0);
}
console.error(`❌ 判红 ${problems.length} 条：\n`);
for (const problem of problems) console.error(`  ${problem}`);
console.error('\n处置：改名字前先在两档资源里登记同名颜色，或把引用改回已登记的令牌；'
  + '`Unknown resource name` 是构建阶段才报的错，别等到签名那一步。');
process.exit(1);
