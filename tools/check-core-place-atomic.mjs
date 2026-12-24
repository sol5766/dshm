#!/usr/bin/env node
/**
 * 门禁：核心容器**只能原子发布**，且放置是单写者。
 *
 * ── 为什么需要（2026-12-14 事故，见 `docs/HANDOFF.md` 续五十七）──────────────
 * 同一工作树上有多条构建线时，两个 `pack-core --place-in-app` 会同时往
 * `hostruntime/src/main/resources/resfile/` 的**同一个最终文件名**拷 118 MB：
 * 01:41:33 的「放置后回读 sha256」判红（期望 `1186d33b…`、回读 `185a3dc5…`，
 * placed 当时只有 172,844 B）就是"读者读到了别人还没拷完的文件"。
 *
 * 判据分两层：
 *   1. **静态**：`tools/pack-core.mjs` 的放置路径必须写同目录临时名 → `rename` 发布，
 *      并且持有目录锁；不许再出现"直接 `copyFileSync(src, dst)` 到最终名"或
 *      `pack()` 里第二处 `cpSync(zipPath, dest)`。
 *   2. **运行时**：`node tools/pack-core.mjs --self-test-place` 四条用例（原子发布 /
 *      校验先于发布 / 单写者 / 僵尸锁接管）必须全绿。
 *
 * 用法：`node tools/check-core-place-atomic.mjs`
 *      `node tools/check-core-place-atomic.mjs --self-test`（四个变异体必须各自判红）
 */
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = resolve(ROOT, 'tools', 'pack-core.mjs');

/**
 * 判据表。每条 `why` 直接写成"人看得懂的红"，因为这条门禁要防的是**悄悄退回**旧形态。
 * `need` / `forbid` 都是正则，按顺序逐条判。
 */
const RULES = [
  {
    name: '原子发布：先写临时名再 rename',
    need: /renameSync\(tmp,\s*dst\)/,
    why: '放置必须以 `renameSync(tmp, dst)` 发布，直接覆盖最终名会在拷贝窗口里被别的读者读到半截（续五十七 的 172,844 B）',
  },
  {
    name: '临时名与最终名同目录',
    need: /\.placing-\$\{process\.pid\}/,
    why: '临时文件必须与最终名同目录（跨卷 rename 不是原子操作，会退化成 copy）',
  },
  {
    name: '单写者：放置持有目录锁',
    need: /const release = acquirePlaceLock\(dir,\s*waitMs\);/,
    why: '放置整段（清理 + 拷贝 + 发布 + 回读）必须在 `acquirePlaceLock` 里，否则两条构建线会互相截断',
  },
  {
    name: '锁用 wx 独占创建',
    need: /openSync\(path,\s*'wx'\)/,
    why: "锁必须是 `openSync(path,'wx')` 的独占创建；`existsSync` + 写入有 TOCTOU 窗口",
  },
  {
    name: '校验先于发布',
    need: /tmpSha\s*!==\s*srcSha/,
    why: '临时文件必须**发布前**校验；先 rename 再校验等于把坏字节发布出去',
  },
  {
    name: '禁止直接拷到最终名',
    forbid: /copyFileSync\(src,\s*dst\)/,
    why: '不许回到 `copyFileSync(src, dst)` 直接写最终名的旧形态',
  },
  {
    name: '禁止 pack() 里第二处非原子放置',
    forbid: /cpSync\(zipPath,\s*dest/,
    why: '`pack()` 里那段 `cpSync(zipPath, dest)` 已被移除；它让同一个容器被拷两遍且直接写可见名',
  },
];

function fail(msg) {
  console.error(`✗ ${msg}`);
}
function ok(msg) {
  console.log(`✓ ${msg}`);
}

/** @returns {string[]} 失败原因（空数组 = 绿） */
function inspect(sourceText) {
  /*
   * 先剥注释再判：`pack-core.mjs` 里有意保留了"这里原本是 `cpSync(zipPath, dest)`"这类
   * 事故说明，按原文匹配会把解释当违规（本门禁第一次跑就是这么自伤的）。
   */
  const code = stripComments(sourceText);
  const problems = [];
  for (const rule of RULES) {
    if (rule.need && !rule.need.test(code)) problems.push(`${rule.name}：${rule.why}`);
    if (rule.forbid && rule.forbid.test(code)) problems.push(`${rule.name}：${rule.why}`);
  }
  return problems;
}

/** 去掉块注释与整行 `//` 注释。只用于判据，不改源码。 */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
}

const STATIC_ONLY = process.argv.includes('--static-only');
const SELF_TEST = process.argv.includes('--self-test');

if (SELF_TEST) {
  /*
   * 变异体：每个都必须被静态判据抓到。变异前先断言"真的改动了"——
   * 若替换没命中（源码漂移），变异体本身就是坏的，直接判红，避免"假绿"。
   */
  const MUTANTS = [
    {
      name: '退回直接写最终名',
      from: 'publishAtomically(tmp, dst);',
      to: 'renameSync(tmp, dst); copyFileSync(src, dst);',
      expect: '禁止直接拷到最终名',
    },
    {
      name: '去掉放置锁',
      from: 'const release = acquirePlaceLock(dir, waitMs);',
      to: 'const release = () => {};',
      expect: '单写者：放置持有目录锁',
    },
    {
      name: '去掉临时文件校验',
      from: 'if (tmpSha !== srcSha) {',
      to: 'if (false) {',
      expect: '校验先于发布',
    },
    {
      name: 'rename 改成拷贝（失去原子性）',
      from: 'renameSync(tmp, dst);',
      to: 'copyFileSync(tmp, dst);',
      expect: '原子发布：先写临时名再 rename',
    },
  ];
  const original = readFileSync(SOURCE, 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'dshm-place-gate-selftest-'));
  let bad = 0;
  try {
    for (const m of MUTANTS) {
      if (!original.includes(m.from)) {
        fail(`变异体「${m.name}」锚点缺失：源码里找不到 ${JSON.stringify(m.from)} —— 变异体自身失效`);
        bad += 1;
        continue;
      }
      const mutated = original.split(m.from).join(m.to);
      const problems = inspect(mutated);
      if (problems.length === 0) {
        fail(`变异体「${m.name}」没被判红`);
        bad += 1;
        continue;
      }
      ok(`变异体「${m.name}」判红（${problems.length} 条：${m.expect} 等）`);
    }
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* 临时目录残留无碍 */ }
  }
  if (bad > 0) {
    console.error(`\n✗ 自检失败：${bad} 个变异体没被抓住`);
    process.exit(1);
  }
  console.log('\n✓ 自检通过：4/4 变异体均判红');
  process.exit(0);
}

const problems = inspect(readFileSync(SOURCE, 'utf8'));
for (const p of problems) fail(p);
if (problems.length > 0) {
  console.error(`\n✗ 放置纪律 ${problems.length} 条不满足（tools/pack-core.mjs）`);
  process.exit(1);
}
ok(`静态判据 ${RULES.length}/${RULES.length} 通过`);

if (!STATIC_ONLY) {
  const run = spawnSync(process.execPath, [SOURCE, '--self-test-place'], { encoding: 'utf8' });
  const out = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
  if (run.status !== 0) {
    console.error(out);
    fail(`放置器自检失败（rc=${run.status}）—— 修好再提交`);
    process.exit(1);
  }
  const line = out.split(/\r?\n/).filter((l) => l.includes('放置器自检')).pop() ?? '';
  ok(`运行时自检：${line.replace(/^\[pack-core\]\s*/, '') || 'rc=0'}`);
}
console.log('\n✓ 核心容器放置纪律：原子发布 + 单写者');
