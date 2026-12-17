#!/usr/bin/env node
/**
 * 第 23 轮任务 12 门禁：check-phone-tools-r22 干净检出可用性（R23-9 #1 P1 回归保护）。
 *
 * 【钉什么】
 *   CLEAN       在隔离临时树里构造"干净检出"（只复制门禁所需受控文件 + 已提交模板，
 *               刻意不复制被 `.gitignore:74` 忽略的根 `build-profile.json5`），
 *               真实执行 `check-phone-tools-r22.mjs` 主跑与 `--self-test`，均须 rc=0；
 *               并直接验证该临时树确实缺 `build-profile.json5`（旧强制读取在此必 ENOENT）。
 *   NO-LOCAL    静态判定 r22 门禁不再硬读根 `build-profile.json5`（`readText(...)` /
 *               `readFileSync(join(ROOT, ...))` / 旧 `for (const rel of EXPECTED_QA_FILES)
 *               fixtures[rel] = readText(rel);` 一行式），且必须保留已提交模板源
 *               （`BUILD_PROFILE_COMMITTED_SOURCES` / `build-profile.portable.json5` /
 *               `resolveBuildProfileFixture`），防退化为静默 SKIP。
 *   OLD-FP      旧玻璃判据（`!shell.includes("'writeGlassDiag'")`）在现行手机源码上仍
 *               误命中 `PLUGIN_COMPAT_JS` 能力表文本（判红基线）；新判据
 *               `judgeGlassBridgeExposure` 判绿；r22 门禁必须调用新判据且不得再包含旧
 *               `assert(!shell.includes("'writeGlassDiag'"))`。
 *
 * 不改任何应用源码/资源/现有 gate/gates.yml；仅在 os.tmpdir() 建临时副本，跑完即删。
 * 新门禁未登记 gates.yml（由 lead 收口登记）。
 *
 * 用法：
 *   node tools/check-phone-tools-gate-r23.mjs
 *   node tools/check-phone-tools-gate-r23.mjs --self-test
 * 退出码：0 通过；1 主跑判红；3 自检失败。需要 Node 22+。
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { judgeGlassBridgeExposure } from './check-phone-glass-diagnostics.mjs';
import {
  judgeLegacyBuildProfileRead,
  judgeOldGlassCriterion,
  resolveBuildProfileFixture
} from './check-phone-tools-r22.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const R22_GATE = 'tools/check-phone-tools-r22.mjs';
const BUILD_PROFILE_REL = 'build-profile.json5';

/** 干净检出模拟：r22 门禁主跑/自检读取的全部受控文件与目录（绝不含根 build-profile.json5）。 */
const CLEAN_FILES = [
  'tools/check-phone-tools-r22.mjs',
  'tools/check-phone-glass-diagnostics.mjs',
  'tools/dshm-verify.mjs',
  'tools/qa-identity/apply.mjs',
  'tools/qa-identity/restore.mjs',
  'tools/qa-identity/README.md',
  'AppScope/app.json5',
  'build-profile.portable.json5',
  'tools/build-profile.template.json5',
  'phone/src/main/ets/pages/WebApp.ets',
  'phone/src/main/resources/base/element/string.json',
  'phone/src/main/resources/en_US/element/string.json',
  'phone/src/main/resources/ja_JP/element/string.json',
  'phone/src/main/resources/de_DE/element/string.json',
  'phone/src/main/resources/fr_FR/element/string.json',
  'phone/src/main/resources/es_ES/element/string.json',
  'phone/src/main/resources/ru_RU/element/string.json',
  'phone/src/main/resources/pt_PT/element/string.json',
  'hostruntime/src/main/resources/base/element/string.json',
  'hostruntime/src/main/resources/en_US/element/string.json',
  ...['entry', 'phone', 'tablet'].flatMap((shell) => [
    `${shell}/src/main/resources/base/element/string.json`,
    `${shell}/src/main/resources/en_US/element/string.json`
  ])
];
const CLEAN_DIRS = ['entry', 'phone', 'tablet'].map((shell) => `${shell}/src/main/resources/base/profile`);

function readText(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

/* ───────────────────────── 静态判据 ───────────────────────── */

/** 干净检出输入清单不得包含被 gitignore 的根 build-profile.json5。 */
export function judgeCleanInputs(files, dirs) {
  const problems = [];
  for (const rel of files ?? []) {
    if (rel === BUILD_PROFILE_REL) {
      problems.push(`干净检出输入清单不得包含根 ${BUILD_PROFILE_REL}（gitignore 文件会掩盖旧缺陷）`);
    }
  }
  for (const rel of dirs ?? []) {
    if (rel === '.' || rel === '' || rel === BUILD_PROFILE_REL) {
      problems.push(`干净检出目录清单不得整仓复制（${rel || '(root)'} 会带入根 ${BUILD_PROFILE_REL}）`);
    }
  }
  return problems;
}

/** 静态判定 r22 门禁已摆脱对根 build-profile.json5 的强制读取，且保留已提交模板源。 */
export function judgeR22GateSource(sourceText) {
  const problems = [];
  const legacyPatterns = [
    [/readText\(\s*['"]build-profile\.json5['"]\s*\)/, "readText('build-profile.json5')"],
    [/readFileSync\([^)\n]*build-profile\.json5/, 'readFileSync(...build-profile.json5...)'],
    [/EXPECTED_QA_FILES\)\s*fixtures\[rel\]\s*=\s*readText\(rel\)/, 'for (EXPECTED_QA_FILES) fixtures[rel] = readText(rel) 一行式']
  ];
  for (const [re, label] of legacyPatterns) {
    if (re.test(sourceText)) problems.push(`r22 门禁仍硬读根 ${BUILD_PROFILE_REL}：${label}`);
  }
  for (const needle of ['BUILD_PROFILE_COMMITTED_SOURCES', 'build-profile.portable.json5', 'resolveBuildProfileFixture']) {
    if (!sourceText.includes(needle)) {
      problems.push(`r22 门禁缺已提交模板源标记 ${needle}（可能退化为静默 SKIP/硬读本机文件）`);
    }
  }
  if (!/rel\s*===\s*BUILD_PROFILE_REL\)\s*continue/.test(sourceText)) {
    problems.push('r22 门禁 loadRepoData 未见跳过本地 build-profile.json5 的分支（rel === BUILD_PROFILE_REL) continue）');
  }
  return problems;
}

/** 静态判定 r22 门禁玻璃检查组仍用新判据，不得退回旧误报判据。 */
export function judgeGateGlassCriterion(sourceText) {
  const problems = [];
  if (!sourceText.includes('judgeGlassBridgeExposure')) {
    problems.push('r22 门禁玻璃组未调用 judgeGlassBridgeExposure（新实际暴露面判据）');
  }
  if (/assert\(\s*!shell\.includes\(\s*["']'writeGlassDiag'["']\s*\)\s*\)/.test(sourceText)) {
    problems.push("r22 门禁仍含旧误报判据 assert(!shell.includes(\"'writeGlassDiag'\"))");
  }
  return problems;
}

/* ───────────────────────── 干净检出沙箱 ───────────────────────── */

export function buildCleanTree() {
  const problems = [];
  const dir = mkdtempSync(join(tmpdir(), 'dshm-r23-phone-tools-clean-'));
  problems.push(...judgeCleanInputs(CLEAN_FILES, CLEAN_DIRS));
  try {
    for (const rel of CLEAN_FILES) {
      const src = join(ROOT, rel);
      if (!existsSync(src)) { problems.push(`干净检出所需受控文件缺失：${rel}`); continue; }
      const dst = join(dir, rel);
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(src, dst);
    }
    for (const rel of CLEAN_DIRS) {
      const src = join(ROOT, rel);
      if (!existsSync(src)) { problems.push(`干净检出所需受控目录缺失：${rel}`); continue; }
      cpSync(src, join(dir, rel), { recursive: true });
    }
    if (existsSync(join(dir, BUILD_PROFILE_REL))) {
      problems.push(`干净检出模拟树竟含根 ${BUILD_PROFILE_REL}（不诚实）`);
    }
  } catch (e) {
    problems.push(`构造干净检出错：${String(e?.message ?? e)}`);
  }
  return { dir, problems };
}

export function runGateInCleanTree(dir) {
  const problems = [];
  const run = (args) => spawnSync(process.execPath, [join(dir, R22_GATE), ...args], {
    cwd: dir, encoding: 'utf8', timeout: 120000
  });
  const main = run([]);
  if (main.status !== 0 || !String(main.stdout).includes('✅ 通过')) {
    problems.push(`CLEAN 主跑 rc=${main.status}：${String(main.stderr || main.stdout || '').trim().slice(0, 500)}`);
  }
  const self = run(['--self-test']);
  if (self.status !== 0 || !String(self.stdout).includes('自检通过')) {
    problems.push(`CLEAN 自检 rc=${self.status}：${String(self.stderr || self.stdout || '').trim().slice(0, 500)}`);
  }
  return { problems, mainStatus: main.status, selfStatus: self.status, mainOut: String(main.stdout), selfOut: String(self.stdout) };
}

function checkCleanTree(dir) {
  const problems = [];
  if (existsSync(join(dir, BUILD_PROFILE_REL))) {
    problems.push(`CLEAN 模拟树不应含根 ${BUILD_PROFILE_REL}`);
  }
  // 旧强制读取在干净树上的真实行为基线：直接读必 ENOENT 非零。
  const legacyRead = spawnSync(process.execPath, ['-e',
    `require('node:fs').readFileSync(${JSON.stringify(join(dir, BUILD_PROFILE_REL))}, 'utf8')`],
  { encoding: 'utf8', timeout: 30000 });
  if (legacyRead.status === 0 || !/ENOENT/.test(String(legacyRead.stderr))) {
    problems.push(`CLEAN 旧强制读取基线异常：status=${legacyRead.status} stderr=${String(legacyRead.stderr || '').slice(0, 200)}`);
  }
  return problems;
}

/* ───────────────────────── 装载 / 主跑 / 自检 ───────────────────────── */

function loadData() {
  const gateSource = readText(R22_GATE);
  const phoneShell = readText('phone/src/main/ets/pages/WebApp.ets');
  const portableText = readText('build-profile.portable.json5');
  return { gateSource, phoneShell, portableText };
}

export function runStatic(data) {
  const problems = [];
  for (const p of judgeR22GateSource(data.gateSource)) problems.push(`[NO-LOCAL] ${p}`);
  for (const p of judgeGateGlassCriterion(data.gateSource)) problems.push(`[GLASS] ${p}`);
  // 旧误报必须仍可复现（红基线），新判据在现行手机源码上必须判绿。
  const oldFp = judgeOldGlassCriterion(data.phoneShell);
  if (oldFp.length === 0) problems.push('[OLD-FP] 旧玻璃判据在现行手机源码上未误报（红基线失效，锚点漂移？）');
  const newJudge = judgeGlassBridgeExposure(data.phoneShell);
  if (newJudge.length > 0) problems.push(`[GLASS] 新判据判红：${newJudge.join('；')}`);
  // 旧强制读取判红基线：干净检出（缺失）必判红；本机存在 build-profile 时旧实现不报。
  if (judgeLegacyBuildProfileRead(undefined).length === 0) {
    problems.push('[NO-LOCAL] 旧强制读取判红基线失效');
  }
  if (judgeLegacyBuildProfileRead(data.portableText).length !== 0) {
    problems.push('[NO-LOCAL] 旧强制读取判绿基线异常');
  }
  // 已提交模板源可用性（干净检出不依赖根 build-profile.json5）。
  const fixture = resolveBuildProfileFixture({ 'build-profile.portable.json5': data.portableText });
  if (fixture.problems.length > 0) problems.push(`[NO-LOCAL] 已提交模板源不可用：${fixture.problems.join('；')}`);
  return problems;
}

function selfTest(data) {
  const baseProblems = runStatic(data);
  if (baseProblems.length > 0) {
    console.error('自检前置失败：当前仓库本就判红：\n' + baseProblems.map((p) => '  ' + p).join('\n'));
    return 3;
  }
  const arms = [];
  const add = (name, problems, expectRed = true) => arms.push({ name, problems, expectRed });

  /* NO-LOCAL：旧强制读取 / 旧 fixture 读取模式必须判红 */
  add('NO-LOCAL 旧强制 readText(\'build-profile.json5\') 判红',
    judgeR22GateSource(data.gateSource + "\nconst legacy = readText('build-profile.json5');\n"));
  add('NO-LOCAL 旧 readFileSync 拼根 build-profile.json5 判红',
    judgeR22GateSource(data.gateSource + "\nconst legacy = readFileSync(join(ROOT, 'build-profile.json5'), 'utf8');\n"));
  add('NO-LOCAL 旧 EXPECTED_QA_FILES 一行式 readText 判红',
    judgeR22GateSource(data.gateSource + '\nfor (const rel of EXPECTED_QA_FILES) fixtures[rel] = readText(rel);\n'));
  add('NO-LOCAL 删除已提交模板源标记判红',
    judgeR22GateSource(data.gateSource.replaceAll('BUILD_PROFILE_COMMITTED_SOURCES', 'REMOVED_SOURCES')));
  add('NO-LOCAL 删除 resolveBuildProfileFixture 判红',
    judgeR22GateSource(data.gateSource.replaceAll('resolveBuildProfileFixture', 'removedResolver')));
  add('NO-LOCAL 去掉 loadRepoData 跳过本地 build-profile 分支判红',
    judgeR22GateSource(data.gateSource.replace(`if (rel === BUILD_PROFILE_REL) continue;`, '')));
  add('NO-LOCAL 干净检出输入含根 build-profile.json5 判红',
    judgeCleanInputs([...CLEAN_FILES, 'build-profile.json5'], CLEAN_DIRS));
  add('NO-LOCAL 干净检出目录整仓复制判红', judgeCleanInputs(CLEAN_FILES, ['.']));
  add('NO-LOCAL 旧强制读取干净检出差集判红（记录缺陷基线）', judgeLegacyBuildProfileRead(undefined));
  add('NO-LOCAL 已提交模板源判绿', resolveBuildProfileFixture({ 'build-profile.portable.json5': data.portableText }).problems, false);
  add('NO-LOCAL 缺全部已提交模板源判红', resolveBuildProfileFixture({}).problems);

  /* OLD-FP：旧误报红基线 / 旧判据回退 / 新判据绿 */
  add('OLD-FP 旧玻璃判据误命中兼容表文本判红（旧误报基线）', judgeOldGlassCriterion(data.phoneShell));
  add('OLD-FP 新判据放行兼容表文本判绿', judgeGlassBridgeExposure(data.phoneShell), false);
  add('OLD-FP r22 门禁退回旧 assert 判红',
    judgeGateGlassCriterion(data.gateSource + "\nassert(!shell.includes(\"'writeGlassDiag'\"));\n"));
  add('OLD-FP r22 门禁删除 judgeGlassBridgeExposure 判红',
    judgeGateGlassCriterion(data.gateSource.replaceAll('judgeGlassBridgeExposure', 'judgeBridgeExposureRemoved')));
  add('OLD-FP 真实暴露（methodList 登记 writeGlassDiag）仍判红',
    judgeGlassBridgeExposure(data.phoneShell.replace(
      "methodList: ['startPick',", "methodList: ['writeGlassDiag', 'startPick',")));

  /* CLEAN：真实干净检出树执行 r22 主跑 + 自检 */
  const clean = buildCleanTree();
  if (clean.problems.length > 0) {
    add('CLEAN 构造干净检出树判红', clean.problems);
  } else {
    try {
      add('CLEAN 模拟树确实缺根 build-profile.json5（旧读取必 ENOENT）', checkCleanTree(clean.dir), false);
      const run = runGateInCleanTree(clean.dir);
      add('CLEAN 干净检出运行 r22 主跑 + 自检判绿', run.problems, false);
    } finally {
      rmSync(clean.dir, { recursive: true, force: true });
    }
  }

  let bad = 0;
  for (const arm of arms) {
    const isRed = arm.problems.length > 0;
    const ok = arm.expectRed ? isRed : !isRed;
    if (ok) {
      console.log(`  ✅ ${arm.name} ⇒ ${arm.expectRed ? `判红（${arm.problems.length} 处）` : '判绿'}`);
    } else {
      bad += 1;
      console.error(`  ❌ ${arm.name} ⇒ 期望${arm.expectRed ? '判红' : '判绿'}，实际${isRed ? '判红：' + arm.problems.join('；') : '全绿'}`);
    }
  }
  if (bad > 0) {
    console.error(`\n❌ 自检失败：${bad}/${arms.length} 臂不符。`);
    return 3;
  }
  console.log(`\n✅ 自检通过：${arms.length} 条变异/判绿臂全部符合预期。`);
  return 0;
}

const isDirect = process.argv[1] !== undefined
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirect) {
  const data = loadData();
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  const problems = runStatic(data);
  const clean = buildCleanTree();
  problems.push(...clean.problems);
  let run = null;
  try {
    if (clean.problems.length === 0) {
      problems.push(...checkCleanTree(clean.dir));
      run = runGateInCleanTree(clean.dir);
      problems.push(...run.problems);
    }
  } finally {
    rmSync(clean.dir, { recursive: true, force: true });
  }
  if (problems.length > 0) {
    console.error(`❌ check-phone-tools-gate-r23 判红 ${problems.length} 处：`);
    for (const p of problems) console.error('  ✗ ' + p);
    process.exit(1);
  }
  const selfMatch = /自检通过：(\d+) 条/.exec(run.selfOut);
  console.log(`✅ 通过：r22 门禁不再硬读 gitignore 的 ${BUILD_PROFILE_REL}（夹具来自已提交模板源）；`
    + `干净检出模拟树（缺 ${BUILD_PROFILE_REL}，旧读取复现 ENOENT）内主跑 rc=0、自检 rc=0（${selfMatch?.[1] ?? '?'} 臂）；`
    + `旧玻璃判据误报红基线成立、新判据判绿，r22 门禁未退回旧判据。`);
  process.exit(0);
}