import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

/**
 * 原生会话面板面（mode `session-panel`）的最小构建垫片。
 *
 * 聊天视图的钉住编译产物
 * `@deepseek-ai/dsh-client-ui-chat/lib/client.js`，两处窄锚点：
 *
 *   ① 在唯一的 `function ChatView(` 之前插入两枚模块级组件：
 *      `DshmNativeFileViewerEmptyView()` 是稳定的零内容组件，永远返回 `null`；`file-viewer`
 *      模式下临时 ArkWeb 打开文件时用它抑制 ChatView，不再渲染整段原生长历史。
 *      `DshmNativeSessionPanelView({sessionId,renderSlot})` 在会话 id 不是非空字符串、
 *      或与 `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__` 不是逐字相等时返回
 *      `null`；否则把**同一个** `renderSlot` 原样交给正版 `ChatAside`，由它继续渲染
 *      原有 SessionPanel 结构、权限、Probe 与所有 section slots。本垫片不创建
 *      Chat 消息行，也不复制面板内容。
 *
 *   ② 注册 `conversation.view` 的 chat 项在 `},ChatView)});registerFenceLayers(ctx);`
 *      处以条件表达式选组件：只有
 *      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="session-panel"` 才选
 *      `DshmNativeSessionPanelView`，只有
 *      `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="file-viewer"` 才选零内容组件，
 *      其它任何情况都直接返回 stock `ChatView`。模式门只存在于注册参数里，不进入
 *      视图组件，也不引用任何裸 `mode` 变量。
 *
 * 每个锚点各一枚 MARKER；MARKER 在且内容等于当前版即视为已打（幂等，重跑安全）。
 * 已按旧版（仅 session-panel）打过补丁的产物按精确旧 selector / 旧组件体迁移；marker
 * 在但内容既不是旧版也不是当前版时 fail-loud，绝不猜。锚点命中数不是 1 立即
 * fail-loud。所有变换先在内存完成，任一步抛错都不会留下半补丁。
 *
 * 自检：`node tools/lib/native-plugin-session-panel.mjs --self-test`
 *       （只做内存变异与小 VM 执行，不写 dist）
 */

const COMPONENT_MARKER = '/* DSHM_NATIVE_SESSION_PANEL_VIEW */';
const REGISTRATION_MARKER = '/* DSHM_NATIVE_SESSION_PANEL_REGISTER */';
const EMPTY_VIEW_MARKER = '/* DSHM_NATIVE_FILE_VIEWER_EMPTY_VIEW */';

export const nativePluginSessionPanelFile =
  'node_modules/@deepseek-ai/dsh-client-ui-chat/lib/client.js';

// ── ① ChatView 定义：唯一签名，组件插在它前面，函数体逐字节不动 ────────────
const CHATVIEW_ANCHOR = 'function ChatView(';

const EMPTY_VIEW_BODY = 'function DshmNativeFileViewerEmptyView(){return null}';
const EMPTY_VIEW_PATCHED = EMPTY_VIEW_MARKER + EMPTY_VIEW_BODY;

const COMPONENT_BODY = 'function DshmNativeSessionPanelView({sessionId,renderSlot}){'
  + 'if(typeof sessionId!=="string"||!sessionId'
  + '||sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__)return null;'
  + 'return(0,react_jsx_runtime.jsx)(ChatAside,{renderSlot})'
  + '}';

// 当前版组件区：零内容组件在前，会话面板组件仍紧贴 ChatView。旧版组件区只有后者。
const COMPONENT_PATCHED = EMPTY_VIEW_PATCHED
  + COMPONENT_MARKER + COMPONENT_BODY + CHATVIEW_ANCHOR;
const PREVIOUS_COMPONENT_PATCHED = COMPONENT_MARKER + COMPONENT_BODY + CHATVIEW_ANCHOR;

// ── ② conversation.view 注册参数：只在这一个实参位置做条件选择 ────────────
const REGISTRATION_ANCHOR = '},ChatView)});registerFenceLayers(ctx);';

const PREVIOUS_COMPONENT_SELECTOR = '(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__'
  + '==="session-panel"?DshmNativeSessionPanelView:ChatView)';

// 只扩展当前注册 selector 的条件链，stock ChatView 仍是最终 fallback。
const PREVIOUS_FILE_VIEWER_SELECTOR = '(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__'
  + '==="session-panel"?DshmNativeSessionPanelView'
  + ':globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="file-viewer"'
  + '?DshmNativeFileViewerEmptyView:ChatView)';

const COMPONENT_SELECTOR = PREVIOUS_FILE_VIEWER_SELECTOR.replace(
  '?DshmNativeFileViewerEmptyView:',
  '||globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="file-actions"?DshmNativeFileViewerEmptyView:',
);
const PREVIOUS_FILE_VIEWER_REGISTRATION = '},' + REGISTRATION_MARKER
  + PREVIOUS_FILE_VIEWER_SELECTOR + ')});registerFenceLayers(ctx);';

const PREVIOUS_REGISTRATION_PATCHED = '},' + REGISTRATION_MARKER
  + PREVIOUS_COMPONENT_SELECTOR + ')});registerFenceLayers(ctx);';
const REGISTRATION_PATCHED = '},' + REGISTRATION_MARKER + COMPONENT_SELECTOR
  + ')});registerFenceLayers(ctx);';

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

function patchOnce(source, marker, anchor, replacement, label) {
  if (source.includes(marker)) return source;
  const hits = countHits(source, anchor);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin session-panel ${label} anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(anchor, () => replacement);
}

/**
 * 旧版（仅 session-panel）与当前版都是精确整段比较：
 *   - 当前版整段在：原样返回，幂等；
 *   - 旧版整段在：只替换旧 selector / 旧组件区为当前版；
 *   - marker 在但两段都不匹配：明确报错，绝不按模糊匹配猜。
 * 返回 null 表示从未打过补丁，由调用方走锚点首次插入。
 */
function migratePatched(source, marker, previous, current, label) {
  if (source.includes(current)) return source;
  for (const version of Array.isArray(previous) ? previous : [previous]) {
    if (source.includes(version)) return source.replace(version, () => current);
  }
  if (source.includes(marker)) {
    throw new Error('[pack-core] Native plugin session-panel ' + label
      + ' migration: marker present but body differs from both the previous and current'
      + ' exact forms; refusing to guess');
  }
  return null;
}

export function nativePluginSessionPanelViewSource(source) {
  const migrated = migratePatched(
    source,
    COMPONENT_MARKER,
    PREVIOUS_COMPONENT_PATCHED,
    COMPONENT_PATCHED,
    'ChatView view component',
  );
  if (migrated !== null) return migrated;
  if (source.includes(EMPTY_VIEW_MARKER)) {
    throw new Error('[pack-core] Native plugin session-panel ChatView view component'
      + ' migration: file-viewer empty marker present without the exact current component'
      + ' block; refusing to guess');
  }
  return patchOnce(
    source,
    COMPONENT_MARKER,
    CHATVIEW_ANCHOR,
    COMPONENT_PATCHED,
    'ChatView view components',
  );
}

export function nativePluginSessionPanelRegistrationSource(source) {
  const migrated = migratePatched(
    source,
    REGISTRATION_MARKER,
    [PREVIOUS_FILE_VIEWER_REGISTRATION, PREVIOUS_REGISTRATION_PATCHED],
    REGISTRATION_PATCHED,
    'conversation view registration',
  );
  if (migrated !== null) return migrated;
  return patchOnce(
    source,
    REGISTRATION_MARKER,
    REGISTRATION_ANCHOR,
    REGISTRATION_PATCHED,
    'conversation view registration',
  );
}

export function nativePluginSessionPanelSource(source) {
  // 先组件后注册；两处都只做内存变换，任何一步失败都不会落盘。
  return nativePluginSessionPanelRegistrationSource(nativePluginSessionPanelViewSource(source));
}

export const sessionActivitiesFile = 'node_modules/@deepseek-ai/dsh-client-ui-session-panel/lib/client.js';

// Keep the original SessionPanel provider, hooks, item handlers and fallback nodes.
// The tooltip is rendered through a portal, so carry the owner's identity through
// the internal component props instead of inferring it from the active window.
const ACTIVITY_MARK = '/* DSHM_SESSION_ACTIVITY_OWNER */';
const activityAnchors = [
  'ctx.reflect.provide(`sessionPanelActivities`,activities)',
  'watchIsland(sessionId)', 'watchActivityItems(sessionId)',
  'useActivityItems(bySession=>bySession.get(sessionId))',
  'renderSlot(`conversation.session.panel.activity.icon`,{},{entryKey:id})',
  'renderSlot(`conversation.session.panel.activity.item.status`,{itemId:item.id,status:item.status},{entryKey:activityId,fallback:',
  'renderSlot(`conversation.session.panel.activity.item.actions`,{itemId:item.id,status:item.status,dismissOverlay},{entryKey:activityId,fallback:gotoArrow})',
  ...['content', 'details'].map(suffix =>
    'renderSlot(`conversation.session.panel.activity.item.' + suffix + '`,{itemId:item.id},{entryKey:activityId})'),
];
const ownerAttr = (mode, value) =>
  'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="' + mode + '"?'
  + '(typeof ' + value + '==="string"&&' + value + '!==""&&' + value
  + '===globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__?"current":"foreign"):void 0';
const activityChanges = [
  ['className:SessionPanelToggle_module_css_default.icon,',
    ACTIVITY_MARK + '"data-dshm-activity-icon":' + ownerAttr('session-header', 'sessionId') + ','],
  ['ActivitySection,{activityId:section.id,', 'dshmSession:sessionId,'],
  ['function ActivitySection({activityId,sectionTitle,', 'dshmSession,'],
  ['"data-session-panel-activities":activityId,',
    '"data-dshm-activity-owner":' + ownerAttr('session-panel', 'dshmSession') + ','],
  ['ActivityItemRow,{activityId,item,', 'dshmSession,'],
  ['function ActivityItemRow({activityId,item,', 'dshmSession,'],
  ['PanelDetails,{...hoverDetails,', 'dshmSession,'],
  ['function PanelDetails({title,status,', 'dshmSession,'],
  ['"data-session-panel-details":``,',
    '"data-dshm-activity-details":dshmSession===void 0?void 0:' + ownerAttr('session-panel', 'dshmSession') + ','],
];

export function sessionActivitiesSource(source) {
  const legacy = 'renderSlot(`conversation.session.panel.indicator`,{panelShown:open})';
  if (countHits(source, legacy) === 1 && !source.includes('sessionPanelActivities') &&
      !source.includes(ACTIVITY_MARK) && !source.includes('conversation.session.panel.activity.')) return source;
  const patched = source.includes(ACTIVITY_MARK);
  for (const anchor of [...activityAnchors, ...activityChanges.map(([before]) => before)]) {
    if (countHits(source, anchor) !== 1) throw new Error('[pack-core] Session activity anchor changed: ' + anchor);
  }
  for (const [before, addition] of activityChanges) {
    if (countHits(source, before + addition) !== Number(patched)) {
      throw new Error('[pack-core] Session activity partial patch: ' + before);
    }
  }
  if (patched) return source;
  return activityChanges.reduce((body, [before, addition]) =>
    body.replace(before, () => before + addition), source);
}

export function patchNativePluginSessionPanel(stage, log = () => {}) {
  const file = join(stage, nativePluginSessionPanelFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native plugin session-panel: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginSessionPanelSource(source);
  const activitiesFile = join(stage, sessionActivitiesFile);
  const activities = readFileSync(activitiesFile, 'utf8');
  const next = sessionActivitiesSource(activities);
  if (patched === source && next === activities) return false;
  if (next !== activities) writeFileSync(activitiesFile, next, 'utf8');
  if (patched !== source) writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin session-panel hook: file-viewer empty view + exact-session ChatAside component');
  return true;
}

// Exercise the shipped components, not a hand-written replacement for their dispatch.
function checkActivityOwners(source) {
  const patched = sessionActivitiesSource(source);
  assert.equal(sessionActivitiesSource(patched), patched);
  if (!patched.includes(ACTIVITY_MARK)) {
    assert.ok(source.includes('conversation.session.panel.indicator'));
    return;
  }
  for (const anchor of activityAnchors) {
    assert.throws(() => sessionActivitiesSource(patched.replace(anchor, '')), /anchor changed/);
    assert.throws(() => sessionActivitiesSource(patched + anchor), /anchor changed/);
  }
  assert.throws(() => sessionActivitiesSource(patched.replace('data-dshm-activity-owner', 'changed')), /partial patch/);

  const load = name => {
    const start = patched.indexOf('function ' + name + '(');
    assert.ok(start >= 0);
    let end = patched.indexOf('){', start) + 1;
    let depth = 0;
    do {
      if (patched[end] === '{') depth++;
      if (patched[end] === '}') depth--;
      end++;
    } while (depth && end < patched.length);
    return patched.slice(start, end);
  };
  const calls = [];
  const jsx = (type, props) => ({ type, props });
  const identity = value => value;
  const noop = () => {};
  const runtime = {
    __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'session-header',
    __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
    react_jsx_runtime: { jsx, jsxs: jsx, Fragment: 'fragment' },
    react: { useState: initial => [initial, noop], useCallback: identity, useRef: current => ({ current }),
      useId: () => 'id', useEffect: effect => effect() },
    _deepseek_ai_dsh_client_ui_primitives_client: {},
    SessionPanelToggle_module_css_default: {}, ActivitySection_module_css_default: {},
    PanelDetails_module_css_default: {}, STATUS_LABEL_KEY: {}, ActivityStatusIcon: 'status', Collapse: 'collapse',
    toggleElementId: identity, panelElementId: identity, rowTimeOf: noop,
    stopAriaOf: noop, stopTitleOf: noop, buildHoverDetails: () => ({}),
  };
  runInNewContext(['ActivityItemRow', 'PanelDetails', 'SessionPanelToggle'].map(load).join('\n'), runtime);
  const renderSlot = (slot, owner, options) => {
    assert.equal(options.entryKey, 'jobs');
    calls.push([slot, owner]);
    return slot;
  };
  const find = (node, key) => {
    if (node?.props?.[key] !== undefined) return node.props;
    if (!node?.props) return undefined;
    for (const item of [node.props.children].flat(Infinity)) {
      const found = find(item, key);
      if (found) return found;
    }
  };
  let watched;
  let toggled;
  const toggle = runtime.SessionPanelToggle({
    sessionId: 's', useDockable: () => true, useVisibility: () => false,
    useIsland: select => select(new Map([['s', [{ id: 'jobs', title: 'jobs', count: 1 }]]])),
    watchIsland: id => { watched = id; }, toggle: id => { toggled = id; },
    useMediaQuery: () => false, renderSlot, t: identity,
  });
  assert.equal(watched, 's');
  assert.equal(find(toggle, 'data-dshm-activity-icon')['data-dshm-activity-icon'], 'current');
  find(toggle, 'data-session-panel-toggle').onClick();
  assert.equal(toggled, 's');

  runtime.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'session-panel';
  let expanded;
  const dismissOverlay = () => {};
  const row = runtime.ActivityItemRow({
    dshmSession: 's', activityId: 'jobs', item: { id: 'task', status: 'running', action: { kind: 'expand' } },
    expanded: true, dismissOverlay, onToggleExpand: id => { expanded = id; },
    getTriggerProps: () => ({}), renderSlot, t: identity,
  });
  assert.equal(find(row, 'data-activity-content')['data-activity-content'], 'task');
  const hover = row.props.children[0].props;
  find(hover.anchor, 'onClick').onClick();
  assert.equal(expanded, 'task');
  const details = () => hover.content.type(hover.content.props).props['data-dshm-activity-details'];
  assert.equal(details(), 'current');
  runtime.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'other';
  assert.equal(details(), 'foreign');
  runtime.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = undefined;
  assert.equal(details(), undefined);
  assert.deepEqual(calls.map(([id]) => id), ['icon', 'item.status', 'item.actions', 'item.details', 'item.content']
    .map(suffix => 'conversation.session.panel.activity.' + suffix));
  for (const [, owner] of calls.slice(1)) assert.equal(owner.itemId, 'task');
  assert.equal(calls[2][1].dismissOverlay, dismissOverlay);
  assert.equal(calls[1][1].status, 'running');
}

function selfTest() {
  const viewFixture = 'function ChatAside({sessionId,renderSlot}){return null}'
    + `${CHATVIEW_ANCHOR}{sessionId,renderSlot}){return null}`
    + 'function register(ctx){registerConversation({view:' + REGISTRATION_ANCHOR + '}';

  // ── ① 组件：唯一插入、正版 ChatAside、精确会话、幂等、fail-loud ──────────
  const viewOnly = nativePluginSessionPanelViewSource(viewFixture);
  assert.notEqual(viewOnly, viewFixture, 'ChatView anchor must be rewritten');
  assert.ok(viewOnly.includes(COMPONENT_MARKER), 'component marker must be present');
  assert.equal(viewOnly.split(COMPONENT_MARKER).length - 1, 1,
    'component must be declared exactly once');
  assert.ok(viewOnly.includes(COMPONENT_PATCHED), 'component must sit immediately before ChatView');
  assert.ok(COMPONENT_BODY.includes('typeof sessionId!=="string"'), 'session must be a string');
  assert.ok(COMPONENT_BODY.includes('!sessionId'), 'empty session must be rejected');
  assert.ok(COMPONENT_BODY.includes('sessionId!==globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__'),
    'session must match the injected session verbatim');
  assert.ok(COMPONENT_BODY.includes('jsx)(ChatAside,{renderSlot})'),
    'the stock ChatAside must receive the stock renderSlot');
  assert.ok(!COMPONENT_BODY.includes('ChatView'), 'component must not nest ChatView');
  assert.ok(!COMPONENT_BODY.includes('useChat') && !COMPONENT_BODY.includes('grouped'),
    'component must not create chat message rows');
  assert.equal(nativePluginSessionPanelViewSource(viewOnly), viewOnly,
    'component patch must be idempotent');
  assert.throws(
    () => nativePluginSessionPanelViewSource(viewFixture.replace(CHATVIEW_ANCHOR, 'function OtherView(')),
    /hits=0/, 'missing ChatView anchor must fail loud',
  );
  assert.throws(
    () => nativePluginSessionPanelViewSource(viewFixture + viewFixture),
    /hits=2/, 'duplicate ChatView anchor must fail loud',
  );

  // ── ② 注册参数：只在模式精确匹配时换组件，stock 收尾逐字保留 ──────────────
  const registrationOnly = nativePluginSessionPanelRegistrationSource(viewOnly);
  assert.notEqual(registrationOnly, viewOnly, 'registration anchor must be rewritten');
  assert.equal(registrationOnly.split(REGISTRATION_MARKER).length - 1, 1,
    'registration marker must be declared exactly once');
  assert.ok(registrationOnly.includes(REGISTRATION_PATCHED),
    'registration must pass exactly one conditional component argument');
  assert.ok(registrationOnly.includes(')});registerFenceLayers(ctx);'),
    'stock fence registration must stay byte-identical');
  assert.ok(!registrationOnly.includes('conversation.chat.flow'),
    'registration must not add any chat flow slot');
  assert.equal(nativePluginSessionPanelRegistrationSource(registrationOnly), registrationOnly,
    'registration patch must be idempotent');
  assert.equal(nativePluginSessionPanelRegistrationSource(
    registrationOnly.replace(REGISTRATION_PATCHED, PREVIOUS_FILE_VIEWER_REGISTRATION),
  ), registrationOnly, 'file-viewer-only registration must upgrade');
  assert.throws(
    () => nativePluginSessionPanelRegistrationSource(viewFixture.replace(REGISTRATION_ANCHOR, '},ChatView)});other(ctx);')),
    /hits=0/, 'missing registration anchor must fail loud',
  );
  assert.throws(
    () => nativePluginSessionPanelRegistrationSource(viewFixture + REGISTRATION_ANCHOR),
    /hits=2/, 'duplicate registration anchor must fail loud',
  );

  // ── ③ 半补丁：只剩一处锚点时整棵变换必须失败，且内存结果不外泄 ────────────
  assert.throws(
    () => nativePluginSessionPanelSource(viewFixture.replace(REGISTRATION_ANCHOR, '},ChatView)});other(ctx);')),
    /hits=0/, 'view-only source must fail before registration',
  );
  assert.throws(
    () => nativePluginSessionPanelSource(`function Other(){${REGISTRATION_ANCHOR}}`),
    /hits=0/, 'registration-only source must fail before the component',
  );

  // ── ④ 小 VM：注册选择、精确会话、ChatAside 实参与空值 ─────────────────────
  const selectComponent = new Function('DshmNativeSessionPanelView', 'ChatView', 'DshmNativeFileViewerEmptyView',
    `return ${COMPONENT_SELECTOR};`);
  const makeComponent = (aside, jsx) => new Function('ChatAside', 'react_jsx_runtime',
    `${COMPONENT_BODY}return DshmNativeSessionPanelView;`)(aside, jsx);

  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedSession = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;
  try {
    const dshmView = () => 'dshm-view';
    const stockView = () => 'stock-view';

    for (const [mode, expected] of [
      ['session-panel', 'dshm-view'],
      ['file-viewer', null],
      ['file-actions', null],
      ['settings', 'stock-view'],
      [undefined, 'stock-view'],
      ['assistant-actions', 'stock-view'],
    ]) {
      globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
      assert.equal(selectComponent(dshmView, stockView, () => null)(), expected,
        `registration must select ${expected === 'dshm-view' ? 'the panel' : 'stock ChatView'} under mode ${String(mode)}`);
    }

    // 组件本身不看模式：注册参数已经做好了模式门。
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
    const calls = [];
    const aside = (props) => ({ tag: 'ChatAside', props });
    const jsx = (component, props) => {
      calls.push([component, props]);
      return { rendered: component(props) };
    };
    const Panel = makeComponent(aside, { jsx });
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'session-1';
    const renderSlot = () => 'stock-sections';
    assert.deepEqual(Panel({ sessionId: 'session-1', renderSlot }), {
      rendered: { tag: 'ChatAside', props: { renderSlot } },
    }, 'matching session must render the stock ChatAside with the stock renderSlot');
    assert.equal(calls.length, 1, 'ChatAside must be mounted exactly once');
    assert.equal(calls[0][1].renderSlot, renderSlot, 'renderSlot identity must be preserved');
    assert.ok(!('sessionId' in calls[0][1]), 'component must not invent extra ChatAside props');

    for (const sessionId of ['session-2', '', undefined, 42, null]) {
      assert.equal(Panel({ sessionId, renderSlot }), null,
        `session ${String(sessionId)} must render nothing`);
    }
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = undefined;
    assert.equal(Panel({ sessionId: '', renderSlot }), null,
      'an unset injected session must never match');
    assert.equal(Panel({ sessionId: 'session-1', renderSlot }), null,
      'a rendered session must not match an unset injected session');
  } finally {
    const restore = (key, value) => {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    };
    restore('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__', savedMode);
    restore('__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__', savedSession);
  }

  // ── ⑤ 钉住的树在场时只读核对（dist 被 gitignore，缺失即跳过）──────────────
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, nativePluginSessionPanelFile);
    if (!existsSync(pinned)) {
      console.log('pinned session-panel: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      checkActivityOwners(readFileSync(join(root, 'dist', 'core', 'work', `dsh-core-${version}`, sessionActivitiesFile), 'utf8'));
      const patched = nativePluginSessionPanelSource(source);
      for (const marker of [COMPONENT_MARKER, REGISTRATION_MARKER]) {
        assert.equal(patched.split(marker).length - 1, 1,
          `pinned session-panel: ${marker} must appear once`);
      }
      assert.equal(nativePluginSessionPanelSource(patched), patched,
        'pinned transform must be idempotent');
      console.log('pinned session-panel: anchors unique and transform idempotent');
    }
  }

  console.log('self-test: exact-session ChatAside component + stock fallback registration passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    console.error('usage: node tools/lib/native-plugin-session-panel.mjs --self-test');
    process.exitCode = 2;
  }
}
