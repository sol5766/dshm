import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 官方 plugin-manager 列表行的「准确 rowId」标注：
 *   · 仅在 `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === "plugin-manager-slot"`
 *     （本机独立管理槽）时把 `row.rowId` 写进 `data-dshm-plugin-row-id`；
 *   · 其它 mode / 普通页面下值为 `void 0`，原版行属性 `data-plugin-row` 逐字保留；
 *   · 不改第三方插件，只给原版行导航提供准确 rowId。
 *
 * 另外给官方 `ClientSyncNotice` 中真实 `sync.syncing` 条件的 `<p role="status">`
 * 增加 `data-dshm-client-syncing`：仅 `plugin-manager-slot` 模式为 `"true"`，其它
 * mode 为 `void 0`；失败态（FailureNotice）与第三方插件一律不动。
 *
 * 锚点逐字来自已核实的编译产物；锚点缺失/多处/冲突即 fail-loud。MARKER + 属性片段
 * 同时在场视为已打（精确幂等，重跑安全）。
 *
 * 自检：`node tools/lib/native-plugin-row-identity.mjs --self-test`（只做内存变异，不写文件）。
 */

const ROW_ID_MARKER = '/* DSHM_NATIVE_PLUGIN_ROW_IDENTITY */';
const ROW_ID_ATTR = '"data-dshm-plugin-row-id":'
  + 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="plugin-manager-slot"?row.rowId:void 0,';
const ROW_ID_SNIPPET = ROW_ID_MARKER + ROW_ID_ATTR;
const ROW_ID_KEY = '"data-dshm-plugin-row-id"';

const CLIENT_SYNCING_MARKER = '/* DSHM_NATIVE_CLIENT_SYNCING */';
const CLIENT_SYNCING_ATTR = '"data-dshm-client-syncing":'
  + 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="plugin-manager-slot"?"true":void 0,';
const CLIENT_SYNCING_SNIPPET = CLIENT_SYNCING_MARKER + CLIENT_SYNCING_ATTR;
const CLIENT_SYNCING_KEY = '"data-dshm-client-syncing"';

export const nativePluginRowIdentityFiles = Object.freeze({
  pluginManager: 'node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/lib/client.js',
});

const ROW_ANCHOR = '"data-plugin-row":row.entryId??row.rowId,';
const CLIENT_SYNCING_ANCHOR = 'sync.syncing?(0,react_jsx_runtime.jsxs)(`p`,{'
  + 'className:`${PluginManagerPage_module_css_default.status} '
  + '${PluginManagerPage_module_css_default.statusWithDot}`,role:`status`,';

function countOf(source, needle) {
  return source.split(needle).length - 1;
}

function patchUniqueAnchor(source, feature, anchor, marker, key, snippet) {
  if (typeof source !== 'string') {
    throw new Error(`[pack-core] ${feature} source must be a string`);
  }
  const anchorHits = countOf(source, anchor);
  const markerHits = countOf(source, marker);
  const keyHits = countOf(source, key);
  const snippetHits = countOf(source, snippet);
  const patchedHits = countOf(source, anchor + snippet);
  if (anchorHits === 1 && snippetHits === 1 && markerHits === 1 && keyHits === 1 && patchedHits === 1) {
    return source;
  }
  if (anchorHits === 0) {
    throw new Error(`[pack-core] ${feature} anchor missing: hits=0, expected 1`);
  }
  if (anchorHits > 1) {
    throw new Error(`[pack-core] ${feature} anchor duplicated: hits=${anchorHits}, expected 1`);
  }
  if (snippetHits !== 0) {
    throw new Error(`[pack-core] ${feature} conflict: inserted snippet hits=${snippetHits}, expected 1 directly after unique anchor`);
  }
  if (markerHits !== 0 || keyHits !== 0) {
    throw new Error(`[pack-core] ${feature} conflict: marker hits=${markerHits}, attribute hits=${keyHits}, expected 0`);
  }
  return source.replace(anchor, () => anchor + snippet);
}

export function nativePluginRowIdentitySource(source) {
  return patchUniqueAnchor(source, 'Native plugin row-identity', ROW_ANCHOR, ROW_ID_MARKER, ROW_ID_KEY, ROW_ID_SNIPPET);
}

export function nativePluginClientSyncingSource(source) {
  return patchUniqueAnchor(source, 'Native plugin client-syncing', CLIENT_SYNCING_ANCHOR, CLIENT_SYNCING_MARKER, CLIENT_SYNCING_KEY, CLIENT_SYNCING_SNIPPET);
}

export function patchNativePluginRowIdentity(stage, log = () => {}) {
  const file = join(stage, nativePluginRowIdentityFiles.pluginManager);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin row-identity plugin-manager: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const rowPatched = nativePluginRowIdentitySource(source);
  const patched = nativePluginClientSyncingSource(rowPatched);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  if (rowPatched !== source) log('[pack-core] Native plugin row-identity: plugin-manager plugin row');
  if (patched !== rowPatched) log('[pack-core] Native plugin client-syncing: plugin-manager syncing line');
  return true;
}

function selfTest() {
  const fixture = `const other=1;{${ROW_ANCHOR}next:2}`;
  const once = nativePluginRowIdentitySource(fixture);
  assert.notEqual(once, fixture, 'anchor must be rewritten');
  assert.ok(once.includes(ROW_ANCHOR), 'original data-plugin-row must stay byte-identical');
  assert.ok(once.includes(ROW_ANCHOR + ROW_ID_SNIPPET), 'row-id attribute must follow the original attribute');
  assert.equal(nativePluginRowIdentitySource(once), once, 'patch must be exactly idempotent');
  assert.throws(
    () => nativePluginRowIdentitySource(fixture.replace(ROW_ANCHOR, '"data-plugin-row":row.rowId,')),
    /anchor missing: hits=0/, 'missing anchor must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(fixture + fixture),
    /anchor duplicated: hits=2/, 'duplicate anchor must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(fixture.replace(ROW_ANCHOR, ROW_ANCHOR + ROW_ID_KEY + ':1,')),
    /conflict/, 'conflicting pre-existing attribute must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(fixture.replace(ROW_ANCHOR, ROW_ANCHOR + ROW_ID_MARKER)),
    /conflict/, 'conflicting marker must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(once + ROW_ID_SNIPPET),
    /conflict/, 'duplicate inserted snippet must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(fixture + ROW_ID_SNIPPET),
    /conflict/, 'relocated full snippet must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(fixture.replace(ROW_ANCHOR, '') + ROW_ID_SNIPPET),
    /anchor missing: hits=0/, 'deleted anchor with full snippet must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(once + fixture),
    /anchor duplicated: hits=2/, 'duplicated anchor with full snippet must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(once + ROW_ID_MARKER),
    /conflict/, 'full snippet plus orphan marker must fail loud',
  );
  assert.throws(
    () => nativePluginRowIdentitySource(once + ROW_ID_KEY),
    /conflict/, 'full snippet plus orphan key must fail loud',
  );

  const syncFixture = `const other=1;if(a){${CLIENT_SYNCING_ANCHOR}children:[x]}}`;
  const syncOnce = nativePluginClientSyncingSource(syncFixture);
  assert.notEqual(syncOnce, syncFixture, 'client-syncing anchor must be rewritten');
  assert.ok(syncOnce.includes(CLIENT_SYNCING_ANCHOR), 'original status line must stay byte-identical');
  assert.ok(syncOnce.includes(CLIENT_SYNCING_ANCHOR + CLIENT_SYNCING_SNIPPET), 'client-syncing attribute must follow role');
  assert.equal(nativePluginClientSyncingSource(syncOnce), syncOnce, 'client-syncing patch must be exactly idempotent');
  assert.throws(
    () => nativePluginClientSyncingSource(syncFixture.replace(CLIENT_SYNCING_ANCHOR, 'sync.syncing?(0,jsx)(`p`,{')),
    /client-syncing anchor missing: hits=0/, 'missing client-syncing anchor must fail loud',
  );
  assert.throws(
    () => nativePluginClientSyncingSource(syncFixture + syncFixture),
    /client-syncing anchor duplicated: hits=2/, 'duplicate client-syncing anchor must fail loud',
  );
  assert.throws(
    () => nativePluginClientSyncingSource(syncFixture.replace(CLIENT_SYNCING_ANCHOR, CLIENT_SYNCING_ANCHOR + CLIENT_SYNCING_KEY + ':1,')),
    /client-syncing conflict/, 'conflicting client-syncing attribute must fail loud',
  );
  assert.throws(
    () => nativePluginClientSyncingSource(syncFixture.replace(CLIENT_SYNCING_ANCHOR, CLIENT_SYNCING_ANCHOR + CLIENT_SYNCING_MARKER)),
    /client-syncing conflict/, 'conflicting client-syncing marker must fail loud',
  );
  assert.throws(
    () => nativePluginClientSyncingSource(syncOnce + CLIENT_SYNCING_SNIPPET),
    /client-syncing conflict/, 'duplicate client-syncing snippet must fail loud',
  );
  assert.throws(
    () => nativePluginClientSyncingSource(syncFixture + CLIENT_SYNCING_SNIPPET),
    /client-syncing conflict/, 'relocated client-syncing snippet must fail loud',
  );
  assert.throws(
    () => nativePluginClientSyncingSource(syncFixture.replace(CLIENT_SYNCING_ANCHOR, '') + CLIENT_SYNCING_SNIPPET),
    /client-syncing anchor missing: hits=0/, 'deleted client-syncing anchor with snippet must fail loud',
  );
  console.log('self-test: row-identity + client-syncing transform + idempotency + fail-loud checks passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly && process.argv.includes('--self-test')) selfTest();
