import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生输入区扩展面（mode `composer-dock`）：只改**一**份钉住的编译产物
 * `@deepseek-ai/dsh-client-ui-conversation/lib/client.js`，两处窄锚点：
 *
 *   ① 在唯一的 `function ConversationContent(props){` 之前插入一枚轻量组件
 *      `DshmNativeComposerDock({sessionId,useSession,useInput,renderSlot})`。
 *      `useSession(s=>s)` 与 `useInput(s=>s)` **无条件**执行（Rules of Hooks），
 *      即使随后返回 `null` 也各执行一次；组件自身不看 `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__`。
 *
 *   ② 注册 `ConversationContent` 的实参位置 `},ConversationContent);const
 *      registerConversationSession=` 处改为条件表达式：只有
 *      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="composer-dock"` 才选
 *      `DshmNativeComposerDock`，其它任何情况都直接返回 stock `ConversationContent`。
 *
 * 组件只在下列条件**同时**成立时才渲染：
 *   - `sessionId` 是非空字符串；
 *   - `sessionId` 与 `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__` 逐字相等；
 *   - `useSession(s=>s)` 与 `useInput(s=>s)` 的返回值都不是 `void 0`（真值已就绪）。
 * 满足时原样调用 stock `renderSlot('conversation.input.dock',{session,input})`，
 * 包进 `<section data-dshm-native-composer-dock=sessionId>`；不复制宿主、不改状态、
 * 不构建旧 composer / 消息列表 / draft。元素工厂用 `react.createElement`：同一文件
 * 的上游副本已经使用 `(0,react.useEffect)`，`react` 在模块作用域内可用。
 *
 * 每个插入点各一枚 MARKER；MARKER 在即视为已打（幂等，重跑安全）。任一锚点命中数
 * 不是 1 立即 fail-loud，绝不猜。所有变换先在内存完成，任一步抛错都不会留下半补丁。
 *
 * 自检：`node tools/lib/native-plugin-composer-dock.mjs --self-test`
 *       （只做内存变异与小 VM 执行，不写文件）
 */

const COMPONENT_MARKER = '/* DSHM_NATIVE_COMPOSER_DOCK_VIEW */';
const REGISTRATION_MARKER = '/* DSHM_NATIVE_COMPOSER_DOCK_REGISTER */';

export const nativePluginComposerDockFile =
  'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js';

// ── ① ConversationContent 定义：唯一签名，组件插在它前面，函数体逐字节不动 ─────
const FUNCTION_ANCHOR = 'function ConversationContent(props){';

const COMPONENT_BODY = 'function DshmNativeComposerDock({sessionId,useSession,useInput,renderSlot}){'
  + 'const session=useSession(s=>s);'
  + 'const input=useInput(s=>s);'
  + 'if(typeof sessionId!=="string"||!sessionId'
  + '||sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'
  + '||session===void 0||input===void 0)return null;'
  + 'return(0,react.createElement)("section",{"data-dshm-native-composer-dock":sessionId},'
  + 'renderSlot("conversation.input.dock",{session,input}))'
  + '}';

const COMPONENT_PATCHED = COMPONENT_MARKER + COMPONENT_BODY + FUNCTION_ANCHOR;

// ── ② 注册实参：只在这一个位置做二选一，stock 收尾逐字保留 ──────────────────
const REGISTRATION_ANCHOR = '},ConversationContent);const registerConversationSession=';

const COMPONENT_SELECTOR = '(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__'
  + '==="composer-dock"?DshmNativeComposerDock:ConversationContent)';

const REGISTRATION_PATCHED = '},' + REGISTRATION_MARKER + COMPONENT_SELECTOR
  + ');const registerConversationSession=';

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

function patchOnce(source, marker, anchor, replacement, label) {
  if (source.includes(marker)) return source;
  const hits = countHits(source, anchor);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin composer-dock ${label} anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(anchor, () => replacement);
}

export function nativePluginComposerDockViewSource(source) {
  return patchOnce(
    source,
    COMPONENT_MARKER,
    FUNCTION_ANCHOR,
    COMPONENT_PATCHED,
    'ConversationContent dock component',
  );
}

export function nativePluginComposerDockRegistrationSource(source) {
  return patchOnce(
    source,
    REGISTRATION_MARKER,
    REGISTRATION_ANCHOR,
    REGISTRATION_PATCHED,
    'conversation content registration',
  );
}

export function nativePluginComposerDockSource(source) {
  // 先组件后注册；两处都只做内存变换，任何一步失败都不会落盘。
  return nativePluginComposerDockRegistrationSource(nativePluginComposerDockViewSource(source));
}

export function patchNativePluginComposerDock(stage, log = () => {}) {
  const file = join(stage, nativePluginComposerDockFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin composer-dock: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginComposerDockSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin composer-dock hook: exact-session input.dock section');
  return true;
}

function selfTest() {
  const fixture = FUNCTION_ANCHOR + 'return null}'
    + REGISTRATION_ANCHOR + 'null;';

  // ── ① 两处锚点：唯一插入、stock 回落、slot 唯一、幂等 ─────────────────────
  const patched = nativePluginComposerDockSource(fixture);
  assert.notEqual(patched, fixture, 'composer-dock anchors must be rewritten');
  assert.equal(patched.split(COMPONENT_MARKER).length - 1, 1,
    'component marker must appear exactly once');
  assert.equal(patched.split(REGISTRATION_MARKER).length - 1, 1,
    'registration marker must appear exactly once');
  assert.ok(patched.includes(COMPONENT_PATCHED),
    'component must sit immediately before ConversationContent');
  assert.ok(patched.includes(REGISTRATION_PATCHED),
    'registration must pass exactly one conditional component argument');
  assert.equal(patched.split('DshmNativeComposerDock').length - 1, 2,
    'the dock component must be declared once and selected once');
  assert.ok(patched.includes(':ConversationContent)'),
    'stock ConversationContent must remain the fallback');
  assert.ok(patched.includes('const registerConversationSession='),
    'stock registerConversationSession must stay byte-identical');
  assert.equal(patched.split('renderSlot(').length - 1, 1,
    'the dock must call exactly one stock slot');
  assert.ok(!COMPONENT_BODY.includes('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__'),
    'the mode gate must live only in the registration argument');
  assert.ok(COMPONENT_BODY.indexOf('const session=useSession(s=>s);')
    < COMPONENT_BODY.indexOf('if(typeof sessionId'),
  'useSession must run unconditionally, before the early return');
  assert.ok(COMPONENT_BODY.indexOf('const input=useInput(s=>s);')
    < COMPONENT_BODY.indexOf('if(typeof sessionId'),
  'useInput must run unconditionally, before the early return');
  assert.equal(nativePluginComposerDockSource(patched), patched,
    'combined composer-dock patch must be idempotent');

  // ── ② fail-loud：锚点缺失/重复/半补丁都必须整体失败 ────────────────────────
  assert.throws(
    () => nativePluginComposerDockSource(fixture.replace(FUNCTION_ANCHOR, 'function OtherContent(props){')),
    /ConversationContent dock component anchor changed: hits=0/,
    'missing ConversationContent anchor must fail loud',
  );
  assert.throws(
    () => nativePluginComposerDockSource(FUNCTION_ANCHOR + fixture),
    /ConversationContent dock component anchor changed: hits=2/,
    'duplicate ConversationContent anchor must fail loud',
  );
  assert.throws(
    () => nativePluginComposerDockSource(fixture.replace(REGISTRATION_ANCHOR, '},ConversationContent);const other=')),
    /conversation content registration anchor changed: hits=0/,
    'missing registration anchor must fail loud',
  );
  assert.throws(
    () => nativePluginComposerDockSource(fixture + REGISTRATION_ANCHOR),
    /conversation content registration anchor changed: hits=2/,
    'duplicate registration anchor must fail loud',
  );
  assert.throws(
    () => nativePluginComposerDockSource('x' + REGISTRATION_ANCHOR),
    /ConversationContent dock component anchor changed: hits=0/,
    'registration-only source must fail before the component',
  );
  assert.throws(
    () => nativePluginComposerDockSource(FUNCTION_ANCHOR + 'return null}'),
    /conversation content registration anchor changed: hits=0/,
    'component-only source must fail before registration',
  );

  // ── ③ 小 VM：注册选择、无条件 hooks、精确会话、stock slot 实参 ─────────────
  const selectComponent = new Function('DshmNativeComposerDock', 'ConversationContent',
    `return ${COMPONENT_SELECTOR};`);
  const makeComponent = (react) => new Function('react',
    `${COMPONENT_BODY}return DshmNativeComposerDock;`)(react);

  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedSession = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
  try {
    const dockView = () => 'dock-view';
    const stockView = () => 'stock-view';
    for (const [mode, expected] of [
      ['composer-dock', 'dock-view'],
      ['hero-options', 'stock-view'],
      ['session-panel', 'stock-view'],
      ['settings', 'stock-view'],
      [undefined, 'stock-view'],
    ]) {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
      assert.equal(selectComponent(dockView, stockView)(), expected,
        `registration must select ${expected === 'dock-view' ? 'the dock' : 'stock ConversationContent'} under mode ${String(mode)}`);
    }

    const react = {
      createElement(tag, props, children) {
        return { tag, props, children };
      },
    };
    const Dock = makeComponent(react);
    const session = { id: 'session-1' };
    const input = { value: 'hello' };

    const renderDock = (sessionValue, inputValue, sessionId) => {
      let sessionCalls = 0;
      let inputCalls = 0;
      const slots = [];
      const useSession = (selector) => {
        sessionCalls += 1;
        return selector(sessionValue);
      };
      const useInput = (selector) => {
        inputCalls += 1;
        return selector(inputValue);
      };
      const renderSlot = (...args) => {
        slots.push(args);
        return 'stock-dock';
      };
      return {
        result: Dock({ sessionId, useSession, useInput, renderSlot }),
        sessionCalls,
        inputCalls,
        slots,
      };
    };

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'session-1';

    // 组件本身不看模式：注册参数已完成模式门。
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
    const ok = renderDock(session, input, 'session-1');
    assert.equal(ok.sessionCalls, 1, 'useSession must run exactly once');
    assert.equal(ok.inputCalls, 1, 'useInput must run exactly once');
    assert.equal(ok.result.tag, 'section', 'the dock must render a section');
    assert.equal(ok.result.props['data-dshm-native-composer-dock'], 'session-1',
      'the section must carry the exact session id');
    assert.equal(ok.result.children, 'stock-dock',
      'the section child must be the stock slot output');
    assert.deepEqual(ok.slots, [['conversation.input.dock', { session, input }]],
      'renderSlot must receive the stock slot name and the real session/input');

    // 错会话 / 空 / 非字符串：返回 null，但两个 hook 仍各执行一次，slot 不调用。
    for (const badSessionId of ['session-2', '', undefined, 42, null]) {
      const r = renderDock(session, input, badSessionId);
      assert.equal(r.result, null, `session ${String(badSessionId)} must render nothing`);
      assert.equal(r.sessionCalls, 1, 'useSession must still run for a rejected session');
      assert.equal(r.inputCalls, 1, 'useInput must still run for a rejected session');
      assert.equal(r.slots.length, 0, 'a rejected session must not render the dock slot');
    }

    // 真值未就绪：session/input 任一 undefined 都不渲染，hook 仍无条件执行。
    for (const [sessionValue, inputValue] of [
      [undefined, input],
      [session, undefined],
      [undefined, undefined],
    ]) {
      const r = renderDock(sessionValue, inputValue, 'session-1');
      assert.equal(r.result, null, 'undefined session/input must render nothing');
      assert.equal(r.sessionCalls, 1, 'useSession must still run without state');
      assert.equal(r.inputCalls, 1, 'useInput must still run without state');
      assert.equal(r.slots.length, 0, 'undefined state must not render the dock slot');
    }

    // 注入会话未设置时，任何字符串都不匹配。
    delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
    const unset = renderDock(session, input, 'session-1');
    assert.equal(unset.result, null, 'an unset injected session must never match');
    assert.equal(unset.slots.length, 0, 'an unset injected session must not render the slot');
  } finally {
    const restore = (key, value) => {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    };
    restore('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__', savedMode);
    restore('__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__', savedSession);
  }

  console.log('self-test: composer-dock component + registration selector, unconditional hooks, exact session, stock slot passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    console.error('usage: node tools/lib/native-plugin-composer-dock.mjs --self-test');
    process.exitCode = 2;
  }
}
