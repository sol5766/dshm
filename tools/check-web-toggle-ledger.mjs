#!/usr/bin/env node
/*
 * 网页「设置 → 插件」启停是否真的写进用户行账本（`.dshm-plugin-rows.yml`）。
 *
 * ── 为什么需要（2026-12-04 PC P1-4 / 端侧报告 E1）────────────────────────
 * 端侧看到的是"账本文件不存在、patch 用户块 0 行"。网页启停走的是上游
 * `dsh-plugin-manager` 的 `writePluginEnabled()`，它**只写 profile patch**；
 * 账本由 `pack-core.mjs` 的 `DSHM_WEB_TOGGLE_LEDGER` 镜像补丁维护。这条链没有
 * 任何静态检查能覆盖，所以这里把**真实编译产物**（核心树里的 manager）按补丁
 * 规则处理后直接执行，覆盖：
 *   ① 账本只有注释头（boot 新建的空账本）也能首写；
 *   ② 显式关 / 开、重复点同一状态不产生重复行；
 *   ③ 账本里无关行原样保留；
 *   ④ 账本写失败 ⇒ 回滚刚写的 patch；原本没有 patch 时回滚要删掉半成品；
 *   ⑤ 旧版补丁树能被升级（否则线上树会一直是"注释头即报错"的老行为）。
 *
 * Usage: node tools/check-web-toggle-ledger.mjs
 */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const recipe = JSON.parse(readFileSync(join(ROOT, 'hostcore/core-recipe.json'), 'utf8'));
const treeManager = join(ROOT, `dist/core/work/dsh-core-${recipe.coreVersion}`,
  'node_modules/@deepseek-ai/dsh-plugin-manager/lib/index.js');
const packSource = readFileSync(join(ROOT, 'tools/pack-core.mjs'), 'utf8');
const yaml = createRequire(treeManager)('yaml');

/** 只执行 pack-core 里"插件启停账本"那一小段生成逻辑（不跑整包构建）。 */
function materialize() {
  const dir = mkdtempSync(join(tmpdir(), 'dshm-toggle-tree-'));
  const target = join(dir, 'index.js');
  copyFileSync(treeManager, target);
  const from = packSource.indexOf('let toggleSource =');
  const to = packSource.indexOf('const persistentFile =', from);
  assert.ok(from > 0 && to > from, 'pack-core 里找不到启停镜像补丁段');
  Function('readFileSync', 'writeFileSync', 'toggleManager', packSource.slice(from, to))(
    readFileSync, (p, s) => { if (p === target) { writeFileSync(p, s); } }, target);
  return { dir, target };
}

const { dir, target } = materialize();
const source = readFileSync(target, 'utf8');
assert.ok(!source.includes('doc.errors.length || !isSeq(doc.contents)'),
  '旧版"注释头即格式错"的判据必须已被升级');
assert.ok(source.includes('doc.contents === null'), '空账本（只有注释头）必须被当成空序列');
const start = source.indexOf('/* DSHM_WEB_TOGGLE_LEDGER */');
assert.ok(start > 0, '镜像补丁未物化');
const body = source.slice(start, source.indexOf('Object.assign(result, await this.reload', start));
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

const profile = { patchPath: join(dir, 'cordis.patch.yml') };
const ledger = join(dir, '.dshm-plugin-rows.yml');
let failLedger = false;
const run = new AsyncFunction('process', 'row', 'enabled', 'join', 'dirname', 'readFile',
  'parseDocument', 'isSeq', 'isMap', 'writePluginEnabled', 'writeFileAtomic', 'rm', body);
const toggle = (enabled) => run.call({ profile }, { env: { DSHM_PLATFORM: 'ohos' } },
  { patchId: 'ui-deliverables', moduleName: 'demo' }, enabled, join, dirname, readFile,
  yaml.parseDocument, yaml.isSeq, yaml.isMap,
  async (p, id, name, en) => { await writeFile(p.patchPath, String(en)); return true; },
  async (p, s) => { if (failLedger && p === ledger) { throw new Error('disk full'); } await writeFile(p, s); },
  rm);

/* ① 只有注释头的账本 → 首写成功且注释保留 */
await writeFile(ledger, '# DSHM 用户插件行账本：「设置 → 插件」写入\n');
await toggle(false);
let text = await readFile(ledger, 'utf8');
assert.ok(text.includes('# DSHM 用户插件行账本'), '注释头必须保留');
assert.equal(yaml.parse(text)[0].disabled, true, '关掉插件应写 disabled: true');

/* ② 无关行保留；重复点同一状态不重复追加 */
await writeFile(ledger, text + '- id: other\n  config: 2\n');
await toggle(true);
await toggle(true);
assert.deepEqual(yaml.parse(await readFile(ledger, 'utf8')),
  [{ id: 'ui-deliverables', disabled: false }, { id: 'other', config: 2 }],
  '开关状态与无关行必须同时正确');

/* ③ 账本写失败 → 回滚 patch（含"原本没有 patch"的删半成品分支） */
const before = await readFile(profile.patchPath, 'utf8');
failLedger = true;
await assert.rejects(toggle(false), /disk full/);
assert.equal(await readFile(profile.patchPath, 'utf8'), before, '账本写失败必须回滚 patch');
failLedger = false;
await rm(profile.patchPath, { force: true });
failLedger = true;
await assert.rejects(toggle(true), /disk full/);
assert.equal(existsSync(profile.patchPath), false, '原本没有 patch 时回滚应删掉半成品');
failLedger = false;

console.log('PASS 网页启停账本：注释头首写 / 保留无关行 / 重复点击 / 两种回滚');
