#!/usr/bin/env node
/**
 * 门禁：桌面壳帧节奏采样器（DEBUG-only）的静态面 + 接线纪律。
 *
 * 【为什么需要】`DesktopFrameSampler.ets` 是长会话性能判据（帧间隔 p95 / 主线程阻塞）
 * 的应用内读数来源。它有三个"看起来无害、实际会出事"的点，靠人眼盯不住：
 *   1. **只在 DEBUG 武装**：一旦接线漏在 release 分支里，正式包会每帧跑一个回调
 *      （`displaySync.start()` 是常驻），这不是"多打点日志"，是持续的开销与耗电；
 *   2. **必须能停**：进后台不停采，`frameMetricsMeasured` 的订阅会跨前后台泄漏，
 *      重进前台再订阅一次就变成双份样本（读数直接错一倍）；
 *   3. **只写自己的诊断标记**：采样产物固定 `<filesDir>/perf-frame-sampler.jsonl`，
 *      换成别的文件名/别的目录会撞上既有诊断文件（`diag-web-console` 等）的回收逻辑。
 *
 * 【钉什么】
 *   1. 采样器源文件存在，且 `displaySync` / `frameMetricsMeasured` / 追加写三条通道都在；
 *   2. 分位档 p50/p95/p99 与窗口 5 s、阻塞档 200 ms 是字面常量，改档必须改本门禁；
 *   3. **不新增桥方法、不申请权限**（采样器是只读度量，付桥面/权限成本没有理由）；
 *   4. `EntryAbility.ets` 的接线：`start` 恰好一次且文本上落在 `if (BuildProfile.DEBUG) {`
 *      的花括号内；`stop` 在 `onBackground` 体内；`resume` 在 `onForeground` 体内且同样受 DEBUG 闸；
 *   5. `--self-test` 变异体：撤 DEBUG 闸 / 改成 true / 常量化窗口 / 去掉 0.99 / 换标记文件名 /
 *      删 `off('frameMetricsMeasured'` / 在文件尾追加一条无闸调用 —— 七条都必须判红。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 *
 * 用法：
 *   node tools/check-desktop-frame-sampler.mjs
 *   node tools/check-desktop-frame-sampler.mjs --build-profile <dir>   （契约文件用别的形态名时）
 *   node tools/check-desktop-frame-sampler.mjs --self-test
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  sampler: 'entry/src/main/ets/common/DesktopFrameSampler.ets',
  ability: 'entry/src/main/ets/entryability/EntryAbility.ets',
};

/** DEBUG 武装闸的字面：必须同时是显式 --ps dshFrameSampler 1 开关（默认关闭，不能每帧常驻 QA 包）。 */
const DEBUG_NEEDLE = 'if (BuildProfile.DEBUG && this.desktopFrameSamplerRequested) {';
/** 显式开关的解析行：缺省（未传参数）必须为 false。 */
const OPT_IN_ASSIGN = "this.desktopFrameSamplerRequested = String(want.parameters?.[KEY_LAUNCH_FRAME_SAMPLER] ?? '') === '1';";

/** 采样器里必须存在的通道字面（少一条就是"某条口径没接上"）。 */
const SAMPLER_NEEDLES = [
  ["import { displaySync } from '@kit.ArkGraphics2D';", 'displaySync 走 ArkGraphics2D kit（不要直连 @ohos 包）'],
  ['displaySync.create()', '帧节拍来自 displaySync 实例'],
  ["sync.on('frame'", '订阅每帧'],
  ['sync.start()', '启动回调'],
  ['sync.stop()', '必须能停'],
  ["'frameMetricsMeasured'", '分段读数（输入/布局耗时）'],
  ["off('frameMetricsMeasured'", '退订，防跨前后台泄漏'],
  ['fs.OpenMode.APPEND', '诊断产物追加写（不要 TRUNC，会抹掉上一窗口）'],
  ['perf-frame-sampler.jsonl', '固定标记文件名'],
  ['percentile(sorted, 0.5)', 'p50'],
  ['percentile(sorted, 0.95)', 'p95'],
  ['percentile(sorted, 0.99)', 'p99'],
  ['countOver(sorted, BUDGET_BLOCK_MS)', '200 ms 阻塞档'],
];

/** 采样器里不许出现的东西（付了不该付的成本，或口径混淆）。 */
const SAMPLER_FORBIDDEN = [
  ['javaScriptProxy', '采样器不经桥；新增桥对象会牵动 methodList 契约'],
  ['__DSHM_BRIDGES__', '采样器不经桥'],
  ['requestPermissionsFromUser', '采样不申请权限'],
  ['fontSize(', '采样器不是 UI 组件，不该有排版属性'],
];

const NUMERIC = [
  ['WINDOW_MS: number = 5000', '窗口 5 s（档位改了必须同步门禁与报告口径）'],
  ['FRAME_SAMPLE_LIMIT: number = 4096', '单窗口样本上限'],
  ['BUDGET_FRAME_MS: number = 16.67', '一帧预算 16.67 ms'],
  ['BUDGET_BLOCK_MS: number = 200', '主线程「必处理」阻塞档 200 ms'],
];

function load(root) {
  const texts = {};
  const problems = [];
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      problems.push(`✗ 缺少受检文件：${rel}`);
      texts[key] = '';
      continue;
    }
    texts[key] = readFileSync(abs, 'utf8');
  }
  return { texts, problems };
}

/** 返回 `needle` 在文本里第 order 次出现的下标；找不到回 -1。 */
function indexOfNth(text, needle, order) {
  let from = 0;
  let found = -1;
  for (let i = 0; i <= order; i += 1) {
    found = text.indexOf(needle, from);
    if (found < 0) return -1;
    from = found + needle.length;
  }
  return found;
}

/**
 * 从 `openIndex` 处的 `{` 起做花括号配对，返回块结束下标。
 * 只按大括号计数，且跳过字符串/注释里的花括号（采样器与 EntryAbility 都有中文注释）。
 */
function blockEnd(text, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i += 1;
        i += 1;
      }
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

/** 命中的最近一个 `function name(` / `name(...) {` 的所属函数名（与 repo 里既有门禁同口径）。 */
function enclosingFunction(text, index) {
  const pattern = /function\s+([A-Za-z_$][\w$]*)\s*\(|^\s{2}([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*[\w<>[\]|.]+\s*)?\{/gm;
  let match;
  let name = null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > index) break;
    name = match[1] ?? match[2];
  }
  return name;
}

/** 去掉行注释与块注释（字符串里的 // 不误伤），用于「不许出现」的判断。 */
function stripComments(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < text.length && text[i] !== quote) {
        out += text[i];
        if (text[i] === '\\' && i + 1 < text.length) {
          out += text[i + 1];
          i += 1;
        }
        i += 1;
      }
      if (i < text.length) {
        out += text[i];
        i += 1;
      }
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/** 判据 1 + 2：采样器三条通道与数值档。 */
function checkSampler(texts, problems) {
  const text = texts.sampler;
  if (text.length === 0) return;
  // 全部判据都只看**代码**（剥掉注释）：头注里为解释纪律会写「不经 __DSHM_BRIDGES__」、
  // 也会写标记文件名，那些不是违规；反过来，注释里写着通道名而代码里没有，属于假绿。
  const code = stripComments(text);
  for (const [needle, why] of SAMPLER_NEEDLES) {
    if (!code.includes(needle)) {
      problems.push(`✗ ${FILES.sampler}：缺少 \`${needle}\`（${why}）`);
    }
  }
  for (const [needle, why] of SAMPLER_FORBIDDEN) {
    if (code.includes(needle)) {
      problems.push(`✗ ${FILES.sampler}：出现 \`${needle}\`（${why}）`);
    }
  }
  for (const [needle, why] of NUMERIC) {
    if (!code.includes(needle)) {
      problems.push(`✗ ${FILES.sampler}：常量档不是 \`${needle}\`（${why}）`);
    }
  }
}

/** 判据 3：接线纪律（start 受 DEBUG 闸、stop 在 onBackground、resume 在 onForeground 且受闸）。 */
function checkWiring(texts, problems) {
  const text = texts.ability;
  if (text.length === 0) return;

  const importNeedle = "from '../common/DesktopFrameSampler';";
  const importIndex = text.indexOf(importNeedle);
  if (importIndex < 0) {
    problems.push(`✗ ${FILES.ability}：没有 import DesktopFrameSampler`);
    return;
  }
  for (const symbol of ['startDesktopFrameSampler', 'stopDesktopFrameSampler', 'resumeDesktopFrameSampler']) {
    const symImport = text.slice(Math.max(0, importIndex - 120), importIndex);
    if (!symImport.includes(symbol)) {
      problems.push(`✗ ${FILES.ability}：import 里缺 \`${symbol}\``);
    }
  }
  for (const needle of ['KEY_LAUNCH_FRAME_SAMPLER', "dshFrameSampler", OPT_IN_ASSIGN]) {
    if (!text.includes(needle)) {
      problems.push(`✗ ${FILES.ability}：缺帧采样器显式开关（默认关闭；需要 ${needle}）`);
    }
  }

  // DEBUG 闸在同一个 Ability 里有多处（启动探针等），所以判据是「落在**任一** DEBUG 花括号内」，
  // 不是"落在第一处"。块用花括号配对逐段求出；一处都没有就直接判红。
  const debugBlocks = [];
  let cursor = text.indexOf(DEBUG_NEEDLE);
  while (cursor >= 0) {
    const end = blockEnd(text, text.indexOf('{', cursor));
    if (end < 0) {
      problems.push(`✗ ${FILES.ability}：DEBUG 闸的花括号不配对（偏移 ${cursor}）`);
      return;
    }
    debugBlocks.push([cursor, end]);
    cursor = text.indexOf(DEBUG_NEEDLE, end);
  }
  if (debugBlocks.length === 0) {
    problems.push(`✗ ${FILES.ability}：找不到 \`${DEBUG_NEEDLE}\`，采样器没有 DEBUG 闸`);
    return;
  }

  for (const [symbol, where] of [
    ['startDesktopFrameSampler(', 'start（武装）'],
    ['resumeDesktopFrameSampler(', 'resume（回前台恢复）'],
  ]) {
    const hits = text.split(symbol).length - 1;
    if (hits !== 1) {
      problems.push(`✗ ${FILES.ability}：\`${symbol}\` 出现 ${hits} 次，必须恰好 1 次（${where}）`);
      continue;
    }
    const at = text.indexOf(symbol);
    const guarded = debugBlocks.some(([from, to]) => at > from && at < to);
    if (!guarded) {
      problems.push(`✗ ${FILES.ability}：\`${symbol}\` 不在任何 \`${DEBUG_NEEDLE}\` 花括号内`
        + '（release 会每帧跑常驻回调）');
    }
  }

  const calls = [
    ['stopDesktopFrameSampler(', 'onBackground'],
    ['resumeDesktopFrameSampler(', 'onForeground'],
  ];
  for (const [symbol, owner] of calls) {
    const at = text.indexOf(symbol);
    if (at < 0) {
      problems.push(`✗ ${FILES.ability}：缺少 \`${symbol}\``);
      continue;
    }
    const actual = enclosingFunction(text, at);
    if (actual !== owner) {
      problems.push(`✗ ${FILES.ability}：\`${symbol}\` 落在 ${actual ?? '未知函数'} 里，应在 ${owner}`);
    }
  }
}

function judge(root) {
  const { texts, problems } = load(root);
  checkSampler(texts, problems);
  checkWiring(texts, problems);
  return problems;
}

function selfTest(sourceRoot) {
  const mutants = [
    {
      name: '① DEBUG 闸整体撤掉（全部改成 if (true)）',
      fileKey: 'ability',
      mutate: (text) => text.split(DEBUG_NEEDLE).join('if (true) {'),
    },
    {
      name: '② 文件尾再追加一条无闸武装调用',
      fileKey: 'ability',
      mutate: (text) => `${text}\nstartDesktopFrameSampler('x', win);\n`,
    },
    {
      name: '③ 采样窗口从 5 s 改成 1 s',
      fileKey: 'sampler',
      mutate: (text) => text.replace('WINDOW_MS: number = 5000', 'WINDOW_MS: number = 1000'),
    },
    {
      name: '④ 去掉 p99 档',
      fileKey: 'sampler',
      mutate: (text) => text.replace('p99: percentile(sorted, 0.99)', 'p99: -1'),
    },
    {
      name: '⑤ 换掉标记文件名',
      fileKey: 'sampler',
      mutate: (text) => text.replace("'perf-frame-sampler.jsonl'", "'perf.jsonl'"),
    },
    {
      name: '⑥ 删掉 frameMetricsMeasured 退订',
      fileKey: 'sampler',
      mutate: (text) => text.replace("win.off('frameMetricsMeasured', this.metricsCallback);", 'void 0;'),
    },
    {
      name: '⑦ 把 stop 挪出 onBackground（挂到 onForeground 体）',
      fileKey: 'ability',
      mutate: (text) => text
        .replace(/\n\s*stopDesktopFrameSampler\(\);\n/, '\n')
        .replace(/(onForeground\(\): void \{)/, '$1\n    stopDesktopFrameSampler();'),
    },
    {
      name: '⑧ 去掉显式开关（恢复成 DEBUG 包默认每帧武装）',
      fileKey: 'ability',
      mutate: (text) => text.replace(OPT_IN_ASSIGN, 'this.desktopFrameSamplerRequested = true;'),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');
  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-frame-sampler-'));
    try {
      for (const rel of Object.values(FILES)) {
        const dst = join(dir, rel);
        mkdirSync(dirname(dst), { recursive: true });
        const src = join(sourceRoot, rel);
        if (existsSync(src)) copyFileSync(src, dst);
        else writeFileSync(dst, '', 'utf8');
      }
      const targetAbs = join(dir, FILES[mutant.fileKey]);
      const original = readFileSync(targetAbs, 'utf8');
      const mutated = mutant.mutate(original);
      if (mutated === original) {
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      writeFileSync(targetAbs, mutated, 'utf8');
      const problems = judge(dir);
      if (problems.length > 0) {
        console.log(`  ✅ ${mutant.name} ⇒ 判红（${problems.length} 处）`);
        passed += 1;
      } else {
        console.log(`  ❌ ${mutant.name} ⇒ 未判红（变异没被任何断言抓住）`);
        failed += 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`\n自检结果：通过 ${passed}/${mutants.length} 条变异体。`);
  if (failed === 0) {
    console.log('✅ 自检通过：每个变异都能被门禁判红。');
    process.exit(0);
  }
  console.log('❌ 自检失败：有变异体没被判红，门禁不可信。');
  process.exit(3);
}

const argv = process.argv.slice(2);
const rootArg = argv.includes('--root') ? argv[argv.indexOf('--root') + 1] : null;
const root = resolve(rootArg ?? DEFAULT_ROOT);

if (argv.includes('--self-test')) {
  selfTest(root);
}

console.log('# 桌面壳帧节奏采样器门禁');
console.log(`根目录：${root}\n`);

const problems = judge(root);
if (problems.length === 0) {
  console.log('✅ 通过：采样器三条通道在场、数值档与判据表一致、接线受 DEBUG 闸且能停。');
  process.exit(0);
}
console.error(`❌ 判红 ${problems.length} 条：\n`);
for (const problem of problems) console.error(`  ${problem}`);
process.exit(1);
