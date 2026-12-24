import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生 hero 选项面（mode `hero-options`）：只改**一**份钉住的编译产物
 * `@deepseek-ai/dsh-client-ui-conversation/lib/client.js`，**唯一一处**窄锚点：
 *
 *   `ConversationContent` 的 hero 容器 props 上，在 `className` 与 `children` 之间
 *   插入 `"data-dshm-native-hero-options"`。取值表达式**只读全局**：
 *   `hero && globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === `hero-options``
 *   `&& sessionId === globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`
 *   `? sessionId : void 0`。任一条件不满足即 `void 0`（React 不落属性），
 *   正常模式、非 hero 输入、错会话都与 stock 逐字一致；`children` 的
 *   `renderSlot(`conversation.hero.options`,{})` 逐字节保留。
 *
 * 锚点逐字来自已核实的编译产物；MARKER 在即视为已打（幂等，重跑安全）；
 * `function ConversationContent(props){` 与锚点都必须**唯一**，且锚点必须落在
 * `ConversationContent` 内，否则立即 fail-loud，绝不猜。
 *
 * 自检：`node tools/lib/native-plugin-hero-options.mjs --self-test`
 *       （只做内存变异与表达式执行，不写文件；钉住的树在场时只读核对）
 */

const BT = String.fromCharCode(96); // 编译产物里的模板字符串定界符
const q = (value) => BT + value + BT;

const MODE = q('hero-options');

const HERO_MARKER = '/* DSHM_NATIVE_PLUGIN_HERO_OPTIONS_ATTR */';

export const nativePluginHeroOptionsFile =
  'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js';

// 唯一函数签名：证明插入点确实在 ConversationContent 里。
const FUNCTION_ANCHOR = 'function ConversationContent(props){';

// 唯一锚点：`className` 与 `children` 必须首尾相接，插入点天然唯一。
const ANCHOR = 'className:ConversationRoot_module_css_default.heroOptions,'
  + 'children:renderSlot(' + q('conversation.hero.options') + ',{})';

const ATTR_KEY = '"data-dshm-native-hero-options"';
const ATTR_EXPR = 'hero'
  + '&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===' + MODE
  + '&&sessionId===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'
  + '?sessionId:void 0';
const ATTR = ATTR_KEY + ':' + ATTR_EXPR;

const PATCHED = 'className:ConversationRoot_module_css_default.heroOptions,'
  + HERO_MARKER + ATTR + ','
  + 'children:renderSlot(' + q('conversation.hero.options') + ',{})';

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

/** 锚点所在的最近一个 `function Name(`；用于证明插入点确实在 ConversationContent 里。 */
function enclosingFunction(source, index) {
  const pattern = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  const before = source.slice(0, index);
  let match;
  let name = null;
  while ((match = pattern.exec(before)) !== null) name = match[1];
  return name;
}

export function nativePluginHeroOptionsSource(source) {
  if (source.includes(HERO_MARKER)) return source;

  const functionHits = countHits(source, FUNCTION_ANCHOR);
  if (functionHits !== 1) {
    throw new Error(`[pack-core] Native plugin hero-options function anchor changed: hits=${functionHits}, expected 1`);
  }

  const hits = countHits(source, ANCHOR);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin hero-options anchor changed: hits=${hits}, expected 1`);
  }

  const owner = enclosingFunction(source, source.indexOf(ANCHOR));
  if (owner !== 'ConversationContent') {
    throw new Error(`[pack-core] Native plugin hero-options anchor is not inside ConversationContent (owner=${owner ?? 'none'})`);
  }

  return source.replace(ANCHOR, () => PATCHED);
}

export function patchNativePluginHeroOptions(stage, log = () => {}) {
  const file = join(stage, nativePluginHeroOptionsFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin hero-options: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginHeroOptionsSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin hero-options hook: data attribute gated by mode + session');
  return true;
}

function selfTest() {
  const fixture = 'function ConversationContent(props){'
    + `const hero=props.hero;const sessionId=props.sessionId;const Div=null;`
    + 'return(0,jsx_runtime.jsx)(Div,{'
    + ANCHOR
    + '})}';

  // ── ① 唯一锚点、进对组件、精确插入、stock children 逐字保留、幂等 ─────────
  const patched = nativePluginHeroOptionsSource(fixture);
  assert.notEqual(patched, fixture, 'hero anchor must be rewritten');
  assert.equal(patched.split(HERO_MARKER).length - 1, 1, 'hero marker must appear exactly once');
  assert.ok(patched.includes('className:ConversationRoot_module_css_default.heroOptions,'
    + HERO_MARKER + ATTR + ',children:renderSlot(' + q('conversation.hero.options') + ',{})'),
  'attribute must sit between className and the stock children');
  assert.ok(patched.includes('children:renderSlot(' + q('conversation.hero.options') + ',{})'),
    'stock hero slot must stay byte-identical');
  assert.equal(patched.split('data-dshm-native-hero-options').length - 1, 1,
    'hero attribute must appear exactly once');
  assert.equal(nativePluginHeroOptionsSource(patched), patched, 'hero patch must be idempotent');

  // ── ② fail-loud：锚点/函数缺失、重复、owner 不符、部分失败 ────────────────
  // 锚点变形 → hits=0。
  assert.throws(
    () => nativePluginHeroOptionsSource(fixture.replace('heroOptions', 'otherOptions')),
    /anchor changed: hits=0/, 'changed hero anchor must fail loud',
  );
  // 函数唯一、锚点重复 → hits=2。
  assert.throws(
    () => nativePluginHeroOptionsSource('function ConversationContent(props){' + ANCHOR + ANCHOR + '}'),
    /anchor changed: hits=2/, 'duplicate hero anchor must fail loud',
  );
  // 锚点唯一、函数重复 → function anchor changed hits=2。
  assert.throws(
    () => nativePluginHeroOptionsSource('function ConversationContent(props){return null}' + fixture),
    /function anchor changed: hits=2/, 'duplicate ConversationContent must fail loud',
  );
  // 函数唯一，但锚点落在别的函数里 → 不猜，直接 die。
  const ownerMismatch = 'function ConversationContent(props){return null}'
    + 'function OtherContent(props){' + ANCHOR + '}';
  assert.throws(
    () => nativePluginHeroOptionsSource(ownerMismatch),
    /not inside ConversationContent/, 'hero anchor outside ConversationContent must fail loud',
  );
  // 部分失败：owner 不符时整棵 transform 抛错，绝不返回半成品。
  assert.throws(
    () => nativePluginHeroOptionsSource(ownerMismatch),
    /not inside ConversationContent/, 'partial failure must abort the whole transform',
  );

  // ── ③ 运行时门：正常 / 错会话 / 正确 / 非 hero 各自精确 ───────────────────
  const attrExpr = new Function('hero', 'sessionId', `return (${ATTR_EXPR});`);
  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedSession = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
  try {
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'session-1';

    // 正常模式：其它 mode 一律 void 0。
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
    assert.equal(attrExpr(true, 'session-1'), undefined, 'normal mode must not emit the attribute');
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = undefined;
    assert.equal(attrExpr(true, 'session-1'), undefined, 'missing mode must not emit the attribute');

    // 错会话：mode 对但页面会话不等注入会话 → void 0。
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'hero-options';
    assert.equal(attrExpr(true, 'session-2'), undefined, 'wrong session must not emit the attribute');
    assert.equal(attrExpr(true, undefined), undefined, 'missing session must not emit the attribute');

    // 正确：mode 对、会话逐字相等、hero 为真 → 落注入会话 id。
    assert.equal(attrExpr(true, 'session-1'), 'session-1', 'correct mode + session must emit the id');
    assert.equal(attrExpr('hero-1', 'session-1'), 'session-1', 'any truthy hero must emit the id');

    // 非 hero：hero 假值 → void 0，即使 mode 与会话都对。
    assert.equal(attrExpr(false, 'session-1'), undefined, 'non-hero input must not emit the attribute');
    assert.equal(attrExpr(0, 'session-1'), undefined, 'falsy hero must not emit the attribute');
    assert.equal(attrExpr(undefined, 'session-1'), undefined, 'absent hero must not emit the attribute');
  } finally {
    if (savedMode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = savedMode;
    if (savedSession === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = savedSession;
  }

  // ── ④ 钉住的树在场时只读核对锚点（不落盘；缺失即跳过）────────────────────
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, nativePluginHeroOptionsFile);
    if (!existsSync(pinned)) {
      console.log('pinned hero-options: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      const once = nativePluginHeroOptionsSource(source);
      assert.ok(once.includes(HERO_MARKER), 'pinned hero attribute must apply');
      assert.equal(nativePluginHeroOptionsSource(once), once, 'pinned transform must be idempotent');
      console.log('pinned hero-options: anchors unique and transform OK');
    }
  }

  console.log('self-test: hero-options unique function + anchor, fail-loud, idempotence, mode/session/non-hero gate passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly && process.argv.includes('--self-test')) selfTest();
