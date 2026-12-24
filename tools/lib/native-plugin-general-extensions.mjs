import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生「通用设置」扩展面（mode `general-extensions`）的最小构建垫片。
 *
 * 只改一份钉住的编译产物
 * `@deepseek-ai/dsh-client-ui-settings-general/lib/client.js`，三类窄锚点：
 *
 *   ① 唯一签名
 *      `function GeneralSection({renderSlot,useGroups,t}){const groups=useGroups(value=>value);`
 *      ——原样保留 groups / 标题 / 卡片的 stock 渲染，只把 `groups` 换成一个按
 *      `bridge.groupIds()` 过滤后的新数组（顺序与 stock 一致，未知 id 原样不下发）。
 *      同时在该组件最前面**无条件**调用现有 `react.useSyncExternalStore`：
 *        · 扩展面激活时订阅 `bridge.subscribe` / `bridge.getVersion`；
 *        · 普通模式使用模块级稳定 no-op 订阅与稳定 `getVersion=0`，不产生变化。
 *      模式门只在 `__dshmNativeGeneralBridge()` 内部，hook 调用本身不按模式分支。
 *
 *   ② GeneralSection 根 DIV 的 `className:GeneralSection_module_css_default.section,`
 *      ——桥有效时加上 `data-dshm-native-general-content`，普通模式由 React 省略该属性。
 *
 *   ③ 六个 stock group 函数，每个都是
 *      `function X({renderSlot}){return renderSlot(<真实槽名>,{})}`
 *      ——扩展面激活时不再调用组件、也不新增槽位，只对 `bridge.itemIds(<真实槽名>)`
 *      返回的每个 id 调用原始 `renderSlot(<真实槽名>,{},{only:id})`；
 *      未激活 / 其它 mode 逐字节保留 stock 单次调用。
 *
 * 伴生侧（`dshm-native-plugin-surface`）负责声明
 * `globalThis.__DSHM_NATIVE_GENERAL_EXTENSIONS__`：
 *   { subscribe(cb), getVersion(), groupIds(), itemIds(slot) }
 * 本文件只读取与调用，不定义、不注册、不覆盖该全局。
 *
 * 每个锚点一枚 MARKER；MARKER 在场即视为已打（幂等）。锚点命中数不是 1、
 * 函数体形状变化一律 fail-loud，绝不猜。所有变换先在内存完成，
 * 任一步抛错都不会落盘。
 *
 * 自检：
 *   node tools/lib/native-plugin-general-extensions.mjs --self-test
 */

const BT = String.fromCharCode(96); // 编译产物里的模板字符串定界符

const MODE = 'general-extensions';
const BRIDGE_GLOBAL = 'globalThis.__DSHM_NATIVE_GENERAL_EXTENSIONS__';
const MODE_GLOBAL = 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__';

const HELPER_MARKER = '/* DSHM_NATIVE_GENERAL_EXTENSIONS_HELPER */';
const SECTION_MARKER = '/* DSHM_NATIVE_GENERAL_EXTENSIONS_SECTION */';

export const nativePluginGeneralExtensionsFile =
  'node_modules/@deepseek-ai/dsh-client-ui-settings-general/lib/client.js';

// ── ① GeneralSection：唯一签名 + stock useGroups 行，整段前缀唯一 ────────────
const SECTION_ANCHOR = 'function GeneralSection({renderSlot,useGroups,t}){'
  + 'const groups=useGroups(value=>value);';

const SECTION_PATCHED = 'function GeneralSection({renderSlot,useGroups,t}){' + SECTION_MARKER
  + 'const dshmGeneralBridge=__dshmNativeGeneralBridge();'
  + 'const dshmGeneralStore=__dshmNativeGeneralStore(dshmGeneralBridge);'
  + 'const dshmGeneralVersion=(0,react.useSyncExternalStore)('
  + 'dshmGeneralStore.subscribe,dshmGeneralStore.getVersion,dshmGeneralStore.getVersion);'
  + 'const dshmGeneralStockGroups=useGroups(value=>value);'
  + 'const groups=__dshmNativeGeneralGroups(dshmGeneralStockGroups,dshmGeneralBridge);';

// ── ② GeneralSection 根 DIV：唯一 className 锚点，只在桥有效时展开 data 标记 ──
const CONTENT_ATTRIBUTE = 'data-dshm-native-general-content';
const CONTENT_PROP = `"${CONTENT_ATTRIBUTE}":dshmGeneralBridge===null?void 0:"",`;

// 结尾带逗号，避免把 `.sectionHeader` 之类的前缀误当成根节点。
const CONTENT_ANCHOR = 'className:GeneralSection_module_css_default.section,';
const CONTENT_PATCHED = CONTENT_ANCHOR + CONTENT_PROP;

// ── ③ 六个 stock group：函数体形状固定，槽名从原文捕获 ─────────────────────
const GROUP_NAMES = [
  'GeneralGroup',
  'DisplayGroup',
  'InteractionGroup',
  'NotificationsGroup',
  'DataGroup',
  'UpdatesGroup',
];

const groupMarker = (name) => '/* DSHM_NATIVE_GENERAL_GROUP_' + name.toUpperCase() + ' */';

const groupPattern = (name) => new RegExp(
  'function ' + name + '\\(\\{renderSlot\\}\\)\\{'
  + 'return renderSlot\\((' + BT + '[^' + BT + '$]*' + BT + '),\\{\\}\\)\\}',
);

const groupPatched = (name, slot) => groupMarker(name)
  + 'function ' + name + '({renderSlot}){'
  + 'const dshmGeneralBridge=__dshmNativeGeneralBridge();'
  + 'if(dshmGeneralBridge===null)return renderSlot(' + slot + ',{});'
  + 'const dshmGeneralIds=__dshmNativeGeneralItemIds(dshmGeneralBridge,' + slot + ');'
  + 'return dshmGeneralIds.map(id=>renderSlot(' + slot + ',{},{only:id}))}';

// ── 模块级 helper：无 hook、无 DOM，只读全局协议 ────────────────────────────
const HELPER_BODY = `${HELPER_MARKER}
function __dshmNativeGeneralBridge(){
  if(${MODE_GLOBAL}!=='${MODE}')return null;
  const bridge=${BRIDGE_GLOBAL};
  if(bridge===null||typeof bridge!=='object')return null;
  if(typeof bridge.subscribe!=='function'||typeof bridge.getVersion!=='function'
    ||typeof bridge.groupIds!=='function'||typeof bridge.itemIds!=='function')return null;
  return bridge;
}
function __dshmNativeGeneralNoSubscribe(){}
function __dshmNativeGeneralZeroVersion(){return 0}
const __DSHM_NATIVE_GENERAL_FALLBACK_STORE={
  subscribe:__dshmNativeGeneralNoSubscribe,
  getVersion:__dshmNativeGeneralZeroVersion
};
const __DSHM_NATIVE_GENERAL_STORES=new WeakMap();
function __dshmNativeGeneralStore(bridge){
  if(bridge===null)return __DSHM_NATIVE_GENERAL_FALLBACK_STORE;
  const cached=__DSHM_NATIVE_GENERAL_STORES.get(bridge);
  if(cached!==void 0)return cached;
  const store={
    subscribe(callback){return bridge.subscribe(callback)},
    getVersion(){return bridge.getVersion()}
  };
  __DSHM_NATIVE_GENERAL_STORES.set(bridge,store);
  return store;
}
function __dshmNativeGeneralIds(value){
  const ids=[];
  if(!Array.isArray(value))return ids;
  const seen=new Set();
  for(const id of value){
    if(typeof id!=='string'||id.length===0||seen.has(id))continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}
function __dshmNativeGeneralGroups(groups,bridge){
  if(bridge===null||!Array.isArray(groups))return groups;
  let allowed;
  try{allowed=bridge.groupIds()}catch(_dshm){return groups}
  if(!Array.isArray(allowed))return groups;
  const ids=__dshmNativeGeneralIds(allowed);
  return groups.filter(group=>group!==null&&typeof group==='object'&&ids.includes(group.id));
}
function __dshmNativeGeneralItemIds(bridge,slot){
  if(bridge===null)return [];
  try{return __dshmNativeGeneralIds(bridge.itemIds(slot))}catch(_dshm){return []}
}
`;

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

function patchSection(source) {
  if (source.includes(SECTION_MARKER)) return source;
  const hits = countHits(source, SECTION_ANCHOR);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin general extensions GeneralSection anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(SECTION_ANCHOR, () => SECTION_PATCHED);
}

function patchContent(source) {
  if (source.includes(CONTENT_PATCHED)) return source;
  const hits = countHits(source, CONTENT_ANCHOR);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin general extensions GeneralSection content anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(CONTENT_ANCHOR, () => CONTENT_PATCHED);
}

function patchGroup(source, name) {
  const marker = groupMarker(name);
  if (source.includes(marker)) return source;
  const pattern = groupPattern(name);
  const matches = source.match(new RegExp(pattern.source, 'g'));
  const hits = matches === null ? 0 : matches.length;
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin general extensions ${name} anchor changed: hits=${hits}, expected 1`);
  }
  const match = pattern.exec(source);
  const index = source.indexOf(match[0]);
  const replacement = groupPatched(name, match[1]);
  return source.slice(0, index) + replacement + source.slice(index + match[0].length);
}

function patchHelper(source) {
  if (source.includes(HELPER_MARKER)) return source;
  const index = source.indexOf(SECTION_ANCHOR);
  if (index < 0) {
    throw new Error('[pack-core] Native plugin general extensions helper anchor missing');
  }
  return source.slice(0, index) + HELPER_BODY + source.slice(index);
}

export function nativePluginGeneralExtensionsSource(source) {
  const withHelper = patchHelper(source);
  const withSection = patchSection(withHelper);
  const withContent = patchContent(withSection);
  return GROUP_NAMES.reduce((text, name) => patchGroup(text, name), withContent);
}

export function patchNativePluginGeneralExtensions(stage, log = () => {}) {
  const file = join(stage, nativePluginGeneralExtensionsFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin general extensions: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginGeneralExtensionsSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin general extensions: filtered groups + per-id stock slots');
  return true;
}

// ── 离线自检：真实锚点形状 + 过滤 + 逐 id 渲染 + 普通模式不变 ───────────────
const FIXTURE_SLOTS = {
  GeneralGroup: 'settings.general.general',
  DisplayGroup: 'settings.general.display',
  InteractionGroup: 'settings.general.interaction',
  NotificationsGroup: 'settings.general.notifications',
  DataGroup: 'settings.general.data',
  UpdatesGroup: 'settings.general.updates',
};
const FIXTURE_MAP_END = '/* FIXTURE_SECTION_END */';
const FIXTURE_SECTION = 'return (0,fixture_jsx.jsxs)(' + BT + 'div' + BT + ',{'
  + 'className:GeneralSection_module_css_default.section,'
  + 'children:groups.map(group=>({id:group.id,title:group.title}))})}';

function makeFixture() {
  const groups = GROUP_NAMES.map((name) => (
    `function ${name}({renderSlot}){return renderSlot(${BT}${FIXTURE_SLOTS[name]}${BT},{})}`
  )).join('');
  return `${SECTION_ANCHOR}${FIXTURE_SECTION}`
    + FIXTURE_MAP_END
    + groups;
}

function setEnv(mode, bridge) {
  if (mode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
  if (bridge === undefined) delete globalThis.__DSHM_NATIVE_GENERAL_EXTENSIONS__;
  else globalThis.__DSHM_NATIVE_GENERAL_EXTENSIONS__ = bridge;
}

function clearEnv() {
  delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  delete globalThis.__DSHM_NATIVE_GENERAL_EXTENSIONS__;
}

function makeBridge(overrides = {}) {
  return {
    subscribe: () => () => {},
    getVersion: () => 0,
    groupIds: () => [],
    itemIds: () => [],
    ...overrides,
  };
}

function selfTest() {
  const fixture = makeFixture();

  // ── ① 锚点唯一、stock map / 标题卡片逐字保留、幂等 ────────────────────────
  const patched = nativePluginGeneralExtensionsSource(fixture);
  assert.notEqual(patched, fixture, 'anchors must be rewritten');
  assert.ok(patched.includes(HELPER_MARKER), 'helper marker must be present');
  assert.equal(patched.split(HELPER_MARKER).length - 1, 1, 'helper must be declared exactly once');
  assert.equal(patched.split(SECTION_MARKER).length - 1, 1, 'section marker must appear once');
  assert.ok(patched.includes('const groups=useGroups(value=>value);') === false,
    'the stock groups binding must be wrapped');
  assert.ok(patched.includes('const groups=__dshmNativeGeneralGroups(dshmGeneralStockGroups,dshmGeneralBridge);'),
    'the groups binding must be filtered in place');
  assert.ok(patched.includes('children:groups.map(group=>({id:group.id,title:group.title}))'),
    'the stock groups.map body must stay byte-identical');
  assert.equal(patched.split(CONTENT_PROP).length - 1, 1, 'the root div data marker must be injected exactly once');
  assert.ok(patched.includes(CONTENT_PATCHED + 'children:'),
    'the root div must take the conditional data marker after the stock className');
  assert.ok(patched.includes('(0,react.useSyncExternalStore)(dshmGeneralStore.subscribe,'
    + 'dshmGeneralStore.getVersion,dshmGeneralStore.getVersion)'),
  'GeneralSection must subscribe through the stable store');
  for (const name of GROUP_NAMES) {
    assert.equal(patched.split(groupMarker(name)).length - 1, 1, `${name} marker must appear once`);
    assert.ok(patched.includes(`return dshmGeneralIds.map(id=>renderSlot(${BT}${FIXTURE_SLOTS[name]}${BT},{},{only:id}))}`),
      `${name} must render each stock item id`);
  }
  assert.equal(nativePluginGeneralExtensionsSource(patched), patched, 'transform must be idempotent');

  // ── ② fail-loud：签名 / 重复 / 函数体形状 / 缺组 ─────────────────────────
  assert.throws(
    () => nativePluginGeneralExtensionsSource(fixture.replace('useGroups(value=>value)', 'useGroups(v=>v)')),
    /helper anchor missing/, 'changed useGroups binding must fail loud',
  );
  assert.throws(
    () => nativePluginGeneralExtensionsSource(HELPER_MARKER
      + 'function GeneralSection({renderSlot,useGroups,t}){const groups=useGroups(v=>v);return null}'),
    /GeneralSection anchor changed: hits=0/, 'changed GeneralSection binding must fail loud',
  );
  assert.throws(
    () => nativePluginGeneralExtensionsSource(`${fixture}${SECTION_ANCHOR}return null}`),
    /GeneralSection anchor changed: hits=2/, 'duplicate GeneralSection anchor must fail loud',
  );
  assert.throws(
    () => nativePluginGeneralExtensionsSource(fixture.replace(
      `function DisplayGroup({renderSlot}){return renderSlot(${BT}${FIXTURE_SLOTS.DisplayGroup}${BT},{})}`,
      `function DisplayGroup({renderSlot}){ return renderSlot(${BT}${FIXTURE_SLOTS.DisplayGroup}${BT},{})}`,
    )),
    /DisplayGroup anchor changed: hits=0/, 'changed group body must fail loud',
  );
  assert.throws(
    () => nativePluginGeneralExtensionsSource(`${fixture}function DataGroup({renderSlot}){return renderSlot(${BT}${FIXTURE_SLOTS.DataGroup}${BT},{})}`),
    /DataGroup anchor changed: hits=2/, 'duplicate group function must fail loud',
  );
  assert.throws(
    () => nativePluginGeneralExtensionsSource(fixture.replace(
      `function UpdatesGroup({renderSlot}){return renderSlot(${BT}${FIXTURE_SLOTS.UpdatesGroup}${BT},{})}`,
      '',
    )),
    /UpdatesGroup anchor changed: hits=0/, 'missing group function must fail loud',
  );

  // ── ③ helper 运行时：普通模式稳定 no-op、激活模式转发 bridge ───────────────
  const runtime = new Function(`${HELPER_BODY}
    return {
      bridge:__dshmNativeGeneralBridge,
      store:__dshmNativeGeneralStore,
      groups:__dshmNativeGeneralGroups,
      itemIds:__dshmNativeGeneralItemIds
    };`)();

  try {
    setEnv(undefined, undefined);
    assert.equal(runtime.bridge(), null, 'normal UI without mode must be inactive');
    const normalStore = runtime.store(runtime.bridge());
    assert.equal(runtime.store(null), normalStore, 'normal mode must reuse the stable fallback store');
    assert.equal(normalStore.getVersion(), 0, 'normal mode must report a stable zero version');
    assert.equal(typeof normalStore.subscribe, 'function', 'normal mode must still provide a subscribe');

    setEnv('settings', makeBridge());
    assert.equal(runtime.bridge(), null, 'another mode must stay inactive');
    setEnv(MODE, { subscribe: 'nope' });
    assert.equal(runtime.bridge(), null, 'an incomplete bridge must be rejected');

    const calls = [];
    const bridge = makeBridge({
      subscribe: (callback) => { calls.push(callback); return () => {}; },
      getVersion: () => 7,
      groupIds: () => ['b', 'a'],
      itemIds: (slot) => (slot === FIXTURE_SLOTS.DisplayGroup ? ['x', 'x', '', 3, 'y'] : []),
    });
    setEnv(MODE, bridge);
    assert.equal(runtime.bridge(), bridge, 'the injected bridge must be returned verbatim');
    const activeStore = runtime.store(bridge);
    assert.equal(runtime.store(bridge), activeStore, 'per-bridge store must be stable');
    assert.equal(activeStore.getVersion(), 7, 'getVersion must be forwarded');
    const unsubscribe = activeStore.subscribe(() => {});
    assert.equal(calls.length, 1, 'subscribe must reach the bridge');
    assert.equal(typeof unsubscribe, 'function', 'bridge unsubscribe must be returned');
    assert.notEqual(activeStore.subscribe, bridge.subscribe, 'the store must not expose the raw method');

    const stockGroups = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
    assert.deepEqual(
      runtime.groups(stockGroups, bridge).map((group) => group.id),
      ['a', 'b'], 'groups must keep only the allowed ids, in stock order',
    );
    assert.deepEqual(runtime.groups(stockGroups, null), stockGroups, 'normal mode must keep stock groups');
    assert.deepEqual(
      runtime.groups(stockGroups, makeBridge({ groupIds: () => [] })).map((group) => group.id),
      [], 'an empty allowlist must hide every group',
    );
    assert.deepEqual(
      runtime.groups(stockGroups, makeBridge({ groupIds: () => { throw new Error('boom'); } })),
      stockGroups, 'a throwing groupIds must fall back to stock groups',
    );
    assert.deepEqual(runtime.itemIds(bridge, FIXTURE_SLOTS.DisplayGroup), ['x', 'y'],
      'item ids must be deduped, filtered to non-empty strings, and preserve order');
    assert.deepEqual(runtime.itemIds(bridge, FIXTURE_SLOTS.DataGroup), [],
      'an empty slot must yield no ids');
    assert.deepEqual(runtime.itemIds(null, FIXTURE_SLOTS.DataGroup), [],
      'normal mode must yield no per-id items');
    assert.deepEqual(
      runtime.itemIds(makeBridge({ itemIds: () => { throw new Error('boom'); } }), FIXTURE_SLOTS.DataGroup),
      [], 'a throwing itemIds must yield no items',
    );
  } finally {
    clearEnv();
  }

  // ── ④ GeneralSection 运行时：普通模式原 groups、激活模式过滤 + 订阅 ────────
  const sectionEnd = patched.indexOf(FIXTURE_MAP_END);
  assert.notEqual(sectionEnd, -1, 'fixture section terminator must be present');
  const sectionSource = patched.slice(patched.indexOf('function GeneralSection'), sectionEnd);

  try {
    setEnv(undefined, undefined);
    const stockGroups = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
    const stockReact = { useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot() };
    const useStockGroups = (selector) => selector(stockGroups);
    const runSection = new Function('react', 'fixture_jsx', 'GeneralSection_module_css_default',
      `${HELPER_BODY}${sectionSource}return GeneralSection;`);
    const jsx = { jsxs: (_tag, props) => props };
    const css = { section: 'general' };
    const stock = runSection(stockReact, jsx, css)({ renderSlot: () => null, useGroups: useStockGroups });
    assert.equal(stock[CONTENT_ATTRIBUTE], undefined, 'normal mode must omit the content marker');
    assert.deepEqual(stock.children, stockGroups.map((group) => (
      { id: group.id, title: group.title }
    )), 'normal mode must render the stock groups mapping');

    const subscribed = [];
    const activeReact = {
      useSyncExternalStore: (subscribe, getSnapshot, getServerSnapshot) => {
        subscribed.push([subscribe, getSnapshot, getServerSnapshot]);
        return getSnapshot();
      },
    };
    setEnv(MODE, makeBridge({
      subscribe: () => () => {},
      getVersion: () => 1,
      groupIds: () => ['b'],
    }));
    const active = runSection(activeReact, jsx, css)({ renderSlot: () => null, useGroups: useStockGroups });
    assert.equal(active[CONTENT_ATTRIBUTE], '', 'embedded mode must expose the content marker');
    assert.deepEqual(active.children, [{ id: 'b', title: 'B' }],
      'active mode must render only the allowed groups');
    assert.equal(subscribed.length, 1, 'GeneralSection must use one external store subscription');
    assert.equal(subscribed[0][1](), 1, 'snapshot must read the bridge version');
    assert.equal(subscribed[0][2], subscribed[0][1], 'server snapshot must reuse getVersion');
  } finally {
    clearEnv();
  }

  // ── ⑤ 六个 group 运行时：激活模式逐 id、普通模式单次 stock ───────────────
  const groupStart = patched.indexOf('function GeneralGroup');
  const groupTail = ',{},{only:id}))}';
  const groupEnd = patched.indexOf(groupTail, groupStart) + groupTail.length;
  assert.equal(groupStart > 0 && groupEnd > groupStart, true, 'patched GeneralGroup source must be extractable');
  const groupSource = patched.slice(groupStart, groupEnd);

  try {
    const runGroup = (renderSlot) => new Function('renderSlot',
      `${HELPER_BODY}${groupSource}return GeneralGroup;`)(renderSlot);

    setEnv(undefined, undefined);
    const stockCalls = [];
    runGroup(() => { throw new Error('the outer slot must stay unused'); })({
      renderSlot: (...args) => { stockCalls.push(args); return 'stock'; },
    });
    assert.deepEqual(stockCalls, [[FIXTURE_SLOTS.GeneralGroup, {}]],
      'normal mode must keep the stock single renderSlot call');

    setEnv(MODE, makeBridge({
      itemIds: (slot) => (slot === FIXTURE_SLOTS.GeneralGroup ? ['one', 'two'] : []),
    }));
    const itemCalls = [];
    const renderSlot = (...args) => { itemCalls.push(args); return args[2].only; };
    const rendered = runGroup(renderSlot)({ renderSlot });
    assert.deepEqual(itemCalls, [
      [FIXTURE_SLOTS.GeneralGroup, {}, { only: 'one' }],
      [FIXTURE_SLOTS.GeneralGroup, {}, { only: 'two' }],
    ], 'active mode must call the original slot once per bridge item id');
    assert.deepEqual(rendered, ['one', 'two'], 'active mode must return the per-id slot nodes');

    setEnv(MODE, makeBridge({ itemIds: () => [] }));
    const emptyCalls = [];
    assert.deepEqual(runGroup((...args) => { emptyCalls.push(args); return null; })({ renderSlot: () => null }), [],
      'an empty item list must render nothing');
    assert.equal(emptyCalls.length, 0, 'an empty item list must not call the slot');
  } finally {
    clearEnv();
  }

  // ── ⑥ 钉住的树在场时只读核对（dist 被 gitignore，缺失即跳过）──────────────
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, nativePluginGeneralExtensionsFile);
    if (!existsSync(pinned)) {
      console.log('pinned general extensions: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      const pinnedPatched = nativePluginGeneralExtensionsSource(source);
      for (const marker of [HELPER_MARKER, SECTION_MARKER, ...GROUP_NAMES.map(groupMarker)]) {
        assert.equal(pinnedPatched.split(marker).length - 1, 1,
          `pinned general extensions: ${marker} must appear once`);
      }
      assert.equal(nativePluginGeneralExtensionsSource(pinnedPatched), pinnedPatched,
        'pinned transform must be idempotent');
      console.log('pinned general extensions: anchors unique and transform idempotent');
    }
  }

  console.log('self-test: filtered stock groups + per-id stock slots + stable normal store passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    console.error('usage: node tools/lib/native-plugin-general-extensions.mjs --self-test');
    process.exitCode = 2;
  }
}
