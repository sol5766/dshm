#!/usr/bin/env node
/**
 * 门禁：entry → tablet 拆分后的无损升级（2026-12-02）。
 *
 * 真机已证实的同型事故（见 phone/src/main/ets/system/LegacyStorageMigration.ets 头注）：
 * 同一 bundle 下 HAP 模块名从 entry 改成 phone/tablet 后，context.filesDir 换目录，
 * 新目录为空，会话/插件/工作区看起来全丢；回退旧包又读回旧目录。系统不会替应用
 * 迁移模块目录。本门禁确保平板拆分后沿用手机端已经验证过的迁移纪律：
 *   1. 源固定 /haps/entry/files，目标固定 /haps/tablet/files；
 *   2. 只复制、不删除旧目录，同名文件已有则跳过；
 *   3. 迁移 dsh/home 与 workspace，排除三个进程瞬态控制文件；
 *   4. marker 原子落盘，任一失败不写 marker；
 *   5. onCreate 早期启动，Host 启动链在目录授权之前等待迁移完成。
 *
 * 带变异自检（--self-test）：逐条改坏必须判红。
 */
import { readFileSync } from 'node:fs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve, dirname, join, posix, relative, sep } from 'node:path';

const ROOT = resolve(process.cwd());
const MIGRATION = `${ROOT}/tablet/src/main/ets/system/LegacyStorageMigration.ets`;
const ABILITY = `${ROOT}/tablet/src/main/ets/entryability/EntryAbility.ets`;

const failures = [];
const passes = [];
function check(ok, label) {
  if (ok) passes.push(label);
  else failures.push(label);
}
function must(text, needle, label) { check(text.includes(needle), label); }
function mustNot(text, needle, label) { check(!text.includes(needle), label); }

let migration = readFileSync(MIGRATION, 'utf8');
let ability = readFileSync(ABILITY, 'utf8');
const selfTest = process.argv.includes('--self-test');

if (selfTest) {
  // 变异体：逐条改坏，必须全部判红。
  const variants = [
    ['迁移源改错', (s) => s.replace("'/haps/entry/files'", "'/haps/phone/files'")],
    ['迁移目标改错', (s) => s.replace("'/haps/tablet/files'", "'/haps/entry/files'")],
    ['漏迁工作区', (s) => s.replace("'workspace'", "'other'")],
    ['改成覆盖写入', (s) => s.replace('staged, target, 1', 'staged, target, 0')],
    ['改成删除旧目录', (s) => s.replace('await fs.copyFile(from, staged);', 'fs.unlinkSync(from);')],
    ['marker 非原子', (s) => s.replace('publish(tmpPath, markerPath);', '')],
    ['启动链不再等待迁移', (s) => s.replaceAll('await this.legacyMigrationReady;', 'await Promise.resolve(0);')],
  ];
  let caught = 0;
  for (const [label, mutate] of variants) {
    const badMigration = label.startsWith('启动链') ? migration : mutate(migration);
    const badAbility = label.startsWith('启动链') ? mutate(ability) : ability;
    const ok = evaluate(badMigration, badAbility, false);
    if (!ok) caught += 1;
    else console.log(`  FAIL 变异体未被判红：${label}`);
  }
  check(caught === variants.length, `变异自检 ${caught}/${variants.length} 全部判红`);
} else {
  check(evaluate(migration, ability, true), 'entry→tablet 迁移接线完整');
  await exerciseMigration();
}

function evaluate(mig, abi, verbose) {
  const local = [];
  const add = (ok, label) => {
    local.push(ok);
    if (!ok && verbose) failures.push(label);
  };
  add(mig.includes("const LEGACY_SUFFIX: string = '/haps/entry/files';"), '迁移源必须是 entry');
  add(mig.includes("const CURRENT_SUFFIX: string = '/haps/tablet/files';"), '迁移目标必须是 tablet');
  add(mig.includes("'dsh/home'") && mig.includes("'workspace'"), '必须迁移会话与工作区');
  add(mig.includes('if (fs.accessSync(to))') && mig.includes('stats.skippedExisting += 1;'),
    '已存在文件不覆盖');
  add(mig.includes('await fs.copyFile(from, staged);') && mig.includes('fs.moveFileSync(staged, target, 1)'), '暂存后排他发布');
  for (const forbidden of ['unlinkSync(from', 'rmdirSync(source']) {
    add(!mig.includes(forbidden), `旧目录只读保留（无 ${forbidden}）`);
  }
  for (const transient of ['host-ready.json', 'host-exit-mode', 'host-stop-request']) {
    add(mig.includes(`'${transient}'`), `排除瞬态文件 ${transient}`);
  }
  add(mig.includes('publish(tmpPath, markerPath);'), 'marker 原子落盘');
  add(mig.includes('if (stats.failures.length === 0)'), '仅完整成功后写 marker');
  add(abi.includes('ensureLegacyEntryStorageMigration,')
    && abi.includes('initialLegacyStorageMigrationResult,')
    && abi.includes('LegacyStorageMigrationResult')
    && abi.includes("from '../system/LegacyStorageMigration'"), 'Ability 已导入迁移模块');
  add(abi.includes('private legacyMigrationReady: Promise<LegacyStorageMigrationResult>'),
    'Ability 持有迁移栅栏');
  const launch = abi.indexOf('ensureLegacyEntryStorageMigration(this.context.filesDir)');
  const firstWrite = abi.indexOf('this.applyWebMemoryProfile();');
  add(launch >= 0 && firstWrite > launch, 'onCreate 中迁移启动早于 Web 初始化');
  const gate = abi.indexOf('await this.legacyMigrationReady;');
  const grants = abi.indexOf('await this.folderGrantsReady;', gate);
  add(gate >= 0 && grants > gate, '宿主启动链先等迁移、再等目录授权');
  return local.every(Boolean);
}

async function exerciseMigration() {
  /*
   * HarmonyOS 设备路径固定用正斜杠（`.../haps/tablet/files`）。Windows 上 join 会产出反斜杠，
   * 源码的 `endsWith(CURRENT_SUFFIX)` 判据会判定 not-applicable。这里用虚拟 POSIX 根，
   * io 适配器把虚拟路径映射到本机临时目录，被测源码保持设备语义不变。
   */
  const realRoot = fs.mkdtempSync(join(tmpdir(), 'tablet-migration-'));
  const root = '/tablet-migration-root';
  const toReal = (p) => {
    const s = String(p).replace(/\\/g, '/');
    assert.ok(s === root || s.startsWith(root + '/'), 'unexpected virtual path: ' + p);
    return s === root ? realRoot : join(realRoot, ...s.slice(root.length + 1).split('/'));
  };
  const old = posix.join(root, 'haps/entry/files');
  const target = posix.join(root, 'haps/tablet/files');
  const marker = posix.join(target, 'dshm-legacy-entry-migration-tablet.v2.json');
  const credential = 'dsh/home/.credentials.yaml';
  const race = 'workspace/racing';
  const put = (p, text) => {
    const real = toReal(p);
    fs.mkdirSync(dirname(real), { recursive: true });
    fs.writeFileSync(real, text);
  };
  let interrupt = true;
  const io = {
    accessSync: p => fs.existsSync(toReal(p)),
    listFileSync: p => fs.readdirSync(toReal(p)),
    readTextSync: p => readFileSync(toReal(p), 'utf8'),
    lstatSync(p) {
      try { return fs.lstatSync(toReal(p)); }
      catch (e) { if (e.code === 'ENOENT') e.code = 13900002; throw e; }
    },
    mkdirSync: p => fs.mkdirSync(toReal(p), { recursive: true }),
    rmdirSync: p => fs.rmSync(toReal(p), { recursive: true }),
    mkdtempSync(p) {
      const real = fs.mkdtempSync(toReal(p));
      return root + '/' + relative(realRoot, real).split(sep).join('/');
    },
    OpenMode: { READ_WRITE: 2, CREATE: 64, TRUNC: 512 },
    openSync: (p, flags) => {
      /* HarmonyOS OpenMode 数值固定 2/64/512；Windows 的 fs.constants 数值不同，需按位翻译。 */
      let realFlags = 0;
      if (flags & 2) realFlags |= fs.constants.O_RDWR;
      if (flags & 64) realFlags |= fs.constants.O_CREAT;
      if (flags & 512) realFlags |= fs.constants.O_TRUNC;
      return { fd: fs.openSync(toReal(p), realFlags) };
    },
    closeSync: f => fs.closeSync(f.fd),
    writeSync: (fd, text) => fs.writeSync(fd, text), fsyncSync: fd => fs.fsyncSync(fd),
    async copyFile(from, staged) {
      if (interrupt && from === posix.join(old, credential)) {
        fs.writeFileSync(toReal(staged), 'partial');
        throw Error('interrupted');
      }
      await fs.promises.copyFile(toReal(from), toReal(staged));
      if (from === posix.join(old, race)) put(posix.join(target, race), 'concurrent');
    },
    moveFileSync(from, to, mode) {
      assert.equal(mode, 1);
      const realTo = toReal(to);
      if (fs.existsSync(realTo)) throw Object.assign(Error('exists'), { code: 13900015 });
      fs.renameSync(toReal(from), realTo);
    },
  };
  try {
    const code = stripTypeScriptTypes(migration.replace(/^import .*;$/gm, '').replace(/^export /gm, ''));
    let updateTime = 1;
    const bm = { BundleFlag: { GET_BUNDLE_INFO_DEFAULT: 0 }, getBundleInfoForSelfSync: () => ({ installTime: 1, updateTime }) };
    const ensure = new Function('fs', 'bundleManager', `${code}\nreturn ensureLegacyEntryStorageMigration`)(io, bm);
    fs.mkdirSync(toReal(target), { recursive: true });
    assert.equal((await ensure(target)).status, 'not-applicable');
    updateTime = 2;
    put(posix.join(root, 'preferences/system-created'), 'fresh');
    for (const sameModule of ['entry', 'phone']) {
      assert.equal((await ensure(posix.join(root, 'haps', sameModule, 'files'))).status, 'not-applicable');
    }
    for (const emptyEntry of [false, true]) {
      if (emptyEntry) fs.mkdirSync(toReal(old), { recursive: true });
      const clean = await ensure(target);
      assert.equal(clean.status, 'legacy-empty');
      assert.equal(clean.ok, true);
      assert.deepEqual(fs.readdirSync(toReal(target)), []);
      assert(!fs.existsSync(toReal(posix.join(target, '../preferences/system-created'))));
    }
    passes.push('平板新装与空 entry 均放行，公共偏好不触发复制，其他模块路径跳过');
    put(posix.join(target, 'dshm-legacy-entry-migration-tablet.v1.json'), '{}');
    const preserved = [credential, 'dsh/home/sessions/a/log', 'dsh/home/profiles/ondevice/.dshm-plugin-rows.yml',
      'dsh/home/profiles/node_modules/plugin/index.js', 'dsh/home/storages/workspaces.json',
      '.codex/auth.json', '.codex/config.toml', '../preferences/dsh_host_state', '.agents/skills/example',
      '.dsh/settings', 'dsh/home/sessions/a/host-ready.json', 'workspace/project/file'];
    for (const path of [...preserved, race, 'workspace/existing', 'dsh/home/host-ready.json']) put(posix.join(old, path), path);
    put(posix.join(root, 'files', credential), 'older');
    put(posix.join(root, 'files/dsh/home/settings.yaml'), 'base settings');
    put(posix.join(target, 'workspace/existing'), 'new');
    const first = ensure(target);
    assert.equal(first, ensure(target));
    assert.equal((await first).status, 'partial');
    assert(!fs.existsSync(toReal(marker)));
    assert(!fs.existsSync(toReal(posix.join(target, credential))));
    interrupt = false;
    assert.equal((await ensure(target)).status, 'migrated');
    assert.equal((await ensure(target)).status, 'already-done');
    for (const path of preserved) {
      assert.equal(readFileSync(toReal(posix.join(target, path)), 'utf8'), path);
      assert.equal(readFileSync(toReal(posix.join(old, path)), 'utf8'), path);
    }
    assert.equal(readFileSync(toReal(posix.join(target, race)), 'utf8'), 'concurrent');
    assert.equal(readFileSync(toReal(posix.join(target, 'dsh/home/settings.yaml')), 'utf8'), 'base settings');
    assert.equal(readFileSync(toReal(posix.join(target, 'workspace/existing')), 'utf8'), 'new');
    assert(!fs.existsSync(toReal(posix.join(target, 'dsh/home/host-ready.json'))));
    assert.equal(JSON.parse(readFileSync(toReal(marker))).version, 2);
    passes.push('临时沙箱实际执行迁移、同进程重试、发布竞争与 v1 补迁');
  } finally {
    fs.rmSync(realRoot, { recursive: true, force: true });
  }
}

console.log('# 门禁：entry → tablet 拆分无损升级');
for (const p of passes) console.log(`  OK  ${p}`);
if (failures.length > 0) {
  for (const f of failures) console.log(`  FAIL ${f}`);
  console.log(`RESULT: FAIL (${failures.length})`);
  process.exit(1);
}
console.log(`RESULT: PASS (${passes.length})`);
