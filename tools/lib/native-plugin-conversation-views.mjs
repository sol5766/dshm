import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生会话视图面（mode `conversation-views`）：只改**一**份钉住的编译产物
 * `@deepseek-ai/dsh-client-ui-conversation/lib/client.js`，两处窄锚点：
 *
 *   ① `ConversationSessionHeader` 里，`active` 与 `ancestry` 之间挂一枚**无条件**
 *      `(0,react.useEffect)`：hook 调用本身不受模式影响（Rules of Hooks），模式门只在
 *      回调内部；mode 为 `conversation-views` 或 `trajectory-node`（轨迹族要先让页面切到
 *      同一条原版轨迹视图）且全局钩子是函数时，才把
 *      `(sessionId, tabs, active?.id ?? "", selectView)` 交给
 *      `globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__`，并把它的返回值当作 cleanup
 *      原样返回；抛错被吞掉，绝不打断上游渲染。依赖数组与模式无关且稳定：
 *      `[sessionId, tabs, active?.id, selectView]`。其它 mode 的回调是空操作。
 *
 *   ② 视图容器的 `viewArea` 上，仅 mode 为 `conversation-views` 时输出
 *      `data-dshm-conversation-view=<viewId>`；`viewId` 未定义或其它 mode 时为
 *      `void 0`（React 不落属性）。视图内容本身（`children:viewId!==void 0&&renderSlot(...)`）
 *      逐字节保持上游原样。
 *
 * 锚点逐字来自已核实的编译产物；每个插入点各自一枚 MARKER，MARKER 在即视为已打
 * （幂等，重跑安全）；锚点命中数不是 1、或 header 锚点不在 `ConversationSessionHeader`
 * 里，立即 fail-loud，绝不猜。
 *
 * 自检：`node tools/lib/native-plugin-conversation-views.mjs --self-test`
 *       （只做内存变异与钩子执行，不写文件；钉住的树在场时只读核对）
 */

const MODE = '"conversation-views"';
/**
 * 轨迹族（wave5）：轨迹是原版的一个**会话视图**（`view.id === "trajectory"`），原生轨迹
 * 视图打开时必须先把页面切到同一个视图，轨迹行才会真的出现、才谈得上按行投影。
 * 因此同一个 header 钩子对 `trajectory-node` 也放行；两族的全局钩子互斥（模式唯一），
 * 由宿主各自安装，行为不串。
 */
const TRAJECTORY_MODE = '"trajectory-node"';
const MODE_GATE = `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!==${MODE}`
  + `&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!==${TRAJECTORY_MODE}`;

const HEADER_MARKER = '/* DSHM_NATIVE_PLUGIN_CONVERSATION_VIEWS_HEADER_HOOK */';
const VIEW_MARKER = '/* DSHM_NATIVE_PLUGIN_CONVERSATION_VIEWS_VIEW_ATTR */';

export const nativePluginConversationViewsFile =
  'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js';

// ① 头锚点：`active` 与 `ancestry` 必须首尾相接，插入点天然唯一。
const HEADER_ANCHOR = 'const active=resolveActiveView(tabs,useStore(s=>s.view));'
  + 'const ancestry=useSessions(s=>deriveAncestry(s,sessionId),equalBreadcrumbs);';

const HEADER_HOOK = '(0,react.useEffect)(()=>{'
  + `if(${MODE_GATE}`
  + '||typeof globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__!=="function")return;'
  + 'try{return globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__(sessionId,tabs,active?.id??"",selectView)}catch(_dshm){}}'
  + ',[sessionId,tabs,active?.id,selectView]);';

const HEADER_PATCHED = 'const active=resolveActiveView(tabs,useStore(s=>s.view));'
  + HEADER_MARKER + HEADER_HOOK
  + 'const ancestry=useSessions(s=>deriveAncestry(s,sessionId),equalBreadcrumbs);';

// ② 视图容器锚点：`viewArea` + 紧随其后的 stock 条件渲染，命中即视图根。
const VIEW_ANCHOR = 'className:ConversationRoot_module_css_default.viewArea,'
  + 'children:viewId!==void 0&&renderSlot(';

const VIEW_ATTR_EXPR = `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===${MODE}`
  + '&&viewId!==void 0?viewId:void 0';
const VIEW_ATTR = `"data-dshm-conversation-view":${VIEW_ATTR_EXPR},`;
const VIEW_PATCHED = 'className:ConversationRoot_module_css_default.viewArea,'
  + VIEW_MARKER + VIEW_ATTR
  + 'children:viewId!==void 0&&renderSlot(';

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

/** 锚点所在的最近一个 `function Name(`；用于证明 header 锚点确实在会话头组件里。 */
function enclosingFunction(source, index) {
  const pattern = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  const before = source.slice(0, index);
  let match;
  let name = null;
  while ((match = pattern.exec(before)) !== null) name = match[1];
  return name;
}

function patchOnce(source, marker, anchor, replacement, label, owner) {
  if (source.includes(marker)) return source;
  const hits = countHits(source, anchor);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin conversation-views ${label} anchor changed: hits=${hits}, expected 1`);
  }
  if (owner) {
    const at = source.indexOf(anchor);
    const actual = enclosingFunction(source, at);
    if (actual !== owner) {
      throw new Error(`[pack-core] Native plugin conversation-views ${label} anchor is not inside ${owner} (owner=${actual ?? 'none'})`);
    }
  }
  return source.replace(anchor, () => replacement);
}

export function nativePluginConversationViewsHeaderSource(source) {
  return patchOnce(
    source,
    HEADER_MARKER,
    HEADER_ANCHOR,
    HEADER_PATCHED,
    'header hook',
    'ConversationSessionHeader',
  );
}

export function nativePluginConversationViewsViewSource(source) {
  return patchOnce(source, VIEW_MARKER, VIEW_ANCHOR, VIEW_PATCHED, 'view attribute');
}

export function nativePluginConversationViewsSource(source) {
  return nativePluginConversationViewsViewSource(nativePluginConversationViewsHeaderSource(source));
}

export function patchNativePluginConversationViews(stage, log = () => {}) {
  const file = join(stage, nativePluginConversationViewsFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin conversation-views: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginConversationViewsSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin conversation-views hook: header effect + view attribute');
  return true;
}

function selfTest() {
  const headerFixture = 'function ConversationSessionHeader({tabs,sessionId,selectView}){'
    + HEADER_ANCHOR
    + 'return null}';
  const viewFixture = 'function ConversationView({viewId}){return(0,jsx_runtime.jsx)(Div,{'
    + VIEW_ANCHOR + 'someSlot,{})})}';

  // ── ① header：唯一锚点、进对组件、精确插入、幂等、fail-loud ──────────────
  const headerOnly = nativePluginConversationViewsHeaderSource(headerFixture);
  assert.notEqual(headerOnly, headerFixture, 'header anchor must be rewritten');
  assert.ok(headerOnly.includes(HEADER_MARKER), 'header marker must be present');
  assert.ok(headerOnly.includes(HEADER_HOOK), 'header hook must be the compiled useEffect call');
  assert.ok(
    headerOnly.includes('const active=resolveActiveView(tabs,useStore(s=>s.view));' + HEADER_MARKER + HEADER_HOOK
      + 'const ancestry=useSessions(s=>deriveAncestry(s,sessionId),equalBreadcrumbs);'),
    'header hook must sit after active and before ancestry',
  );
  assert.ok(HEADER_HOOK.startsWith('(0,react.useEffect)(()=>{'), 'hook must be unconditional');
  assert.ok(HEADER_HOOK.includes('if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!=='), 'mode gate must be inside the callback');
  assert.ok(HEADER_HOOK.endsWith(',[sessionId,tabs,active?.id,selectView]);'), 'deps must be mode-independent and stable');
  assert.equal(nativePluginConversationViewsHeaderSource(headerOnly), headerOnly, 'header patch must be idempotent');
  assert.throws(
    () => nativePluginConversationViewsHeaderSource(headerFixture.replace('resolveActiveView(tabs', 'resolveActiveView(other')),
    /hits=0/, 'changed header anchor must fail loud',
  );
  assert.throws(
    () => nativePluginConversationViewsHeaderSource(headerFixture + headerFixture),
    /hits=2/, 'duplicate header anchor must fail loud',
  );
  assert.throws(
    () => nativePluginConversationViewsHeaderSource(headerFixture.replace('ConversationSessionHeader', 'OtherComponent')),
    /not inside ConversationSessionHeader/, 'header anchor outside ConversationSessionHeader must fail loud',
  );

  // ── ② view：属性只出现一次，stock children 逐字节保留 ────────────────────
  const viewOnly = nativePluginConversationViewsViewSource(viewFixture);
  assert.notEqual(viewOnly, viewFixture, 'view anchor must be rewritten');
  assert.ok(viewOnly.includes(VIEW_MARKER), 'view marker must be present');
  assert.equal(viewOnly.split('data-dshm-conversation-view').length - 1, 1, 'view attribute must appear exactly once');
  assert.ok(viewOnly.includes(VIEW_MARKER + VIEW_ATTR + 'children:viewId!==void 0&&renderSlot('),
    'stock children must stay byte-identical after the attribute');
  assert.equal(nativePluginConversationViewsViewSource(viewOnly), viewOnly, 'view patch must be idempotent');
  assert.throws(
    () => nativePluginConversationViewsViewSource(viewFixture.replace('viewId!==void 0&&renderSlot(', 'viewId!==void 0&&otherSlot(')),
    /hits=0/, 'changed view anchor must fail loud',
  );
  assert.throws(
    () => nativePluginConversationViewsViewSource(viewFixture + viewFixture),
    /hits=2/, 'duplicate view anchor must fail loud',
  );
  const combined = nativePluginConversationViewsSource(headerFixture + viewFixture);
  assert.ok(combined.includes(HEADER_MARKER) && combined.includes(VIEW_MARKER), 'both markers must apply to one source');
  assert.equal(nativePluginConversationViewsSource(combined), combined, 'combined transform must be idempotent');

  // ── ③ 运行时：属性只在 conversation-views 且有 viewId 时落值 ─────────────
  const attrExpr = new Function('viewId', `return (${VIEW_ATTR_EXPR});`);
  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedViews = globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__;
  try {
    for (const [mode, viewId, expected] of [
      ['conversation-views', 'view-1', 'view-1'],
      ['conversation-views', undefined, undefined],
      ['settings', 'view-1', undefined],
      [undefined, 'view-1', undefined],
    ]) {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
      assert.equal(attrExpr(viewId), expected, `data attribute under mode ${String(mode)} / viewId ${String(viewId)}`);
    }

    // useEffect 钩子：deps 稳定，模式门只在回调内，cleanup 原样返回。
    const headerFactory = new Function('react', 'sessionId', 'tabs', 'active', 'selectView',
      `return()=>{${HEADER_HOOK}};`);
    let captured = null;
    const react = {
      useEffect(callback, deps) {
        captured = { callback, deps };
        return 'effect-result';
      },
    };
    const selectView = () => {};
    const tabs = [{ id: 'view-0' }, { id: 'view-1' }];
    const cleanup = () => {};

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'conversation-views';
    let seen = null;
    let effect = headerFactory(react, 'session-1', tabs, { id: 'view-1' }, selectView);
    effect();
    assert.ok(captured, 'effect must be registered');
    assert.deepEqual(captured.deps, ['session-1', tabs, 'view-1', selectView], 'deps must be stable and mode-independent');
    globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__ = (...args) => { seen = args; return cleanup; };
    assert.equal(captured.callback(), cleanup, 'hook cleanup must be returned');
    assert.deepEqual(seen, ['session-1', tabs, 'view-1', selectView], 'hook must receive (sessionId,tabs,active?.id,selectView)');

    // 轨迹族同样放行：原生轨迹视图要先让页面切到同一条视图，钩子必须跑。
    seen = null;
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'trajectory-node';
    captured = null;
    headerFactory(react, 'session-1', tabs, { id: 'view-1' }, selectView)();
    assert.equal(captured.callback(), cleanup, 'trajectory-node must also expose the cleanup');
    assert.deepEqual(seen, ['session-1', tabs, 'view-1', selectView],
      'trajectory-node must receive the same view-switcher contract');

    captured = null;
    effect = headerFactory(react, 'session-1', tabs, undefined, selectView);
    effect();
    assert.deepEqual(captured.deps, ['session-1', tabs, undefined, selectView], 'deps must follow active?.id when active is absent');
    globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__ = (...args) => { seen = args; return cleanup; };
    seen = null;
    captured.callback();
    assert.deepEqual(seen, ['session-1', tabs, '', selectView], 'missing active must pass an empty view id');

    // 其它 mode / 缺失钩子 / 抛错：回调都是空操作，且不向外抛。
    for (const mode of ['settings', 'assistant-actions', undefined]) {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
      globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__ = () => { throw new Error('must not run'); };
      captured = null;
      headerFactory(react, 'session-1', tabs, { id: 'view-1' }, selectView)();
      assert.equal(captured.callback(), undefined, `mode ${String(mode)} must be a no-op`);
    }
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'conversation-views';
    delete globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__;
    captured = null;
    headerFactory(react, 'session-1', tabs, { id: 'view-1' }, selectView)();
    assert.equal(captured.callback(), undefined, 'missing hook must be a no-op');
    globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__ = () => { throw new Error('boom'); };
    captured = null;
    headerFactory(react, 'session-1', tabs, { id: 'view-1' }, selectView)();
    assert.equal(captured.callback(), undefined, 'throwing hook must be swallowed');
  } finally {
    if (savedMode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = savedMode;
    if (savedViews === undefined) delete globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__;
    else globalThis.__DSHM_NATIVE_CONVERSATION_VIEWS__ = savedViews;
  }

  // ── ④ 钉住的树在场时只读核对锚点（不落盘；缺失即跳过）────────────────────
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, nativePluginConversationViewsFile);
    if (!existsSync(pinned)) {
      console.log('pinned conversation-views: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      const patched = nativePluginConversationViewsSource(source);
      assert.ok(patched.includes(HEADER_MARKER), 'pinned header hook must apply');
      assert.ok(patched.includes(VIEW_MARKER), 'pinned view attribute must apply');
      assert.equal(nativePluginConversationViewsSource(patched), patched, 'pinned transform must be idempotent');
      console.log('pinned conversation-views: anchors unique and transform OK');
    }
  }

  console.log('self-test: header + view transforms, fail-loud, idempotence, runtime gate, cleanup passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly && process.argv.includes('--self-test')) selfTest();
