#!/usr/bin/env node
/*
 * check-dshm-market-policy.mjs —— DSHM 专属插件目录默认 policy 的离线门禁。
 *
 * 覆盖：
 *   · 全新 home 创建 policy.json（目录用本地 file 源）并落地目录文件；
 *   · 二次运行幂等（不重写）；
 *   · 已有 policy 只追加缺失目录，原字段/原目录保留；
 *   · 旧版本写下的远端 url 条目就地迁移成 file 条目（同 id 或同 url 两种形态）；
 *   · 目录文件损坏时用随包快照重建；
 *   · 非法 JSON / 非对象 / catalogs 非数组 / 显式 DSH_MARKET_POLICY / 关闭开关时不写；
 *   · 刷新开关关闭时绝不发起网络请求（本门禁全程离线）。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { ensureMarketPolicy, refreshCatalogFile, CATALOG_ID, CATALOG_LABEL, REFRESH_OFF_ENV } = require('../hostcore/app/dshm-market-policy.cjs');

const base = mkdtempSync(join(tmpdir(), 'dshm-market-policy-'));
let count = 0;
const ok = (name) => { count += 1; console.log(`ok  ${String(count).padStart(2, '0')} · ${name}`); };
const env = { [REFRESH_OFF_ENV]: 'off' };
const LEGACY_URL = 'https://cdn.jsdelivr.net/gh/sol5766/dshm-market@main/plugins.json';

const catalogOf = (home) => JSON.parse(readFileSync(join(home, 'dsh-market', 'catalogs', 'dshm-exclusive.json'), 'utf8'));

try {
  const home = join(base, 'fresh');
  const r1 = ensureMarketPolicy({ homeDir: home, env });
  const file = join(home, 'dsh-market', 'policy.json');
  assert.equal(r1.changed, true);
  assert.equal(r1.reason, 'created');
  assert.ok(existsSync(file));
  assert.ok(existsSync(r1.catalogPath), '目录文件必须落地');
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(doc.publicCatalog, undefined, '不应擅自关闭/修改公共目录');
  assert.equal(doc.catalogs.length, 1);
  assert.deepEqual(doc.catalogs[0], { id: CATALOG_ID, label: { ...CATALOG_LABEL }, file: r1.catalogPath });
  assert.equal(doc.catalogs[0].url, undefined, '本地文件源不应再带远端 url（dshmarket 要求二选一）');
  const seeded = catalogOf(home);
  assert.ok(Array.isArray(seeded.plugins) && seeded.plugins.length > 0, '随包快照要有插件');
  assert.ok(seeded.plugins.every((p) => typeof p.name === 'string' && /^https?:/u.test(p.url)));
  ok('全新 home 创建 file 源目录并写入快照');

  const before = readFileSync(file, 'utf8');
  const r2 = ensureMarketPolicy({ homeDir: home, env });
  assert.equal(r2.changed, false);
  assert.equal(r2.reason, 'already-registered');
  assert.equal(readFileSync(file, 'utf8'), before);
  ok('二次运行幂等且不重写');

  const existing = join(base, 'existing');
  mkdirSync(join(existing, 'dsh-market'), { recursive: true });
  const existingFile = join(existing, 'dsh-market', 'policy.json');
  writeFileSync(existingFile, JSON.stringify({
    publicCatalog: false,
    allow: ['other-plugin'],
    catalogs: [{ id: 'mine', label: { zh: '我的' }, url: 'https://example.com/catalog.json' }],
  }));
  const r3 = ensureMarketPolicy({ homeDir: existing, env });
  assert.equal(r3.changed, true);
  assert.equal(r3.reason, 'merged');
  const merged = JSON.parse(readFileSync(existingFile, 'utf8'));
  assert.equal(merged.publicCatalog, false);
  assert.deepEqual(merged.allow, ['other-plugin']);
  assert.equal(merged.catalogs.length, 2);
  assert.equal(merged.catalogs[0].id, 'mine');
  assert.equal(merged.catalogs[1].id, CATALOG_ID);
  assert.equal(typeof merged.catalogs[1].file, 'string');
  ok('已有 policy 只追加目录并保留用户字段');

  const legacy = join(base, 'legacy');
  mkdirSync(join(legacy, 'dsh-market'), { recursive: true });
  const legacyFile = join(legacy, 'dsh-market', 'policy.json');
  writeFileSync(legacyFile, JSON.stringify({
    catalogs: [{ id: CATALOG_ID, label: { zh: 'DSHM 专属插件' }, url: LEGACY_URL }],
  }));
  const r4 = ensureMarketPolicy({ homeDir: legacy, env });
  assert.equal(r4.changed, true);
  assert.equal(r4.reason, 'migrated');
  const migrated = JSON.parse(readFileSync(legacyFile, 'utf8'));
  assert.equal(migrated.catalogs.length, 1, '迁移是就地替换，不是追加');
  assert.equal(migrated.catalogs[0].id, CATALOG_ID);
  assert.equal(typeof migrated.catalogs[0].file, 'string');
  assert.equal(migrated.catalogs[0].url, undefined);
  ok('旧 url 条目就地迁移成 file 条目');

  const foreign = join(base, 'foreign-url');
  mkdirSync(join(foreign, 'dsh-market'), { recursive: true });
  const foreignFile = join(foreign, 'dsh-market', 'policy.json');
  writeFileSync(foreignFile, JSON.stringify({ catalogs: [{ id: 'my-dshm', label: { zh: '已有' }, url: LEGACY_URL }] }));
  const r5 = ensureMarketPolicy({ homeDir: foreign, env });
  assert.equal(r5.changed, true);
  assert.equal(r5.reason, 'migrated');
  const foreignDoc = JSON.parse(readFileSync(foreignFile, 'utf8'));
  assert.equal(foreignDoc.catalogs.length, 1);
  assert.equal(foreignDoc.catalogs[0].id, CATALOG_ID);
  ok('同 url 的旧条目也迁移（不产生重复目录）');

  const broken = join(base, 'broken');
  mkdirSync(join(broken, 'dsh-market'), { recursive: true });
  const brokenFile = join(broken, 'dsh-market', 'policy.json');
  writeFileSync(brokenFile, '{ not json');
  const r6 = ensureMarketPolicy({ homeDir: broken, env });
  assert.equal(r6.changed, false);
  assert.equal(r6.reason, 'invalid-json');
  assert.equal(readFileSync(brokenFile, 'utf8'), '{ not json');
  ok('损坏 policy 不覆盖');

  const badShape = join(base, 'bad-shape');
  mkdirSync(join(badShape, 'dsh-market'), { recursive: true });
  const badShapeFile = join(badShape, 'dsh-market', 'policy.json');
  writeFileSync(badShapeFile, JSON.stringify({ catalogs: {} }));
  const r7 = ensureMarketPolicy({ homeDir: badShape, env });
  assert.equal(r7.reason, 'invalid-catalogs');
  assert.deepEqual(JSON.parse(readFileSync(badShapeFile, 'utf8')), { catalogs: {} });
  ok('catalogs 非数组不覆盖');

  /*
   * 已有安装留下的旧目录文件（没有新加的随包固定插件）：启动时应补一次，
   * 不依赖网络刷新。
   */
  const stale = join(base, 'stale-catalog');
  mkdirSync(join(stale, 'dsh-market', 'catalogs'), { recursive: true });
  writeFileSync(join(stale, 'dsh-market', 'catalogs', 'dshm-exclusive.json'), JSON.stringify({
    name: 'dshm-exclusive',
    url: 'https://github.com/sol5766/dshm-market',
    plugins: [{ name: 'old-only', url: 'https://example.com/old', install: 'x' }],
  }));
  ensureMarketPolicy({ homeDir: stale, env });
  const staleDoc = catalogOf(stale);
  assert.ok(staleDoc.plugins.some((p) => p.name === 'dshm-animal-pet'), '旧目录文件应补回随包固定插件');
  assert.ok(staleDoc.plugins.some((p) => p.name === 'old-only'), '旧条目应保留');
  ok('旧目录文件启动时补回随包固定插件');

  const envHome = join(base, 'env');
  const r8 = ensureMarketPolicy({ homeDir: envHome, env: { ...env, DSH_MARKET_POLICY: '/tmp/other.json' } });
  assert.equal(r8.changed, false);
  assert.equal(r8.reason, 'env-policy');
  assert.equal(existsSync(join(envHome, 'dsh-market', 'policy.json')), false);
  ok('显式 DSH_MARKET_POLICY 时跳过');

  const offHome = join(base, 'off');
  const r9 = ensureMarketPolicy({ homeDir: offHome, env: { ...env, DSHM_MARKET_DEFAULT_CATALOG: 'OFF' } });
  assert.equal(r9.changed, false);
  assert.equal(r9.reason, 'disabled');
  assert.equal(existsSync(join(offHome, 'dsh-market', 'catalogs')), false);
  ok('DSHM_MARKET_DEFAULT_CATALOG=off 时完全跳过');

  const corrupt = join(base, 'corrupt-catalog');
  mkdirSync(join(corrupt, 'dsh-market', 'catalogs'), { recursive: true });
  writeFileSync(join(corrupt, 'dsh-market', 'catalogs', 'dshm-exclusive.json'), '{"plugins": "nope"}');
  const r10 = ensureMarketPolicy({ homeDir: corrupt, env });
  assert.equal(r10.changed, true);
  assert.ok(catalogOf(corrupt).plugins.length > 0);
  ok('目录文件损坏时用随包快照重建');

  /*
   * 远端目录刷新会把本地目录整份覆盖；随包固定插件必须在刷新后补回，
   * 否则「刚发布的本地插件」会在首次刷新后从市场里消失。
   */
  const mergeHome = join(base, 'merge');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      name: 'dshm-exclusive',
      url: 'https://github.com/sol5766/dshm-market',
      plugins: [{ name: 'remote-only', url: 'https://example.com/remote-plugin', install: 'x' }],
    }),
  });
  try {
    const refreshed = await refreshCatalogFile(mergeHome, {});
    assert.equal(refreshed, true);
    const merged = catalogOf(mergeHome);
    assert.ok(merged.plugins.some((p) => p.name === 'dshm-animal-pet'), '刷新后应补回随包固定插件');
    assert.ok(merged.plugins.some((p) => p.name === 'remote-only'), '远端条目应保留');
    assert.equal(merged.count, merged.plugins.length);
    const again = await refreshCatalogFile(mergeHome, {});
    assert.equal(again, false, '补回后再次刷新应幂等');
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
  }
  ok('远端刷新后补回随包固定插件且幂等');

  console.log(`check-dshm-market-policy：${count} 项通过`);
} finally {
  rmSync(base, { recursive: true, force: true });
}
