#!/usr/bin/env node
/**
 * 回归门禁（飞书 #114 / #135 的 Codex 订阅兼容性）：
 * resolve-cache 的 ESM 解析缓存不得污染 CJS require。
 *
 * schemastery 3.20 是双入口包（exports.import -> lib/index.mjs，
 * exports.require -> lib/index.cjs）。dsh-codex-subscription 用
 * createRequire(import.meta.resolve('@deepseek-ai/dsh-settings'))('@deepseek-ai/schemastery')
 * 取 Schema 类；若 ESM import 预热缓存后又把 index.mjs 命中给 CJS require，
 * Node 26 的 require(esm) 只给 { __esModule, default }，调用方拿不到 .boolean，
 * 插件就在导入期以 "TypeError: z.boolean is not a function" 失败。
 *
 * 用户行 id ≠ 包名的 bundle patch 别名解析回归见 check-user-rows-preflight.cjs。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const tmpRoot = mkdtempSync(join(tmpdir(), 'dshm-codex-compat-'));
try {
  const core = join(tmpRoot, 'core');
  const home = join(tmpRoot, 'home');
  const scopeDir = join(core, 'node_modules', '@deepseek-ai');
  mkdirSync(join(scopeDir, 'schemastery', 'lib'), { recursive: true });
  mkdirSync(join(scopeDir, 'dsh-settings', 'lib'), { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(join(core, 'dshm-core.json'), JSON.stringify({ coreVersion: 'test', builtAt: 'fixture' }));
  writeFileSync(join(scopeDir, 'schemastery', 'package.json'), JSON.stringify({
    name: '@deepseek-ai/schemastery',
    version: '3.20.0-alpha.2',
    type: 'module',
    main: './lib/index.cjs',
    exports: { '.': { import: './lib/index.mjs', require: './lib/index.cjs' } },
  }));
  writeFileSync(join(scopeDir, 'schemastery', 'lib', 'index.cjs'),
    'class Schema {}\nSchema.boolean = function boolean() { return "boolean"; };\nmodule.exports = Schema;\n');
  writeFileSync(join(scopeDir, 'schemastery', 'lib', 'index.mjs'),
    "import Schema from './index.cjs';\nexport { Schema as default };\n");
  writeFileSync(join(scopeDir, 'dsh-settings', 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-settings',
    version: '0.3.0',
    type: 'module',
    main: './lib/index.js',
    exports: { '.': './lib/index.js', './package.json': './package.json' },
  }));
  writeFileSync(join(scopeDir, 'dsh-settings', 'lib', 'index.js'),
    "import Schema from '@deepseek-ai/schemastery';\nexport const schema = Schema;\nexport default Schema;\n");
  const childScript = join(tmpRoot, 'run.mjs');
  const resolveCacheUrl = pathToFileURL(join(ROOT, 'hostcore/app/resolve-cache.cjs')).href;
  writeFileSync(childScript, `
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { installResolveCache } from ${JSON.stringify(resolveCacheUrl)};
const cache = installResolveCache({ coreDir: process.argv[2], homeDir: process.argv[3] });
const mod = await import(pathToFileURL(process.argv[2] + '/node_modules/@deepseek-ai/dsh-settings/lib/index.js').href);
const requireFromCore = createRequire(pathToFileURL(process.argv[2] + '/node_modules/@deepseek-ai/dsh-settings/lib/index.js'));
const z = requireFromCore('@deepseek-ai/schemastery');
cache.flush('ready');
console.log(JSON.stringify({
  schemaImported: typeof mod.schema === 'function',
  cjsIsFunction: typeof z === 'function',
  cjsBoolean: typeof z.boolean,
  cjsDefaultBoolean: typeof (z.default && z.default.boolean),
  stats: cache.stats,
}));
`);
  const run = spawnSync(process.execPath, [childScript, core, home], { encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, `resolve-cache child failed: ${run.stderr || run.stdout}`);
  const outcome = JSON.parse(run.stdout.trim().split('\n').pop());
  assert.equal(outcome.schemaImported, true);
  assert.equal(outcome.cjsIsFunction, true, 'CJS require must return Schema class');
  assert.equal(outcome.cjsBoolean, 'function', 'Schema.boolean must be a function after ESM import warmed cache');
  assert.equal(outcome.cjsDefaultBoolean, 'undefined');
  assert.equal(outcome.stats.enabled, true);
  assert(outcome.stats.harvested >= 1, 'ESM resolve should still be harvested into cache');
  const cacheFile = outcome.stats.cacheFile;
  assert(existsSync(cacheFile));
  const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
  const requireKey = 'node_modules/@deepseek-ai/dsh-settings/lib/index.js\0@deepseek-ai/schemastery';
  assert(Array.isArray(cached.entries[requireKey]) && cached.entries[requireKey][0].endsWith('schemastery/lib/index.mjs'),
    'ESM import of schemastery from dsh-settings should be cached as lib/index.mjs');
  assert(Object.values(cached.entries).some((entry) => Array.isArray(entry) && entry[0].endsWith('schemastery/lib/index.mjs')),
    'ESM entry should be cached');
  const cjsNamespaceKeys = Object.entries(cached.entries)
    .filter(([key, value]) => key.startsWith('node_modules/@deepseek-ai/dsh-settings/lib/index.js\0')
      && Array.isArray(value) && value[0].endsWith('schemastery/lib/index.cjs'));
  assert.equal(cjsNamespaceKeys.length, 0, 'require path must not be cached into the ESM table');

  console.log('PASS codex-subscription compat: resolve-cache CJS/ESM separation');
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}
