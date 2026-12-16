#!/usr/bin/env node
/**
 * 门禁：设置·通用页组标题颜色与字号层级（主循环 + 两个自定义标题块）。
 *
 * 【为什么需要】WebUI `dsh-client-ui-settings-general/src/client/GeneralSection.tsx:31-36`
 *   给每个通用设置分组渲染 `<h3 className={css.groupTitle}>{group.label}</h3>`，
 *   `GeneralSection.module.css:34-40` 的 `.groupTitle` 是 13/22/500、颜色
 *   `var(--dsw-alias-label-primary)`（= 原生 `sys.color.font_primary`）。
 *   原生 `SettingsGeneral.ets` 有三处组标题渲染：
 *     1. 通用主循环 `Text(this.groupTitle(group.title))`（`:568-577`）；
 *     2. 工作步骤/显示分组 `transcriptBlock()` 的 `desktop_settings_chat_group_title`；
 *     3. 交互分组 `interactionBlock()` 的 `desktop_settings_interaction_group_title`。
 *   三处必须同档 13/22/500 primary，不能回落 tertiary/secondary。
 *
 * 【范围】只钉 `SettingsGeneral.ets` 的组标题块；其它设置子页的分区标题/字段标签
 *   字号层级不在本门禁范围。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红（门禁没牙）。
 *
 * 用法：
 *   node tools/check-settings-titles.mjs
 *   node tools/check-settings-titles.mjs --root <仓库根目录>
 *   node tools/check-settings-titles.mjs --self-test
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
  rmSync,
  writeFileSync,
  mkdtempSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const REL_GENERAL = 'entry/src/main/ets/view/SettingsGeneral.ets';

/** 三处组标题的锚点（各自文本节点起，到标题块 `.width('100%')` 止）。 */
const TITLE_BLOCKS = [
  {
    name: '通用主循环组标题',
    start: 'Text(this.groupTitle(group.title))',
    end: ".width('100%')",
  },
  {
    name: '显示分组（工作步骤卡）组标题',
    start: "Text($r('app.string.desktop_settings_chat_group_title'))",
    end: ".width('100%')",
  },
  {
    name: '交互分组组标题',
    start: "Text($r('app.string.desktop_settings_interaction_group_title'))",
    end: ".width('100%')",
  },
];

function loadSources(root) {
  const abs = join(root, REL_GENERAL);
  if (!existsSync(abs)) {
    return { text: '', problems: [`✗ 缺少受检文件：${REL_GENERAL}`] };
  }
  return { text: readFileSync(abs, 'utf8'), problems: [] };
}

/** 取某个组标题的完整样式块；锚点或闭尾缺失返回空串。 */
function titleBlock(text, spec) {
  const start = text.indexOf(spec.start);
  if (start < 0) return '';
  const end = text.indexOf(spec.end, start + spec.start.length);
  if (end < 0) return '';
  return text.slice(start, end + spec.end.length);
}

/** 把主循环以外的同名标题块检查清楚：三个标题块都满足 13/22/500 primary。 */
function judge(root) {
  const { text, problems } = loadSources(root);
  if (text.length === 0) return problems;

  for (const spec of TITLE_BLOCKS) {
    const block = titleBlock(text, spec);
    if (block.length === 0) {
      problems.push(`✗ ${REL_GENERAL}：缺 ${spec.name} 渲染块（锚点 ${spec.start}）`);
      continue;
    }
    if (!/\.fontSize\(Fs\.COMPACT\)/.test(block)) {
      problems.push(`✗ ${REL_GENERAL}：${spec.name} 字号应为 13（Fs.COMPACT，W:GeneralSection.module.css:36）`);
    }
    if (!/\.lineHeight\(22\)/.test(block)) {
      problems.push(`✗ ${REL_GENERAL}：${spec.name} 行高应为 22（W:GeneralSection.module.css:37）`);
    }
    if (!/\.fontWeight\(FontWeight\.Medium\)/.test(block)) {
      problems.push(`✗ ${REL_GENERAL}：${spec.name} 字重应为 500（FontWeight.Medium，W:GeneralSection.module.css:38）`);
    }
    if (!/\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/.test(block)) {
      problems.push(`✗ ${REL_GENERAL}：${spec.name} 墨色应为 primary（W:GeneralSection.module.css:39 label-primary）`);
    }
    if (/sys\.color\.font_(secondary|tertiary)/.test(block)) {
      problems.push(`✗ ${REL_GENERAL}：${spec.name} 不得回落 secondary/tertiary 墨色`);
    }
  }
  return problems;
}

/* ── 命令行入口 ─────────────────────────────────────────────────── */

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

/** 只把某一个组标题块里的片段替换掉（避免误伤其它同名属性）。 */
function mutateBlock(text, spec, replace) {
  const block = titleBlock(text, spec);
  if (block.length === 0) return text;
  const mutated = replace(block);
  if (mutated === block) return text;
  return text.replace(block, mutated);
}

function selfTest(sourceRoot) {
  const [mainSpec, chatSpec, interactionSpec] = TITLE_BLOCKS;
  const mutants = [
    {
      name: '① 主循环组标题墨色回 tertiary（WebUI `.groupTitle` 是 label-primary）',
      mutate: (text) => mutateBlock(text, mainSpec,
        (block) => block.replace("sys.color.font_primary", 'sys.color.font_tertiary')),
    },
    {
      name: '② 工作步骤组标题墨色回 tertiary（WebUI `.groupTitle` 是 label-primary）',
      mutate: (text) => mutateBlock(text, chatSpec,
        (block) => block.replace("sys.color.font_primary", 'sys.color.font_tertiary')),
    },
    {
      name: '③ 交互组标题墨色回 secondary（WebUI `.groupTitle` 是 label-primary）',
      mutate: (text) => mutateBlock(text, interactionSpec,
        (block) => block.replace("sys.color.font_primary", 'sys.color.font_secondary')),
    },
    {
      name: '④ 主循环组标题字号回 14（WebUI `.groupTitle` 是 13）',
      mutate: (text) => mutateBlock(text, mainSpec,
        (block) => block.replace('fontSize(Fs.COMPACT)', 'fontSize(Fs.BODY)')),
    },
    {
      name: '⑤ 工作步骤组标题行高回 20（WebUI `.groupTitle` 是 22）',
      mutate: (text) => mutateBlock(text, chatSpec,
        (block) => block.replace('lineHeight(22)', 'lineHeight(20)')),
    },
    {
      name: '⑥ 交互组标题字重回 Regular（WebUI `.groupTitle` 是 500）',
      mutate: (text) => mutateBlock(text, interactionSpec,
        (block) => block.replace('FontWeight.Medium', 'FontWeight.Regular')),
    },
    {
      name: '⑦ 工作步骤组标题块丢失（标题不渲染）',
      mutate: (text) => text.replace("          Text($r('app.string.desktop_settings_chat_group_title'))\n",
        ''),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');

  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-settings-titles-'));
    try {
      const dst = join(dir, REL_GENERAL);
      mkdirSync(dirname(dst), { recursive: true });
      const src = join(sourceRoot, REL_GENERAL);
      if (existsSync(src)) copyFileSync(src, dst);
      else writeFileSync(dst, '', 'utf8');
      const original = readFileSync(dst, 'utf8');
      const mutated = mutant.mutate(original);
      if (mutated === original) {
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      writeFileSync(dst, mutated, 'utf8');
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
    process.exitCode = 0;
  } else {
    console.log('❌ 自检失败：有变异体没被判红，门禁不可信。');
    process.exitCode = 3;
  }
}

const { root: cliRoot, selfTest: runSelfTest } = parseArgv(process.argv.slice(2));
const root = resolve(cliRoot ?? DEFAULT_ROOT);

if (runSelfTest) {
  selfTest(root);
} else {
  console.log('# 设置·通用页组标题颜色与字号门禁');
  console.log(`根目录：${root}\n`);

  const problems = judge(root);
  if (problems.length === 0) {
    console.log('✅ 通过：主循环、显示分组与交互分组组标题均为 13/22/500 primary。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按 WebUI `GeneralSection.module.css:34-40` 的 `.groupTitle` 改回 13/22/500 label-primary。');
    process.exitCode = 1;
  }
}