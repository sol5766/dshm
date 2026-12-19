#!/usr/bin/env node
/*
 * check-dshm-market-policy.mjs —— DSHM 专属插件目录默认 policy 的离线门禁。
 *
 * 覆盖：
 *   · 全新 home 创建 policy.json，且条目符合 dshmarket catalog 结构；
 *   · 二次运行幂等（不重写）；
 *   · 已有 policy 只追加缺失目录，原字段/原目录保留；
 *   · 非法 JSON / 非对象 / catalogs 非数组 / 显式 DSH_MARKET_POLICY / 关闭开关时不写；
 *   · 同 id 或同 url 已存在时视为已登记。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { ensureMarketPolicy, CATALOG_ID, CATALOG_URL, CATALOG_LABEL } = require('../hostcore/app/dshm-market-policy.cjs');

const base = mkdtempSync(join(tmpdir(), 'dshm-market-policy-'));
let count = 0;
const ok = (name) => { count += 1; console.log(`ok  ${String(count).padStart(2, '0')} · ${name}`); };
const env = {};

try {
  const home = join(base, 'fresh');
  const r1 = ensureMarketPolicy({ homeDir: home, env });
  const file = join(home, 'dsh-market', 'policy.json');
  assert.equal(r1.changed, true);
  assert.equal(r1.reason, 'created');
  assert.ok(existsSync(file));
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(doc.publicCatalog, undefined, '不应擅自关闭/修改公共目录');
  assert.equal(doc.catalogs.length, 1);
  assert.deepEqual(doc.catalogs[0], { id: CATALOG_ID, label: { ...CATALOG_LABEL }, url: CATALOG_URL });
  ok('全新 home 创建包含 DSHM 目录的 policy');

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
  ok('已有 policy 只追加目录并保留用户字段');

  const broken = join(base, 'broken');
  mkdirSync(join(broken, 'dsh-market'), { recursive: true });
  const brokenFile = join(broken, 'dsh-market', 'policy.json');
  writeFileSync(brokenFile, '{ not json');
  const r4 = ensureMarketPolicy({ homeDir: broken, env });
  assert.equal(r4.changed, false);
  assert.equal(r4.reason, 'invalid-json');
  assert.equal(readFileSync(brokenFile, 'utf8'), '{ not json');
  ok('损坏 policy 不覆盖');

  const badShape = join(base, 'bad-shape');
  mkdirSync(join(badShape, 'dsh-market'), { recursive: true });
  const badShapeFile = join(badShape, 'dsh-market', 'policy.json');
  writeFileSync(badShapeFile, JSON.stringify({ catalogs: {} }));
  const r5 = ensureMarketPolicy({ homeDir: badShape, env });
  assert.equal(r5.reason, 'invalid-catalogs');
  assert.deepEqual(JSON.parse(readFileSync(badShapeFile, 'utf8')), { catalogs: {} });
  ok('catalogs 非数组不覆盖');

  const envHome = join(base, 'env');
  const r6 = ensureMarketPolicy({ homeDir: envHome, env: { DSH_MARKET_POLICY: '/tmp/other.json' } });
  assert.equal(r6.changed, false);
  assert.equal(r6.reason, 'env-policy');
  assert.equal(existsSync(join(envHome, 'dsh-market', 'policy.json')), false);
  ok('显式 DSH_MARKET_POLICY 时跳过');

  const offHome = join(base, 'off');
  const r7 = ensureMarketPolicy({ homeDir: offHome, env: { DSHM_MARKET_DEFAULT_CATALOG: 'OFF' } });
  assert.equal(r7.changed, false);
  assert.equal(r7.reason, 'disabled');
  ok('DSHM_MARKET_DEFAULT_CATALOG=off 时跳过');

  const sameUrl = join(base, 'same-url');
  mkdirSync(join(sameUrl, 'dsh-market'), { recursive: true });
  const sameUrlFile = join(sameUrl, 'dsh-market', 'policy.json');
  writeFileSync(sameUrlFile, JSON.stringify({
    catalogs: [{ id: 'my-dshm', label: { zh: '已有' }, url: CATALOG_URL }],
  }));
  const r8 = ensureMarketPolicy({ homeDir: sameUrl, env });
  assert.equal(r8.changed, false);
  assert.equal(r8.reason, 'already-registered');
  ok('同 url 已存在时不重复追加');

  console.log(`check-dshm-market-policy：${count} 项通过`);
} finally {
  rmSync(base, { recursive: true, force: true });
}
