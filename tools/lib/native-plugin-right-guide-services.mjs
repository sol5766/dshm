import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 「未改动的真实 Better Sidebar」右栏 guide「更多」菜单兼容：在两个共享服务里做
 * 作用域内的前置交接（prehandoff）。
 *
 * 为什么落在服务层：真实 Better Sidebar 菜单不走 stock entry-customization，而是直接
 * 调用两个共享服务 ——
 *   · 「浏览插件」→ `@deepseek-ai/dsh-client-ui-plugin-manager` 的 `openList()`；
 *   · 「创建插件」→ `@deepseek-ai/dsh-client-ui-workspace` 的 `startSession(workspaceId,options)`。
 * 于是在两处钉住的编译产物函数**入口**各插一枚窄钩子：
 *   · 仅当 `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === "right-guide-more"`；
 *   · `openList`：把 `("browse-plugins","")` 交给既有 `__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__`；
 *   · `startSession`：仅当 `workspaceId === void 0`、`options.agentPreset === "cordis"`、
 *     `options.whenDraftExists === "append"`、`options.prompt` 是 1..4096 长度的非空白字符串时，
 *     把 `("create-plugin", options.prompt)` 交给同一个全局钩子（原始 prompt 原样透传）；
 *   · 只有钩子**严格返回 true** 才提前 `return`；false / 缺失 / 非 true / 抛错一律原样落到
 *     原函数体；其它 mode 一个字节都不动。
 *
 * 「只有真实菜单被伴随插件（`dshm-native-plugin-surface`）见过打开后守卫才生效」由伴随侧
 * 自己负责：它的 `__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__` 在 `seenOpen` 前恒返回 false。
 * 本文件只在 mode 精确匹配时把动作递过去，不额外放行。
 *
 * 锚点逐字来自已核实的编译产物；锚点不唯一/不存在即 fail-loud，绝不猜。每处插入点各带
 * 唯一 MARKER，MARKER 在即视为已打（幂等，重跑安全）。
 *
 * 自检：`node tools/lib/native-plugin-right-guide-services.mjs --self-test`（只做内存变异，不写文件）。
 */

const BT = String.fromCharCode(96); // 编译产物里的模板字符串定界符

const OPEN_LIST_MARKER = '/* DSHM_NATIVE_PLUGIN_RIGHT_GUIDE_OPEN_LIST_HOOK */';
const START_SESSION_MARKER = '/* DSHM_NATIVE_PLUGIN_RIGHT_GUIDE_START_SESSION_HOOK */';

export const nativePluginRightGuideServicesFiles = Object.freeze({
  pluginManager: 'node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/lib/client.js',
  workspace: 'node_modules/@deepseek-ai/dsh-client-ui-workspace/lib/client.js',
});

// ① plugin-manager 的 `openList`：锚点取其完整函数体，保证唯一；补丁只落在 `()=>{` 之后。
const OPEN_LIST_BODY = `ctx.layout.selectPanel(PANEL_ID);instance.actions.setTab(${BT}installed${BT});`
  + `instance.actions.setView({kind:${BT}list${BT}})`;
const OPEN_LIST_HEAD = 'const openList=()=>{';
const OPEN_LIST_ANCHOR = OPEN_LIST_HEAD + OPEN_LIST_BODY + '}';

// ② workspace 的 `startSession`：锚点取函数头到首条解构语句；补丁只落在 `{` 之后。
const START_SESSION_BODY = 'const{agentPreset,...draft}=options??{};';
const START_SESSION_HEAD = 'startSession(workspaceId,options){';
const START_SESSION_ANCHOR = START_SESSION_HEAD + START_SESSION_BODY;

// ① 浏览插件：mode 精确 `right-guide-more` 才交接，动作固定为 ("browse-plugins","")。
const OPEN_LIST_HOOK = 'if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="right-guide-more"'
  + '&&typeof globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__==="function"){'
  + 'try{if(globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__("browse-plugins","")===true)return}catch(_dshm){}'
  + '}';

// ② 创建插件：mode + 精确的 createPlugin 形状（undefined workspaceId / cordis / append /
//    非空白 prompt 且 ≤4096）全部满足才交接，原始 prompt 原样透传。
const START_SESSION_HOOK = 'if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="right-guide-more"'
  + '&&workspaceId===void 0&&options&&typeof options==="object"'
  + '&&options.agentPreset==="cordis"&&options.whenDraftExists==="append"'
  + '&&typeof options.prompt==="string"&&options.prompt.length>0&&options.prompt.length<=4096'
  + '&&options.prompt.trim().length>0'
  + '&&typeof globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__==="function"){'
  + 'try{if(globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__("create-plugin",options.prompt)===true)return}catch(_dshm){}'
  + '}';

function patchOnce(source, marker, anchor, replacement, label) {
  if (source.includes(marker)) return source;
  const hits = source.split(anchor).length - 1;
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin right-guide ${label} anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(anchor, () => replacement);
}

export function nativePluginRightGuidePluginManagerSource(source) {
  return patchOnce(
    source,
    OPEN_LIST_MARKER,
    OPEN_LIST_ANCHOR,
    OPEN_LIST_HEAD + OPEN_LIST_MARKER + OPEN_LIST_HOOK + OPEN_LIST_BODY + '}',
    'openList',
  );
}

export function nativePluginRightGuideWorkspaceSource(source) {
  return patchOnce(
    source,
    START_SESSION_MARKER,
    START_SESSION_ANCHOR,
    START_SESSION_HEAD + START_SESSION_MARKER + START_SESSION_HOOK + START_SESSION_BODY,
    'startSession',
  );
}

export function patchNativePluginRightGuideServices(stage, log = () => {}) {
  const targets = [
    {
      file: join(stage, nativePluginRightGuideServicesFiles.pluginManager),
      transform: nativePluginRightGuidePluginManagerSource,
      label: 'plugin-manager openList',
      applied: '[pack-core] Native plugin right-guide hook: plugin-manager openList',
    },
    {
      file: join(stage, nativePluginRightGuideServicesFiles.workspace),
      transform: nativePluginRightGuideWorkspaceSource,
      label: 'workspace startSession',
      applied: '[pack-core] Native plugin right-guide hook: workspace startSession',
    },
  ];
  let changed = false;
  for (const target of targets) {
    if (!existsSync(target.file)) {
      throw new Error(`[pack-core] Native plugin right-guide ${target.label}: missing ${target.file}`);
    }
    const source = readFileSync(target.file, 'utf8');
    const patched = target.transform(source);
    if (patched === source) continue;
    writeFileSync(target.file, patched, 'utf8');
    log(target.applied);
    changed = true;
  }
  return changed;
}

function selfTest() {
  // ── ① openList：变异 + 原锚点保留 + 幂等 + fail-loud ──────────────────────
  const openFixture = `const other=1;${OPEN_LIST_ANCHOR},next=2;`;
  const openOnce = nativePluginRightGuidePluginManagerSource(openFixture);
  assert.notEqual(openOnce, openFixture, 'openList anchor must be rewritten');
  assert.ok(openOnce.includes(OPEN_LIST_MARKER), 'openList marker must be present');
  assert.ok(openOnce.includes(OPEN_LIST_BODY), 'openList body must stay byte-identical');
  assert.ok(openOnce.includes(OPEN_LIST_HEAD + OPEN_LIST_MARKER + OPEN_LIST_HOOK), 'openList hook must sit at the beginning');
  assert.equal(nativePluginRightGuidePluginManagerSource(openOnce), openOnce, 'openList patch must be idempotent');
  assert.throws(
    () => nativePluginRightGuidePluginManagerSource(openFixture.replace('selectPanel(PANEL_ID)', 'selectPanel(OTHER_ID)')),
    /hits=0/, 'changed openList anchor must fail loud',
  );
  assert.throws(
    () => nativePluginRightGuidePluginManagerSource(openFixture + openFixture),
    /hits=2/, 'duplicate openList anchor must fail loud',
  );

  // ── ② startSession：变异 + 原锚点保留 + 幂等 + fail-loud ──────────────────
  const startFixture = `const other=1;${START_SESSION_ANCHOR}more();`;
  const startOnce = nativePluginRightGuideWorkspaceSource(startFixture);
  assert.notEqual(startOnce, startFixture, 'startSession anchor must be rewritten');
  assert.ok(startOnce.includes(START_SESSION_MARKER), 'startSession marker must be present');
  assert.ok(startOnce.includes(START_SESSION_BODY), 'startSession body must stay byte-identical');
  assert.ok(startOnce.includes(START_SESSION_HEAD + START_SESSION_MARKER + START_SESSION_HOOK), 'startSession hook must sit at the beginning');
  assert.equal(nativePluginRightGuideWorkspaceSource(startOnce), startOnce, 'startSession patch must be idempotent');
  assert.throws(
    () => nativePluginRightGuideWorkspaceSource(startFixture.replace('options??{}', 'options||{}')),
    /hits=0/, 'changed startSession anchor must fail loud',
  );
  assert.throws(
    () => nativePluginRightGuideWorkspaceSource(startFixture + startFixture),
    /hits=2/, 'duplicate startSession anchor must fail loud',
  );

  // ── 行为夹具（只执行钩子 + 原函数体，不加载真实产物）──────────────────────
  const openFactory = new Function('ctx', 'instance', 'PANEL_ID',
    `return ()=>{${OPEN_LIST_HOOK}${OPEN_LIST_BODY};};`);
  const makeOpen = () => {
    const calls = { selectPanel: 0, setTab: 0, setView: 0 };
    const ctx = { layout: { selectPanel() { calls.selectPanel += 1; } } };
    const instance = { actions: { setTab() { calls.setTab += 1; }, setView() { calls.setView += 1; } } };
    return { calls, run: openFactory(ctx, instance, 'plugin-manager') };
  };

  const startFactory = new Function('workspaceId', 'options', 'sink',
    `return function(){${START_SESSION_HOOK}${START_SESSION_BODY}sink.ran+=1;};`);
  const makeStart = () => {
    const sink = { ran: 0 };
    return { sink, run: (workspaceId, options) => startFactory(workspaceId, options, sink)() };
  };
  const validCreate = (prompt) => ({ agentPreset: 'cordis', whenDraftExists: 'append', prompt });

  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedAction = globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__;
  try {
    // openList：handled / denied / throw / 非 true / 缺失 / 其它 mode。
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'right-guide-more';
    let seen = null;
    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = (action, prompt) => { seen = [action, prompt]; return true; };
    let probe = makeOpen();
    probe.run();
    assert.equal(probe.calls.selectPanel, 0, 'handled browse must skip selectPanel');
    assert.deepEqual(seen, ['browse-plugins', ''], 'browse action must receive ("browse-plugins","")');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => false;
    probe = makeOpen();
    probe.run();
    assert.equal(probe.calls.selectPanel, 1, 'denied browse must fall back');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => { throw new Error('denied'); };
    probe = makeOpen();
    probe.run();
    assert.equal(probe.calls.selectPanel, 1, 'throwing browse hook must fall back');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => 1;
    probe = makeOpen();
    probe.run();
    assert.equal(probe.calls.selectPanel, 1, 'truthy-but-not-true must fall back');

    delete globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__;
    probe = makeOpen();
    probe.run();
    assert.equal(probe.calls.selectPanel, 1, 'missing hook must fall back');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => true;
    for (const mode of ['sidebar-more', 'right-dock', 'settings', undefined]) {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
      probe = makeOpen();
      probe.run();
      assert.equal(probe.calls.selectPanel, 1, `mode ${String(mode)} must keep the original openList path`);
    }

    // startSession：handled + 原始 prompt 透传。
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'right-guide-more';
    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = (action, prompt) => { seen = [action, prompt]; return true; };
    let create = makeStart();
    create.run(void 0, validCreate('  make me a plugin  '));
    assert.equal(create.sink.ran, 0, 'handled create must skip startSession');
    assert.deepEqual(seen, ['create-plugin', '  make me a plugin  '], 'create action must receive the raw prompt');

    // 边界：4096 接受、4097 拒绝。
    create = makeStart();
    create.run(void 0, validCreate('x'.repeat(4096)));
    assert.equal(create.sink.ran, 0, 'prompt of exactly 4096 must be handled');
    create = makeStart();
    create.run(void 0, validCreate('x'.repeat(4097)));
    assert.equal(create.sink.ran, 1, 'prompt beyond 4096 must fall back');

    // 每个门都必须单独生效：false/throw/non-true/missing + 形状不匹配 + 其它 mode。
    for (const action of [() => false, () => { throw new Error('denied'); }, () => 1]) {
      globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = action;
      create = makeStart();
      create.run(void 0, validCreate('hello'));
      assert.equal(create.sink.ran, 1, 'non-true create hook must fall back');
    }
    delete globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__;
    create = makeStart();
    create.run(void 0, validCreate('hello'));
    assert.equal(create.sink.ran, 1, 'missing create hook must fall back');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => true;
    const shapes = [
      ['defined workspaceId', 'ws-1', validCreate('hello')],
      ['other preset', void 0, { agentPreset: 'default', whenDraftExists: 'append', prompt: 'hello' }],
      ['other whenDraftExists', void 0, { agentPreset: 'cordis', whenDraftExists: 'replace', prompt: 'hello' }],
      ['empty prompt', void 0, validCreate('')],
      ['blank prompt', void 0, validCreate('   ')],
      ['non-string prompt', void 0, { agentPreset: 'cordis', whenDraftExists: 'append', prompt: 7 }],
      ['null options', void 0, null],
      ['missing options', void 0, undefined],
    ];
    for (const [label, workspaceId, options] of shapes) {
      create = makeStart();
      create.run(workspaceId, options);
      assert.equal(create.sink.ran, 1, `${label} must fall back`);
    }

    for (const mode of ['sidebar-more', 'right-dock', 'settings', undefined]) {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
      create = makeStart();
      create.run(void 0, validCreate('hello'));
      assert.equal(create.sink.ran, 1, `mode ${String(mode)} must keep the original startSession path`);
    }
  } finally {
    if (savedMode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = savedMode;
    if (savedAction === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = savedAction;
  }

  console.log('self-test: 2 transforms + mutation/fail-loud + fallback + original-anchor checks passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly && process.argv.includes('--self-test')) selfTest();
