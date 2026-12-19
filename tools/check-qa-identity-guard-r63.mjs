#!/usr/bin/env node
/**
 * R63-1 门禁：QA identity 工具防护（禁止默认覆盖用户验证包 + 防止 backup 被二次覆盖）
 *
 * 背景：tools/qa-identity/apply.mjs 曾硬编码 TO = 'com.dshm.dshmstartupqa'，
 * 且每次 apply 先 rmSync(backup) 再重建；开错包名时可能覆盖用户的其它验证包，
 * 且在未 restore 的情况下再次 apply 会直接删掉旧备份、丢失原始身份文件。
 *
 * 静态判据（只读，检查真实工作树）：
 *   [SRC] apply.mjs 不含旧硬编码 QA 包名 / 字面量默认 TO；支持 DSHM_QA_BUNDLE 与 --bundle；
 *         BACKUP 存在性守卫先于任何 mkdir/rm；restore.mjs 保留 backup drift 校验；
 *   [DOC] README 说明显式 bundle、确认不属于用户其它验证包、apply→restore、恢复需原始 artifact。
 *
 * 隔离模拟（--self-test，全部在系统临时目录的副本内进行，不写真实工作树、不碰设备）：
 *   A1  缺 bundle → 拒绝且不写任何文件
 *   A2  空 / 空白 bundle → 拒绝且不写任何文件
 *   A3  非法格式 bundle → 拒绝且不写任何文件
 *   A4  shipping bundle (com.dshm.dshclient) → 拒绝且不写任何文件
 *   A5  env 与 --bundle 不一致 → 拒绝且不写任何文件
 *   A6  缺失 qa-signing.json → 拒绝且不写任何文件
 *   A7  未知参数 / --bundle 缺值 → 拒绝且不写任何文件
 *   A8  合法 env bundle → 正常替换 8 个文件 + manifest/sha/备份/signing 正确
 *   A9  backup 已存在时再次 apply（同/不同 bundle）→ 拒绝、旧 backup 与文件逐字节不变
 *   A10 备份漂移 → restore 拒绝，不部分恢复、不删备份
 *   A11 正常 restore → 8 个文件逐字节还原、backup 清理；再次 restore 明确报错
 *   A12 CLI --bundle <name> / --bundle=<name>（含 env 同值）→ 正常 apply + restore
 *
 * 用法：node tools/check-qa-identity-guard-r63.mjs [--self-test]
 * 退出码：0 通过；1 静态基线失败；3 自检臂失败。
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const QA = join(ROOT, 'tools', 'qa-identity');
const SELF_TEST = process.argv.includes('--self-test');
const FILES = [
  'AppScope/app.json5',
  'build-profile.json5',
  'entry/src/main/resources/base/profile/agent_config.json',
  'entry/src/main/resources/base/profile/shortcuts_config.json',
  'phone/src/main/resources/base/profile/agent_config.json',
  'phone/src/main/resources/base/profile/shortcuts_config.json',
  'tablet/src/main/resources/base/profile/agent_config.json',
  'tablet/src/main/resources/base/profile/shortcuts_config.json',
];
const SHIPPING = 'com.dshm.dshclient';
const LEGACY = 'com.dshm.dshmstartupqa';
const FIXTURE_SIGNING = {
  certpath: fir('r63-dummy.cer'),
  keyPassword: 'r63-dummy-key-pass',
  profile: fir('r63-dummy.p7b'),
  storeFile: fir('r63-dummy.p12'),
  storePassword: 'r63-dummy-store-pass',
};
function fir(name) { return '/tmp/dshm-r63-fixture/' + name; }

// ---------- 静态基线（只读） ----------
function runBaseline() {
  const fails = [];
  let total = 0;
  const check = (cond, msg) => { total += 1; if (!cond) fails.push(msg); };
  const applySrc = readFileSync(join(QA, 'apply.mjs'), 'utf8');
  const restoreSrc = readFileSync(join(QA, 'restore.mjs'), 'utf8');
  const readme = readFileSync(join(QA, 'README.md'), 'utf8');

  check(!applySrc.includes(LEGACY), 'apply.mjs 仍包含旧硬编码 QA 包名 ' + LEGACY);
  check(!/const\s+TO\s*=\s*['"]/.test(applySrc), 'apply.mjs 仍存在字面量默认 TO');
  check(applySrc.includes('DSHM_QA_BUNDLE'), 'apply.mjs 未读取 DSHM_QA_BUNDLE');
  check(applySrc.includes('--bundle'), 'apply.mjs 未支持 --bundle 显式参数');
  check(applySrc.includes(SHIPPING), 'apply.mjs 未校验 shipping bundle');

  const guardIdx = applySrc.indexOf('existsSync(BACKUP)');
  const mkIdx = applySrc.indexOf('mkdirSync(BACKUP');
  const rmIdx = applySrc.indexOf('rmSync(BACKUP');
  check(guardIdx >= 0, 'apply.mjs 缺少 BACKUP 存在性守卫');
  check(!(guardIdx >= 0 && mkIdx >= 0 && guardIdx > mkIdx), 'apply.mjs 的 BACKUP 守卫晚于 mkdirSync(BACKUP)');
  check(!(guardIdx >= 0 && rmIdx >= 0 && guardIdx > rmIdx), 'apply.mjs 的 BACKUP 守卫晚于 rmSync(BACKUP)');

  check(restoreSrc.includes('backup drift'), 'restore.mjs 缺少 backup drift 校验');
  check(/Array\.isArray\(manifest\)/.test(restoreSrc), 'restore.mjs 缺少 manifest 结构校验');

  const flat = readme.replace(/^\s*>\s?/gm, '').replace(/\s+/g, ' ');
  const docChecks = [
    ['DSHM_QA_BUNDLE', '显式 DSHM_QA_BUNDLE'],
    ['does not belong to any other verification package', '确认 bundle 不属于用户其它验证包'],
    ['original artifact', '恢复用户验证包需原始 artifact'],
    ['restore.mjs', 'apply 后 restore 流程'],
    ['unique', '使用唯一 QA bundle'],
  ];
  for (const [needle, label] of docChecks) {
    check(flat.includes(needle), 'README 缺少说明：' + label);
  }
  check(!/node tools\/qa-identity\/apply\.mjs\s+#\s*identity only/.test(readme), 'README 仍保留“无签名块时直接 apply”的过期示例');
  if (fails.length > 0) {
    console.error('FAIL：check-qa-identity-guard-r63 静态基线\n  ' + fails.join('\n  '));
    process.exit(1);
  }
  return total;
}

const baselineCount = runBaseline();
if (!SELF_TEST) {
  console.log(`OK：check-qa-identity-guard-r63 静态基线 ${baselineCount} 项判据通过（未运行 --self-test 隔离模拟）`);
  process.exit(0);
}

// ---------- 隔离模拟（临时目录副本） ----------
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

function fixtureFiles() {
  const profile = { bundleName: SHIPPING, wants: [{ bundleName: SHIPPING, abilityName: 'EntryAbility' }] };
  const agent = { agent: { bundleName: SHIPPING, card: { bundleName: SHIPPING } } };
  const shortcuts = { shortcuts: [{ wants: [{ bundleName: SHIPPING }] }] };
  const buildProfile = [
    '{',
    '  "app": {',
    '    "signingConfigs": [',
    '      {',
    '        "name": "default",',
    '        "material": {',
    "          certpath: 'old-certpath',",
    "          keyPassword: 'old-key-password',",
    "          profile: 'old-profile',",
    "          storeFile: 'old-store-file',",
    "          storePassword: 'old-store-password',",
    '        },',
    '      },',
    '    ],',
    '    "products": [',
    `      { "name": "default", "bundleName": '${SHIPPING}' },`,
    `      { "name": "phone", "bundleName": '${SHIPPING}' },`,
    `      { "name": "tablet", "bundleName": '${SHIPPING}' },`,
    '    ],',
    '  },',
    '}',
    '',
  ].join('\n');
  const out = {
    'AppScope/app.json5': `{\n  "app": {\n    "bundleName": "${SHIPPING}",\n  },\n}\n`,
    'build-profile.json5': buildProfile,
  };
  for (const shell of ['entry', 'phone', 'tablet']) {
    out[`${shell}/src/main/resources/base/profile/agent_config.json`] = JSON.stringify(agent, null, 2) + '\n';
    out[`${shell}/src/main/resources/base/profile/shortcuts_config.json`] = JSON.stringify(shortcuts, null, 2) + '\n';
  }
  return out;
}

function makeFixture(base, tag) {
  const root = join(base, tag);
  const qa = join(root, 'tools', 'qa-identity');
  mkdirSync(qa, { recursive: true });
  cpSync(join(QA, 'apply.mjs'), join(qa, 'apply.mjs'));
  cpSync(join(QA, 'restore.mjs'), join(qa, 'restore.mjs'));
  const originals = fixtureFiles();
  for (const [rel, text] of Object.entries(originals)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text, 'utf8');
  }
  writeFileSync(join(qa, 'qa-signing.json'), JSON.stringify(FIXTURE_SIGNING, null, 2), 'utf8');
  return {
    root,
    qa,
    originals,
    applyPath: join(qa, 'apply.mjs'),
    restorePath: join(qa, 'restore.mjs'),
    backupDir: join(qa, 'backup'),
    manifestPath: join(qa, 'backup', 'manifest.json'),
  };
}

function runFixture(f, scriptPath, args, envExtra = {}) {
  const env = { ...process.env };
  delete env.DSHM_QA_BUNDLE;
  delete env.QA_SIGNING;
  for (const [k, v] of Object.entries(envExtra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  const res = spawnSync(process.execPath, [scriptPath, ...args], { cwd: f.root, env, encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function snapshotTree(dir) {
  const out = {};
  const walk = (cur) => {
    for (const ent of readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(cur, ent.name);
      if (ent.isDirectory()) walk(p);
      else out[p.slice(dir.length + 1).replace(/\\/g, '/')] = sha256(readFileSync(p, 'utf8'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return JSON.stringify(out);
}

function targetsSnapshot(f) {
  return JSON.stringify(Object.fromEntries(FILES.map((rel) => [rel, readFileSync(join(f.root, rel), 'utf8')])));
}

function assertCleanRefusal(f, r, label, pattern) {
  assert(r.status !== 0, `${label}：应非零退出，实际 status=${r.status} stdout=${r.stdout}`);
  assert(pattern.test(r.stderr), `${label}：stderr 未包含预期提示 ${pattern}，实际：${r.stderr.trim()}`);
  assert(!existsSync(f.backupDir), `${label}：不应创建 backup 目录`);
  for (const rel of FILES) {
    assert(readFileSync(join(f.root, rel), 'utf8') === f.originals[rel], `${label}：${rel} 被改写`);
  }
}

const arms = [];
function arm(name, fn) {
  const base = mkdtempSync(join(tmpdir(), 'dshm-r63-qa-guard-'));
  try {
    fn(base);
    arms.push(name);
  } catch (err) {
    console.error(`FAIL：${name} — ${err.message}`);
    process.exitCode = 3;
    throw err;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const VALID = 'com.dshm.r63selftest.qa';
const VALID2 = 'com.dshm.r63second.qa';

try {
  // A1 缺 bundle
  arm('A1 缺 bundle 拒绝且不写文件', (base) => {
    const f = makeFixture(base, 'a1');
    assertCleanRefusal(f, runFixture(f, f.applyPath, [], {}), 'A1', /DSHM_QA_BUNDLE/);
  });

  // A2 空 / 空白 bundle
  arm('A2 空/空白 bundle 拒绝且不写文件', (base) => {
    for (const [i, val] of ['', '   '].entries()) {
      const f = makeFixture(base, `a2-${i}`);
      assertCleanRefusal(f, runFixture(f, f.applyPath, [], { DSHM_QA_BUNDLE: val }), `A2(${JSON.stringify(val)})`, /为空/);
    }
    const f2 = makeFixture(base, 'a2-cli');
    assertCleanRefusal(f2, runFixture(f2, f2.applyPath, ['--bundle', ''], {}), 'A2(--bundle "")', /为空/);
  });

  // A3 非法格式
  arm('A3 非法格式 bundle 拒绝且不写文件', (base) => {
    const bad = ['qa', 'com..dshm', 'com.dshm.qa-x', '1com.dshm.qa', 'com.dshm. qa', 'com.dshm.dshclient.', ' com.dshm.qa', 'com.dshm.qa/evil'];
    for (const [i, val] of bad.entries()) {
      const f = makeFixture(base, `a3-${i}`);
      assertCleanRefusal(f, runFixture(f, f.applyPath, [], { DSHM_QA_BUNDLE: val }), `A3(${JSON.stringify(val)})`, /非法 QA bundle/);
    }
  });

  // A4 shipping
  arm('A4 shipping bundle 拒绝且不写文件', (base) => {
    const f = makeFixture(base, 'a4');
    assertCleanRefusal(f, runFixture(f, f.applyPath, [], { DSHM_QA_BUNDLE: SHIPPING }), 'A4(env)', /正式包名|shipping/i);
    const f2 = makeFixture(base, 'a4-cli');
    assertCleanRefusal(f2, runFixture(f2, f2.applyPath, ['--bundle', SHIPPING], {}), 'A4(cli)', /正式包名|shipping/i);
  });

  // A5 env 与 CLI 不一致
  arm('A5 env 与 --bundle 不一致拒绝且不写文件', (base) => {
    const f = makeFixture(base, 'a5');
    assertCleanRefusal(f, runFixture(f, f.applyPath, ['--bundle', VALID2], { DSHM_QA_BUNDLE: VALID }), 'A5', /不一致/);
  });

  // A6 缺签名配置
  arm('A6 缺 qa-signing.json 拒绝且不写文件', (base) => {
    const f = makeFixture(base, 'a6');
    rmSync(join(f.qa, 'qa-signing.json'));
    assertCleanRefusal(f, runFixture(f, f.applyPath, [], { DSHM_QA_BUNDLE: VALID }), 'A6', /签名配置/);
  });

  // A7 未知参数 / --bundle 缺值
  arm('A7 未知参数与 --bundle 缺值拒绝且不写文件', (base) => {
    const f = makeFixture(base, 'a7');
    assertCleanRefusal(f, runFixture(f, f.applyPath, ['--bogus'], { DSHM_QA_BUNDLE: VALID }), 'A7(unknown)', /未知参数/);
    const f2 = makeFixture(base, 'a7b');
    assertCleanRefusal(f2, runFixture(f2, f2.applyPath, ['--bundle'], {}), 'A7(missing value)', /--bundle 需要/);
  });

  // A8 合法 env bundle + 校验 + A9 二次 apply + A10 drift + A11 restore（同一 fixture 连续流程）
  arm('A8-A11 合法 env apply / 既有 backup 拒绝 / 漂移拒绝 / restore 还原', (base) => {
    const f = makeFixture(base, 'flow');
    // A8
    const r = runFixture(f, f.applyPath, [], { DSHM_QA_BUNDLE: VALID });
    assert(r.status === 0, `A8：应成功，实际 status=${r.status} stderr=${r.stderr}`);
    const out = JSON.parse(r.stdout.trim());
    assert(out.ok === true && out.bundle === VALID && out.patched.length === 8, 'A8：stdout 字段不符: ' + r.stdout);
    assert(existsSync(f.manifestPath), 'A8：缺少 manifest.json');
    const manifest = JSON.parse(readFileSync(f.manifestPath, 'utf8'));
    assert(Array.isArray(manifest) && manifest.length === 8, 'A8：manifest 应为 8 行');
    for (const row of manifest) {
      const bakPath = resolve(f.root, row.backup);
      const bak = readFileSync(bakPath, 'utf8');
      assert(sha256(bak) === row.sha, 'A8：manifest sha 不匹配 ' + row.rel);
      assert(bak === f.originals[row.rel], 'A8：备份内容应为原始文本 ' + row.rel);
    }
    for (const rel of FILES) {
      const cur = readFileSync(join(f.root, rel), 'utf8');
      assert(cur.includes(VALID), `A8：${rel} 未替换为新 bundle`);
      assert(!cur.includes(SHIPPING), `A8：${rel} 仍含 shipping bundle`);
      assert(!cur.includes(LEGACY), `A8：${rel} 出现旧硬编码包名`);
    }
    const bp = readFileSync(join(f.root, 'build-profile.json5'), 'utf8');
    for (const [key, val] of Object.entries(FIXTURE_SIGNING)) {
      assert(bp.includes(`'${val}'`), `A8：signing 值未写入 ${key}`);
    }
    assert(!bp.includes("'old-"), 'A8：旧 signing 占位仍残留');

    // A9 已有 backup 时再次 apply（不同 bundle 与相同 bundle 都拒绝）
    const backupBefore = snapshotTree(f.backupDir);
    const targetsBefore = targetsSnapshot(f);
    for (const [label, bundle] of [['不同 bundle', VALID2], ['相同 bundle', VALID]]) {
      const r2 = runFixture(f, f.applyPath, [], { DSHM_QA_BUNDLE: bundle });
      assert(r2.status !== 0, `A9(${label})：应拒绝`);
      assert(/restore\.mjs/.test(r2.stderr), `A9(${label})：应提示先 restore，实际：${r2.stderr.trim()}`);
      assert(snapshotTree(f.backupDir) === backupBefore, `A9(${label})：旧 backup 被改动或删除`);
      assert(targetsSnapshot(f) === targetsBefore, `A9(${label})：目标文件被改写`);
    }
    assert(!readFileSync(join(f.root, 'AppScope/app.json5'), 'utf8').includes(VALID2), 'A9：文件被第二个 bundle 污染');

    // A10 备份漂移：篡改一个备份文件后 restore 必须拒绝、不部分恢复、不删备份
    const first = manifest[0];
    const driftPath = resolve(f.root, first.backup);
    writeFileSync(driftPath, readFileSync(driftPath, 'utf8') + '\n/*drift*/', 'utf8');
    const rd = runFixture(f, f.restorePath, [], {});
    assert(rd.status !== 0, 'A10：drift 时 restore 应失败');
    assert(/backup drift/.test(rd.stderr), 'A10：stderr 应提示 backup drift，实际：' + rd.stderr.trim());
    assert(targetsSnapshot(f) === targetsBefore, 'A10：drift 时不应部分恢复任何目标文件');
    assert(existsSync(f.backupDir), 'A10：drift 时 backup 目录应保留');
    // 还原篡改的备份文件，继续正常 restore
    writeFileSync(driftPath, f.originals[first.rel], 'utf8');

    // A11 正常 restore
    const rr = runFixture(f, f.restorePath, [], {});
    assert(rr.status === 0, `A11：restore 应成功，实际 status=${rr.status} stderr=${rr.stderr}`);
    assert(JSON.parse(rr.stdout.trim()).restored === 8, 'A11：restored 应为 8');
    for (const rel of FILES) {
      assert(readFileSync(join(f.root, rel), 'utf8') === f.originals[rel], `A11：${rel} 未逐字节还原`);
    }
    assert(!existsSync(f.backupDir), 'A11：restore 后 backup 应清理');
    // 再次 restore：无备份清单，明确报错且不改文件
    const rr2 = runFixture(f, f.restorePath, [], {});
    assert(rr2.status !== 0 && /没有找到备份清单/.test(rr2.stderr), 'A11：无备份时 restore 应明确报错');
    for (const rel of FILES) {
      assert(readFileSync(join(f.root, rel), 'utf8') === f.originals[rel], `A11(again)：${rel} 被改写`);
    }
  });

  // A12 CLI 参数两种写法 + 与 env 同值
  arm('A12 CLI --bundle <name> / --bundle=<name>（含 env 同值）可用', (base) => {
    const f = makeFixture(base, 'cli');
    const one = 'com.dshm.r63cli.one';
    const two = 'com.dshm.r63cli.two';
    let r = runFixture(f, f.applyPath, ['--bundle', one], { DSHM_QA_BUNDLE: one });
    assert(r.status === 0 && JSON.parse(r.stdout).bundle === one, 'A12(--bundle <name>)：应成功: ' + r.stderr);
    assert(readFileSync(join(f.root, 'AppScope/app.json5'), 'utf8').includes(one), 'A12：文件未写入 CLI bundle');
    let rr = runFixture(f, f.restorePath, [], {});
    assert(rr.status === 0 && JSON.parse(rr.stdout).restored === 8, 'A12：restore #1 失败');
    for (const rel of FILES) assert(readFileSync(join(f.root, rel), 'utf8') === f.originals[rel], 'A12：restore #1 未还原 ' + rel);

    r = runFixture(f, f.applyPath, ['--bundle=' + two], {});
    assert(r.status === 0 && JSON.parse(r.stdout).bundle === two, 'A12(--bundle=<name>)：应成功: ' + r.stderr);
    const app = readFileSync(join(f.root, 'AppScope/app.json5'), 'utf8');
    assert(app.includes(two) && !app.includes(one), 'A12：文件未写入第二个 CLI bundle');
    rr = runFixture(f, f.restorePath, [], {});
    assert(rr.status === 0 && JSON.parse(rr.stdout).restored === 8, 'A12：restore #2 失败');
    for (const rel of FILES) assert(readFileSync(join(f.root, rel), 'utf8') === f.originals[rel], 'A12：restore #2 未还原 ' + rel);
    assert(!existsSync(f.backupDir), 'A12：restore #2 后 backup 应清理');
  });

  console.log(`OK：check-qa-identity-guard-r63 --self-test 静态基线 ${baselineCount} 项 + 隔离模拟 ${arms.length}/${arms.length} 臂全部通过（仅在系统临时目录副本内执行，未写真实工作树、未触设备）`);
} catch {
  process.exitCode = 3;
}