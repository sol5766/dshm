#!/usr/bin/env node
/*
 * 工具链自签名门禁（2026-09-27 新增）。
 *
 * ─────────────── 为什么需要它 ───────────────
 * AGENTS.md 的硬要求："所有沙箱内 ELF 必须**构建期自签名**"（execve 受签名域管辖）。
 * 但这条要求原本**没有任何门禁**守着，而 `place-toolchain.mjs` 在找不到宿主 python3 时
 * 只打一行 ⚠ 就**跳过签名并 exit 0** ⇒ 构建全绿、装机后工具链真身全被拒。
 *
 * 真实事故：本机 PATH 无 python3/python/py（只有 DevEco 的 jbr 与 node），
 * 于是长期未签名，设备上 `exec 探测 = python3.12=denied, git=denied, git-core/git=denied`，
 * 直到外部审查才发现。**构建端一切正常，症状只在设备上显现** —— 正是需要门禁的情形。
 *
 * ─────────────── 检查什么 ───────────────
 *   ① 两个归档目录里 `dshm-signed.txt` 标记存在；
 *   ② 标记是"前缀 + 内容摘要"形态（裸常量会让"未签名→已签名"这种换代测不出来，
 *      端侧判成没变、不重解 ⇒ 白签一场）；
 *   ③ 标记里的摘要与归档**实际大小之和**自洽（证明标记没被伪造、归档没被偷换）。
 *
 * 退出码：0 通过 / 1 有问题 / 3 环境不足（没跑成，不算通过）。
 */
import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEST = process.env.DSHM_TOOLCHAIN_DEST
  ? resolve(process.env.DSHM_TOOLCHAIN_DEST)
  : join(ROOT, 'hostruntime', 'src', 'main', 'resources', 'resfile', 'toolchain');
const MARKER = 'dshm-signed.txt';

/*
 * 每个工具链 root 必带归档（反馈 #46）：不能只看标记摘要，否则缺了 tmux/gh 依赖包的
 * 空目录/残缺目录也能通过。python/git 归档名由版本常量生成，这里按必需文件校验。
 */
const REQUIRED_ARCHIVES = {
  python: ['cpython-3.12.14-aarch64-musl.tar.gz'],
  git: ['git-2.47.3-r0.tar.gz'],
  tmux: ['tmux-alpine.tar.gz', 'libevent-alpine.tar.gz', 'libncursesw-alpine.tar.gz',
    'ncurses-terminfo-base-alpine.tar.gz'],
  gh: ['github-cli-alpine.tar.gz', 'libssl3-alpine.tar.gz', 'libcrypto3-alpine.tar.gz'],
  bash: ['bash-alpine.tar.gz', 'readline-alpine.tar.gz', 'libncursesw-alpine.tar.gz',
    'ncurses-terminfo-base-alpine.tar.gz', 'utmps-libs-alpine.tar.gz', 'skalibs-libs-alpine.tar.gz'],
  npm: ['npm-js.tar.gz'],
  pnpm: ['pnpm-js.tar.gz'],
};
const ROOTS = Object.keys(REQUIRED_ARCHIVES);

const problems = [];
const notes = [];

/** 归档目录里除标记外的文件大小之和（place-toolchain 就是按这个算摘要的）。 */
function digestOf(sub) {
  const dir = join(DEST, sub);
  let sum = 0;
  for (const f of readdirSync(dir)) {
    if (f === MARKER) continue;
    try { sum += statSync(join(dir, f)).size; } catch { /* 忽略 */ }
  }
  return sum;
}

/* 完全没有任何 root ⇒ 工具链尚未布置（CI 干净检出），按环境不足退出 3。
   只要有一个 root 在，其余 root 缺失就必须判红，不能拿"环境不足"掩盖残缺包。 */
if (!ROOTS.some((sub) => existsSync(join(DEST, sub)))) {
  console.error(`环境不足：${DEST.replace(ROOT, '')} 下没有任何工具链 root —— 先跑 node tools/place-toolchain.mjs`);
  process.exit(3);
}

for (const sub of ROOTS) {
  const dir = join(DEST, sub);
  if (!existsSync(dir)) {
    problems.push(`${sub}/ 目录缺失 ⇒ 该工具链 root 未随包（反馈 #46 类问题）`);
    continue;
  }

  for (const archive of REQUIRED_ARCHIVES[sub]) {
    const full = join(dir, archive);
    if (!existsSync(full)) {
      problems.push(`${sub}/${archive} 缺失 ⇒ 该工具链 root 不完整`);
    } else {
      try {
        const st = statSync(full);
        if (!st.isFile() || st.size <= 0) problems.push(`${sub}/${archive} 不是非空归档文件`);
      } catch (e) {
        problems.push(`${sub}/${archive} 无法读取：${String(e?.message || e)}`);
      }
    }
  }

  const mp = join(dir, MARKER);
  if (!existsSync(mp)) {
    problems.push(`${sub}/${MARKER} 缺失 ⇒ 端侧判"归档无标记"、走"存在即跳过"`
      + ' ⇒ 重新签名过的归档不会被解包（历史上"白签一场"的成因）');
    continue;
  }

  const val = readFileSync(mp, 'utf8').trim();
  const m = /^dshm-signed-v1\+(\d+)$/.exec(val);
  if (!m) {
    problems.push(`${sub} 标记 = "${val}"，不是"前缀+内容摘要"形态`
      + ' ⇒ 归档换代（如未签名→已签名）测不出来，端侧不会重解 ⇒ 白签一场');
    continue;
  }

  const claimed = Number(m[1]);
  const actual = digestOf(sub);
  if (claimed === actual) {
    notes.push(`${sub}：${REQUIRED_ARCHIVES[sub].length} 个归档齐全，标记 ${val} 自洽（${actual}B）`);
  } else {
    problems.push(`${sub}：标记摘要 ${claimed}B ≠ 归档实际 ${actual}B`
      + ' ⇒ 归档被换过而标记未更新（或反之），端侧换代判定会失效');
  }
}

console.log('工具链自签名门禁');
for (const n of notes) console.log('  ok  ：' + n);
if (problems.length === 0) {
  console.log(`  ✓ 通过（${notes.length} 项）`);
  process.exit(0);
}
console.log('');
for (const p of problems) console.log('  ✗ ' + p);
console.log(`  RESULT: FAIL (${problems.length})`);
process.exit(1);
