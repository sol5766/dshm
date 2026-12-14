import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import {
  settingsEmbedOnboardingSource,
  sessionHeaderCollapsedPanelSource,
  sessionHeaderUtilitiesSource,
  sidebarFooterSource,
} from './lib/settings-handoff.mjs';

const client = new URL('../hostcore/plugins/dshm-native-plugin-surface/lib/client.js', import.meta.url);
const original = readFileSync(client, 'utf8');
const nativeSurface = readFileSync(new URL('../entry/src/main/ets/desktop/DesktopNativePluginSurface.ets', import.meta.url), 'utf8');
const conversationPane = readFileSync(new URL('../entry/src/main/ets/desktop/DesktopConversationPane.ets', import.meta.url), 'utf8');
const draftReferences = readFileSync(new URL('../entry/src/main/ets/desktop/DesktopDraftReferences.ets', import.meta.url), 'utf8');
const inputOverlayProxy = readFileSync(new URL('../dshcompat/src/main/ets/InputOverlayProxy.ets', import.meta.url), 'utf8');
const workspacePage = readFileSync(new URL('../entry/src/main/ets/pages/DesktopWorkspace.ets', import.meta.url), 'utf8');
const settingsPane = readFileSync(new URL('../entry/src/main/ets/view/SettingsPane.ets', import.meta.url), 'utf8');
const pluginSectionsModule = readFileSync(
  new URL('../entry/src/main/ets/desktop/DesktopPluginSections.ets', import.meta.url), 'utf8');
const handoffModule = readFileSync(
  new URL('../entry/src/main/ets/desktop/DesktopWorkspaceHandoff.ets', import.meta.url), 'utf8');
const pluginsPane = readFileSync(new URL('../entry/src/main/ets/desktop/DesktopPluginsPane.ets', import.meta.url), 'utf8');
const pluginDetailStringsBase = readFileSync(
  new URL('../entry/src/main/resources/base/element/desktop_plugin_detail_header.json', import.meta.url), 'utf8');
const pluginDetailStringsEn = readFileSync(
  new URL('../entry/src/main/resources/en_US/element/desktop_plugin_detail_header.json', import.meta.url), 'utf8');
const modeConstants = Object.fromEntries([...nativeSurface.matchAll(
  /export const (DESKTOP_NATIVE_PLUGIN_MODE_[A-Z_]+): string = '([^']+)';/g,
)].map((match) => [match[1], match[2]]));
const addonId = 'original-qa-addon';

function boot(source, mode, fixture = {}) {
  const attributes = new Map();
  const cleanups = [];
  const rows = fixture.rows ?? [
    { module: 'third-party-qa', options: { id: addonId, label: () => 'QA controls', order: 9 } },
  ];
  const node = {
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: (key) => attributes.delete(key),
    getAttribute: (key) => (attributes.has(key) ? attributes.get(key) : null),
    hasAttribute: (key) => attributes.has(key),
  };
  let apply;
  let panel;
  let active;
  const ctx = {
    effect: (start) => {
      const stop = start();
      if (typeof stop === 'function') cleanups.push(stop);
    },
    slots: {
      entries: (name) => name === 'settings.section' ? fixture.rawRows ?? rows : [],
      entriesOfSlot: (name) => name === 'settings.section' ? rows : [],
      subscribe: () => () => {},
      inject: (_name, register) => register(),
      register: (entry, body) => {
        assert.equal(entry.name, 'main');
        panel = { key: entry.key, body };
        return () => {};
      },
    },
    layout: { selectPanel: (id) => { active = id; } },
  };
  Object.assign(ctx, fixture.ctx);
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useReducer: () => [0, () => {}],
    useEffect: (effect) => effect(),
    useCallback: (callback) => callback,
  };
  const sandbox = {
    __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode,
    __ModuleLoader__: { load: (item) => { apply = item.factory(() => react).apply; } },
    document: {
      documentElement: node,
      head: { appendChild() {} },
      body: fixture.documentBody ?? null,
      querySelector: fixture.querySelector ?? (() => null),
      querySelectorAll: fixture.querySelectorAll ?? (() => []),
      createElement: () => ({ dataset: {} }),
    },
  };
  Object.assign(sandbox, fixture.globals);
  sandbox.window = sandbox;
  runInNewContext(source, sandbox, { timeout: 3000 });
  apply(ctx);
  return { api: sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, panel, active, sandbox, cleanups };
}

function check(source) {
  for (const mode of [undefined, 'another-surface']) {
    const outside = boot(source, mode);
    assert.equal(outside.panel, undefined);
    assert.equal(outside.api, undefined);
  }
  const officialModule = '@deepseek-ai/dsh-client-ui-settings-general';
  const moduleAnchor = '/* DSHM_BUNDLED_WEB_MODULES */ []';
  assert.equal(source.split(moduleAnchor).length, 2);
  const packed = source.replace(moduleAnchor, JSON.stringify([officialModule]));
  const row = (module, id, label, order) => ({ module, options: { id, label, order } });
  const rows = [
    row(officialModule, 'general', 'General', 0),
    row(officialModule, 'models', 'Models', 1),
    row(undefined, 'unknown-owner', 'Unknown', 2),
    row('third-party-qa', 'account', 'External account', 11),
    row('third-party-qa', addonId, () => 'QA controls', 9),
  ];
  const rawRows = [...rows, row('third-party-shadow', 'models', 'Shadowed Models', 0)];
  const { api, panel, active } = boot(packed, 'settings', { rows, rawRows });
  assert.equal(active, panel.key);
  assert.equal(api.snapshot().ready, false);
  assert.equal(api.snapshot().sections[0].label, 'QA controls');
  assert.deepEqual(owned(api.snapshot().sections.map((section) => section.id)), [addonId, 'account']);
  assert.equal(api.select('general'), false);
  assert.equal(api.select('models'), false);
  assert.equal(api.select('unknown-owner'), false);
  assert.equal(api.select('unregistered'), false);
  assert.equal(api.select('account'), true, 'a third-party registration can win an existing id');
  assert.equal(api.select(addonId), true);
  let factory;
  let caller;
  panel.body({ renderFactorySlot: (name, args) => { factory = name; caller = args; } });
  assert.equal(factory, 'settings.section.view');
  assert.equal(caller.id, addonId);
  assert.equal(api.snapshot().ready, true);
  caller.close();
  assert.equal(api.snapshot().closeRequested, true);
  rows[4] = row(officialModule, addonId, 'Now bundled', 9);
  assert.equal(api.select(addonId), false, 'selection must recheck ownership after the directory was shown');
}

/*
 * 通用设置扩展（mode `general-extensions`）：
 *   · 复用 settings 载体，但目录固定选中 `general`，sections 保持为空；
 *   · 全局 `__DSHM_NATIVE_GENERAL_EXTENSIONS__` 现读 `entriesOfSlot()`：库存 interaction
 *     组只为第三方子项保留，第三方 custom 组原样保留；
 *   · 官方模块的设置项由 ArkUI 承接，第三方占用已有标识时仍按来源保留；
 *   · 卸载后全局桥、根属性与订阅一并撤掉。
 */
function checkGeneralExtensions(source) {
  const groupSlot = 'settings.general.group';
  const interactionSlot = 'settings.general.group.interaction.item';
  const settingsModule = '@deepseek-ai/dsh-client-ui-settings-general';
  const conversationModule = '@deepseek-ai/dsh-client-ui-conversation';
  const shortcutsModule = '@deepseek-ai/dsh-client-ui-shortcuts';
  const moduleAnchor = '/* DSHM_BUNDLED_WEB_MODULES */ []';
  assert.equal(source.split(moduleAnchor).length, 2, 'packaging must have exactly one bundled-module anchor');
  const packed = source.replace(moduleAnchor, JSON.stringify([settingsModule, conversationModule, shortcutsModule]));
  let thirdPartyEnabled = true;
  const slots = {
    entriesOfSlot: (name) => {
      if (name === groupSlot) return [
        { module: settingsModule, options: { id: 'interaction' } },
        { module: conversationModule, options: { id: 'official-group' } },
        ...(thirdPartyEnabled ? [{ module: 'third-party-qa', options: { id: 'custom' } }] : []),
      ];
      if (name === interactionSlot) return [
        { module: shortcutsModule, options: { id: 'shortcuts' } },
        { module: conversationModule, options: { id: 'busy-enter' } },
        { options: { id: 'unknown-owner' } },
        ...(thirdPartyEnabled ? [
          { module: 'third-party-qa', options: { id: 'qa' } },
          { module: 'third-party-qa', options: { id: 'font-size' } },
        ] : []),
      ];
      return [];
    },
    entries: () => [],
    subscribe: () => () => {},
    inject: (_name, register) => register(),
    register: () => () => {},
  };
  const state = boot(packed, 'general-extensions', { ctx: { slots } });
  const snapshot = state.api.snapshot();
  assert.equal(snapshot.mode, 'general-extensions');
  assert.equal(snapshot.selected, 'general');
  assert.equal(snapshot.sections.length, 0);

  const bridge = state.sandbox.__DSHM_NATIVE_GENERAL_EXTENSIONS__;
  assert.equal(typeof bridge, 'object', 'the general extensions bridge must exist in its mode');
  const groupIds = owned(bridge.groupIds());
  assert.deepEqual(groupIds, ['interaction', 'custom'], 'keep a stock group only as a container for third-party items');
  assert.deepEqual(owned(bridge.itemIds(interactionSlot)), ['qa', 'font-size'],
    'exclude all official items and items with no owner, keeping third-party ids');
  thirdPartyEnabled = false;
  assert.deepEqual(owned(bridge.groupIds()), [], 'stock-only settings are already carried by ArkUI');

  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_GENERAL_EXTENSIONS__, undefined, 'the bridge must be removed on unload');
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined);
  assert.equal(state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'the root mode attribute must be removed on unload');
}

function checkNativeMenuOwners(source) {
  const bundled = '@deepseek-ai/dsh-client-ui-workspace';
  const packed = source.replace('/* DSHM_BUNDLED_WEB_MODULES */ []', JSON.stringify([bundled]));
  const owner = Symbol.for('dshm.menu-provider-module');
  const views = [
    { id: 'official', label: 'Official', [owner]: bundled },
    { id: 'extension', label: 'Extension', [owner]: 'qa-third-party', children: [{ id: 'child', label: 'Child' }] },
    { id: 'unknown', label: 'Unknown source' },
  ];
  const selections = [];
  const state = boot(packed, 'native-menu', {
    globals: { __DSHM_NATIVE_PLUGIN_THIRD_PARTY_MENU__: true,
      __DSHM_NATIVE_PLUGIN_MENU_TARGET__: { kind: 'workspace',
        value: { workspaceId: 'fixture', path: '/fixture', displayTitle: 'Fixture' } },
      setTimeout: () => 1, clearTimeout: () => {} },
    ctx: { contextMenus: { resolve: () => ({
      source: { getSnapshot: () => views, subscribe: () => () => {} },
      ready: Promise.resolve(), select: (id) => { selections.push(id); }, dispose: () => {},
    }) } },
    documentBody: {},
  });
  assert.deepEqual(owned(state.api.snapshot().menuItems.map((item) => item.id)), ['extension', 'child']);
  assert.equal(state.api.select('official'), false);
  assert.equal(state.api.select('unknown'), false);
  assert.equal(state.api.select('child'), true);
  assert.deepEqual(selections, ['child']);
}

/** 右坞 fixture：`openTabs` 是本会话布局里已开的 `TabRecord`（决定标签取哪一路）。 */
function dockFixture(openTabs) {
  let attempts = 0;
  let open = false;
  const timers = [];
  const tab = { id: 'third-party-files', kind: 'files', title: () => 'Original files' };
  // 与上游 `dsh-client-ui-deliverables` 同形：标题与 canOpen 都按地址解析，
  // 合成地址 `sidebar://changes-review` 既解析不出标题、也不被 canOpen 接受。
  const review = {
    id: 'deliverables', kind: 'changes-review', patterns: ['dsh-resource://changes-review/**'],
    canOpen: (address) => address.startsWith('dsh-resource://changes-review/'),
    title: (address) => address.startsWith('dsh-resource://changes-review/') ? 'Review turn 3' : address,
  };
  let mounted = 'fixture-session';
  const record = { id: 'genuine-7', kind: 'files' };
  const calls = [];
  const fixture = {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 'fixture-session');
        attempts++;
        return attempts > 1;
      },
      setTimeout: (run) => timers.push(run),
      clearTimeout: () => {},
    },
    ctx: {
      sidebarRightTabs: {
        entries: () => [tab, review],
        get: kind => kind === 'files' ? tab : (kind === 'changes-review' ? review : undefined),
      },
      sidebarRight: {
        mounted: { getSnapshot: () => mounted },
        isExpanded: () => true,
        active: () => record,
        commandTarget: () => ({ sessionId: mounted, host: 'dock', paneId: 'pane-1', tabId: record.id }),
        actionsFor: id => attempts > 1 && id === 'fixture-session' ? { setExpanded() {} } : undefined,
        tabsIn: (id) => id === 'fixture-session' ? openTabs : [],
        openTabIn: (id, kind) => {
          assert.equal(id, 'fixture-session');
          open = true;
        },
      },
      contextMenus: { open: target => calls.push(target) },
    },
    querySelector: selector => open && selector.includes('data-sidebar-right-session="fixture-session"') ? {} : null,
  };
  return { fixture, timers, calls, record, attempts: () => attempts, setMounted: (value) => { mounted = value; } };
}

function checkDock(source) {
  // ① 本会话没有已开页签：`changes-review` 这类“只能按真实地址开”的类型不进页签条
  //    （上游页签条里也没有“按 kind 打开改动审查”的入口；硬塞进去点开是空面板 + 地址当标题）。
  const closed = dockFixture([]);
  const closedBoot = boot(source, 'right-dock', closed.fixture);
  assert.equal(closedBoot.panel, undefined);
  for (let i = 0; i < 8 && i < closed.timers.length && !closedBoot.api.snapshot().ready; i++) closed.timers[i]();
  const snapshot = closedBoot.api.snapshot();
  assert.equal(closed.attempts(), 2);
  assert.equal(snapshot.ready, true);
  assert.deepEqual([...snapshot.sections].map((row) => row.id), ['files']);
  assert.equal(snapshot.sections[0].label, 'Original files');
  assert.equal(snapshot.selected, 'files');
  assert.equal(closedBoot.api.select('unregistered'), false);
  assert.equal(closedBoot.api.select('changes-review'), false);
  assert.equal(snapshot.dockTabMenuId, closed.record.id);
  assert.equal(closedBoot.api.openTabMenu('fixture-session', 'wrong'), false);
  assert.equal(closedBoot.api.openTabMenu('fixture-session', closed.record.id), true);
  assert.equal(closed.calls.length, 1);
  assert.equal(closed.calls[0].kind, 'tab');
  assert.equal(closed.calls[0].value.tab, closed.record);
  assert.equal(closed.calls[0].value.paneId, 'pane-1');
  closed.setMounted('other');
  assert.equal(closedBoot.api.openTabMenu('fixture-session', closed.record.id), false);

  // ② 会话里已开着一张真实地址的改动审查页：标签取 `TabRecord.title`（不是合成地址），
  //    并且原生按 kind 能选中它。
  const opened = dockFixture([{
    id: 'review-1', kind: 'changes-review',
    contentId: 'dsh-resource://changes-review/session/fixture-session/3', title: 'Review turn 3',
  }]);
  const openedBoot = boot(source, 'right-dock', opened.fixture);
  for (let i = 0; i < 8 && i < opened.timers.length && !openedBoot.api.snapshot().ready; i++) opened.timers[i]();
  const openedSnapshot = openedBoot.api.snapshot();
  assert.equal(openedSnapshot.ready, true);
  assert.deepEqual([...openedSnapshot.sections].map((row) => row.id), ['files', 'changes-review']);
  assert.deepEqual([...openedSnapshot.sections].map((row) => row.label), ['Original files', 'Review turn 3']);
  assert.equal(openedBoot.api.select('changes-review'), true);
}

function checkMainPanel(source) {
  const mainId = 'original-qa-main';
  const timers = [];
  let selected = '';
  let mounted = false;
  const state = boot(source, 'main-panel', {
    globals: { setTimeout: (run) => timers.push(run), clearTimeout() {} },
    ctx: {
      slots: {
        subscribe: () => () => {},
        entries: (name) => {
          if (name === 'main') return [{ options: { key: mainId } }, { options: { key: 'plugins' } }];
          if (name === 'sidebar.panellist') return [
            { options: { id: mainId, label: () => 'Original main panel' } },
            { options: { id: 'orphan' } },
            { options: { id: 'plugins' } },
          ];
          return [];
        },
      },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: selected }) },
        selectPanel: (id) => { selected = id; },
      },
    },
    querySelector: (selector) => mounted && selector === '[data-global-panel]' ? {} : null,
  });
  assert.equal(state.panel, undefined);
  assert.equal(state.api.snapshot().sections.length, 1);
  assert.equal(state.api.snapshot().sections[0].label, 'Original main panel');
  assert.equal(state.api.select('orphan'), false);
  assert.equal(state.api.select('plugins'), false);
  assert.equal(state.api.select(mainId), true);
  assert.equal(selected, mainId);
  assert.equal(state.api.snapshot().ready, false);
  mounted = true;
  for (let i = 0; i < 4 && i < timers.length && !state.api.snapshot().ready; i++) timers[i]();
  assert.equal(state.api.snapshot().ready, true);
}

/*
 * 会话头弹窗（mode `session-header`）：
 *   · 只认 pack 补丁写入的 `data-dshm-session-header-utilities="<sessionId>"`；
 *   · `ready` 必须等到这条会话的真实头上屏才置真（旧会话的属性值不同 ⇒ 不命中）；
 *   · `snapshot()` 沿用 surface 形状：`sections=[]`、`selected=''`。
 */
function checkSessionHeader(source) {
  let attempts = 0;
  const timers = [];
  let mounted = '';
  const fixture = {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 'fixture-session');
        attempts++;
        return attempts > 1;
      },
      setTimeout: (run) => timers.push(run),
      clearTimeout: () => {},
    },
    querySelector: (selector) => mounted && selector.includes('data-dshm-session-header-utilities="' + mounted + '"') ? {} : null,
  };
  const state = boot(source, 'session-header', fixture);
  assert.equal(state.panel, undefined);
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.mode, 'session-header');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.sections.length, 0);
  assert.equal(snapshot.selected, '');
  // 旧会话残留的头（另一个属性值）不能点亮 ready。
  mounted = 'stale-session';
  for (let i = 0; i < 8 && i < timers.length && !state.api.snapshot().ready; i++) timers[i]();
  assert.equal(state.api.snapshot().ready, false);
  // 目标会话真实头上屏后才有 ready；有界重试只调一次上屏接口。
  mounted = 'fixture-session';
  for (let i = 0; i < 8 && i < timers.length && !state.api.snapshot().ready; i++) timers[i]();
  snapshot = state.api.snapshot();
  assert.equal(attempts, 2);
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.sections.length, 0);
  assert.equal(snapshot.selected, '');
  assert.equal(snapshot.sessionId, 'fixture-session');
  assert.equal(state.api.select('anything'), false);
}

/** 缺会话 id 的会话头弹窗：不进入等待，直接落 `missing-session`。 */
function checkSessionHeaderMissing(source) {
  const state = boot(source, 'session-header', {
    globals: {
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => { throw new Error('missing-session must not schedule a retry'); },
      clearTimeout() {},
    },
    querySelector: () => null,
  });
  const snapshot = state.api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'missing-session');
}

/*
 * ROOT 浮层（mode `shell-overlay`）：
 *   · 只用 stock `ctx.contextMenus.open({kind:'sessionHeader', value:{sessionId}}, point)` 开菜单；
 *   · `ready` 要"台账目标就是这条会话"且 `[data-context-menu][role="menu"]` 真的在屏；
 *   · 上屏过一次后转终态 ⇒ 短宽限内回来就撤销，仍是终态才 `closeRequested`，随后不再排表；
 *   · `snapshot()` 沿用 surface 形状（`sections=[]`、`selected=''`），`select()` 恒 false。
 */
function checkShellOverlay(source) {
  const timers = [];
  let nextId = 1;
  let marker = false;
  let target = { kind: 'sessionHeader', value: { sessionId: 'fixture-session' } };
  const listeners = new Set();
  const opened = [];
  const menus = {
    active: {
      getSnapshot: () => target,
      subscribe: (run) => {
        listeners.add(run);
        return () => { listeners.delete(run); };
      },
    },
    registeredKinds: { getSnapshot: () => ['sessionHeader'] },
    open: (t, point) => { opened.push({ target: t, point }); },
    close: () => { opened.push({ closed: true }); },
  };
  const state = boot(source, 'shell-overlay', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      innerWidth: 80,
      innerHeight: 160,
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 'fixture-session');
        return true;
      },
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
    },
    ctx: { contextMenus: menus },
    querySelector: (selector) => marker && selector === '[data-context-menu][role="menu"]' ? {} : null,
    documentBody: {},
  });
  const runNext = () => {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) return false;
    timer.done = true;
    timer.run();
    return true;
  };
  const fire = () => { for (const run of Array.from(listeners)) run(); };

  assert.equal(state.panel, undefined);
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.mode, 'shell-overlay');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.sections.length, 0);
  assert.equal(snapshot.selected, '');
  // 只有 stock open，而且目标/开点都是显式给的。
  assert.equal(opened.length, 1);
  assert.equal(opened[0].target.kind, 'sessionHeader');
  assert.equal(opened[0].target.value.sessionId, 'fixture-session');
  assert.equal(opened[0].point.x, 40);
  assert.equal(opened[0].point.y, 80);
  assert.equal(state.api.select('sessionHeader'), false);

  // 浏览器异步解析菜单内容时，复查只等待上屏，原版 open 只调用一次。
  assert.equal(runNext(), true);
  assert.equal(runNext(), true);
  assert.equal(opened.length, 1);
  assert.equal(state.api.snapshot().ready, false);
  marker = true;
  assert.equal(runNext(), true);
  snapshot = state.api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.sessionId, 'fixture-session');

  // 终态 → 宽限内又上屏：不判结束（覆盖退出动画 / toast 换面）。
  target = null;
  marker = false;
  fire();
  assert.equal(state.api.snapshot().ready, false);
  target = { kind: 'sessionHeader', value: { sessionId: 'fixture-session' } };
  marker = true;
  fire();
  assert.equal(state.api.snapshot().ready, true);
  assert.equal(state.api.snapshot().closeRequested, false);

  // 再转终态并走完宽限：closeRequested 为真，之后不再排任何定时器。
  target = null;
  marker = false;
  fire();
  assert.equal(runNext(), true, 'grace timer must be pending');
  assert.equal(state.api.snapshot().closeRequested, true);
  assert.equal(runNext(), false, 'no polling after close');
  assert.equal(listeners.size, 0, 'watch must be released after close');
  assert.equal(opened.length, 1, 'the same document must only initiate one menu');
}

/** 缺会话 / 缺 provider：落明确原因，不空转、不抛。 */
function checkShellOverlayErrors(source) {
  const missing = boot(source, 'shell-overlay', {
    ctx: {},
    globals: {
      setTimeout: () => { throw new Error('missing-session must not schedule a retry'); },
      clearTimeout() {},
    },
  });
  assert.equal(missing.api.snapshot().ready, false);
  assert.equal(missing.api.snapshot().error, 'missing-session');

  // provider 迟到：有界重试等到预算用尽，仍是明确原因、ready 保持 false。
  const timers = [];
  let nextId = 1;
  const noProvider = boot(source, 'shell-overlay', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
    },
  });
  for (let spins = 0; spins < 64; spins += 1) {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) break;
    timer.done = true;
    timer.run();
  }
  assert.equal(noProvider.api.snapshot().ready, false);
  assert.equal(noProvider.api.snapshot().error, 'context-menu-unavailable');
  assert.equal(timers.length <= 21, true, 'retry budget must stay bounded');
}

/*
 * ArkUI 菜单投影（mode `native-menu`）：
 *   · 只用 `ctx.contextMenus.resolve(...)`，**绝不 open**（Web 菜单不能和 ArkUI 菜单叠）；
 *   · `ready` 等 `resolution.ready` 落定且投影出至少一条项；`source.subscribe` 后现算表更新；
 *   · `menuItems` 压平保留顺序 / 分隔标记 / 子项 parentId / disabled / checked / iconKey；
 *   · 选中启用叶子只调一次 `resolution.select(id)` 并 `dispose()`（stock 也是选中即 dispose）；
 *   · 选中后先等原版效果：toast（`role=alert`）只读 ⇒ `overlayInteractive=false`，
 *     modal（`role=dialog[aria-modal]`）⇒ true；效果消退走短宽限后 `closeRequested`。
 */
function checkNativeMenu(source) {
  const timers = [];
  let nextId = 1;
  let resolveCalls = 0;
  let openCalls = 0;
  let selectCalls = [];
  let disposed = 0;
  let toast = false;
  let modal = false;
  let menuPopup = false;
  let observer = null;
  const listeners = new Set();
  const views = [
    { id: 'p/rename', label: 'Rename', commandId: 'session.rename' },
    { id: 'p/export', label: 'Export', separatorBefore: true, children: [
      { id: 'p/export/pdf', label: 'PDF', icon: { key: 'file', src: 'https://example.invalid/file.svg' } },
      { id: 'p/export/zip', label: 'Zip', disabled: true },
    ] },
    { id: 'p/archive', label: 'Archive', disabled: true, checked: true, danger: true },
  ];
  let shortcutRows = [{ id: 'session.rename', keys: ['Ctrl', 'Alt', 'G'] }];
  const shortcutListeners = new Set();
  const resolution = {
    source: {
      getSnapshot: () => views,
      subscribe: (run) => { listeners.add(run); return () => { listeners.delete(run); }; },
    },
    ready: { then: (run) => { run(); } },
    select: (id) => { selectCalls.push(id); },
    dispose: () => { disposed += 1; },
  };
  const state = boot(source, 'native-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 'fixture-session');
        return true;
      },
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
      MutationObserver: class {
        constructor(run) { this.run = run; observer = this; }
        observe() {}
        disconnect() { observer = null; }
      },
    },
    ctx: {
      shortcuts: {
        catalog: {
          getSnapshot: () => shortcutRows,
          subscribe: (run) => {
            shortcutListeners.add(run);
            return () => { shortcutListeners.delete(run); };
          },
        },
      },
      contextMenus: {
        active: { getSnapshot: () => (menuPopup ? { kind: 'sessionHeader', value: { sessionId: 'fixture-session' } } : null) },
        registeredKinds: { getSnapshot: () => ['sessionHeader'] },
        open: () => { openCalls += 1; },
        resolve: (target) => {
          resolveCalls += 1;
          assert.equal(target.kind, 'sessionHeader');
          assert.equal(target.value.sessionId, 'fixture-session');
          return resolution;
        },
      },
    },
    querySelector: (selector) => {
      if (selector === '[role="dialog"][aria-modal="true"]') return modal ? {} : null;
      if (selector === '[role="alert"][style*="--dsh-toast-hold"]') return toast ? {} : null;
      if (selector === '[data-context-menu][role="menu"]') return menuPopup ? {} : null;
      return null;
    },
    documentBody: {},
  });
  const runNext = () => {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) return false;
    timer.done = true;
    timer.run();
    return true;
  };

  assert.equal(state.panel, undefined);
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.mode, 'native-menu');
  assert.equal(snapshot.ready, true, 'a synchronous source table must project immediately');
  assert.equal(snapshot.sections.length, 0);
  assert.equal(snapshot.selected, '');
  assert.equal(snapshot.menuOpen, true);
  assert.equal(snapshot.overlayVisible, false);
  assert.equal(snapshot.overlayInteractive, false);
  assert.equal(resolveCalls, 1, 'exactly one resolution per mount');
  assert.equal(openCalls, 0, 'native projection must never open the Web menu');
  assert.equal(runNext(), false, 'no retry timer once the menu resolved');
  assert.equal(JSON.stringify(snapshot.menuItems.map((row) => [row.id, row.parentId, row.hasChildren])),
    JSON.stringify([['p/rename', '', false], ['p/export', '', true], ['p/export/pdf', 'p/export', false],
      ['p/export/zip', 'p/export', false], ['p/archive', '', false]]));
  assert.equal(snapshot.menuItems[1].separatorBefore, true);
  assert.equal(snapshot.menuItems[2].iconKey, 'file');
  assert.equal(Object.prototype.hasOwnProperty.call(snapshot.menuItems[2], 'iconSrc'), false,
    'projection must not leak an arbitrary icon URL');
  assert.equal(snapshot.menuItems[3].disabled, true);
  assert.equal(snapshot.menuItems[4].checked, true);
  assert.equal(snapshot.menuItems[4].danger, true);
  // stock commandId 原样交给原生：有命令的行带真实 id，没命令的行是空串。
  assert.equal(snapshot.menuItems[0].commandId, 'session.rename');
  assert.equal(snapshot.menuItems[1].commandId, '');
  assert.equal(snapshot.menuItems[2].commandId, '');
  assert.equal(snapshot.menuItems[0].shortcutLabel, 'Ctrl Alt G');
  assert.equal(snapshot.menuItems[1].shortcutLabel, '');
  assert.equal(shortcutListeners.size, 1, 'the open menu must subscribe to the shortcut catalog');

  // 只靠 catalog 订阅刷新已开菜单：不重新 resolve、不重新打开。
  shortcutRows = [{ id: 'session.rename', keys: ['Ctrl', 'G'] }];
  for (const run of Array.from(shortcutListeners)) run();
  snapshot = state.api.snapshot();
  assert.equal(snapshot.menuItems[0].shortcutLabel, 'Ctrl G');
  assert.equal(snapshot.menuItems[1].shortcutLabel, '');
  assert.equal(snapshot.menuItems[0].commandId, 'session.rename', 'a keycap refresh must keep the stock commandId');
  assert.equal(resolveCalls, 1, 'a shortcut update must not resolve the menu again');

  // 子项、禁用项都不是可执行叶子。
  assert.equal(state.api.select('p/export'), false);
  assert.equal(state.api.select('p/export/zip'), false);
  assert.equal(state.api.select('missing'), false);
  assert.equal(selectCalls.length, 0);
  assert.equal(menuPopup, false);

  // toast 只读：原生输入不被占用。
  toast = true;
  assert.equal(state.api.select('p/rename'), true);
  assert.deepEqual(selectCalls, ['p/rename']);
  assert.equal(disposed, 1, 'selection must dispose the occurrence once');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.selected, 'p/rename');
  assert.equal(snapshot.menuOpen, false);
  assert.equal(snapshot.menuItems.length, 0);
  assert.equal(snapshot.overlayVisible, true);
  assert.equal(snapshot.overlayInteractive, false);
  assert.equal(snapshot.closeRequested, false);
  // 宽限不该在 toast 还在时判死（先跑掉已排的宽限）。
  while (runNext()) { if (state.api.snapshot().closeRequested === true) break; }
  assert.equal(state.api.snapshot().closeRequested, false);
  // toast 消退 ⇒ 短宽限后结束。
  toast = false;
  observer.run();
  assert.equal(state.api.snapshot().overlayVisible, false);
  assert.equal(runNext(), true, 'grace timer must be pending after the overlay leaves');
  assert.equal(state.api.snapshot().closeRequested, true);
  assert.equal(state.api.snapshot().overlayInteractive, false);
  assert.equal(listeners.size, 0, 'watch must be released after close');

  // 同一张表第二次选中不再执行（occurrence 已释放、已关闭）。
  assert.equal(state.api.select('p/rename'), false);
  assert.deepEqual(selectCalls, ['p/rename']);
  assert.equal(runNext(), false, 'no polling after close');

  // modal 是可交互的原版弹窗；空表给出 `menu-empty` 让原生回退 shell-overlay。
  const modalState = boot(source, 'native-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => -1,
      clearTimeout() {},
    },
    ctx: {
      contextMenus: {
        registeredKinds: { getSnapshot: () => ['sessionHeader'] },
        resolve: () => ({
          source: { getSnapshot: () => [{ id: 'p/open', label: 'Open' }], subscribe: () => () => {} },
          ready: { then: (run) => { run(); } },
          select: () => {},
          dispose: () => {},
        }),
      },
    },
    querySelector: (selector) => selector === '[role="dialog"][aria-modal="true"]' ? {} : null,
  });
  assert.equal(modalState.api.snapshot().ready, true);
  assert.equal(modalState.api.snapshot().overlayInteractive, false, 'no effects before selection');
  assert.equal(modalState.api.select('p/open'), true);
  assert.equal(modalState.api.snapshot().overlayVisible, true);
  assert.equal(modalState.api.snapshot().overlayInteractive, true, 'an original modal stays interactive');
  assert.equal(modalState.api.snapshot().closeRequested, false);

  const emptyState = boot(source, 'native-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => -1,
      clearTimeout() {},
    },
    ctx: {
      contextMenus: {
        registeredKinds: { getSnapshot: () => ['sessionHeader'] },
        resolve: () => ({
          source: { getSnapshot: () => [], subscribe: () => () => {} },
          ready: { then: (run) => { run(); } },
          select: () => {},
          dispose: () => {},
        }),
      },
    },
  });
  assert.equal(emptyState.api.snapshot().ready, false);
  assert.equal(emptyState.api.snapshot().error, 'menu-empty');
}

/** 缺会话 / 缺 provider：落明确原因，不排表、不抛。 */
function checkNativeMenuErrors(source) {
  const missing = boot(source, 'native-menu', {
    globals: {
      setTimeout: () => { throw new Error('missing-session must not schedule a retry'); },
      clearTimeout() {},
    },
    ctx: {},
  });
  assert.equal(missing.api.snapshot().ready, false);
  assert.equal(missing.api.snapshot().error, 'missing-session');
  assert.equal(missing.api.select('p/rename'), false);
}

/*
 * 跨 realm 数组归一：`runInNewContext` 里产生的数组属于另一个 realm，Node 24 的
 * deepStrictEqual 会比较原型，结构相同也会判不等。这里一律在宿主 realm 用
 * Array.from 重建普通数组再比对 —— 长度、顺序与逐项内容仍是全等断言，没有放宽。
 */
function owned(value, project = (item) => item) {
  return Array.from(value, project);
}

/*
 * 浏览器伴随命令菜单（mode `command-menu`）：
 *   · 精确绑定 __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__，采纳被拒时有界重发，
 *     成功后不再重复 openSessionOnce；
 *   · 用 toggleSource('command', hit) 开原版候选，pending 如实报 loading，空表报 menu-empty；
 *   · 候选 / popup 选项 / 确认门三态都投影成同一张扁平行；
 *   · 候选交 pick(source,index)，选项交 popup.select(filteredIndex)，确认门交原版方法；
 *   · submitting 期间不提前 closeRequested；选项顺序遵守 pinned popup.ts 的 group 顺序；
 *   · 全程不抓 DOM、不调输入事件（actx.bail 一调就抛）。
 */
function checkCommandMenu(source) {
  const timers = [];
  let nextId = 1;
  const scopeCalls = [];
  const adoptCalls = [];
  const toggleCalls = [];
  const pickCalls = [];
  const selectCalls = [];
  const confirmCalls = [];
  let retryCalls = 0;
  const menuListeners = new Set();
  const popupListeners = new Set();
  let menuState = { open: false, hit: null, generation: 0, groups: [], highlight: null };
  let currentPopup = {
    open: false, command: null, status: 'pending', options: [], search: '',
    searchLabels: null, active: 0, submitting: false, confirming: null, acknowledged: false, error: null,
  };
  const fireMenu = () => { for (const run of Array.from(menuListeners)) run(); };
  const firePopup = () => { for (const run of Array.from(popupListeners)) run(); };
  const setMenu = (next) => { menuState = next; fireMenu(); };
  const setPopup = (next) => { currentPopup = next; firePopup(); };

  const actx = {
    bail: () => { throw new Error('command-menu must not dispatch synthetic input'); },
    get: () => undefined,
  };
  const controller = {
    menu: {
      getSnapshot: () => menuState,
      subscribe: (run) => { menuListeners.add(run); return () => { menuListeners.delete(run); }; },
    },
    toggleSource: (name, hit) => {
      toggleCalls.push({ name, hit });
      setMenu({ open: true, hit, generation: 1, groups: [{ source: 'command', status: 'pending', items: [] }], highlight: null });
    },
    pick: (group, index) => {
      pickCalls.push([group, index]);
      if (index === 0) {
        setPopup({ ...currentPopup, open: true, command: 'model', status: 'pending', options: [], search: '', submitting: false, confirming: null, acknowledged: false, error: null });
        setMenu({ open: false, hit: null, generation: 1, groups: [], highlight: null });
        return;
      }
      setMenu({ open: false, hit: null, generation: 1, groups: [], highlight: null });
    },
  };
  const popup = {
    state: {
      getSnapshot: () => currentPopup,
      subscribe: (run) => { popupListeners.add(run); return () => { popupListeners.delete(run); }; },
    },
    retry: () => { retryCalls += 1; setPopup({ ...currentPopup, status: 'pending', error: null }); },
    acknowledge: (value) => { setPopup({ ...currentPopup, acknowledged: value === true }); },
    cancelConfirmation: () => { setPopup({ ...currentPopup, confirming: null, acknowledged: false }); },
    confirm: () => {
      confirmCalls.push(true);
      setPopup({ ...currentPopup, confirming: null, acknowledged: false, submitting: true });
      return Promise.resolve();
    },
    select: (index) => {
      selectCalls.push(index);
      const option = orderedOptions(currentPopup.options)[index];
      if (option !== undefined && option.confirmation !== undefined) {
        setPopup({ ...currentPopup, confirming: option, acknowledged: false, error: null });
        return;
      }
      setPopup({ ...currentPopup, submitting: true });
    },
  };
  const sessions = {
    scope: (id) => { scopeCalls.push(id); return id === 'fixture-session' ? actx : undefined; },
  };
  const inputTriggers = {
    sessionOf: (candidate) => {
      assert.equal(candidate, actx);
      return controller;
    },
  };
  const commandUi = {
    popupFor: (candidate) => {
      assert.equal(candidate, actx);
      return popup;
    },
  };
  const state = boot(source, 'command-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => { adoptCalls.push(id); return true; },
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
    },
    ctx: {
      get: (name) => name === 'sessions' ? sessions
        : name === 'inputTriggers' ? inputTriggers
          : name === 'commandUi' ? commandUi : undefined,
    },
    querySelector: (selector) => {
      if (selector.startsWith('style[data-plugin-css=')) return null;
      throw new Error('command-menu must not scrape the DOM');
    },
  });
  assert.equal(state.panel, undefined);

  const orderedOptions = (options) => {
    const groups = new Map();
    for (const option of options) {
      const key = option.group === undefined ? '' : option.group.name;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(option);
    }
    return [...groups.values()].flat();
  };
  const runNext = () => {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) return false;
    timer.done = true;
    timer.run();
    return true;
  };

  // 精确会话 + 只 adopt 一次 + 候选已开但尚 loading（如实、不伪造行）。
  assert.deepEqual(scopeCalls, ['fixture-session']);
  assert.deepEqual(adoptCalls, ['fixture-session']);
  assert.equal(toggleCalls.length, 1);
  assert.equal(toggleCalls[0].name, 'command');
  assert.equal(toggleCalls[0].hit.trigger, '/');
  assert.equal(toggleCalls[0].hit.query, '');
  assert.equal(toggleCalls[0].hit.position, 'leading');
  assert.equal(toggleCalls[0].hit.span.draftRev, 0);
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.mode, 'command-menu');
  assert.equal(snapshot.menuOpen, true);
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.menuItems.length, 0);
  assert.equal(snapshot.closeRequested, false);
  assert.equal(timers.length, 1, 'only the single bounded load timer may be pending');

  const contributions = [
    { name: 'model', label: 'Switch model', description: 'Original /model row' },
    { name: 'clear', label: 'Clear' },
    { name: 'goal', label: 'Goal', section: 'Commands' },
  ];
  // pending 组保留旧行但一律不可选（stale-while-revalidate）。
  setMenu({ ...menuState, groups: [{ source: 'command', status: 'pending', items: contributions }] });
  snapshot = state.api.snapshot();
  assert.equal(snapshot.menuItems.length, 3);
  assert.equal(snapshot.menuItems[0].id, 'cmd:command:0');
  assert.equal(snapshot.menuItems[1].id, 'cmd:command:1');
  assert.equal(snapshot.menuItems[2].separatorBefore, true);
  assert.equal(snapshot.menuItems.every((row) => row.disabled === true), true);
  assert.equal(state.api.select('cmd:command:0'), false);
  assert.equal(pickCalls.length, 0);

  setMenu({ ...menuState, groups: [{ source: 'command', status: 'ready', items: contributions }] });
  snapshot = state.api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.menuItems[0].label, 'Switch model');
  assert.equal(snapshot.menuItems[0].detail, 'Original /model row');
  assert.equal(snapshot.menuItems[0].parentId, '');
  assert.equal(snapshot.menuItems[0].hasChildren, false);
  assert.equal(snapshot.menuItems.every((row) => row.disabled === false), true);
  assert.equal(state.api.select('missing'), false);
  assert.equal(state.api.select('cmd:command:9'), false);

  // 选 /model：只走原版 pick；popup 原版控制器打开后投影选项（pending 为空）。
  assert.equal(state.api.select('cmd:command:0'), true);
  assert.deepEqual(pickCalls, [['command', 0]]);
  snapshot = state.api.snapshot();
  assert.equal(snapshot.stage, 'options');
  assert.equal(snapshot.menuOpen, true);
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.menuItems.length, 0);

  const options = [
    { id: 'a', label: 'Alpha', detail: 'first', active: true, group: { name: 'g1', label: 'Group 1' } },
    { id: 'b', label: 'Beta', detail: 'second', group: { name: 'g2', label: 'Group 2' }, confirmation: {
      title: 'Risk', description: 'Original risk copy', acknowledgeLabel: 'I understand',
      cancelLabel: 'Back', confirmLabel: 'Use Beta',
    } },
    { id: 'c', label: 'Gamma', group: { name: 'g1', label: 'Group 1' } },
  ];
  setPopup({ ...currentPopup, status: 'ready', options, search: '' });
  snapshot = state.api.snapshot();
  assert.equal(snapshot.ready, true);
  // pinned popup.ts：g1 的 A/C 先成组，再是 g2 的 B；opt:2 必须指向 B。
  assert.deepEqual(owned(snapshot.menuItems, (row) => row.label), ['Alpha', 'Gamma', 'Beta']);
  assert.equal(snapshot.menuItems[0].checked, true);
  assert.equal(snapshot.menuItems[1].separatorBefore, false);
  assert.equal(snapshot.menuItems[2].separatorBefore, true);

  // 授权行之外的 id / 前置确认未勾选时 confirm 都不可执行。
  assert.equal(state.api.select('opt:9'), false);
  assert.equal(state.api.select('opt:2'), true); // Beta 带确认门
  assert.deepEqual(selectCalls, [2], 'the filtered index must follow the pinned group order');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.stage, 'confirm');
  assert.equal(snapshot.confirming, true);
  assert.equal(snapshot.confirmTitle, 'Risk');
  assert.deepEqual(owned(snapshot.menuItems, (row) => row.label), ['I understand', 'Back', 'Use Beta']);
  assert.equal(snapshot.menuItems[0].checked, false);
  assert.equal(snapshot.menuItems[2].disabled, true);
  assert.equal(state.api.select('gate:confirm'), false);
  assert.equal(confirmCalls.length, 0);

  // 勾选是原版 acknowledge 的回写；取消只退确认门、回到选项。
  assert.equal(state.api.select('gate:ack'), true);
  assert.equal(state.api.snapshot().menuItems[0].checked, true);
  assert.equal(state.api.snapshot().menuItems[2].disabled, false);
  assert.equal(state.api.select('gate:cancel'), true);
  assert.equal(state.api.snapshot().stage, 'options');
  assert.equal(state.api.snapshot().menuItems.length, 3);

  // 普通选项：submitting 期间保持打开；失败保留错误并可重试，成功后才 closeRequested。
  assert.equal(state.api.select('opt:0'), true);
  assert.deepEqual(selectCalls, [2, 0]);
  snapshot = state.api.snapshot();
  assert.equal(state.api.select('opt:1'), false, 'an in-flight original result must reject a second pick');
  assert.equal(snapshot.closeRequested, false, 'an in-flight original result must not close');
  assert.equal(snapshot.menuOpen, true);
  setPopup({ ...currentPopup, submitting: false, error: 'original failed' });
  snapshot = state.api.snapshot();
  assert.equal(snapshot.error, 'original failed');
  assert.equal(snapshot.closeRequested, false);
  // 加载失败的重试行也走原版 retry()，不伪造选项。
  setPopup({ ...currentPopup, status: 'failed', error: 'load failed' });
  snapshot = state.api.snapshot();
  assert.deepEqual(owned(snapshot.menuItems, (row) => row.id), ['popup:retry']);
  assert.equal(state.api.select('popup:retry'), true);
  assert.equal(retryCalls, 1);
  setPopup({ ...currentPopup, status: 'ready', error: null, options, submitting: true });
  assert.equal(state.api.snapshot().closeRequested, false);

  // 原版结算成功：popup 关闭（没有菜单）才报 closeRequested。
  setPopup({ ...currentPopup, open: false, submitting: false, status: 'pending', options: [], confirming: null, error: null });
  snapshot = state.api.snapshot();
  assert.equal(snapshot.menuOpen, false);
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.closeRequested, true);
  assert.equal(state.api.select('opt:0'), false);
  assert.equal(menuListeners.size, 1, 'subscription stays until the page tears down');

  // 确认门 confirm：同样要等原版 submitting 落定。
  const gateState = boot(source, 'command-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => -1,
      clearTimeout() {},
    },
    ctx: {
      get: (name) => name === 'sessions' ? { scope: () => actx }
        : name === 'inputTriggers' ? inputTriggers
          : name === 'commandUi' ? commandUi : undefined,
    },
    querySelector: () => null,
  });
  setMenu({ open: true, hit: null, generation: 1, groups: [{ source: 'command', status: 'ready', items: contributions }] });
  gateState.api.select('cmd:command:0');
  setPopup({ ...currentPopup, open: true, status: 'ready', options, search: '', submitting: false, confirming: null });
  gateState.api.select('opt:2');
  gateState.api.select('gate:ack');
  assert.equal(gateState.api.snapshot().menuItems[2].disabled, false);
  assert.equal(gateState.api.select('gate:confirm'), true);
  assert.equal(confirmCalls.length, 1);
  assert.equal(gateState.api.snapshot().closeRequested, false, 'confirm must wait for the original result');

  // 空候选：原版菜单自动关闭 ⇒ 明确 menu-empty + 终态，不伪造行。
  setPopup({ ...currentPopup, open: false, command: null, status: 'pending', options: [], search: '',
    submitting: false, confirming: null, acknowledged: false, error: null });
  const emptyState = boot(source, 'command-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => -1,
      clearTimeout() {},
    },
    ctx: {
      get: (name) => name === 'sessions' ? { scope: () => actx }
        : name === 'inputTriggers' ? inputTriggers
          : name === 'commandUi' ? commandUi : undefined,
    },
    querySelector: () => null,
  });
  setMenu({ open: false, hit: null, generation: 1, groups: [], highlight: null });
  const empty = emptyState.api.snapshot();
  assert.equal(empty.ready, false);
  assert.equal(empty.menuItems.length, 0);
  assert.equal(empty.error, 'menu-empty');
  assert.equal(empty.closeRequested, true);

  // 缺会话：直接报 missing-session，不排重试。
  const missing = boot(source, 'command-menu', {
    globals: {
      setTimeout: () => { throw new Error('missing-session must not schedule a retry'); },
      clearTimeout() {},
    },
    ctx: {},
  });
  assert.equal(missing.api.snapshot().error, 'missing-session');
  assert.equal(missing.api.select('cmd:command:0'), false);
}

/*
 * 迟到采纳（mode `command-menu`）：
 *   · `__DSHM_OPEN_WORKSPACE_SESSION__` 首帧返回 false 不算"已采纳"，不能提前绑定
 *     一个没上屏的 scope，必须停在同一有界窗口里重发；
 *   · 第二次返回 true 后才有 scope 绑定与 toggleSource，候选照常投影；
 *   · 两次重发都只认同一个精确会话 id。
 */
function checkCommandMenuLateAdoption(source) {
  const timers = [];
  let nextId = 1;
  const adoptCalls = [];
  const scopeCalls = [];
  const toggleCalls = [];
  const pickCalls = [];
  const listeners = new Set();
  let menuState = { open: false, hit: null, generation: 0, groups: [], highlight: null };
  const actx = { bail: () => { throw new Error('command-menu must not dispatch synthetic input'); } };
  const contributions = [
    { name: 'model', label: 'Switch model' },
    { name: 'clear', label: 'Clear' },
  ];
  const controller = {
    menu: {
      getSnapshot: () => menuState,
      subscribe: (run) => { listeners.add(run); return () => { listeners.delete(run); }; },
    },
    toggleSource: (name, hit) => {
      toggleCalls.push({ name, hit });
      menuState = { open: true, hit, generation: 1, groups: [{ source: 'command', status: 'ready', items: contributions }] };
      for (const run of Array.from(listeners)) run();
    },
    pick: (group, index) => { pickCalls.push([group, index]); },
  };
  const state = boot(source, 'command-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        adoptCalls.push(id);
        return adoptCalls.length > 1;
      },
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
    },
    ctx: {
      get: (name) => name === 'sessions' ? {
        scope: (id) => { scopeCalls.push(id); return actx; },
      } : name === 'inputTriggers' ? {
        sessionOf: (candidate) => { assert.equal(candidate, actx); return controller; },
      } : name === 'commandUi' ? { popupFor: () => null } : undefined,
    },
    querySelector: () => null,
  });
  const runNext = () => {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) return false;
    timer.done = true;
    timer.run();
    return true;
  };

  // 首帧：只发一次采纳、拿到 false；不绑定 scope、不开候选，只留一个重试节拍。
  assert.equal(state.panel, undefined);
  assert.deepEqual(adoptCalls, ['fixture-session']);
  assert.deepEqual(scopeCalls, [], 'a rejected adoption must not bind a scope');
  assert.equal(toggleCalls.length, 0);
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.menuOpen, false);
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.closeRequested, false);
  assert.equal(timers.length, 1, 'one bounded adoption retry must be pending');

  // 下一次节拍重发采纳并成功，之后才绑定、才开候选。
  assert.equal(runNext(), true);
  assert.deepEqual(adoptCalls, ['fixture-session', 'fixture-session']);
  assert.deepEqual(scopeCalls, ['fixture-session']);
  assert.equal(toggleCalls.length, 1);
  assert.equal(toggleCalls[0].name, 'command');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.stage, 'candidate');
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.menuOpen, true);
  assert.deepEqual(owned(snapshot.menuItems, (row) => row.id), ['cmd:command:0', 'cmd:command:1']);
  assert.deepEqual(owned(snapshot.menuItems, (row) => row.label), ['Switch model', 'Clear']);

  // 采纳成功后候选行照常交原版 pick(source,index)。
  assert.equal(state.api.select('cmd:command:1'), true);
  assert.deepEqual(pickCalls, [['command', 1]]);
}


/*
 * 命令菜单的"直接效果"（mode `command-menu`）：
 *   · 候选 pick 直接产生原版 modal/toast（没有 popupSelect 承接）时，菜单关闭不能
 *     立刻 closeRequested，必须先看 body 上的原版可见效果；
 *   · 选中之前即使 body 上已有 modal，也不报 overlay（no false overlay before action）；
 *   · modal 可交互、toast 只读；消退后才正常关闭；宽限内从未出现也正常关闭；
 *   · 真实 popupSelect 承接过的选中保持原语义：popup 结算即立刻关闭，不读 body 锚点。
 */
function checkCommandMenuDirectEffect(source) {
  const contributions = [
    { name: 'model', label: 'Switch model' },
    { name: 'feedback', label: 'Send feedback' },
  ];

  const makeFixture = (options = {}) => {
    const clock = { now: options.now ?? 1000 };
    const menuListeners = new Set();
    const popupListeners = new Set();
    const pickCalls = [];
    const selectCalls = [];
    let menuState = { open: false, hit: null, generation: 0, groups: [], highlight: null };
    let popupState = {
      open: false, command: null, status: 'pending', options: [], search: '',
      searchLabels: null, active: 0, submitting: false, confirming: null, acknowledged: false, error: null,
    };
    const effects = { modal: options.modal === true, toast: false };
    const fireMenu = () => { for (const run of Array.from(menuListeners)) run(); };
    const firePopup = () => { for (const run of Array.from(popupListeners)) run(); };
    const actx = { bail: () => { throw new Error('command-menu must not dispatch synthetic input'); } };
    const controller = {
      menu: {
        getSnapshot: () => menuState,
        subscribe: (run) => { menuListeners.add(run); return () => { menuListeners.delete(run); }; },
      },
      toggleSource: (name, hit) => {
        assert.equal(name, 'command');
        menuState = { open: true, hit, generation: 1, groups: [{ source: 'command', status: 'ready', items: contributions }], highlight: null };
        fireMenu();
      },
      pick: (group, index) => {
        pickCalls.push([group, index]);
        menuState = { open: false, hit: null, generation: 1, groups: [], highlight: null };
        if (index === 0) {
          // 真 popupSelect：后续关闭必须按原语义立刻收尾。
          popupState = { ...popupState, open: true, command: 'model', status: 'ready', options: [], search: '' };
          firePopup();
        }
        fireMenu();
      },
    };
    const popup = {
      state: {
        getSnapshot: () => popupState,
        subscribe: (run) => { popupListeners.add(run); return () => { popupListeners.delete(run); }; },
      },
      retry() {},
      acknowledge() {},
      cancelConfirmation() {},
      confirm() { return Promise.resolve(); },
      select: (index) => {
        selectCalls.push(index);
        popupState = { ...popupState, open: false };
        firePopup();
      },
    };
    const state = boot(source, 'command-menu', {
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: () => -1,
        clearTimeout() {},
        Date: { now: () => clock.now },
      },
      ctx: {
        get: (name) => name === 'sessions' ? { scope: () => actx }
          : name === 'inputTriggers' ? { sessionOf: () => controller }
            : name === 'commandUi' ? { popupFor: () => popup } : undefined,
      },
      querySelector: (selector) => {
        if (selector.startsWith('style[data-plugin-css=')) return null;
        if (selector === '[role="dialog"][aria-modal="true"]') return effects.modal ? {} : null;
        if (selector === '[role="alert"][style*="--dsh-toast-hold"]') return effects.toast ? {} : null;
        return null;
      },
    });
    const closePopup = () => {
      popupState = { ...popupState, open: false, command: null, status: 'pending' };
      firePopup();
    };
    return { state, effects, clock, pickCalls, selectCalls, closePopup };
  };

  // 候选 pick 直接上屏 modal：关闭后先保活，modal 可见时可交互，消退后才关闭。
  const feedback = makeFixture({ modal: true });
  let snapshot = feedback.state.api.snapshot();
  assert.equal(snapshot.menuOpen, true);
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.overlayVisible, false, 'no overlay may be reported before any pick');
  assert.equal(snapshot.overlayInteractive, false);
  feedback.effects.modal = false;
  assert.equal(feedback.state.api.select('cmd:command:1'), true);
  assert.deepEqual(feedback.pickCalls, [['command', 1]]);
  assert.deepEqual(feedback.selectCalls, [], 'a candidate pick must not select a popup option');
  snapshot = feedback.state.api.snapshot();
  assert.equal(snapshot.menuOpen, false);
  assert.equal(snapshot.overlayVisible, false);
  assert.equal(snapshot.closeRequested, false, 'a picked direct effect must keep the surface alive');
  feedback.effects.modal = true;
  snapshot = feedback.state.api.snapshot();
  assert.equal(snapshot.overlayVisible, true);
  assert.equal(snapshot.overlayInteractive, true, 'an original modal stays interactive');
  assert.equal(snapshot.closeRequested, false);
  feedback.effects.modal = false;
  snapshot = feedback.state.api.snapshot();
  assert.equal(snapshot.overlayVisible, false);
  assert.equal(snapshot.closeRequested, true, 'a once-visible effect closes normally after it leaves');
  assert.equal(feedback.state.api.select('cmd:command:0'), false);

  // toast 只读 ⇒ 不占用原生输入，消退后关闭。
  const toast = makeFixture();
  assert.equal(toast.state.api.select('cmd:command:1'), true);
  toast.effects.toast = true;
  snapshot = toast.state.api.snapshot();
  assert.equal(snapshot.overlayVisible, true);
  assert.equal(snapshot.overlayInteractive, false, 'a toast stays passive');
  assert.equal(snapshot.closeRequested, false);
  toast.effects.toast = false;
  snapshot = toast.state.api.snapshot();
  assert.equal(snapshot.overlayVisible, false);
  assert.equal(snapshot.closeRequested, true);

  // 宽限内从未出现过效果：到点后按原语义关闭。
  const expired = makeFixture();
  assert.equal(expired.state.api.select('cmd:command:1'), true);
  assert.equal(expired.state.api.snapshot().closeRequested, false);
  expired.clock.now += 4000;
  assert.equal(expired.state.api.snapshot().closeRequested, true);

  // 真实 popupSelect 承接过：popup 结算立刻关闭，即使 body 上有 modal 也不当成效果。
  const projected = makeFixture({ modal: true });
  assert.equal(projected.state.api.select('cmd:command:0'), true);
  snapshot = projected.state.api.snapshot();
  assert.equal(snapshot.stage, 'options');
  assert.equal(snapshot.menuOpen, true);
  assert.equal(snapshot.overlayVisible, false, 'a projected popupSelect must not read body effects');
  assert.equal(snapshot.closeRequested, false);
  projected.closePopup();
  snapshot = projected.state.api.snapshot();
  assert.equal(snapshot.closeRequested, true, 'a settled popupSelect closes immediately');
  assert.equal(snapshot.overlayVisible, false);
  assert.equal(snapshot.overlayInteractive, false);
}

/*
 * 原版 `/file` handoff（mode `command-menu`）：
 *   · 钩子只在本模式作用域内注册，退出即摘；其它模式完全看不到；
 *   · 只有原版候选名恰好是 `file` 的授权 `pick` 窗口内返回一次 true，重复调用必落下；
 *   · 非 file 候选、pick 抛错（有无钩子）都不留授权；宽限/原版路径不受影响；
 *   · 快照只多一个 `attachmentRequested` 布尔与既有 `sessionId`，不透出候选 name/文件数据。
 */
function checkCommandMenuFilePick(source) {
  const hookName = '__DSHM_NATIVE_PLUGIN_FILE_PICK__';
  for (const mode of ['settings', 'native-menu', 'shell-overlay']) {
    const outside = boot(source, mode);
    assert.equal(outside.sandbox[hookName], undefined, 'the /file hook may only exist in command-menu');
  }

  const contributions = [
    { name: 'model', label: 'Switch model' },
    { name: 'file', label: 'Attach file' },
  ];

  const makeFixture = (behavior = {}) => {
    const listeners = new Set();
    const pickCalls = [];
    const hookCalls = [];
    const draftHandlers = new Map();
    const draftResults = [];
    const draftDisposals = [];
    let menuState = { open: false, hit: null, generation: 0, groups: [], highlight: null };
    let state;
    const actx = {
      bail: () => { throw new Error('command-menu must not dispatch synthetic input'); },
      on: (eventName, handler) => {
        draftHandlers.set(eventName, handler);
        return () => {
          if (draftHandlers.get(eventName) === handler) draftHandlers.delete(eventName);
          draftDisposals.push(eventName);
        };
      },
    };
    const controller = {
      menu: {
        getSnapshot: () => menuState,
        subscribe: (run) => { listeners.add(run); return () => { listeners.delete(run); }; },
      },
      toggleSource: (name, hit) => {
        assert.equal(name, 'command');
        menuState = { open: true, hit, generation: 1, groups: [{ source: 'command', status: 'ready', items: contributions }], highlight: null };
        for (const run of Array.from(listeners)) run();
      },
      pick: (group, index) => {
        pickCalls.push([group, index]);
        menuState = { open: false, hit: null, generation: 1, groups: [], highlight: null };
        for (const run of Array.from(listeners)) run();
        for (const request of behavior.drafts ?? []) {
          const handler = draftHandlers.get(request.event);
          draftResults.push(typeof handler === 'function' ? handler(request.payload) : 'missing');
        }
        if (behavior.throwWithoutHook === true) throw new Error('original pick failed');
        const hook = state.sandbox[hookName];
        hookCalls.push(hook());
        if (behavior.callTwice === true) hookCalls.push(hook());
      },
    };
    state = boot(source, 'command-menu', {
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: () => -1,
        clearTimeout() {},
      },
      ctx: {
        get: (name) => name === 'sessions' ? { scope: () => actx }
          : name === 'inputTriggers' ? { sessionOf: () => controller }
            : name === 'commandUi' ? { popupFor: () => null } : undefined,
      },
      querySelector: () => null,
    });
    return { state, pickCalls, hookCalls, draftHandlers, draftResults, draftDisposals };
  };

  // 真实 /file 行：钩子恰放行一次，快照只报布尔 + 既有会话，第二次调用落下。
  const attached = makeFixture({ callTwice: true });
  assert.equal(typeof attached.state.sandbox[hookName], 'function');
  let snapshot = attached.state.api.snapshot();
  assert.equal(snapshot.attachmentRequested, false, 'no request before any pick');
  assert.equal('name' in snapshot.menuItems[0], false, 'candidate internals must not leak into the snapshot');
  assert.equal(attached.state.api.select('cmd:command:1'), true);
  assert.deepEqual(attached.pickCalls, [['command', 1]]);
  assert.deepEqual(attached.hookCalls, [true, false], 'one authorization must allow exactly one request');
  snapshot = attached.state.api.snapshot();
  assert.equal(snapshot.attachmentRequested, true);
  assert.equal(snapshot.sessionId, 'fixture-session');
  assert.equal(attached.state.sandbox[hookName](), false, 'a consumed request must not stay authorized');

  // 非 file 候选：授权窗不开，钩子一律落下，快照不报附件请求。
  const model = makeFixture({ callTwice: true });
  assert.equal(model.state.api.select('cmd:command:0'), true);
  assert.deepEqual(model.hookCalls, [false, false]);
  assert.equal(model.state.api.snapshot().attachmentRequested, false);

  // pick 抛错且没碰钩子：finally 必须清掉授权，之后调用仍落下。
  const failed = makeFixture({ throwWithoutHook: true });
  assert.equal(failed.state.api.select('cmd:command:1'), false);
  assert.equal(failed.state.api.snapshot().error, 'command-select-failed');
  assert.equal(failed.state.sandbox[hookName](), false, 'authorization must be cleared in finally');

  // 作用域退出：钩子摘除，快照请求位复位。
  const scoped = makeFixture();
  assert.equal(typeof scoped.state.sandbox[hookName], 'function');
  assert.equal(scoped.state.cleanups.length, 1);
  scoped.state.cleanups[0]();
  assert.equal(scoped.state.sandbox[hookName], undefined, 'the hook must be removed with the command-menu scope');
  assert.equal(scoped.state.api.snapshot().attachmentRequested, false);

  // 原版输入结果：pick 期间同 span 的 slash claim 只采纳一次，监听器随 pick 摘除。
  const claim = makeFixture({
    drafts: [{
      event: 'slash/input-begin-command',
      payload: { span: { start: 0, end: 0, draftRev: 0 }, claim: { name: 'model' } },
    }],
  });
  assert.equal(claim.state.api.select('cmd:command:0'), true);
  assert.deepEqual(claim.draftResults, [true], 'a matching claim must be captured exactly once');
  assert.equal(claim.draftHandlers.size, 0, 'input listeners must be disposed after pick');
  assert.equal(claim.draftDisposals.length, 2);
  snapshot = claim.state.api.snapshot();
  assert.equal(snapshot.commandDraftKind, 'claim');
  assert.equal(snapshot.commandDraftText, 'model');
  assert.equal(snapshot.commandDraftContinue, false);
  assert.equal(snapshot.closeRequested, true);

  // 不同 span、不同 claim 名一律忽略；随后同 span 的 text 原样保留 continue。
  const drafts = makeFixture({
    drafts: [
      { event: 'slash/input-insert-text', payload: { span: { start: 0, end: 1, draftRev: 0 }, text: 'ignored' } },
      { event: 'slash/input-begin-command', payload: { span: { start: 0, end: 0, draftRev: 0 }, claim: { name: 'file' } } },
      { event: 'slash/input-insert-text', payload: { span: { start: 0, end: 0, draftRev: 0 }, text: '继续\n第二行', continue: true } },
    ],
  });
  assert.equal(drafts.state.api.select('cmd:command:0'), true);
  assert.deepEqual(drafts.draftResults, [undefined, undefined, true], 'mismatched span and claim must be ignored before one capture');
  assert.equal(drafts.draftHandlers.size, 0, 'input listeners must be disposed after pick');
  assert.deepEqual(owned(drafts.draftDisposals).sort(), ['slash/input-begin-command', 'slash/input-insert-text']);
  snapshot = drafts.state.api.snapshot();
  assert.equal(snapshot.commandDraftKind, 'text');
  assert.equal(snapshot.commandDraftText, '继续\n第二行');
  assert.equal(snapshot.commandDraftContinue, true);
  assert.equal(snapshot.closeRequested, true);
  assert.equal(snapshot.attachmentRequested, false);
}

/*
 * 捕获目标（native-menu）：侧栏 `session` / `workspace` 行必须按原生写入的
 * `{kind,value}` 精确解析，不把活动会话换进来，也不调用嵌入接口。
 */
function checkNativeMenuCapturedTargets(source) {
  const cases = [
    {
      raw: { kind: 'session', value: { sessionId: 'row-session', displayTitle: 'Row title' } },
      id: 'row-session', sessionId: 'row-session',
      views: [
        { id: 's/rename', label: 'Rename' },
        { id: 's/archive', label: 'Archive', danger: true, separatorBefore: true },
      ],
      action: 's/rename', danger: 's/archive',
    },
    {
      raw: { kind: 'workspace', value: { workspaceId: 'row-workspace', path: '/tmp/row', displayTitle: 'Row workspace' } },
      id: 'row-workspace', sessionId: '',
      views: [
        { id: 'w/rename', label: 'Rename' },
        { id: 'w/delete', label: 'Delete', danger: true, separatorBefore: true },
      ],
      action: 'w/rename', danger: 'w/delete',
    },
    {
      raw: { kind: 'session', value: { sessionId: 'custom-session', displayTitle: 'Custom row' } },
      id: 'custom-session', sessionId: 'custom-session',
      views: [],
      legacy: true,
    },
  ];
  for (const item of cases) {
    const timers = [];
    let nextId = 1;
    let resolveCalls = 0;
    let openCalls = 0;
    let adoptCalls = 0;
    let disposed = 0;
    const selectCalls = [];
    const resolution = {
      source: {
        getSnapshot: () => item.views,
        subscribe: () => () => {},
      },
      ready: { then: (run) => { run(); } },
      select: (id) => { selectCalls.push(id); },
      dispose: () => { disposed += 1; },
    };
    const state = boot(source, 'native-menu', {
      globals: {
        __DSHM_NATIVE_PLUGIN_MENU_TARGET__: item.raw,
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'active-session',
        __DSHM_OPEN_WORKSPACE_SESSION__: () => { adoptCalls += 1; throw new Error('sidebar targets must not adopt'); },
        setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
        clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
      },
      ctx: {
        slots: {
          entriesOfSlot: (name) => (item.legacy === true && name === 'sidebar.workspaces.session.menu.item')
            ? [{ options: { id: 'qa-custom' } }]
            : [],
          subscribe: () => () => {},
        },
        contextMenus: {
          active: { getSnapshot: () => null, subscribe: () => () => {} },
          registeredKinds: { getSnapshot: () => ['sessionHeader', 'session', 'workspace'] },
          open: () => { openCalls += 1; },
          resolve: (target) => {
            resolveCalls += 1;
            assert.equal(target.kind, item.raw.kind);
            for (const key of Object.keys(item.raw.value)) {
              assert.equal(target.value[key], item.raw.value[key]);
            }
            assert.equal(Object.keys(target.value).length, Object.keys(item.raw.value).length);
            return resolution;
          },
        },
      },
      documentBody: {},
    });
    let snapshot = state.api.snapshot();
    if (item.legacy) {
      assert.equal(snapshot.error, 'menu-custom-content');
      assert.equal(snapshot.ready, false);
      assert.equal(snapshot.menuOpen, false);
      assert.equal(resolveCalls, 0);
      assert.equal(openCalls, 0);
      continue;
    }
    assert.equal(snapshot.mode, 'native-menu');
    assert.equal(snapshot.ready, true);
    assert.equal(snapshot.targetKind, item.raw.kind);
    assert.equal(snapshot.targetId, item.id);
    assert.equal(snapshot.sessionId, item.sessionId);
    assert.equal(resolveCalls, 1, 'one resolution for the captured target');
    assert.equal(openCalls, 0, 'native projection must never open the Web menu');
    assert.equal(adoptCalls, 0, 'a sidebar row target must not adopt a conversation');
    assert.equal(snapshot.menuItems.find((row) => row.id === item.danger).danger, true);
    assert.equal(state.api.select(item.action), true);
    assert.deepEqual(selectCalls, [item.action]);
    assert.equal(disposed, 1);
    snapshot = state.api.snapshot();
    assert.equal(snapshot.selected, item.action);
    assert.equal(resolveCalls, 1, 'selection must not re-resolve or retarget');
  }
}

/*
 * 捕获目标（shell-overlay）：stock `open` 必须收到同一个 `{kind,value}`；
 * `ready` 只认同 kind、同 id 的活动弹层（别的 kind/别的行都不能冒充）。
 */
function checkShellOverlayCapturedTargets(source) {
  const cases = [
    {
      raw: { kind: 'session', value: { sessionId: 'row-session', displayTitle: 'Row title' } },
      id: 'row-session', sessionId: 'row-session',
      wrong: { kind: 'sessionHeader', value: { sessionId: 'row-session' } },
    },
    {
      raw: { kind: 'workspace', value: { workspaceId: 'row-workspace', path: '/tmp/row', displayTitle: 'Row workspace' } },
      id: 'row-workspace', sessionId: '',
      wrong: { kind: 'session', value: { sessionId: 'row-workspace' } },
    },
  ];
  for (const item of cases) {
    const timers = [];
    let nextId = 1;
    let marker = false;
    let activeTarget = null;
    let adoptCalls = 0;
    const opened = [];
    const menus = {
      active: { getSnapshot: () => activeTarget, subscribe: () => () => {} },
      registeredKinds: { getSnapshot: () => ['sessionHeader', 'session', 'workspace'] },
      open: (target) => { opened.push(target); activeTarget = target; },
      close: () => {},
    };
    const state = boot(source, 'shell-overlay', {
      globals: {
        __DSHM_NATIVE_PLUGIN_MENU_TARGET__: item.raw,
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'active-session',
        __DSHM_OPEN_WORKSPACE_SESSION__: () => { adoptCalls += 1; throw new Error('sidebar targets must not adopt'); },
        innerWidth: 80,
        innerHeight: 160,
        setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
        clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
      },
      ctx: { contextMenus: menus },
      querySelector: (selector) => marker && selector === '[data-context-menu][role="menu"]' ? {} : null,
      documentBody: {},
    });
    const runNext = () => {
      const timer = timers.find((row) => !row.done);
      if (timer === undefined) return false;
      timer.done = true;
      timer.run();
      return true;
    };

    assert.equal(opened.length, 1, 'shell overlay opens the captured target once');
    assert.equal(opened[0].kind, item.raw.kind);
    for (const key of Object.keys(item.raw.value)) {
      assert.equal(opened[0].value[key], item.raw.value[key]);
    }
    assert.equal(Object.keys(opened[0].value).length, Object.keys(item.raw.value).length);
    assert.equal(adoptCalls, 0, 'a sidebar row target must not adopt a conversation');
    assert.equal(state.api.snapshot().targetKind, item.raw.kind);
    assert.equal(state.api.snapshot().targetId, item.id);
    assert.equal(state.api.snapshot().sessionId, item.sessionId);

    // 同 id 但不同 kind 的活动弹层不能点亮 ready。
    activeTarget = item.wrong;
    marker = true;
    assert.equal(runNext(), true);
    assert.equal(state.api.snapshot().ready, false, 'the exact kind must match');
    // 换成 exact captured target 才 ready。
    activeTarget = item.raw;
    assert.equal(runNext(), true);
    const snapshot = state.api.snapshot();
    assert.equal(snapshot.ready, true);
    assert.equal(snapshot.error, '');
    assert.equal(snapshot.sessionId, item.sessionId);
  }
}

/*
 * 显式非法目标：多字段、少字段、错类型、错 kind、null 都必须报
 * `invalid-menu-target`，并证明没有回退到旧 SESSION_ID、没有解析/打开/嵌入。
 */
function checkInvalidMenuTarget(source) {
  const invalid = [
    null,
    { kind: 'file', value: { sessionId: 'x', path: '/tmp' } },
    { kind: 'session', value: { sessionId: 'x' } },
    { kind: 'session', value: { sessionId: 'x', displayTitle: 3 } },
    { kind: 'sessionHeader', value: { sessionId: 'x', extra: true } },
    { kind: 'workspace', value: { workspaceId: 'w', path: '/tmp', displayTitle: 't', extra: 'nope' } },
  ];
  for (const mode of ['native-menu', 'shell-overlay']) {
    for (const raw of invalid) {
      let resolveCalls = 0;
      let openCalls = 0;
      let adoptCalls = 0;
      const state = boot(source, mode, {
        globals: {
          __DSHM_NATIVE_PLUGIN_MENU_TARGET__: raw,
          __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'legacy-session',
          __DSHM_OPEN_WORKSPACE_SESSION__: () => { adoptCalls += 1; return true; },
          setTimeout: () => { throw new Error('an invalid captured target must not schedule a retry'); },
          clearTimeout() {},
        },
        ctx: {
          contextMenus: {
            active: { getSnapshot: () => null },
            registeredKinds: { getSnapshot: () => ['sessionHeader', 'session', 'workspace'] },
            open: () => { openCalls += 1; },
            resolve: () => { resolveCalls += 1; throw new Error('invalid target must not resolve'); },
          },
        },
        querySelector: () => null,
      });
      const snapshot = state.api.snapshot();
      assert.equal(snapshot.ready, false);
      assert.equal(snapshot.error, 'invalid-menu-target');
      assert.equal(snapshot.targetKind, '');
      assert.equal(snapshot.targetId, '');
      assert.equal(snapshot.sessionId, '');
      assert.equal(resolveCalls, 0, 'no resolve for an invalid target');
      assert.equal(openCalls, 0, 'no Web popup for an invalid target');
      assert.equal(adoptCalls, 0, 'no legacy session fallback for an invalid target');
    }
  }
}

/*
 * 浏览器伴随侧栏「更多」（mode `sidebar-more`）：
 *   · 只在 pack 标记的真实 toggle 上点一次；ready 等真实 portal 菜单上屏；
 *   · CSS 用 visibility 隐藏页面，只放行菜单 portal / 原版 modal / toast；
 *   · pack 的同步入口只接受 browse-plugins（空 prompt）或 create-plugin
 *     （非空白原始 prompt ≤4096），且必须见过真实菜单；一个挂载周期只接受一次；
 *   · Esc / 外点 / modal 过渡都只观察 stock 行为：菜单消失给宽限，效果消退才关闭；
 *   · 清理后移除所有定时器与 observer，钩子拒绝迟到调用。
 */
function checkSidebarMore(source) {
  const make = (options = {}) => {
    const timers = [];
    let nextId = 1;
    let clicks = 0;
    let menuOpen = options.initialMenu === true;
    let menuHidden = false;
    let modal = false;
    let toast = false;
    let observer = null;
    const trigger = {
      getAttribute: (name) => name === 'aria-expanded' ? (menuOpen ? 'true' : 'false') : null,
      click: () => {
        clicks += 1;
        if (options.opensOnClick !== false) {
          menuOpen = true;
          menuHidden = false;
        }
      },
    };
    const menu = {
      getAttribute: (name) => name === 'aria-hidden' ? (menuHidden ? 'true' : 'false') : null,
    };
    const globals = {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__:
        options.sessionId === undefined ? 'fixture-session' : options.sessionId,
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
    };
    if (options.noObserver !== true) {
      globals.MutationObserver = class {
        constructor(run) { this.run = run; observer = this; }
        observe() {}
        disconnect() { observer = null; }
      };
    }
    const state = boot(source, 'sidebar-more', {
      globals,
      querySelector: (selector) => {
        if (selector === '[data-dshm-sidebar-more-trigger]') return trigger;
        if (selector === '.dshm-sidebar-more-menu') return menuOpen ? menu : null;
        if (selector === '[role="dialog"][aria-modal="true"]') return modal ? {} : null;
        if (selector === '[role="alert"][style*="--dsh-toast-hold"]') return toast ? {} : null;
        if (selector.startsWith('style[data-plugin-css=')) return null;
        return null;
      },
      documentBody: {},
    });
    const runNext = () => {
      const timer = timers.find((item) => !item.done);
      if (timer === undefined) return false;
      timer.done = true;
      timer.run();
      return true;
    };
    return {
      api: state.api,
      state,
      hook: state.sandbox.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__,
      clicks: () => clicks,
      observer: () => observer,
      timers,
      runNext,
      fire: () => { if (observer !== null) observer.run(); },
      closeMenu: () => { menuOpen = false; },
      hideMenu: () => { menuHidden = true; },
      setModal: (value) => { modal = value === true; },
      setToast: (value) => { toast = value === true; },
    };
  };

  // 真实菜单没上屏：一次同步回调也不接受，启动预算用尽后停在明确原因上。
  const closed = make({ opensOnClick: false });
  let snapshot = closed.api.snapshot();
  assert.equal(snapshot.mode, 'sidebar-more');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.menuOpen, false);
  assert.equal(snapshot.closeRequested, false);
  assert.equal(snapshot.sidebarAction, '');
  assert.equal(snapshot.sidebarPrompt, '');
  assert.equal(snapshot.sessionId, 'fixture-session');
  assert.equal(closed.hook('browse-plugins', ''), false, 'menu must be seen open before any action');
  assert.equal(closed.hook('create-plugin', 'draft'), false);
  assert.equal(closed.api.select('browse-plugins'), false);
  assert.equal(closed.clicks(), 1, 'the real toggle must be clicked exactly once');
  let spins = 0;
  while (closed.runNext()) {
    spins += 1;
    if (spins > 200) break;
  }
  assert.equal(spins <= 120, true, 'startup budget must stay bounded');
  snapshot = closed.api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-more-menu-timeout');
  assert.equal(closed.clicks(), 1, 'timeout must not click the toggle again');
  assert.equal(closed.runNext(), false, 'no timer may survive the timeout');

  // 真实 portal 上屏：ready 锁真、只接受一次 browse-plugins（空 prompt）。
  const browse = make();
  assert.equal(browse.clicks(), 1);
  snapshot = browse.api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.menuOpen, true);
  assert.equal(snapshot.closeRequested, false);
  assert.equal(snapshot.sidebarAction, '');
  assert.equal(snapshot.sidebarPrompt, '');
  assert.equal(browse.timers.filter((timer) => !timer.done).length, 0, 'observer mode must not poll');
  assert.equal(browse.hook('browse-plugins', ''), true);
  snapshot = browse.api.snapshot();
  assert.equal(snapshot.sidebarAction, 'browse-plugins');
  assert.equal(snapshot.sidebarPrompt, '');
  assert.equal(snapshot.sessionId, 'fixture-session');
  assert.equal(browse.hook('browse-plugins', ''), false, 'replay must be rejected');
  assert.equal(browse.hook('create-plugin', 'other'), false, 'one action per mount');

  // create-plugin：非法草稿不消耗这次授权；原始本地化文本（含换行）原样上报。
  const create = make();
  assert.equal(create.hook('browse-plugins', 'x'), false, 'browse prompt must be empty');
  assert.equal(create.hook('browse-plugins', undefined), false, 'prompt must be a string');
  assert.equal(create.hook('create-plugin', ''), false);
  assert.equal(create.hook('create-plugin', '  \t\n '), false, 'whitespace-only draft is not a prompt');
  assert.equal(create.hook('create-plugin', 'a'.repeat(4097)), false, 'over 4096 must be rejected');
  assert.equal(create.hook('other-action', 'x'), false, 'no arbitrary routing');
  assert.equal(create.api.snapshot().sidebarAction, '', 'rejected attempts must not consume the action');
  const draft = '  Make 插件\n第二行  ';
  assert.equal(create.hook('create-plugin', draft), true);
  snapshot = create.api.snapshot();
  assert.equal(snapshot.sidebarAction, 'create-plugin');
  assert.equal(snapshot.sidebarPrompt, draft, 'original prompt must be reported unchanged');

  // 4096 正好是上限；空会话 id 合法。
  const maxPrompt = make({ sessionId: '' });
  assert.equal(maxPrompt.api.snapshot().sessionId, '');
  assert.equal(maxPrompt.hook('create-plugin', 'a'.repeat(4096)), true);
  assert.equal(maxPrompt.api.snapshot().sidebarPrompt.length, 4096);

  // 菜单关闭与回调发生在同一 UI 帧：仍算"菜单活过"，允许原始同步回调。
  const sameFrame = make();
  assert.equal(sameFrame.api.snapshot().ready, true);
  sameFrame.closeMenu();
  assert.equal(sameFrame.hook('create-plugin', 'same frame'), true);
  snapshot = sameFrame.api.snapshot();
  assert.equal(snapshot.sidebarAction, 'create-plugin');
  assert.equal(snapshot.sidebarPrompt, 'same frame');
  assert.equal(snapshot.closeRequested, false, 'grace must stay open for the sync callback');
  assert.equal(sameFrame.runNext(), true, 'grace timer must be pending');
  assert.equal(sameFrame.api.snapshot().closeRequested, true);
  assert.equal(sameFrame.hook('create-plugin', 'late'), false, 'closed surface must reject replay');

  // aria-hidden 过渡 / Escape / 外点：真实菜单消失后按宽限收尾，不停留空浮层。
  const dismiss = make();
  dismiss.hideMenu();
  dismiss.fire();
  snapshot = dismiss.api.snapshot();
  assert.equal(snapshot.ready, true, 'ready is a latch: the real menu did appear');
  assert.equal(snapshot.menuOpen, false);
  assert.equal(snapshot.closeRequested, false);
  assert.equal(dismiss.runNext(), true, 'close grace must be pending');
  assert.equal(dismiss.api.snapshot().closeRequested, true);
  assert.equal(dismiss.api.snapshot().sidebarAction, '');
  assert.equal(dismiss.observer(), null, 'observer must stop on close');
  assert.equal(dismiss.runNext(), false, 'no timer may survive close');

  // modal / toast 过渡：效果在屏就不收尾；modal 可交互，toast 只读。
  const modalFlow = make();
  modalFlow.closeMenu();
  modalFlow.setModal(true);
  modalFlow.fire();
  snapshot = modalFlow.api.snapshot();
  assert.equal(snapshot.overlayVisible, true);
  assert.equal(snapshot.overlayInteractive, true);
  assert.equal(snapshot.closeRequested, false);
  assert.equal(modalFlow.runNext(), false, 'no grace while the modal is in screen');
  modalFlow.setModal(false);
  modalFlow.fire();
  assert.equal(modalFlow.runNext(), true);
  assert.equal(modalFlow.api.snapshot().closeRequested, true);

  const toastFlow = make();
  toastFlow.closeMenu();
  toastFlow.setToast(true);
  toastFlow.fire();
  snapshot = toastFlow.api.snapshot();
  assert.equal(snapshot.overlayVisible, true);
  assert.equal(snapshot.overlayInteractive, false, 'toast is read-only');

  // 无 MutationObserver 时的有界节拍兜底仍能看到菜单并在关闭后停止。
  const fallback = make({ noObserver: true });
  assert.equal(fallback.clicks(), 1);
  assert.equal(fallback.api.snapshot().ready, true);
  fallback.closeMenu();
  assert.equal(fallback.runNext(), true, 'fallback watch tick must be scheduled');
  assert.equal(fallback.api.snapshot().menuOpen, false);
  assert.equal(fallback.runNext(), true, 'grace must be scheduled after the watch tick');
  assert.equal(fallback.api.snapshot().closeRequested, true);
  assert.equal(fallback.runNext(), false, 'fallback timers must stop on close');

  // 卸载：钩子、observer、定时器都撤掉；已捕获的旧钩子也不能再放行。
  const cleanup = make();
  const hook = cleanup.hook;
  assert.equal(hook('browse-plugins', ''), true);
  for (const stop of cleanup.state.cleanups) stop();
  assert.equal(cleanup.state.sandbox.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__, undefined);
  assert.equal(hook('browse-plugins', ''), false, 'disposed hook must reject');
  assert.equal(cleanup.clicks(), 1);
  assert.equal(cleanup.observer(), null);
  assert.equal(cleanup.runNext(), false);
}

/*
 * 原生会话视图目录（mode `conversation-views`）：
 *   · 只投影精确注入会话里真实注册的插件视图，内置聊天按 id 排除；
 *   · 别的会话送来任何事实都不得顶掉当前目录；
 *   · 清理按"这次登记的事实对象"归属：晚到的旧清理不能清掉新登记；
 *   · 清空后 ready=false，重新登记后 select 只走最近一次的 stock 回调。
 */
function checkConversationViews(source) {
  const state = boot(source, 'conversation-views', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'scope-a',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1,
      clearTimeout: () => {},
      innerWidth: 1200,
      innerHeight: 800,
    },
    querySelectorAll: () => [],
  });
  const hook = state.sandbox.__DSHM_NATIVE_CONVERSATION_VIEWS__;
  assert.equal(typeof hook, 'function', 'the conversation views hook must exist in its mode');
  const api = state.api;
  const calls = { a: [], b: [], c: [], d: [] };
  const tab = (id) => ({ id, label: id.toUpperCase() });

  // 精确会话：只留 stats，内置聊天按 id 排除；未知 id 不可选。
  hook('scope-a', [{ id: 'chat', label: 'Chat' }, tab('stats')], '', (id) => calls.a.push(id));
  let snapshot = api.snapshot();
  assert.deepEqual(owned(snapshot.sections, (row) => [row.id, row.label]), [['stats', 'STATS']]);
  assert.equal(snapshot.selected, 'stats');
  assert.equal(api.select('unknown'), false);

  // 别的会话：一律 no-op，目录保持原样。
  hook('scope-b', [tab('other')], '', (id) => calls.b.push(id));
  snapshot = api.snapshot();
  assert.deepEqual(owned(snapshot.sections, (row) => row.id), ['stats']);

  // 同一会话重登记 + 晚到的旧清理：C 必须还在（事实对象身份，不是可复用数字 token）。
  const cleanupA = hook('scope-a', [tab('a1')], '', (id) => calls.a.push(id));
  const cleanupB = hook('scope-a', [tab('b1')], '', (id) => calls.b.push(id));
  cleanupB();
  const cleanupC = hook('scope-a', [tab('c1')], '', (id) => calls.c.push(id));
  cleanupA();
  snapshot = api.snapshot();
  assert.deepEqual(owned(snapshot.sections, (row) => row.id), ['c1'],
    'a late stale cleanup must not clear the newer registration');

  // 清空登记：ready=false、目录为空。
  cleanupC();
  assert.equal(api.snapshot().ready, false);
  assert.equal(api.snapshot().sections.length, 0);

  // 重新登记：select 只交给最近一次的 stock 回调，旧回调不再收到新选择。
  hook('scope-a', [tab('one'), tab('two')], '', (id) => calls.d.push(id));
  assert.equal(api.select('two'), true);
  assert.deepEqual(calls.d, ['one', 'two'], 'select must use the latest registered callback');
  snapshot = api.snapshot();
  assert.equal(snapshot.selected, 'two');
  assert.deepEqual(calls.a.filter((id) => id === 'two'), [], 'an old callback must not receive the new selection');
}

/*
 * 原生助手消息动作弹层（mode `assistant-actions`）：
 *   · 只按精确注入会话 + `{messageId,turn,seq}` 目标打开一次真实会话；
 *   · fake runtime 只承认唯一 `[data-dshm-native-assistant-actions]` 标记，
 *     且其 messageId 与 `data-dshm-assistant-session-id` 必须逐字匹配目标；
 *   · 标记缺失 / 多个 / 空 children / 错会话 / 错消息都不 ready；
 *   · 原生状态回调按精确 (sessionId,messageId,error) 生效，stale / history-failed
 *     原样区分上报，未知错误码与旁路目标一律拒绝。
 */
function checkAssistantActions(source) {
  let markers = [];
  const timers = [];
  let opened = 0;
  const toastOwner = 'data-dshm-native-message-toast-owner';
  const marker = (messageId = 'reply', sessionId = 's', children = 2, contentHeight = 0) => {
    const attrs = new Map([
      ['data-dshm-native-assistant-actions', messageId],
      ['data-dshm-assistant-session-id', sessionId],
    ]);
    return {
      getAttribute: (name) => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, value),
      removeAttribute: (name) => attrs.delete(name),
      children: { length: children },
      // `applyCardScrollGuard` 现测的真实内容高度；0 表示测不到 / 空卡。
      scrollHeight: contentHeight,
    };
  };
  const state = boot(source, 'assistant-actions', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: { messageId: 'reply', turn: 4, seq: 20 },
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 's');
        opened += 1;
        return true;
      },
      setTimeout: (run) => { timers.push(run); return timers.length; },
      clearTimeout: () => {},
      // `applyCardScrollGuard` 的视口判据（真实 ArkWeb 里由 innerHeight 给出）。
      innerHeight: 800,
    },
    querySelectorAll: (selector) => selector === '[data-dshm-native-assistant-actions]' ? markers : [],
  });
  const api = state.api;
  const status = state.sandbox.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__;
  assert.equal(typeof status, 'function', 'the native status hook must exist in its mode');
  assert.equal(opened, 1, 'the exact target session must be opened exactly once');

  // 目标精确：快照带出 messageId/turn/seq；标记没上屏就不 ready。
  let snapshot = api.snapshot();
  assert.equal(snapshot.mode, 'assistant-actions');
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.messageId, 'reply');
  assert.equal(snapshot.selected, 'reply');
  assert.equal(snapshot.turn, 4);
  assert.equal(snapshot.seq, 20);
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.children, 0);
  assert.equal(snapshot.status, 'assistant-actions-missing');

  // 标记在、但零孩子 ⇒ empty；不把"有容器"当成可交互。
  markers = [marker('reply', 's', 0)];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.status, 'assistant-actions-empty');
  assert.equal(snapshot.children, 0);

  // 错会话 / 错消息 ⇒ target-mismatch（两侧必须同时逐字匹配）。
  markers = [marker('reply', 'other', 2)];
  assert.equal(api.snapshot().status, 'assistant-actions-target-mismatch');
  assert.equal(api.snapshot().ready, false);
  assert.equal(markers[0].getAttribute(toastOwner), null);
  markers = [marker('other', 's', 2)];
  assert.equal(api.snapshot().status, 'assistant-actions-target-mismatch');
  assert.equal(api.snapshot().ready, false);

  // 多个标记 ⇒ ambiguous，即使内容一模一样也不挑选。
  markers = [marker(), marker()];
  assert.equal(api.snapshot().status, 'assistant-actions-ambiguous');
  assert.equal(api.snapshot().ready, false);

  // 唯一精确标记 + 非空 children ⇒ 才 ready；children 数量原样透出。
  markers = [marker('reply', 's', 3)];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.children, 3);
  assert.equal(snapshot.error, '');
  const verifiedToastOwner = markers[0];
  assert.equal(verifiedToastOwner.getAttribute(toastOwner), '');

  // 原生状态回调只命中精确两者；错会话 / 错消息 / 未知错误码一律拒绝。
  assert.equal(status('other', 'reply', ''), false);
  assert.equal(status('s', 'other', ''), false);
  assert.equal(status('other', 'other', ''), false);
  assert.equal(status('s', 'reply', 'assistant-actions-bogus'), false);

  // terminal error 在标记未上屏时原样区分上报（stale 与 history-failed 不合并）。
  markers = [];
  assert.equal(status('s', 'reply', 'assistant-actions-stale'), true);
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'assistant-actions-stale');
  assert.equal(verifiedToastOwner.getAttribute(toastOwner), null);
  assert.equal(status('s', 'reply', 'assistant-actions-history-failed'), true);
  assert.equal(api.snapshot().error, 'assistant-actions-history-failed');
  // 空串是清空：回到扫描结论，不残留上一个 terminal error。
  assert.equal(status('s', 'reply', ''), true);
  assert.equal(api.snapshot().error, 'assistant-actions-missing');

  // 长内容兜底（innerHeight=800，留 32px 边）：短卡保持 visible，超视口才切有界滚动。
  const shortCard = marker('reply', 's', 2, 700);
  markers = [shortCard];
  assert.equal(api.snapshot().ready, true);
  assert.equal(shortCard.getAttribute('data-dshm-native-card-scroll'), null,
    'a card that fits the viewport must stay overflow:visible');
  const tallCard = marker('reply', 's', 2, 900);
  markers = [tallCard];
  assert.equal(api.snapshot().ready, true);
  assert.equal(tallCard.getAttribute('data-dshm-native-card-scroll'), 'true',
    'a card taller than the viewport must fall back to a bounded scroll body');
  tallCard.scrollHeight = 600;
  assert.equal(api.snapshot().ready, true);
  assert.equal(tallCard.getAttribute('data-dshm-native-card-scroll'), null,
    'shrinking content must release the bounded scroll body again');

  // 卸载：状态钩子撤掉；成功打开过就不该留下任何重试节拍。
  markers = [verifiedToastOwner];
  assert.equal(api.snapshot().ready, true);
  assert.equal(verifiedToastOwner.getAttribute(toastOwner), '');
  for (const stop of state.cleanups) stop();
  assert.equal(verifiedToastOwner.getAttribute(toastOwner), null);
  assert.equal(state.sandbox.__DSHM_NATIVE_ASSISTANT_ACTIONS_STATUS__, undefined);
  assert.equal(timers.length, 0, 'a successful open must not schedule retries');

  // 同类 marker 卡的裁剪纪律（2026-12-14）：消息动作条与单张 action-card 都是**有界居中卡**，
  // 与 hero 面同一形态——插件在卡里交互出来的浮层是绝对定位子节点，卡片一旦是滚动容器
  // （`overflow:auto` + `max-height`）就被裁成一条，a11y 有节点、屏上看不到也点不到。
  // 【2026-12-14 长尾部兜底】但这张卡同时承载 `conversation.chat.turnTail`（交付面 / 日程 /
  // 动作卡），内容不保证在一屏内：常态仍是 `overflow:visible`，只有 `applyCardScrollGuard`
  // 现测 `scrollHeight` 超过视口时才置 `data-dshm-native-card-scroll` 落到有界滚动。
  const cssStart = source.indexOf('const ASSISTANT_ACTIONS_CSS = [');
  const cssEnd = source.indexOf("].join('');", cssStart);
  assert.ok(cssStart >= 0 && cssEnd > cssStart, 'the assistant actions css block must stay extractable');
  const actionsCss = source.slice(cssStart, cssEnd);
  assert.ok(actionsCss.includes('max-width:calc(100vw - 32px)!important;overflow:visible'),
    'the assistant actions card must keep overflow:visible so inline plugin popups are not clipped');
  assert.ok(actionsCss.includes('CARD_SCROLL_ATTR + \']{max-height:calc(100vh - 32px)!important;overflow:auto!important;overscroll-behavior:contain}\''),
    'the assistant actions card must gain a bounded scroll body for content that exceeds the viewport');
  assert.ok(source.includes('function applyCardScrollGuard(marker)'),
    'the card scroll guard must stay a named function');
  assert.ok(source.includes('content = Number(marker.scrollHeight)'),
    'the guard must measure real content height (scrollHeight), not the capped rect');
  assert.ok(source.includes('applyCardScrollGuard(marker);'),
    'the assistant actions scan must apply the scroll guard after the target is verified');
  // 整段渲染面（assistant-render / user-before）是另一类：必须由派生规则自己保持**有界**纵向滚动。
  // base 卡已改成 `overflow:visible` 且不再带 `max-height`，派生规则只补 `overflow:auto`
  // 会得到"没有高度约束的自动高度"——长消息直接溢出屏幕且滚不动，必须同时补回 `max-height`。
  for (const name of ['ASSISTANT_RENDER_CSS', 'USER_BEFORE_CSS']) {
    const start = source.indexOf('const ' + name + ' = ASSISTANT_ACTIONS_CSS');
    assert.ok(start >= 0, name + ' must stay derived from the assistant actions css');
    const tail = source.slice(start, start + 1400);
    assert.ok(tail.includes('overflow:auto!important'),
      name + ' must keep its own scroll region for full-message rendering');
    assert.ok(tail.includes('max-height:calc(100vh - 32px)!important'),
      name + ' must restore the viewport height cap lost from the shared base rule');
  }
}

/*
 * 原生动作卡弹层（mode `action-card`）：
 *   · 与 assistant-actions 共用同一套宿主与 `open once` 纪律，差别只在目标是**卡 id**
 *     （`__DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__`）而不是消息动作目标；
 *   · fake runtime：唯一 `[data-dshm-native-action-card-turn]` root 必须 turn 与会话双匹配，
 *     root 内必须恰好一张 `[data-action-card=<cardId>]`；
 *   · 这是**第三张有界居中卡**，长内容兜底必须落在这张卡上——action-card 的 CSS 由
 *     `ASSISTANT_ACTIONS_CSS` 派生，`[visible][card-scroll]` 有界滚动规则本来就在，
 *     此前没有调用点 ⇒ 单张长动作卡越过屏幕上下沿且滚不动。
 */
function checkActionCard(source) {
  const timers = [];
  let opened = 0;
  const card = (cardId = 'card-1', contentHeight = 0, children = 2) => {
    const attrs = new Map([['data-action-card', cardId]]);
    return {
      getAttribute: (name) => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, value),
      removeAttribute: (name) => attrs.delete(name),
      children: { length: children },
      scrollHeight: contentHeight,
    };
  };
  const root = (turn = 'card-1', sessionId = 's', cards = []) => {
    const attrs = new Map([
      ['data-dshm-native-action-card-turn', turn],
      ['data-dshm-native-plugin-session', sessionId],
    ]);
    return {
      getAttribute: (name) => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, value),
      removeAttribute: (name) => attrs.delete(name),
      querySelectorAll: (selector) => selector === '[data-action-card]' ? cards : [],
    };
  };
  // 可见专用属性只在绑定时挂一次（真实页面由 MutationObserver 增量重扫），
  // 所以首帧就要有唯一精确卡片，先验「挂上」，再用后续快照验「判定」。
  const shortCard = card('card-1', 700);
  let roots = [root('card-1', 's', [shortCard])];
  const state = boot(source, 'action-card', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: { messageId: 'reply', turn: 4, seq: 20 },
      __DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__: 'card-1',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 's');
        opened += 1;
        return true;
      },
      setTimeout: (run) => { timers.push(run); return timers.length; },
      clearTimeout: () => {},
      innerHeight: 800,
    },
    querySelectorAll: (selector) => selector === '[data-dshm-native-action-card-turn]' ? roots : [],
  });
  const api = state.api;
  assert.equal(typeof api, 'object', 'the action-card mode must publish its surface api');
  assert.equal(opened, 1, 'the exact action-card session must be opened exactly once');

  // 首帧：唯一精确卡片 ⇒ ready；可见专用属性挂到这张卡上，short 卡保持 visible。
  let snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.selected, 'reply');
  assert.equal(snapshot.turn, 4);
  assert.equal(shortCard.getAttribute('data-dshm-native-action-card-visible'), 'card-1');
  assert.equal(shortCard.getAttribute('data-dshm-native-card-scroll'), null,
    'an action card that fits the viewport must stay overflow:visible');

  // 无 root ⇒ missing；多 root ⇒ ambiguous；turn / 会话不符 ⇒ target-mismatch（两侧同时匹配）。
  roots = [];
  assert.equal(api.snapshot().status, 'assistant-actions-missing');
  roots = [root('card-1', 's', [card()]), root('card-1', 's', [])];
  assert.equal(api.snapshot().status, 'assistant-actions-ambiguous');
  roots = [root('card-2', 's', [card()])];
  assert.equal(api.snapshot().status, 'assistant-actions-target-mismatch');
  roots = [root('card-1', 'other', [card()])];
  assert.equal(api.snapshot().status, 'assistant-actions-target-mismatch');

  // 唯一 root 但零卡片 ⇒ empty；两张卡 / 卡 id 不符 ⇒ 不挑选。
  roots = [root('card-1', 's', [])];
  assert.equal(api.snapshot().status, 'assistant-actions-empty');
  roots = [root('card-1', 's', [card(), card()])];
  assert.equal(api.snapshot().status, 'assistant-actions-ambiguous');
  roots = [root('card-1', 's', [card('card-2')])];
  assert.equal(api.snapshot().status, 'assistant-actions-target-mismatch');

  // 长内容（innerHeight=800，留 32px 边）：同一张卡必须落到有界滚动；变短后释放。
  const tallCard = card('card-1', 900);
  roots = [root('card-1', 's', [tallCard])];
  assert.equal(api.snapshot().ready, true);
  assert.equal(tallCard.getAttribute('data-dshm-native-card-scroll'), 'true',
    'an action card taller than the viewport must fall back to a bounded scroll body');
  tallCard.scrollHeight = 600;
  assert.equal(api.snapshot().ready, true);
  assert.equal(tallCard.getAttribute('data-dshm-native-card-scroll'), null,
    'shrinking content must release the bounded scroll body again');

  // 派生块自己的裁剪纪律（DISC-01）：action-card 的 CSS 由 ASSISTANT_ACTIONS_CSS 派生，
  // 只换根属性与模式名。base 面「必须 overflow:visible」的断言在 checkAssistantActions 里，
  // 盖不到「派生时又叠一条 max-height + overflow:auto」这条路径——那会把卡内插件浮层裁成
  // 一条（a11y 有节点、屏上不可见也点不到），所以这里对派生块单独钉一条。
  const deriveStart = source.indexOf('const ACTION_CARD_CSS = ASSISTANT_ACTIONS_CSS');
  assert.ok(deriveStart >= 0, 'the action card css derivation must stay extractable');
  const deriveEnd = source.indexOf('const ASSISTANT_RENDER_MODE_PREFIX', deriveStart);
  const derive = source.slice(deriveStart, deriveEnd > deriveStart ? deriveEnd : deriveStart + 1200);
  assert.ok(!derive.includes('max-height'), 'the action card derivation must not cap the card height');
  assert.ok(!derive.includes('overflow:auto'), 'the action card derivation must not become a scroll container');

  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined,
    'unmount must withdraw the surface bridge');
}

/*
 * assistant-render 正文站注册信号（第二轮）：
 *   · 入口条件由「回复含 Markdown 围栏」的内容启发式，改成按插件注册情况驱动；
 *   · 宿主 client.js 只统计 assistant-step 注册树白名单内的正文槽读数（entriesOfSlot/entries），
 *     读数缺失即空，不臆造；快照沿既有 assistant-actions 快照通道透出计数与槽名清单；
 *   · ArkUI 侧快照类型字段为 `chatBodySlotCount: number` / `chatBodySlotNames: string[]`。
 */
function checkAssistantRenderChatBodySignal(source) {
  const timers = [];
  const slotsFixture = (registered) => ({
    entriesOfSlot: (name) => registered.includes(name) ? [{}] : [],
    entries: (name) => registered.includes(name) ? [{}] : [],
    subscribe: () => () => {}
  });
  const bootSignal = (registered) => boot(source, 'assistant-render', {
    ctx: { slots: slotsFixture(registered) },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: { messageId: 'reply', turn: 4, seq: 20 },
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: (run) => { timers.push(run); return timers.length; },
      clearTimeout: () => {},
      innerHeight: 800
    },
    querySelectorAll: () => []
  });

  // 无注册：计数 0、清单空，不按回复内容启发式点亮入口。
  const empty = bootSignal([]);
  let snapshot = empty.api.snapshot();
  assert.equal(snapshot.chatBodySlotCount, 0, 'an unregistered body slot must report count 0');
  assert.deepEqual(owned(snapshot.chatBodySlotNames), []);

  // 白名单内一条注册：计数 1，清单逐字给出该槽名。
  const one = bootSignal(['conversation.chat.message.images']);
  snapshot = one.api.snapshot();
  assert.equal(snapshot.chatBodySlotCount, 1, 'a registered whitelist slot must count 1');
  assert.deepEqual(owned(snapshot.chatBodySlotNames), ['conversation.chat.message.images']);

  // 两条都注册：计数 2，顺序按白名单（reasoning.body 在前）。
  const both = bootSignal(['conversation.chat.reasoning.body', 'conversation.chat.message.images']);
  snapshot = both.api.snapshot();
  assert.equal(snapshot.chatBodySlotCount, 2);
  assert.deepEqual(owned(snapshot.chatBodySlotNames),
    ['conversation.chat.reasoning.body', 'conversation.chat.message.images']);

  // 非白名单槽（视图级 flow / 独立 command 节点）有注册也不计入，防止混进正文信号。
  const foreign = bootSignal(['conversation.chat.flow', 'conversation.chat.commandview']);
  snapshot = foreign.api.snapshot();
  assert.equal(snapshot.chatBodySlotCount, 0, 'a non-whitelist slot must not leak into the body signal');
  assert.deepEqual(owned(snapshot.chatBodySlotNames), []);

  // ArkUI 侧必须落成带类型的快照字段（计数 number、清单 string[]）。
  assert.ok(nativeSurface.includes('chatBodySlotCount: number;'),
    'the ArkUI snapshot must declare chatBodySlotCount: number');
  assert.ok(nativeSurface.includes('chatBodySlotNames: string[];'),
    'the ArkUI snapshot must declare chatBodySlotNames: string[]');

  for (const stop of empty.cleanups) stop();
}

/**
 * 正文节点族多 kind 选座面（wave4）：
 *   · 注册表把五个规范 kind 映射到核心 `data-chat-flow-kind` 值与宿主 mode；
 *   · 快照带出每条 seat 的 kind + 节点 id + 族槽名（不再只给计数）；
 *   · 四族新 mode 从 apply() 分派进 assistant-actions 骨架；
 *   · ArkUI 侧有同名常量、归一化放行、专属分派 helper、带类型快照字段与 kind 白名单。
 */
function checkConversationNodeSurface(source, nativeSource = nativeSurface) {
  for (const [mode, constant] of [
    ['conversation-node', 'MODE_CONVERSATION_NODE'],
    ['command-view', 'MODE_COMMAND_VIEW'],
    ['tool-node', 'MODE_TOOL_NODE'],
    ['trajectory-node', 'MODE_TRAJECTORY_NODE'],
  ]) {
    assert.ok(source.includes(`const ${constant} = '${mode}';`),
      `the ${mode} mode must stay a named constant`);
  }
  assert.ok(source.includes('const CHAT_NODE_SEAT_KINDS = ['),
    'the multi-kind seat registry must stay a named list');
  for (const [kind, dom] of [
    ['assistant-step', 'assistant-step'], ['command-view', 'command'],
    ['tool-node', 'tool-call'], ['user-node', 'user'], ['trajectory-node', 'trajectory'],
  ]) {
    assert.ok(source.includes(`kind: '${kind}', dom: '${dom}'`),
      `registry must map ${kind} to DOM kind ${dom}`);
  }
  assert.ok(source.includes('seatNodes'), 'snapshot must carry per-seat nodes');
  assert.ok(source.includes('seatSlotNames'), 'snapshot must carry per-kind registered slot names');
  assert.ok(source.includes('nodeKey'), 'each seat node must carry the node id field');
  assert.ok(source.includes('mode === MODE_CONVERSATION_NODE || mode === MODE_COMMAND_VIEW ||'),
    'node-family modes must be dispatched from apply()');

  // 夹具：command seat 带节点 id；commandview 槽有一条注册。
  const commandSeat = {
    getAttribute: (name) => (name === 'data-chat-node-key' ? 'c1' : null),
  };
  const timers = [];
  const state = boot(source, 'command-view', {
    ctx: {
      slots: {
        entriesOfSlot: () => [{}],
        entries: () => [{}],
        subscribe: () => () => {},
      },
    },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: { messageId: 'reply', turn: 4, seq: 20 },
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: (run) => { timers.push(run); return timers.length; },
      clearTimeout: () => {},
      innerHeight: 800,
    },
    querySelectorAll: (selector) =>
      (selector === '[data-chat-flow-kind="command"]' ? [commandSeat] : []),
  });
  const snapshot = state.api.snapshot();
  assert.equal(snapshot.mode, 'command-view');
  assert.ok(Array.isArray(snapshot.seatNodes), 'seatNodes must be an array');
  const node = snapshot.seatNodes.find((entry) => entry.kind === 'command-view');
  assert.ok(node !== undefined, 'command-view seat must appear in seatNodes');
  assert.equal(node.nodeKey, 'c1', 'the seat node id must be carried into the snapshot');
  assert.equal(node.slot, 'conversation.chat.commandview',
    'the family slot name must be carried with the seat');
  assert.ok(snapshot.seatSlotNames.some((entry) =>
    entry.kind === 'command-view' && entry.name === 'conversation.chat.commandview'),
    'the registered family slot must appear in seatSlotNames with its kind');
  for (const kind of ['assistant-step', 'tool-node', 'user-node', 'trajectory-node']) {
    assert.equal(snapshot.seatNodes.some((entry) => entry.kind === kind), false,
      `unregistered kind ${kind} must not leak into seatNodes`);
  }

  // ArkUI 侧：常量、归一化、分组、快照字段、kind 白名单。
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE: string = 'conversation-node';"),
    'ArkUI must expose the conversation-node mode constant');
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW: string = 'command-view';"),
    'ArkUI must expose the command-view mode constant');
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE: string = 'tool-node';"),
    'ArkUI must expose the tool-node mode constant');
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE: string = 'trajectory-node';"),
    'ArkUI must expose the trajectory-node mode constant');
  assert.ok(nativeSource.includes('private conversationNodeMode(): boolean {'),
    'ArkUI must dispatch node-family modes through a dedicated helper');
  assert.ok(nativeSource.includes('seatNodes: DesktopNativePluginSeatNode[];'),
    'the ArkUI snapshot must declare seatNodes');
  assert.ok(nativeSource.includes('seatSlotNames: DesktopNativePluginSeatSlot[];'),
    'the ArkUI snapshot must declare seatSlotNames');
  assert.ok(nativeSource.includes("'assistant-step', 'command-view', 'tool-node', 'user-node', 'trajectory-node'"),
    'the ArkUI kind whitelist must list all five seat kinds');

  for (const stop of state.cleanups) stop();
}

/*
 * 原生 hero 选项面（mode `hero-options`）：
 *   · 只按精确注入会话打开一次原版会话（`__DSHM_OPEN_WORKSPACE_SESSION__`），
 *     有界重试也只复用这一次，绝不重开；
 *   · fake runtime 用同一个 `document.querySelectorAll` 假表：`data-dshm-native-hero-options`
 *     只在会话 `s` 上唯一可见，值必须逐字等于 `s`；
 *   · 标记缺失 / 多个 / 值非本会话一律不 ready，分别报 missing / ambiguous / target-mismatch；
 *   · 唯一精确标记但零子元素报 `hero-options-empty`；同一节点真实子元素从空变有就 ready，
 *     再停用回空态又返回 `hero-options-empty`——全程不重挂、不再 open；
 *   · 快照严格只有 `{sessionId, ready, error}`；卸载撤销 probe bridge、断开观察器、清计时器。
 */
function checkHeroOptions(source) {
  let markers = [];
  const timers = [];
  let nextId = 1;
  let opened = 0;
  let observer = null;
  // stock DOM：marker 下恒有一个空的 `[data-slot-item]` div 包装；item 的
  // `querySelectorAll('*')` 随真实子元素动态变化，不按包装数量判内容。
  const slotContent = [];
  const slotItem = {
    tagName: 'DIV',
    textContent: '',
    getAttribute: () => null,
    querySelectorAll: (selector) => selector === '*' ? slotContent : [],
  };
  const contentButton = () => ({ tagName: 'BUTTON', textContent: '', getAttribute: () => null });
  const marker = (sessionId = 's') => ({
    getAttribute: (name) => name === 'data-dshm-native-hero-options' ? sessionId : null,
    querySelectorAll: (selector) => selector === '[data-slot-item]' ? [slotItem] : [],
  });
  const state = boot(source, 'hero-options', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 's');
        opened += 1;
        return true;
      },
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
      MutationObserver: class {
        constructor(run) { this.run = run; observer = this; }
        observe() {}
        disconnect() { observer = null; }
      },
    },
    querySelectorAll: (selector) => selector === '[data-dshm-native-hero-options]' ? markers : [],
    documentBody: {},
  });
  const api = state.api;
  const runNext = () => {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) return false;
    timer.done = true;
    timer.run();
    return true;
  };
  const fire = () => { if (observer !== null) observer.run(); };

  // 原版会话只 open 一次；标记还没上屏 ⇒ 不 ready，报 missing。
  assert.equal(opened, 1, 'the exact target session must be opened exactly once');
  let snapshot = api.snapshot();
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'hero-options-missing');
  assert.deepEqual(Object.keys(snapshot).sort(), ['error', 'ready', 'sessionId'],
    'the snapshot must stay the strict read-only hero shape');

  // 有界重试复用同一次 open，不重开会话。
  assert.equal(runNext(), true, 'a bounded retry must be pending while the marker is absent');
  assert.equal(opened, 1, 'retries must never reopen the session');

  // 属性值不是本会话 ⇒ 不 ready。
  markers = [marker('other')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'hero-options-target-mismatch');

  // 多个标记 ⇒ 不 ready，也不挑选。
  markers = [marker('s'), marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'hero-options-ambiguous');

  // 唯一精确标记但 item 仍是空 div 包装 ⇒ hero-options-empty（保留挂载、继续观察）。
  slotContent.length = 0;
  markers = [marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'hero-options-empty');

  // 同一节点真实子元素从空变有（MutationObserver 通知）⇒ 不重挂就 ready。
  slotContent.push(contentButton());
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.sessionId, 's');

  // 停用回到空态 ⇒ 又变回 hero-options-empty，依旧不重开、不重挂。
  slotContent.length = 0;
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'hero-options-empty');
  assert.equal(opened, 1, 'DOM growth/shrink must never remount or reopen the session');

  // 卸载：撤销 probe bridge、断开观察器、清掉计时器。
  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined, 'the probe bridge must be removed on unload');
  assert.equal(observer, null, 'the observer must disconnect on unload');
  assert.equal(timers.filter((timer) => !timer.done).length, 0, 'no timer may survive unload');

  // 裁剪只看 `#root`：插件控件自带的下拉就挂在 hero 槽位里（2026-12-13 样本 #5 的助手/用户
  // 选择器实测），藏 body 会连它一起藏掉；卡片还不能自裁剪——浮层是绝对定位子节点，
  // 卡片一旦 `overflow:auto` 就只剩一条、必须在小卡里滚动才看得到。
  const cssStart = source.indexOf('const HERO_OPTIONS_CSS = [');
  const cssEnd = source.indexOf("].join('');", cssStart);
  assert.ok(cssStart >= 0 && cssEnd > cssStart, 'the hero options css block must stay extractable');
  const heroCss = source.slice(cssStart, cssEnd);
  assert.ok(heroCss.includes(' #root{visibility:hidden!important}'),
    'the hero options crop must hide the app root shell');
  assert.equal(heroCss.includes('body{visibility:hidden'), false,
    'the hero options crop must not hide plugin dropdowns that live inside the hero row');
  assert.ok(heroCss.includes('max-width:calc(100vw - 32px)!important;overflow:visible'),
    'the hero options card must not clip absolutely positioned plugin popups');
  assert.equal(heroCss.includes('overflow:auto'), false,
    'the hero options card must never become a scroll container (it would crop plugin popups)');
}

/*
 * 侧栏详情卡（mode `sidebar-session-details`）：
 *   · 只读唯一 `data-dshm-native-sidebar-session-details=<sessionId>`，绝不选择/打开会话
 *     （`__DSHM_OPEN_WORKSPACE_SESSION__` 计数必须始终为 0），也不排定时器重试；
 *   · fake runtime 复用 hero-options 同一套真假 DOM：item 下恒有空 `[data-slot-item]`
 *     包装，内容由 `querySelectorAll('*')` 现算，随宿主真实子元素有/空动态切换；
 *   · 无 / 多 / 错值 / 空内容都不 ready，分别报 missing / ambiguous / target-mismatch / empty；
 *   · 快照严格只有 `{sessionId, ready, error}`；卸载摘 bridge、撤根标记。
 */
function checkSidebarSessionDetails(source) {
  let markers = [];
  let opened = 0;
  const slotContent = [];
  const slotItem = {
    tagName: 'DIV',
    textContent: '',
    getAttribute: () => null,
    querySelectorAll: (selector) => selector === '*' ? slotContent : [],
  };
  const contentButton = () => ({ tagName: 'BUTTON', textContent: '', getAttribute: () => null });
  const marker = (sessionId = 's', contentHeight = 0) => {
    const attrs = new Map([['data-dshm-native-sidebar-session-details', sessionId]]);
    return {
      getAttribute: (name) => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, value),
      removeAttribute: (name) => attrs.delete(name),
      querySelectorAll: (selector) => selector === '[data-slot-item]' ? [slotItem] : [],
      // `applyCardScrollGuard` 现测的真实内容高度；0 表示测不到 / 空卡。
      scrollHeight: contentHeight,
    };
  };
  const state = boot(source, 'sidebar-session-details', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => {
        opened += 1;
        return true;
      },
      setTimeout: () => { throw new Error('sidebar-session-details must not schedule a retry'); },
      clearTimeout() {},
      // `applyCardScrollGuard` 的视口判据。
      innerHeight: 800,
    },
    querySelectorAll: (selector) => selector === '[data-dshm-native-sidebar-session-details]' ? markers : [],
    documentBody: {},
  });
  const api = state.api;

  // 本模式从不选择目标会话，也从不需要观察器/定时器。
  assert.equal(opened, 0, 'sidebar details must never adopt or open a session');
  assert.equal(state.panel, undefined);
  assert.equal(api.mode, 'sidebar-session-details', 'the bridge must declare the exact mode');

  let snapshot = api.snapshot();
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-details-missing');
  assert.deepEqual(Object.keys(snapshot).sort(), ['error', 'ready', 'sessionId'],
    'the snapshot must stay the strict read-only sidebar details shape');

  // 属性值不是本会话 ⇒ 不 ready。
  markers = [marker('other')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-details-target-mismatch');

  // 多个标记 ⇒ 不 ready，也不挑选。
  markers = [marker('s'), marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-details-ambiguous');

  // 唯一精确标记但只有空 item 包装 ⇒ empty，不把容器当内容。
  slotContent.length = 0;
  markers = [marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-details-empty');

  // 同一节点真实子元素出现 ⇒ 现读即 ready，不重挂、不再打开会话。
  slotContent.push(contentButton());
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.sessionId, 's');
  assert.equal(opened, 0, 'content growth must never adopt a session');

  // 宿主内容又变空 ⇒ 立刻退回 empty。
  slotContent.length = 0;
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-details-empty');
  assert.equal(opened, 0, 'content shrink must never adopt a session');

  // 长内容兜底（innerHeight=800，留 32px 边）：短卡保持 visible，超视口才切有界滚动。
  slotContent.push(contentButton());
  const shortDetails = marker('s', 700);
  markers = [shortDetails];
  assert.equal(api.snapshot().ready, true);
  assert.equal(shortDetails.getAttribute('data-dshm-native-card-scroll'), null,
    'a details card that fits the viewport must stay overflow:visible');
  const tallDetails = marker('s', 900);
  markers = [tallDetails];
  assert.equal(api.snapshot().ready, true);
  assert.equal(tallDetails.getAttribute('data-dshm-native-card-scroll'), 'true',
    'a details card taller than the viewport must fall back to a bounded scroll body');
  tallDetails.scrollHeight = 600;
  assert.equal(api.snapshot().ready, true);
  assert.equal(tallDetails.getAttribute('data-dshm-native-card-scroll'), null,
    'shrinking details content must release the bounded scroll body again');
  slotContent.length = 0;

  // 卸载：摘 bridge、撤根标记，且全程没有排过任何定时器。
  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined, 'the probe bridge must be removed on unload');
  assert.equal(state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'the root mode attribute must be removed on unload');
  assert.equal(opened, 0);

  // 同类 marker 卡的裁剪纪律（2026-12-14）：详情卡与 hero / assistant-actions 同一形态，
  // 一旦是滚动容器，卡里交互出来的菜单 / 列表浮层就被裁成一条。
  // 长内容兜底同 assistant-actions：常态 visible，超视口才由 `applyCardScrollGuard` 切滚动。
  const cssStart = source.indexOf('const SIDEBAR_SESSION_DETAILS_CSS = [');
  const cssEnd = source.indexOf("].join('');", cssStart);
  assert.ok(cssStart >= 0 && cssEnd > cssStart, 'the sidebar session details css block must stay extractable');
  const detailsCss = source.slice(cssStart, cssEnd);
  assert.ok(detailsCss.includes('max-width:calc(100vw - 32px)!important;overflow:visible'),
    'the sidebar session details card must keep overflow:visible so inline plugin popups are not clipped');
  assert.ok(detailsCss.includes('CARD_SCROLL_ATTR + \']{max-height:calc(100vh - 32px)!important;overflow:auto!important;overscroll-behavior:contain}\''),
    'the sidebar session details card must gain a bounded scroll body for content that exceeds the viewport');
  assert.ok(source.includes('applyCardScrollGuard(marker);'),
    'the sidebar session details scan must apply the scroll guard after the target is verified');
}

/*
 * 侧栏行内投影（mode `sidebar-session-row`）：
 *   · 只读唯一 `data-dshm-native-sidebar-session-row=<sessionId>`，绝不选择 / 打开会话，
 *     也不排定时器重试；
 *   · 无 / 多 / 错值 / 空内容都不 ready，分别报 missing / ambiguous / target-mismatch / empty；
 *   · 快照严格只有 `{sessionId, ready, error}`（内容与点击都在原版 DOM 里，原生不另建命中表）；
 *   · 卸载摘 bridge、撤根标记。
 */
function checkSidebarSessionRow(source) {
  let markers = [];
  let opened = 0;
  const slotContent = [];
  const slotItem = {
    tagName: 'DIV',
    textContent: '',
    getAttribute: () => null,
    querySelectorAll: (selector) => selector === '*' ? slotContent : [],
  };
  const contentButton = () => ({ tagName: 'BUTTON', textContent: '', getAttribute: () => null });
  const marker = (sessionId = 's') => ({
    getAttribute: (name) => name === 'data-dshm-native-sidebar-session-row' ? sessionId : null,
    getBoundingClientRect: () => ({ left: 10, top: 20, right: 210, bottom: 60, width: 200, height: 40 }),
    querySelectorAll: (selector) => selector === '[data-slot-item]' ? [slotItem] : [],
  });
  const state = boot(source, 'sidebar-session-row', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => {
        opened += 1;
        return true;
      },
      setTimeout: () => { throw new Error('sidebar-session-row must not schedule a retry'); },
      clearTimeout() {},
    },
    querySelectorAll: (selector) => selector === '[data-dshm-native-sidebar-session-row]' ? markers : [],
    documentBody: {},
  });
  const api = state.api;

  assert.equal(opened, 0, 'sidebar row projection must never adopt or open a session');
  assert.equal(state.panel, undefined);
  assert.equal(api.mode, 'sidebar-session-row', 'the bridge must declare the exact mode');
  // 行内小卡不承载弹层：公告 / 菜单 / 对话框必须被隐藏，而不是像详情卡那样放行。
  const rowCssStart = source.indexOf('const SIDEBAR_SESSION_ROW_CSS = [');
  const rowCssEnd = source.indexOf("].join('');", rowCssStart);
  assert.ok(rowCssStart >= 0 && rowCssEnd > rowCssStart, 'the row projection css block must stay extractable');
  const rowCss = source.slice(rowCssStart, rowCssEnd);
  assert.ok(rowCss.includes('SIDEBAR_SESSION_ROW_SCOPE + \' [role="dialog"],\''),
    'the row card css must hide app dialogs instead of hosting them');
  assert.equal(rowCss.includes('\' [role="dialog"][aria-modal="true"],\''), false,
    'the row card css must not whitelist modals back into the card');

  let snapshot = api.snapshot();
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-missing');
  assert.deepEqual(Object.keys(snapshot).sort(), ['error', 'ready', 'sessionId'],
    'the snapshot must stay the strict read-only sidebar row shape');

  markers = [marker('other')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-target-mismatch');

  markers = [marker('s'), marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-ambiguous');

  slotContent.length = 0;
  markers = [marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  slotContent.push(contentButton());
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.sessionId, 's');
  assert.equal(opened, 0, 'row content growth must never adopt a session');

  slotContent.length = 0;
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined, 'the probe bridge must be removed on unload');
  assert.equal(state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'the root mode attribute must be removed on unload');
  assert.equal(opened, 0);
}

/**
 * 侧栏行内投影的 ArkUI 半边：模式白名单、精确会话闸门、按实测高度就绪、可交互但有内容才接命中、
 * 不抢键盘焦点、永远不画加载 / 失败状态卡。
 */
function checkSidebarSessionRowSurface(source) {
  assert.ok(source.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW: string = 'sidebar-session-row';"),
    'the row projection mode must stay a named constant');
  assert.ok(source.includes('  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW) {\n' +
    '    return DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW;\n  }'),
    'the row projection mode must stay in the surface mode allowlist');
  assert.ok(source.includes('this.rowProjectionMode()) && this.sessionId.trim().length === 0'),
    'the row projection must refuse to load without an exact session');
  assert.ok(source.includes('private rowProjectionHitMode(): HitTestMode {\n' +
    '    return this.bodyReady ? HitTestMode.Default : HitTestMode.None;\n  }'),
    'the row projection may only take hits once the page reported real content');
  assert.ok(source.includes('if (this.rowProjectionMode()) { return this.rowProjectionHitMode(); }'),
    'the row projection web must route its hit mode through the content gate');
  const projectedHits = source.split('.hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode()').length - 1;
  assert.equal(projectedHits, 2,
    'the card container and its inner stack must route their hit mode through the content gate');
  // 只在失败态禁用：`enabled(false)` 会把这条 ArkWeb 的文档加载一起冻住，卡永远量不到内容
  // （2026-12-12 真机：按 bodyReady 禁用时卡页恒 about:blank、高度恒为探测值）。
  assert.ok(source.includes('.enabled(this.rowProjectionMode() ? this.surfaceState !== STATE_FAILED : true)'),
    'the row projection web must stay enabled while it loads, or the document never starts');
  assert.ok(source.includes("if (this.rowProjectionMode()) { this.onRowProjectionHover(hovered); }"),
    'the row projection must report its own hover so the host can hold the anchor');
  assert.ok(source.includes('if (this.rowProjectionMode()) { return false; }'),
    'the row projection must never take keyboard focus away from the native rows');
  assert.ok(source.includes('!this.inlineActionMenuMode() && !this.rowProjectionMode() && !this.sidebarFooterMode()) { this.statusOverlay() }'),
    'the row projection must never paint the loading / failure card');
  assert.ok(source.includes('incognitoMode: !(this.inputOverlayMode() || this.rowProjectionMode() || this.sidebarFooterMode() ||'),
    'the row projection must share the workspace storage or first-run dialogs replay forever');

  const start = source.indexOf('    // 行内投影只认精确会话');
  const end = source.indexOf('    // 页脚投影：没有会话闸门', start);
  assert.ok(start >= 0 && end > start, 'the row projection snapshot branch must stay extractable');
  const block = source.slice(start, end);
  assert.ok(block.includes('snapshot.sessionId === this.sessionId'),
    'the row projection must only accept the injected session');
  assert.ok(block.includes('snapshot.contentHeight'),
    'the row projection must size itself from the page-measured height');
  assert.ok(block.includes('this.bodyReady = next > 0;'),
    'the row projection must stay hidden until the page reports a real height');

  // 命中区不能沿用输入浮层的矩形表：那条分支在没有矩形时会给出零面积，卡内控件就永远点不到。
  const regionStart = source.indexOf('  private overlayResponseRegion(): Rectangle | Rectangle[] {');
  const regionEnd = source.indexOf('\n  @Builder', regionStart);
  assert.ok(regionStart >= 0 && regionEnd > regionStart, 'overlayResponseRegion must stay extractable');
  assert.equal(source.slice(regionStart, regionEnd).includes('rowProjectionMode'), false,
    'the row projection must not narrow its hit area to the input-overlay rects');
  // 页面必须共享主工作台存储：incognito 会丢掉「公告已读」，每挂一次就再弹一次首启公告。
  assert.ok(source.includes('incognitoMode: !(this.inputOverlayMode() || this.rowProjectionMode() ||'),
    'the row projection must share the workspace storage or first-run dialogs replay forever');
}

/**
 * 侧栏页脚投影（`sidebar.footer.action`）：
 *   · pack 补丁给 stock `.footerActions` 打稳定属性，且**只**在该 companion 模式里把槽位
 *     `wide` 强制为真 —— 原生侧栏始终展开，窄档只会画一个无文本图标（`RailButton`）；
 *   · 裁剪只藏 `#root`，**不**藏 body：原版详情弹层是 body 级 portal，藏了就连弹层一起没；
 *   · 快照严格只有 `{ready, error, contentHeight}`，高度来自真实 DOM 量测。
 */
function checkSidebarFooter(source) {
  const fixture = 'const a=(0,react_jsx_runtime.jsxs)(`div`,{className:SidebarRoot_module_css_default.footArea,children:['
    + '(0,react_jsx_runtime.jsx)(`div`,{className:SidebarRoot_module_css_default.footerActions,'
    + 'children:renderSlot(`sidebar.footer.action`,{wide})}),'
    + '(0,react_jsx_runtime.jsx)(`div`,{className:SidebarRoot_module_css_default.settingsArea,'
    + 'children:renderSlot(`sidebar.settings`,{wide})})]});';
  const adapted = sidebarFooterSource(fixture);
  assert.notEqual(adapted, fixture);
  assert.equal(adapted.split('data-dshm-native-sidebar-footer').length, 2,
    'the footer attribute must be inserted exactly once');
  assert.equal(sidebarFooterSource(adapted), adapted, 'the footer patch must be idempotent');
  assert.equal(sidebarFooterSource(fixture, false), fixture, 'a disabled footer patch must not modify the source');
  assert.throws(() => sidebarFooterSource('changed upstream selector'), /anchor|Review/);
  const wideExpr = '{wide:wide||globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`sidebar-footer`})';
  assert.ok(adapted.includes(wideExpr), 'the footer slot must force wide in the companion mode');
  const wideOf = (mode) => runInNewContext(
    'var wide=false;({wide:wide||globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===`sidebar-footer`}).wide',
    { __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode });
  assert.equal(wideOf('sidebar-footer'), true, 'the companion must always take the wide card branch');
  for (const mode of [undefined, 'settings', 'right-dock', 'session-header']) {
    assert.equal(wideOf(mode), false, 'normal WebUI and other companions must keep the stock wide flag');
  }
  // 上一轮试做产物（只有属性、没有 wide 强制）也要被就地补齐，而不是当成"已完成"跳过。
  const legacy = fixture.replace('children:renderSlot(`sidebar.footer.action`,{wide})',
    '/* DSHM_SIDEBAR_FOOTER_ATTR */"data-dshm-native-sidebar-footer":"",children:renderSlot(`sidebar.footer.action`,{wide})');
  const repaired = sidebarFooterSource(legacy);
  assert.ok(repaired.includes(wideExpr), 'a legacy attribute-only patch must be upgraded to force wide');
  assert.equal(repaired.split('data-dshm-native-sidebar-footer').length, 2,
    'the legacy upgrade must not insert the attribute twice');

  let markers = [];
  const slotContent = [];
  assert.ok(source.includes("style.setProperty('width', width + 'px', 'important');"),
    'the page must pin the footer block to the injected strip width');
  assert.ok(source.includes('globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SIDEBAR_WIDTH__'),
    'the page must read the injected sidebar strip width');
  const slotItem = {
    tagName: 'DIV',
    textContent: '',
    getAttribute: () => null,
    querySelectorAll: (selector) => selector === '*' ? slotContent : [],
  };
  const contentButton = () => ({ tagName: 'BUTTON', textContent: '', getAttribute: () => null });
  const marker = () => ({
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 240, bottom: 64, width: 240, height: 64 }),
    querySelectorAll: (selector) => selector === '[data-slot-item]' ? [slotItem] : [],
  });
  const state = boot(source, 'sidebar-footer', {
    querySelectorAll: (selector) => selector === '[data-dshm-native-sidebar-footer]' ? markers : [],
    documentBody: {},
  });
  const api = state.api;
  assert.equal(api.mode, 'sidebar-footer', 'the bridge must declare the exact mode');

  let snapshot = api.snapshot();
  assert.deepEqual(Object.keys(snapshot).sort(), ['contentHeight', 'error', 'ready'],
    'the snapshot must stay the strict footer shape');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-footer-missing');
  assert.equal(snapshot.contentHeight, 0);

  markers = [marker(), marker()];
  snapshot = api.snapshot();
  assert.equal(snapshot.error, 'sidebar-footer-ambiguous');

  slotContent.length = 0;
  markers = [marker()];
  snapshot = api.snapshot();
  assert.equal(snapshot.error, 'sidebar-footer-empty');

  slotContent.push(contentButton());
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.contentHeight, 64, 'the footer height must come from the real marker rect');

  const cssStart = source.indexOf('const SIDEBAR_FOOTER_CSS = [');
  const cssEnd = source.indexOf("].join('');", cssStart);
  assert.ok(cssStart >= 0 && cssEnd > cssStart, 'the sidebar footer css block must stay extractable');
  const css = source.slice(cssStart, cssEnd);
  assert.ok(css.includes("' #root{visibility:hidden!important}'"),
    'the footer crop must hide the app root shell');
  assert.equal(css.includes('body{visibility:hidden'), false,
    'the footer crop must not hide body-level portals (the original details popup lives there)');
  assert.ok(css.includes('position:fixed!important;left:0!important;'),
    'the footer block must be pinned to the top-left of the host');
  assert.ok(css.includes("' [data-shell-overlay]{visibility:hidden!important}'"),
    'the footer crop must keep full-page shell overlays out');

  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined,
    'the footer bridge must be removed on unload');
  assert.equal(state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'the root mode attribute must be removed on unload');
}

/**
 * 侧栏页脚投影的 ArkUI 半边：模式白名单、无会话闸门、按实测高度就绪、就绪后才接命中、
 * 不画加载 / 失败状态卡；宿主只在**宿主地址就绪且侧栏展开**时挂载（上一轮就是挂早了停在
 * `about:blank` 的 fallback），宽度取侧栏实际宽度（上一轮取成整窗）。
 */
/*
 * 插件槽承载面的**外观档位**（续七十六/本轮 A 线）：
 * 这几条判据此前一条都没有 —— 本闸只管注册 / 行为 / 快照自洽，材质与 hover 换掉也全绿。
 * 每条都钉在「WebUI 真源 CSS 的某个行号」上，改回去必须判红：
 *   · CONF-04 危险菜单行：`Menu.module.css:356-360` `.danger:hover` 用
 *     `--dsw-alias-interactive-bg-hover-danger`（`design-platform.css:243` 亮 rgba(236,19,19,0.05) /
 *     `:398` 暗 rgba(242,90,90,0.15)），原生对应 `desktop_surface_hover_danger`；
 *   · 菜单行禁用档：`Menu.module.css:278-282` 是 `opacity: 0.4`，不是 0.45；
 *   · 分隔线：`Menu.module.css:377-381` `.separator{background:border-l2}` ⇒ `desktop_hairline_l2`；
 *   · 行内投影卡：`HoverCard.module.css:93-105` `.preview` = r-lg(16) + bg-layer-1 + elevation-panel；
 *   · 页脚承载面：`SidebarRoot.module.css:866-883` `.footArea/.footerActions` 无底色/描边/圆角；
 *   · 插件管理页列表行（PEND-04）：`PluginManagerPage.module.css:446-456,527-531` 与
 *     `DiscoverSection.module.css:112-126` 都是「无底色 + r-xl(20) + hover 才出 interactive-bg-hover」，
 *     且原版每个 hover 都套 `@media (hover: hover)`，原生对应 `hoverPointer` 闸 + `desktop_surface_hover`；
 *   · 版本面板卡：`settings-card-fill/stroke` = `bg-layer-2`/`border-l4`（`base.css:32-33`）。
 */
function checkSlotSurfaceTier(source, pane) {
  // CONF-04：危险菜单行 hover / focus 必须走 danger 档，不许回落到通用 hover。
  assert.ok(source.includes("(item.danger ? $r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover'))"),
    'a danger menu row must take the danger hover fill, not the generic one');
  assert.equal(source.includes('$r(\'app.color.desktop_surface_hover_danger\')'), true,
    'CONF-04 must be backed by a real token resource, not a bare colour');
  // 不用 item.danger 的第二条 hover 臂（例如另写一处 backgroundColor(desktop_surface_hover)）都会漏掉危险行。
  assert.equal((source.match(/desktop_surface_hover'\)/gu) ?? []).length >= 1, true,
    'the plain hover fill must stay the default arm');

  // 菜单行禁用档：Menu.module.css:278-282 opacity 0.4。
  assert.ok(source.includes('.opacity(item.disabled ? 0.4 : 1)'),
    'a disabled menu row must dim to 0.4 like the WebUI menu item');
  assert.equal(source.includes('.opacity(item.disabled ? 0.45 : 1)'), false,
    'the old 0.45 dim is not the WebUI value');

  // 分隔线：border-l2（亮 rgba(0,0,0,0.1) / 暗 rgba(255,255,255,0.12)）。
  const separators = (source.match(/strokeWidth\(0\.5\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)/gu) ?? []).length;
  assert.ok(separators >= 2, 'the menu separators must paint border-l2, not the generic workspace border');

  // 行内投影卡：卡片档（layer2 + l4 描边 + lg 圆角 + elevation offsetY token）。
  assert.ok(source.includes('(this.bodyReady ? $r(\'app.color.desktop_surface_layer2\') : Color.Transparent) : this.pageBackground())'),
    'the row projection card must sit on the layer-2 card surface');
  assert.ok(source.includes('.borderRadius(this.rowProjectionMode() ? DESKTOP_RADIUS_LG : 0)'),
    'the row projection card must take radius-lg like the WebUI hover card');
  assert.ok(source.includes('color: $r(\'app.color.desktop_hairline_l4\') })'),
    'the row projection card must carry the hairline l4 stroke');
  assert.ok(source.includes('offsetY: this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_OFFSET_Y : 0'),
    'the row projection card must use the shared elevation offset');
  assert.equal(source.includes('.borderRadius(this.rowProjectionMode() ? 12 : 0)'), false,
    'a bare 12 radius on the projection card is the old self-invented tier');

  // 页脚承载面：WebUI 页脚座位没有任何底座，原生必须透明，由父侧栏面绘制。
  assert.ok(source.includes('if (this.sidebarFooterMode()) {\n      return Color.Transparent;\n    }'),
    'the sidebar footer carrier must stay transparent like the WebUI footer seats');

  // PEND-04：列表行「透明行 + hover 薄纱」，且 hover 必须被 hover: hover 闸过滤。
  assert.ok(pane.includes("import { observeDesktopHoverPointer, releaseDesktopHoverPointer } from './DesktopHoverPointer';"),
    'the plugins pane must take the same hover-capability gate as the WebUI @media (hover: hover)');
  assert.ok(pane.includes('observeDesktopHoverPointer(this.onHoverPointer);'),
    'the plugins pane must subscribe to the hover capability on appear');
  assert.ok(pane.includes('releaseDesktopHoverPointer(this.onHoverPointer);'),
    'the plugins pane must release the hover capability on disappear');
  assert.ok(pane.includes("return this.hoverPointer && current === id ?\n      $r('app.color.desktop_surface_hover') : Color.Transparent;"),
    'row hover must paint the shared hover wash and nothing when not hovered');
  assert.ok(pane.includes('this.rowHoverFill(this.hoveredSettingsCard, this.settingsBasicCardId(scope))'),
    'the built-in plugin settings rows must use the transparent row + hover wash');
  assert.ok(pane.includes('this.rowHoverFill(this.hoveredMarketCard, this.marketCardKey(entry))'),
    'the discover rows must use the transparent row + hover wash');
  const runtimeRowStart = pane.indexOf('struct DesktopRuntimePluginRow {');
  const runtimeRowEnd = pane.indexOf('\n  }\n}\n', runtimeRowStart);
  assert.ok(runtimeRowStart >= 0 && runtimeRowEnd > runtimeRowStart,
    'the runtime row struct must stay extractable');
  const runtimeRow = pane.slice(runtimeRowStart, runtimeRowEnd);
  assert.ok(runtimeRow.includes('.borderRadius(Radius.XL)'),
    'a plugin list row must take radius-xl like the WebUI .card');
  assert.ok(runtimeRow.includes('.backgroundColor(this.hovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)'),
    'a plugin list row must stay transparent until hovered');
  assert.equal(runtimeRow.includes("app.color.workspace_panel"),
    false, 'the plugin list row must not keep the opaque workspace panel fill');
  assert.ok(runtimeRow.includes('.onHover((hovered: boolean): void => { this.onHoverRow(this.row.id, hovered); })'),
    'a plugin list row must report its own hover to the pane');

  // 版本面板卡：settings-card-fill / -stroke ⇒ layer2 / hairline l4。
  assert.equal((pane.match(/\$r\('app\.color\.desktop_surface_layer2'\)/gu) ?? []).length >= 2, true,
    'the plugin version panels must sit on the layer-2 card fill');
  assert.equal((pane.match(/border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)/gu) ?? []).length >= 2,
    true, 'the plugin version panels must carry the hairline l4 stroke');
}

function checkSidebarFooterSurface(source, page = workspacePage) {
  assert.ok(source.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER: string = 'sidebar-footer';"),
    'the footer projection mode must stay a named constant');
  assert.ok(source.includes('  if (value === DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER) {\n' +
    '    return DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_FOOTER;\n  }'),
    'the footer projection mode must stay in the surface mode allowlist');
  assert.ok(source.includes('const SIDEBAR_FOOTER_PROBE_HEIGHT: number = 32;'),
    'the footer projection must keep a probe height so the document can lay out');
  assert.ok(source.includes('const MAX_SIDEBAR_FOOTER_HEIGHT: number = 320;'),
    'the footer projection must cap its height');
  assert.ok(source.includes('(${measureFooter} && api.mode !== "sidebar-footer")'),
    'the snapshot script must reject a page that is not in footer mode');
  assert.ok(source.includes("var footerMarker = document.querySelector('[data-dshm-native-sidebar-footer]');"),
    'the snapshot script must measure the real footer marker');
  // 页脚与会话无关：没有会话时**不能**像行内投影那样拒载。
  const sessionGate = source.indexOf('this.rowProjectionMode()) && this.sessionId.trim().length === 0');
  assert.ok(sessionGate >= 0, 'the row projection session gate must stay extractable');
  assert.equal(source.slice(sessionGate, sessionGate + 220).includes('sidebarFooterMode'), false,
    'the footer projection must not require a session');

  const start = source.indexOf('    // 页脚投影：没有会话闸门');
  const end = source.indexOf('    // 命令草稿写回要先于关窗与附件消费', start);
  assert.ok(start >= 0 && end > start, 'the footer projection snapshot branch must stay extractable');
  const block = source.slice(start, end);
  assert.ok(block.includes('snapshot.contentHeight'),
    'the footer projection must size itself from the page-measured height');
  assert.ok(block.includes('this.onFooterHeight(next);'),
    'the footer projection must report its height to the host so the sidebar can make room');
  assert.ok(block.includes('this.bodyReady = next > 0;'),
    'the footer projection must stay hidden until the page reports a real height');
  assert.equal(block.includes('this.sessionId'), false,
    'the footer projection must not gate on a session');
  assert.ok(source.includes('this.sidebarFooterMode() ?\n' +
    '      (this.sidebarFooterHeight > 0 ? this.sidebarFooterHeight : SIDEBAR_FOOTER_PROBE_HEIGHT) :'),
    'the footer host must grow from the measured height and fall back to the probe strip');
  assert.ok(source.includes('if (this.sidebarFooterMode()) { return this.bodyReady; }'),
    'the footer web may only take keyboard focus once the page is ready');
  // 宿主侧：挂载条件与宽度来源。
  assert.ok(page.includes('private sidebarFooterVisible(): boolean {'),
    'the workspace must gate the footer host behind an explicit predicate');
  assert.ok(page.includes('return this.hostUrl.length > 0 && !this.sidebarCollapsed &&'),
    'the footer host must not mount before the host url is ready, nor while the sidebar is collapsed');
  assert.ok(page.includes('if (this.sidebarFooterVisible()) {\n        this.SidebarFooterLayer()\n      }'),
    'the footer host must be mounted at the workbench top level');
  assert.ok(page.includes('if (!this.sidebarCollapsed && this.sidebarFooterHeight > 0) {\n          Blank().height(this.sidebarFooterHeight)\n        }'),
    'the sidebar must reserve the measured footer height above the account row');
  const layerStart = page.indexOf('private SidebarFooterLayer() {');
  const layerEnd = page.indexOf('\n  @Builder', layerStart);
  assert.ok(layerStart >= 0 && layerEnd > layerStart, 'the footer layer builder must stay extractable');
  const layer = page.slice(layerStart, layerEnd);
  assert.ok(layer.includes('onFooterHeight:'), 'the footer layer must consume the measured height');
  assert.ok(layer.includes('sidebarFooterWidth: this.sidebarFooterLayerWidth()'),
    'the footer layer must hand the sidebar strip width to the surface');
  assert.ok(page.includes('const width: number = track - this.sidebarFooterInset() * 2;'),
    'the footer width must be the sidebar track minus both insets');
  // 宿主页保持整窗宽（宽档布局），只有命中区与页脚块宽度跟着侧栏走。
  assert.ok(source.includes('globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SIDEBAR_WIDTH__ = ${Math.round(this.sidebarFooterWidth)};'),
    'the footer surface must inject the sidebar strip width into the page');
  assert.ok(source.includes('return { x: 0, y: 0, width: this.sidebarFooterWidth, height: this.sidebarFooterHeight };'),
    'the footer surface must only take hits inside the sidebar strip');
  assert.ok(layer.includes('.padding({ left: this.sidebarFooterInset(), right: this.sidebarFooterInset(),'),
    'the footer layer must inset itself to the sidebar track');
}

/*
 * cordis 自定义客户端页（主区 `main-panel` 定向）：
 *   · 定向键是插件 id，页面侧按客户端半包的模块 id `dyn/<pluginId>` **精确匹配**——
 *     runner 用 `moduleIdOf(id) => dyn/${id}` 载入，槽位条目的 `entry.module` 就是这个 id；
 *   · 一个都没匹配到时报 `cordis-panel-pending`（可自愈的等待态），**绝不退成目录第一条**，
 *     否则会把别的插件的面板当成它的客户端页；
 *   · 原生侧只在 `main-panel` 形态注入这个键，等待期保持加载态并顺延桥接期限，不落失败卡。
 */
/*
 * 插件面 `window.open` / `target="_blank"`：
 *   · 宿主没有浏览器标签页 ⇒ 不建 ArkWeb 子窗，但**必须**把 handler 的控制器显式置空，
 *     否则新窗口的渲染进程会被卡住（SDK web.d.ts 原文）；
 *   · 只把 http(s) 交给系统外开桥，`about:` / `javascript:` / `data:` / `file:` 一律丢弃，
 *     否则插件可以借 `window.open` 把内部页塞给系统或执行脚本类协议。
 */
function checkSurfaceWindowOpen(source) {
  assert.ok(source.includes('.allowWindowOpenMethod(true)') && source.includes('.multiWindowAccess(true)'),
    'plugin surfaces must let window.open and target=_blank reach the native handler');
  assert.ok(source.includes('.onWindowNew((event: OnWindowNewEvent): void => {'),
    'plugin surfaces must handle the new-window event themselves');
  assert.ok(source.includes('event.handler.setWebController(null);'),
    'the rejected child window must be closed explicitly or its renderer blocks');
  assert.ok(source.includes('const href: string = '), 'the new-window target must be read once');
  assert.ok(source.includes("if (!lower.startsWith('http://') && !lower.startsWith('https://')) { return; }"),
    'only http(s) may leave the app');
  assert.ok(source.includes('openExternalUrl(value).catch((): void => {});'),
    'the accepted link must go through the system open bridge');
}

/*
 * 插件清单变化 → 已挂载的原版面重载：
 *   · 原版页面的模块与槽位注册在文档加载时就固定，停用 / 启用 / 升级后不重载就会继续
 *     显示旧 DOM（右槽药丸、原版面板都属于这一类）；
 *   · 只在页面已就绪时重载，并且走防抖——装机过程会连发多条插件事件；
 *   · 组件卸载必须把待定的重载计时器清掉，否则会对着已销毁的宿主再 restart 一次。
 */
function checkPluginEpochReload(source) {
  assert.ok(source.includes("@Prop @Watch('pluginEpochChanged') pluginEpoch: number = 0;"),
    'surfaces must watch the plugin-manager epoch');
  assert.ok(source.includes("const PLUGIN_RELOAD_DEBOUNCE_MS: number = 600;"),
    'the plugin reload must keep a named debounce');
  assert.ok(source.includes('private pluginEpochChanged(): void {'),
    'surfaces must implement the plugin-manager reload hook');
  assert.ok(source.includes("    if (!this.alive || !this.readyDoc) { return; }\n    if (this.pluginReloadTimer !== -1)"),
    'a plugin change may only reload a mounted, ready document');
  assert.ok(source.includes('clearTimeout(this.pluginReloadTimer);') &&
    source.includes('this.pluginReloadTimer = setTimeout((): void => {'),
  'plugin changes must be debounced through the reload timer');
  const reloadBody = source.slice(source.indexOf('this.pluginReloadTimer = setTimeout((): void => {'));
  assert.ok(reloadBody.includes('if (!this.alive || !this.readyDoc) { return; }') &&
    reloadBody.includes('this.restart();'),
  'the debounced reload must re-check the surface before restarting');
  assert.ok(source.includes('if (this.pluginReloadTimer !== -1) {\n      clearTimeout(this.pluginReloadTimer);\n' +
    '      this.pluginReloadTimer = -1;\n    }'),
  'an unmounted surface must drop its pending reload');
}

function checkCordisPanelTarget(source, nativeSource) {
  assert.ok(source.includes("const CORDIS_PLUGIN_GLOBAL = '__DSHM_NATIVE_PLUGIN_SURFACE_CORDIS_PLUGIN__';"),
    'the cordis target global must stay a named constant');
  assert.ok(source.includes("const CORDIS_MODULE_PREFIX = 'dyn/';"),
    'the cordis client-half module prefix must stay dyn/');
  assert.ok(source.includes('cordis: \'\','),
    'the main-panel state must carry the cordis target');
  assert.ok(source.includes('const wantModule = panel.cordis.length > 0 ? CORDIS_MODULE_PREFIX + panel.cordis : \'\';'),
    'the panel catalog must derive the wanted module from the cordis target');
  assert.ok(source.includes('return rows.filter((row) => row.module === wantModule)'),
    'the panel catalog must keep only the targeted plugin client half');
  assert.ok(source.includes('\tif (panel.cordis.length > 0) {\n' +
    '\t\t// cordis 定向：目录已被收窄成该插件客户端半包注册的那一条，选中它（没有就等）。'),
    'the cordis selection must win over a stale native panel id');
  const pendingAnchor = source.indexOf('} else if (panel.cordis.length > 0) {');
  const notReadyAnchor = source.indexOf("} else if (panel.target.length > 0) {\n\t\tnext = 'panel-not-ready';");
  assert.ok(pendingAnchor > 0 && notReadyAnchor > pendingAnchor,
    'a missing cordis panel must report its own pending state before the generic not-ready ones');
  assert.ok(source.includes("next = 'cordis-panel-pending';"),
    'the cordis pending state must stay named');
  assert.ok(source.includes('panel.cordis = readCordisPlugin();'),
    'the main-panel mode must read the native cordis target at start');
  assert.ok(source.includes("panel.cordis = '';"),
    'the main-panel mode must clear the cordis target on dispose');

  assert.ok(nativeSource.includes("@Prop @Watch('cordisChanged') cordisPlugin: string = '';"),
    'the surface must watch the cordis target so a new plugin reloads the page');
  assert.ok(nativeSource.includes('private cordisChanged(): void {\n    this.restart();\n  }'),
    'switching the cordis target must restart the surface');
  assert.ok(nativeSource.includes("hostMode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL &&\n" +
    '      this.cordisPlugin.trim().length > 0 ?'),
    'the cordis target may only be injected in the main-panel form');
  assert.ok(nativeSource.includes('globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_CORDIS_PLUGIN__ = ${JSON.stringify(this.cordisPlugin)};'),
    'the injected cordis target must be the exact plugin id');
  assert.ok(nativeSource.includes("snapshot.error === 'cordis-panel-pending') {\n" +
    '      if (!this.cordisPending) { this.cordisPending = true; }\n' +
    '      this.bridgeDeadline = Date.now() + this.navigationTimeout();'),
    'the pending cordis panel must keep loading and extend the bridge deadline');
  assert.ok(nativeSource.includes('if (this.cordisPending) {\n' +
    '      // 目标插件的客户端页还没挂上'),
    'the pending state must own the loading copy');
  assert.ok(nativeSource.includes('this.cordisPending = false;\n    this.bodyReady = false;'),
    'a restart must drop the pending state');
}

/*
 * 输入区扩展面（mode `composer-dock`）：
 *   · 只按精确注入会话打开一次原版会话（`__DSHM_OPEN_WORKSPACE_SESSION__`），
 *     有界重试也只复用这一次，绝不重开；
 *   · fake runtime 复用 hero-options 同一套真假 DOM：item 下恒有空 `[data-slot-item]`
 *     包装，内容由 `querySelectorAll('*')` 现算，随宿主真实控件有/空动态切换；
 *   · 只读唯一 `data-dshm-native-composer-dock=<sessionId>`，值必须逐字等于注入会话；
 *     无 / 多 / 错值 / 空内容都不 ready，分别报 missing / ambiguous / target-mismatch / empty；
 *   · 快照严格只有 `{sessionId, ready, error}`；热移除退回 missing，卸载摘 bridge、
 *     断开观察器并清掉计时器。
 */
function checkComposerDock(source) {
  let markers = [];
  const timers = [];
  let nextId = 1;
  let opened = 0;
  let observer = null;
  const slotContent = [];
  const slotItem = {
    tagName: 'DIV',
    textContent: '',
    getAttribute: () => null,
    querySelectorAll: (selector) => selector === '*' ? slotContent : [],
  };
  const contentButton = () => ({ tagName: 'BUTTON', textContent: '', getAttribute: () => null });
  const marker = (sessionId = 's') => ({
    getAttribute: (name) => name === 'data-dshm-native-composer-dock' ? sessionId : null,
    querySelectorAll: (selector) => selector === '[data-slot-item]' ? [slotItem] : [],
  });
  const state = boot(source, 'composer-dock', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        assert.equal(id, 's');
        opened += 1;
        return true;
      },
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
      MutationObserver: class {
        constructor(run) { this.run = run; observer = this; }
        observe() {}
        disconnect() { observer = null; }
      },
    },
    querySelectorAll: (selector) => selector === '[data-dshm-native-composer-dock]' ? markers : [],
    documentBody: {},
  });
  const api = state.api;
  const runNext = () => {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) return false;
    timer.done = true;
    timer.run();
    return true;
  };
  const fire = () => { if (observer !== null) observer.run(); };

  // 原版会话只 open 一次；标记还没上屏 ⇒ 不 ready，报 missing。
  assert.equal(state.panel, undefined);
  assert.equal(opened, 1, 'the exact target session must be opened exactly once');
  let snapshot = api.snapshot();
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'composer-dock-missing');
  assert.deepEqual(Object.keys(snapshot).sort(), ['error', 'ready', 'sessionId'],
    'the snapshot must stay the strict read-only composer-dock shape');

  // 有界重试复用同一次 open，不重开会话。
  assert.equal(runNext(), true, 'a bounded retry must be pending while the marker is absent');
  assert.equal(opened, 1, 'retries must never reopen the session');

  // 属性值不是本会话 / 多个标记 ⇒ 不 ready，也不挑选、不展示。
  markers = [marker('other')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'composer-dock-target-mismatch');
  markers = [marker('s'), marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'composer-dock-ambiguous');

  // 唯一精确标记但只有空 item 包装 ⇒ empty，不把容器当内容。
  slotContent.length = 0;
  markers = [marker('s')];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'composer-dock-empty');

  // 同一节点真实控件出现 ⇒ 现读即 ready，不重挂、不再打开会话。
  slotContent.push(contentButton());
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.sessionId, 's');
  assert.equal(opened, 1, 'content growth must never adopt the session again');

  // 宿主控件又变空 ⇒ 立刻退回 empty；热移除标记 ⇒ 退回 missing，全程不重开。
  slotContent.length = 0;
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'composer-dock-empty');
  markers = [];
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'composer-dock-missing');
  assert.equal(opened, 1, 'DOM growth/removal must never remount or reopen the session');

  // 卸载：摘 bridge、断开观察器、清掉计时器。
  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined, 'the probe bridge must be removed on unload');
  assert.equal(observer, null, 'the observer must disconnect on unload');
  assert.equal(timers.filter((timer) => !timer.done).length, 0, 'no timer may survive unload');
}

/*
 * pack 补丁 fixture：只给 `.headerUtilities` owner 加会话范围属性，锚点唯一。
 * 连带证明 idempotent（第二次原样返回）与 fail loudly（锚点/符号缺失即抛）。
 */
function checkSessionHeaderPatch() {
  const fixture = 'const a=(0,react_jsx_runtime.jsxs)(`div`,{className:ConversationRoot_module_css_default.headerUtilities,children:[renderSlot(`conversation.session.header.utilities`,{}),renderFactorySlot(`contextMenu.button`,{target:{kind:`sessionHeader`,value:{sessionId}},label:t(`header.more`),size:`sm`})]});'
    + 'const b={className:ConversationRoot_module_css_default.body,"data-conversation-content":``,"data-conversation-session":sessionId};';
  const adapted = sessionHeaderUtilitiesSource(fixture);
  assert.ok(adapted.includes('"data-dshm-session-header-utilities":sessionId,'), 'session header attribute was not inserted');
  assert.equal(adapted.split('data-dshm-session-header-utilities').length, 2, 'attribute must be inserted exactly once');
  assert.equal(adapted.split('className:ConversationRoot_module_css_default.headerUtilities').length, 2, 'owner class must stay once');
  assert.equal(sessionHeaderUtilitiesSource(adapted), adapted, 'patch must be idempotent');
  assert.equal(sessionHeaderUtilitiesSource(fixture, false), fixture, 'disabled patch must not modify source');
  assert.throws(() => sessionHeaderUtilitiesSource('changed upstream selector'), /anchor|Review/);
  assert.throws(() => sessionHeaderUtilitiesSource(fixture.replace('"data-conversation-session":sessionId', '"data-conversation-session":other')), /sessionId/);
}

/*
 * pack 补丁 fixture：sidebar-right 的宿主标记取值。原版 Better Sidebar 的 CSS 见到
 * `data-sidebar-right-panel="fullscreen"` 就隐藏底部工作台，所以 session-header 嵌入且
 * 收起时必须发 `push`；展开态仍 `fullscreen`，普通 WebUI 逐字节不变。
 */
function checkSessionHeaderPanelPatch() {
  const fixture = 'const node={"data-sidebar-right-session":sessionId,"data-sidebar-right-panel":fullscreen?`fullscreen`:`push`,"data-sidebar-right-open":expanded||void 0,"data-sidebar-right-opening":opening||void 0,};';
  const adapted = sessionHeaderCollapsedPanelSource(fixture);
  assert.notEqual(adapted, fixture);
  assert.equal(adapted.split('DSHM_SESSION_HEADER_COLLAPSED_PANEL').length, 2, 'marker must be inserted exactly once');
  assert.equal(adapted.split('"data-sidebar-right-panel":').length, 2, 'panel marker must stay once');
  assert.equal(sessionHeaderCollapsedPanelSource(adapted), adapted, 'patch must be idempotent');
  assert.equal(sessionHeaderCollapsedPanelSource(fixture, false), fixture, 'disabled patch must not modify source');
  assert.throws(() => sessionHeaderCollapsedPanelSource('"data-sidebar-right-panel":fullscreen?`x`:`y`,'), /anchor|Review/);

  const panelOf = (text, mode, fullscreen, expanded) => runInNewContext(text + ';node["data-sidebar-right-panel"]', {
    __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode,
    sessionId: 'fixture-session',
    opening: undefined,
    fullscreen,
    expanded,
  });
  // session-header 且收起：fullscreen 标记必须降为 push（底部工作台才可见）。
  assert.equal(panelOf(adapted, 'session-header', true, false), 'push');
  assert.equal(panelOf(adapted, 'session-header', true, undefined), 'push');
  // session-header 但真的展开：保持 stock 的 fullscreen。
  assert.equal(panelOf(adapted, 'session-header', true, true), 'fullscreen');
  // 其余嵌入载体与普通 WebUI：逐字节保持 stock 语义。
  for (const mode of [undefined, 'settings', 'right-dock', 'main-panel']) {
    assert.equal(panelOf(adapted, mode, true, false), 'fullscreen');
    assert.equal(panelOf(adapted, mode, false, false), 'push');
  }
}

function checkInputTriggerMenu(source) {
  const listeners = new Map();
  let promptCalls = 0;
  let pickSpanOverride = false;
  let menuState = { open: false, hit: null, generation: 0, groups: [] };
  const actx = {
    get: () => undefined,
    on: (name, handler) => {
      listeners.set(name, handler);
      return () => { if (listeners.get(name) === handler) listeners.delete(name); };
    },
  };
  const candidate = { name: 'README.md', label: 'README.md', description: 'Workspace file' };
  const controller = {
    menu: { getSnapshot: () => menuState, subscribe: () => () => {} },
    track: (draft, caret, guard, revision) => {
      assert.equal(guard.tier, 'plain');
      menuState = { open: true, hit: { trigger: '@', query: 'read', position: 'inline',
        span: { start: 6, end: 11, draftRev: revision } }, generation: revision,
        groups: [{ source: 'file-mention', status: 'ready', items: [candidate] }] };
    },
    pick: (sourceName, index) => {
      assert.equal(sourceName, 'file-mention');
      assert.equal(index, 0);
      const request = { text: '@README.md ', span: pickSpanOverride ?
        { ...menuState.hit.span, start: menuState.hit.span.start + 1, end: menuState.hit.span.end + 1 } : menuState.hit.span };
      const accepted = listeners.get('slash/input-insert-text')?.(request);
      assert.equal(accepted, true);
      menuState = { open: false, hit: null, generation: menuState.generation, groups: [] };
    },
  };
  const sessions = { scope: (id) => id === 'trigger-session' ? actx : undefined };
  const inputTriggers = { sessionOf: (scope) => { assert.equal(scope, actx); return controller; } };
  const state = boot(source, 'input-trigger-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'trigger-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => { assert.equal(id, 'trigger-session'); return true; },
    },
    ctx: { get: (name) => name === 'sessions' ? sessions : name === 'inputTriggers' ? inputTriggers : undefined },
  });
  assert.equal(state.api.mode, 'input-trigger-menu');
  assert.equal(state.api.track('draft @read', 11, 7), true);
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.menuOpen, true);
  assert.equal(snapshot.menuItems[0].id, 'input:file-mention:0');
  assert.equal(snapshot.menuItems[0].label, 'README.md');
  assert.equal(state.api.track('stale @read', 11, 6), false, 'old native draft revisions must not replace current candidates');
  menuState = { ...menuState, hit: { ...menuState.hit, span: { ...menuState.hit.span, draftRev: 6 } } };
  assert.equal(state.api.select('input:file-mention:0'), false, 'a stale session/span cannot pick a candidate');
  assert.equal(promptCalls, 0);
  assert.equal(state.api.track('draft @read', 11, 8), true);
  snapshot = state.api.snapshot();
  assert.equal(snapshot.menuItems[0].id, 'input:file-mention:0');
  assert.equal(state.api.select('missing'), false);
  assert.equal(state.api.select('input:file-mention:0'), true);
  snapshot = state.api.snapshot();
  assert.equal(snapshot.menuOpen, false);
  assert.equal(snapshot.insertText, '@README.md ');
  assert.equal(snapshot.insertRevision, 8);
  assert.equal(snapshot.insertStart, 6);
  assert.equal(snapshot.insertEnd, 11);
  assert.equal(promptCalls, 0, 'a provider pick must never dispatch a prompt/send');
  assert.equal(state.api.track('draft @read', 11, 9), true);
  snapshot = state.api.snapshot();
  pickSpanOverride = true;
  assert.equal(state.api.select('input:file-mention:0'), false, 'a mismatched pick span must be dropped');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.insertRevision, -1);
  assert.equal(promptCalls, 0);
  state.cleanups.forEach((cleanup) => cleanup());
}

function checkInputTriggerLateAdoption(source) {
  const timers = [];
  let nextId = 1;
  const adoptCalls = [];
  const scopeCalls = [];
  const sessionCalls = [];
  const sessionId = 'fixture-session-A';
  const actx = { get: () => undefined };
  let menuState = { open: false, hit: null, generation: 0, groups: [] };
  const controller = {
    menu: { getSnapshot: () => menuState, subscribe: () => () => {} },
    track: (draft, caret, guard, revision) => {
      menuState = { open: true, hit: { trigger: '@', query: 'alpha', position: 'inline',
        span: { start: 0, end: caret, draftRev: revision } }, generation: revision,
        groups: [{ source: 'file', status: 'ready', items: [{ name: 'README-ALPHA.md', label: 'README-ALPHA.md' }] }] };
    },
    pick: () => {},
  };
  const sessions = { scope: (id) => {
    scopeCalls.push(id);
    return id === sessionId ? actx : undefined;
  } };
  const inputTriggers = { sessionOf: (scope) => {
    sessionCalls.push(scope);
    assert.equal(scope, actx);
    return controller;
  } };
  const state = boot(source, 'input-trigger-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: sessionId,
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => {
        adoptCalls.push(id);
        return adoptCalls.length > 1 && id === sessionId;
      },
      setTimeout: (run) => { const id = nextId++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
    },
    ctx: { get: (name) => name === 'sessions' ? sessions : name === 'inputTriggers' ? inputTriggers : undefined },
  });
  const runNext = () => {
    const timer = timers.find((item) => !item.done);
    if (timer === undefined) return false;
    timer.done = true;
    timer.run();
    return true;
  };

  assert.deepEqual(adoptCalls, [sessionId]);
  assert.deepEqual(scopeCalls, [], 'a rejected adoption must not inspect or bind any session scope');
  assert.deepEqual(sessionCalls, [], 'a rejected adoption must not resolve a trigger controller');
  assert.equal(state.api.snapshot().ready, false);
  assert.equal(runNext(), true);
  assert.deepEqual(adoptCalls, [sessionId, sessionId]);
  assert.deepEqual(scopeCalls, [sessionId]);
  assert.deepEqual(sessionCalls, [actx]);
  assert.equal(state.api.snapshot().ready, true);
  assert.equal(state.api.track('@README-ALPHA', 13, 1), true);
  assert.equal(state.api.snapshot().menuItems[0].id, 'input:file:0');
  state.cleanups.forEach((cleanup) => cleanup());

  const timeoutTimers = [];
  const timeoutScopes = [];
  const timedOut = boot(source, 'input-trigger-menu', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: sessionId,
      __DSHM_OPEN_WORKSPACE_SESSION__: (id) => { assert.equal(id, sessionId); return false; },
      setTimeout: (run) => { const id = timeoutTimers.length + 1; timeoutTimers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timeoutTimers) if (timer.id === id) timer.done = true; },
    },
    ctx: { get: (name) => name === 'sessions' ? { scope: (id) => { timeoutScopes.push(id); return undefined; } }
      : name === 'inputTriggers' ? inputTriggers : undefined },
  });
  let guard = 0;
  while (runNextTimer(timeoutTimers) && guard < 110) guard++;
  assert.ok(guard > 0);
  assert.equal(timedOut.api.snapshot().ready, false);
  assert.equal(timedOut.api.snapshot().error, 'input-trigger-session-not-ready');
  assert.deepEqual(timeoutScopes, [], 'a session rejected by the Host must never bind');
  timedOut.cleanups.forEach((cleanup) => cleanup());
}

function checkInputTriggerSurfaceStartup(source) {
  const start = source.indexOf('  private consumeInputTrigger(');
  const end = source.indexOf('\n  /**\n   * 会话视图正文快照', start);
  assert.ok(start >= 0 && end > start, 'input-trigger snapshot consumer must stay extractable');
  const method = source.slice(start, end);
  const Surface = runInNewContext(stripTypeScriptTypes(`class TriggerSurface {\n${method}\n}\nTriggerSurface`, {
    mode: 'strip',
  }), {
    STATE_READY: 'ready',
    hilog: { error: (...values) => logs.push(values) },
  });
  const surface = new Surface();
  const rows = [];
  const inserts = [];
  const logs = [];
  let updates = 0;
  let controllerBridgeReady = false;
  surface.alive = true;
  surface.readyDoc = true;
  surface.sessionId = 'surface-session-A';
  surface.inputTriggerRevision = 1;
  surface.inputTriggerTrackRevision = -1;
  surface.inputTriggerInsertConsumed = -1;
  surface.inputTriggerLastError = '';
  surface.sendInputTriggerUpdate = () => {
    updates++;
    if (controllerBridgeReady) { surface.inputTriggerTrackRevision = surface.inputTriggerRevision; }
  };
  surface.onInputTriggerRows = (_session, revision, items) => { rows.push({ revision, items }); };
  surface.onInputTriggerInsert = (_session, revision, startOffset, endOffset, text) => {
    inserts.push({ revision, startOffset, endOffset, text });
  };

  // The document-end send can race before the controller bridge appears and fail.
  surface.sendInputTriggerUpdate();
  assert.equal(updates, 1);
  assert.equal(surface.inputTriggerTrackRevision, -1);
  // ArkWeb may then report a ready controller with revision -1. The consumer
  // must retry track for the native revision before requiring a revision match.
  surface.consumeInputTrigger({ sessionId: 'surface-session-A', ready: false, error: '',
    inputTriggerRevision: -1, menuOpen: false, menuItems: [], inputTriggerInsertStart: -1,
    inputTriggerInsertEnd: -1, inputTriggerInsertText: '' });
  assert.equal(updates, 1);
  controllerBridgeReady = true;
  surface.consumeInputTrigger({ sessionId: 'surface-session-A', ready: true, error: '',
    inputTriggerRevision: -1, menuOpen: false, menuItems: [], inputTriggerInsertStart: -1,
    inputTriggerInsertEnd: -1, inputTriggerInsertText: '' });
  assert.equal(updates, 2, 'ready controller must receive a retry after the first early send missed it');
  assert.equal(rows.length, 0, 'startup revision -1 must not publish stale candidates');

  surface.consumeInputTrigger({ sessionId: 'surface-session-A', ready: true, error: '',
    inputTriggerRevision: 1, menuOpen: true, menuItems: [{ id: 'input:file:0', label: 'README-ALPHA.md' }],
    inputTriggerInsertStart: -1, inputTriggerInsertEnd: -1, inputTriggerInsertText: '' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].revision, 1);
  assert.equal(rows[0].items[0].id, 'input:file:0');

  // Delayed old-menu response must not re-publish rows or apply an insertion.
  surface.consumeInputTrigger({ sessionId: 'surface-session-A', ready: true, error: '',
    inputTriggerRevision: -1, menuOpen: true, menuItems: [{ id: 'stale', label: 'stale' }],
    inputTriggerInsertStart: 0, inputTriggerInsertEnd: 1, inputTriggerInsertText: 'stale' });
  assert.equal(rows.length, 1);
  assert.equal(inserts.length, 0);

  // A revision change re-tracks first; only the matching later snapshot can CAS-insert.
  surface.inputTriggerRevision = 2;
  surface.inputTriggerTrackRevision = 1;
  surface.consumeInputTrigger({ sessionId: 'surface-session-A', ready: true, error: '',
    inputTriggerRevision: 1, menuOpen: false, menuItems: [], inputTriggerInsertStart: 0,
    inputTriggerInsertEnd: 1, inputTriggerInsertText: 'stale' });
  assert.equal(updates, 3);
  assert.equal(inserts.length, 0);
  surface.consumeInputTrigger({ sessionId: 'surface-session-A', ready: true, error: '',
    inputTriggerRevision: 2, menuOpen: false, menuItems: [], inputTriggerInsertStart: 6,
    inputTriggerInsertEnd: 11, inputTriggerInsertText: '@README-ALPHA.md ' });
  assert.equal(inserts.length, 1);
  assert.deepEqual(inserts[0], { revision: 2, startOffset: 6, endOffset: 11, text: '@README-ALPHA.md ' });

  // Session mismatch cannot trigger retry, row publication, or insert.
  const beforeSessionMismatch = updates;
  surface.consumeInputTrigger({ sessionId: 'surface-session-B', ready: true, error: '',
    inputTriggerRevision: 2, menuOpen: true, menuItems: [{ id: 'wrong-session', label: 'wrong' }],
    inputTriggerInsertStart: 0, inputTriggerInsertEnd: 1, inputTriggerInsertText: 'wrong' });
  assert.equal(updates, beforeSessionMismatch);
  assert.equal(rows.length, 2);
  assert.equal(inserts.length, 1);

  // Fixed bind error codes are observable before native revision exists, without logging sensitive data.
  surface.consumeInputTrigger({ sessionId: 'surface-session-A', ready: false,
    error: 'input-trigger-session-not-ready', inputTriggerRevision: -1, menuOpen: false, menuItems: [],
    inputTriggerInsertStart: -1, inputTriggerInsertEnd: -1, inputTriggerInsertText: '' });
  assert.equal(logs.length, 1);
  assert.match(logs[0].join(' '), /input-trigger-session-not-ready/);
}

function checkInputOverlayProxyScope(source, proxySource = inputOverlayProxy) {
  const modeStart = source.indexOf('  private inputOverlayMode(): boolean {');
  const modeEnd = source.indexOf('\n  private fileActionsMode(): boolean {', modeStart);
  assert.ok(modeStart >= 0 && modeEnd > modeStart, 'input-overlay mode predicate must stay extractable');
  const modeMethod = source.slice(modeStart, modeEnd);
  const methodListMatch = source.match(/\.javaScriptProxy\(\{ object: this\.inputOverlayBridge,[\s\S]*?methodList: ([^,]+), controller: this\.controller \}\)/);
  assert.ok(methodListMatch, 'input-overlay bridge must retain a scoped javaScriptProxy method list');
  const methodListExpression = methodListMatch[1];
  const methodNamesMatch = proxySource.match(/export const INPUT_OVERLAY_PROXY_METHODS: string\[\] = \[([\s\S]*?)\];/);
  assert.ok(methodNamesMatch, 'input-overlay proxy allowlist must remain explicit');
  const methods = [...methodNamesMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual(methods, ['captureInputOverlay', 'insertInputOverlayText',
    'captureInputRightAction', 'submitInputRightAction'],
    'only the overlay capture / conditional insert and the one-shot right-slot action belong on the proxy');

  const ModeSurface = runInNewContext(stripTypeScriptTypes(`class InputOverlayModeSurface {\n${modeMethod}\n}\nInputOverlayModeSurface`, {
    mode: 'strip',
  }), {
    ...modeConstants,
    desktopNativePluginSurfaceMode: nativeModeFunction(source),
  });
  for (const mode of ['input-overlay', 'settings', 'shell-overlay', 'native-menu', 'command-menu', 'another-surface']) {
    const surface = new ModeSurface();
    surface.mode = mode;
    // Evaluate against a surface with the extracted production predicate.
    const scoped = runInNewContext(`(function(){return ${methodListExpression}}).call(surface)`, {
      INPUT_OVERLAY_PROXY_METHODS: methods,
      surface,
    }, { timeout: 1000 });
    assert.equal(JSON.stringify(scoped), JSON.stringify(mode === 'input-overlay' ? methods : []),
      `proxy methods must be exposed only in input-overlay mode (${mode})`);
  }
}

function checkInputOverlayProxyMethods(source) {
  const modeStart = source.indexOf('  private inputOverlayMode(): boolean {');
  const modeEnd = source.indexOf('\n  private fileActionsMode(): boolean {', modeStart);
  assert.ok(modeStart >= 0 && modeEnd > modeStart, 'input-overlay mode predicate must stay extractable');
  const start = source.indexOf('  private proxyInputOverlayCallerAllowed(): boolean {');
  const end = source.indexOf('\n  private inputOverlayAnchorChanged(): void {', start);
  assert.ok(start >= 0 && end > start, 'input-overlay proxy guards and callbacks must stay extractable');
  const methods = `${source.slice(modeStart, modeEnd)}\n${source.slice(start, end)}`;
  const ProxySurface = runInNewContext(stripTypeScriptTypes(`class InputOverlayProxySurface {\n${methods}\n}\nInputOverlayProxySurface`, {
    mode: 'strip',
  }), {
    ...modeConstants,
    desktopNativePluginSurfaceMode: nativeModeFunction(source),
    url: { URL: { parseURL: (value) => ({ origin: new URL(value).origin }) } },
  });
  const surface = new ProxySurface();
  const sessionToken = 'opaque-session-draft-selection-token';
  const calls = [];
  const reset = () => {
    surface.alive = true;
    surface.controllerAttached = true;
    surface.readyDoc = true;
    surface.mode = 'input-overlay';
    surface.bodyReady = true;
    surface.origin = 'https://client.example';
    surface.acceptDocument = (href) => {
      try { return new URL(href).origin === surface.origin; } catch (_) { return false; }
    };
    surface.controller = {
      getUrl: () => 'https://client.example/conversation',
      getLastJavascriptProxyCallingFrameUrl: () => 'https://client.example/conversation',
    };
    surface.revision = 7;
    surface.documentEpoch = 3;
    surface.inputOverlayCaptureToken = '';
    surface.inputOverlayCaptureRevision = -1;
    surface.inputOverlayCaptureEpoch = -1;
    surface.onInputOverlayCapture = () => { calls.push(['capture']); return sessionToken; };
    surface.onInputOverlayInsert = (snapshot, text) => { calls.push(['insert', snapshot, text]); return true; };
  };
  reset();
  assert.equal(surface.captureInputOverlayFromProxy(), sessionToken,
    'the native draft snapshot should be returned unchanged to the originating page');
  assert.equal(surface.inputOverlayCaptureRevision, 7);
  assert.equal(surface.inputOverlayCaptureEpoch, 3);
  assert.equal(surface.insertInputOverlayTextFromProxy(sessionToken, 'continued text'), true);
  assert.deepEqual(calls, [['capture'], ['insert', sessionToken, 'continued text']]);
  assert.equal(surface.inputOverlayCaptureToken, '', 'a capture can be consumed only once');
  assert.equal(surface.insertInputOverlayTextFromProxy(sessionToken, 'replay'), false, 'replayed capture must fail');

  reset();
  surface.captureInputOverlayFromProxy();
  surface.onInputOverlayInsert = (_snapshot, _text) => false; // The live composer rejects stale or composing IME state.
  assert.equal(surface.insertInputOverlayTextFromProxy(sessionToken, 'during composition'), false,
    'native proxy must preserve the live composer refusal during IME composition');

  reset();
  surface.captureInputOverlayFromProxy();
  surface.revision++;
  assert.equal(surface.insertInputOverlayTextFromProxy(sessionToken, 'stale revision'), false);
  assert.equal(calls.filter((call) => call[0] === 'insert').length, 1, 'stale revision must not invoke the host insert callback');

  reset();
  surface.captureInputOverlayFromProxy();
  surface.documentEpoch++;
  assert.equal(surface.insertInputOverlayTextFromProxy(sessionToken, 'old document'), false);
  assert.equal(calls.filter((call) => call[0] === 'insert').length, 1, 'stale document must not invoke the host insert callback');

  reset();
  surface.captureInputOverlayFromProxy();
  assert.equal(surface.insertInputOverlayTextFromProxy('different-token', 'mismatch'), false);
  assert.equal(calls.filter((call) => call[0] === 'insert').length, 1, 'mismatched token must not invoke the host insert callback');

  reset();
  surface.captureInputOverlayFromProxy();
  assert.equal(surface.insertInputOverlayTextFromProxy(sessionToken, 'x'.repeat(4097)), false);
  assert.equal(calls.filter((call) => call[0] === 'insert').length, 1, 'oversize text must not reach the host insert callback');

  const blocked = [
    ['dead host', (s) => { s.alive = false; }],
    ['detached controller', (s) => { s.controllerAttached = false; }],
    ['document not ready', (s) => { s.readyDoc = false; }],
    ['wrong mode', (s) => { s.mode = 'settings'; }],
    ['body not ready', (s) => { s.bodyReady = false; }],
    ['foreign main frame', (s) => { s.controller.getUrl = () => 'https://foreign.example/'; }],
    ['foreign calling frame', (s) => { s.controller.getLastJavascriptProxyCallingFrameUrl = () => 'https://foreign.example/frame'; }],
    ['empty calling frame', (s) => { s.controller.getLastJavascriptProxyCallingFrameUrl = () => ''; }],
    ['unparseable caller', (s) => { s.controller.getLastJavascriptProxyCallingFrameUrl = () => 'not a URL'; }],
  ];
  for (const [label, configure] of blocked) {
    reset();
    configure(surface);
    const before = calls.length;
    assert.equal(surface.captureInputOverlayFromProxy(), '', `${label} must block capture`);
    assert.equal(calls.length, before, `${label} must not call the host capture callback`);
  }

  /*
   * 输入区右侧动作（`conversation.input.right`）：与浮层捕获同一套调用方 / 文档世代守卫，
   * 令牌一次性；任何一处陈旧都不得把文本交给宿主的冻结发送链。
   */
  const rightToken = 'opaque-right-action-token';
  const installRight = () => {
    reset();
    surface.inputOverlayRightCaptureToken = '';
    surface.onInputRightCapture = () => { calls.push(['right-capture']); return rightToken; };
    surface.onInputRightSubmit = (snapshot, text) => { calls.push(['right-submit', snapshot, text]); return true; };
  };
  const rightSubmits = () => calls.filter((call) => call[0] === 'right-submit').length;
  installRight();
  assert.equal(surface.captureInputRightActionFromProxy(), rightToken,
    'the right-slot action token should be returned unchanged to the originating page');
  assert.equal(surface.inputOverlayRightCaptureRevision, 7);
  assert.equal(surface.inputOverlayRightCaptureEpoch, 3);
  assert.equal(surface.submitInputRightActionFromProxy(rightToken, '继续'), true);
  assert.deepEqual(calls.slice(-2), [['right-capture'], ['right-submit', rightToken, '继续']]);
  assert.equal(surface.inputOverlayRightCaptureToken, '', 'a right-slot action token can be consumed only once');
  assert.equal(surface.submitInputRightActionFromProxy(rightToken, '继续'), false, 'a replayed right token must fail');

  installRight();
  surface.captureInputRightActionFromProxy();
  const submitBase = rightSubmits();
  assert.equal(surface.submitInputRightActionFromProxy('different-token', '继续'), false,
    'a substituted right token must fail');
  assert.equal(rightSubmits(), submitBase);

  installRight();
  surface.captureInputRightActionFromProxy();
  surface.revision++;
  assert.equal(surface.submitInputRightActionFromProxy(rightToken, '继续'), false, 'a stale right revision must fail');

  installRight();
  surface.captureInputRightActionFromProxy();
  surface.documentEpoch++;
  assert.equal(surface.submitInputRightActionFromProxy(rightToken, '继续'), false, 'a stale right document must fail');

  installRight();
  surface.captureInputRightActionFromProxy();
  surface.inputOverlayStateGeneration++;
  assert.equal(surface.submitInputRightActionFromProxy(rightToken, '继续'), false,
    'a superseded composer state must fail');

  installRight();
  surface.captureInputRightActionFromProxy();
  const oversizeBase = rightSubmits();
  assert.equal(surface.submitInputRightActionFromProxy(rightToken, 'x'.repeat(4097)), false,
    'oversize right-slot text must never reach the host submit callback');
  assert.equal(rightSubmits(), oversizeBase);

  installRight();
  surface.onInputRightSubmit = (_snapshot, _text) => false;
  surface.captureInputRightActionFromProxy();
  assert.equal(surface.submitInputRightActionFromProxy(rightToken, '继续'), false,
    'a host refusal must be reported to the page instead of being swallowed');

  for (const [label, configure] of blocked) {
    installRight();
    configure(surface);
    const before = calls.length;
    assert.equal(surface.captureInputRightActionFromProxy(), '', `${label} must block the right-slot action`);
    assert.equal(calls.length, before, `${label} must not call the host right-slot capture callback`);
  }

  // 右槽宽度只上报变化值：父级据此预留 / 收回原生空位，同一读数重复上报会自激重排。
  installRight();
  const widths = [];
  surface.inputOverlayRightWidth = 0;
  surface.onInputOverlayRightSize = (width) => { widths.push(width); };
  surface.publishInputOverlayRightWidth(0);
  surface.publishInputOverlayRightWidth(120);
  surface.publishInputOverlayRightWidth(120);
  surface.publishInputOverlayRightWidth(0);
  assert.deepEqual(widths, [120, 0], 'only real right-slot width changes may reach the native composer');

  // 左槽宽度同一口径：只上报变化值。
  const leftWidths = [];
  surface.inputOverlayLeftWidth = 0;
  surface.onInputOverlayLeftSize = (width) => { leftWidths.push(width); };
  surface.publishInputOverlayLeftWidth(0);
  surface.publishInputOverlayLeftWidth(96);
  surface.publishInputOverlayLeftWidth(96);
  surface.publishInputOverlayLeftWidth(0);
  assert.deepEqual(leftWidths, [96, 0], 'only real left-slot width changes may reach the native composer');
}

function checkInputOverlaySnapshotScript(source) {
  const helperPairs = [
    ['  private generalExtensionsMode(): boolean {', '\n  /** generalInline'],
    ['  private inlineMode(): boolean {', '\n  private inlineInteractive'],
    ['  private inputTriggerMode(): boolean {', '\n  private inputOverlayMode'],
    ['  private inputOverlayMode(): boolean {', '\n  private fileActionsMode'],
    ['  private fileActionsMode(): boolean {', '\n  /** 行内动作菜单'],
    ['  private fileViewerMode(): boolean {', '\n  private navigationTimeout'],
    ['  private rowProjectionMode(): boolean {', '\n  /** 原版会话输入区扩展'],
    ['  private snapshotScript(): string {', '\n  private selectScript'],
  ];
  const fragments = helperPairs.map(([startMarker, endMarker]) => {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, `input-overlay snapshot script dependency must stay extractable: ${startMarker}`);
    return source.slice(start, end);
  });
  const numericConstants = Object.fromEntries([...source.matchAll(
    /const (MAX_SECTIONS|MAX_MENU_ITEMS|MAX_TOAST_ACTION_REGIONS|MAX_INLINE_CONTENT_HEIGHT|MAX_CHAT_BODY_SLOTS): number = (\d+);/g,
  )].map((match) => [match[1], Number(match[2])]));
  for (const name of ['MAX_SECTIONS', 'MAX_MENU_ITEMS', 'MAX_TOAST_ACTION_REGIONS', 'MAX_INLINE_CONTENT_HEIGHT',
    'MAX_CHAT_BODY_SLOTS']) {
    assert.ok(Number.isSafeInteger(numericConstants[name]), `snapshot numeric bound ${name} must remain explicit`);
  }
  const SnapshotSurface = runInNewContext(stripTypeScriptTypes(
    `class InputOverlaySnapshotSurface {\n${fragments.join('\n')}\n}\nInputOverlaySnapshotSurface`, { mode: 'strip' }), {
      ...modeConstants,
      ...numericConstants,
      desktopNativePluginSurfaceMode: nativeModeFunction(source),
    }, { timeout: 1000 });
  const surface = new SnapshotSurface();
  surface.mode = 'input-overlay';
  surface.origin = 'https://client.example';
  surface.generalInline = false;
  const script = surface.snapshotScript();
  const sourceSnapshot = {
    mode: 'input-overlay',
    ready: true,
    sessionId: 'session-A',
    controls: [{ id: 'submit', rect: { x: 12, y: 24, width: 80, height: 32 } }],
    portals: [{ id: 'menu', rect: { x: 140, y: 80, width: 96, height: 112 } }],
  };
  const evaluate = (pageMode, payload) => JSON.parse(runInNewContext(script, {
    window: { location: { origin: 'https://client.example' } },
    globalThis: { __DSHM_NATIVE_PLUGIN_SURFACE__: { mode: pageMode, snapshot: () => payload } },
    document: { querySelectorAll: () => [], querySelector: () => null },
  }, { timeout: 1000 }));
  const result = evaluate('input-overlay', sourceSnapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(result.controls)), sourceSnapshot.controls,
    'the generated snapshot script must pass through actual overlay controls');
  assert.deepEqual(JSON.parse(JSON.stringify(result.portals)), sourceSnapshot.portals,
    'the generated snapshot script must pass through actual portal rectangles');
  /*
   * 右槽尺寸必须由脚本显式透传：原生只读脚本产出的 JSON。
   * 这条判据专门挡住“页面报了 right、脚本没带出去 ⇒ 原生永远读到 0 宽”的退化。
   */
  assert.deepEqual(JSON.parse(JSON.stringify(result.right)), { width: 0, height: 0, controls: [] },
    'a page without a right slot must report a zero-sized right slot');
  const rightSnapshot = {
    ...sourceSnapshot,
    right: { width: 121.5, height: 28,
      controls: [{ id: 'right-dshCbSend', rect: { x: 400, y: 700, width: 46, height: 28 } }] },
  };
  const withRight = evaluate('input-overlay', rightSnapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(withRight.right)), rightSnapshot.right,
    'the generated snapshot script must pass the measured right slot through unchanged');
  const badRight = evaluate('input-overlay', { ...sourceSnapshot, right: { width: 'wide', height: null, controls: [] } });
  assert.deepEqual(JSON.parse(JSON.stringify(badRight.right)), { width: 0, height: 0, controls: [] },
    'a malformed right slot measurement must collapse to zero');
  /*
   * 左槽（`conversation.input.left`）与右槽同一口径：默认零尺寸、实测值原样透传、坏值收零。
   * 这三条挡住"页面挂了左槽、脚本没带出去 ⇒ 原生永远读到 0 宽、左槽不预留"的退化。
   */
  assert.deepEqual(JSON.parse(JSON.stringify(result.left)), { width: 0, height: 0, controls: [] },
    'a page without a left slot must report a zero-sized left slot');
  const leftSnapshot = {
    ...sourceSnapshot,
    left: { width: 96, height: 28,
      controls: [{ id: 'left-dshCbLeft', rect: { x: 240, y: 700, width: 96, height: 28 } }] },
  };
  const withLeft = evaluate('input-overlay', leftSnapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(withLeft.left)), leftSnapshot.left,
    'the generated snapshot script must pass the measured left slot through unchanged');
  const badLeft = evaluate('input-overlay', { ...sourceSnapshot, left: { width: 'wide', height: null, controls: [] } });
  assert.deepEqual(JSON.parse(JSON.stringify(badLeft.left)), { width: 0, height: 0, controls: [] },
    'a malformed left slot measurement must collapse to zero');
  const rejected = evaluate('settings', sourceSnapshot);
  assert.equal(rejected.ready, false, 'the real mode gate must reject a page that reports another mode');
}

/**
 * 侧槽（右 / 左）预留矩形推给页面这一步：两侧走同一个 push，只换桥方法名；
 * 空串 / 坏 JSON 一律推 `null`（页面据此收回内容，原生同时撤掉预留位）。
 * 判据跑在真实源码片段上，挡住"左槽忘了接线 / 坏矩形照发 / 守卫丢了"的退化。
 * @param source - `DesktopNativePluginSurface.ets` 源文本。
 */
function checkInputOverlaySideAnchors(source) {
  const start = source.indexOf('  private pushInputOverlaySideAnchor(');
  const end = source.indexOf('\n  private inputOverlayStateChanged(): void {', start);
  assert.ok(start >= 0 && end > start, 'input-overlay side anchors must stay extractable');
  const code = source.slice(start, end);
  const Surface = runInNewContext(stripTypeScriptTypes(
    `class SideAnchorSurface {\n${code}\n}\nSideAnchorSurface`, { mode: 'strip' }), {
      ...modeConstants,
      desktopNativePluginSurfaceMode: nativeModeFunction(source),
      parseJson: (value) => {
        if (typeof value !== 'string' || value.length === 0) return undefined;
        try { return JSON.parse(value); } catch (_) { return undefined; }
      },
      getNumber: (record, key) => (record === null || record === undefined ? undefined : record[key]),
    }, { timeout: 1000 });
  const surface = new Surface();
  const scripts = [];
  surface.alive = true;
  surface.readyDoc = true;
  surface.mode = 'input-overlay';
  surface.origin = 'https://client.example';
  surface.sessionId = 'session-A';
  surface.revision = 4;
  surface.documentEpoch = 2;
  surface.acceptDocument = (href) => typeof href === 'string' && href.startsWith('https://client.example');
  surface.current = () => true;
  // 生产形态判定由真实 `inputOverlayMode()` 提供；这里只让被测片段用它，不重写它的语义。
  surface.inputOverlayMode = () => surface.mode === 'input-overlay';
  surface.controller = {
    getUrl: () => 'https://client.example/conversation',
    runJavaScript: (script) => { scripts.push(script); return Promise.resolve(''); },
  };
  surface.inputOverlayLeftAnchor = '';
  surface.inputOverlayLeftAnchorChanged();
  surface.inputOverlayRightAnchor = JSON.stringify({ x: 10, y: 20, width: 40, height: 28 });
  surface.inputOverlayRightAnchorChanged();
  assert.equal(scripts.length, 2, 'both side anchors must reach the page through one shared push');
  assert.match(scripts[0], /api\.setInputLeftAnchor\(null\)/,
    'an empty left anchor must be pushed as null so the page retracts the left slot');
  assert.match(scripts[1], /api\.setInputRightAnchor\(\{/,
    'the right wrapper must push through setInputRightAnchor');
  assert.match(scripts[1], /api\.sessionId==="session-A"/, 'side anchors must stay bound to the exact session');
  scripts.length = 0;
  surface.inputOverlayLeftAnchor = '{oops';
  surface.inputOverlayLeftAnchorChanged();
  assert.match(scripts[0], /api\.setInputLeftAnchor\(null\)/,
    'a malformed left anchor must degrade to null instead of a broken rectangle');
  scripts.length = 0;
  surface.readyDoc = false;
  surface.inputOverlayRightAnchor = JSON.stringify({ x: 1, y: 2, width: 3, height: 4 });
  surface.inputOverlayRightAnchorChanged();
  assert.equal(scripts.length, 0, 'side anchors must not be pushed before the document is ready');
}

function checkConversationInputOverlay(source, draftSource = draftReferences) {
  const fragment = (text, startMarker, endMarker, label) => {
    const start = text.indexOf(startMarker);
    const end = text.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, `${label} must remain extractable from its production source`);
    return text.slice(start, end);
  };
  const paneCode = [
    fragment(source, '  private composerInsertion(): DesktopVoiceInsertion | undefined {',
      '\n  private updateInputOverlayAnchor(): void {', 'composer insertion range'),
    fragment(source, '  private composerInsertionAtSelection(selectionStart: number, selectionEnd: number): DesktopVoiceInsertion | undefined {',
      '\n  private publishInputOverlayState(): void {', 'selection-specific composer insertion'),
    fragment(source, '  private publishInputOverlayState(): void {',
      '\n  private updateInputOverlaySurfaceMount(): void {', 'input-overlay state publisher'),
    fragment(source, '  private updateInputOverlaySurfaceMount(): void {',
      '\n  private completeComposerHydrationIfApplied(): boolean {', 'delayed input-overlay mount gate'),
    fragment(source, '  private completeComposerHydrationIfApplied(): boolean {',
      '\n  private rememberInputOverlaySelection(start: number, end: number): void {', 'composer hydration completion'),
    fragment(source, '  private rememberInputOverlaySelection(start: number, end: number): void {',
      '\n  private composerFocusChanged(focused: boolean): void {', 'native selection cache'),
    fragment(source, '  private composerFocusChanged(focused: boolean): void {',
      '\n  private updateInputOverlayAnchor(): void {', 'composer focus transitions'),
    fragment(source, '  inputOverlayCapture(): string {', '\n  /** Commits only against the exact still-current native draft and selection captured above. */',
      'input-overlay capture'),
    fragment(source, '  inputOverlayInsert(snapshot: string, text: string): boolean {',
      '\n  private insertVoice(', 'input-overlay conditional insert'),
    /*
     * 输入区右侧插件控件（`conversation.input.right`）：令牌签发 / 消费与原生预留位锚点。
     * 这段与 `inputOverlayInsert` 同批抽取，保证"提交不碰原生草稿"这条判据跑在真实源码上。
     */
    fragment(source, '  private inputRightRefusal(): string {', '\n  private insertVoice(',
      'right-slot composer action guards'),
    fragment(source, '  private composerSelectionChanged(range: RichEditorRange): void {',
      '\n  private copyComposerSelection(', 'composer selection events'),
  ].join('\n');
  const draftCode = [
    fragment(draftSource, 'export function sameDesktopDraft(', '\nexport function desktopDraftWireOffset(', 'draft equality'),
    fragment(draftSource, 'export function desktopDraftWireOffset(', '\nexport function desktopDraftEditorOffset(', 'wire offsets'),
  ].join('\n').replaceAll('export function ', 'function ');
  const Pane = runInNewContext(stripTypeScriptTypes(`${draftCode}\nclass InputOverlayPane {\n${paneCode}\n}\nInputOverlayPane`, {
    mode: 'strip',
  }), { Math, JSON });
  const pane = new Pane();
  const host = {};
  const draft = { text: 'hello world', references: [] };
  const replacementCalls = [];
  const rightSubmits = [];
  const controller = {
    selection: { start: 6, end: 11 },
    getSelection() { return this.selection; },
    getCaretOffset() { return 11; },
    getPreviewText() { return undefined; },
  };
  const reset = () => {
    pane.composerReady = true;
    pane.composerSession = 'session-A';
    pane.draftSessionId = 'session-A';
    pane.sessionId = 'session-A';
    pane.snapshot = { sessionId: 'session-A', loading: false, promptSending: false };
    pane.busy = false;
    pane.composerArgumentPreedit = false;
    pane.composerDraft = draft;
    pane.inputOverlayNativeRevision = 12;
    pane.pluginLaunchUrl = 'https://client.example/plugins';
    pane.inputOverlaySurfaceMounted = false;
    pane.inputOverlaySurfaceSession = '';
    pane.composerControlsVisible = () => true;
    pane.inputOverlayCaptureSerial = 0;
    pane.inputOverlayCaptureJson = '';
    pane.inputOverlayCaptureDraft = draft;
    pane.inputOverlayCaptureSession = '';
    pane.inputOverlayCaptureHost = undefined;
    pane.inputOverlayCaptureStart = -1;
    pane.inputOverlayCaptureEnd = -1;
    pane.inputOverlayCaptureSelectionStart = -1;
    pane.inputOverlayCaptureSelectionEnd = -1;
    pane.inputOverlayCaptureRevision = -1;
    pane.inputOverlayStateSessionReady = false;
    pane.composerHydratingSession = 'session-A';
    pane.host = host;
    pane.composerFocused = false;
    pane.inputOverlaySelectionGesture = false;
    pane.inputOverlaySelectionStart = 6;
    pane.inputOverlaySelectionEnd = 11;
    pane.inputOverlaySelectionRevision = 12;
    pane.inputOverlaySelectionDraft = draft;
    pane.inputOverlaySelectionSession = 'session-A';
    pane.inputOverlaySelectionHost = host;
    pane.composer = { controller, read: () => pane.composerDraft };
    pane.promptSending = () => false;
    pane.stopping = false;
    pane.attachments = [];
    // 右槽令牌：与浮层捕获同构地逐项复位，避免上一条用例的残留被当成"当前"。
    pane.inputRightCaptureJson = '';
    pane.inputRightCaptureSerial = 0;
    pane.inputRightCaptureSession = '';
    pane.inputRightCaptureHost = undefined;
    pane.inputRightCaptureDraft = draft;
    pane.inputRightCaptureRevision = -1;
    pane.onInputRightSubmit = (text) => { rightSubmits.push(text); return true; };
    pane.replaceComposerRange = (original, start, end, text, refocus, keepOpen) => {
      replacementCalls.push({ original, start, end, text, refocus, keepOpen });
      return pane.replaceAccepted;
    };
    pane.replaceAccepted = true;
    controller.selection = { start: 6, end: 11 };
    controller.getPreviewText = () => undefined;
    assert.equal(pane.completeComposerHydrationIfApplied(), true,
      'fixture must use the production completed-hydration gate before capture');
    assert.equal(pane.inputOverlayStateSessionReady, true);
    assert.equal(pane.inputOverlaySurfaceMounted, true,
      'the current session must complete the actual deferred overlay mount before capture');
  };
  reset();
  // The editor owns [6,11] before WebView focus. ArkWeb blur collapses its
  // current selection, but the native caret cache must preserve that selection.
  pane.composerFocused = true;
  controller.selection = { start: 6, end: 11 };
  pane.composerFocusChanged(false);
  controller.selection = { start: 11, end: 11 };
  pane.composerSelectionChanged({ start: 11, end: 11 });
  const capture = pane.inputOverlayCapture();
  const token = JSON.parse(capture);
  assert.equal(token.serial, 1);
  assert.equal(token.draftRev, 12);
  assert.equal(token.sessionId, 'session-A');
  assert.equal(token.text, 'hello world');
  assert.equal(token.start, 6);
  assert.equal(token.end, 11);
  assert.equal(token.selectionStart, 6);
  assert.equal(token.selectionEnd, 11);
  assert.equal(token.start, 6, 'capture after blur must use the native pre-blur selection start');
  assert.equal(token.end, 11, 'capture after blur must use the native pre-blur selection end');
  assert.equal(pane.inputOverlayInsert(capture, '你好'), true);
  assert.deepEqual(replacementCalls[0], {
    original: 'hello world', start: 6, end: 11, text: '你好', refocus: true, keepOpen: false,
  });
  assert.equal(pane.inputOverlayInsert(capture, 'replay'), false, 'capture token is one-shot');
  const mismatchCapture = pane.inputOverlayCapture();
  assert.equal(pane.inputOverlayInsert(`${mismatchCapture} `, 'mismatch'), false,
    'a capture from another call cannot be substituted');

  const captureFor = (mutate) => {
    reset();
    const current = pane.inputOverlayCapture();
    assert.ok(current.length > 0, 'fixture must capture a valid current composer snapshot');
    mutate();
    return current;
  };
  const denied = [
    ['input preedit', () => { pane.composerArgumentPreedit = true; }],
    ['IME preview', () => { controller.getPreviewText = () => ({ value: 'composition' }); }],
    ['draft revision changed', () => { pane.inputOverlayNativeRevision++; }],
    ['draft changed and returned to its prior value (ABA)', () => {
      pane.composerDraft = { text: 'intermediate', references: [] };
      pane.inputOverlayNativeRevision++;
      pane.composerDraft = draft;
    }],
    ['session changed', () => { pane.sessionId = 'session-B'; }],
    ['composer session changed', () => { pane.composerSession = 'session-B'; }],
    ['snapshot session changed', () => { pane.snapshot = { sessionId: 'session-B', loading: false }; }],
    ['host window changed', () => { pane.host = {}; }],
    ['draft changed', () => { pane.composerDraft = { text: 'other draft', references: [] }; }],
  ];
  for (const [label, mutate] of denied) {
    const current = captureFor(mutate);
    const before = replacementCalls.length;
    assert.equal(pane.inputOverlayInsert(current, 'insert'), false, `${label} must reject a stale capture`);
    assert.equal(replacementCalls.length, before, `${label} must not call composer replacement`);
  }

  reset();
  pane.composerArgumentPreedit = true;
  assert.equal(pane.inputOverlayCapture(), '', 'IME argument preedit must prevent a capture');
  reset();
  controller.getPreviewText = () => ({ value: 'composition' });
  assert.equal(pane.inputOverlayCapture(), '', 'active editor composition must prevent a capture');
  controller.getPreviewText = () => undefined;

  reset();
  const staleSelectionCapture = pane.inputOverlayCapture();
  controller.selection = { start: 1, end: 2 };
  pane.composerFocusChanged(true);
  pane.composerFocusChanged(false);
  controller.selection = { start: 2, end: 2 };
  pane.composerSelectionChanged({ start: 2, end: 2 });
  const beforeStaleSelectionInsert = replacementCalls.length;
  assert.equal(pane.inputOverlayInsert(staleSelectionCapture, 'stale selection'), false,
    'a later native focus/selection change must invalidate the captured selection');
  assert.equal(replacementCalls.length, beforeStaleSelectionInsert,
    'later selection changes must never replace the current composer range');

  reset();
  const sameRangeStaleCapture = pane.inputOverlayCapture();
  pane.composerFocusChanged(true);
  pane.composerFocusChanged(false);
  controller.selection = { start: 11, end: 11 };
  pane.composerSelectionChanged({ start: 11, end: 11 });
  const beforeSameRangeStaleInsert = replacementCalls.length;
  assert.equal(pane.inputOverlayInsert(sameRangeStaleCapture, 'stale revision'), false,
    'a later focus generation invalidates a token even if the range returns to the same offsets');
  assert.equal(replacementCalls.length, beforeSameRangeStaleInsert);

  reset();
  const failedReplaceCapture = pane.inputOverlayCapture();
  pane.replaceAccepted = false;
  assert.equal(pane.inputOverlayInsert(failedReplaceCapture, 'insert'), false,
    'a composer replacement refusal must not be reported as a successful insert');

  /*
   * `conversation.input.right`：一次性令牌 + 与捕获同一批守卫。
   * 三条硬判据：只提交插件给的那段文本、原生草稿逐字不动、失败绝不清草稿。
   */
  reset();
  const rightCapture = pane.inputRightCapture();
  assert.ok(rightCapture.length > 0, 'a clean composer must issue a right-slot action token');
  const rightToken = JSON.parse(rightCapture);
  assert.equal(rightToken.serial, 1);
  assert.equal(rightToken.sessionId, 'session-A');
  assert.equal(rightToken.draftRev, 12);
  const rightBefore = rightSubmits.length;
  const replaceBeforeRight = replacementCalls.length;
  const draftBeforeRight = JSON.stringify(pane.composerDraft);
  assert.equal(pane.inputRightSubmit(rightCapture, '继续'), true,
    'the plugin text must reach the host submit callback once');
  assert.deepEqual(rightSubmits.slice(rightBefore), ['继续']);
  assert.equal(JSON.stringify(pane.composerDraft), draftBeforeRight,
    'a right-slot submit must never rewrite the native draft');
  assert.equal(replacementCalls.length, replaceBeforeRight,
    'a right-slot submit must not touch composer replacement');
  assert.equal(pane.inputRightSubmit(rightCapture, '继续'), false, 'a right-slot token is one-shot');
  assert.equal(rightSubmits.length, rightBefore + 1, 'a replayed token must not submit twice');

  const rightCaptureFor = (mutate) => {
    reset();
    const current = pane.inputRightCapture();
    assert.ok(current.length > 0, 'fixture must issue a right-slot token before the mutation');
    mutate();
    return current;
  };
  const rightDenied = [
    ['draft revision changed', () => { pane.inputOverlayNativeRevision++; }],
    ['session changed', () => { pane.sessionId = 'session-B'; }],
    ['composer session changed', () => { pane.composerSession = 'session-B'; }],
    ['snapshot session changed', () => { pane.snapshot = { sessionId: 'session-B', loading: false }; }],
    ['host window changed', () => { pane.host = {}; }],
    ['draft changed', () => { pane.composerDraft = { text: 'other draft', references: [] }; }],
    ['composer no longer ready', () => { pane.composerReady = false; }],
    ['surface unmounted', () => { pane.inputOverlaySurfaceMounted = false; }],
    ['composer controls hidden', () => { pane.composerControlsVisible = () => false; }],
    ['busy session', () => { pane.busy = true; }],
    ['sending prompt', () => { pane.promptSending = () => true; }],
    ['stopping reply', () => { pane.stopping = true; }],
    ['input preedit', () => { pane.composerArgumentPreedit = true; }],
    ['IME preview', () => { controller.getPreviewText = () => ({ value: 'composition' }); }],
    ['pending attachment', () => { pane.attachments = [{ receiptId: 'r1', name: 'a.txt', bytes: 1 }]; }],
    ['quoted reference', () => { pane.composerDraft = { text: 'hello world', references: [{ start: 0, end: 5,
      kind: 'quote', label: 'q' }] }; }],
  ];
  for (const [label, mutate] of rightDenied) {
    const current = rightCaptureFor(mutate);
    const before = rightSubmits.length;
    assert.equal(pane.inputRightSubmit(current, '继续'), false,
      `${label} must reject a right-slot submit`);
    assert.equal(rightSubmits.length, before, `${label} must not reach the host submit callback`);
  }
  /*
   * 拒发（连令牌都不给）与拒提交是两组不同的判据：
   * 这里只列「输入区此刻不可用 / 草稿不干净」的项；草稿版本、宿主切换这类
   * 只影响令牌有效性，令牌照发、提交时才失效（上一组已覆盖）。
   */
  const rightIssueDenied = [
    ['composer not ready', () => { pane.composerReady = false; }],
    ['surface unmounted', () => { pane.inputOverlaySurfaceMounted = false; }],
    ['composer controls hidden', () => { pane.composerControlsVisible = () => false; }],
    ['busy session', () => { pane.busy = true; }],
    ['sending prompt', () => { pane.promptSending = () => true; }],
    ['stopping reply', () => { pane.stopping = true; }],
    ['input preedit', () => { pane.composerArgumentPreedit = true; }],
    ['IME preview', () => { controller.getPreviewText = () => ({ value: 'composition' }); }],
    ['pending attachment', () => { pane.attachments = [{ receiptId: 'r1', name: 'a.txt', bytes: 1 }]; }],
    ['quoted reference', () => { pane.composerDraft = { text: 'hello world', references: [{ start: 0, end: 5,
      kind: 'quote', label: 'q' }] }; }],
    ['session changed', () => { pane.sessionId = 'session-B'; }],
    ['composer session changed', () => { pane.composerSession = 'session-B'; }],
    ['snapshot session changed', () => { pane.snapshot = { sessionId: 'session-B', loading: false }; }],
    ['snapshot still loading', () => { pane.snapshot = { sessionId: 'session-A', loading: true }; }],
  ];
  for (const [label, mutate] of rightIssueDenied) {
    reset();
    mutate();
    assert.equal(pane.inputRightCapture(), '', `${label} must prevent right-slot token issuance`);
  }

  reset();
  const rightEmptyText = pane.inputRightCapture();
  assert.equal(pane.inputRightSubmit(rightEmptyText, '   '), false, 'blank plugin text must not be submitted');
  reset();
  const rightOversize = pane.inputRightCapture();
  assert.equal(pane.inputRightSubmit(rightOversize, 'x'.repeat(4097)), false,
    'oversize plugin text must not be submitted');
  assert.equal(rightSubmits.length, rightBefore + 1, 'only the accepted plugin text may reach the host');
  reset();
  const rightRefusedCapture = pane.inputRightCapture();
  pane.onInputRightSubmit = () => false;
  assert.equal(pane.inputRightSubmit(rightRefusedCapture, '继续'), false,
    'a host refusal must be reported to the page, not reported as sent');
  assert.equal(JSON.stringify(pane.composerDraft), draftBeforeRight,
    'a refused right-slot submit must leave the native draft untouched');
}

function checkInputOverlaySurfaceMount(source) {
  assert.match(source, /if \(this\.inputOverlaySurfaceMounted && this\.pluginLaunchUrl\.length > 0 &&\s*this\.sessionId\.length > 0 &&/,
    'the native Web surface must render only after the mount latch and exact target are ready');
  const start = source.indexOf('  private updateInputOverlaySurfaceMount(): void {');
  const end = source.indexOf('\n  private completeComposerHydrationIfApplied(): boolean {', start);
  assert.ok(start >= 0 && end > start, 'input-overlay mount gate must stay extractable');
  const method = source.slice(start, end);
  const Surface = runInNewContext(stripTypeScriptTypes(
    `class InputOverlayMountSurface {\n${method}\n}\nInputOverlayMountSurface`, { mode: 'strip' }), {},
    { timeout: 1000 });
  const surface = new Surface();
  let controlsVisible = true;
  surface.composerControlsVisible = () => controlsVisible;
  surface.pluginLaunchUrl = 'http://127.0.0.1:41231/plugins';
  surface.inputOverlaySurfaceMounted = false;
  surface.inputOverlaySurfaceSession = '';
  surface.sessionId = 'session-A';
  surface.draftSessionId = 'session-A';
  surface.snapshot = { sessionId: 'session-A', loading: true, blank: false };
  surface.composerReady = true;
  surface.composerSession = 'session-A';
  surface.inputOverlayStateSessionReady = true;
  surface.composerHydratingSession = '';
  let mountTransitions = 0;
  const update = () => {
    const before = surface.inputOverlaySurfaceMounted;
    surface.updateInputOverlaySurfaceMount();
    if (!before && surface.inputOverlaySurfaceMounted) mountTransitions++;
  };

  // A matching session is still not ready while the Host snapshot is loading.
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false);
  assert.equal(surface.inputOverlaySurfaceSession, 'session-A');
  surface.snapshot = { sessionId: 'session-A', loading: false, blank: false };
  surface.inputOverlayStateSessionReady = false;
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false, 'owner draft hydration must precede the first mount');
  surface.composerHydratingSession = 'session-A';
  surface.inputOverlayStateSessionReady = true;
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false, 'a session still hydrating must stay hidden');
  surface.composerHydratingSession = '';
  controlsVisible = false;
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false, 'hidden composer controls must not mount the surface');
  controlsVisible = true;
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, true, 'the exact hydrated session mounts when controls are visible');
  assert.equal(mountTransitions, 1);

  // Same-session snapshot loading, draft edits, and busy changes do not flicker
  // the mounted surface or re-open its one-shot session attachment.
  surface.snapshot = { sessionId: 'session-A', loading: true, busy: true, blank: false };
  surface.draft = { text: 'edited draft', references: [] };
  update();
  surface.snapshot = { sessionId: 'session-A', loading: false, busy: false, blank: false };
  update();
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, true);
  assert.equal(mountTransitions, 1, 'same-session loading and edits must not trigger another mount');

  // A stale A document cannot leak into B. The surface waits for B's snapshot
  // and owner hydration, then accepts B even when it is a valid blank session.
  surface.sessionId = 'session-B';
  surface.draftSessionId = 'session-B';
  surface.composerSession = 'session-A';
  surface.snapshot = { sessionId: 'session-A', loading: false, blank: false };
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false, 'old-session body must be hidden after selection changes');
  surface.composerSession = 'session-B';
  surface.snapshot = { sessionId: 'session-B', loading: false, blank: true };
  surface.inputOverlayStateSessionReady = false;
  surface.composerHydratingSession = 'session-B';
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false);
  surface.inputOverlayStateSessionReady = true;
  surface.composerHydratingSession = '';
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, true, 'a ready blank conversation session remains supported');
  assert.equal(mountTransitions, 2);

  // An empty session or lost plugin launch URL tears down the old surface.
  surface.sessionId = '';
  surface.draftSessionId = '';
  surface.composerSession = '';
  surface.snapshot = { sessionId: '', loading: false, blank: true };
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false, 'empty-session reset must unmount the surface');
  surface.sessionId = 'session-C';
  surface.draftSessionId = 'session-C';
  surface.composerSession = 'session-C';
  surface.snapshot = { sessionId: 'session-C', loading: false, blank: true };
  surface.inputOverlayStateSessionReady = true;
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, true);
  surface.pluginLaunchUrl = '';
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false, 'plugin URL loss must unmount the old surface');

  // A valid blank session cannot bypass the Host-ready gate.
  surface.pluginLaunchUrl = 'http://127.0.0.1:41231/plugins';
  surface.sessionId = 'session-D';
  surface.draftSessionId = 'session-D';
  surface.composerSession = 'session-D';
  surface.snapshot = { sessionId: 'session-D', loading: true, blank: true };
  surface.inputOverlayStateSessionReady = true;
  surface.composerHydratingSession = '';
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false);
}

function checkInputOverlayTimeoutRecovery(source) {
  const modeStart = source.indexOf('  private inputOverlayMode(): boolean {');
  const modeEnd = source.indexOf('\n  private fileActionsMode(): boolean {', modeStart);
  const retryStart = source.indexOf('  private refreshInputOverlayRecoveryScope(): void {');
  const retryEnd = source.indexOf('\n  private loadSurface(): void {', retryStart);
  assert.ok(modeStart >= 0 && modeEnd > modeStart && retryStart >= 0 && retryEnd > retryStart,
    'input-overlay timeout recovery methods must remain extractable');
  const fragments = `${source.slice(modeStart, modeEnd)}\n${source.slice(retryStart, retryEnd)}`;
  const makeSurface = () => {
    const timers = [];
    const loads = [];
    const operations = [];
    let restarts = 0;
    const Surface = runInNewContext(stripTypeScriptTypes(
      `class InputOverlayRecoverySurface {\n${fragments}\n}\nInputOverlayRecoverySurface`, { mode: 'strip' }), {
        ...modeConstants,
        STATE_LOADING: 'loading',
        desktopNativePluginSurfaceMode: nativeModeFunction(source),
        desktopNativePluginOrigin: (value) => {
          try { return new URL(value).origin; } catch (_) { return ''; }
        },
        parseJson: (value) => { try { return JSON.parse(value); } catch (_) { return undefined; } },
        getString: (value, key) => typeof value?.[key] === 'string' ? value[key] : undefined,
        setTimeout: (run, delay) => {
          const id = timers.length + 1;
          timers.push({ id, run, delay, cancelled: false, fired: false });
          return id;
        },
        clearTimeout: (id) => { const timer = timers.find((item) => item.id === id); if (timer) timer.cancelled = true; },
      }, { timeout: 1000 });
    const surface = new Surface();
    surface.mode = 'input-overlay';
    surface.alive = true;
    surface.controllerAttached = true;
    surface.hostVisible = true;
    surface.launchUrl = 'https://qa.example/plugins';
    surface.origin = 'https://qa.example';
    surface.sessionId = 'session-A';
    surface.inputOverlayState = JSON.stringify({ sessionId: 'session-A' });
    surface.inputOverlayRecoveryScope = '';
    surface.inputOverlayRecoveryUsed = false;
    surface.inputOverlayReadyOnce = false;
    surface.inputOverlayRecoveryPending = false;
    surface.inputOverlayRecoveryTimer = -1;
    surface.revision = 8;
    surface.documentEpoch = 5;
    surface.busy = true;
    surface.readyDoc = true;
    surface.bodyReady = true;
    surface.surfaceState = 'loading';
    surface.bridgeDeadline = 1234;
    surface.inputOverlayRegions = [{ x: 2, y: 3, width: 4, height: 5 }];
    surface.inputOverlayCaptureToken = 'captured-draft-token';
    surface.inputOverlayStateAppliedGeneration = 7;
    surface.inputOverlayStateAppliedEpoch = 5;
    surface.inputOverlayStateSending = true;
    surface.stop = () => {};
    surface.controller = { loadUrl: (url) => { loads.push(url); } };
    surface.restart = () => {
      assert.equal(surface.launchUrl, 'https://qa.example/plugins', 'retry must reload the same Host URL');
      assert.equal(surface.sessionId, 'session-A', 'retry must stay bound to the same session');
      restarts++;
    };
    surface.captureInputOverlay = () => { operations.push('capture'); return ''; };
    surface.insertInputOverlayText = () => { operations.push('insert'); return false; };
    const activeTimers = () => timers.filter((timer) => !timer.cancelled && !timer.fired);
    const runTimer = () => {
      const timer = activeTimers()[0];
      if (timer === undefined) return false;
      timer.fired = true;
      timer.run();
      return true;
    };
    return { surface, timers, loads, operations, activeTimers, runTimer, restarts: () => restarts };
  };

  const recovery = makeSurface();
  const surface = recovery.surface;
  const originalRevision = surface.revision;
  const originalEpoch = surface.documentEpoch;
  assert.equal(surface.recoverInputOverlayTimeout(), true,
    'an input-overlay first-ready timeout should request one recovery');
  assert.deepEqual(recovery.loads, ['about:blank'], 'first recovery unloads the timed-out document only');
  assert.equal(surface.documentEpoch, originalEpoch + 1);
  assert.equal(surface.revision, originalRevision + 1);
  assert.equal(surface.bodyReady, false);
  assert.equal(surface.inputOverlayRegions.length, 0);
  assert.equal(surface.inputOverlayCaptureToken, '');
  assert.equal(surface.inputOverlayStateAppliedGeneration, -1);
  assert.equal(surface.inputOverlayStateAppliedEpoch, -1);
  assert.equal(surface.inputOverlayStateSending, false);
  assert.equal(surface.inputOverlayRecoveryPending, true);
  assert.equal(surface.inputOverlayRecoveryUsed, false);
  assert.equal(surface.inputOverlayRecoveryScope, JSON.stringify(['https://qa.example', 'session-A']));
  assert.equal(recovery.activeTimers().length, 1);
  assert.equal(recovery.activeTimers()[0].delay, 350, 'recovery must be bounded and delayed');
  assert.equal(surface.recoverInputOverlayTimeout(), false, 'a pending first retry cannot schedule another');
  assert.equal(recovery.loads.length, 1);
  assert.equal(recovery.activeTimers().length, 1);

  // Hidden native surfaces retain one pending retry but cancel its timer;
  // visibility restores one delayed retry for the same scope.
  surface.hostVisible = false;
  surface.cancelInputOverlayRecovery(false);
  assert.equal(surface.inputOverlayRecoveryPending, true);
  assert.equal(recovery.activeTimers().length, 0);
  surface.hostVisible = true;
  surface.schedulePendingInputOverlayRecovery();
  assert.equal(recovery.activeTimers().length, 1);
  assert.equal(recovery.runTimer(), true);
  assert.equal(recovery.restarts(), 1, 'the matching pending scope restarts exactly once');
  assert.equal(surface.inputOverlayRecoveryPending, false);
  assert.equal(surface.inputOverlayRecoveryUsed, true);
  assert.equal(surface.recoverInputOverlayTimeout(), false, 'a second timeout in the same scope is not retried');
  assert.equal(recovery.restarts(), 1);
  assert.deepEqual(recovery.operations, [], 'recovery must not replay capture or insert user operations');

  const blockedCases = [
    ['wrong mode', (s) => { s.mode = 'settings'; }],
    ['not alive', (s) => { s.alive = false; }],
    ['controller detached', (s) => { s.controllerAttached = false; }],
    ['hidden surface', (s) => { s.hostVisible = false; }],
    ['empty session', (s) => { s.sessionId = ''; }],
    ['untrusted origin', (s) => { s.origin = 'https://other.example'; }],
    ['state session mismatch', (s) => { s.inputOverlayState = JSON.stringify({ sessionId: 'session-B' }); }],
  ];
  for (const [label, configure] of blockedCases) {
    const blocked = makeSurface();
    configure(blocked.surface);
    assert.equal(blocked.surface.recoverInputOverlayTimeout(), false, `${label} must not recover`);
    assert.equal(blocked.loads.length, 0);
    assert.equal(blocked.activeTimers().length, 0);
  }

  const alreadyReady = makeSurface();
  alreadyReady.surface.inputOverlayRecoveryScope = JSON.stringify(['https://qa.example', 'session-A']);
  alreadyReady.surface.inputOverlayReadyOnce = true;
  assert.equal(alreadyReady.surface.recoverInputOverlayTimeout(), false,
    'post-ready timeouts must use the normal failure path, not recover');
  assert.equal(alreadyReady.loads.length, 0);

  const changedScope = makeSurface();
  changedScope.surface.recoverInputOverlayTimeout();
  changedScope.surface.sessionId = 'session-B';
  assert.equal(changedScope.runTimer(), true);
  assert.equal(changedScope.restarts(), 0, 'a pending retry must not cross into another session');
  assert.equal(changedScope.surface.inputOverlayRecoveryPending, false);
  assert.equal(changedScope.activeTimers().length, 0);
}

function checkHiddenInputOverlayLoadTimeout(source) {
  const fragment = (startMarker, endMarker, label) => {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, `${label} must stay extractable from production ArkTS`);
    return source.slice(start, end);
  };
  const modeMethod = fragment('  private inputOverlayMode(): boolean {',
    '\n  private fileActionsMode(): boolean {', 'input-overlay mode predicate');
  const documentMethod = fragment('  private acceptDocument(href: string): boolean {',
    '\n  private intercept(event: OnLoadInterceptEvent): boolean {', 'current-document origin check');
  const recoveryMethods = fragment('  private deferInputOverlayTimeoutWhileHidden(): boolean {',
    '\n  private cancelInputOverlayRecovery(clearPending: boolean): void {', 'hidden timeout deferral') + '\n' +
    fragment('  private cancelInputOverlayRecovery(clearPending: boolean): void {',
      '\n  private schedulePendingInputOverlayRecovery(): void {', 'pending recovery cancellation') + '\n' +
    fragment('  private resumeInputOverlayAfterVisibility(): boolean {',
      '\n  private cancelInputOverlayRecovery(clearPending: boolean): void {', 'visibility recovery decision');
  const recoverySchedule = fragment('  private schedulePendingInputOverlayRecovery(): void {',
    '\n  private recoverInputOverlayTimeout(): boolean {', 'bounded recovery scheduling');
  const recoveryAttempt = fragment('  private recoverInputOverlayTimeout(): boolean {',
    '\n  private loadSurface(): void {', 'one-shot timeout recovery');
  const loadSurface = fragment('  private loadSurface(): void {',
    '\n  /** 主文档只认「与启动地址同源、且不是空页 / srcdoc」。 */', 'native load timeout callback');
  const visibleStartMarker = '    .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, ratio: number): void => {';
  const visibleStart = source.indexOf(visibleStartMarker);
  const visibleBodyStart = source.indexOf('{', visibleStart) + 1;
  const visibleBodyEnd = source.indexOf('\n    })', visibleBodyStart);
  assert.ok(visibleStart >= 0 && visibleBodyEnd > visibleBodyStart,
    'input-overlay visibility transition callback must stay extractable');
  const visibleAreaBody = source.slice(visibleBodyStart, visibleBodyEnd);
  const methods = `${modeMethod}\n${documentMethod}\n${recoveryMethods}\n${recoverySchedule}\n${recoveryAttempt}\n` +
    `${loadSurface}\nprivate visibleAreaChanged(isVisible: boolean, ratio: number): void {${visibleAreaBody}\n}`;
  const createSurface = () => {
    const timers = [];
    let now = 0;
    const Surface = runInNewContext(stripTypeScriptTypes(
      `class HiddenTimeoutSurface {\n${methods}\n}\nHiddenTimeoutSurface`, { mode: 'strip' }), {
        ...modeConstants,
        STATE_LOADING: 'loading',
        STATE_UNAVAILABLE: 'unavailable',
        desktopNativePluginSurfaceMode: nativeModeFunction(source),
        desktopNativePluginOrigin: (value) => {
          try { return new URL(value).origin; } catch (_) { return ''; }
        },
        parseJson: (value) => { try { return JSON.parse(value); } catch (_) { return undefined; } },
        getString: (value, key) => typeof value?.[key] === 'string' ? value[key] : undefined,
        setTimeout: (run, delay) => {
          const id = timers.length + 1;
          timers.push({ id, run, delay, at: now + delay, cancelled: false, fired: false });
          return id;
        },
        clearTimeout: (id) => { const timer = timers.find((item) => item.id === id); if (timer) timer.cancelled = true; },
      }, { timeout: 1000 });
    const surface = new Surface();
    surface.mode = 'input-overlay';
    surface.alive = true;
    surface.controllerAttached = true;
    surface.hostVisible = true;
    surface.launchUrl = 'https://qa.example/plugins';
    surface.shellUrl = 'https://qa.example/plugins';
    surface.origin = 'https://qa.example';
    surface.sessionId = 'session-A';
    surface.readyDoc = false;
    surface.surfaceState = 'loading';
    surface.revision = 4;
    surface.documentEpoch = 2;
    surface.bridgeDeadline = 5000;
    surface.inputOverlayTimeoutWhileHidden = false;
    surface.inputOverlayRecoveryScope = JSON.stringify(['https://qa.example', 'session-A']);
    surface.inputOverlayRecoveryUsed = false;
    surface.inputOverlayReadyOnce = false;
    surface.inputOverlayRecoveryPending = false;
    surface.inputOverlayRecoveryTimer = -1;
    surface.inputOverlayRegions = [];
    surface.inputOverlayCaptureToken = '';
    surface.inlineMode = () => false;
    let recoveryCalls = 0;
    let failCalls = 0;
    let pollCalls = 0;
    let pollingStarts = 0;
    let stops = 0;
    let restartCalls = 0;
    const loaded = [];
    surface.navigationTimeout = () => 20000;
    surface.pageHost = () => true;
    surface.stop = () => { stops++; };
    surface.fail = () => { failCalls++; surface.readyDoc = false; surface.surfaceState = 'failed'; };
    surface.recoverInputOverlayTimeout = () => { recoveryCalls++; return true; };
    surface.schedulePendingInputOverlayRecovery = () => {};
    surface.startPolling = () => { pollingStarts++; };
    surface.poll = () => { pollCalls++; return Promise.resolve(); };
    surface.controller = {
      currentUrl: 'about:blank',
      getUrl() { return this.currentUrl; },
      loadUrl(value) { loaded.push(value); this.currentUrl = value; },
    };
    surface.restart = () => { restartCalls++; };
    const activeTimers = () => timers.filter((item) => !item.cancelled && !item.fired);
    const fireDelay = (delay) => {
      const timer = activeTimers().find((item) => item.delay === delay);
      if (timer === undefined) return false;
      now = timer.at;
      timer.fired = true;
      timer.run();
      return true;
    };
    const scheduleSynthetic = (run, delay) => {
      const id = timers.length + 1;
      timers.push({ id, run, delay, at: now + delay, cancelled: false, fired: false });
      return id;
    };
    const setNow = (value) => { now = value; };
    return { surface, timers, loaded, activeTimers, fireDelay, scheduleSynthetic, setNow, now: () => now,
      recoveryCalls: () => recoveryCalls, failCalls: () => failCalls, pollCalls: () => pollCalls,
      pollingStarts: () => pollingStarts, stops: () => stops, restartCalls: () => restartCalls };
  };

  const hidden = createSurface();
  const surface = hidden.surface;
  const revision = surface.revision;
  const epoch = surface.documentEpoch;
  surface.hostVisible = false;
  surface.visibleAreaChanged(false, 0);
  hidden.scheduleSynthetic(() => {
    // Simulate onPageEnd at 5s; the native surface remains hidden so no snapshot poll starts.
    surface.readyDoc = true;
    surface.bridgeDeadline = 25535;
  }, 5000);
  surface.loadSurface();
  assert.equal(hidden.fireDelay(50), true, 'the original surface request loads once');
  assert.deepEqual(hidden.loaded, ['https://qa.example/plugins']);
  assert.equal(hidden.fireDelay(5000), true);
  assert.equal(hidden.now(), 5000);
  assert.equal(surface.readyDoc, true);
  assert.equal(hidden.stops(), 1);
  assert.equal(hidden.pollCalls(), 0, 'hidden input-overlay does not poll in the background');
  assert.equal(hidden.fireDelay(20000), true);
  assert.equal(hidden.now(), 20000);
  assert.equal(surface.bridgeDeadline - hidden.now(), 5535,
    'the 20s load timeout occurs while a 5.535s bridge deadline remains');
  assert.equal(surface.inputOverlayTimeoutWhileHidden, true);
  assert.equal(surface.readyDoc, true, 'hidden load timeout must preserve the already-loaded document');
  assert.equal(surface.documentEpoch, epoch);
  assert.equal(surface.revision, revision);
  assert.equal(surface.surfaceState, 'loading');
  assert.equal(hidden.failCalls(), 0, 'a hidden bridge timeout must not discard the loaded document');
  assert.equal(hidden.recoveryCalls(), 0, 'an existing hidden document must not be redundantly remounted');
  assert.equal(hidden.activeTimers().length, 0);

  hidden.setNow(20265);
  surface.visibleAreaChanged(true, 1);
  assert.equal(surface.inputOverlayTimeoutWhileHidden, false);
  assert.equal(surface.readyDoc, true);
  assert.equal(hidden.recoveryCalls(), 0, 'visibility return should inspect the existing document first');
  assert.equal(hidden.pollingStarts(), 1);
  assert.equal(hidden.pollCalls(), 1, 'the existing readyDoc is polled immediately on visibility return');
  assert.equal(hidden.failCalls(), 0);
  assert.equal(hidden.restartCalls(), 0);

  const absent = createSurface();
  absent.surface.loadSurface();
  assert.equal(absent.fireDelay(50), true);
  absent.surface.visibleAreaChanged(false, 0);
  absent.surface.readyDoc = false; // no onPageEnd arrived before timeout.
  assert.equal(absent.fireDelay(20000), true);
  assert.equal(absent.surface.inputOverlayTimeoutWhileHidden, true);
  assert.equal(absent.failCalls(), 0, 'hidden no-document timeout is deferred until visibility returns');
  absent.surface.visibleAreaChanged(true, 1);
  assert.equal(absent.recoveryCalls(), 1, 'a missing document takes the bounded recovery path');
  assert.equal(absent.failCalls(), 0);
  assert.equal(absent.pollCalls(), 0, 'visibility return with no document does not start background polling');
  assert.equal(absent.pollingStarts(), 0);
}

function checkInputOverlayRightSnapshot(source) {
  /*
   * 右槽矩形与宽度都来自同一份页面快照：
   *   · `right.controls` 必须并进命中表（否则原生 responseRegion 不含那段，点不到插件控件）；
   *   · `right.width/height` 只认有限正数，异常页面不能把原生工具栏撑开。
   */
  const start = source.indexOf('function parseInputOverlayRegions(root: Object): DesktopNativeOverlayRect[] {');
  const end = source.indexOf('/** `snapshot()` 的归一化结果', start);
  assert.ok(start >= 0 && end > start, 'input-overlay right-slot parsing must stay extractable');
  const parse = runInNewContext(stripTypeScriptTypes(
    `${source.slice(start, end)}\n({ parseInputOverlayRegions, parseInputOverlaySideSize })`, { mode: 'strip' }), {
    getArray: (holder, key) => (holder !== null && typeof holder === 'object' && Array.isArray(holder[key])
      ? holder[key] : undefined),
    getRecord: (holder, key) => {
      const value = holder !== null && typeof holder === 'object' ? holder[key] : undefined;
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
    },
    getNumber: (holder, key) => (holder !== null && typeof holder === 'object' &&
      typeof holder[key] === 'number' ? holder[key] : undefined),
    Number,
  }, { timeout: 1000 });

  const regions = parse.parseInputOverlayRegions({
    controls: [{ id: 'overlay', rect: { x: 1, y: 2, width: 30, height: 10 } }],
    portals: [{ id: 'portal', rect: { x: 5, y: 6, width: 40, height: 20 } }],
    right: { width: 120, height: 28,
      controls: [{ id: 'right-continue', rect: { x: 300, y: 400, width: 90, height: 28 } }] },
  });
  assert.equal(regions.length, 3, 'right-slot controls must join the native hit table');
  assert.deepEqual(JSON.parse(JSON.stringify(regions[2])), { x: 300, y: 400, width: 90, height: 28 },
    'the right-slot control rectangle must survive normalization unchanged');
  assert.deepEqual(JSON.parse(JSON.stringify(parse.parseInputOverlayRegions({ right: { controls: [{ id: 'bad',
    rect: { x: 0, y: 0, width: 0, height: 28 } }] } }))), [],
    'a zero-width right-slot rectangle must never reach responseRegion');

  assert.equal(parse.parseInputOverlaySideSize({ right: { width: 121.5, height: 28 } }, 'right', 'width'), 121.5);
  assert.equal(parse.parseInputOverlaySideSize({ right: { width: 0, height: 28 } }, 'right', 'width'), 0);
  assert.equal(parse.parseInputOverlaySideSize({ right: { width: 5000, height: 28 } }, 'right', 'width'), 0,
    'an implausible right-slot width must collapse to zero instead of reserving toolbar space');
  assert.equal(parse.parseInputOverlaySideSize({ right: { height: 28 } }, 'right', 'width'), 0);
  assert.equal(parse.parseInputOverlaySideSize({}, 'right', 'width'), 0);
  // 左槽走同一个解析：换了 side 就只读 `left`，绝不把右槽的宽当左槽。
  assert.equal(parse.parseInputOverlaySideSize({ left: { width: 96, height: 28 } }, 'left', 'width'), 96);
  assert.equal(parse.parseInputOverlaySideSize({ right: { width: 120, height: 28 } }, 'left', 'width'), 0,
    'the left slot must never inherit the right slot measurement');
  assert.equal(parse.parseInputOverlaySideSize({ left: { width: -1, height: 28 } }, 'left', 'width'), 0);
}

function nativeModeFunction(source) {
  const start = source.indexOf('export function desktopNativePluginSurfaceMode(value: string): string {');
  const end = source.indexOf('\n}\n', start);
  assert.ok(start >= 0 && end > start, 'desktop surface mode normalization must stay extractable');
  const implementation = source.slice(start, end + 2).replace('export function ', 'function ');
  return runInNewContext(stripTypeScriptTypes(`${implementation}\ndesktopNativePluginSurfaceMode`, { mode: 'strip' }), {
    ...modeConstants,
  }, { timeout: 1000 });
}

function runNextTimer(timers) {
  const timer = timers.find((item) => !item.done);
  if (timer === undefined) return false;
  timer.done = true;
  timer.run();
  return true;
}

/*
 * 第三方插件配置面（mode `plugin-config`）：
 *   · 配置项注册在 stock 的 `plugins.bundle.config` / `settings.section.view` 上，槽位授权只认注册者，
 *     所以这一面**不自己画表单**：选中 stock `plugins` 主面板 → 点一次目标包卡片进详情 → 只露出
 *     详情里的 `[data-plugin-config]` 区块（连同它到详情根之间的祖先链）。
 *   · 详情根 `[data-plugin-detail]` 的值就是包名，必须按**属性值**精确匹配；用详情里的包名文字兜底时
 *     也不能把别的包当成目标。
 *   · 没有可显示配置时报 `plugin-config-empty`（不是失败），包卡片还没渲染出来报 pending，包名没注入报 missing。
 *   · 原生侧：只在该形态注入包名全局、只在该形态给页面命中 / 聚焦、空态有原生文案、返回键在位。
 */
function pluginConfigDetailFixture(bundle) {
  const sections = [];
  const wrap = {
    attrs: new Map(),
    parentElement: null,
    getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; },
    setAttribute(name, value) { this.attrs.set(name, value); },
    querySelectorAll: (selector) => (selector === '[data-plugin-config]' ? sections : []),
  };
  const detail = {
    attrs: new Map([['data-plugin-detail', '']]),
    parentElement: null,
    getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; },
    setAttribute(name, value) { this.attrs.set(name, value); },
    querySelector: () => null,
    querySelectorAll: (selector) => (selector === '[data-plugin-config]' ? sections : []),
  };
  wrap.parentElement = detail;
  const section = () => {
    const node = {
      attrs: new Map(),
      parentElement: wrap,
      getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; },
      setAttribute(name, value) { this.attrs.set(name, value); },
      querySelectorAll: () => [],
    };
    sections.push(node);
    return node;
  };
  return { detail, wrap, sections, section, reset() { sections.length = 0; } };
}

function checkPluginConfig(source, nativeSource = nativeSurface) {
  assert.ok(source.includes("const MODE_PLUGIN_CONFIG = 'plugin-config';"),
    'the plugin config surface must keep a named mode');
  assert.ok(source.includes("const PLUGIN_CONFIG_GLOBAL = '__DSHM_NATIVE_PLUGIN_CONFIG_BUNDLE__';"),
    'the plugin config target must stay a named global');
  assert.ok(source.includes('function pluginConfigBundle()') &&
    source.includes('trimmed.length > 0 && trimmed.length <= 256'),
  'an empty or oversized bundle name must never become a config target');
  assert.ok(source.includes("if (mode === MODE_PLUGIN_CONFIG) {\n\t\tapplyPluginConfigMode(ctx);"),
    'the plugin config mode must be dispatched from apply()');
  assert.ok(source.includes("if (bundle.length > 0 && activePanelId(ctx) !== 'plugins') selectMainPanel(ctx, 'plugins');"),
    'the plugin config surface must show the stock plugins panel before it looks for the package');

  const bundle = 'dshm-qa-plugin';
  const timers = [];
  let nextTimer = 1;
  let observer = null;
  let clicked = 0;
  const details = [];
  const fixture = pluginConfigDetailFixture(bundle);
  const card = {
    querySelector: (selector) => (selector === 'button,[role="button"],a' ? {
      click: () => {
        clicked += 1;
        fixture.detail.attrs.set('data-plugin-detail', bundle);
      },
    } : null),
  };
  let cards = [];
  const state = boot(source, 'plugin-config', {
    globals: {
      __DSHM_NATIVE_PLUGIN_CONFIG_BUNDLE__: bundle,
      setTimeout: (run) => { const id = nextTimer++; timers.push({ id, run, done: false }); return id; },
      clearTimeout: (id) => { for (const timer of timers) if (timer.id === id) timer.done = true; },
      MutationObserver: class {
        constructor(run) { this.run = run; observer = this; }
        observe() {}
        disconnect() { observer = null; }
      },
    },
    querySelectorAll: (selector) => (selector === '[data-plugin-detail]' ? details : []),
    querySelector: (selector) => (selector === '[data-plugin-package="' + bundle + '"]' && cards.length > 0
      ? cards[0] : null),
    documentBody: {},
  });
  const api = state.api;
  const fire = () => { if (observer !== null) observer.run(); };

  assert.equal(state.active, 'plugins', 'plugin-config must select the stock plugins panel');
  let snapshot = api.snapshot();
  assert.deepEqual(Object.keys(snapshot).sort(),
    ['closeRequested', 'error', 'mode', 'ready', 'sections', 'selected'],
    'the snapshot must stay the strict read-only plugin-config shape');
  assert.equal(snapshot.mode, 'plugin-config');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'plugin-config-package-missing',
    'without the package card the surface must report the card as missing, not an empty config');

  // 卡片出现 ⇒ 点一次进详情；详情还没上屏时报 pending（不是失败）。
  fixture.section();
  cards = [card];
  assert.equal(runNextTimer(timers), true, 'a bounded retry must be pending while the card is absent');
  assert.equal(clicked, 1, 'the target package must be opened exactly once');
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'plugin-config-detail-pending');
  // 详情上屏后由观察器现读；未上屏期间的重试**不得再点一次**（重复点会跟原版导航互相抢）。
  assert.equal(runNextTimer(timers), true, 'the pending detail must keep a bounded retry');
  assert.equal(clicked, 1, 'a pending detail must never reopen the package');
  details.push(fixture.detail);
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true, 'the opened package detail must become ready once it carries a config block');
  assert.equal(snapshot.error, '');
  assert.equal(clicked, 1, 'DOM growth must never reopen the package');

  // 配置区块与它的祖先链都要打标，否则原生侧只能看到一块被藏掉的详情。
  assert.equal(fixture.sections.length, 1);
  assert.equal(fixture.sections[0].getAttribute('data-dshm-native-plugin-config'), bundle,
    'the config block must carry the target package name');
  assert.equal(fixture.wrap.getAttribute('data-dshm-native-plugin-config-path'), bundle,
    'the ancestors between the block and the detail root must stay visible');

  // 详情在屏但没有配置区块 ⇒ empty（可显示结论）。
  fixture.reset();
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'plugin-config-empty');

  // 别的包的详情不能当成目标：属性值不符且没有同名包名文字 ⇒ 仍 pending。
  fixture.detail.attrs.set('data-plugin-detail', 'another-bundle');
  details.length = 0;
  details.push(fixture.detail);
  fixture.section();
  fire();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'a different package detail must never satisfy the config surface');

  // 卸载：摘 bridge、断观察器、清计时器、撤根属性。
  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined, 'the bridge must be removed on unload');
  assert.equal(observer, null, 'the observer must disconnect on unload');
  assert.equal(timers.filter((timer) => !timer.done).length, 0, 'no timer may survive unload');
  assert.equal(state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'the mode attribute must be removed on unload');

  // 包名没注入 ⇒ 明确报 missing，而不是悄悄显示别人的配置。
  const noBundle = boot(source, 'plugin-config', {
    globals: {
      setTimeout: () => 0,
      clearTimeout: () => {},
    },
  });
  assert.equal(noBundle.api.snapshot().error, 'plugin-config-bundle-missing');

  // ArkUI 半边。
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG: string = 'plugin-config';"),
    'the plugin config mode must stay a named constant');
  assert.ok(nativeSource.includes('  if (value === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG) {\n' +
    '    return DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG;\n  }'),
  'the plugin config mode must stay in the surface mode allowlist');
  assert.ok(nativeSource.includes("@Prop @Watch('pluginConfigChanged') pluginConfigBundle: string = '';"),
    'the surface must take the target package as a watched prop');
  assert.ok(nativeSource.includes('private pluginConfigChanged(): void {\n    this.restart();\n  }'),
    'a new target package must restart the surface');
  assert.ok(nativeSource.includes('__DSHM_NATIVE_PLUGIN_CONFIG_BUNDLE__'),
    'the native document-start script must inject the target package');
  assert.ok(nativeSource.includes("this.generalExtensionsEmpty = false;\n      this.pluginConfigEmpty = false;") ||
    nativeSource.includes('this.pluginConfigEmpty = false;'),
  'the empty flag must be reset when the surface restarts');
  assert.ok(nativeSource.includes("if (snapshot.error === 'plugin-config-detail-pending' ||\n" +
    "        snapshot.error === 'plugin-config-package-missing') {\n" +
    '        this.bridgeDeadline = Date.now() + this.navigationTimeout();'),
  'a late plugin page must stretch the bridge deadline instead of failing');
  assert.ok(nativeSource.includes("if (snapshot.error === 'plugin-config-bundle-missing') {"),
    'a missing target package must land on the failure card');
  assert.ok(nativeSource.includes("this.pluginConfigEmpty = snapshot.error === 'plugin-config-empty';"),
    'the empty conclusion must come from the page error, not from a ready flag that is false by definition');
  assert.ok(nativeSource.includes("this.sessionPanelMode() || this.pluginConfigMode()) {\n" +
    '      return this.bodyReady ? 1 : 0;\n    }'),
  'the plugin config web may only become visible once the page reports the block');
  assert.ok(nativeSource.includes("    if (this.assistantActionsMode() || this.optionsOverlayMode() || this.sessionPanelMode() ||\n" +
    '      this.pluginConfigMode()) {\n' +
    '      return this.bodyReady ? HitTestMode.Default : HitTestMode.None;\n    }'),
  'the plugin config web may only take hits once the page reports the block');
  assert.ok(nativeSource.includes('} else if (this.pluginConfigMode() && this.pluginConfigEmpty) {'),
    'the empty state must paint a native conclusion');
  assert.ok(nativeSource.includes('desktop_plugin_stock_config_empty'),
    'the empty state must use the plugin stock-config string');
  assert.ok(nativeSource.includes('mode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG ||\n' +
    '      mode === DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS;'),
  'the plugin config surface must keep a native back button');
  assert.ok(nativeSource.includes("if (mode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG) {\n" +
    "      return $r('app.string.desktop_plugin_detail_stock_config');"),
  'the plugin config surface must title itself as the stock config');
  assert.ok(nativeSource.includes('!this.generalExtensionsMode() && !this.pluginConfigMode()) {'),
    'the plugin config surface must not paint the section-directory empty line');

  // 入口：原生插件详情给一颗「原版配置」，主区把包名交给同一份宿主。
  assert.ok(pluginsPane.includes('onStockConfig: (name: string) => void = (_name: string): void => {};'),
    'the plugin pane must expose the stock-config handoff');
  assert.ok(pluginsPane.includes(".key('desktopPluginStockConfig-' + row.id)"),
  'the plugin detail must paint the stock-config button');
  assert.ok(workspacePage.includes('onStockConfig: (name: string): void => { this.pluginStockConfigBundle = name; }'),
    'the workbench must hold the requested package');
  assert.ok(workspacePage.includes('pluginConfigBundle: this.pluginStockConfigBundle,'),
    'the config surface must receive the requested package');
  assert.ok(workspacePage.includes('DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG'),
    'the workbench must mount the plugin config mode');
  assert.ok(pluginDetailStringsBase.includes('"desktop_plugin_detail_stock_config"') &&
    pluginDetailStringsBase.includes('"desktop_plugin_stock_config_empty"'),
  'the base strings must define the stock-config labels');
  assert.ok(pluginDetailStringsEn.includes('"desktop_plugin_detail_stock_config"') &&
    pluginDetailStringsEn.includes('"desktop_plugin_stock_config_empty"'),
  'the en_US strings must define the stock-config labels');
}

const picker = 'const onboardingActive=useSessions(state=>{return true;}); onboardingActive';
const adapted = settingsEmbedOnboardingSource(picker);
assert.equal(settingsEmbedOnboardingSource(adapted), adapted);
const withoutSkin = adapted.replace(',"workspace-skin"]', ']');
assert.notEqual(withoutSkin, adapted);
assert.equal(settingsEmbedOnboardingSource(withoutSkin), adapted);
for (const mode of [undefined, 'settings', 'right-dock', 'main-panel', 'session-header', 'shell-overlay', 'native-menu', 'command-menu', 'workspace-skin']) {
  const active = runInNewContext(adapted, {
    __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode,
    useSessions: (use) => use({}),
  });
  assert.equal(active, mode === undefined);
}
assert.throws(() => settingsEmbedOnboardingSource('changed upstream selector'));
check(original);
checkGeneralExtensions(original);
checkDock(original);
checkMainPanel(original);
checkSessionHeader(original);
checkSessionHeaderMissing(original);
checkShellOverlay(original);
checkShellOverlayErrors(original);
checkNativeMenu(original);
checkNativeMenuOwners(original);
checkNativeMenuErrors(original);
checkCommandMenu(original);
checkCommandMenuLateAdoption(original);
checkCommandMenuDirectEffect(original);
checkCommandMenuFilePick(original);
checkSidebarMore(original);
checkConversationViews(original);
checkAssistantActions(original);
checkActionCard(original);
checkAssistantRenderChatBodySignal(original);
checkConversationNodeSurface(original);
checkHeroOptions(original);
checkSidebarSessionDetails(original);
checkSidebarSessionRow(original);
checkSidebarSessionRowSurface(nativeSurface);
checkSidebarFooter(original);
checkSidebarFooterSurface(nativeSurface);
checkSlotSurfaceTier(nativeSurface, pluginsPane);
checkCordisPanelTarget(original, nativeSurface);
checkSurfaceWindowOpen(nativeSurface);
checkPluginEpochReload(nativeSurface);
checkComposerDock(original);
checkNativeMenuCapturedTargets(original);
checkShellOverlayCapturedTargets(original);
checkInvalidMenuTarget(original);
checkSessionHeaderPatch();
checkSessionHeaderPanelPatch();
checkInputTriggerMenu(original);
checkInputTriggerLateAdoption(original);
checkInputTriggerSurfaceStartup(nativeSurface);
checkInputOverlayProxyScope(nativeSurface);
checkInputOverlayProxyMethods(nativeSurface);
checkInputOverlaySnapshotScript(nativeSurface);
checkInputOverlaySideAnchors(nativeSurface);
checkInputOverlayRightSnapshot(nativeSurface);
checkInputOverlaySurfaceMount(conversationPane);
checkInputOverlayTimeoutRecovery(nativeSurface);
checkConversationInputOverlay(conversationPane);
checkPluginConfig(original);
checkSettingsSectionMirror({ nativeSurface, settingsPane, pluginSectionsModule, workspacePage });
if (process.argv.includes('--self-test')) {
  const mutants = [
    original.replace('if (mode === MODE_SETTINGS || mode === MODE_GENERAL_EXTENSIONS) {', 'if (true) {'),
    original.replace("const SECTION_VIEW_FACTORY = 'settings.section.view';",
      "const SECTION_VIEW_FACTORY = 'settings.invalid.view';"),
  ];
  // 侧栏页脚：空槽位当就绪 / 裁剪切回 body 隐藏 / 高度不回填 / 挂载不等宿主地址 ⇒ 逐一判红。
  const footerEmptyReady = original.replace(
    "return { ready: false, error: 'sidebar-footer-empty', height: 0 };",
    "return { ready: true, error: '', height: 0 };");
  assert.ok(footerEmptyReady !== original, 'expected sidebar footer empty mutation anchor was not found');
  assert.throws(() => checkSidebarFooter(footerEmptyReady));
  const footerHidesBody = original.replace(
    "SIDEBAR_FOOTER_SCOPE + ' #root{visibility:hidden!important}'",
    "SIDEBAR_FOOTER_SCOPE + ' body{visibility:hidden!important}'");
  assert.ok(footerHidesBody !== original, 'expected sidebar footer css mutation anchor was not found');
  assert.throws(() => checkSidebarFooter(footerHidesBody));
  const footerNoReport = nativeSurface.replace('this.onFooterHeight(next);', '');
  assert.ok(footerNoReport !== nativeSurface, 'expected sidebar footer height report anchor was not found');
  assert.throws(() => checkSidebarFooterSurface(footerNoReport));
  const footerMountsEarly = workspacePage.replace(
    'return this.hostUrl.length > 0 && !this.sidebarCollapsed &&',
    'return !this.sidebarCollapsed &&');
  assert.ok(footerMountsEarly !== workspacePage, 'expected sidebar footer mount gate anchor was not found');
  assert.throws(() => checkSidebarFooterSurface(nativeSurface, footerMountsEarly));
  // hero 面回到"藏 body" ⇒ 原版下拉 portal 又被藏掉，fixture 必须红。
  const heroHidesBody = original.replace(
    "'html[data-dshm-native-plugin-surface=\"hero-options\"] #root{visibility:hidden!important}',",
    "'html[data-dshm-native-plugin-surface=\"hero-options\"] body{visibility:hidden!important}',");
  assert.ok(heroHidesBody !== original, 'expected hero options css mutation anchor was not found');
  assert.throws(() => checkHeroOptions(heroHidesBody));
  // hero 卡自裁剪（回到 overflow:auto）⇒ 插件浮层被裁成一条，fixture 必须红。
  // 锚点必须带 hero 专属的 marker 属性：assistant-actions / sidebar-session-details 现在
  // 也是 `...max-width:calc(100vw - 32px)!important;overflow:visible`，只用尾串会误改同类卡。
  const heroRuleStart = 'html[data-dshm-native-plugin-surface="hero-options"] [data-dshm-native-hero-options]{';
  const heroRuleFrom = original.indexOf(heroRuleStart);
  const heroRuleTo = original.indexOf(';box-sizing', heroRuleFrom);
  assert.ok(heroRuleFrom >= 0 && heroRuleTo > heroRuleFrom,
    'expected hero options card rule anchor was not found');
  const heroRule = original.slice(heroRuleFrom, heroRuleTo);
  const heroClipsPopup = original.replace(
    heroRule,
    heroRule.replace('overflow:visible', 'max-height:calc(100vh - 32px)!important;overflow:auto'));
  assert.ok(heroClipsPopup !== original, 'expected hero options clip mutation anchor was not found');
  assert.throws(() => checkHeroOptions(heroClipsPopup));
  // 同类 marker 卡回到滚动容器（max-height + overflow:auto）⇒ 卡内插件浮层被裁，fixture 必须红。
  const ACTIONS_CARD_RULE = '[data-dshm-native-assistant-actions]{position:fixed!important;inset:auto!important;'
    + 'left:50%!important;top:50%!important;transform:translate(-50%,-50%)!important;z-index:85!important;'
    + 'width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;'
    + "max-width:calc(100vw - 32px)!important;overflow:visible";
  const assistantActionsClipsPopup = original.replace(
    ACTIONS_CARD_RULE,
    ACTIONS_CARD_RULE.replace('overflow:visible', 'max-height:calc(100vh - 32px)!important;overflow:auto'));
  assert.ok(assistantActionsClipsPopup !== original,
    'expected assistant actions clip mutation anchor was not found');
  assert.throws(() => checkAssistantActions(assistantActionsClipsPopup));
  const DETAILS_CARD_RULE = "SIDEBAR_SESSION_DETAILS_ATTR + ']{position:fixed!important;inset:auto!important;"
    + 'left:50%!important;top:50%!important;transform:translate(-50%,-50%)!important;z-index:85!important;'
    + 'width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;'
    + "max-width:calc(100vw - 32px)!important;overflow:visible";
  const sidebarDetailsClipsPopup = original.replace(
    DETAILS_CARD_RULE,
    DETAILS_CARD_RULE.replace('overflow:visible', 'max-height:calc(100vh - 32px)!important;overflow:auto'));
  assert.ok(sidebarDetailsClipsPopup !== original,
    'expected sidebar session details clip mutation anchor was not found');
  assert.throws(() => checkSidebarSessionDetails(sidebarDetailsClipsPopup));
  // 插件槽承载面档位（本轮新增判据）：六类回退各判红一次。
  const dangerHoverFlat = nativeSurface.replace(
    "(item.danger ? $r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover'))",
    "$r('app.color.desktop_surface_hover')");
  assert.ok(dangerHoverFlat !== nativeSurface,
    'expected danger hover mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(dangerHoverFlat, pluginsPane));
  const disabledDimOld = nativeSurface.replace('.opacity(item.disabled ? 0.4 : 1)', '.opacity(item.disabled ? 0.45 : 1)');
  assert.ok(disabledDimOld !== nativeSurface, 'expected disabled dim mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(disabledDimOld, pluginsPane));
  const projectionOpaque = nativeSurface.replace(
    "(this.bodyReady ? $r('app.color.desktop_surface_layer2') : Color.Transparent) : this.pageBackground())",
    "(this.bodyReady ? $r('app.color.workspace_panel') : Color.Transparent) : this.pageBackground())");
  assert.ok(projectionOpaque !== nativeSurface,
    'expected row projection surface mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(projectionOpaque, pluginsPane));
  const footerOpaque = nativeSurface.replace(
    'if (this.sidebarFooterMode()) {\n      return Color.Transparent;\n    }', '');
  assert.ok(footerOpaque !== nativeSurface, 'expected sidebar footer carrier mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(footerOpaque, pluginsPane));
  const rowHoverOpaque = pluginsPane.replace(
    "      $r('app.color.desktop_surface_hover') : Color.Transparent;",
    "      $r('app.color.workspace_selection') : Color.Transparent;");
  assert.ok(rowHoverOpaque !== pluginsPane, 'expected row hover wash mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(nativeSurface, rowHoverOpaque));
  const runtimeRowOpaque = pluginsPane.replace(
    ".borderRadius(Radius.XL)\n    .backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
    ".borderRadius(Radius.M)\n    .backgroundColor($r('app.color.workspace_panel'))");
  assert.ok(runtimeRowOpaque !== pluginsPane, 'expected runtime row fill mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(nativeSurface, runtimeRowOpaque));
  const versionPanelOpaque = pluginsPane.replace(
    ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n          // WebUI `.versionPanel`",
    ".border({ width: 0.5, color: $r('app.color.workspace_border') })\n          // WebUI `.versionPanel`");
  assert.ok(versionPanelOpaque !== pluginsPane, 'expected version panel stroke mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(nativeSurface, versionPanelOpaque));
  // 派生块自己叠回裁剪（DISC-01）：base 面的断言仍绿，只有 checkActionCard 的派生断言能判红。
  const ACTION_CARD_DERIVE = 'const ACTION_CARD_CSS = ASSISTANT_ACTIONS_CSS\n\t.split(ASSISTANT_ACTIONS_ROOT_ATTR)';
  assert.ok(original.includes(ACTION_CARD_DERIVE),
    'expected action card derivation anchor was not found');
  const actionCardClipsPopup = original.replace(
    ACTION_CARD_DERIVE,
    "const ACTION_CARD_CSS = ASSISTANT_ACTIONS_CSS.split('overflow:visible')" +
    ".join('max-height:calc(100vh - 32px)!important;overflow:auto')\n\t.split(ASSISTANT_ACTIONS_ROOT_ATTR)");
  assert.ok(actionCardClipsPopup !== original, 'expected action card clip mutation anchor was not found');
  assert.throws(() => checkActionCard(actionCardClipsPopup));
  // 长内容兜底被删（卡片回到"永远 visible"）⇒ 长尾部会越过屏幕且滚不动，fixture 必须红。
  const TALL_RULE = "CARD_SCROLL_ATTR + ']{max-height:calc(100vh - 32px)!important;overflow:auto!important;"
    + 'overscroll-behavior:contain}';
  const actionsLoseTallScroll = original.replace(TALL_RULE, "CARD_SCROLL_ATTR + ']{}'");
  assert.ok(actionsLoseTallScroll !== original, 'expected assistant actions tall-scroll mutation anchor was not found');
  assert.throws(() => checkAssistantActions(actionsLoseTallScroll));
  const detailsTallRule = "SIDEBAR_SESSION_DETAILS_ATTR + '][' + CARD_SCROLL_ATTR + ']{max-height:calc(100vh - 32px)"
    + '!important;overflow:auto!important;overscroll-behavior:contain}';
  const detailsLoseTallScroll = original.replace(detailsTallRule, "SIDEBAR_SESSION_DETAILS_ATTR + '][]{}'");
  assert.ok(detailsLoseTallScroll !== original, 'expected sidebar details tall-scroll mutation anchor was not found');
  assert.throws(() => checkSidebarSessionDetails(detailsLoseTallScroll));
  // 兜底不再真测内容高度（拿不到 scrollHeight 就永远不置位）⇒ fixture 必须红。
  const guardNeverMeasures = original.replace('content = Number(marker.scrollHeight)', 'content = 0');
  assert.ok(guardNeverMeasures !== original, 'expected card scroll guard mutation anchor was not found');
  assert.throws(() => checkAssistantActions(guardNeverMeasures));
  assert.throws(() => checkActionCard(guardNeverMeasures));
  // 第三张有界居中卡（action-card）丢掉兜底调用点 ⇒ 长卡越过屏幕且滚不动，fixture 必须红。
  const actionCardStart = original.indexOf('function scanActionCard(target) {');
  const actionCardEnd = original.indexOf('function scanAssistantRender(', actionCardStart);
  const actionCardGuardCall = 'applyCardScrollGuard(marker);';
  const actionCardGuardAt = original.indexOf(actionCardGuardCall, actionCardStart);
  assert.ok(actionCardStart >= 0 && actionCardEnd > actionCardStart
    && actionCardGuardAt > actionCardStart && actionCardGuardAt < actionCardEnd,
    'expected action card scroll guard anchor was not found');
  const actionCardGuardMissing = original.slice(0, actionCardGuardAt)
    + original.slice(actionCardGuardAt + actionCardGuardCall.length);
  assert.throws(() => checkActionCard(actionCardGuardMissing));
  // 整段渲染面丢了自己的滚动区 ⇒ 必须判红（这条不能被 marker 卡纪律误伤）。
  const renderLosesScroll = original.replace(
    'max-height:calc(100vh - 32px)!important;overflow:auto!important}',
    'max-height:calc(100vh - 32px)!important}');
  assert.ok(renderLosesScroll !== original, 'expected assistant render scroll mutation anchor was not found');
  assert.throws(() => checkAssistantActions(renderLosesScroll));
  // 只留 `overflow:auto`、不补 `max-height` ⇒ 自动高度下滚不动，同样必须判红。
  const renderLosesHeightCap = original.replace(
    'max-height:calc(100vh - 32px)!important;overflow:auto!important}',
    'overflow:auto!important}');
  assert.ok(renderLosesHeightCap !== original,
    'expected assistant render height cap mutation anchor was not found');
  assert.throws(() => checkAssistantActions(renderLosesHeightCap));
  // 第二轮 正文注册信号三类判红：
  // 1) 缺读数：首帧不再现读台账，注册了的正文槽也报 0 ⇒ fixture 必须红。
  const signalMissingRead = original.replace('\t\trefreshChatBodySlots();', '\t\tstate.chatBodySlots = [];');
  assert.ok(signalMissingRead !== original, 'expected chat body signal read anchor was not found');
  assert.throws(() => checkAssistantRenderChatBodySignal(signalMissingRead));
  // 2) 恒真：空条目也被当成有注册 ⇒ 无注册 fixture 报非 0，必须红。
  const signalAlwaysOn = original.replace(
    'if (entries !== null && entries !== undefined && entries.length > 0) registered.push(name);',
    'registered.push(name);');
  assert.ok(signalAlwaysOn !== original, 'expected chat body signal always-on anchor was not found');
  assert.throws(() => checkAssistantRenderChatBodySignal(signalAlwaysOn));
  // 3) 被绕过：计数不看清单、直接给常量 ⇒ 无注册 fixture 报 1，必须红。
  const signalBypassed = original.replace(
    'chatBodySlotCount: chatBodySlotNames.length,', 'chatBodySlotCount: 1,');
  assert.ok(signalBypassed !== original, 'expected chat body signal bypass anchor was not found');
  assert.throws(() => checkAssistantRenderChatBodySignal(signalBypassed));
  const noRetry = original.replace('dock.opened = openSessionOnce(dock.sessionId);', 'dock.opened = true;');
  assert.ok(noRetry !== original, 'expected dock retry mutation anchor was not found');
  assert.throws(() => checkDock(noRetry));
  const withoutMainEntry = original.replace('RESERVED_MAIN_KEYS.has(id) || !mainKeys.has(id)', 'RESERVED_MAIN_KEYS.has(id)');
  assert.ok(withoutMainEntry !== original, 'expected main panel registration mutation anchor was not found');
  assert.throws(() => checkMainPanel(withoutMainEntry));
  // 会话头 ready 不再看真实头 ⇒ fixture 必须红。
  const headerNoProbe = original.replace(
    'const present = headerUtilitiesPresent(header.sessionId);',
    'const present = true;');
  assert.ok(headerNoProbe !== original, 'expected session header probe mutation anchor was not found');
  assert.throws(() => checkSessionHeader(headerNoProbe));
  // ROOT 浮层：ready 不再看真实菜单锚点 ⇒ fixture 必须红。
  const overlayNoProbe = original.replace(
    'const live = overlayMenuPresent() && overlayMenuActive(ctx);',
    'const live = true;');
  assert.ok(overlayNoProbe !== original, 'expected shell overlay probe mutation anchor was not found');
  assert.throws(() => checkShellOverlay(overlayNoProbe));
  // 没上屏过就判结束 ⇒ 宽限语义被破坏，fixture 必须红。
  const overlayNoShown = original.replace('overlay.shown = true;', 'overlay.shown = overlay.shown;');
  assert.ok(overlayNoShown !== original, 'expected shell overlay shown mutation anchor was not found');
  assert.throws(() => checkShellOverlay(overlayNoShown));
  // ArkUI 菜单投影：改成打开 Web 菜单、或不再等原版效果 ⇒ fixture 必须红。
  const menuOpens = original.replace(
    'resolution = menus.resolve(target);',
    'menus.open(target, { x: 0, y: 0 }); resolution = undefined;');
  assert.ok(menuOpens !== original, 'expected native menu resolve mutation anchor was not found');
  assert.throws(() => checkNativeMenu(menuOpens));
  const menuNoGrace = original.replace('if (menu.overlayShown === true) return;', 'if (menu.overlayShown === true) finish();');
  assert.ok(menuNoGrace !== original, 'expected native menu grace mutation anchor was not found');
  assert.throws(() => checkNativeMenu(menuNoGrace));
  const menuNoLeafGuard = original.replace(
    'if (row === undefined || row.disabled === true || row.hasChildren === true) return false;',
    'if (row === undefined) return false;');
  assert.ok(menuNoLeafGuard !== original, 'expected native menu leaf guard mutation anchor was not found');
  assert.throws(() => checkNativeMenu(menuNoLeafGuard));
  // 显式 null 被当成"没写目标" ⇒ 非法目标 fixture 必须红。
  const nullFallsBack = original.replace('if (raw === undefined) {', 'if (raw === undefined || raw === null) {');
  assert.ok(nullFallsBack !== original, 'expected menu target absence mutation anchor was not found');
  assert.throws(() => checkInvalidMenuTarget(nullFallsBack));
  // 活动弹层只比 id、不认 kind ⇒ 同 id 异 kind 的 fixture 必须红。
  const popupIgnoresKind = original.replace(
    'if (!isRecord(target) || target.kind !== expected.kind) return false;',
    'if (!isRecord(target)) return false;');
  assert.ok(popupIgnoresKind !== original, 'expected menu popup kind mutation anchor was not found');
  assert.throws(() => checkShellOverlayCapturedTargets(popupIgnoresKind));
  // 侧栏行也去嵌入会话 ⇒ 不导航的 fixture 必须红。
  const sidebarAdopts = original.replace(
    'if (target.kind === OVERLAY_MENU_KIND) {\n\t\t\t\tif (!menu.opened)',
    'if (target !== null) {\n\t\t\t\tif (!menu.opened)');
  assert.ok(sidebarAdopts !== original, 'expected native menu adoption mutation anchor was not found');
  assert.throws(() => checkNativeMenuCapturedTargets(sidebarAdopts));
  // danger 不再透出 ⇒ 投影 fixture 必须红。
  const dangerDropped = original.replace('danger: view.danger === true,', 'danger: false,');
  assert.ok(dangerDropped !== original, 'expected menu danger mutation anchor was not found');
  assert.throws(() => checkNativeMenu(dangerDropped));
  // 命令菜单：不按 pinned group 顺序、提前关闭、绕过确认门、候选 parameter 错、禁行可选 ⇒ 红。
  const commandOrder = original.replace(
    'const ordered = orderCommandOptions(popupState.options);',
    'const ordered = Array.isArray(popupState.options) ? popupState.options : [];');
  assert.ok(commandOrder !== original, 'expected command option order mutation anchor was not found');
  assert.throws(() => checkCommandMenu(commandOrder));
  const commandClosesEarly = original.replace(
    'if (closeRequested !== true && !popupOpen && !menuOpen && commandMenu.opened === true) {',
    'if (closeRequested !== true && !menuOpen && commandMenu.opened === true) {');
  assert.ok(commandClosesEarly !== original, 'expected command close mutation anchor was not found');
  assert.throws(() => checkCommandMenu(commandClosesEarly));
  const commandBypassesGate = original.replace(
    'if (popupState.acknowledged !== true) return false;',
    'if (false) return false;');
  assert.ok(commandBypassesGate !== original, 'expected command confirmation mutation anchor was not found');
  assert.throws(() => checkCommandMenu(commandBypassesGate));
  const commandBadPick = original.replace(
    'controller.pick(row.source, row.index);',
    'controller.pick(row.id, row.index);');
  assert.ok(commandBadPick !== original, 'expected command pick mutation anchor was not found');
  assert.throws(() => checkCommandMenu(commandBadPick));
  const commandSelectsDisabled = original.replace(
    'if (row === undefined || row.disabled === true) return false;',
    'if (row === undefined) return false;');
  assert.ok(commandSelectsDisabled !== original, 'expected command row guard mutation anchor was not found');
  assert.throws(() => checkCommandMenu(commandSelectsDisabled));
  const commandWrongSession = original.replace(
    'adopted = openSessionOnce(commandMenu.sessionId) === true;',
    "adopted = openSessionOnce('active-session') === true;");
  assert.ok(commandWrongSession !== original, 'expected command session mutation anchor was not found');
  assert.throws(() => checkCommandMenu(commandWrongSession));
  // 采纳被拒也当成"已采纳" ⇒ 会提前绑定未上屏 scope，迟到采纳 fixture 必须红。
  const commandSkipsAdoptionRetry = original.replace(
    'adopted = openSessionOnce(commandMenu.sessionId) === true;',
    'adopted = openSessionOnce(commandMenu.sessionId) === true || true;');
  assert.ok(commandSkipsAdoptionRetry !== original, 'expected command adoption retry mutation anchor was not found');
  assert.throws(() => checkCommandMenuLateAdoption(commandSkipsAdoptionRetry));
  const commandWrongGateLabel = original.replace(
    "row('gate:ack', label('acknowledgeLabel'), false, popupState.acknowledged === true),",
    "row('gate:ack', label('confirmLabel'), false, popupState.acknowledged === true),");
  assert.ok(commandWrongGateLabel !== original, 'expected command gate label mutation anchor was not found');
  assert.throws(() => checkCommandMenu(commandWrongGateLabel));
  // 授权 pick 不再开宽限 ⇒ 直接效果被当场判死，fixture 必须红。
  const commandNoGrace = original.replace(
    'commandMenu.effectUntil = Date.now() + MENU_SELECT_GRACE_MS;',
    'commandMenu.effectUntil = 0;');
  assert.ok(commandNoGrace !== original, 'expected command direct effect grace mutation anchor was not found');
  assert.throws(() => checkCommandMenuDirectEffect(commandNoGrace));
  // /file 钩子：重复放行、非 file 也授权、抛错残留、退场不摘、快照不报 ⇒ fixture 必须红。
  const fileTwice = original.replace(
    '\t\t\tif (filePickArmed !== true || commandMenu.closeRequested === true) return false;\n\t\t\tfilePickArmed = false;',
    '\t\t\tif (filePickArmed !== true || commandMenu.closeRequested === true) return false;');
  assert.ok(fileTwice !== original, 'expected /file single-use mutation anchor was not found');
  assert.throws(() => checkCommandMenuFilePick(fileTwice));
  const fileAllRows = original.replace(
    "const filePick = row.name === 'file';",
    'const filePick = true;');
  assert.ok(fileAllRows !== original, 'expected /file candidate mutation anchor was not found');
  assert.throws(() => checkCommandMenuFilePick(fileAllRows));
  const fileStale = original.replace('\t\tif (filePick) filePickArmed = false;', '');
  assert.ok(fileStale !== original, 'expected /file finally mutation anchor was not found');
  assert.throws(() => checkCommandMenuFilePick(fileStale));
  const fileLeaks = original.replace(
    'if (globalThis[FILE_PICK_GLOBAL] === filePickHook) delete globalThis[FILE_PICK_GLOBAL];',
    'if (globalThis[FILE_PICK_GLOBAL] !== filePickHook) delete globalThis[FILE_PICK_GLOBAL];');
  assert.ok(fileLeaks !== original, 'expected /file hook removal mutation anchor was not found');
  assert.throws(() => checkCommandMenuFilePick(fileLeaks));
  const fileNoSignal = original.replace(
    '\t\tattachmentRequested: commandMenu.attachmentRequested === true,',
    '\t\tattachmentRequested: false,');
  assert.ok(fileNoSignal !== original, 'expected /file snapshot mutation anchor was not found');
  assert.throws(() => checkCommandMenuFilePick(fileNoSignal));
  const inputTriggerNoRevision = original.replace(
    'revision < inputTriggerMenu.revision) return false;',
    'false) return false;');
  assert.ok(inputTriggerNoRevision !== original, 'expected input-trigger revision guard mutation anchor was not found');
  assert.throws(() => checkInputTriggerMenu(inputTriggerNoRevision));
  const inputTriggerAcceptsMismatchedSpan = original.replace(
    'request.span.start === hit.span.start &&\n\t\trequest.span.end === hit.span.end;',
    'true;');
  assert.ok(inputTriggerAcceptsMismatchedSpan !== original, 'expected input-trigger span equality mutation anchor was not found');
  assert.throws(() => checkInputTriggerMenu(inputTriggerAcceptsMismatchedSpan));
  const inputTriggerSkipsAdoption = original.replace(
    'adopted = openSessionOnce(inputTriggerMenu.sessionId) === true;',
    'adopted = true;');
  assert.ok(inputTriggerSkipsAdoption !== original, 'expected input-trigger adoption gate mutation anchor was not found');
  assert.throws(() => checkInputTriggerLateAdoption(inputTriggerSkipsAdoption));
  const inputTriggerWrongSession = original.replace(
    'adopted = openSessionOnce(inputTriggerMenu.sessionId) === true;',
    "adopted = openSessionOnce('other-session') === true;");
  assert.ok(inputTriggerWrongSession !== original, 'expected input-trigger exact-session mutation anchor was not found');
  assert.throws(() => checkInputTriggerLateAdoption(inputTriggerWrongSession));
  const inputTriggerNoTimeoutError = original.replaceAll(
    "fail('input-trigger-session-not-ready');",
    'return;');
  assert.ok(inputTriggerNoTimeoutError !== original, 'expected input-trigger timeout error mutation anchor was not found');
  assert.throws(() => checkInputTriggerLateAdoption(inputTriggerNoTimeoutError));
  const inputTriggerOldStartupOrder = nativeSurface.replace(
    'if (!this.alive || !this.readyDoc || snapshot.sessionId !== this.sessionId) { return; }',
    'if (!this.alive || !this.readyDoc || snapshot.sessionId !== this.sessionId ||\n' +
      '      snapshot.inputTriggerRevision !== this.inputTriggerRevision) { return; }');
  assert.ok(inputTriggerOldStartupOrder !== nativeSurface, 'expected input-trigger startup order mutation anchor was not found');
  assert.throws(() => checkInputTriggerSurfaceStartup(inputTriggerOldStartupOrder));
  const inputTriggerAppliesLateRows = nativeSurface.replace(
    'if (!snapshot.ready || snapshot.inputTriggerRevision !== this.inputTriggerRevision) { return; }',
    'if (!snapshot.ready) { return; }');
  assert.ok(inputTriggerAppliesLateRows !== nativeSurface, 'expected input-trigger late revision guard mutation anchor was not found');
  assert.throws(() => checkInputTriggerSurfaceStartup(inputTriggerAppliesLateRows));
  const inputOverlayProxyUnscoped = nativeSurface.replace(
    'methodList: this.inputOverlayMode() ? INPUT_OVERLAY_PROXY_METHODS : [], controller: this.controller',
    'methodList: INPUT_OVERLAY_PROXY_METHODS, controller: this.controller');
  assert.ok(inputOverlayProxyUnscoped !== nativeSurface, 'expected input-overlay proxy scope mutation anchor was not found');
  assert.throws(() => checkInputOverlayProxyScope(inputOverlayProxyUnscoped));
  const inputOverlayCaptureUnscoped = nativeSurface.replace(
    'if (!this.proxyInputOverlayCallerAllowed()) { return \'\'; }',
    'if (false) { return \'\'; }');
  assert.ok(inputOverlayCaptureUnscoped !== nativeSurface, 'expected input-overlay caller guard mutation anchor was not found');
  assert.throws(() => checkInputOverlayProxyMethods(inputOverlayCaptureUnscoped));
  const inputOverlayNoRevision = nativeSurface.replace(
    'this.inputOverlayCaptureRevision !== this.revision || this.inputOverlayCaptureEpoch !== this.documentEpoch ||',
    'false || this.inputOverlayCaptureEpoch !== this.documentEpoch ||');
  assert.ok(inputOverlayNoRevision !== nativeSurface, 'expected input-overlay revision guard mutation anchor was not found');
  assert.throws(() => checkInputOverlayProxyMethods(inputOverlayNoRevision));
  const inputOverlayModeNotAllowed = nativeSurface.replace(
    '  if (value === DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY) {\n' +
      '    return DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY;\n' +
      '  }\n', '');
  assert.ok(inputOverlayModeNotAllowed !== nativeSurface, 'expected input-overlay mode allowlist mutation anchor was not found');
  assert.throws(() => checkInputOverlayProxyScope(inputOverlayModeNotAllowed));
  const inputOverlayBroadProxyObject = nativeSurface.replace(
    '.javaScriptProxy({ object: this.inputOverlayBridge, name:',
    '.javaScriptProxy({ object: this, name:');
  assert.ok(inputOverlayBroadProxyObject !== nativeSurface, 'expected narrow input-overlay proxy object mutation anchor was not found');
  assert.throws(() => checkInputOverlayProxyScope(inputOverlayBroadProxyObject));
  const inputOverlaySnapshotDropsControls = nativeSurface.replace(
    'controls: Array.isArray(value.controls) ? value.controls.slice(0, 32) : [],', 'controls: [],');
  assert.ok(inputOverlaySnapshotDropsControls !== nativeSurface, 'expected input-overlay controls passthrough mutation anchor was not found');
  assert.throws(() => checkInputOverlaySnapshotScript(inputOverlaySnapshotDropsControls));
  const inputOverlaySnapshotDropsPortals = nativeSurface.replace(
    'portals: Array.isArray(value.portals) ? value.portals.slice(0, 32) : [],', 'portals: [],');
  assert.ok(inputOverlaySnapshotDropsPortals !== nativeSurface, 'expected input-overlay portals passthrough mutation anchor was not found');
  assert.throws(() => checkInputOverlaySnapshotScript(inputOverlaySnapshotDropsPortals));
  const inputOverlaySnapshotDropsLeft = nativeSurface.replace(
    'left: (function () {\n            const left = value.left;',
    'left: (function () {\n            return { width: 0, height: 0, controls: [] };\n            const left = value.left;');
  assert.ok(inputOverlaySnapshotDropsLeft !== nativeSurface,
    'expected input-overlay left-slot passthrough mutation anchor was not found');
  assert.throws(() => checkInputOverlaySnapshotScript(inputOverlaySnapshotDropsLeft));
  const inputOverlayLeftAnchorMiswired = nativeSurface.replace(
    "this.pushInputOverlaySideAnchor(this.inputOverlayLeftAnchor, 'setInputLeftAnchor');",
    "this.pushInputOverlaySideAnchor(this.inputOverlayLeftAnchor, 'setInputRightAnchor');");
  assert.ok(inputOverlayLeftAnchorMiswired !== nativeSurface,
    'expected input-overlay left-slot anchor wiring mutation anchor was not found');
  assert.throws(() => checkInputOverlaySideAnchors(inputOverlayLeftAnchorMiswired));
  const inputOverlayLeftAnchorUnguarded = nativeSurface.replace(
    "private pushInputOverlaySideAnchor(anchorJson: string, method: string): void {\n    if (!this.alive || !this.readyDoc || !this.inputOverlayMode()) { return; }",
    "private pushInputOverlaySideAnchor(anchorJson: string, method: string): void {");
  assert.ok(inputOverlayLeftAnchorUnguarded !== nativeSurface,
    'expected input-overlay side-anchor guard mutation anchor was not found');
  assert.throws(() => checkInputOverlaySideAnchors(inputOverlayLeftAnchorUnguarded));
  const paneInputOverlayNoRevision = conversationPane.replace(
    'this.inputOverlayNativeRevision !== this.inputOverlayCaptureRevision ||', 'false ||');
  assert.ok(paneInputOverlayNoRevision !== conversationPane, 'expected composer revision guard mutation anchor was not found');
  assert.throws(() => checkConversationInputOverlay(paneInputOverlayNoRevision));
  const paneInputOverlayAcceptsPreedit = conversationPane.replace(
    'this.composerArgumentPreedit || !!this.composer.controller.getPreviewText()?.value',
    'false || !!this.composer.controller.getPreviewText()?.value');
  assert.ok(paneInputOverlayAcceptsPreedit !== conversationPane, 'expected composer preedit guard mutation anchor was not found');
  assert.throws(() => checkConversationInputOverlay(paneInputOverlayAcceptsPreedit));
  const paneInputOverlayFalseSuccess = conversationPane.replace(
    'return this.replaceComposerRange(this.inputOverlayCaptureDraft.text, this.inputOverlayCaptureStart,\n' +
      '        this.inputOverlayCaptureEnd, text, true, false);',
    'this.replaceComposerRange(this.inputOverlayCaptureDraft.text, this.inputOverlayCaptureStart,\n' +
      '        this.inputOverlayCaptureEnd, text, true, false);\n      return true;');
  assert.ok(paneInputOverlayFalseSuccess !== conversationPane, 'expected composer insert result mutation anchor was not found');
  assert.throws(() => checkConversationInputOverlay(paneInputOverlayFalseSuccess));
  const paneInputOverlayReadsLiveBlurredCaret = conversationPane.replace(
    'let editorStart: number = this.inputOverlaySelectionStart;',
    'let editorStart: number = this.composer.controller.getCaretOffset();');
  assert.ok(paneInputOverlayReadsLiveBlurredCaret !== conversationPane,
    'expected pre-blur selection source mutation anchor was not found');
  assert.throws(() => checkConversationInputOverlay(paneInputOverlayReadsLiveBlurredCaret));
  const paneInputOverlayAllowsStaleSelectionGeneration = conversationPane
    .replace('this.inputOverlayNativeRevision !== this.inputOverlayCaptureRevision ||', 'false ||')
    .replace('this.inputOverlaySelectionRevision !== this.inputOverlayCaptureRevision ||', 'false ||')
    .replace("    this.inputOverlayCaptureJson = '';\n    const selection = this.composer.controller.getSelection();",
      '    const selection = this.composer.controller.getSelection();');
  assert.ok(paneInputOverlayAllowsStaleSelectionGeneration !== conversationPane,
    'expected stale selection generation mutation anchors were not found');
  assert.throws(() => checkConversationInputOverlay(paneInputOverlayAllowsStaleSelectionGeneration));
  // 右槽：令牌可重放 / 忽略待发附件 / 失败谎报成功 ⇒ 必须红。
  const paneInputRightReplayable = conversationPane.replace(
    '    const captured: string = this.inputRightCaptureJson;\n    this.inputRightCaptureJson = \'\';',
    '    const captured: string = this.inputRightCaptureJson;');
  assert.ok(paneInputRightReplayable !== conversationPane, 'expected right-slot one-shot mutation anchor was not found');
  assert.throws(() => checkConversationInputOverlay(paneInputRightReplayable));
  const paneInputRightIgnoresAttachments = conversationPane.replace(
    "    if (this.attachments.length > 0) { return 'attachments'; }\n" +
      "    if (this.composerDraft.references.length > 0) { return 'references'; }\n",
    '');
  assert.ok(paneInputRightIgnoresAttachments !== conversationPane,
    'expected right-slot attachment guard mutation anchor was not found');
  assert.throws(() => checkConversationInputOverlay(paneInputRightIgnoresAttachments));
  const paneInputRightFalseSuccess = conversationPane.replace(
    '    return this.onInputRightSubmit(text);',
    '    this.onInputRightSubmit(text);\n    return true;');
  assert.ok(paneInputRightFalseSuccess !== conversationPane,
    'expected right-slot submit result mutation anchor was not found');
  assert.throws(() => checkConversationInputOverlay(paneInputRightFalseSuccess));
  const surfaceInputRightStaleRevision = nativeSurface.replace(
    '      this.inputOverlayRightCaptureRevision !== this.revision ||', '      false ||');
  assert.ok(surfaceInputRightStaleRevision !== nativeSurface,
    'expected right-slot proxy revision guard mutation anchor was not found');
  assert.throws(() => checkInputOverlayProxyMethods(surfaceInputRightStaleRevision));
  const inputOverlayMountShowsStaleSession = conversationPane.replace(
    'if (snapshotSession.length === 0 || snapshotSession !== this.sessionId || this.pluginLaunchUrl.length === 0) {',
    'if (snapshotSession.length === 0 || this.pluginLaunchUrl.length === 0) {');
  assert.ok(inputOverlayMountShowsStaleSession !== conversationPane,
    'expected input-overlay session ownership gate mutation anchor was not found');
  assert.throws(() => checkInputOverlaySurfaceMount(inputOverlayMountShowsStaleSession));
  const inputOverlayMountBeforeHostReady = conversationPane.replace(
    'this.composerHydratingSession !== snapshotSession &&\n      this.snapshot?.loading === false)',
    'this.composerHydratingSession !== snapshotSession &&\n      true)');
  assert.ok(inputOverlayMountBeforeHostReady !== conversationPane,
    'expected input-overlay loading readiness gate mutation anchor was not found');
  assert.throws(() => checkInputOverlaySurfaceMount(inputOverlayMountBeforeHostReady));
  const inputOverlayMountBeforeHydration = conversationPane.replace(
    'this.composerHydratingSession !== snapshotSession &&', 'true &&');
  assert.ok(inputOverlayMountBeforeHydration !== conversationPane,
    'expected input-overlay hydration readiness gate mutation anchor was not found');
  assert.throws(() => checkInputOverlaySurfaceMount(inputOverlayMountBeforeHydration));
  const inputOverlayRecoveryAfterReady = nativeSurface.replace(
    '!this.inputOverlayReadyOnce && !this.inputOverlayRecoveryUsed && !this.inputOverlayRecoveryPending &&',
    'true && !this.inputOverlayRecoveryUsed && !this.inputOverlayRecoveryPending &&');
  assert.ok(inputOverlayRecoveryAfterReady !== nativeSurface,
    'expected post-ready input-overlay recovery guard mutation anchor was not found');
  assert.throws(() => checkInputOverlayTimeoutRecovery(inputOverlayRecoveryAfterReady));
  const inputOverlayRecoveryUnlimited = nativeSurface.replace(
    '!this.inputOverlayReadyOnce && !this.inputOverlayRecoveryUsed && !this.inputOverlayRecoveryPending &&',
    '!this.inputOverlayReadyOnce && true && !this.inputOverlayRecoveryPending &&');
  assert.ok(inputOverlayRecoveryUnlimited !== nativeSurface,
    'expected bounded input-overlay retry count guard mutation anchor was not found');
  assert.throws(() => checkInputOverlayTimeoutRecovery(inputOverlayRecoveryUnlimited));
  // 侧栏行内投影：错值也认、或唯一性不再校验 ⇒ fixture 必须红。
  const rowIgnoresTarget = original.replace(
    "if (readHeroOptionsAttr(marker, SIDEBAR_SESSION_ROW_ATTR) !== sessionId) {",
    "if (readHeroOptionsAttr(marker, SIDEBAR_SESSION_ROW_ATTR) === null) {");
  assert.ok(rowIgnoresTarget !== original, 'expected row projection target mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRow(rowIgnoresTarget));
  const rowIgnoresAmbiguity = original.replace(
    "\tif (list.length > 1) return { ready: false, error: 'sidebar-session-row-ambiguous' };\n", '');
  assert.ok(rowIgnoresAmbiguity !== original, 'expected row projection ambiguity mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRow(rowIgnoresAmbiguity));
  // 行内投影宿主没内容也接命中、或没量到高度也露出 ⇒ ArkUI 半边必须红。
  const rowAlwaysCaptures = nativeSurface.replace(
    '    return this.bodyReady ? HitTestMode.Default : HitTestMode.None;\n  }\n\n  private overlayResponseRegion()',
    '    return HitTestMode.Default;\n  }\n\n  private overlayResponseRegion()');
  assert.ok(rowAlwaysCaptures !== nativeSurface, 'expected row projection hit-test mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowAlwaysCaptures));
  const rowEmptyCardBlocks = nativeSurface.replace(
    '.enabled(this.rowProjectionMode() ? this.surfaceState !== STATE_FAILED : true)',
    '.enabled(this.rowProjectionMode() ? this.bodyReady : true)');
  assert.ok(rowEmptyCardBlocks !== nativeSurface, 'expected row projection enabled mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowEmptyCardBlocks));
  const rowStealsFocus = nativeSurface.replace(
    'if (this.rowProjectionMode()) { return false; }',
    'if (this.rowProjectionMode()) { return this.bodyReady; }');
  assert.ok(rowStealsFocus !== nativeSurface, 'expected row projection focus mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowStealsFocus));
  const rowReadyWithoutHeight = nativeSurface.replace(
    'this.bodyReady = next > 0;', 'this.bodyReady = exact && snapshot.ready;');
  assert.ok(rowReadyWithoutHeight !== nativeSurface, 'expected row projection height gate mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowReadyWithoutHeight));
  const rowStatusCard = nativeSurface.replace(
    '!this.inlineActionMenuMode() && !this.rowProjectionMode() && !this.sidebarFooterMode()) { this.statusOverlay() }',
    '!this.inlineActionMenuMode() && !this.sidebarFooterMode()) { this.statusOverlay() }');
  assert.ok(rowStatusCard !== nativeSurface, 'expected row projection status card mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowStatusCard));
  // 卡内命中区被换成输入浮层的零面积表 ⇒ 卡内控件点不到，必须红。
  const rowReusesInputRegions = nativeSurface.replace(
    '    if (this.inputOverlayMode()) {\n      if (this.inputOverlayRegions.length === 0) {',
    '    if (this.inputOverlayMode() || this.rowProjectionMode()) {\n      if (this.inputOverlayRegions.length === 0) {');
  assert.ok(rowReusesInputRegions !== nativeSurface, 'expected row projection region mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowReusesInputRegions));

  // cordis 定向：退成"目录第一条"、或等待态被抹平、或原生不续期，都必须红。
  const cordisFallsBack = original.replace(
    'return rows.filter((row) => row.module === wantModule)',
    'return rows');
  assert.ok(cordisFallsBack !== original, 'expected cordis catalog filter mutation anchor was not found');
  assert.throws(() => checkCordisPanelTarget(cordisFallsBack, nativeSurface));
  const cordisNoPending = original.replace("\t} else if (panel.cordis.length > 0) {", '\t} else if (false) {');
  assert.ok(cordisNoPending !== original, 'expected cordis pending mutation anchor was not found');
  assert.throws(() => checkCordisPanelTarget(cordisNoPending, nativeSurface));
  const cordisInjectedEverywhere = nativeSurface.replace(
    "hostMode === DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL &&\n      this.cordisPlugin.trim().length > 0 ?",
    "this.cordisPlugin.trim().length > 0 ?");
  assert.ok(cordisInjectedEverywhere !== nativeSurface,
    'expected cordis injection mutation anchor was not found');
  assert.throws(() => checkCordisPanelTarget(original, cordisInjectedEverywhere));
  const cordisNoDeadline = nativeSurface.replace(
    '      this.bridgeDeadline = Date.now() + this.navigationTimeout();\n      return;',
    '      return;');
  assert.ok(cordisNoDeadline !== nativeSurface, 'expected cordis deadline mutation anchor was not found');
  assert.throws(() => checkCordisPanelTarget(original, cordisNoDeadline));
  const cordisNoTimestampReload = nativeSurface.replace(
    'private cordisChanged(): void {\n    this.restart();\n  }',
    'private cordisChanged(): void {\n    this.stop();\n  }');
  assert.ok(cordisNoTimestampReload !== nativeSurface,
    'expected cordis watch mutation anchor was not found');
  assert.throws(() => checkCordisPanelTarget(original, cordisNoTimestampReload));

  // 插件面新开窗：放行任意协议、或不显式关掉子窗、或退回丢弃新窗，都必须红。
  const windowOpenAnyScheme = nativeSurface.replace(
    "if (!lower.startsWith('http://') && !lower.startsWith('https://')) { return; }", '');
  assert.ok(windowOpenAnyScheme !== nativeSurface, 'expected window-open scheme mutation anchor was not found');
  assert.throws(() => checkSurfaceWindowOpen(windowOpenAnyScheme));
  const windowOpenNoReject = nativeSurface.replace('event.handler.setWebController(null);', '');
  assert.ok(windowOpenNoReject !== nativeSurface, 'expected window-open reject mutation anchor was not found');
  assert.throws(() => checkSurfaceWindowOpen(windowOpenNoReject));
  const windowOpenDropped = nativeSurface.replace('.multiWindowAccess(true)', '.multiWindowAccess(false)');
  assert.ok(windowOpenDropped !== nativeSurface, 'expected window-open drop mutation anchor was not found');
  assert.throws(() => checkSurfaceWindowOpen(windowOpenDropped));

  // 插件清单重载：就绪前也重载、去掉防抖、卸载不清计时器，都必须红。
  const epochNoReadyGate = nativeSurface.replace(
    '    if (!this.alive || !this.readyDoc) { return; }\n    if (this.pluginReloadTimer !== -1)',
    '    if (!this.alive) { return; }\n    if (this.pluginReloadTimer !== -1)');
  assert.ok(epochNoReadyGate !== nativeSurface, 'expected plugin epoch ready-gate mutation anchor was not found');
  assert.throws(() => checkPluginEpochReload(epochNoReadyGate));
  const epochNoDebounce = nativeSurface.replace(
    'this.pluginReloadTimer = setTimeout((): void => {', 'const run = ((): void => {');
  assert.ok(epochNoDebounce !== nativeSurface, 'expected plugin epoch debounce mutation anchor was not found');
  assert.throws(() => checkPluginEpochReload(epochNoDebounce));
  const epochKeepsTimer = nativeSurface.replace(
    'if (this.pluginReloadTimer !== -1) {\n      clearTimeout(this.pluginReloadTimer);\n' +
    '      this.pluginReloadTimer = -1;\n    }', '');
  assert.ok(epochKeepsTimer !== nativeSurface, 'expected plugin epoch cleanup mutation anchor was not found');
  assert.throws(() => checkPluginEpochReload(epochKeepsTimer));
  // 投影卡回到 incognito ⇒ 公告每挂一次重弹，行骨架拿不到，必须红。
  const rowIncognito = nativeSurface.replace(
    'incognitoMode: !(this.inputOverlayMode() || this.rowProjectionMode() ||',
    'incognitoMode: !(this.inputOverlayMode() ||');
  assert.ok(rowIncognito !== nativeSurface, 'expected row projection incognito mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowIncognito));
  // 卡内不再隐藏对话框 ⇒ 公告会吃满整张卡，必须红。
  const rowDialogVisible = original.replace(
    'SIDEBAR_SESSION_ROW_SCOPE + \' [role="dialog"],\'',
    'SIDEBAR_SESSION_ROW_SCOPE + \' [role="dialog"][data-card-dialog],\'');
  assert.ok(rowDialogVisible !== original, 'expected row projection dialog mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRow(rowDialogVisible));
  // 会话视图清理不再按登记身份归属 ⇒ 晚到的旧清理会清掉新登记，fixture 必须红。
  const staleCleanupClears = original.replace(
    'if (conversationViews.facts !== facts) return;',
    'if (false) return;');
  assert.ok(staleCleanupClears !== original, 'expected conversation views ownership mutation anchor was not found');
  assert.throws(() => checkConversationViews(staleCleanupClears));
  // 插件配置面：只按包名文字认详情、重复点开卡片、不标祖先链，fixture 都必须红。
  const configMatchesByNameOnly = original.replace(
    "\t\tif (details[i].getAttribute('data-plugin-detail') === bundle) return details[i];\n", '');
  assert.ok(configMatchesByNameOnly !== original, 'expected plugin config detail match mutation anchor was not found');
  assert.throws(() => checkPluginConfig(configMatchesByNameOnly));
  const configClicksEveryScan = original.replace(
    '} else if (!state.opened && openPluginConfigPackage(state.bundle)) {',
    '} else if (openPluginConfigPackage(state.bundle)) {');
  assert.ok(configClicksEveryScan !== original, 'expected plugin config click-once mutation anchor was not found');
  assert.throws(() => checkPluginConfig(configClicksEveryScan));
  const configNoAncestors = original.replace(
    "\t\tlet node = sections[i].parentElement;\n" +
    '\t\twhile (node !== null && node !== detail) {\n' +
    "\t\t\tif (node.getAttribute(PLUGIN_CONFIG_PATH_ATTR) !== bundle) node.setAttribute(PLUGIN_CONFIG_PATH_ATTR, bundle);\n" +
    '\t\t\tnode = node.parentElement;\n\t\t}\n', '');
  assert.ok(configNoAncestors !== original, 'expected plugin config ancestor mutation anchor was not found');
  assert.throws(() => checkPluginConfig(configNoAncestors));
  const configEmptyAsReady = nativeSurface.replace(
    "this.pluginConfigEmpty = snapshot.error === 'plugin-config-empty';",
    "this.pluginConfigEmpty = snapshot.ready && snapshot.error === 'plugin-config-empty';");
  assert.ok(configEmptyAsReady !== nativeSurface, 'expected plugin config empty mutation anchor was not found');
  assert.throws(() => checkPluginConfig(original, configEmptyAsReady));
  const configHidesWeb = nativeSurface.replace(
    "    if (this.inputOverlayMode() || this.assistantActionsMode() || this.optionsOverlayMode() ||\n" +
    '      this.sessionPanelMode() || this.pluginConfigMode()) {\n      return this.bodyReady ? 1 : 0;\n    }',
    "    if (this.inputOverlayMode() || this.assistantActionsMode() || this.optionsOverlayMode() ||\n" +
    '      this.sessionPanelMode()) {\n      return this.bodyReady ? 1 : 0;\n    }');
  assert.ok(configHidesWeb !== nativeSurface, 'expected plugin config opacity mutation anchor was not found');
  assert.throws(() => checkPluginConfig(original, configHidesWeb));
  const configNoBackButton = nativeSurface.replace(
    '      mode === DESKTOP_NATIVE_PLUGIN_MODE_PLUGIN_CONFIG ||\n', '');
  assert.ok(configNoBackButton !== nativeSurface, 'expected plugin config back mutation anchor was not found');
  assert.throws(() => checkPluginConfig(original, configNoBackButton));
  // 设置分区镜像：任一环被"顺手简化"都必须判红（目录来源 / 导航入口 / 选择态 / 冷启读回）。
  const mirrorNoModeReport = nativeSurface.replace(
    '    if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return; }\n    this.onSections(this.sections);',
    '    this.onSections(this.sections);');
  assert.ok(mirrorNoModeReport !== nativeSurface, 'expected settings mirror report guard mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface: mirrorNoModeReport, settingsPane, pluginSectionsModule, workspacePage }));
  const mirrorSelectAnyMode = nativeSurface.replace('api.mode!=="settings"', 'api.mode!=="settings-x"');
  assert.ok(mirrorSelectAnyMode !== nativeSurface, 'expected settings mirror select mode mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface: mirrorSelectAnyMode, settingsPane, pluginSectionsModule, workspacePage }));
  const mirrorNoNavRow = settingsPane.split(
    'ListItem() { this.desktopNavCell(PLUGIN_SECTION_ID_PREFIX + row.id, this.sections.length) }').join('');
  assert.ok(mirrorNoNavRow !== settingsPane, 'expected settings mirror navigation mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane: mirrorNoNavRow, pluginSectionsModule, workspacePage }));
  const mirrorNoRestore = workspacePage.replace('    this.restorePluginSettingsSections();\n', '');
  assert.ok(mirrorNoRestore !== workspacePage, 'expected settings mirror restore mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: mirrorNoRestore }));
  const mirrorNoPersist = workspacePage.replace(
    'saveDesktopPluginSections(context, key, this.pluginSectionsJson);', '');
  assert.ok(mirrorNoPersist !== workspacePage, 'expected settings mirror persist mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: mirrorNoPersist }));
  // 首次运行自举：挂载条件 / 唯一读取 / 超时兜底，任一缺失都判红。
  const bootstrapNoMount = workspacePage.replace(
    '      if (this.pluginCatalogBootstrapNeeded()) {\n        this.PluginCatalogBootstrap()\n      }\n', '');
  assert.ok(bootstrapNoMount !== workspacePage, 'expected bootstrap mount mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: bootstrapNoMount }));
  const bootstrapNoTimeout = workspacePage.replace(
    'setTimeout((): void => { this.pluginCatalogBootstrapDone = true; }, 25000);', '');
  assert.ok(bootstrapNoTimeout !== workspacePage, 'expected bootstrap timeout mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: bootstrapNoTimeout }));
  // 只收第一次报到（慢插件还没注册完）会把目录截断成半份：真机实测 3 个只拿到 2 个。
  const bootstrapFirstReportOnly = workspacePage.replace(
    'return this.settingsOpen || (this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone);',
    'return this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone &&\n      this.pluginSectionsJson.length === 0;');
  assert.ok(bootstrapFirstReportOnly !== workspacePage, 'expected bootstrap settle mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: bootstrapFirstReportOnly }));
  // 设置壳开着时不常驻目录面 ⇒ 插件启停后导航要关掉再开才刷新。
  const bootstrapNotLive = workspacePage.replace(
    'return this.settingsOpen || (this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone);',
    'return this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone;');
  assert.ok(bootstrapNotLive !== workspacePage, 'expected live catalog mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: bootstrapNotLive }));
  // 启动闸：拿掉放行闸 ⇒ 目录面和首帧抢线程（实测首屏 +0.5 秒）。
  const bootstrapUngated = workspacePage.replace(
    'return this.settingsOpen || (this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone);',
    'return this.settingsOpen || !this.pluginCatalogBootstrapDone;');
  assert.ok(bootstrapUngated !== workspacePage, 'expected bootstrap gate mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: bootstrapUngated }));
  // 冷启回到上次设置页：漏掉这一拍 ⇒ 冷启永远落回工作区。
  const startupSettingsNotConsumed = workspacePage.replace('      this.openStartupSettingsPage();\n', '');
  assert.ok(startupSettingsNotConsumed !== workspacePage, 'expected startup settings mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: startupSettingsNotConsumed }));
  const startupSettingsNotCaptured = workspacePage.replace(
    '        this.startupSettingsSection = page.settings ?? \'\';\n', '');
  assert.ok(startupSettingsNotCaptured !== workspacePage,
    'expected startup settings capture mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: startupSettingsNotCaptured }));
  // 显式目标（深链 / 快捷方式 / Web 交接）优先：拿掉这条守卫 ⇒ 设置页抢掉用户要打开的页面。
  const startupSettingsStealsDestination = workspacePage.replace(
    '    if (this.startupHadExplicitDestination) { return; }\n', '');
  assert.ok(startupSettingsStealsDestination !== workspacePage,
    'expected explicit destination guard mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: startupSettingsStealsDestination }));
  // 会话子窗也渲染账号引导 ⇒ 整窗被账号级加载态盖住（真机 8 秒时只有这层）。
  const sessionWindowShowsOnboarding = workspacePage.replace(
    '    if (!this.startupMainWindow) { return; }\n    const previous = this.accountOnboarding.visible;',
    '    const previous = this.accountOnboarding.visible;');
  assert.ok(sessionWindowShowsOnboarding !== workspacePage,
    'expected session window onboarding guard mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: sessionWindowShowsOnboarding }));
  // 冷启诊断页：退回「ready 同拍就开」⇒ 壳被启动收尾关掉，诊断页打不开。
  const diagnosticsIgnoresStartup = workspacePage.replace(
    '    if (!fromStartup) {\n      this.openSettings();\n      return;\n    }\n', '');
  assert.ok(diagnosticsIgnoresStartup !== workspacePage,
    'expected diagnostics startup settle mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: diagnosticsIgnoresStartup }));
  // 挂起目标丢掉了启动标记 ⇒ 冷启深链会被当成热路径，诊断页在启动收尾前开壳、随即被吃掉。
  const pendingLaunchLosesStartup = workspacePage.replace(
    '    this.dispatchDesktopLaunch(request, true);\n', '    this.dispatchDesktopLaunch(request);\n');
  assert.ok(pendingLaunchLosesStartup !== workspacePage,
    'expected pending startup dispatch mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: pendingLaunchLosesStartup }));
  // 诊断动作不打显式目标标记 ⇒ 设置页恢复会把用户要的诊断页抢掉。
  const diagnosticsNotExplicit = workspacePage.replace(
    '      this.startupHadExplicitDestination = true;\n      this.openDiagnosticsSurface(fromStartup);\n',
    '      this.openDiagnosticsSurface(fromStartup);\n');
  assert.ok(diagnosticsNotExplicit !== workspacePage,
    'expected diagnostics explicit destination mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: diagnosticsNotExplicit }));
  // 启动收尾把设置壳吃掉后不补开 ⇒ 新装后第一次冷启恢复失败（实测 1/6）。
  const restoreNeverReopens = workspacePage.replace(
    '      this.reopenStartupSettingsIfStolen(section, userCloseEpoch);\n', '');
  assert.ok(restoreNeverReopens !== workspacePage,
    'expected startup settings reopen mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: restoreNeverReopens }));
  // 用户关设置也计入补开 ⇒ 用户关掉的面板会被启动恢复强行弹回来。
  const reopenIgnoresUserClose = workspacePage.replace(
    '    if (byUser) { this.settingsUserCloseEpoch += 1; }\n', '');
  assert.ok(reopenIgnoresUserClose !== workspacePage,
    'expected user close epoch mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: reopenIgnoresUserClose }));
  const bootstrapNoSettleRearm = workspacePage.replace(
    '    this.armPluginBootstrapSettle();\n', '');
  assert.ok(bootstrapNoSettleRearm !== workspacePage, 'expected bootstrap settle rearm mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage: bootstrapNoSettleRearm }));
  // 冷启回读：第三方分区被固定映射表丢掉时会静默退回工作台（本轮修的就是这条）。
  const restoreDropsPluginSection = handoffModule.replace(
    'desktopWebSettingsSection(settings) || desktopPluginSectionId(settings).length > 0',
    'desktopWebSettingsSection(settings)');
  assert.ok(restoreDropsPluginSection !== handoffModule,
    'expected plugin section restore mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule, workspacePage,
      handoffModule: restoreDropsPluginSection }));
  const panePrivatePrefix = settingsPane.replace(
    'return desktopPluginSectionId(sectionId);',
    "const prefix: string = 'plugin-section:';\n    return sectionId.indexOf(prefix) === 0 ? sectionId.substring(prefix.length) : '';");
  assert.ok(panePrivatePrefix !== settingsPane, 'expected pane prefix mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane: panePrivatePrefix, pluginSectionsModule, workspacePage }));
  // 停用正在看的第三方分区：不回退 ⇒ 导航选中项停在已不存在的 id 上。
  const paneNoSectionFallback = settingsPane.replace(
    "    this.onSelectSection('settings.native-plugin-interfaces');\n", '');
  assert.ok(paneNoSectionFallback !== settingsPane, 'expected section fallback mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane: paneNoSectionFallback, pluginSectionsModule, workspacePage }));
  const paneFallbackBeforeCatalog = settingsPane.replace(
    '    const rows: PluginSectionRow[] = this.pluginSectionRows();\n    if (rows.length === 0) { return; }',
    '    const rows: PluginSectionRow[] = this.pluginSectionRows();');
  assert.ok(paneFallbackBeforeCatalog !== settingsPane,
    'expected catalog guard mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane: paneFallbackBeforeCatalog, pluginSectionsModule, workspacePage }));
  // 设置壳里的原版面重新变成写者 ⇒ 半份目录可能把完整目录覆盖掉（真机丢过「费用」）。
  const paneWritesCatalog = settingsPane.replace(
    '      presetSection: this.pluginSectionIdOf(this.section),',
    '      presetSection: this.pluginSectionIdOf(this.section),\n      onSections: (rows: DesktopNativePluginSection[]): void => { },');
  assert.ok(paneWritesCatalog !== settingsPane, 'expected pane catalog writer mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane: paneWritesCatalog, pluginSectionsModule, workspacePage }));
  const mirrorNoVersion = pluginSectionsModule.replace("const PLUGIN_SECTIONS_VERSION: string = 'v2|';", '');
  assert.ok(mirrorNoVersion !== pluginSectionsModule, 'expected mirror version mutation anchor was not found');
  assert.throws(() => checkSettingsSectionMirror(
    { nativeSurface, settingsPane, pluginSectionsModule: mirrorNoVersion, workspacePage }));
  // 节点族（wave4）：删一条 mode / 改 kind 匹配 / ArkUI 缺常量 / 白名单少一类，逐一判红。
  const nodeModeDropped = original.replace("const MODE_COMMAND_VIEW = 'command-view';",
    "const MODE_COMMAND_VIEW = 'command-legacy';");
  assert.ok(nodeModeDropped !== original, 'expected node-family mode drop anchor was not found');
  assert.throws(() => checkConversationNodeSurface(nodeModeDropped));

  const nodeKindMatchBroken = original.replace("kind: 'command-view', dom: 'command'",
    "kind: 'command-view', dom: 'command-view'");
  assert.ok(nodeKindMatchBroken !== original, 'expected node-family kind match mutation anchor was not found');
  assert.throws(() => checkConversationNodeSurface(nodeKindMatchBroken));

  const surfaceNodeModeDropped = nativeSurface.replace(
    "export const DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW: string = 'command-view';", '');
  assert.ok(surfaceNodeModeDropped !== nativeSurface, 'expected ArkUI node-family mode drop anchor was not found');
  assert.throws(() => checkConversationNodeSurface(original, surfaceNodeModeDropped));

  const surfaceKindWhitelistDropped = nativeSurface.replace(
    "'assistant-step', 'command-view', 'tool-node', 'user-node', 'trajectory-node'",
    "'assistant-step', 'tool-node', 'user-node', 'trajectory-node'");
  assert.ok(surfaceKindWhitelistDropped !== nativeSurface, 'expected ArkUI kind whitelist mutation anchor was not found');
  assert.throws(() => checkConversationNodeSurface(original, surfaceKindWhitelistDropped));

  mutants.forEach((source) => {
    assert.ok(source !== original, 'expected mutation anchor was not found');
    assert.throws(() => check(source));
  });}
/**
 * 第三方原版设置分区：目录从插件面来、经宿主持久化、由设置壳镜像成导航条目。
 *
 * 这条链每一段都可能被"看起来还能跑"的改动破坏：
 * · 去掉 `mode=settings` 守卫 ⇒ 右坞 / 会话视图的目录被当成设置分区塞进导航；
 * · 去掉 `api.mode!=="settings"` ⇒ 在别的形态里调 `select`，页面直接拒绝或选错分区；
 * · 去掉 origin 校验 ⇒ 跨源调用被拒（同源桥的既有约束）；
 * · 导航不画 `plugin-section:` 条目 ⇒ 目录到了也没入口（本轮修复的正是这个缺口）。
 */
function checkSettingsSectionMirror(input) {
  const surface = input.nativeSurface;
  assert.ok(surface.includes("@Prop @Watch('presetSectionChanged') presetSection: string = ''"),
    'presetSection prop with watcher is missing');
  assert.ok(surface.includes('private applyPresetSection(): void {'), 'applyPresetSection is missing');
  assert.ok(surface.includes('if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS || target.length === 0 || target === this.presetSectionSent) {'),
    'applyPresetSection mode/target guard is missing');
  assert.ok(surface.includes('if (!this.alive || !this.readyDoc || !this.controllerAttached || this.sections.length === 0) { return; }'),
    'applyPresetSection readiness guard is missing');
  assert.ok(surface.includes('if (!this.sections.some((row: DesktopNativePluginSection): boolean => row.id === target)) { return; }'),
    'applyPresetSection catalog guard is missing');
  assert.ok(surface.includes('if(window.location.origin!==${JSON.stringify(this.origin)})return false;'),
    'applyPresetSection origin guard is missing');
  assert.ok(surface.includes('api.mode!=="settings"'), 'applyPresetSection mode check is missing');
  assert.ok(surface.includes('return api.select(${JSON.stringify(target)})===true}'),
    'applyPresetSection must delegate to the page select()');
  assert.ok(surface.includes('if (this.mode !== DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS) { return; }\n    this.onSections(this.sections);'),
    'reportSettingsSections must only report in settings mode');
  assert.ok(surface.includes('this.applyPresetSection();\n  }\n\n  private presetSectionChanged'),
    'a new catalog must retry the pending preset section');
  assert.ok(surface.includes('this.presetSectionSent = \'\';\n    this.selected = \'\';'),
    'restart must clear the preset marker');

  const pane = input.settingsPane;
  assert.ok(pane.includes("@StorageProp('dshPluginSettingsSections') @Watch('onCatalogChanged') private pluginSectionsJson: string = '[]';"),
    'settings pane must read the mirrored catalog from AppStorage and react to changes');
  assert.ok(pane.includes('this.desktopNavCell(PLUGIN_SECTION_ID_PREFIX + row.id, this.sections.length)'),
    'settings navigation must render the third-party sections through the shared prefix');
  assert.equal((pane.match(/pluginSectionRows\(\)/g) ?? []).length >= 2, true,
    'both navigation shapes (rail and strip) must mirror the catalog');
  assert.ok(pane.includes('} else if (this.pluginSectionIdOf(this.section).length > 0) {'),
    'the shell must route plugin sections to the original surface');
  assert.ok(pane.includes('presetSection: this.pluginSectionIdOf(this.section),'),
    'the original surface must receive the selected section');
  // 目录只有一个写者（宿主侧那块静默收尾的目录面）：设置壳里的原版面只读不写，
  // 否则同一份 AppStorage 会被"刚打开、还没注册全"的页面用半份目录覆盖（真机丢过「费用」）。
  assert.ok(!pane.includes('onSections'),
    'the settings pane must not write the catalog: one settle-based surface owns it');
  assert.ok(pane.includes("import { PLUGIN_SECTION_ID_PREFIX, PLUGIN_SECTIONS_VERSION_PREFIX, desktopPluginSectionId }"),
    'the pane must share the section id prefix and version prefix instead of a private copy');
  assert.ok(pane.includes('this.pluginSectionsJson.indexOf(PLUGIN_SECTIONS_VERSION_PREFIX) !== 0'),
    'the mirror must reject values without the version prefix');
  assert.ok(pane.includes('private onCatalogChanged(): void {'),
    'the pane must react when a plugin section disappears from the catalog');
  assert.ok(pane.includes("    this.onSelectSection('settings.native-plugin-interfaces');"),
    'a vanished plugin section must fall back to the plugin interfaces page');
  assert.ok(pane.includes('    const rows: PluginSectionRow[] = this.pluginSectionRows();\n    if (rows.length === 0) { return; }'),
    'the fallback must not run before the catalog arrived');

  const module = input.pluginSectionsModule;
  assert.ok(module.includes("const PLUGIN_SECTIONS_STORE: string = 'dshm_desktop_plugin_nav_sections';"),
    'the catalog store name is missing');
  assert.ok(module.includes('readDesktopPluginSections(context: common.Context, origin: string): string'),
    'the catalog must be read per host origin');
  assert.ok(module.includes('value.length > PLUGIN_SECTIONS_MAX'), 'the catalog must stay bounded');
  assert.ok(module.includes("export const PLUGIN_SECTIONS_KEY: string = 'dshPluginSettingsSections';"),
    'the AppStorage key must be shared');
  assert.ok(module.includes('export function encodeDesktopPluginSections(rows: DesktopNativePluginSection[]): string {'),
    'the shared encoder is missing');
  assert.ok(module.includes("pairs.push(encodeURIComponent(row.id) + '=' + encodeURIComponent(row.label));"),
    'the mirror must stay ASCII (Preferences corrupts on control characters)');
  assert.ok(module.includes("const PLUGIN_SECTIONS_VERSION: string = 'v2|';"),
    'the mirror needs a version prefix so old values are dropped once');
  assert.ok(module.includes("export const PLUGIN_SECTION_ID_PREFIX: string = 'plugin-section:';"),
    'the settings section id prefix must be shared between the pane and the host');
  assert.ok(module.includes('export function desktopPluginSectionId(section: string): string {'),
    'the shared section id parser is missing');
  assert.ok(pane.includes('return desktopPluginSectionId(sectionId);'),
    'the pane must parse settings section ids through the shared parser');
  assert.ok(!pane.includes("const prefix: string = 'plugin-section:';"),
    'the pane must not keep a private copy of the section id prefix');
  // 冷启 / 深链接回读：只认固定映射表会把第三方分区静默丢掉，退回工作台。
  const handoff = input.handoffModule ?? handoffModule;
  assert.ok(handoff.includes("import { desktopPluginSectionId } from './DesktopPluginSections';"),
    'the host must parse restored settings sections through the shared parser');
  assert.ok(handoff.includes('desktopWebSettingsSection(settings) || desktopPluginSectionId(settings).length > 0'),
    'a restored plugin section must survive the last-page round trip');

  const page = input.workspacePage;
  assert.ok(page.includes("@StorageProp('dshPluginSettingsSections') @Watch('onPluginSectionsMirrored')"),
    'the page must watch the mirrored catalog');
  assert.ok(page.includes('this.restorePluginSettingsSections();'),
    'the page must restore the catalog for the current host');
  assert.ok(page.includes('private pluginSectionsHostKey(): string {'),
    'the catalog needs a stable ownership key even without an authenticated host');
  assert.ok(page.includes('if (this.selectionHost.length > 0) { return this.selectionHost; }'),
    'the ownership key must fall back to the selection host');
  assert.ok(page.includes('saveDesktopPluginSections(context, key, this.pluginSectionsJson);'),
    'the page must persist catalog changes');
  assert.ok(page.includes("AppStorage.setOrCreate<string>('dshPluginSettingsSections', value);"),
    'the workspace must be the only catalog writer');
  assert.ok(page.includes('private PluginCatalogBootstrap() {'),
    'the first-run bootstrap surface is missing');
  assert.ok(page.includes('if (this.pluginCatalogBootstrapNeeded()) {'),
    'the bootstrap surface must be conditional');
  assert.ok(page.includes('if (!this.ready || this.hostUrl.length === 0) { return false; }\n    return this.settingsOpen || (this.pluginCatalogBootstrapArmed && !this.pluginCatalogBootstrapDone);'),
    'the bootstrap must stay mounted until it settles and while settings is open');
  // 启动闸：目录面是第二个 Web 页面，和首帧抢线程会拖慢冷启（实测首屏 +0.5 秒）。
  assert.ok(page.includes('private armPluginCatalogBootstrap(): void {'),
    'the bootstrap needs a start gate so it cannot compete with the first paint');
  assert.ok(page.includes('    setTimeout((): void => { this.pluginCatalogBootstrapArmed = true; }, 800);'),
    'the start gate must release after the first frame settled');
  assert.ok(page.includes('      this.armPluginCatalogBootstrap();\n'),
    'the ready path must arm the bootstrap start gate');
  assert.ok(!page.includes('this.pluginSectionsJson.length === 0 &&\n      this.hostUrl.length > 0;'),
    'the bootstrap must not unmount on the first report (late plugins register later)');
  assert.ok(page.includes('private armPluginBootstrapSettle(): void {'),
    'the bootstrap needs a settle timer before it unmounts');
  assert.ok(page.includes('    this.armPluginBootstrapSettle();'),
    'every catalog report must push the settle timer back');
  assert.ok(page.includes('if (this.pluginBootstrapSettleTimer !== -1) { clearTimeout(this.pluginBootstrapSettleTimer); }'),
    'the settle timer must be replaced instead of stacked');
  assert.ok(page.includes('this.acceptBootstrapPluginSections(rows);'),
    'the bootstrap catalog must be accepted into the mirror');
  assert.ok(page.includes('setTimeout((): void => { this.pluginCatalogBootstrapDone = true; }, 25000);'),
    'the bootstrap needs a timeout so a dead page cannot stay mounted');
  // 冷启恢复：启动接管流程会先开工作区，设置页必须自己补一拍（原版 WebUI 刷新后仍在原分区）。
  assert.ok(page.includes("  private startupSettingsSection: string = '';"),
    'the startup settings section slot is missing');
  assert.ok(page.includes("        this.startupSettingsSection = page.settings ?? '';"),
    'the startup settings section must be captured when the last page is read');
  assert.ok(page.includes('      this.openStartupSettingsPage();\n'),
    'the ready path must consume the startup settings section');
  assert.ok(page.includes('private openStartupSettingsPage(): void {'),
    'the startup settings restore step is missing');
  assert.ok(page.includes('if (!this.pageActive || this.settingsOpen || this.switching || this.creating ||'),
    'the startup settings restore must not steal an explicit destination');
  assert.ok(page.includes("    this.startupSettingsSection = '';"),
    'the startup settings section must be consumed once');
  assert.ok(page.includes('      this.openSettingsAfterFrame(section);\n      this.reopenStartupSettingsIfStolen(section, userCloseEpoch);\n    }, 1200);'),
    'the startup settings restore must wait for the startup session selection to settle');
  // 显式目标（深链 / 快捷方式 / 卡片 / Web 交接）优先：设置页恢复不能抢。
  assert.ok(page.includes('private startupHadExplicitDestination: boolean = false;'),
    'the explicit-destination flag is missing');
  assert.ok(page.includes('    if (this.startupHadExplicitDestination) { return; }'),
    'the startup settings restore must yield to an explicit destination');
  // 账号引导是主窗的账号级流程：会话子窗不渲染也不占位（否则整窗被这层加载态盖住）。
  assert.ok(page.includes('    if (!this.startupMainWindow) { return; }\n    const previous = this.accountOnboarding.visible;'),
    'a session window must not render the account onboarding layer');
  assert.ok(page.includes('    if (returned !== undefined) { this.startupHadExplicitDestination = true; }'),
    'a web handoff destination must mark the launch as explicit');
  assert.ok(page.includes('      this.startupHadExplicitDestination = true;\n      this.newSession();'),
    'a new-session launch must mark the startup as explicit');
  assert.ok(page.includes('      this.startupHadExplicitDestination = true;\n      this.openDiagnosticsSurface(fromStartup);'),
    'an open-diagnostics launch must mark the startup as explicit');
  assert.ok(page.includes('    this.dispatchDesktopLaunch(request, true);'),
    'the pending startup launch must be dispatched as a startup destination');
  // 诊断页冷启：ready 同拍开壳会被启动收尾（账号引导）关掉，必须等落定后再开。
  assert.ok(page.includes('    if (!fromStartup) {\n      this.openSettings();\n      return;\n    }'),
    'a warm diagnostics launch must open settings without waiting');
  assert.ok(page.includes('      this.openSettingsDiagnostics(userCloseEpoch);\n    }, 1200);'),
    'a cold diagnostics launch must wait for the startup flow to settle');
  assert.ok(page.includes('  private publishDiagnosticsRoute(): void {'),
    'the diagnostics route must be republished before every open attempt');
  // 启动收尾把设置壳关掉时要补开一次；用户自己关的绝不能补开。
  assert.ok(page.includes('  private settingsUserCloseEpoch: number = 0;'),
    'the user close epoch is missing');
  assert.ok(page.includes('    if (byUser) { this.settingsUserCloseEpoch += 1; }'),
    'a user close must bump the close epoch');
  assert.ok(page.includes('      this.reopenStartupSettingsIfStolen(section, userCloseEpoch);'),
    'the startup settings restore must be reopened when the startup flow steals it');
}

console.log('Native plugin settings, right-dock, main panels, session header, shell overlay, native menu, command menu, sidebar-more, conversation views and assistant actions passed.');
