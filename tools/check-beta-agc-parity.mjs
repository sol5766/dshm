#!/usr/bin/env node
/**
 * check-beta-agc-parity.mjs —— beta 与 AGC 包的**权限面一致性**门禁
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 为什么需要（2026-12-01 用户明确要求）
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * "beta 包和 AGC 的包 profile 和权限要一致，这俩只有包名和签名的区别，
 *  不然如何保证 beta 测试的效果跟 AGC 上架的一致呢。"
 *
 * 这句话是对的，而且之前确实出过事：beta 曾默认不注入 JIT，导致
 * module.json 只有 18 条、宿主 `--jitless`、Office wasm 全废；而 AGC 包是 19 条。
 * 用户在 beta 上"测好了"，上 AGC 却是另一套行为 —— 正是本门禁要防的。
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 判据（两部分，性质不同）
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * A. **module 声明面必须逐项一致**（硬失败）
 *    `module.json` 的 requestPermissions 顺序 + 名称必须完全相同。
 *    这是"应用申请了什么"，直接决定运行时行为（如 JIT 有无、全盘可否）。
 *
 * B. **profile ACL 只做包含检查 + 差异报告**（不判失败）
 *    两份 profile 由 AGC 按各自 bundleName 单独签发，ACL 条数天然可能不同（beta
 *    只有 5~6 项、release 有 9 项）。但 profile 只是"允许范围"，**真正生效要求
 *    module 先声明**；因此只要 A⊆B 就说明"AGC 能跑的能力 beta 也能跑"，
 *    多出来的 ACL（如 ACCESS_USER_FULL_DISK）在 module 未声明时不影响行为。
 *    仍然把差异逐条打印出来，避免"以为一致"。
 *
 * 用法：node tools/check-beta-agc-parity.mjs [--strict]
 *   --strict 时 B 部分也判失败（要求 profile ACL 完全相同）。
 */
import { existsSync, readFileSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { assertPermissions } from './lib/permission-surface.mjs';
import { execFileSync } from 'node:child_process';
import { join, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** 读取当前 build-profile 的 debug signingConfig 指向的 Profile（用户手动更新后不再固定 .certs/beta-*）。 */
function configuredBetaProfile() {
  try {
    const text = readFileSync(join(ROOT, 'build-profile.json5'), 'utf8');
    const match = /"name"\s*:\s*"debug"[\s\S]{0,1200}?"profile"\s*:\s*"([^"]+)"/.exec(text);
    if (!match) return '';
    const value = match[1];
    return isAbsolute(value) ? value : join(ROOT, value.replace(/^\.\//, ''));
  } catch { return ''; }
}
const BETA_PROFILE = configuredBetaProfile() || join(ROOT, '.certs/beta-20261207/beta-float-20261207.p7b');
const STRICT = process.argv.includes('--strict');

const fails = [];
const warns = [];
const fail = (m) => fails.push(m);
const warn = (m) => warns.push(m);

/** 最新一个匹配前缀的条目（按 mtime）。 */
function latest(dir, prefix, suffix) {
  if (!existsSync(dir)) return null;
  const hits = readdirSync(dir)
    .filter((n) => n.startsWith(prefix) && n.endsWith(suffix))
    .map((n) => join(dir, n))
    .filter((p) => { try { return suffix === '' ? statSync(p).isDirectory() : statSync(p).isFile(); } catch { return false; } })
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return hits[0] ?? null;
}

/**
 * 读 HAP 里的 module.json。
 * 大 .app（600 MB+）上 `unzip -p` 会吐二进制/截断，改用 python zipfile 一次取干净。
 */
function readModuleJson(zipPath, member) {
  const scratch = mkdtempSync(join(tmpdir(), 'dshm-permissions-'));
  try {
    execFileSync('unzip', ['-q', zipPath, member, '-d', scratch]);
    return readHapModuleJson(join(scratch, member));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** 直接读 HAP 文件（不走 .app）。 */
function readHapModuleJson(hapPath) {
  return execFileSync('unzip', ['-p', hapPath, 'module.json'], { encoding: 'utf8' });
}

const permsOf = (moduleJsonText) => {
  const mod = JSON.parse(moduleJsonText);
  return {
    bundle: mod?.app?.bundleName ?? '',
    deviceTypes: mod?.module?.deviceTypes ?? [],
    perms: (mod?.module?.requestPermissions ?? []).map((p) => p.name),
  };
};

console.log('== beta / AGC 权限面一致性 ==');

const agcApp = latest(join(ROOT, 'dist/release-test'), 'dshm-', '.app');
const betaDir = latest(join(ROOT, 'dist/beta'), 'DSHM-beta-', '');
const betaApp = betaDir ? (() => {
  const hits = readdirSync(betaDir).filter((n) => n.endsWith('.app'));
  return hits.length > 0 ? join(betaDir, hits[0]) : null;
})() : null;

if (!agcApp && !betaApp) {
  console.log('SKIP：干净克隆无 dist/release-test 与 dist/beta 包（构建产物不入库）');
  process.exit(0);
}
if (!agcApp) fail('缺少 AGC APP');
if (!betaApp) fail('缺少 beta APP');

/** 三端在两种包里对应的 zip 成员名。 */
const MODULES = [
  { key: '2in1', agcMember: 'entry-default.hap', betaWanted: '2in1' },
  { key: 'tablet', agcMember: 'tablet-default.hap', betaWanted: 'tablet' },
  { key: 'phone', agcMember: 'phone-default.hap', betaWanted: 'phone' },
];

/** 从 beta 的侧载目录里直接读 HAP（beta 的 .app 与侧载目录同源）。 */
function betaHapFor(kind) {
  if (!betaDir) return null;
  const dir = join(betaDir, kind);
  if (!existsSync(dir)) return null;
  const hits = readdirSync(dir).filter((n) => n.endsWith('.hap'));
  return hits.length > 0 ? join(dir, hits[0]) : null;
}

if (agcApp && betaApp) {
  for (const m of MODULES) {
    const agcText = readModuleJson(agcApp, m.agcMember);
    const betaHap = betaHapFor(m.betaWanted);
    if (!betaHap) { fail(`beta 包缺 ${m.betaWanted} 侧载件`); continue; }
    const betaText = readHapModuleJson(betaHap);
    for (const text of [agcText, betaText, readModuleJson(betaApp, m.agcMember)]) {
      assertPermissions(m.agcMember.split('-')[0], JSON.parse(text).module);
    }

    const a = permsOf(agcText);
    const b = permsOf(betaText);
    const label = `${m.key}（AGC ${a.perms.length} 条 / beta ${b.perms.length} 条）`;

    if (JSON.stringify(a.perms) !== JSON.stringify(b.perms)) {
      const onlyA = a.perms.filter((p) => !b.perms.includes(p));
      const onlyB = b.perms.filter((p) => !a.perms.includes(p));
      fail(`${label} 权限面不一致`
        + (onlyA.length ? `；仅 AGC 有：${onlyA.join(', ')}` : '')
        + (onlyB.length ? `；仅 beta 有：${onlyB.join(', ')}` : '')
        + (onlyA.length === 0 && onlyB.length === 0 ? '；顺序不同' : ''));
    } else {
      console.log(`  PASS  ${label} 逐项一致`);
    }
    if (a.bundle !== b.bundle) {
      console.log(`        包名差异（预期）：AGC=${a.bundle} / beta=${b.bundle}`);
    }
  }
}

/*
 * B 部分：profile ACL 包含检查。
 * 取构建期真实使用的两份 profile：release 走 AGC-operations、beta 走 .certs/beta-*。
 */
const PROFILES = [
  // 2026-12-22：AGC 发布 Profile 已更新（DSHM1222，含 CONTROL_DEVICE 与 ALLOW_USE_BM/LOCAL_DEBUG_OTHER_APPS；旧档保留作历史备份）。
  ['AGC release', join(ROOT, 'signing/release/DSHM1222Release.p7b')],
  ['beta debug', BETA_PROFILE],
];
const acls = new Map();
for (const [name, p] of PROFILES) {
  if (!p || !existsSync(p)) { warn(`${name} profile 不存在：${p}`); continue; }
  const raw = readFileSync(p);
  const block = /"allowed-acls":\s*\[[^\]]*\]/.exec(raw.toString('latin1'));
  const list = block ? [...block[0].matchAll(/ohos\.permission\.[A-Za-z_.]+/g)].map((x) => x[0]) : [];
  acls.set(name, list);
  console.log(`  ${name} profile ACL：${list.length} 项`);
}

if (acls.size === 2) {
  const [agcName, betaName] = [...acls.keys()];
  const agc = acls.get(agcName);
  const beta = acls.get(betaName);
  const NORMAL_ACLS = new Set([
    'ohos.permission.FILE_ACCESS_PERSIST',
    'ohos.permission.READ_WRITE_DOCUMENTS_DIRECTORY',
    'ohos.permission.READ_WRITE_DOWNLOAD_DIRECTORY',
  ]);
  const missingInBeta = agc.filter((p) => !beta.includes(p));
  const missingNormal = missingInBeta.filter((p) => NORMAL_ACLS.has(p));
  const missingRequired = missingInBeta.filter((p) => !NORMAL_ACLS.has(p));
  const extraInBeta = beta.filter((p) => !agc.includes(p));
  if (missingNormal.length > 0) {
    console.log(`  信息  beta Profile 未列出 AGC Profile 中的普通权限（无需 ACL）：${missingNormal.join(', ')}`);
  }
  if (missingRequired.length > 0) {
    const msg = `beta profile 比 AGC 少 ${missingRequired.length} 项必需 ACL：${missingRequired.join(', ')}`
      + '（端上授权以运行时检查为准）';
    STRICT ? fail(msg) : warn(msg);
  }
  if (extraInBeta.length > 0) {
    const msg = `beta profile 多出：${extraInBeta.join(', ')}`;
    STRICT ? fail(msg) : warn(msg);
  }
  if (missingRequired.length === 0 && extraInBeta.length === 0) {
    console.log('  PASS  两份 profile 的必需 ACL 已覆盖（普通权限差异仅作信息）');
  }
}

for (const w of warns) console.log(`  WARN  ${w}`);
for (const f of fails) console.log(`  FAIL  ${f}`);

if (fails.length > 0) {
  console.log(`\nRESULT: FAIL（${fails.length} 条）`);
  process.exit(1);
}
console.log(`\nRESULT: PASS —— 三端 module 权限面与 AGC 一致${warns.length ? `（${warns.length} 条 WARN 见上）` : ''}`);
