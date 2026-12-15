import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInContext, runInNewContext } from 'node:vm';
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
const conversationRegionSurface = readFileSync(
  new URL('../entry/src/main/ets/desktop/DesktopConversationRegionSurface.ets', import.meta.url), 'utf8');
const processPane = readFileSync(new URL('../entry/src/main/ets/desktop/DesktopProcessPane.ets', import.meta.url), 'utf8');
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
const slotContract = JSON.parse(readFileSync(
  new URL('../tools/lib/webui-slot-contract.json', import.meta.url), 'utf8'));
const desktopSurfaceTokensBase = JSON.parse(readFileSync(
  new URL('../entry/src/main/resources/base/element/desktop_surface_tokens.json', import.meta.url), 'utf8'));
const desktopSurfaceTokensDark = JSON.parse(readFileSync(
  new URL('../entry/src/main/resources/dark/element/desktop_surface_tokens.json', import.meta.url), 'utf8'));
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
  // 真实会话绑定夹具：stock ConversationContent 在 [data-conversation-content] 上写出会话 id。
  // 仅当夹具没有自己处理 [data-conversation-content]（负向/显式 DOM 场景）且未显式
  // 关闭 conversationBinding 时，才按注入会话提供唯一的真实正文根；绝不把注入 ID 本身当绑定。
  const baseQueryAll = fixture.querySelectorAll ?? (() => []);
  const explicitContentQuery = String(baseQueryAll).includes('data-conversation-content');
  const bindingSession = fixture.conversationBinding === false || explicitContentQuery ? '' :
    (fixture.globals && typeof fixture.globals.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ === 'string'
      ? fixture.globals.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ : '');
  let boundConversationRoot = null;
  if (bindingSession.length > 0) {
    const boundAttrs = new Map([
      ['data-conversation-content', ''],
      ['data-conversation-session', bindingSession],
      ['data-content-phase', 'active'],
    ]);
    const matchesBound = (selector) => {
      const text = String(selector).trim();
      if (text === '[data-conversation-content]') return true;
      const match = /^\[data-conversation-session="([^"]*)"\]$/.exec(text);
      return match !== null && boundAttrs.get('data-conversation-session') === match[1];
    };
    const root = {
      tagName: 'DIV',
      id: '',
      parentElement: null,
      parentNode: null,
      getAttribute: (name) => (boundAttrs.has(name) ? boundAttrs.get(name) : null),
      setAttribute: (name, value) => { boundAttrs.set(name, String(value)); },
      removeAttribute: (name) => { boundAttrs.delete(name); },
      hasAttribute: (name) => boundAttrs.has(name),
      matches: (selector) => matchesBound(selector),
      closest: (selector) => (matchesBound(selector) ? root : null),
      querySelectorAll: (selector) => {
        let list = [];
        try { list = baseQueryAll(selector); } catch (error) { list = []; }
        if (!Array.isArray(list)) return [];
        return list.filter((entry) => entry !== null && entry !== undefined && entry !== root
          && typeof entry.closest === 'function'
          && entry.closest('[data-conversation-content]') === root);
      },
      querySelector: (selector) => root.querySelectorAll(selector)[0] ?? null,
      classList: { add() {}, remove() {}, contains: () => false },
      getBoundingClientRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      style: { display: 'block', visibility: 'visible' },
    };
    boundConversationRoot = root;
    if (fixture.conversationRootRef !== null && typeof fixture.conversationRootRef === 'object') {
      fixture.conversationRootRef.root = root;
    }
  }
  const documentQueryAll = (selector) => {
    const explicit = baseQueryAll(selector);
    if (selector === '[data-conversation-content]' && boundConversationRoot !== null
      && (!Array.isArray(explicit) || explicit.length === 0)) return [boundConversationRoot];
    return explicit;
  };
  const readNodeStyle = (node, name) => {
    try {
      const style = node !== null && node !== undefined ? node.style : null;
      if (style === null || style === undefined) return '';
      if (typeof style[name] === 'string') return style[name];
      if (typeof style.getPropertyValue === 'function') return String(style.getPropertyValue(name) ?? '');
    } catch (error) { /* 假节点：视为空样式 */ }
    return '';
  };
  const sandbox = {
    __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode,
    getComputedStyle: (node) => ({
      display: readNodeStyle(node, 'display'),
      visibility: readNodeStyle(node, 'visibility'),
    }),
    __ModuleLoader__: { load: (item) => { apply = item.factory(() => react).apply; } },
    document: {
      documentElement: fixture.documentElement ?? node,
      head: fixture.documentHead ?? { appendChild() {}, removeChild() {} },
      body: fixture.documentBody ?? null,
      querySelector: fixture.querySelector ?? (() => null),
      querySelectorAll: documentQueryAll,
      createElement: () => ({ dataset: {} }),
      createRange: fixture.createRange,
      elementFromPoint: fixture.elementFromPoint,
      addEventListener() {},
      removeEventListener() {},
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

  // 第五轮接线：会话视图面同时是原生「原版助手渲染」入口的注册信号源。
  // 只有第三方槽位计入；空注册报 0，清单逐字透出，供 Workspace 的 onChatBodySlots 使用。
  // 严格隔离（原版真实浏览器回归）：第三方槽位注册只能是真实会话上下文里的信号，
  // 仅注入 __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__、没有真实会话绑定
  // （[data-conversation-content][data-conversation-session=...] 的实际正文 DOM
  // 与该会话的 live 视图登记）时必须报 0，错误会话 / 空会话同理。
  const makeConversationDom = (sessions = []) => {
    let roots = [];
    const selectorMatches = (node, selector) => {
      const text = String(selector).trim();
      if (text.length === 0 || /[:>+~]/.test(text)) return false;
      const clauses = [...text.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1].trim());
      if (clauses.length === 0) return false;
      let sawConversationAttr = false;
      for (const clause of clauses) {
        const equal = clause.indexOf('=');
        const name = (equal >= 0 ? clause.slice(0, equal) : clause).trim();
        if (!name.startsWith('data-conversation-') && name !== 'data-content-phase') return false;
        if (name.startsWith('data-conversation-')) sawConversationAttr = true;
        if (equal >= 0) {
          let value = clause.slice(equal + 1).trim();
          if ((value.startsWith('"') && value.endsWith('"'))
            || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
          if (node.getAttribute(name) !== value) return false;
        } else if (!node.hasAttribute(name)) return false;
      }
      return sawConversationAttr;
    };
    const makeRoot = (sessionId) => {
      const attrs = new Map([
        ['data-conversation-content', ''],
        ['data-content-phase', typeof sessionId === 'string' && sessionId.length > 0 ? 'active' : 'hero'],
      ]);
      if (typeof sessionId === 'string' && sessionId.length > 0) {
        attrs.set('data-conversation-session', sessionId);
      }
      const element = {
        tagName: 'DIV',
        getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
        setAttribute: (name, value) => { attrs.set(name, String(value)); },
        removeAttribute: (name) => { attrs.delete(name); },
        hasAttribute: (name) => attrs.has(name),
        matches: (selector) => selectorMatches(element, selector),
        closest: (selector) => (element.matches(selector) ? element : null),
        querySelectorAll: (selector) => queryAll(selector).filter((node) => node !== element),
        querySelector: (selector) => element.querySelectorAll(selector)[0] ?? null,
        classList: { add() {}, remove() {}, contains: () => false },
        getBoundingClientRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        style: {},
        parentElement: null,
      };
      return element;
    };
    const queryAll = (selector) => {
      if (typeof selector !== 'string' || selector.length === 0) return [];
      const out = [];
      for (const part of selector.split(',')) {
        for (const root of roots) {
          if (selectorMatches(root, part) && !out.includes(root)) out.push(root);
        }
      }
      return out;
    };
    const setBound = (nextSessions) => {
      roots = (Array.isArray(nextSessions) ? nextSessions : [nextSessions]).map(makeRoot);
      return roots;
    };
    setBound(sessions);
    return {
      get roots() { return roots; },
      setBound,
      querySelectorAll: queryAll,
      querySelector: (selector) => queryAll(selector)[0] ?? null,
    };
  };
  const signalBoot = (slotNames, options = {}) => {
    const registered = [...slotNames];
    const subscribers = new Map();
    const dom = makeConversationDom(options.bound ?? []);
    const injected = options.injected === undefined ? 'scope-a' : options.injected;
    const state = boot(source, 'conversation-views', {
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: injected,
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: () => 1,
        clearTimeout: () => {},
        innerWidth: 1200,
        innerHeight: 800,
      },
      ctx: {
        slots: {
          entriesOfSlot: (name) => registered.includes(name)
            ? [{ module: 'third-party-qa', options: {} }] : [],
          entries: (name) => registered.includes(name)
            ? [{ module: 'third-party-qa', options: {} }] : [],
          subscribe: (name, handler) => {
            if (typeof handler !== 'function') return () => {};
            if (!subscribers.has(name)) subscribers.set(name, new Set());
            subscribers.get(name).add(handler);
            return () => { subscribers.get(name)?.delete(handler); };
          },
        },
      },
      querySelectorAll: dom.querySelectorAll,
      querySelector: dom.querySelector,
      conversationBinding: false,
    });
    const hook = state.sandbox.__DSHM_NATIVE_CONVERSATION_VIEWS__;
    return {
      ...state,
      registered,
      dom,
      injected,
      // 真实会话的 React 视图登记（没有任何其它插件视图时同样会发生）。
      bind: () => {
        if (typeof hook === 'function') hook(injected, [], '', () => {});
      },
      registerSlot: (name) => {
        if (!registered.includes(name)) registered.push(name);
        for (const handler of [...(subscribers.get(name) ?? [])]) {
          try { handler(); } catch (error) { /* 单个订阅者异常不影响断言 */ }
        }
      },
    };
  };

  // 只有注入 ID、没有真实会话绑定（无正文 DOM / 无 live 视图登记）：必须为 0。
  const onlyInjected = signalBoot(['conversation.chat.flow']);
  assert.equal(onlyInjected.api.snapshot().chatBodySlotCount, 0,
    'an injected session id without a real session binding must not expose third-party body slots');
  assert.deepEqual(owned(onlyInjected.api.snapshot().chatBodySlotNames), []);
  onlyInjected.cleanups.forEach((stop) => stop());

  // 空注入会话：即使 DOM 里有正文也不得带出信号。
  const emptySession = signalBoot(['conversation.chat.flow'], { injected: '', bound: ['scope-a'] });
  assert.equal(emptySession.api.snapshot().chatBodySlotCount, 0,
    'an empty injected session must report 0 even when another conversation is mounted');
  emptySession.cleanups.forEach((stop) => stop());

  // 错误会话：注入 scope-a，真实绑定的是 scope-b（别的会话的 live 登记）：必须为 0。
  const wrongSession = signalBoot(['conversation.chat.flow'], { bound: ['scope-b'] });
  wrongSession.sandbox.__DSHM_NATIVE_CONVERSATION_VIEWS__('scope-b', [], '', () => {});
  assert.equal(wrongSession.api.snapshot().chatBodySlotCount, 0,
    'a wrong injected session must not leak the real bound conversation body slots');
  assert.deepEqual(owned(wrongSession.api.snapshot().chatBodySlotNames), []);
  wrongSession.cleanups.forEach((stop) => stop());

  // 绑定正确：真实正文 DOM + 该会话的 live 登记；无注册报 0，晚注册现读刷新。
  const signal = signalBoot([], { bound: ['scope-a'] });
  signal.bind();
  assert.equal(signal.api.snapshot().chatBodySlotCount, 0,
    'conversation-views must report 0 while no third-party body slot is registered');
  signal.registerSlot('conversation.chat.flow');
  assert.equal(signal.api.snapshot().chatBodySlotCount, 1,
    'late third-party body slot registration must refresh the signal on the real bound session');
  signal.registerSlot('conversation.images.content');
  assert.equal(signal.api.snapshot().chatBodySlotCount, 1,
    'the image factory without a third-party definition must not count');
  assert.deepEqual(owned(signal.api.snapshot().chatBodySlotNames), ['conversation.chat.flow'],
    'the views surface must carry the registered slot name to the native entry');

  // 切换会话绑定：真实正文切到别的会话后必须立刻收口为 0，切回精确会话后恢复。
  signal.dom.roots[0].setAttribute('data-conversation-session', 'scope-b');
  assert.equal(signal.api.snapshot().chatBodySlotCount, 0,
    'switching the bound conversation to another session must withdraw the slot signal');
  signal.dom.roots[0].setAttribute('data-conversation-session', 'scope-a');
  assert.equal(signal.api.snapshot().chatBodySlotCount, 1,
    'restoring the exact conversation binding must restore the real slot signal');

  // 卸载撤销：桥 / hook / 信号全部撤掉，不再保留上一会话的注册清单。
  signal.cleanups.forEach((stop) => stop());
  assert.equal(signal.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined,
    'unload must withdraw the conversation views bridge');
  assert.equal(signal.sandbox.__DSHM_NATIVE_CONVERSATION_VIEWS__, undefined,
    'unload must withdraw the conversation views hook');
  assert.equal(signal.api.snapshot().chatBodySlotCount, 0,
    'unload must withdraw the third-party body slot signal');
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
 *   · 宿主 client.js 只统计 assistant-render 正文槽白名单内的**第三方**注册读数（entriesOfSlot/entries
 *     的 module 来源 + factory 定义的 registrant），官方随包注册不计；读数缺失即空，不臆造；
 *     快照沿既有 assistant-actions 快照通道透出计数与槽名清单，且目标未注入时不带出任何槽名；
 *   · ArkUI 侧快照类型字段为 `chatBodySlotCount: number` / `chatBodySlotNames: string[]`。
 */
function checkAssistantRenderChatBodySignal(source) {
  const timers = [];
  // 宿主只认第三方来源：夹具条目必须带非随包 module，空对象会被 fail-closed 过滤。
  const thirdParty = { module: 'third-party-qa', options: {} };
  const slotsFixture = (registered, factory) => ({
    entriesOfSlot: (name) => registered.includes(name) ? [thirdParty] : [],
    entries: (name) => registered.includes(name) ? [thirdParty] : [],
    ...(typeof factory === 'function' ? { factory } : {}),
    subscribe: () => () => {}
  });
  // 真实会话正文绑定：stock ConversationContent 在 [data-conversation-content] 上写出会话 id。
  const makeBoundContent = (sessionId) => {
    const attrs = new Map([
      ['data-conversation-content', ''],
      ['data-conversation-session', sessionId],
    ]);
    const element = {
      tagName: 'DIV',
      parentElement: null,
      parentNode: null,
      getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
      setAttribute: (name, value) => { attrs.set(name, String(value)); },
      removeAttribute: (name) => { attrs.delete(name); },
      hasAttribute: (name) => attrs.has(name),
      matches: (selector) => selector === '[data-conversation-content]',
      closest: (selector) => (selector === '[data-conversation-content]' ? element : null),
      querySelectorAll: () => [],
      querySelector: () => null,
      style: { display: 'block', visibility: 'visible' },
    };
    return element;
  };
  const bootSignal = (registered, options = {}) => {
    const boundRoot = options.unbound === true ? null : makeBoundContent(options.boundSession ?? 's');
    return boot(source, 'assistant-render', {
      ctx: { slots: slotsFixture(registered, options.factory) },
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
        ...(options.target === null ? {} : {
          __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: options.target ?? { messageId: 'reply', turn: 4, seq: 20 },
        }),
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: (run) => { timers.push(run); return timers.length; },
        clearTimeout: () => {},
        innerHeight: 800
      },
      querySelectorAll: (selector) => selector === '[data-conversation-content]' && boundRoot !== null
        ? [boundRoot] : [],
      querySelector: (selector) => selector === '[data-conversation-content]' && boundRoot !== null
        ? boundRoot : null,
    });
  };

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

  // 第五轮：assistant-render 也承载列级 flow / fence / text-interaction。
  // 三条第三方注册必须逐条进入信号，顺序仍按白名单。
  const chatSlots = ['conversation.chat.flow', 'conversation.chat.markdown.fence',
    'conversation.chat.text-interaction'];
  const chat = bootSignal(chatSlots);
  snapshot = chat.api.snapshot();
  assert.equal(snapshot.chatBodySlotCount, 3, 'third-party chat-level body slots must be counted');
  assert.deepEqual(owned(snapshot.chatBodySlotNames), chatSlots);
  // 会话隔离：目标未注入（无精确会话 / 消息）时，即使槽位有第三方注册也不得带出信号。
  assert.equal(bootSignal(chatSlots, { target: null }).api.snapshot().chatBodySlotCount, 0,
    'an unbound target must not expose third-party body slots');
  // Factory 槽按 factory 定义来源计数：夹具里没有 factory()，不得凭槽名混入。
  assert.equal(bootSignal(['conversation.chat.reasoning.content']).api.snapshot().chatBodySlotCount, 0,
    'a factory name without a third-party factory definition must not count');
  assert.equal(bootSignal(['conversation.images.content']).api.snapshot().chatBodySlotCount, 0,
    'the official image factory must not count as third-party');
  // 真实第三方 factory 定义（registrant 非随包）必须单独计入，不能与槽位条目混淆。
  const factorySignal = bootSignal([], {
    factory: (name) => name === 'conversation.images.content'
      ? { name, registrant: 'third-party-qa' } : undefined,
  });
  snapshot = factorySignal.api.snapshot();
  assert.equal(snapshot.chatBodySlotCount, 1, 'a third-party factory definition must count');
  assert.deepEqual(owned(snapshot.chatBodySlotNames), ['conversation.images.content']);

  // 非白名单槽（独立 command 节点）有注册也不计入，防止混进正文信号。
  const foreign = bootSignal(['conversation.chat.commandview']);
  snapshot = foreign.api.snapshot();
  assert.equal(snapshot.chatBodySlotCount, 0, 'a non-whitelist slot must not leak into the body signal');
  assert.deepEqual(owned(snapshot.chatBodySlotNames), []);

  // ArkUI 侧必须落成带类型的快照字段（计数 number、清单 string[]）。
  assert.ok(nativeSurface.includes('chatBodySlotCount: number;'),
    'the ArkUI snapshot must declare chatBodySlotCount: number');
  assert.ok(nativeSurface.includes('chatBodySlotNames: string[];'),
    'the ArkUI snapshot must declare chatBodySlotNames: string[]');
  // 第五轮：五个正文子槽必须有原生承载位登记，且解析时按登记过滤。
  for (const slot of ['conversation.chat.flow', 'conversation.chat.markdown.fence',
    'conversation.chat.text-interaction', 'conversation.chat.reasoning.content',
    'conversation.images.content']) {
    assert.ok(nativeSurface.includes(`'${slot}'`),
      `the ArkUI body-slot whitelist must carry ${slot}`);
  }
  assert.ok(nativeSurface.includes('const CHAT_BODY_SLOT_MOUNTS: string[] = ['),
    'the ArkUI body-slot mount registry must be an explicit list');
  assert.ok(nativeSurface.includes('function desktopNativePluginChatBodySlotMount(name: string): string {'),
    'the ArkUI body-slot mount resolver must exist');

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

  // ── wave5：节点族可见标记 + 轨迹行可重入标记 ─────────────────────────────
  // 这些是**纯源码锚点**断言，必须排在下面的 boot() 之前：判红变异体会删掉
  // `SEAT_VISIBLE_ATTR` 声明，若先 boot 就会在运行期抛 `ReferenceError`（不是 /wave5/），
  // 让 `assert.throws(..., /wave5/)` 归因错位。顺序保证"删声明"先命中本条断言。
  for (const token of ['const SEAT_VISIBLE_ATTR = ', 'const TRAJECTORY_ROW_SELECTOR = ',
    'function syncSeatFamilyVisible(', 'function clearSeatFamilyVisible(',
    'function seatFamilyRegistered(', 'function tagTrajectoryRows(', 'function untagTrajectoryRows(',
    "const TRAJECTORY_VIEW_ID = 'trajectory';"]) {
    assert.ok(source.includes(token), `wave5 trajectory surface must keep ${token.trim()}`);
  }
  assert.ok(source.includes("prefix + ' ' + SEAT_VISIBLE_SELECTOR + '{visibility:visible!important;"),
    'node-family CSS must reveal verified seats instead of deriving the assistant-actions root');

  // 夹具：command seat 带节点 id；commandview 槽有一条注册。
  const commandRootRef = {};
  const commandSeat = {
    getAttribute: (name) => (name === 'data-chat-node-key' ? 'c1' : null),
    closest: (selector) => selector === '[data-conversation-content]' ? commandRootRef.root : null,
  };
  const timers = [];
  const state = boot(source, 'command-view', {
    conversationRootRef: commandRootRef,
    ctx: {
      slots: {
        entriesOfSlot: () => [{ module: 'third-party-qa', options: {} }],
        entries: () => [{ module: 'third-party-qa', options: {} }],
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

  const trajectoryRootRef = {};
  const trajectoryRow = (key) => {
    const attrs = { 'data-trajectory-row-key': key };
    return {
      attrs,
      getAttribute: (name) => (name in attrs ? attrs[name] : null),
      setAttribute: (name, value) => { attrs[name] = String(value); },
      removeAttribute: (name) => { delete attrs[name]; },
      closest: (selector) => selector === '[data-conversation-content]' ? trajectoryRootRef.root : null,
    };
  };
  const trajectoryRows = [trajectoryRow('row-1'), trajectoryRow('row-2')];
  // 已经是别的族的行（tool-call）不能被轨迹补丁改写成 trajectory —— 族间不串账。
  const foreignRow = trajectoryRow('row-3');
  foreignRow.attrs['data-chat-flow-kind'] = 'tool-call';
  trajectoryRows.push(foreignRow);
  const trajectoryQuery = (selector) => {
    if (selector === 'tr[data-trajectory-row-key]') return trajectoryRows;
    if (selector === '[data-chat-flow-kind="trajectory"]') {
      return trajectoryRows.filter((row) => row.attrs['data-chat-flow-kind'] === 'trajectory');
    }
    return [];
  };
  // 真实台账条目必须带外部 owner：轨迹行的可重入标记只在 `conversation.trajectory.images`
  // 真有第三方注册时成立。空 owner / 随包官方条目会在下面的负向夹具里证明仍被闸住。
  const trajectoryEntries = () => [{
    module: 'third-party-qa', options: { id: 'trajectory-view' },
  }];
  const trajectoryState = boot(source, 'trajectory-node', {
    conversationRootRef: trajectoryRootRef,
    ctx: { slots: {
      entriesOfSlot: (name) => (name === 'conversation.trajectory.images' ? trajectoryEntries() : []),
      entries: (name) => (name === 'conversation.trajectory.images' ? trajectoryEntries() : []),
      subscribe: () => () => {},
    } },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1,
      clearTimeout: () => {},
      innerHeight: 800,
    },
    querySelectorAll: trajectoryQuery,
  });
  const trajectorySnapshot = trajectoryState.api.snapshot();
  assert.equal(trajectoryRows[0].attrs['data-chat-flow-kind'], 'trajectory',
    'the reentrant tagger must give a real trajectory row the canonical kind');
  assert.equal(trajectoryRows[0].attrs['data-chat-node-key'], 'row-1',
    'the stock row key must become the seat node key');
  assert.equal(foreignRow.attrs['data-chat-flow-kind'], 'tool-call',
    'the tagger must never relabel a row that already belongs to another family');
  assert.equal(foreignRow.attrs['data-chat-node-key'], undefined,
    'a foreign family row must not receive a trajectory node key');
  assert.equal(trajectorySnapshot.ready, true, 'tagged trajectory rows must make the family ready');
  assert.equal(trajectorySnapshot.seatNodes.filter((entry) => entry.kind === 'trajectory-node').length, 2,
    'every tagged row must be listed as a trajectory seat');
  assert.equal(trajectoryRows[0].attrs['data-dshm-native-seat-visible'], 'trajectory-node',
    'the first verified trajectory seat must be marked visible');
  for (const stop of trajectoryState.cleanups) stop();
  assert.equal(trajectoryRows[0].attrs['data-chat-flow-kind'], undefined,
    'unmount must remove the kind this patch wrote');
  assert.equal(trajectoryRows[0].attrs['data-trajectory-row-key'], 'row-1',
    'unmount must keep the stock row identity');

  // 门禁不削弱：只有随包官方 / 无 owner 的台账条目时，stock 行不能补 kind，整族不 ready。
  // 这两条负向夹具同时证明正向用例用的是真实「外部模块注册」形状，而不是靠放宽门禁取胜。
  // 随包官方模块要在真实打包上下文里判定：只有进入 BUNDLED_WEB_MODULES 才被排除。
  const bundledSource = source.replace('/* DSHM_BUNDLED_WEB_MODULES */ []',
    JSON.stringify(['@deepseek-ai/dsh-client-ui-trajectory']));
  assert.notEqual(bundledSource, source, 'expected the bundled-module anchor for the trajectory gate');
  for (const [label, module, base] of [['official', '@deepseek-ai/dsh-client-ui-trajectory', bundledSource],
    ['ownerless', '', source]]) {
    const stockRows = [trajectoryRow('row-' + label)];
    const stockQuery = (selector) => {
      if (selector === 'tr[data-trajectory-row-key]') return stockRows;
      if (selector === '[data-chat-flow-kind="trajectory"]') {
        return stockRows.filter((row) => row.attrs['data-chat-flow-kind'] === 'trajectory');
      }
      return [];
    };
    const entry = () => [{ module, options: {} }];
    const blocked = boot(base, 'trajectory-node', {
      conversationRootRef: trajectoryRootRef,
      ctx: { slots: {
        entriesOfSlot: (name) => (name === 'conversation.trajectory.images' ? entry() : []),
        entries: (name) => (name === 'conversation.trajectory.images' ? entry() : []),
        subscribe: () => () => {},
      } },
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: () => 1,
        clearTimeout: () => {},
        innerHeight: 800,
      },
      querySelectorAll: stockQuery,
    });
    assert.equal(stockRows[0].attrs['data-chat-flow-kind'], undefined,
      `an ${label} registration must never relabel a stock trajectory row`);
    assert.equal(blocked.api.snapshot().ready, false,
      `an ${label} registration must not make the trajectory family ready`);
    assert.equal(blocked.api.snapshot().seatNodes.some((row) => row.kind === 'trajectory-node'), false,
      `an ${label} registration must not leak a trajectory seat`);
    for (const stop of blocked.cleanups) stop();
  }

  for (const stop of state.cleanups) stop();
}

/*
 * 同文档嵌入会话正文根隔离（2026-12-15）：
 *   · 主会话根与不同会话的可见嵌入根并存时，只让唯一归属目标的根参与，异会话根不阻断；
 *   · 祖先 display:none / hidden / aria-hidden 的根必须排除，但宿主本身隐藏 body / #root 要兼容；
 *   · 目标根 0 个 / 重复（含嵌套重复）必须拒绝；没有目标根时注入会话 id 不能证明真实会话；
 *   · 正文座位扫描、可见标记与几何只作用于目标根，按 closest('[data-conversation-content]')
 *     排除嵌套子会话；命令 / 工具相同节点 key 不允许跨根命中；
 *   · 已有精确归属的非节点族 marker（assistant-actions）保留原有绑定行为。
 */
function checkConversationRootScoping(source) {
  const CONTENT_SELECTOR = '[data-conversation-content]';
  const selectorMatches = (node, selector) => {
    const text = String(selector).trim();
    if (text.length === 0) return false;
    for (const part of text.split(',')) {
      const clause = part.trim();
      if (clause.length === 0) continue;
      if (!clause.includes('[')) {
        if (clause.startsWith('#')) {
          if ((node.id || node.getAttribute('id')) === clause.slice(1)) return true;
          continue;
        }
        if (node.tagName === clause.toUpperCase()) return true;
        continue;
      }
      const attrs = [];
      let rest = clause;
      const re = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
      let match;
      while ((match = re.exec(clause)) !== null) {
        attrs.push({ name: match[1].trim(), value: match[2] });
        rest = rest.replace(match[0], '');
      }
      if (attrs.length === 0 || rest.trim().length > 0) continue;
      let ok = true;
      for (const attr of attrs) {
        const actual = node.getAttribute(attr.name);
        if (attr.value === undefined) {
          if (actual === null) { ok = false; break; }
        } else if (actual !== attr.value) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  };
  const createWorld = () => {
    const elements = [];
    const make = (tagName, options = {}) => {
      const attrs = new Map(Object.entries(options.attrs ?? {}));
      const style = {
        display: options.display ?? 'block',
        visibility: options.visibility ?? 'visible',
      };
      const pinned = new Map();
      style.setProperty = (name, value) => { pinned.set(name, String(value)); style[name] = String(value); };
      style.removeProperty = (name) => { pinned.delete(name); delete style[name]; };
      style.getPropertyValue = (name) => (pinned.has(name) ? pinned.get(name)
        : (typeof style[name] === 'string' ? style[name] : ''));
      const element = {
        tagName: tagName.toUpperCase(),
        id: options.id ?? '',
        attrs,
        style,
        pinned,
        parentElement: null,
        parentNode: null,
        childNodes: [],
        hidden: options.hidden === true,
        children: { length: options.childrenLength ?? 0 },
        childElementCount: options.childrenLength ?? 0,
        textContent: options.textContent ?? '',
        getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
        setAttribute: (name, value) => { attrs.set(name, String(value)); },
        removeAttribute: (name) => { attrs.delete(name); },
        hasAttribute: (name) => attrs.has(name),
        matches: (selector) => selectorMatches(element, selector),
        closest: (selector) => {
          let node = element;
          while (node !== null && node !== undefined) {
            if (typeof node.matches === 'function' && node.matches(selector)) return node;
            node = node.parentElement;
          }
          return null;
        },
        querySelectorAll: (selector) => {
          const out = [];
          const walk = (parent) => {
            for (const child of parent.childNodes) {
              if (child.matches(selector)) out.push(child);
              walk(child);
            }
          };
          walk(element);
          return out;
        },
        querySelector: (selector) => element.querySelectorAll(selector)[0] ?? null,
        getBoundingClientRect: () => ({ x: 0, y: 0, width: options.width ?? 800, height: options.height ?? 600 }),
        classList: { add() {}, remove() {}, contains: () => false },
      };
      elements.push(element);
      return element;
    };
    const append = (parent, child) => {
      child.parentElement = parent;
      child.parentNode = parent;
      parent.childNodes.push(child);
      return child;
    };
    const html = make('html');
    const body = make('body');
    append(html, body);
    const rootHost = make('div', { id: 'root' });
    append(body, rootHost);
    const doc = {
      documentElement: html,
      body,
      querySelectorAll: (selector) => elements.filter((entry) => entry !== html && entry !== body
        && entry.matches(selector)),
      querySelector: (selector) => elements.find((entry) => entry !== html && entry !== body
        && entry.matches(selector)) ?? null,
    };
    return { make, append, html, body, rootHost, doc, elements };
  };
  const addRoot = (world, sessionId, parent = world.rootHost) => {
    const attrs = { 'data-conversation-content': '', 'data-content-phase': 'active' };
    if (typeof sessionId === 'string' && sessionId.length > 0) attrs['data-conversation-session'] = sessionId;
    const root = world.make('div', { attrs });
    world.append(parent, root);
    return root;
  };
  const addHiddenRoot = (world, sessionId, mechanism) => {
    const wrapper = world.make('div', {
      attrs: mechanism === 'aria' ? { 'aria-hidden': 'true' }
        : mechanism === 'hidden' ? { hidden: '' } : {},
      hidden: mechanism === 'hidden',
      display: mechanism === 'display' ? 'none' : 'block',
    });
    world.append(world.rootHost, wrapper);
    const root = addRoot(world, sessionId, wrapper);
    return { wrapper, root };
  };
  const addSeat = (world, parent, kind, nodeKey) => {
    const seat = world.make('div', {
      attrs: { 'data-chat-flow-kind': kind, 'data-chat-node-key': nodeKey },
    });
    world.append(parent, seat);
    const slot = kind === 'command' ? 'conversation.chat.commandview' : 'tool.call.toolview';
    const wrapper = world.append(seat, world.make('span', {
      attrs: { 'data-slot': slot, 'data-plugin': 'third-party-qa' }, childrenLength: 1,
    }));
    const child = world.append(wrapper, world.make('button'));
    wrapper.querySelectorAll = selector => selector === '*' ? [child] : [];
    child.getBoundingClientRect = seat.getBoundingClientRect = () => {
      const left = parseFloat(seat.style.left) || 0;
      const top = parseFloat(seat.style.top) || 0;
      return { left, top, right: left + 8, bottom: top + 8, width: 8, height: 8 };
    };
    return seat;
  };
  const bootWorld = (mode, world, options = {}) => {
    const registered = options.slots ?? [];
    const entries = (name) => (registered.includes(name)
      ? [{ module: 'third-party-qa', options: {} }] : []);
    return boot(source, mode, {
      ctx: {
        slots: {
          entriesOfSlot: entries,
          entries,
          subscribe: () => () => {},
        },
      },
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: options.session ?? 's',
        __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: options.target ?? { messageId: 'reply', turn: 4, seq: 20 },
        ...(options.actionCardId === undefined ? {} : { __DSHM_NATIVE_PLUGIN_ACTION_CARD_ID__: options.actionCardId }),
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: () => 1,
        clearTimeout: () => {},
        innerWidth: 1200,
        innerHeight: 800,
      },
      querySelectorAll: world.doc.querySelectorAll,
      querySelector: world.doc.querySelector,
      documentBody: world.body,
      documentElement: world.html,
      conversationBinding: false,
    });
  };
  const bindViews = (state, sessionId = 's') => {
    const hook = state.sandbox.__DSHM_NATIVE_CONVERSATION_VIEWS__;
    assert.equal(typeof hook, 'function', 'conversation-views hook must exist');
    hook(sessionId, [], '', () => {});
  };
  const geometryLeft = (seat) => seat.style.left ?? seat.style.getPropertyValue('left') ?? '';
  const LANE_SLOTS = ['conversation.chat.commandview', 'tool.call.toolview', 'conversation.chat.flow'];

  // 正夹具①：同一文档里主会话根与不同会话的可见嵌入根并存 ⇒ 主会话仍唯一绑定。
  {
    const world = createWorld();
    const mainRoot = addRoot(world, 's');
    const embeddedRoot = addRoot(world, 'other');
    const mainCommand = addSeat(world, mainRoot, 'command', '7:commandc1');
    const foreignCommand = addSeat(world, embeddedRoot, 'command', '7:commandc1');
    const mainTool = addSeat(world, mainRoot, 'tool-call', '9:tool-callt1');
    const foreignTool = addSeat(world, embeddedRoot, 'tool-call', '9:tool-callt1');
    const state = bootWorld('node-lane', world, { slots: LANE_SLOTS });
    let snapshot = state.api.snapshot();
    assert.equal(snapshot.ready, true, 'a target root must stay ready beside an embedded foreign root');
    assert.deepEqual(owned(snapshot.seatNodes.map((entry) => entry.kind + ':' + entry.nodeKey)),
      ['command-view:7:commandc1', 'tool-node:9:tool-callt1'],
      'only seats inside the target root may be scanned');
    assert.ok(owned(snapshot.chatBodySlotNames).includes('conversation.chat.flow'),
      'a sibling foreign root must not block the main session body-slot signal');
    assert.equal(mainCommand.getAttribute('data-dshm-native-seat-visible'), 'command-view');
    assert.equal(mainTool.getAttribute('data-dshm-native-seat-visible'), 'tool-node');
    assert.equal(foreignCommand.getAttribute('data-dshm-native-seat-visible'), null,
      'a foreign root command seat with the same node key must not be marked visible');
    assert.equal(foreignTool.getAttribute('data-dshm-native-seat-visible'), null,
      'a foreign root tool seat with the same node key must not be marked visible');
    assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [
      { key: '7:commandc1', x: 10, y: 20, width: 100, height: 30 },
      { key: '9:tool-callt1', x: 30, y: 40, width: 120, height: 28 },
    ] }, 'lane-1'), true);
    assert.equal(geometryLeft(mainCommand), '10px', 'the target command seat must receive its geometry');
    assert.equal(geometryLeft(mainTool), '30px', 'the target tool seat must receive its geometry');
    assert.equal(geometryLeft(foreignCommand), '',
      'a same-key command seat in another root must not be anchored');
    assert.equal(geometryLeft(foreignTool), '', 'a same-key tool seat in another root must not be anchored');
    assert.equal(foreignCommand.getAttribute('data-dshm-native-seat-geometry'), null);
    assert.equal(foreignTool.getAttribute('data-dshm-native-seat-geometry'), null);
    snapshot = state.api.snapshot();
    assert.equal(snapshot.seatAnchored, 2);
    assert.deepEqual(owned(snapshot.nodeAnchors.map((anchor) => anchor.key)),
      ['7:commandc1', '9:tool-callt1']);
    for (const stop of state.cleanups) stop();

    const viewsWorld = createWorld();
    addRoot(viewsWorld, 's');
    addRoot(viewsWorld, 'other');
    const viewsState = bootWorld('conversation-views', viewsWorld, { slots: ['conversation.chat.flow'] });
    bindViews(viewsState, 's');
    assert.equal(viewsState.api.snapshot().chatBodySlotCount, 1,
      'conversation-views must bind the main root even with a visible foreign embedded root');
    for (const stop of viewsState.cleanups) stop();
  }

  // 反夹具①：目标会话出现两个可用根（并列 / 嵌套同会话）⇒ 必须拒绝，不挑第一个。
  for (const nested of [false, true]) {
    const world = createWorld();
    const first = addRoot(world, 's');
    const second = nested ? addRoot(world, 's', first) : addRoot(world, 's');
    const firstSeat = addSeat(world, first, 'command', '7:commanddup');
    const secondSeat = addSeat(world, second, 'command', nested ? '7:commanddup2' : '7:commanddup');
    const state = bootWorld('node-lane', world, { slots: LANE_SLOTS });
    const snapshot = state.api.snapshot();
    assert.deepEqual(owned(snapshot.seatNodes.map((entry) => entry.nodeKey)), [],
      nested ? 'duplicate nested target roots must be rejected' : 'duplicate sibling target roots must be rejected');
    assert.deepEqual(owned(snapshot.chatBodySlotNames), [],
      'duplicate target roots must withdraw the body-slot signal');
    assert.equal(firstSeat.getAttribute('data-dshm-native-seat-visible'), null);
    assert.equal(secondSeat.getAttribute('data-dshm-native-seat-visible'), null);
    assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [
      { key: '7:commanddup', x: 1, y: 2, width: 10, height: 10 },
    ] }, 'lane-dup'), false, 'ambiguous target roots must reject geometry');
    assert.equal(geometryLeft(firstSeat), '', 'no geometry may be applied while target roots are ambiguous');
    assert.equal(geometryLeft(secondSeat), '', 'no geometry may be applied to the duplicate root');
    assert.equal(state.api.snapshot().seatAnchored, 0);
    for (const stop of state.cleanups) stop();

    const viewsWorld = createWorld();
    const viewsFirst = addRoot(viewsWorld, 's');
    if (nested) addRoot(viewsWorld, 's', viewsFirst); else addRoot(viewsWorld, 's');
    const viewsState = bootWorld('conversation-views', viewsWorld, { slots: ['conversation.chat.flow'] });
    bindViews(viewsState, 's');
    assert.equal(viewsState.api.snapshot().chatBodySlotCount, 0,
      nested ? 'duplicate nested target roots must withdraw the views signal'
        : 'duplicate sibling target roots must withdraw the views signal');
    for (const stop of viewsState.cleanups) stop();
  }

  // 嵌套子会话：外层目标根内的嵌套异会话根按 closest('[data-conversation-content]') 归属，
  // 命令 / 工具同名节点 key 不得从外层目标根扫描 / 标记 / 几何命中。
  {
    const world = createWorld();
    const outerRoot = addRoot(world, 's');
    const nestedRoot = addRoot(world, 'sub', outerRoot);
    const outerSeat = addSeat(world, outerRoot, 'command', 'shared-node-key');
    const nestedSeat = addSeat(world, nestedRoot, 'tool-call', 'shared-node-key');
    const state = bootWorld('node-lane', world, { slots: LANE_SLOTS });
    let snapshot = state.api.snapshot();
    assert.deepEqual(owned(snapshot.seatNodes.map((entry) => entry.kind + ':' + entry.nodeKey)),
      ['command-view:shared-node-key'], 'a nested sub-session seat must not be attributed to the outer root');
    assert.equal(outerSeat.getAttribute('data-dshm-native-seat-visible'), 'command-view');
    assert.equal(nestedSeat.getAttribute('data-dshm-native-seat-visible'), null,
      'a nested sub-session seat must not be marked visible for the outer root');
    assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [
      { key: 'shared-node-key', x: 5, y: 6, width: 50, height: 20 },
    ] }, 'lane-nested'), true);
    assert.equal(geometryLeft(outerSeat), '5px', 'the outer root seat must receive matching geometry');
    assert.equal(geometryLeft(nestedSeat), '',
      'a nested sub-session seat with the same node key must not receive outer geometry');
    snapshot = state.api.snapshot();
    assert.equal(snapshot.seatAnchored, 1);
    for (const stop of state.cleanups) stop();
  }

  // 反夹具②：没有根 / 只有异会话根 ⇒ 注入的会话 id 不能证明真实会话。
  for (const foreignOnly of [false, true]) {
    const world = createWorld();
    if (foreignOnly) {
      const foreignRoot = addRoot(world, 'other');
      addSeat(world, foreignRoot, 'command', '7:commandforeign');
    } else {
      addSeat(world, world.rootHost, 'command', '7:commandorphan');
    }
    const orphanSeat = world.elements.find((entry) => entry.getAttribute('data-chat-flow-kind') === 'command');
    const state = bootWorld('node-lane', world, { session: 's', slots: LANE_SLOTS });
    const snapshot = state.api.snapshot();
    assert.deepEqual(owned(snapshot.seatNodes), [],
      foreignOnly ? 'a foreign-only root must not expose seats for the injected session'
        : 'an injected session id without any root must not expose seats');
    assert.deepEqual(owned(snapshot.chatBodySlotNames), [],
      'without a target root the injected session id cannot prove the real session');
    assert.equal(orphanSeat.getAttribute('data-dshm-native-seat-visible'), null);
    assert.equal(orphanSeat.getAttribute('data-dshm-native-seat-geometry'), null);
    assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [
      { key: '7:commandforeign', x: 1, y: 1, width: 10, height: 10 },
      { key: '7:commandorphan', x: 1, y: 1, width: 10, height: 10 },
    ] }, 'lane-noroot'), false, 'without a target root geometry must be rejected');
    assert.equal(state.api.snapshot().seatAnchored, 0);
    for (const stop of state.cleanups) stop();
  }
  // 已有精确归属的非节点族 marker 保留原有行为（无根也按自身会话属性成立）。
  {
    const world = createWorld();
    const marker = world.make('div', {
      attrs: {
        'data-dshm-native-assistant-actions': 'reply',
        'data-dshm-assistant-session-id': 's',
      },
      childrenLength: 2,
    });
    world.append(world.rootHost, marker);
    const state = bootWorld('assistant-actions', world, {
      session: 's',
      slots: ['conversation.chat.flow'],
    });
    const snapshot = state.api.snapshot();
    assert.equal(snapshot.ready, true,
      'a precisely owned non-node marker must keep its original binding without a conversation root');
    assert.equal(snapshot.status, 'ready');
    assert.equal(snapshot.children, 2);
    assert.equal(snapshot.chatBodySlotCount, 1,
      'the precisely owned marker still proves the session for body-slot registration signals');
    assert.equal(marker.getAttribute('data-dshm-native-message-toast-owner'), '');
    for (const stop of state.cleanups) stop();
  }

  // 祖先隐藏三种机制逐一排除：aria-hidden / hidden / display:none。
  for (const mechanism of ['aria', 'hidden', 'display']) {
    const world = createWorld();
    const hidden = addHiddenRoot(world, 's', mechanism);
    const hiddenSeat = addSeat(world, hidden.root, 'command', '7:commandhidden');
    const state = bootWorld('node-lane', world, { slots: LANE_SLOTS });
    const snapshot = state.api.snapshot();
    assert.deepEqual(owned(snapshot.seatNodes), [],
      'a root hidden by an ancestor ' + mechanism + ' must be excluded');
    assert.deepEqual(owned(snapshot.chatBodySlotNames), [],
      'a root hidden by an ancestor ' + mechanism + ' must not prove a session');
    assert.equal(hiddenSeat.getAttribute('data-dshm-native-seat-visible'), null);
    assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [
      { key: '7:commandhidden', x: 1, y: 1, width: 10, height: 10 },
    ] }, 'lane-hidden-' + mechanism), false, 'a hidden root must reject geometry');
    assert.equal(geometryLeft(hiddenSeat), '', 'no geometry may reach a hidden root seat');
    for (const stop of state.cleanups) stop();

    const viewsWorld = createWorld();
    addHiddenRoot(viewsWorld, 's', mechanism);
    const viewsState = bootWorld('conversation-views', viewsWorld, { slots: ['conversation.chat.flow'] });
    bindViews(viewsState, 's');
    assert.equal(viewsState.api.snapshot().chatBodySlotCount, 0,
      'conversation-views must reject a root hidden by an ancestor ' + mechanism);
    for (const stop of viewsState.cleanups) stop();
  }

  // 隐藏的异会话根不阻断主会话，且其座位不参与扫描 / 几何。
  {
    const world = createWorld();
    const mainRoot = addRoot(world, 's');
    const mainSeat = addSeat(world, mainRoot, 'command', '7:commandmain');
    const hidden = addHiddenRoot(world, 'other', 'display');
    const hiddenSeat = addSeat(world, hidden.root, 'command', '7:commandmain');
    const state = bootWorld('node-lane', world, { slots: LANE_SLOTS });
    const snapshot = state.api.snapshot();
    assert.deepEqual(owned(snapshot.seatNodes.map((entry) => entry.nodeKey)), ['7:commandmain']);
    assert.equal(mainSeat.getAttribute('data-dshm-native-seat-visible'), 'command-view');
    assert.equal(hiddenSeat.getAttribute('data-dshm-native-seat-visible'), null);
    assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [
      { key: '7:commandmain', x: 8, y: 9, width: 80, height: 20 },
    ] }, 'lane-hidden-foreign'), true);
    assert.equal(geometryLeft(mainSeat), '8px');
    assert.equal(geometryLeft(hiddenSeat), '',
      'a hidden foreign seat with the same key must stay unanchored');
    for (const stop of state.cleanups) stop();
  }

  // 宿主本身隐藏 body / #root 必须兼容：目标根仍可用。
  {
    const world = createWorld();
    world.body.setAttribute('hidden', '');
    world.body.setAttribute('aria-hidden', 'true');
    world.body.hidden = true;
    world.body.style.display = 'none';
    world.rootHost.setAttribute('hidden', '');
    world.rootHost.hidden = true;
    world.rootHost.style.display = 'none';
    const root = addRoot(world, 's');
    const seat = addSeat(world, root, 'command', '7:commandhost');
    const state = bootWorld('node-lane', world, { slots: LANE_SLOTS });
    const snapshot = state.api.snapshot();
    assert.deepEqual(owned(snapshot.seatNodes.map((entry) => entry.nodeKey)), ['7:commandhost'],
      'host-hidden body / #root must not exclude the target conversation root');
    assert.ok(owned(snapshot.chatBodySlotNames).includes('conversation.chat.flow'),
      'host-hidden body / #root must still prove the real bound session');
    assert.equal(seat.getAttribute('data-dshm-native-seat-visible'), 'command-view');
    for (const stop of state.cleanups) stop();

    const viewsWorld = createWorld();
    viewsWorld.body.setAttribute('hidden', '');
    viewsWorld.body.hidden = true;
    viewsWorld.body.style.display = 'none';
    viewsWorld.rootHost.setAttribute('hidden', '');
    viewsWorld.rootHost.hidden = true;
    viewsWorld.rootHost.style.display = 'none';
    addRoot(viewsWorld, 's');
    const viewsState = bootWorld('conversation-views', viewsWorld, { slots: ['conversation.chat.flow'] });
    bindViews(viewsState, 's');
    assert.equal(viewsState.api.snapshot().chatBodySlotCount, 1,
      'conversation-views must stay bound when only the host body / #root is hidden');
    for (const stop of viewsState.cleanups) stop();
  }
}

/*
 * 工具族里的 Cordis 业务子槽（真实源码 `CordisRunRow.tsx:121`）：
 *   · `tool.view.cordis` 是 `cordis_run` 卡内部 `renderSlot(...)` 的 keyed 会话子槽，
 *     不是 `main-panel` 的 cordis 客户端页；它只进 `tool-node` 族的注册白名单；
 *   · 注册为外部模块（`dyn/<pluginId>`）：node-lane / tool-node 才算有插件，未注册 /
 *     随包官方 / 空 owner 一律不 ready，原生工具行照常可读；
 *   · 子槽本身不新增 seat / kind：可见性与实测矩形都沿父工具 call 的规范 key
 *     `${'tool-call'.length}:tool-call${callId}`（即 `9:tool-call<callId>`）精确匹配；
 *   · `main-panel` 的 cordis 定向（`panel.cordis` / `CORDIS_MODULE_PREFIX`）保持原行为。
 */
function checkToolNodeCordisSurface(source, nativeSource = nativeSurface) {
  const cordisSlot = 'tool.view.cordis';
  assert.ok(source.includes(`const TOOL_VIEW_CORDIS_SLOT = '${cordisSlot}';`),
    'the cordis tool-view slot must stay a named constant');
  assert.ok(source.includes(`'tool-node': ['tool.call.toolview', 'tool.call.images', TOOL_VIEW_CORDIS_SLOT]`),
    'the tool-node family must whitelist the real Cordis business slot');
  // 与 main-panel 的 cordis 客户端页互不混用：这两处原行为必须原样在。
  assert.ok(source.includes("const CORDIS_MODULE_PREFIX = 'dyn/';"),
    'the main-panel cordis module prefix must stay untouched');
  assert.ok(source.includes('panel.cordis = readCordisPlugin();'),
    'the main-panel cordis target must keep its own reader');
  const panelBlock = source.slice(source.indexOf('const wantModule = panel.cordis.length > 0 ?'),
    source.indexOf(';', source.indexOf('const wantModule = panel.cordis.length > 0 ?')));
  assert.ok(panelBlock.length > 0 && !panelBlock.includes(cordisSlot),
    'the main-panel catalog must never borrow the tool-node Cordis slot');

  const seatRootRef = {};
  const makeSeat = (callId) => {
    const attrs = { 'data-chat-flow-kind': 'tool-call', 'data-chat-node-key': '9:tool-call' + callId };
    const style = new Map();
    return {
      attrs,
      closest: (selector) => selector === '[data-conversation-content]' ? seatRootRef.root : null,
      style: {
        setProperty: (name, value) => { style.set(name, value); },
        removeProperty: (name) => { style.delete(name); },
        get: (name) => style.get(name) ?? null,
      },
      getAttribute: (name) => (name in attrs ? attrs[name] : null),
      setAttribute: (name, value) => { attrs[name] = String(value); },
      removeAttribute: (name) => { delete attrs[name]; },
    };
  };
  const seat = makeSeat('call-7');
  const query = (selector) => {
    if (selector === '[data-chat-flow-kind="tool-call"]') return [seat];
    if (selector === '[data-chat-flow-kind="tool-call"][data-dshm-native-seat-geometry]') {
      return seat.attrs['data-dshm-native-seat-geometry'] !== undefined ? [seat] : [];
    }
    return [];
  };
  const bundledSource = source.replace('/* DSHM_BUNDLED_WEB_MODULES */ []',
    JSON.stringify(['@deepseek-ai/dsh-client-ui-cordis']));
  assert.notEqual(bundledSource, source, 'expected the bundled-module anchor for the Cordis gate');
  const bootLane = (module, base = source) => boot(base, 'tool-node', {
    conversationRootRef: seatRootRef,
    ctx: { slots: {
      entriesOfSlot: (name) => (name === cordisSlot ? [{ module, options: { key: 'self' } }] : []),
      entries: (name) => (name === cordisSlot ? [{ module, options: { key: 'self' } }] : []),
      subscribe: () => () => {},
    } },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1,
      clearTimeout: () => {},
      innerHeight: 800,
    },
    querySelectorAll: query,
  });

  const state = bootLane('dyn/demo-plugin');
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.ready, true, 'a real dynamic Cordis registration must make the tool seat ready');
  assert.ok(snapshot.seatSlotNames.some((entry) =>
    entry.kind === 'tool-node' && entry.name === cordisSlot),
    'the cordis business slot must be carried as a tool-node registration');
  assert.equal(snapshot.seatNodes.filter((entry) => entry.kind === 'tool-node').length, 1,
    'the cordis business view must ride the parent tool-call seat, never add a seat');
  assert.equal(snapshot.seatNodes[0].nodeKey, '9:tool-callcall-7',
    'the tool seat must carry the exact core tool-call node key');
  assert.equal(seat.attrs['data-dshm-native-seat-visible'], 'tool-node',
    'the verified tool seat must be marked visible');

  // 同会话工具 call 精确几何：只按核心 key 命中，跨会话 / 同尾 key 一律不沾光。
  // 版本号与宿主真实格式一致（`lane-<序号>`，见 DesktopNativePluginSurface.pushNodeGeometry）：
  // 页面只认带版本的载荷，并把**真正应用过**的版本原样回报给宿主做命中闸门。
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'tool-node',
    rects: [{ key: '9:tool-callcall-7', x: 10, y: 20, width: 100, height: 30 }] }, 'lane-1'), true);
  assert.equal(seat.style.get('left'), '10px', 'the cordis-bearing tool seat must take its measured x');
  assert.equal(seat.style.get('top'), '20px', 'the cordis-bearing tool seat must take its measured y');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.seatAnchored, 1);
  assert.equal(snapshot.nodeGeometryVersion, 'lane-1',
    'the anchored snapshot must echo the host version verbatim');
  assert.equal(snapshot.nodeAnchorSessionId, 's', 'the anchor ledger must belong to the exact session');
  assert.equal(JSON.stringify(snapshot.nodeAnchors),
    JSON.stringify([{ key: '9:tool-callcall-7', x: 10, y: 20, width: 100, height: 30 }]),
    'the seatAnchors snapshot must carry the exact tool-call key and measured rect');

  // 过期 / 空版本：宿主没发版本的推送一律不生效，也不许把上一拍锚定当成新结论。
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'tool-node',
    rects: [{ key: '9:tool-callcall-7', x: 99, y: 99, width: 9, height: 9 }] }), false,
  'a version-less payload must be refused before it can move a seat');
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'tool-node',
    rects: [{ key: '9:tool-callcall-7', x: 99, y: 99, width: 9, height: 9 }] }, ''), false,
  'an empty version must be refused just like a version-less payload');
  assert.equal(seat.style.get('left'), '10px', 'a refused payload must never move the anchored seat');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.nodeGeometryVersion, 'lane-1', 'a refused payload must not bump the applied version');
  assert.equal(snapshot.seatAnchored, 1, 'a refused payload must leave the previous anchor in place');

  assert.equal(state.api.setNodeGeometry({ sessionId: 'other', mode: 'tool-node',
    rects: [{ key: '9:tool-callcall-7', x: 1, y: 1, width: 9, height: 9 }] }, 'lane-2'), false,
  'a foreign session must never move the cordis-bearing tool seat');
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'tool-node',
    rects: [{ key: '9:tool-callcall-8', x: 1, y: 1, width: 9, height: 9 }] }, 'lane-3'), true,
  'a structurally valid payload for another call must be accepted but match nothing');
  assert.equal(seat.style.get('left'), null, 'a same-tail call id must not inherit another call geometry');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.seatAnchored, 0);
  // 一条都没锚定时页面连版本一起收回（fail-closed）：宿主因此既拿不到矩形、也拿不到
  // 可比的版本，命中区继续关闭 —— 不允许「版本对上了但矩形是旧的」这种半开状态。
  assert.equal(snapshot.nodeGeometryVersion, '',
    'a payload that anchors nothing must withdraw the version as well');
  assert.equal(JSON.stringify(snapshot.nodeAnchors), JSON.stringify([]),
    'a payload that anchors nothing must report an empty seatAnchors list');
  for (const stop of state.cleanups) stop();

  // node-lane 复用同一套真实注册判断：只有动态 Cordis 子槽时合并通道也要 ready，
  // 几何仍按同会话工具 call 的 core key 命中（payload.mode 必须是 node-lane）。
  const laneSeat = makeSeat('call-9');
  attachLaneContribution(laneSeat, cordisSlot, 'dyn/demo-plugin');
  const laneQuery = (selector) => {
    if (selector === '[data-chat-flow-kind="tool-call"]') return [laneSeat];
    if (selector === '[data-chat-flow-kind="tool-call"][data-dshm-native-seat-geometry]') {
      return laneSeat.attrs['data-dshm-native-seat-geometry'] !== undefined ? [laneSeat] : [];
    }
    return [];
  };
  const laneState = boot(source, 'node-lane', {
    conversationRootRef: seatRootRef,
    ctx: { slots: {
      entriesOfSlot: (name) => (name === cordisSlot
        ? [{ module: 'dyn/demo-plugin', options: { key: 'self' } }] : []),
      entries: (name) => (name === cordisSlot
        ? [{ module: 'dyn/demo-plugin', options: { key: 'self' } }] : []),
      subscribe: () => () => {},
    } },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1,
      clearTimeout: () => {},
      innerHeight: 800,
    },
    querySelectorAll: laneQuery,
  });
  const laneSnapshot = laneState.api.snapshot();
  assert.equal(laneSnapshot.ready, true,
    'the merged node lane must become ready from a real dynamic Cordis registration');
  assert.ok(laneSnapshot.seatSlotNames.some((entry) =>
    entry.kind === 'tool-node' && entry.name === cordisSlot),
    'the merged lane must report the Cordis business slot under the tool-node family');
  assert.equal(laneState.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane',
    rects: [{ key: '9:tool-callcall-9', x: 12, y: 34, width: 120, height: 28 }] }, 'lane-1'), true);
  assert.equal(laneSeat.style.get('left'), '12px',
    'the merged lane must anchor the cordis-bearing tool seat by its exact call key');
  assert.equal(laneState.api.snapshot().seatAnchored, 1);
  assert.equal(laneState.api.snapshot().nodeGeometryVersion, 'lane-1',
    'the merged lane must echo the host version it applied');
  for (const stop of laneState.cleanups) stop();

  // 门禁：随包官方包或空 owner 不算真实第三方注册，原生工具行保持原样。
  for (const [label, module, base] of [['bundled', '@deepseek-ai/dsh-client-ui-cordis', bundledSource],
    ['ownerless', '', source]]) {
    const blocked = bootLane(module, base);
    snapshot = blocked.api.snapshot();
    assert.equal(snapshot.ready, false, `a ${label} ${cordisSlot} registration must not take the seat`);
    assert.equal(seat.attrs['data-dshm-native-seat-visible'], undefined,
      `a ${label} ${cordisSlot} registration must not mark the native tool row visible`);
    assert.equal(snapshot.seatSlotNames.some((entry) => entry.name === cordisSlot), false,
      `a ${label} ${cordisSlot} registration must not enter the registration signal`);
    for (const stop of blocked.cleanups) stop();
  }
  // ArkUI 侧仍按 node-lane 单面承载工具族，不需要为 Cordis 子槽另开 mode。
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: string = 'node-lane';"),
    'the native lane must keep carrying tool seats, including Cordis business views');
}

/*
 * composer / input / hero 族原版原位面（mode `composer-seats`）：
 *   · stock 槽锚点按 `data-slot` 逐槽定位，必须落在精确会话的 `[data-conversation-session]` 内；
 *   · `conversation.composer(.bar)` 只有根 `data-plugin` 是非官方外部模块（真实接管）才 ready；
 *     官方模块 / 空模块一律 `composer-seat-native-fallback`，原生 composer 保持原样；
 *   · 其余子槽也只在根或嵌套 `[data-slot]` / `[data-slot-item]` 有第三方真实内容时 ready
 *     （官方 stock model / permission / hero 内容不得盖掉原生控件）；缺矩形 / 多锚点 / 空内容逐槽回退；
 *   · 新会话 hero 的 sessionId 尚为空时，只认唯一 phase=hero 的无会话正文里的 hero 根槽，
 *     绝不跨会话或让空态误命中；
 *   · “真实内容”只认 `[data-slot-item]` 的真实 children（组件 return null / 空包装不算注册）；
 *   · composer 接管时 bar 槽让位（不叠两遍）；换会话 / 卸载摘掉钉住的节点样式；
 *   · ArkUI 侧有 mode 常量、带类型的逐槽快照、矩形注入串与隐藏原生等价的接线。
 */
/**
 * 取 ArkUI 源里某个方法 / 函数的**函数体**（从签名里的第一个 `{` 起按花括号配平）。
 * 断言只判行为语句，不再把注释逐字写进期望串：注释改一句话就整条红掉，属于假门禁。
 * @param source - 源文本。
 * @param signature - 到 `{` 为止的签名（含 `{`）。
 * @returns 函数体原文（不含最外层花括号）；找不到时为空串。
 */
function methodBodyOf(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const open = start + signature.length - 1;
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return '';
}

/** 只在指定方法体内替换一次；签名必须包含结尾的 `{`，找不到方法或旧串时原样返回。 */
function replaceInMethod(source, signature, from, to) {
  const start = source.indexOf(signature);
  if (start < 0) return source;
  const body = methodBodyOf(source, signature);
  if (!body.includes(from)) return source;
  const bodyStart = start + signature.length;
  return source.slice(0, bodyStart) + body.replace(from, to) + source.slice(bodyStart + body.length);
}

function checkComposerSeats(source, nativeSource = nativeSurface, paneSource = conversationPane) {
  const MODE = 'composer-seats';
  const slots = [
    'conversation.composer', 'conversation.composer.bar', 'conversation.input.model',
    'conversation.input.permission', 'conversation.input.plan', 'conversation.input.attachments',
    'conversation.input.activity', 'conversation.input.placeholder', 'conversation.hero.workspace',
    'conversation.hero.agentPreset', 'conversation.hero.brand.mark',
  ];
  assert.ok(source.includes("const MODE_COMPOSER_SEATS = 'composer-seats';"), 'composer-seats mode must stay a named constant');
  assert.ok(source.includes('data-slot'), 'the seat scan must use the stock data-slot anchors');
  assert.ok(source.includes("const COMPOSER_SEAT_SESSION_SELECTOR = '[data-conversation-session]';"),
    'the seat scan must require the conversation-session subtree');
  // 矩形表的全局名必须两端逐字一致：页面读 `__DSHM_NATIVE_COMPOSER_SEAT_RECTS__`，
  // ArkUI 注入的也是同一个；夹具此前误写成 `__DSHM_NATIVE_PLUGIN_...`，导致所有槽
  // 都量不到矩形、逐槽回退，断言 `an external composer takeover must be ready` 语义失真。
  assert.ok(source.includes("const COMPOSER_SEATS_RECTS_GLOBAL = '__DSHM_NATIVE_COMPOSER_SEAT_RECTS__';"),
    'the page must read the exact rect global the ArkUI side injects');
  assert.ok(source.includes("COMPOSER_SEATS_SCOPE + ' #root{visibility:hidden!important}'"),
    'composer seats must hide only #root so body portals survive');
  assert.ok(source.includes("'composer-seat-native-fallback'"),
    'a registered official composer must fall back to the native composer');
  assert.ok(source.includes('composerSeatExternal(moduleName)'),
    'composer takeover must be gated by the external-module test');
  assert.ok(source.includes('composerSeatExternalContribution(node)'),
    'every non-takeover seat must require a real third-party contribution, including nested stock-root children');
  assert.ok(source.includes('composerSeatContributionProbe(state.sessionId)'),
    'the existing input-overlay snapshot must probe composer seats before a full-page surface is created');
  // 独立停靠槽：composer.dock 不再被简单排除在整卡接管表外，而必须走独立的命名槽常量、
  // 独立扫描器与独立快照字段；整卡 / bar 接管时由接管标记让它让位（绝不与整卡双绘）。
  assert.ok(source.includes("const COMPOSER_DOCK_SEAT = 'conversation.composer.dock';"),
    'composer.dock must be a named standalone seat id');
  assert.ok(source.includes('function scanComposerDockSeat(sessionId, rects, takeover) {'),
    'composer.dock must be scanned by its own standalone seat scanner');
  assert.ok(source.includes("const COMPOSER_DOCK_MAX_HEIGHT = 240;"),
    'composer.dock must carry an explicit 240vp height bound');
  const composerDefsStart = source.indexOf('const COMPOSER_SEAT_DEFS = [');
  const composerDefsEnd = source.indexOf('];', composerDefsStart);
  assert.ok(composerDefsStart >= 0 && composerDefsEnd > composerDefsStart,
    'COMPOSER_SEAT_DEFS must stay an explicit table');
  const composerDefsBlock = source.slice(composerDefsStart, composerDefsEnd);
  assert.equal(composerDefsBlock.includes('conversation.composer.dock'), false,
    'composer.dock must never become a duplicate entry inside COMPOSER_SEAT_DEFS');
  assert.ok(source.includes("if (takeover) { entry.error = 'composer-seat-superseded'; return entry; }"),
    'composer.dock must yield when a whole-card or bar takeover is active');
  assert.ok(source.includes("COMPOSER_SEATS_SCOPE + ' [data-dshm-composer-dock-root]{visibility:visible!important;")
    && source.includes('overflow-y:auto!important'),
  'composer.dock must isolate its root and scroll vertically when height is insufficient');
  assert.ok(source.includes('dock: { id: dock.id, ready: dock.ready, error: dock.error, width: dock.width, height: dock.height, module: dock.module },'),
    'the composer-seats snapshot must expose the standalone dock readout');
  // 契约 via 与真实渲染子树同向：hero.frame 是 scroll body 的 HOC 祖先，不能反过来挂 workspace；
  // model.options / pane 由 ModelSelect 在模型座内部 renderSlot，directoryFlow 由 WorkspacePicker
  // 在工作区座内部 renderSlot，才允许 via 父槽。
  const contractRow = (id) => slotContract.slots.find((row) => row.id === id);
  assert.equal(contractRow('conversation.hero.frame')?.via, undefined,
    'hero.frame wraps the scroll body and must not claim workspace as its carrier');
  assert.equal(contractRow('conversation.hero.frame')?.surface, 'native',
    'hero.frame has its own isolated native surface now');
  assert.equal(contractRow('conversation.hero.frame')?.mode, 'hero-frame',
    'hero.frame must use the dedicated hero-frame mode instead of borrowing composer-seats via');
  assert.equal(contractRow('conversation.hero.workspace.directoryFlow')?.via, 'conversation.hero.workspace',
    'directoryFlow is rendered inside the workspace picker');
  for (const id of ['conversation.input.model.options', 'conversation.input.model.pane']) {
    assert.equal(contractRow(id)?.via, 'conversation.input.model',
      `${id} is rendered inside the model seat component`);
  }

  // ── fake stock DOM：根 data-plugin 与子 [data-slot-item] data-plugin 都可控 ─────
  const makeBench = (sessionId, options = {}) => {
    const pinned = new Map();
    const pluginBySeat = new Map(slots.map((seat) => [seat, 'third-party-qa']));
    const itemPluginBySeat = new Map();
    const content = new Map();
    const items = new Map();
    const controls = new Map();
    const owner = { session: options.ownerSession === undefined ? sessionId : options.ownerSession };
    const heroRoots = options.heroRoots ?? [];
    const nodeFor = (seat) => {
      const style = {
        setProperty: (key, value) => { pinned.set(seat + ':' + key, value); },
        removeProperty: (key) => { pinned.delete(seat + ':' + key); },
      };
      const control = { tagName: 'BUTTON', textContent: 'third-party', getAttribute: () => null };
      const item = {
        tagName: 'DIV', textContent: '',
        get children() { return content.get(seat) ?? []; },
        getAttribute: (name) => name === 'data-plugin' ? (itemPluginBySeat.get(seat) ?? '')
          : name === 'data-slot-item' ? '' : null,
        querySelectorAll: (selector) => selector === '*' ? (content.get(seat) ?? []) : [],
      };
      content.set(seat, [control]);
      controls.set(seat, control);
      items.set(seat, item);
      return {
        style,
        getAttribute: (name) => name === 'data-plugin' ? (pluginBySeat.get(seat) ?? '')
          : name === 'data-slot' ? seat : null,
        closest: (selector) => selector === '[data-conversation-session]'
          ? { getAttribute: (name) => name === 'data-conversation-session'
            ? (owner.session.length > 0 ? owner.session : null) : null }
          : null,
        querySelectorAll: (selector) => {
          if (selector === '[data-slot-item]') return [item];
          if (selector === '[data-plugin],[data-slot],[data-slot-item]') return [item];
          if (selector === '*') return [item];
          return [];
        },
      };
    };
    const nodes = new Map(slots.map((seat) => [seat, nodeFor(seat)]));
    const rects = {};
    for (const seat of slots) { rects[seat] = { x: 10, y: 20, width: 100, height: 30 }; }
    const state = boot(source, MODE, {
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: sessionId,
        // 与 client.js / DesktopNativePluginSurface.ets 的真实全局逐字一致（无 PLUGIN 段）。
        __DSHM_NATIVE_COMPOSER_SEAT_RECTS__: rects,
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: () => 0,
        clearTimeout: () => {},
      },
      querySelectorAll: (selector) => {
        if (selector === '[data-conversation-content]') return heroRoots;
        const match = /\[data-slot="([^"]+)"\]/.exec(selector);
        if (match === null) return [];
        const node = nodes.get(match[1]);
        return node === undefined ? [] : [node];
      },
      documentBody: {},
    });
    return { api: state.api, state, pinned, pluginBySeat, itemPluginBySeat, content, items, controls, nodes, rects, owner, heroRoots };
  };

  const bench = makeBench('s');
  const { api, pinned, pluginBySeat, itemPluginBySeat, content, items, controls, nodes, rects, owner } = bench;
  let snapshot = api.snapshot();
  assert.equal(snapshot.mode, MODE);
  assert.equal(snapshot.sessionId, 's');
  const composerSeat = snapshot.seats.find((seat) => seat.id === 'conversation.composer');
  assert.equal(composerSeat.ready, true, 'an external composer takeover must be ready');
  const barSeat = snapshot.seats.find((seat) => seat.id === 'conversation.composer.bar');
  assert.equal(barSeat.ready, false, 'bar must yield to the whole composer takeover');
  assert.equal(barSeat.error, 'composer-seat-superseded');
  for (const seat of snapshot.seats.filter((entry) => entry.id !== 'conversation.composer'
    && entry.id !== 'conversation.composer.bar')) {
    assert.equal(seat.ready, true, `third-party seat ${seat.id} with content + rect must be ready`);
    assert.equal(seat.width, 100);
  }
  assert.equal(pinned.get('conversation.input.model:position'), 'fixed');

  // 官方 stock 根 + 子项也是官方：所有槽都必须回退原生，不能把模型 / 权限 / hero 盖掉。
  for (const seat of slots) {
    pluginBySeat.set(seat, '@deepseek-ai/dsh-client-ui-conversation');
    itemPluginBySeat.set(seat, '@deepseek-ai/dsh-client-ui-conversation');
  }
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'official stock content must never surface the seat surface');
  assert.ok(snapshot.seats.every((seat) => seat.ready === false
    && seat.error === 'composer-seat-native-fallback'),
  'official stock content must fall back to every native control');
  assert.equal(pinned.size, 0, 'official stock content must not pin any original subtree');
  pluginBySeat.set('conversation.composer', 'third-party-qa');

  // 根 stock + 子 [data-slot-item] 第三方真实内容：模型座仍要露出（嵌套贡献场景）。
  pluginBySeat.set('conversation.input.model', '@deepseek-ai/dsh-client-ui-model-selection');
  itemPluginBySeat.set('conversation.input.model', 'third-party-model-option');
  const nestedRoot = nodes.get('conversation.input.model');
  const nestedItems = nestedRoot.querySelectorAll('[data-plugin],[data-slot],[data-slot-item]');
  assert.equal(nestedItems.length, 1, 'fixture must expose the nested slot item');
  assert.equal(nestedItems[0].getAttribute('data-plugin'), 'third-party-model-option');
  assert.equal(nestedItems[0].children.length, 1, 'nested item must keep real children');
  snapshot = api.snapshot();
  const modelSeatAfterNested = snapshot.seats.find((seat) => seat.id === 'conversation.input.model');
  assert.equal(modelSeatAfterNested.ready, true,
    'a stock root with a third-party slot item must surface the seat: ' + JSON.stringify(modelSeatAfterNested));
  assert.equal(pinned.get('conversation.input.model:position'), 'fixed');
  // 同一个根、子项改回官方 / 内容为空：立即回退，不能把嵌套列表的 stock 行当成第三方贡献。
  itemPluginBySeat.set('conversation.input.model', '@deepseek-ai/dsh-client-ui-model-selection');
  snapshot = api.snapshot();
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.input.model').error,
    'composer-seat-native-fallback',
  'an official nested slot item must not surface the seat');
  assert.equal(pinned.get('conversation.input.model:position'), undefined);
  itemPluginBySeat.set('conversation.input.model', 'third-party-model-option');
  content.get('conversation.input.model').length = 0;
  snapshot = api.snapshot();
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.input.model').error,
    'composer-seat-empty',
  'an empty third-party item must not surface the seat');

  // 空注册：`[data-slot-item]` 只有一个空包装 / 组件 return null ⇒ 该槽不得 ready，
  // 也不能继续钉住上一拍的节点（否则透明 WebView 会留在原生控件上）。
  content.get('conversation.composer').length = 0;
  content.get('conversation.input.model').length = 0;
  snapshot = api.snapshot();
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.composer').ready, false,
    'an empty composer registration must not be ready');
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.composer').error,
    'composer-seat-empty');
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.input.model').error,
    'composer-seat-empty');
  assert.equal(pinned.get('conversation.input.model:position'), undefined,
    'an empty registration must release the previously pinned seat');
  content.get('conversation.composer').push(controls.get('conversation.composer'));
  content.get('conversation.input.model').push(controls.get('conversation.input.model'));
  snapshot = api.snapshot();
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.composer').ready, true,
    'the same node must recover once real registered content returns');
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.input.model').ready, true,
    'the nested third-party item must recover with its content');

  pluginBySeat.set('conversation.composer', '@deepseek-ai/dsh-client-ui-conversation');
  snapshot = api.snapshot();
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.composer').ready, false,
    'an official composer module must not take over');
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.composer').error,
    'composer-seat-native-fallback');
  pluginBySeat.set('conversation.composer', 'third-party-qa');
  pluginBySeat.set('conversation.input.placeholder', '@deepseek-ai/dsh-client-ui-conversation');
  snapshot = api.snapshot();
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.input.placeholder').error,
    'composer-seat-native-fallback',
  'an official placeholder chain must not surface the inline seat');
  pluginBySeat.set('conversation.input.placeholder', 'third-party-qa');
  for (const seat of slots) {
    pluginBySeat.set(seat, 'third-party-qa');
    itemPluginBySeat.set(seat, 'third-party-qa');
  }

  owner.session = 'other';
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.ok(snapshot.seats.every((seat) => seat.ready === false && seat.error === 'composer-seat-missing'),
    'a foreign session must not surface any seat');
  owner.session = 's';

  delete rects['conversation.input.model'];
  snapshot = api.snapshot();
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.input.model').error,
    'composer-seat-rect-missing');
  assert.equal(snapshot.seats.find((seat) => seat.id === 'conversation.input.permission').ready, true);

  // 新会话 hero：sessionId 尚为空时只认唯一 phase=hero 的无会话正文；会话内槽一律不认。
  const heroRoot = {
    getAttribute: (name) => name === 'data-conversation-session' ? null
      : name === 'data-content-phase' ? 'hero' : null,
    contains: () => true,
  };
  const emptyBench = makeBench('', { heroRoots: [heroRoot], ownerSession: '' });
  let emptySnapshot = emptyBench.api.snapshot();
  assert.equal(emptySnapshot.sessionId, '');
  assert.equal(emptySnapshot.seats.find((seat) => seat.id === 'conversation.hero.workspace').ready, true,
    'the blank hero may surface a third-party workspace seat without a session id');
  assert.equal(emptySnapshot.seats.find((seat) => seat.id === 'conversation.composer').error,
    'composer-seats-missing-session',
  'session-scoped composer seats must never surface in a blank hero');
  assert.equal(emptySnapshot.ready, true);
  // 空态里出现第二个无会话 hero 正文 ⇒ 不能挑一个，全部回退。
  emptyBench.heroRoots.push({
    getAttribute: (name) => name === 'data-conversation-session' ? null
      : name === 'data-content-phase' ? 'hero' : null,
    contains: () => true,
  });
  emptySnapshot = emptyBench.api.snapshot();
  assert.equal(emptySnapshot.ready, false, 'multiple blank hero roots must not surface any seat');
  assert.equal(emptySnapshot.seats.find((seat) => seat.id === 'conversation.hero.workspace').error,
    'composer-seat-missing');
  emptyBench.heroRoots.length = 1;
  // 同一个 hero 锚点若其实属于别的会话（closest 带非空 session）⇒ 空 id 也不得跨会话命中。
  emptyBench.owner.session = 'other';
  emptySnapshot = emptyBench.api.snapshot();
  assert.equal(emptySnapshot.ready, false, 'an empty session id must not adopt another session hero');
  emptyBench.owner.session = '';
  // 空 hero 只有官方 stock 内容 ⇒ 原生 hero 保持不动。
  emptySnapshot = emptyBench.api.snapshot();
  for (const seat of slots) { emptyBench.pluginBySeat.set(seat, '@deepseek-ai/dsh-client-ui-conversation'); }
  emptySnapshot = emptyBench.api.snapshot();
  assert.equal(emptySnapshot.ready, false, 'official blank hero content must keep the native hero');
  assert.equal(emptySnapshot.seats.find((seat) => seat.id === 'conversation.hero.workspace').error,
    'composer-seat-native-fallback');

  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS: string = 'composer-seats';"),
    'ArkUI must expose the composer-seats mode constant');
  assert.ok(nativeSource.includes('composerSeats: DesktopNativeSeatSnapshot[];'),
    'the ArkUI snapshot must declare composerSeats');
  assert.ok(nativeSource.includes('composerSeatContribution: boolean;'),
    'the ArkUI snapshot must carry the input-overlay seat contribution probe');
  assert.ok(nativeSource.includes('snapshot.composerSeatContribution'),
    'ArkUI must read the probe from the same input-overlay snapshot');
  assert.ok(nativeSource.includes('onComposerSeatProbe: (contribution: boolean) => void'),
    'ArkUI must expose a probe callback to the conversation pane');
  assert.ok(nativeSource.includes("composerSeatRects: string = '';"),
    'ArkUI must take the native seat rect map as a prop');
  assert.ok(nativeSource.includes('globalThis.__DSHM_NATIVE_COMPOSER_SEAT_RECTS__ = ${trimmed};'),
    'ArkUI must inject the rect map into the page under the exact global');
  assert.ok(nativeSource.includes("this.onComposerSeats(exact ? this.sessionId : '', ids);"),
    'ArkUI must publish the per-seat ready ids');
  assert.ok(paneSource.includes('DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS'),
    'the conversation pane must mount the composer-seats surface');
  assert.ok(paneSource.includes('this.composerSeatProbe && this.inputOverlaySurfaceMounted &&'),
    'the composer-seats WebView must stay unmounted until the input-overlay probe sees a third-party contribution');
  assert.ok(paneSource.includes('onComposerSeatProbe: (contribution: boolean): void =>'),
    'the conversation pane must consume the probe callback');
  assert.ok(paneSource.includes("this.composerSeatReady('conversation.input.model') ? Visibility.Hidden"),
    'the native model picker must yield to the original model seat');
  // 原生输入卡可见性必须是单一三态表达式：旧链路里两次 .visibility 后者覆盖前者，
  // 接管时被 Visible 覆盖导致整卡不隐藏。单表达式 + 单一调用，且接管时用 Hidden 保测量。
  const cardChainAnchor = ".key(this.hasConversationWidthAxis() ? 'desktopConversationWidthComposer' : 'desktopConversationComposerCard')";
  const cardChainStart = paneSource.indexOf(cardChainAnchor);
  const cardChainEnd = paneSource.indexOf('.onDrop((event: DragEvent): void => { this.dropAttachments(event); })', cardChainStart);
  assert.ok(cardChainStart >= 0 && cardChainEnd > cardChainStart,
    'the native composer card modifier chain must stay extractable');
  const cardChain = paneSource.slice(cardChainStart, cardChainEnd);
  const cardVisibilityCalls = [...cardChain.matchAll(/\.visibility\(/g)];
  assert.equal(cardVisibilityCalls.length, 1,
    'the native composer card chain must carry exactly one visibility modifier (no later override)');
  assert.ok(cardChain.includes('.visibility(this.composerCardVisibility())'),
    'the native composer card must use the single three-state visibility expression');
  const cardVisibilityBody = methodBodyOf(paneSource, 'private composerCardVisibility(): Visibility {').replace(/\s+/g, ' ');
  assert.ok(cardVisibilityBody.includes('if (!this.composerControlsVisible()) { return Visibility.None; }'),
    'the native composer card must be Visibility.None while composer controls are hidden');
  assert.ok(cardVisibilityBody.includes('return this.composerSeatTakeover() ? Visibility.Hidden : Visibility.Visible;'),
    'a real external takeover must use Visibility.Hidden (keeps layout, measurement and onAreaChange)');
  assert.equal(/Visibility\.None\s*:/.test(cardVisibilityBody), false,
    'a real external takeover must never collapse to Visibility.None');
  const cardInteractiveBody = methodBodyOf(paneSource, 'private composerCardInteractive(): boolean {').replace(/\s+/g, ' ');
  assert.ok(cardInteractiveBody.includes('return this.composerControlsVisible() && !this.composerSeatTakeover();'),
    'native composer interaction must shut off while controls are hidden or the card is taken over');
  assert.ok(cardChain.includes('.enabled(this.composerCardInteractive())'),
    'the native composer card must be disabled on takeover');
  assert.ok(cardChain.includes('.hitTestBehavior(this.composerCardInteractive() ? HitTestMode.Default : HitTestMode.None)'),
    'the native composer card must drop hit testing on takeover');
  assert.ok(cardChain.includes(".accessibilityLevel(this.composerCardInteractive() ? 'auto' : 'no-hide-descendants')"),
    'the native composer card must hide its accessibility subtree on takeover');
  assert.ok(cardChain.includes(".onKeyEvent((event: KeyEvent): boolean => this.composerCardInteractive() ? this.stopShortcutKey(event, 'composer') : false)"),
    'the native composer card must ignore shortcut keys on takeover');
  const cardVisibilityAt = cardChain.indexOf('.visibility(this.composerCardVisibility())');
  const cardAreaAt = cardChain.indexOf('.onAreaChange((_previous: Area, area: Area): void => {', cardVisibilityAt);
  assert.ok(cardVisibilityAt >= 0 && cardAreaAt > cardVisibilityAt &&
    cardChain.slice(cardAreaAt).includes("this.takeComposerSeatRect('conversation.composer', area);") &&
    cardChain.slice(cardAreaAt).includes("this.takeComposerSeatRect('conversation.composer.bar', area);"),
    'the card onAreaChange seat measurement must stay attached after visibility (Hidden keeps it alive on takeover)');
  assert.equal(cardChain.slice(cardVisibilityAt + 1).includes('.visibility('), false,
    'no later modifier in the native composer card chain may override visibility');
  // 逐槽原位接线：每一族在原生侧都要有实测矩形来源，控件才可能被钉回原位置。
  for (const seat of ['conversation.composer', 'conversation.composer.bar', 'conversation.input.model',
    'conversation.input.permission', 'conversation.input.plan', 'conversation.input.attachments',
    'conversation.input.activity', 'conversation.input.placeholder', 'conversation.hero.workspace',
    'conversation.hero.agentPreset', 'conversation.hero.brand.mark']) {
    assert.ok(paneSource.includes(`takeComposerSeatRect('${seat}'`),
      `the native ${seat} must report its original seat rect`);
  }
  // 有原生等价控件的槽：原版就绪即隐藏原生（未就绪立即回退）。
  for (const seat of ['conversation.input.model', 'conversation.input.permission', 'conversation.input.plan',
    'conversation.input.attachments', 'conversation.input.activity', 'conversation.hero.agentPreset',
    'conversation.hero.brand.mark']) {
    assert.ok(paneSource.includes(`composerSeatReady('${seat}')`),
      `the native ${seat} must yield to the original registered seat`);
  }
  // 停用 / 升级 / 换会话重载时，宿主必须收到空清单；否则上一轮 ready 清单常驻，
  // 原生输入区控件不回退（`publishComposerSeats` 的“空 === 空”提前返回会吞掉通知）。
  const restartProjectionBody = methodBodyOf(nativeSource, 'private restart(): void {');
  assert.ok(restartProjectionBody.includes("    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {\n" +
    "      this.onComposerSeats('', '');\n    }") ||
    restartProjectionBody.includes('this.revokeComposerProjection();'),
  'a composer-seats restart must push the empty ready list to the host');
  // 空注册 / 无精确命中矩形时 a11y、键盘焦点与命中都要收回，不能留下空壳 WebView 抢焦点或吞点击。
  for (const method of ['private webAccessible(): boolean {', 'private webFocusable(): boolean {']) {
    const body = methodBodyOf(nativeSource, method);
    assert.ok(body.includes('if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {\n' +
      '      return this.bodyReady && this.composerSeatHitRects.length > 0;\n    }'),
    'empty composer seats must not stay accessible or focusable: ' + method);
  }
  // 空注册是正常结论：外壳保持 READY（不落失败卡），但正文 / 命中严格按 bodyReady 收敛。
  assert.ok(nativeSource.includes('const exactSeatSession: boolean = this.sessionId.trim().length > 0 && snapshot.sessionId === this.sessionId;') &&
    nativeSource.includes('this.bodyReady = exactSeatSession && snapshot.ready;'),
  'an exact empty composer seat snapshot must stay non-failing while hidden');
  assert.ok(nativeSource.includes("if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {\n" +
    '      return this.bodyReady ? 1 : 0;\n    }'),
  'empty composer seats must keep the Web surface fully transparent');
  assert.ok(nativeSource.includes("if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {\n" +
    '      return this.bodyReady && this.composerSeatHitRects.length > 0 ? HitTestMode.Default : HitTestMode.None;\n    }'),
  'empty composer seats / missing exact hit rects must keep the Web surface non-interactive');
  // 空注册不得留 WebView 遮挡：ready 清单为空时透明且不接命中，页面仍保持挂载（不重复加载）。
  assert.ok(paneSource.includes("@Prop @Watch('pluginEpochChanged') pluginEpoch: number = 0;"),
    'the pane must watch the plugin epoch so a disable falls back immediately');
  // 逐字锚定注释会被无关文案调整打红，这里按**方法体**判定：四类探针 + 节点通道复原
  // + 用户族注册结论作废，一条都不能少（谁被删掉，停用 / 换会话后原生控件就不再回退）。
  const epochBody = methodBodyOf(paneSource, 'private pluginEpochChanged(): void {');
  for (const line of [
    'if (this.composerSeatReadyIds.length > 0) { this.composerSeatReadyIds = []; }',
    'if (this.composerSeatProbe) { this.composerSeatProbe = false; }',
    'if (this.heroFrameProbe) { this.heroFrameProbe = false; }',
    'if (this.composerSeatSurfaceMounted) { this.composerSeatSurfaceMounted = false; }',
    'this.resetNodeLaneSlots();',
    'this.resetUserNodeSlots();',
  ]) {
    assert.ok(epochBody.includes(line),
      'the pane must clear its ready seat list and probe on a plugin change');
  }
  assert.ok(paneSource.includes('.opacity(this.composerSeatReadyIds.length > 0 ? 1 : 0)'),
    'an empty composer seat list must make the Web surface fully transparent');
  assert.ok(paneSource.includes('.hitTestBehavior(this.composerSeatReadyIds.length > 0 ? HitTestMode.Transparent : HitTestMode.None)'),
    'an empty composer seat list must stop the Web surface from taking hits');

  for (const stop of bench.state.cleanups) stop();
  for (const stop of emptyBench.state.cleanups) stop();
}

/*
 * 独立 composer.dock 停靠槽（mode composer-seats + input-overlay 高度上报）：
 *   · 真实 DOM 形状：list 槽根 [data-slot="conversation.composer.dock"] 本身无 data-plugin，
 *     内部是多个 [data-slot-item]，官方 activity/usage 与第三方按钮相邻；
 *   · 只有有真实内容的第三方 item 才被投影，官方相邻项绝不被投影；官方高度也不参与计高；
 *   · 空组件 / 官方 / 错会话 / 重复锚点逐项回退，卸载摘掉投影并撤桥；
 *   · 输入浮层同页快照给出 composerDockHeight（0..240vp，仅精确会话 + 可见第三方贡献 > 0，
 *     超限夹到上限；高度不足时页面内滚动）；同一探测点亮既有 composerSeatContribution；
 *   · composer-seats 快照里 dock 独立 ready 且有矩形；整卡 / bar 接管时 dock 让位（不双绘）；
 *   · ArkUI 解析 composerDockHeight 并回调 onComposerDockHeight(session,height)，原生输入卡
 *     让出高度、上报矩形，且只有真实可见且 ready 才接收矩形内点击。
 */
function checkComposerDockSeat(source, nativeSource = nativeSurface, paneSource = conversationPane) {
  const DOCK = 'conversation.composer.dock';
  const OFFICIAL = '@deepseek-ai/dsh-client-ui-chat';
  const THIRD = 'third-party-qa';

  assert.ok(source.includes('240'),
    'the page snapshot must bound composerDockHeight to the 240vp cap');
  assert.ok(/overflow(-y)?\s*[:=]\s*['"]?auto|overflowY\s*[:=]\s*['"]?auto/.test(source),
    'composer.dock must stay scrollable when the available height is below its content height');

  /** 真实 DOM 形状的假节点：属性、样式写日志、子元素、矩形 / 滚动高度都按同一份配置。 */
  function makeDockBench(options = {}) {
    const session = options.session === undefined ? 's' : options.session;
    const ownerSession = options.ownerSession === undefined ? session : options.ownerSession;
    const styleLog = new Map();
    const attrLog = new Map();
    const owner = {
      tagName: 'MAIN',
      closest: () => null,
      querySelectorAll: () => [],
      getAttribute: (name) => name === 'data-conversation-session'
        ? (ownerSession.length > 0 ? ownerSession : null) : null,
      setAttribute() {}, removeAttribute() {}, hasAttribute: () => false,
      style: { setProperty() {}, removeProperty() {} },
    };
    const elements = {};
    const recordStyle = (node, key, value) => {
      if (!styleLog.has(node)) styleLog.set(node, new Map());
      styleLog.get(node).set(key, value);
    };
    const recordAttr = (node, key, value) => {
      if (!attrLog.has(node)) attrLog.set(node, new Map());
      attrLog.get(node).set(key, value);
    };
    const descendantsOf = (node) => {
      const out = [];
      for (const child of node.children ?? []) {
        out.push(child);
        out.push(...descendantsOf(child));
      }
      return out;
    };
    const makeElement = (spec) => {
      const attributes = new Map(Object.entries(spec.attrs ?? {}));
      const styleProps = new Map();
      const node = {
        tagName: spec.tagName ?? 'DIV',
        textContent: spec.textContent ?? '',
        children: spec.children ?? [],
        __styleProps: styleProps,
        __attributes: attributes,
        style: {
          setProperty(key, value) { styleProps.set(key, value); recordStyle(node, key, value); },
          removeProperty(key) { styleProps.delete(key); recordStyle(node, key, null); },
          getPropertyValue(key) { return styleProps.get(key) ?? ''; },
        },
        getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
        hasAttribute(name) { return attributes.has(name); },
        setAttribute(name, value) { attributes.set(name, String(value)); recordAttr(node, name, value); },
        removeAttribute(name) { attributes.delete(name); recordAttr(node, name, null); },
        closest(selector) { return selector === '[data-conversation-session]' ? owner : null; },
        querySelectorAll(selector) {
          if (selector === '*' || selector === '* *') return descendantsOf(node);
          if (/\[data-slot-item\]/.test(selector)) return node.__items ?? [];
          if (/\[data-plugin\]/.test(selector)) return node.__items ?? [];
          if (/\[data-slot(?:\]|,)/.test(selector)) return [];
          return [];
        },
        getBoundingClientRect() {
          const width = spec.width ?? 100;
          const height = spec.height ?? 0;
          return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height };
        },
        get scrollHeight() { return spec.height ?? 0; },
        get clientHeight() { return spec.height ?? 0; },
        get offsetHeight() { return spec.height ?? 0; },
        get offsetWidth() { return spec.width ?? 100; },
      };
      return node;
    };
    const officialHeight = options.officialHeight ?? 500;
    const thirdHeight = options.thirdHeight ?? 36;
    const officialEmpty = options.officialEmpty === true;
    const officialButton = officialEmpty
      ? makeElement({ tagName: 'BUTTON', textContent: '', width: 0, height: 0, children: [] })
      : makeElement({ tagName: 'BUTTON', textContent: 'Usage', width: 60, height: officialHeight });
    const officialItem = makeElement({
      tagName: 'DIV', attrs: { 'data-plugin': OFFICIAL, 'data-slot-item': '' },
      children: officialEmpty ? [] : [officialButton], height: officialEmpty ? 0 : officialHeight,
    });
    officialItem.__items = [];
    elements.officialButton = officialButton;
    elements.officialItem = officialItem;

    const dockChildren = [officialItem];
    let thirdItem = null;
    let thirdButton = null;
    if (options.third !== false) {
      if (options.thirdEmpty === true) {
        thirdItem = makeElement({
          tagName: 'DIV', attrs: { 'data-plugin': THIRD, 'data-slot-item': '' },
          children: [], textContent: '', height: 0,
        });
      } else {
        thirdButton = makeElement({
          tagName: 'BUTTON', textContent: 'QA dock', width: 96, height: thirdHeight,
        });
        thirdItem = makeElement({
          tagName: 'DIV', attrs: { 'data-plugin': THIRD, 'data-slot-item': '' },
          children: [thirdButton], height: thirdHeight,
        });
      }
      thirdItem.__items = [];
      dockChildren.push(thirdItem);
    }
    elements.thirdItem = thirdItem;
    elements.thirdButton = thirdButton;

    const makeDockAnchor = () => {
      const anchor = makeElement({
        tagName: 'DIV', attrs: { 'data-slot': DOCK },
        children: dockChildren.slice(), height: options.anchorHeight ?? 600,
      });
      anchor.__items = dockChildren.slice();
      return anchor;
    };
    const dockAnchor = makeDockAnchor();
    elements.dockAnchor = dockAnchor;
    const anchors = [dockAnchor];
    if (options.duplicateDock === true) anchors.push(makeDockAnchor());

    for (const seat of options.takeoverSeats ?? []) {
      const child = makeElement({ tagName: 'BUTTON', textContent: 'Original ' + seat, width: 120, height: 64 });
      const anchor = makeElement({
        tagName: 'DIV', attrs: { 'data-slot': seat, 'data-plugin': THIRD },
        children: [child], height: 64,
      });
      anchor.__items = [];
      anchors.push(anchor);
      elements[seat] = anchor;
    }

    const rects = {};
    for (const def of options.rects ?? []) rects[def.id] = { ...def.rect };
    if (options.omitDockRect !== true) {
      rects[DOCK] = options.dockRect ?? { x: 12, y: 300, width: 120, height: 36 };
    }
    for (const seat of options.takeoverSeats ?? []) {
      rects[seat] = { x: 12, y: 260, width: 320, height: 64 };
    }

    const queryAll = (selector) => {
      if (selector === '[data-conversation-content]') return [];
      const match = /^\[data-slot="([^"]+)"\]$/.exec(selector);
      if (match !== null) {
        return anchors.filter((anchor) => anchor.getAttribute('data-slot') === match[1]);
      }
      if (selector.includes('[data-slot-item]')) {
        return anchors.flatMap((anchor) => anchor.__items ?? []);
      }
      return [];
    };
    const globals = {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: session,
      __DSHM_NATIVE_COMPOSER_SEAT_RECTS__: rects,
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 0,
      clearTimeout: () => {},
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    };
    return {
      session, ownerSession, anchors, dockAnchor, officialItem, officialButton, thirdItem, thirdButton,
      elements, rects, styleLog, attrLog, globals, queryAll,
    };
  }

  /** 只认被投影出来（固定定位 / 显式可见 / 隔离标记）；官方隐藏标记不算投影。 */
  const projected = (node) => {
    if (node === null || node === undefined) return false;
    const attrs = node.__attributes;
    if (attrs !== undefined) {
      if (attrs.has('data-dshm-composer-dock-hide')) return false;
      if (attrs.has('data-dshm-composer-dock-root') || attrs.has('data-dshm-composer-dock-show') ||
        attrs.has('data-dshm-composer-seat-item')) return true;
    }
    const props = node.__styleProps;
    if (props === undefined) return false;
    const position = String(props.get('position') ?? '');
    if (position === 'fixed' || position === 'absolute') return true;
    if (String(props.get('visibility') ?? '') === 'visible') return true;
    if (/^(block|flex|inline-block)$/.test(String(props.get('display') ?? ''))) return true;
    if (props.has('z-index')) return true;
    const descriptor = String(props.get('transform') ?? '');
    return descriptor.length > 0 && descriptor !== 'none';
  };

  const bootSeats = (bench) => boot(source, 'composer-seats', {
    globals: bench.globals,
    querySelectorAll: bench.queryAll,
    documentBody: {},
  });
  const bootOverlay = (bench) => boot(source, 'input-overlay', {
    globals: bench.globals,
    querySelectorAll: bench.queryAll,
    querySelector: () => null,
    documentBody: {},
  });

  // ── 正例：真实列表槽形状，第三方有内容 item 与官方相邻 ───────────────────────
  const bench = makeDockBench();
  const seatsState = bootSeats(bench);
  let snapshot = seatsState.api.snapshot();
  assert.equal(snapshot.mode, 'composer-seats');
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.ready, true, 'a real third-party dock item must surface the seat');
  const dockSeat = snapshot.seats.find((seat) => seat.id === DOCK);
  assert.ok(dockSeat !== undefined, 'composer.dock must be reported as its own seat');
  assert.equal(dockSeat.ready, true, 'the independent dock seat must be ready with content + rect');
  assert.equal(dockSeat.error, '');
  assert.equal(dockSeat.width, 120, 'the dock seat must carry its measured width');
  assert.equal(dockSeat.height, 36, 'the dock seat must carry its measured height');
  assert.equal(snapshot.dock.id, DOCK, 'the snapshot must expose the standalone dock readout');
  assert.equal(snapshot.dock.ready, true, 'the standalone dock readout must be ready');
  assert.equal(snapshot.dock.error, '');
  assert.equal(bench.dockAnchor.__attributes.get('data-dshm-composer-dock-root'), '',
    'the dock list root must be isolated with the dock root marker');
  assert.equal(bench.thirdItem.__attributes.get('data-dshm-composer-dock-show'), '',
    'the visible third-party dock item must be marked shown');
  assert.equal(bench.officialItem.__attributes.get('data-dshm-composer-dock-hide'), '',
    'the adjacent official dock item must be marked hidden instead of projected');
  assert.equal(projected(bench.dockAnchor) || projected(bench.thirdItem) || projected(bench.thirdButton), true,
    'the third-party dock item must be projected into the native dock slot');
  assert.equal(projected(bench.officialItem) || projected(bench.officialButton), false,
    'the adjacent official dock item must never be projected');
  assert.equal(bench.officialItem.__attributes.get('data-plugin'), OFFICIAL,
    'the official sibling must stay untouched in the original DOM');

  // 输入浮层同页探测：同一份快照必须带出 composerDockHeight，且只按第三方高度计。
  const overlay = bootOverlay(bench);
  let overlaySnapshot = overlay.api.snapshot();
  assert.equal(overlay.api.mode, 'input-overlay');
  assert.equal(overlaySnapshot.composerSeatContribution, true,
    'the existing input-overlay probe must fire for a visible third-party dock item');
  assert.equal(typeof overlaySnapshot.composerDockHeight, 'number',
    'input-overlay snapshot must report a numeric composerDockHeight');
  assert.ok(Number.isFinite(overlaySnapshot.composerDockHeight) && overlaySnapshot.composerDockHeight > 0,
    'a visible third-party dock item must report a positive height');
  assert.ok(overlaySnapshot.composerDockHeight <= 240,
    'composerDockHeight must stay within the 240vp cap');
  assert.ok(overlaySnapshot.composerDockHeight <= 120,
    'the official sibling height must never inflate composerDockHeight');
  for (const stop of overlay.cleanups) stop();
  for (const stop of seatsState.cleanups) stop();

  // 高度不足 / 超限：上限内收敛（页面内可滚动），绝不把输入卡撑爆。
  const tallBench = makeDockBench({ thirdHeight: 900, officialHeight: 30 });
  const tallOverlay = bootOverlay(tallBench);
  const tallSnapshot = tallOverlay.api.snapshot();
  assert.equal(tallSnapshot.composerSeatContribution, true);
  assert.ok(tallSnapshot.composerDockHeight > 0 && tallSnapshot.composerDockHeight <= 240,
    'an oversized dock must clamp into the 0..240vp range');
  assert.ok(tallSnapshot.composerDockHeight < 900,
    'the oversized content height must never pass through unclamped');
  for (const stop of tallOverlay.cleanups) stop();

  // ── 反例：空组件 / 官方 / 错会话 / 重复锚点 ────────────────────────────────
  const negatives = [
    { label: 'empty third-party dock component', options: { thirdEmpty: true, officialEmpty: true },
      error: 'composer-seat-empty' },
    { label: 'empty third-party item beside stock official content', options: { thirdEmpty: true },
      error: 'composer-seat-native-fallback' },
    { label: 'official-only dock list', options: { third: false },
      error: 'composer-seat-native-fallback' },
    { label: 'wrong session dock list', options: { ownerSession: 'other' },
      error: 'composer-seat-missing' },
    { label: 'duplicate dock anchors', options: { duplicateDock: true },
      error: 'composer-seat-ambiguous' },
  ];
  for (const entry of negatives) {
    const negativeBench = makeDockBench(entry.options);
    const negativeSeats = bootSeats(negativeBench);
    const negativeSnapshot = negativeSeats.api.snapshot();
    const negativeDock = negativeSnapshot.dock;
    assert.equal(negativeDock.id, DOCK, 'the standalone dock readout must stay listed for ' + entry.label);
    assert.equal(negativeDock.ready, false, entry.label + ' must not make the dock seat ready');
    assert.equal(negativeDock.error, entry.error, entry.label + ' must report the exact fallback reason');
    assert.equal(negativeSnapshot.seats.some((seat) => seat.id === DOCK), false,
      entry.label + ' must not publish the dock into the ready seat list');
    assert.equal(negativeSnapshot.ready, false, entry.label + ' must not surface any seat surface');
    const negativeOverlay = bootOverlay(negativeBench);
    const negativeOverlaySnapshot = negativeOverlay.api.snapshot();
    assert.equal(negativeOverlaySnapshot.composerSeatContribution, false,
      entry.label + ' must not trigger the composer seat contribution probe');
    assert.equal(negativeOverlaySnapshot.composerDockHeight, 0,
      entry.label + ' must report zero composerDockHeight');
    for (const stop of negativeOverlay.cleanups) stop();
    for (const stop of negativeSeats.cleanups) stop();
  }

  // ── 整卡 / bar 接管：独立 dock 必须让位，不能把同一行画两遍 ──────────────────
  for (const seat of ['conversation.composer', 'conversation.composer.bar']) {
    const takeoverBench = makeDockBench({ takeoverSeats: [seat] });
    const takeoverState = bootSeats(takeoverBench);
    const takeoverSnapshot = takeoverState.api.snapshot();
    assert.equal(takeoverSnapshot.seats.find((entry) => entry.id === seat).ready, true,
      'the ' + seat + ' takeover must be ready in this fixture');
    const takeoverDock = takeoverSnapshot.dock;
    assert.equal(takeoverDock.id, DOCK, 'the dock readout must stay visible during a takeover');
    assert.equal(takeoverDock.ready, false,
      'a ' + seat + ' takeover must supersede the standalone dock seat');
    assert.equal(takeoverDock.error, 'composer-seat-superseded',
      'a superseded dock seat must report why it yielded');
    assert.equal(takeoverSnapshot.seats.some((entry) => entry.id === DOCK), false,
      'a superseded dock must not enter the ready seat list');
    assert.equal(projected(takeoverBench.dockAnchor) || projected(takeoverBench.thirdItem) ||
      projected(takeoverBench.thirdButton), false,
    'a superseded dock must not stay projected over the whole-card takeover');
    for (const stop of takeoverState.cleanups) stop();
  }

  // ── 卸载：撤桥、撤根属性、摘掉投影样式 ──────────────────────────────────────
  const unloadBench = makeDockBench();
  const unloadState = bootSeats(unloadBench);
  assert.equal(unloadState.api.snapshot().dock.ready, true,
    'the unload fixture must start projected');
  assert.equal(projected(unloadBench.dockAnchor) || projected(unloadBench.thirdItem) ||
    projected(unloadBench.thirdButton), true, 'the unload fixture must start with a projection');
  for (const stop of unloadState.cleanups) stop();
  assert.equal(unloadState.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined,
    'unmount must withdraw the composer-seats bridge');
  assert.equal(unloadState.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'unmount must remove the surface mode attribute');
  assert.equal(projected(unloadBench.dockAnchor) || projected(unloadBench.thirdItem) ||
    projected(unloadBench.thirdButton), false, 'unmount must release the projected dock item');

  // ── 真实原版 display:contents DOM：根 / [data-slot-item] 自身零矩形，内容由内层真实按钮显形 ──
  function makeRealDockBench(options = {}) {
    const session = options.session ?? 's';
    const styleLog = new Map();
    const attrLog = new Map();
    let fixedAncestor = null;
    let ancestorTop = options.ancestorTop ?? 64;
    const recordStyle = (node, key, value) => {
      if (!styleLog.has(node)) styleLog.set(node, new Map());
      styleLog.get(node).set(key, value);
      // 模拟真实页面的布局回流：position:fixed 落地后包含块祖先被下推 22px（748 → 770）；
      // 撤销 position 后祖先回到原始偏移。
      if (fixedAncestor !== null && node.parentElement === fixedAncestor
        && key === 'position' && options.ancestorSettledTop !== undefined) {
        if (String(value) === 'fixed') {
          fixedAncestor.__layout = { ...fixedAncestor.__layout, top: options.ancestorSettledTop };
        } else if (value === null) {
          fixedAncestor.__layout = { ...fixedAncestor.__layout, top: ancestorTop };
        }
      }
    };
    const recordAttr = (node, key, value) => {
      if (!attrLog.has(node)) attrLog.set(node, new Map());
      attrLog.get(node).set(key, value);
    };
    const nodeDisplay = (node) => {
      if (node === null || node === undefined || node.__styleProps === undefined) return 'block';
      const inline = node.__styleProps.get('display');
      return typeof inline === 'string' && inline.length > 0 ? inline : 'block';
    };
    const nodeVisibility = (node) => {
      for (let current = node; current !== null && current !== undefined; current = current.parentElement) {
        const props = current.__styleProps;
        if (props !== undefined) {
          if (props.get('display') === 'none' || props.get('visibility') === 'hidden' || props.get('opacity') === '0') {
            return 'hidden';
          }
        }
      }
      return 'visible';
    };
    const hiddenByAncestor = (node) => {
      for (let current = node; current !== null && current !== undefined; current = current.parentElement) {
        if (nodeDisplay(current) === 'none') return true;
      }
      return false;
    };
    const zeroRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
    const matchesCompound = (node, compound) => {
      if (node === null || node === undefined) return false;
      let text = compound.trim();
      if (text.length === 0) return false;
      const notPattern = /:not\(([^)]*)\)/g;
      let notMatch;
      while ((notMatch = notPattern.exec(text)) !== null) {
        if (matchesCompound(node, notMatch[1])) return false;
      }
      text = text.replace(/:not\([^)]*\)/g, '');
      if (text === '*') return true;
      const tag = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(text);
      if (tag !== null && node.tagName !== tag[1].toUpperCase()) return false;
      const attrPattern = /\[([^\]]+)\]/g;
      let attrMatch;
      let attrCount = 0;
      while ((attrMatch = attrPattern.exec(text)) !== null) {
        attrCount += 1;
        const body = attrMatch[1];
        const equal = body.search(/[=^$*~|]?=/);
        if (equal < 0) {
          if (!node.hasAttribute(body.trim())) return false;
          continue;
        }
        const operator = body[equal] === '=' ? '=' : body.slice(equal, body.indexOf('=', equal) + 1);
        const nameEnd = body[equal] === '=' ? equal : equal;
        const name = body.slice(0, nameEnd).trim();
        let expected = body.slice(body.indexOf('=', equal) + 1).trim();
        if ((expected.startsWith('"') && expected.endsWith('"')) || (expected.startsWith("'") && expected.endsWith("'"))) {
          expected = expected.slice(1, -1);
        }
        const actual = node.getAttribute(name);
        if (actual === null) return false;
        if (operator === '=' && actual !== expected) return false;
        if (operator === '^=' && !actual.startsWith(expected)) return false;
        if (operator === '$=' && !actual.endsWith(expected)) return false;
        if (operator === '*=' && !actual.includes(expected)) return false;
      }
      if (tag === null && attrCount === 0 && text.length > 0) return false;
      return true;
    };
    const matchesSelector = (node, selector) => {
      const alternatives = String(selector).split(',').map((part) => part.trim()).filter((part) => part.length > 0);
      for (const alternative of alternatives) {
        const parts = alternative.split(/\s+/).filter((part) => part.length > 0);
        if (parts.length === 0) continue;
        let partIndex = parts.length - 1;
        if (!matchesCompound(node, parts[partIndex])) continue;
        partIndex -= 1;
        let ancestor = node.parentElement;
        while (partIndex >= 0 && ancestor !== null && ancestor !== undefined) {
          if (matchesCompound(ancestor, parts[partIndex])) partIndex -= 1;
          ancestor = ancestor.parentElement;
        }
        if (partIndex < 0) return true;
      }
      return false;
    };
    const makeRealElement = (spec) => {
      const attributes = new Map(Object.entries(spec.attrs ?? {}));
      const styleProps = new Map();
      for (const [key, value] of Object.entries(spec.style ?? {})) styleProps.set(key, String(value));
      const children = [];
      const node = {
        tagName: (spec.tag ?? 'DIV').toUpperCase(),
        hidden: spec.hidden === true,
        children,
        parentElement: null,
        __styleProps: styleProps,
        __attributes: attributes,
        __layout: spec.layout ?? null,
        __text: spec.text ?? '',
        get parentNode() { return this.parentElement; },
        get firstElementChild() { return this.children.length > 0 ? this.children[0] : null; },
        get lastElementChild() { return this.children.length > 0 ? this.children[this.children.length - 1] : null; },
        get childElementCount() { return this.children.length; },
        get textContent() {
          const parts = [];
          if (this.__text.length > 0) parts.push(this.__text);
          for (const child of this.children) {
            const value = child.textContent;
            if (value.length > 0) parts.push(value);
          }
          return parts.join(' ');
        },
        set textContent(value) { this.__text = String(value); },
        getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
        hasAttribute(name) { return attributes.has(name); },
        setAttribute(name, value) { attributes.set(name, String(value)); recordAttr(node, name, value); },
        removeAttribute(name) { attributes.delete(name); recordAttr(node, name, null); },
        matches(selector) { return matchesSelector(node, selector); },
        closest(selector) {
          for (let current = node; current !== null && current !== undefined; current = current.parentElement) {
            if (matchesSelector(current, selector)) return current;
          }
          return null;
        },
        contains(other) {
          for (let current = other; current !== null && current !== undefined; current = current.parentElement) {
            if (current === node) return true;
          }
          return false;
        },
        querySelectorAll(selector) {
          const out = [];
          const walk = (parent) => {
            for (const child of parent.children) {
              if (matchesSelector(child, selector)) out.push(child);
              walk(child);
            }
          };
          walk(node);
          return out;
        },
        querySelector(selector) {
          const list = node.querySelectorAll(selector);
          return list.length > 0 ? list[0] : null;
        },
        getBoundingClientRect() {
          if (hiddenByAncestor(node) || nodeDisplay(node) === 'contents') return zeroRect();
          if (typeof node.__physicalRect === 'function') return node.__physicalRect();
          const layout = node.__layout;
          if (layout === null || layout === undefined) return zeroRect();
          const width = Number(layout.width ?? 0);
          const height = Number(layout.height ?? 0);
          const left = Number(layout.left ?? layout.x ?? 0);
          const top = Number(layout.top ?? layout.y ?? 0);
          return { x: left, y: top, left, top, right: left + width, bottom: top + height, width, height };
        },
        get scrollHeight() { return this.getBoundingClientRect().height; },
        get clientHeight() { return this.getBoundingClientRect().height; },
        get offsetHeight() { return this.getBoundingClientRect().height; },
        get offsetWidth() { return this.getBoundingClientRect().width; },
        addEventListener() {}, removeEventListener() {},
      };
      const style = {
        setProperty(key, value) {
          styleProps.set(key, String(value));
          recordStyle(node, key, value);
        },
        removeProperty(key) {
          styleProps.delete(key);
          recordStyle(node, key, null);
        },
        getPropertyValue(key) { return styleProps.has(key) ? styleProps.get(key) : ''; },
      };
      for (const [property, key] of [['display', 'display'], ['visibility', 'visibility'],
        ['pointerEvents', 'pointer-events'], ['position', 'position'], ['opacity', 'opacity'],
        ['overflow', 'overflow'], ['overflowY', 'overflow-y'], ['zIndex', 'z-index']]) {
        Object.defineProperty(style, property, {
          get: () => (styleProps.has(key) ? styleProps.get(key) : ''),
          set: (value) => { styleProps.set(key, String(value)); recordStyle(node, key, value); },
        });
      }
      node.style = style;
      for (const childSpec of spec.children ?? []) {
        const child = childSpec !== null && typeof childSpec === 'object' && childSpec.__attributes instanceof Map
          ? childSpec : makeRealElement(childSpec);
        child.parentElement = node;
        children.push(child);
      }
      return node;
    };
    const contents = { display: 'contents' };
    const button = (label, height, width = 96, left = 12, top = 300) => makeRealElement({
      tag: 'BUTTON', text: label, layout: { left, top, width, height },
    });
    const directItem = (plugin, children = [], display = 'contents') => makeRealElement({
      attrs: { 'data-plugin': plugin, 'data-slot-item': '' },
      style: display === 'none' ? { display: 'none' } : contents,
      children,
    });
    const nestedSlot = (slotId, children) => makeRealElement({
      attrs: { 'data-slot': slotId }, style: contents, children,
    });
    const refs = {};
    const dockChildren = [];
    if (options.official !== false) {
      const officialChildren = [button('Usage', options.officialHeight ?? 44, 60, 12, 250)];
      if (options.officialNestedThird === true) {
        refs.embeddedButton = button('Embedded third party', options.embeddedHeight ?? 100, 140, 12, 300);
        refs.embeddedItem = directItem(THIRD, [refs.embeddedButton]);
        officialChildren.push(nestedSlot('third-party.embedded.slot', [refs.embeddedItem]));
      }
      refs.officialItem = directItem(OFFICIAL, officialChildren);
      dockChildren.push(refs.officialItem);
    }
    if (options.thirdEmpty === true) {
      refs.thirdItem = directItem(THIRD, []);
      dockChildren.push(refs.thirdItem);
    } else if (options.thirdDisplay === 'none') {
      refs.thirdButton = button('QA dock', options.thirdHeight ?? 28, 96, 12, 300);
      refs.thirdItem = directItem(THIRD, [refs.thirdButton], 'none');
      dockChildren.push(refs.thirdItem);
    } else if (options.third !== false) {
      refs.thirdButton = button('QA dock', options.thirdHeight ?? 28, 96, 12, 300);
      const thirdChildren = [refs.thirdButton];
      if (options.nestedInThird === true) {
        refs.nestedThirdButton = button('Nested third', options.nestedThirdHeight ?? 22, 80, 12, 300);
        refs.nestedThirdItem = directItem(THIRD, [refs.nestedThirdButton]);
        refs.nestedOfficialButton = button('Nested official', options.nestedOfficialHeight ?? 24, 70, 12, 300);
        refs.nestedOfficialItem = directItem(OFFICIAL, [refs.nestedOfficialButton]);
        thirdChildren.push(nestedSlot('third-party.inner.slot', [refs.nestedThirdItem, refs.nestedOfficialItem]));
      }
      refs.thirdItem = directItem(THIRD, thirdChildren);
      dockChildren.push(refs.thirdItem);
    }
    if (options.hiddenThirdHeight !== undefined) {
      refs.hiddenThirdButton = button('Hidden dock', options.hiddenThirdHeight, 96, 12, 300);
      refs.hiddenThirdItem = directItem(THIRD, [refs.hiddenThirdButton], 'none');
      dockChildren.push(refs.hiddenThirdItem);
    }
    const dockAnchor = makeRealElement({ attrs: { 'data-slot': DOCK }, style: contents, children: dockChildren });
    const owner = makeRealElement({
      tag: 'MAIN', attrs: { 'data-conversation-session': session }, children: [dockAnchor],
    });
    dockAnchor.parentElement = owner;
    if (options.fixedAncestor === true) {
      fixedAncestor = makeRealElement({
        tag: 'DIV', attrs: { 'data-dshm-qa-fixed-ancestor': '' },
        style: { 'will-change': 'transform' },
      });
      fixedAncestor.__layout = { left: 280, top: ancestorTop, width: 390, height: 700 };
      fixedAncestor.parentElement = owner;
      fixedAncestor.children = [dockAnchor];
      dockAnchor.parentElement = fixedAncestor;
      owner.children = [fixedAncestor];
      dockAnchor.__physicalRect = () => {
        const props = dockAnchor.__styleProps;
        const pxValue = (key) => {
          const raw = props.get(key);
          const parsed = typeof raw === 'string' ? Number.parseFloat(raw) : Number.NaN;
          return Number.isFinite(parsed) ? parsed : 0;
        };
        const translate = { x: 0, y: 0 };
        const transform = props.get('transform') ?? '';
        const translateMatch = /^translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)$/.exec(transform);
        if (translateMatch !== null) {
          translate.x = Number(translateMatch[1]);
          translate.y = Number(translateMatch[2]);
        } else if (transform.includes('matrix(')) {
          const values = transform.slice(transform.indexOf('(') + 1, transform.lastIndexOf(')'))
            .split(',').map((item) => Number.parseFloat(item));
          if (values.length === 6 && values.every((value) => Number.isFinite(value))) {
            translate.x = values[4];
            translate.y = values[5];
          }
        }
        const width = pxValue('width');
        const height = pxValue('height');
        const left = pxValue('left') + translate.x + fixedAncestor.__layout.left;
        const top = pxValue('top') + translate.y + fixedAncestor.__layout.top;
        return { x: left, y: top, left, top, right: left + width, bottom: top + height, width, height };
      };
    }
    const anchors = [dockAnchor];
    const rects = { [DOCK]: options.dockRect ?? { x: 12, y: 300, width: 120, height: 36 } };
    const queryAll = (selector) => {
      if (selector === '[data-conversation-content]') return [];
      const match = /^\[data-slot="([^"]+)"\]$/.exec(selector);
      if (match !== null) return anchors.filter((anchor) => anchor.getAttribute('data-slot') === match[1]);
      return [];
    };
    const globals = {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: session,
      __DSHM_NATIVE_COMPOSER_SEAT_RECTS__: rects,
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 0,
      clearTimeout: () => {},
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: (node) => {
        const props = node !== null && node !== undefined && node.__styleProps !== undefined ? node.__styleProps : new Map();
        return {
          display: nodeDisplay(node),
          visibility: nodeVisibility(node),
          opacity: props.get('opacity') ?? '1',
          position: props.get('position') ?? 'static',
          pointerEvents: props.get('pointer-events') ?? 'auto',
          transform: props.get('transform') ?? 'none',
          perspective: props.get('perspective') ?? 'none',
          filter: props.get('filter') ?? 'none',
          backdropFilter: props.get('backdrop-filter') ?? 'none',
          webkitBackdropFilter: props.get('webkit-backdrop-filter') ?? 'none',
          contain: props.get('contain') ?? '',
          willChange: props.get('will-change') ?? '',
        };
      },
    };
    return {
      dockAnchor, owner, anchors, refs, rects, styleLog, attrLog, globals, queryAll,
      fixedAncestor,
      setAncestorTop: (top) => {
        ancestorTop = top;
        if (fixedAncestor !== null) fixedAncestor.__layout = { ...fixedAncestor.__layout, top };
      },
    };
  }

  const markOf = (node, name) => node.__attributes.has(name);
  const assertRealDockReady = (realBench, realSeats, expectedHeight) => {
    const realSnapshot = realSeats.api.snapshot();
    assert.equal(realSnapshot.seats.find((seat) => seat.id === DOCK)?.ready, true,
      'a real display:contents dock with a visible direct third-party item must be ready');
    assert.equal(realSnapshot.dock.ready, true, 'the standalone dock readout must be ready on real DOM');
    assert.equal(markOf(realBench.dockAnchor, 'data-dshm-composer-dock-root'), true,
      'the real dock root must carry the dock root marker');
    assert.equal(markOf(realBench.refs.thirdItem, 'data-dshm-composer-dock-show'), true,
      'the direct visible third-party item must be marked shown');
    if (realBench.refs.officialItem !== undefined) {
      assert.equal(markOf(realBench.refs.officialItem, 'data-dshm-composer-dock-hide'), true,
        'the direct official item must be marked hidden');
      assert.equal(markOf(realBench.refs.officialItem, 'data-dshm-composer-dock-show'), false,
        'the direct official item must never be marked shown');
    }
    const realOverlay = bootOverlay(realBench);
    const realOverlaySnapshot = realOverlay.api.snapshot();
    assert.equal(realOverlaySnapshot.composerSeatContribution, true,
      'the real visible direct third-party dock item must trigger the contribution probe');
    assert.equal(realOverlaySnapshot.composerDockHeight, expectedHeight,
      'composerDockHeight must measure the inner real button, not the zero-rect display:contents wrapper');
    for (const stop of realOverlay.cleanups) stop();
  };

  // 真实 display:contents：槽根与 [data-slot-item] 自身 rect=0，内层按钮高 28。
  const realBench = makeRealDockBench({ officialHeight: 44, thirdHeight: 28 });
  assert.equal(realBench.dockAnchor.style.display, 'contents',
    'the real dock root must be a display:contents wrapper');
  assert.equal(realBench.refs.thirdItem.style.display, 'contents',
    'the real data-slot-item anchor must be a display:contents wrapper');
  assert.equal(realBench.dockAnchor.getBoundingClientRect().height, 0,
    'the real display:contents dock root own rect height must be 0');
  assert.equal(realBench.dockAnchor.getBoundingClientRect().width, 0,
    'the real display:contents dock root own rect width must be 0');
  assert.equal(realBench.refs.thirdItem.getBoundingClientRect().height, 0,
    'the real display:contents data-slot-item own rect height must be 0');
  assert.equal(realBench.refs.thirdItem.getBoundingClientRect().width, 0,
    'the real display:contents data-slot-item own rect width must be 0');
  assert.equal(realBench.refs.thirdButton.getBoundingClientRect().height, 28,
    'the inner real button must carry the 28px height');
  assert.equal(realBench.refs.officialItem.getBoundingClientRect().height, 0,
    'the official display:contents item own rect must also be 0');
  const realSeats = bootSeats(realBench);
  assertRealDockReady(realBench, realSeats, 28);
  for (const stop of realSeats.cleanups) stop();

  // 嵌套 [data-slot-item]：只属于其直接父项，既不能被当直接 dock 项露出/隐藏，也不能被破坏。
  const nestedBench = makeRealDockBench({ nestedInThird: true, thirdHeight: 28, officialHeight: 44 });
  assert.equal(nestedBench.refs.nestedThirdItem.getBoundingClientRect().height, 0,
    'the nested slot item must also be a zero-rect display:contents wrapper');
  assert.equal(nestedBench.refs.nestedThirdButton.getBoundingClientRect().height, 22,
    'the nested real button must keep its own layout height');
  const nestedSeats = bootSeats(nestedBench);
  assertRealDockReady(nestedBench, nestedSeats, 28);
  for (const name of ['nestedThirdItem', 'nestedOfficialItem']) {
    const nestedNode = nestedBench.refs[name];
    assert.equal(markOf(nestedNode, 'data-dshm-composer-dock-show'), false,
      name + ' must not be treated as a direct dock item to show');
    assert.equal(markOf(nestedNode, 'data-dshm-composer-dock-hide'), false,
      name + ' must not be hidden or broken as a direct dock item');
  }
  assert.equal(nestedBench.anchors.length, 1);
  for (const stop of nestedSeats.cleanups) stop();

  // 首个父项为官方且内嵌第三方 [data-slot-item]：内嵌项不得被当直接 dock 项（无直接第三方 ⇒ 回退原生）。
  const officialEmbeddedBench = makeRealDockBench({ officialNestedThird: true, third: false });
  assert.equal(officialEmbeddedBench.refs.embeddedItem.getBoundingClientRect().height, 0,
    'the embedded third-party display:contents item own rect must be 0');
  assert.equal(officialEmbeddedBench.refs.embeddedButton.getBoundingClientRect().height, 100,
    'the embedded real button must still have a real layout rect');
  const officialEmbeddedSeats = bootSeats(officialEmbeddedBench);
  const officialEmbeddedSnapshot = officialEmbeddedSeats.api.snapshot();
  assert.equal(officialEmbeddedSnapshot.dock.ready, false,
    'an official direct item embedding a third-party slot item must not make the dock ready');
  assert.equal(officialEmbeddedSnapshot.dock.error, 'composer-seat-native-fallback',
    'official direct content with only an embedded third-party item must fall back to native');
  assert.equal(officialEmbeddedSnapshot.seats.some((seat) => seat.id === DOCK), false,
    'the embedded third-party item must not enter the ready seat list');
  assert.equal(markOf(officialEmbeddedBench.refs.embeddedItem, 'data-dshm-composer-dock-show'), false,
    'the embedded third-party item must never be marked shown as a direct dock item');
  assert.equal(markOf(officialEmbeddedBench.refs.embeddedItem, 'data-dshm-composer-dock-hide'), false,
    'the embedded third-party item must never be hidden as a direct dock item');
  const officialEmbeddedOverlay = bootOverlay(officialEmbeddedBench);
  const officialEmbeddedOverlaySnapshot = officialEmbeddedOverlay.api.snapshot();
  assert.equal(officialEmbeddedOverlaySnapshot.composerSeatContribution, false,
    'an embedded third-party item inside an official direct item must not trigger contribution');
  assert.equal(officialEmbeddedOverlaySnapshot.composerDockHeight, 0,
    'an embedded third-party item inside an official direct item must contribute zero height');
  for (const stop of officialEmbeddedOverlay.cleanups) stop();
  for (const stop of officialEmbeddedSeats.cleanups) stop();

  // 官方父项内嵌高 100 的第三方项 + 直接第三方项高 28：只计直接第三方项，内嵌项不得充高或露出。
  const embeddedMixedBench = makeRealDockBench({ officialNestedThird: true, embeddedHeight: 100, thirdHeight: 28 });
  const embeddedMixedSeats = bootSeats(embeddedMixedBench);
  assertRealDockReady(embeddedMixedBench, embeddedMixedSeats, 28);
  assert.equal(markOf(embeddedMixedBench.refs.embeddedItem, 'data-dshm-composer-dock-show'), false,
    'the embedded third-party item beside a direct third-party item must not be marked shown');
  assert.equal(markOf(embeddedMixedBench.refs.embeddedItem, 'data-dshm-composer-dock-hide'), false,
    'the embedded third-party item beside a direct third-party item must not be broken by a hide mark');
  for (const stop of embeddedMixedSeats.cleanups) stop();

  // display:none 与空项：自身高度 0，不贡献高度 / 就绪；隐藏的高项也不能充高。
  for (const [label, hiddenOptions] of [
    ['display:none direct third-party item', { official: false, thirdDisplay: 'none', thirdHeight: 28 }],
    ['empty direct third-party item', { official: false, thirdEmpty: true }],
  ]) {
    const zeroBench = makeRealDockBench(hiddenOptions);
    assert.equal(zeroBench.refs.thirdItem.getBoundingClientRect().height, 0,
      label + ' must have a zero direct rect');
    const zeroSeats = bootSeats(zeroBench);
    const zeroSnapshot = zeroSeats.api.snapshot();
    assert.equal(zeroSnapshot.dock.ready, false, label + ' must not make the dock seat ready');
    assert.equal(zeroSnapshot.seats.some((seat) => seat.id === DOCK), false,
      label + ' must not enter the ready seat list');
    const zeroOverlay = bootOverlay(zeroBench);
    const zeroOverlaySnapshot = zeroOverlay.api.snapshot();
    assert.equal(zeroOverlaySnapshot.composerSeatContribution, false,
      label + ' must not trigger the composer seat contribution probe');
    assert.equal(zeroOverlaySnapshot.composerDockHeight, 0,
      label + ' must report zero composerDockHeight');
    for (const stop of zeroOverlay.cleanups) stop();
    for (const stop of zeroSeats.cleanups) stop();
  }
  const hiddenMixedBench = makeRealDockBench({
    thirdHeight: 28, hiddenThirdHeight: 120, officialHeight: 44,
  });
  assert.equal(hiddenMixedBench.refs.hiddenThirdButton.getBoundingClientRect().height, 0,
    'a button inside a display:none item must report zero rect');
  const hiddenMixedSeats = bootSeats(hiddenMixedBench);
  assertRealDockReady(hiddenMixedBench, hiddenMixedSeats, 28);
  assert.equal(markOf(hiddenMixedBench.refs.hiddenThirdItem, 'data-dshm-composer-dock-show'), false,
    'a display:none direct third-party item must never be marked shown');
  for (const stop of hiddenMixedSeats.cleanups) stop();

  // ── fixed 包含块祖先（will-change:transform）：注入矩形必须命中真实物理位置 ──
  // 祖先把 fixed 定位原点移到 (280, 可变 top)；只写 style.left/top 会被平移 280。
  const LABEL = 'fixed-ancestor composer dock';
  const injectedRect = { x: 140, y: 260, width: 420, height: 88 };
  const styleSnapshot = (node) => owned(node.__styleProps,
    (entry) => entry[0] + '=' + entry[1]).sort();
  const physicalDockRect = (targetBench) => {
    const rect = targetBench.dockAnchor.getBoundingClientRect();
    return {
      x: rect.x, y: rect.y, left: rect.left, top: rect.top,
      right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height,
    };
  };
  const assertDockPhysicalRect = (targetBench, expectedRect, label) => {
    assert.deepEqual(physicalDockRect(targetBench), {
      x: expectedRect.x, y: expectedRect.y, left: expectedRect.x, top: expectedRect.y,
      right: expectedRect.x + expectedRect.width, bottom: expectedRect.y + expectedRect.height,
      width: expectedRect.width, height: expectedRect.height,
    }, label + ' must land at the injected viewport rect, not merely match style.left');
  };
  const fixedBench = makeRealDockBench({
    fixedAncestor: true, ancestorTop: 64, officialHeight: 44, thirdHeight: 88,
    dockRect: injectedRect,
  });
  assert.equal(fixedBench.fixedAncestor.getBoundingClientRect().left, 280,
    'the fixture ancestor must shift the fixed containing block horizontally by 280');
  assert.equal(fixedBench.fixedAncestor.getBoundingClientRect().top, 64,
    'the fixture ancestor must expose its variable vertical offset');
  assert.equal(fixedBench.dockAnchor.getBoundingClientRect().width, 0,
    'the unpinned display:contents dock root must start with a zero own rect');
  const originalStyleEntries = styleSnapshot(fixedBench.dockAnchor);
  const fixedSeats = bootSeats(fixedBench);
  let fixedSnapshot = fixedSeats.api.snapshot();
  assert.equal(fixedSnapshot.dock.ready, true, LABEL + ' must be ready');
  assert.equal(fixedSnapshot.dock.width, 420, LABEL + ' must report injected width');
  assert.equal(fixedSnapshot.dock.height, 88, LABEL + ' must report injected height');
  assertDockPhysicalRect(fixedBench, injectedRect, LABEL);
  // 二次钉同一矩形：补偿不得累加。
  fixedSnapshot = fixedSeats.api.snapshot();
  assert.equal(fixedSnapshot.dock.ready, true, LABEL + ' must stay ready on the second snapshot');
  assertDockPhysicalRect(fixedBench, injectedRect, LABEL + ' on the second snapshot');
  // 祖先纵向偏移变化后重新钉住：仍按最新包含块原点补偿，不能沿用旧偏移。
  fixedBench.setAncestorTop(137);
  assert.equal(fixedBench.fixedAncestor.getBoundingClientRect().top, 137,
    'the fixture ancestor top must move before the next snapshot');
  fixedSnapshot = fixedSeats.api.snapshot();
  assert.equal(fixedSnapshot.dock.ready, true, LABEL + ' must stay ready after the ancestor moved');
  assertDockPhysicalRect(fixedBench, injectedRect, LABEL + ' after the ancestor moved');
  // 取消：卸载撤销钉住并完整恢复原内联样式、原始零矩形与投影标记。
  for (const stop of fixedSeats.cleanups) stop();
  assert.deepEqual(styleSnapshot(fixedBench.dockAnchor), originalStyleEntries,
    LABEL + ' cancel must restore the original inline styles');
  assert.equal(fixedBench.dockAnchor.getBoundingClientRect().width, 0,
    LABEL + ' cancel must restore the original zero-rect display:contents root');
  assert.equal(markOf(fixedBench.dockAnchor, 'data-dshm-composer-dock-root'), false,
    LABEL + ' cancel must remove the dock projection marker');

  // ── 动态祖先位移：fixed 落地后祖先 top 748 → 770（测量再现 22px 漂移）──
  // 钉住时先在原始包含块原点测量；position:fixed 落地后页面布局回流把祖先下推 22px。
  // 只按落地前原点补偿、漏掉二次修正，最终渲染就会多漂 22px。要求渲染坐标严格等于原生注入值、
  // 连续快照不累积、卸载后内联样式 / 祖先位置 / 零矩形与投影标记全部恢复。
  const MOVING_LABEL = 'moving fixed-ancestor composer dock';
  const movingBench = makeRealDockBench({
    fixedAncestor: true, ancestorTop: 748, ancestorSettledTop: 770,
    officialHeight: 44, thirdHeight: 88, dockRect: injectedRect,
  });
  assert.equal(movingBench.fixedAncestor.getBoundingClientRect().top, 748,
    MOVING_LABEL + ' must start at the raw ancestor top 748 before position:fixed lands');
  assert.equal(movingBench.dockAnchor.getBoundingClientRect().width, 0,
    MOVING_LABEL + ' unpinned display:contents root must start with a zero own rect');
  const movingOriginalStyleEntries = styleSnapshot(movingBench.dockAnchor);
  const movingSeats = bootSeats(movingBench);
  let movingSnapshot = movingSeats.api.snapshot();
  assert.equal(movingSnapshot.dock.ready, true, MOVING_LABEL + ' must be ready');
  assert.equal(movingSnapshot.dock.width, 420, MOVING_LABEL + ' must report injected width');
  assert.equal(movingSnapshot.dock.height, 88, MOVING_LABEL + ' must report injected height');
  assert.equal(movingBench.fixedAncestor.getBoundingClientRect().top, 770,
    MOVING_LABEL + ' position:fixed landing must have moved the ancestor from 748 to 770');
  assert.equal(movingBench.fixedAncestor.getBoundingClientRect().top - 748, 22,
    MOVING_LABEL + ' fixture must reproduce the measured 22px ancestor drift');
  assertDockPhysicalRect(movingBench, injectedRect, MOVING_LABEL);
  // 连续刷新：同一矩形反复钉住必须幂等，绝不逐拍累加漂移。
  for (let refresh = 1; refresh <= 4; refresh += 1) {
    movingSnapshot = movingSeats.api.snapshot();
    assert.equal(movingSnapshot.dock.ready, true,
      MOVING_LABEL + ' must stay ready on refresh ' + refresh);
    assert.equal(movingBench.fixedAncestor.getBoundingClientRect().top, 770,
      MOVING_LABEL + ' ancestor must stay settled at 770 on refresh ' + refresh);
    assertDockPhysicalRect(movingBench, injectedRect, MOVING_LABEL + ' on refresh ' + refresh);
  }
  // 取消：恢复原内联样式、零矩形、投影标记，并让模拟祖先回到原始 top 748。
  for (const stop of movingSeats.cleanups) stop();
  assert.deepEqual(styleSnapshot(movingBench.dockAnchor), movingOriginalStyleEntries,
    MOVING_LABEL + ' cancel must restore the original inline styles');
  assert.equal(movingBench.fixedAncestor.getBoundingClientRect().top, 748,
    MOVING_LABEL + ' cancel must restore the ancestor raw top 748');
  assert.equal(movingBench.dockAnchor.getBoundingClientRect().width, 0,
    MOVING_LABEL + ' cancel must restore the original zero-rect display:contents root');
  assert.equal(markOf(movingBench.dockAnchor, 'data-dshm-composer-dock-root'), false,
    MOVING_LABEL + ' cancel must remove the dock projection marker');

  // ── ArkUI 半边：解析 / 回调 / 输入卡占位与矩形 / 命中门禁 ────────────────────
  assert.ok(nativeSource.includes('composerDockHeight: number;'),
    'the ArkUI snapshot must declare composerDockHeight');
  assert.ok(nativeSource.includes("getNumber(root, 'composerDockHeight')"),
    'the ArkUI snapshot parser must read composerDockHeight');
  assert.ok(/rawComposerDockHeight[\s\S]{0,400}MAX_COMPOSER_DOCK_HEIGHT/.test(nativeSource),
    'the ArkUI parser must clamp composerDockHeight to the 240vp cap');
  assert.ok(nativeSource.includes('composerDockHeight: composerDockHeight,'),
    'the ArkUI parsed snapshot must carry composerDockHeight');
  assert.ok(nativeSource.includes('MAX_COMPOSER_DOCK_HEIGHT: number = 240;'),
    'ArkUI must keep the explicit 240vp dock height cap');
  assert.ok(/composerDockHeight:\s*\(.*requireInputOverlay/.test(nativeSource),
    'the snapshot script must forward composerDockHeight only in input-overlay mode');
  assert.ok(/onComposerDockHeight\s*:\s*\(session\s*:\s*string\s*,\s*height\s*:\s*number\)\s*=>\s*void/.test(nativeSource),
    'ArkUI must expose the onComposerDockHeight(session,height) callback');
  assert.ok(nativeSource.includes('private publishComposerDockHeight(session: string, height: number): void {'),
    'ArkUI must publish dock height through one helper');
  assert.ok(nativeSource.includes('this.onComposerDockHeight(nextSession, nextHeight);'),
    'the helper must call onComposerDockHeight with the clamped height');
  assert.ok(nativeSource.includes("this.onComposerDockHeight('', 0);"),
    'ArkUI must withdraw the dock height on reset');
  assert.ok(nativeSource.includes('this.resetComposerDockHeight();'),
    'restart / unload must withdraw any previously reported dock height');
  const exactReport = nativeSource.slice(nativeSource.indexOf('if (this.inputOverlayMode()) {'),
    nativeSource.indexOf('if (this.inputOverlayMode()) {') + 1800);
  assert.ok(exactReport.includes('exact ? this.sessionId : \'\', exact ? snapshot.composerDockHeight : 0'),
    'ArkUI must only report dock height for an exact, ready, error-free session');

  // 命中区域：宿主只把精确会话 + ready 槽的实测矩形放进 responseRegion。
  assert.ok(nativeSource.includes('private refreshComposerSeatHitRects(): void {'),
    'ArkUI must refresh the composer seat hit rectangles');
  const hitStart = nativeSource.indexOf('private refreshComposerSeatHitRects(): void {');
  const hitEnd = nativeSource.indexOf('\n  }', hitStart);
  const hitBody = hitStart >= 0 && hitEnd > hitStart ? nativeSource.slice(hitStart, hitEnd) : '';
  for (const line of ['this.sessionId.trim().length > 0', 'this.composerSeatReadyIds.length > 0',
    'this.composerSeatRects.length', 'COMPOSER_SEAT_IDS', 'rect', 'width <= 0 || height <= 0']) {
    assert.ok(hitBody.includes(line),
      'the composer seat hit region must require an exact session, ready seat and valid rect: ' + line);
  }
  assert.ok(nativeSource.includes('.responseRegion(this.overlayResponseRegion())'),
    'the composer-seats WebView must confine hits through responseRegion');

  // 原生输入卡占位：只在可见且为独立 dock 时让出高度，并上报矩形。
  assert.ok(paneSource.includes("const COMPOSER_DOCK_SEAT_ID: string = 'conversation.composer.dock';"),
    'the pane must name the standalone dock seat id');
  assert.ok(paneSource.includes('const COMPOSER_DOCK_MAX_HEIGHT: number = 240;'),
    'the pane must use the same 240vp dock height cap');
  assert.ok(paneSource.includes('onComposerDockHeight: (session: string, height: number): void =>'),
    'the pane must consume the composer dock height callback');
  assert.ok(paneSource.includes('this.receiveComposerDockHeight(session, height);'),
    'the pane must route the dock height through its exact-session receiver');
  assert.ok(paneSource.includes('this.takeComposerSeatRect(COMPOSER_DOCK_SEAT_ID, area);'),
    'the native dock spacer must report its measured rect as the dock seat');
  assert.ok(paneSource.includes("Blank().key('desktopComposerDockSeat').width('100%').height(this.composerDockExtent())"),
    'the native input card must reserve the measured dock height in place');
  assert.ok(paneSource.includes('.hitTestBehavior(this.composerDockInteractive() ? HitTestMode.Default : HitTestMode.None)'),
    'the dock spacer must only take hits when truly visible and ready');
  const extentStart = paneSource.indexOf('private composerDockExtent(): number {');
  const extentEnd = paneSource.indexOf('\n  }', extentStart);
  const extentBody = extentStart >= 0 && extentEnd > extentStart ? paneSource.slice(extentStart, extentEnd) : '';
  for (const line of ['this.composerDockHeight > 0', 'this.composerDockSession !== this.sessionId',
    'this.composerSeatProbe', 'this.composerSeatSurfaceMounted', 'this.inputOverlaySurfaceMounted',
    'this.composerSeatTakeover()', 'COMPOSER_DOCK_MAX_HEIGHT']) {
    assert.ok(extentBody.includes(line),
      'the dock reservation must be gated by exact session, mounted probe, visibility and takeover: ' + line);
  }
  const interactiveStart = paneSource.indexOf('private composerDockInteractive(): boolean {');
  const interactiveEnd = paneSource.indexOf('\n  }', interactiveStart);
  const interactiveBody = interactiveStart >= 0 && interactiveEnd > interactiveStart
    ? paneSource.slice(interactiveStart, interactiveEnd) : '';
  assert.ok(interactiveBody.includes('this.composerDockExtent() > 0') &&
    interactiveBody.includes('this.composerSeatReady(COMPOSER_DOCK_SEAT_ID)'),
  'dock clicks must require both a visible reservation and the ready dock seat');
  assert.ok(paneSource.includes('this.composerSeatTakeover()) { this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID); }'),
    'a whole-card or bar takeover must drop the standalone dock rect to avoid double drawing');
  assert.ok(source.includes("const MODE_COMPOSER_DOCK = 'composer-dock';"),
    'the legacy composer-dock menu mode must remain intact');
}

/*
 * conversation.hero.frame HOC（mode `hero-frame`）：
 *   · 该槽没有自己的 DOM 标记，只能从 `ctx.slots` 台账确认第三方注册；
 *   · 有会话只认逐字相等的 `[data-conversation-content]`；无会话只认唯一、
 *     无 session、phase=hero 的正文——0 / 多 / 属于别的会话一律不猜；
 *   · 官方注册 / 自家注册 / 空台账都回退 `hero-frame-native-fallback`，绝不画官方壳；
 *   · scroll 0 / 多、没有真实包裹层、无法钉住逐项报错；
 *   · 命中后只露出正文根与包裹层装饰，官方滚动正文整棵子树隐藏，原生正文保持；
 *   · 快照严格 `{mode, sessionId, ready, error}`；卸载摘钉住与桥。
 */
function checkHeroFrame(source, nativeSource = nativeSurface, paneSource = conversationPane) {
  const MODE = 'hero-frame';
  assert.ok(source.includes("const MODE_HERO_FRAME = 'hero-frame';"),
    'hero-frame mode must stay a named constant');
  assert.ok(source.includes('function heroFrameContributionProbe()'),
    'the third-party HOC must be confirmed from the slot ledger');
  assert.ok(source.includes("entriesOfSlot('conversation.hero.frame')"),
    'the probe must read the exact hero.frame ledger key');
  assert.ok(source.includes("'hero-frame-native-fallback'"),
    'official / empty registrations must fall back to the native body');
  assert.ok(source.includes("HERO_FRAME_SCOPE + ' #root{visibility:hidden!important}'"),
    'hero-frame must hide only #root so body portals survive');
  assert.ok(source.includes("HERO_FRAME_SCOPE + ' ' + HERO_FRAME_CONTENT_SELECTOR + ' *{visibility:visible!important}'"),
    'the HOC wrapper and its decoration must be revealed');
  assert.ok(source.includes("+ '{visibility:hidden!important}'"),
    'the official scroll body subtree must stay hidden so native content remains');
  const frameRow = slotContract.slots.find((row) => row.id === 'conversation.hero.frame');
  assert.equal(frameRow?.surface, 'native', 'the contract must mark hero.frame native');
  assert.equal(frameRow?.mode, MODE, 'the contract must point at the dedicated hero-frame mode');
  assert.equal(frameRow?.via, undefined, 'hero.frame must never borrow a parent slot through via');

  /** 假正文根：样式表、会话 / phase 属性、唯一 scroll、可选包裹层。 */
  const makeRoot = (session = 's', phase = 'active', wrapped = true) => {
    const pinned = new Map();
    const style = {
      setProperty: (key, value) => { pinned.set(key, value); },
      removeProperty: (key) => { pinned.delete(key); },
    };
    const scroll = {
      tagName: 'DIV', textContent: 'stock body',
      getAttribute: () => null, querySelectorAll: () => [],
      parentElement: null,
    };
    const root = {
      style,
      tagName: 'DIV',
      textContent: 'stock conversation',
      children: [],
      getAttribute: (name) => name === 'data-conversation-session' ? session
        : name === 'data-content-phase' ? phase : null,
      querySelectorAll: (selector) => {
        if (selector === '[data-conversation-scroll]') return scrolls;
        return [];
      },
      parentElement: null,
    };
    const wrapper = {
      tagName: 'DIV', textContent: 'third-party frame',
      getAttribute: () => null, querySelectorAll: () => [],
      parentElement: root, children: [scroll],
    };
    scroll.parentElement = wrapped ? wrapper : root;
    root.children = wrapped ? [wrapper] : [scroll];
    const scrolls = [scroll];
    return { root, scroll, wrapper, style, pinned, scrolls };
  };

  const makeBench = (sessionId, options = {}) => {
    const frames = options.frames ?? [makeRoot(sessionId, options.phase ?? 'active', options.wrapped !== false)];
    const entries = options.entries ?? [{ module: 'third-party-qa', options: { id: 'qa-frame' } }];
    const slots = {
      entriesOfSlot: (name) => name === 'conversation.hero.frame' ? entries : [],
      entries: (name) => name === 'conversation.hero.frame' ? entries : [],
      subscribe: () => () => {},
    };
    const state = boot(source, MODE, {
      ctx: { slots },
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: sessionId,
        innerWidth: 1280,
        innerHeight: 800,
      },
      querySelectorAll: (selector) => selector === '[data-conversation-content]'
        ? frames.map((frame) => frame.root) : [],
      documentBody: {},
    });
    return { api: state.api, state, frames, entries, slots };
  };

  const bench = makeBench('s');
  let snapshot = bench.api.snapshot();
  assert.equal(snapshot.mode, MODE);
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.ready, true, 'a third-party HOC with one exact body must be ready');
  assert.equal(snapshot.error, '');
  assert.deepEqual(Object.keys(snapshot).sort(), ['error', 'mode', 'ready', 'sessionId'],
    'the hero-frame snapshot must stay the strict read-only shape');
  assert.equal(bench.frames[0].pinned.get('position'), 'fixed',
    'the isolated body root must be pinned to the native rect');
  assert.equal(bench.frames[0].pinned.get('pointer-events'), 'none',
    'the decoration layer must never eat native hits');

  // 官方注册 / 空台账：都不得露出，且上一拍的钉住必须撤销。
  bench.entries.length = 0;
  bench.entries.push({ module: '@deepseek-ai/dsh-client-ui-conversation', options: { id: 'official' } });
  snapshot = bench.api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'hero-frame-native-fallback');
  assert.equal(bench.frames[0].pinned.get('position'), undefined,
    'an official layer must release the previous pin');
  bench.entries.length = 0;
  snapshot = bench.api.snapshot();
  assert.equal(snapshot.error, 'hero-frame-native-fallback', 'an empty ledger must not surface the frame');
  bench.entries.push({ module: 'third-party-qa', options: { id: 'qa-frame' } });

  // 目标正文缺失 / 多个 / 属于别的会话。
  let roots = [];
  let missingBench = makeBench('s', { frames: roots });
  assert.equal(missingBench.api.snapshot().error, 'hero-frame-missing');
  missingBench.state.cleanups.forEach((stop) => stop());
  let twoRoots = makeBench('s', { frames: [makeRoot('s'), makeRoot('s')] });
  assert.equal(twoRoots.api.snapshot().error, 'hero-frame-ambiguous');
  twoRoots.state.cleanups.forEach((stop) => stop());
  let foreign = makeBench('s', { frames: [makeRoot('other')] });
  assert.equal(foreign.api.snapshot().error, 'hero-frame-missing',
    'a foreign conversation body must never satisfy the target session');
  foreign.state.cleanups.forEach((stop) => stop());

  // scroll 0 / 多、没有真实包裹层。
  const noScroll = makeRoot('s');
  noScroll.scrolls.length = 0;
  let scrollBench = makeBench('s', { frames: [noScroll] });
  assert.equal(scrollBench.api.snapshot().error, 'hero-frame-scroll-missing');
  scrollBench.state.cleanups.forEach((stop) => stop());
  const twoScroll = makeRoot('s');
  twoScroll.scrolls.push({ parentElement: twoScroll.wrapper, getAttribute: () => null, querySelectorAll: () => [] });
  scrollBench = makeBench('s', { frames: [twoScroll] });
  assert.equal(scrollBench.api.snapshot().error, 'hero-frame-scroll-ambiguous');
  scrollBench.state.cleanups.forEach((stop) => stop());
  const bare = makeRoot('s', 'active', false);
  bare.root.children = [bare.scroll];
  const nakedBench = makeBench('s', { frames: [bare] });
  assert.equal(nakedBench.api.snapshot().error, 'hero-frame-empty-decoration',
    'a registered layer that renders no wrapping decoration must not surface');
  nakedBench.state.cleanups.forEach((stop) => stop());

  // 新会话：sessionId 为空时只认唯一、无 session、phase=hero 的正文。
  const hero = makeRoot('', 'hero');
  const emptyBench = makeBench('', { frames: [hero] });
  snapshot = emptyBench.api.snapshot();
  assert.equal(snapshot.sessionId, '');
  assert.equal(snapshot.ready, true, 'a unique blank hero with a third-party frame must be ready');
  const secondHero = makeRoot('', 'hero');
  emptyBench.frames.push(secondHero);
  // querySelectorAll 已在 boot 时绑定；直接替换 fixture 数组不会生效，改用新 bench 验证多锚点。
  emptyBench.state.cleanups.forEach((stop) => stop());
  const doubleHero = makeBench('', { frames: [makeRoot('', 'hero'), makeRoot('', 'hero')] });
  assert.equal(doubleHero.api.snapshot().error, 'hero-frame-ambiguous',
    'multiple blank hero roots must never be guessed');
  doubleHero.state.cleanups.forEach((stop) => stop());
  const foreignHero = makeBench('', { frames: [makeRoot('other', 'hero')] });
  assert.equal(foreignHero.api.snapshot().error, 'hero-frame-missing',
    'an empty target must not adopt another session hero');
  foreignHero.state.cleanups.forEach((stop) => stop());
  const activeWithoutSession = makeBench('', { frames: [makeRoot('', 'active')] });
  assert.equal(activeWithoutSession.api.snapshot().error, 'hero-frame-missing',
    'without a session only the phase=hero body is a valid anchor');
  activeWithoutSession.state.cleanups.forEach((stop) => stop());

  // 卸载：撤桥、摘钉住、撤根属性。
  const cleanupBench = makeBench('s');
  cleanupBench.api.snapshot();
  assert.equal(cleanupBench.frames[0].pinned.get('position'), 'fixed');
  cleanupBench.state.cleanups.forEach((stop) => stop());
  assert.equal(cleanupBench.state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined,
    'unmount must withdraw the hero-frame bridge');
  assert.equal(cleanupBench.frames[0].pinned.get('position'), undefined,
    'unmount must release the isolated body root');
  assert.equal(cleanupBench.state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'unmount must remove the mode attribute');

  // ArkUI 半边：常量、归一化、探测位、闸门与挂载条件。
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME: string = 'hero-frame';"),
    'ArkUI must expose the hero-frame mode constant');
  assert.ok(nativeSource.includes('  if (value === DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME) {\n' +
    '    return DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME;\n  }'),
  'the hero-frame mode must stay in the surface mode allowlist');
  assert.ok(nativeSource.includes('heroFrameContribution: boolean;'),
    'the ArkUI snapshot must declare heroFrameContribution');
  assert.ok(nativeSource.includes('heroFrameContribution: value.heroFrameContribution === true'),
    'the snapshot script must carry the hero-frame probe explicitly');
  assert.ok(nativeSource.includes('onHeroFrameProbe: (contribution: boolean) => void'),
    'ArkUI must expose the hero-frame probe callback');
  assert.ok(nativeSource.includes('private heroFrameMode(): boolean {'),
    'ArkUI must dispatch hero-frame through a dedicated helper');
  // 真实 ArkUI 把 approval 与 hero-frame 合在同一透明档：hero-frame 只是其中一个入口，
  // 但结论必须仍是「正文未就绪即 0」，不能被任一兄弟模式拉成不透明。
  assert.ok(nativeSource.includes("if (this.approvalSurfaceMode() || this.heroFrameMode()) {\n" +
    '      return this.bodyReady ? 1 : 0;\n    }'),
  'an unready hero frame must stay fully transparent');
  assert.ok(nativeSource.includes("if (this.heroFrameMode()) { return HitTestMode.None; }"),
    'hero-frame must never take hits from the native body');
  assert.ok(nativeSource.includes("if (this.heroFrameMode()) { return false; }"),
    'hero-frame must never steal keyboard focus');
  assert.ok(paneSource.includes('DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME'),
    'the conversation pane must mount the hero-frame surface');
  assert.ok(paneSource.includes('onHeroFrameProbe: (contribution: boolean): void =>'),
    'the pane must consume the hero-frame probe callback');
  assert.ok(paneSource.includes('private showsHeroFrameSurface(): boolean {'),
    'the pane must gate the hero-frame surface through one predicate');
  const gateStart = paneSource.indexOf('private showsHeroFrameSurface(): boolean {');
  const gateEnd = paneSource.indexOf('\n  }', gateStart);
  const gate = gateStart >= 0 && gateEnd > gateStart ? paneSource.slice(gateStart, gateEnd) : '';
  assert.ok(gate.includes('return this.showsNewSessionHero();'),
    'a blank new session may mount only through the unique hero condition');
  assert.ok(paneSource.includes('.hitTestBehavior(HitTestMode.None)'),
    'the hero-frame WebView must stay transparent to input');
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
  let overlay = null;
  let opened = 0;
  const VIEWPORT_WIDTH = 800;
  const VIEWPORT_HEIGHT = 600;
  const ownStyleOf = (node) => (node !== null && node !== undefined && node.style && node.style.__own
    ? node.style.__own : new Map());
  const styleSheet = (entries = {}) => {
    const own = new Map(Object.entries(entries));
    const priorities = new Map();
    const inline = {
      getPropertyValue: (prop) => (own.has(prop) ? String(own.get(prop)) : ''),
      getPropertyPriority: (prop) => (priorities.has(prop) ? String(priorities.get(prop)) : ''),
      setProperty: (prop, value, priority) => {
        own.set(prop, String(value));
        priorities.set(prop, priority === undefined ? '' : String(priority));
      },
      removeProperty: (prop) => { own.delete(prop); priorities.delete(prop); },
    };
    for (const prop of ['display', 'visibility', 'opacity', 'position', 'width', 'height']) {
      Object.defineProperty(inline, prop, {
        get: () => (own.has(prop) ? String(own.get(prop)) : ''),
        configurable: true,
      });
    }
    inline.__own = own;
    return inline;
  };
  const matchesSimpleSelector = (node, simple) => {
    const text = simple.trim();
    if (text.length === 0) return false;
    if (text === '*') return true;
    let rest = text;
    const tagMatch = /^([A-Za-z][A-Za-z0-9-]*)/.exec(rest);
    if (tagMatch !== null) {
      if (node.tagName !== tagMatch[1].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const attrPattern = /\[\s*([A-Za-z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\s*\]/g;
    let consumed = '';
    let match;
    while ((match = attrPattern.exec(rest)) !== null) {
      const name = match[1];
      const expected = match[2] !== undefined ? match[2] : (match[3] !== undefined ? match[3] : match[4]);
      const actual = node.getAttribute(name);
      if (actual === null) return false;
      if (expected !== undefined && actual !== expected.trim()) return false;
      consumed += match[0];
    }
    return rest.length === 0 || consumed.length === rest.length;
  };
  const matchesSelector = (node, selector) => String(selector).split(',').some((part) => {
    const pieces = part.trim().split(/\s+/);
    return matchesSimpleSelector(node, pieces[pieces.length - 1]);
  });
  // 真实 DOM 风格的可见性夹具：样式（内联 / 继承 visibility）、子节点、文本节点与几何一致。
  const makeNode = (spec = {}) => {
    const attrs = new Map(Object.entries(spec.attrs ?? {}).map(([key, value]) => [key, String(value)]));
    const childElements = [];
    let rect = spec.rect ?? { left: 0, top: 0, width: 0, height: 0 };
    const node = {
      tagName: String(spec.tagName ?? 'DIV').toUpperCase(),
      nodeType: 1,
      parentElement: null,
      hidden: attrs.has('hidden'),
      style: styleSheet(spec.style ?? {}),
      __text: spec.text ?? '',
      getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
      hasAttribute(name) { return attrs.has(name); },
      setAttribute(name, value) { attrs.set(name, String(value)); if (name === 'hidden') node.hidden = true; },
      removeAttribute(name) { attrs.delete(name); if (name === 'hidden') node.hidden = false; },
      appendChild(child) { child.parentElement = node; childElements.push(child); return child; },
      replaceChildren(...next) {
        for (const child of childElements) child.parentElement = null;
        childElements.length = 0;
        for (const child of next) node.appendChild(child);
      },
      __setRect(next) {
        rect = { ...rect, ...next };
      },
      get children() { return childElements; },
      get childNodes() {
        const nodes = [];
        if (node.__text.length > 0) {
          nodes.push({ nodeType: 3, nodeName: '#text', textContent: node.__text, data: node.__text,
            nodeValue: node.__text, parentElement: node });
        }
        return nodes.concat(childElements);
      },
      get textContent() { return node.__text + childElements.map((child) => child.textContent).join(''); },
      matches(selector) { return matchesSelector(node, selector); },
      closest(selector) {
        let current = node;
        while (current !== null && current !== undefined) {
          if (matchesSelector(current, selector)) return current;
          current = current.parentElement;
        }
        return null;
      },
      contains(other) {
        let current = other;
        while (current !== null && current !== undefined) {
          if (current === node) return true;
          current = current.parentElement;
        }
        return false;
      },
      get isConnected() {
        let current = node;
        while (current !== null && current !== undefined && current.parentElement) {
          current = current.parentElement;
        }
        return current === html || current === body;
      },
      querySelectorAll(selector) {
        const found = [];
        const walk = (current) => {
          for (const child of current.children) {
            if (matchesSelector(child, selector)) found.push(child);
            walk(child);
          }
        };
        walk(node);
        return found;
      },
      querySelector(selector) { return node.querySelectorAll(selector)[0] ?? null; },
      getBoundingClientRect() {
        let suppressed = ownStyleOf(node).get('display') === 'contents';
        let current = node;
        while (current !== null && current !== undefined) {
          if (ownStyleOf(current).get('display') === 'none') suppressed = true;
          current = current.parentElement;
        }
        const width = suppressed ? 0 : Number(rect.width ?? 0);
        const height = suppressed ? 0 : Number(rect.height ?? 0);
        const left = Number(rect.left ?? 0);
        const top = Number(rect.top ?? 0);
        return { left, top, right: left + width, bottom: top + height, width, height, x: left, y: top };
      },
      getClientRects() {
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0 ? [box] : [];
      },
    };
    for (const child of spec.children ?? []) node.appendChild(child);
    return node;
  };
  const computedStyle = (node) => {
    const own = ownStyleOf(node);
    const inherited = (name) => {
      let value = own.has(name) ? String(own.get(name)) : '';
      let current = node !== null && node !== undefined ? node.parentElement : null;
      while (value.length === 0 && current !== null && current !== undefined) {
        const parentOwn = ownStyleOf(current);
        if (parentOwn.has(name)) value = String(parentOwn.get(name));
        current = current.parentElement;
      }
      return value;
    };
    const visibility = inherited('visibility');
    const pointerEvents = own.has('pointerEvents') ? String(own.get('pointerEvents'))
      : (own.has('pointer-events') ? String(own.get('pointer-events')) : inherited('pointerEvents'));
    const colorScheme = own.has('colorScheme') ? String(own.get('colorScheme'))
      : (own.has('color-scheme') ? String(own.get('color-scheme')) : '');
    const style = {
      display: own.has('display') ? String(own.get('display')) : 'block',
      visibility: visibility.length > 0 ? visibility : 'visible',
      opacity: own.has('opacity') ? String(own.get('opacity')) : '1',
      pointerEvents: pointerEvents.length > 0 ? pointerEvents : 'auto',
      colorScheme,
    };
    style.getPropertyValue = (prop) => {
      if (Object.prototype.hasOwnProperty.call(style, prop)) return style[prop];
      return own.has(prop) ? String(own.get(prop)) : '';
    };
    return style;
  };
  const createRange = () => {
    let target = null;
    return {
      selectNodeContents(node) { target = node; },
      selectNode(node) { target = node; },
      getClientRects() {
        if (target === null || target === undefined) return [];
        const text = typeof target.nodeValue === 'string' ? target.nodeValue : String(target.textContent ?? '');
        if (text.trim().length === 0) return [];
        let current = target.nodeType === 3 ? target.parentElement : target;
        while (current !== null && current !== undefined
          && ownStyleOf(current).get('display') === 'contents') {
          current = current.parentElement;
        }
        if (current === null || current === undefined) return [];
        const rect = current.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? [rect] : [];
      },
      getBoundingClientRect() {
        const rects = this.getClientRects();
        return rects[0] ?? { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      },
    };
  };
  const richButton = (text = 'Pin') => makeNode({
    tagName: 'BUTTON', text, attrs: { 'aria-label': text },
    style: { display: 'inline-flex' },
    rect: { left: 12, top: 24, width: 18, height: 18 },
  });
  const wrapContents = (child, depth = 1) => {
    let current = child;
    for (let index = 0; index < depth; index += 1) {
      const wrapper = makeNode({ tagName: 'DIV', style: { display: 'contents' } });
      wrapper.appendChild(current);
      current = wrapper;
    }
    return current;
  };
  const richMarker = (sessionId, content) => {
    const root = makeNode({
      tagName: 'DIV', attrs: { 'data-dshm-native-sidebar-session-row': sessionId },
      style: { display: 'flex', flexDirection: 'column', visibility: 'visible' },
      rect: { left: 10, top: 20, width: 200, height: 40 },
    });
    const slot = makeNode({
      tagName: 'DIV', attrs: { 'data-slot': 'sidebar.session.row.trailing' }, style: { display: 'contents' },
    });
    const item = makeNode({
      tagName: 'DIV', attrs: { 'data-slot-item': '' }, style: { display: 'contents' },
    });
    root.appendChild(slot);
    slot.appendChild(item);
    for (const child of content) item.appendChild(child);
    root.__item = item;
    return root;
  };
  const hiddenTextNode = (text = '隐藏的扩展文本') => makeNode({
    tagName: 'DIV', text, style: { display: 'none' },
  });
  // 真实 DOM 树：html > body > 当前 markers（+ 测试遮挡层），elementFromPoint 按
  // 计算样式、几何和绘制顺序做命中，离屏 / 被遮挡 / inert / pointer-events:none 不命中。
  const html = makeNode({
    tagName: 'HTML', style: { display: 'block', visibility: 'visible' },
    rect: { left: 0, top: 0, width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT },
  });
  html.clientWidth = VIEWPORT_WIDTH;
  html.clientHeight = VIEWPORT_HEIGHT;
  const body = makeNode({
    tagName: 'BODY', style: { display: 'block', visibility: 'visible' },
    rect: { left: 0, top: 0, width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT },
  });
  html.appendChild(body);
  const elementFromPoint = (x, y) => {
    if (!(x >= 0) || !(x < VIEWPORT_WIDTH) || !(y >= 0) || !(y < VIEWPORT_HEIGHT)) return null;
    let hit = null;
    const visit = (node) => {
      if (node.getAttribute('inert') !== null) return;
      const computed = computedStyle(node);
      if (computed.display === 'none') return;
      const tag = node.tagName;
      if (tag !== 'HTML' && tag !== 'BODY' && computed.display !== 'contents'
        && computed.pointerEvents !== 'none'
        && computed.visibility !== 'hidden' && computed.visibility !== 'collapse') {
        const box = node.getBoundingClientRect();
        if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) hit = node;
      }
      for (const child of node.children) visit(child);
    };
    visit(html);
    return hit;
  };
  const mountMarkers = () => {
    const mounted = overlay === null ? markers : [...markers, overlay];
    body.replaceChildren(...mounted);
  };
  const state = boot(source, 'sidebar-session-row', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => {
        opened += 1;
        return true;
      },
      setTimeout: () => { throw new Error('sidebar-session-row must not schedule a retry'); },
      clearTimeout() {},
      getComputedStyle: computedStyle,
      innerWidth: VIEWPORT_WIDTH,
      innerHeight: VIEWPORT_HEIGHT,
    },
    querySelectorAll: (selector) => {
      if (selector !== '[data-dshm-native-sidebar-session-row]') return [];
      mountMarkers();
      return markers;
    },
    documentElement: html,
    documentBody: body,
    elementFromPoint,
    createRange,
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

  markers = [richMarker('other', [richButton('Pin')])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-target-mismatch');

  markers = [richMarker('s', [hiddenTextNode()]), richMarker('s', [hiddenTextNode()])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-ambiguous');

  markers = [richMarker('s', [])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  // 真实 DOM 的 0 子节点 marker 直接为空，不再有 [data-slot-item] / querySelectorAll 兜底。
  markers = [makeNode({
    tagName: 'DIV', attrs: { 'data-dshm-native-sidebar-session-row': 's' },
    style: { display: 'flex' }, rect: { left: 10, top: 20, width: 200, height: 40 },
  })];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'a real zero-child marker must stay empty');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  markers = [richMarker('s', [richButton('Pin')])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.sessionId, 's');
  assert.equal(opened, 0, 'row content growth must never adopt a session');

  // ── 行投影前景交接：原生 document start 的官方 #RRGGBB 优先；空白 / 非法值
  //    退回 documentElement 自己的主题（data-ds-theme-source / colorScheme / 系统偏好），
  //    绝不读被侧栏皮肤重写的祖先 color / --dsw-alias-label-primary。
  const FOREGROUND_PROP = '--dshm-native-row-foreground';
  const markerForeground = (node) => {
    const own = ownStyleOf(node);
    return own.has(FOREGROUND_PROP) ? String(own.get(FOREGROUND_PROP)) : '';
  };
  const skinAncestorStyle = () => {
    html.style.setProperty('color', '#f8f3e8');
    html.style.setProperty('--dsw-alias-label-primary', '#f8f3e8');
    body.style.setProperty('color', '#f8f3e8');
    body.style.setProperty('--dsw-alias-label-primary', '#f8f3e8');
  };
  const clearSkinAncestorStyle = () => {
    html.style.removeProperty('color');
    html.style.removeProperty('--dsw-alias-label-primary');
    body.style.removeProperty('color');
    body.style.removeProperty('--dsw-alias-label-primary');
  };
  skinAncestorStyle();
  html.removeAttribute('data-ds-theme-source');
  html.style.removeProperty('colorScheme');
  delete state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__;
  delete state.sandbox.matchMedia;
  markers = [richMarker('s', [richButton('Pin')])];
  mountMarkers();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(markerForeground(markers[0]), '#0F1115',
    'without the native handoff the marker must fall back to the documentElement light theme, not the sidebar skin');

  state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__ = '#F9FAFB';
  snapshot = api.snapshot();
  assert.equal(markerForeground(markers[0]), '#F9FAFB',
    'the native dark foreground must win over the sidebar skin for the row marker');
  state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__ = '#0F1115';
  snapshot = api.snapshot();
  assert.equal(markerForeground(markers[0]), '#0F1115',
    'the native light foreground must win over the sidebar skin for the row marker');

  // 空白 / 非法值一律失效：退回 documentElement 主题（深 / 浅）。
  html.setAttribute('data-ds-theme-source', 'dark');
  state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__ = '';
  snapshot = api.snapshot();
  assert.equal(markerForeground(markers[0]), '#F9FAFB',
    'a blank native foreground must fall back to the documentElement dark theme');
  state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__ = '   ';
  snapshot = api.snapshot();
  assert.equal(markerForeground(markers[0]), '#F9FAFB',
    'whitespace native foreground must fall back to the documentElement dark theme');
  const illegalForegrounds = ['red', 'currentColor', '#fff', '#12345', '#1234567', '#GGGGGG',
    ' #0F1115', '#0F1115 ', 'rgb(0, 0, 0)', 'rgba(15, 17, 21, 1)', '#0F1115;color:red',
    'expression(#0F1115)', 123, null, true, { hex: '#F9FAFB' }];
  for (const bad of illegalForegrounds) {
    state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__ = bad;
    snapshot = api.snapshot();
    assert.equal(markerForeground(markers[0]), '#F9FAFB',
      'illegal native foreground ' + JSON.stringify(bad) + ' must fall back to the documentElement dark theme');
  }
  html.setAttribute('data-ds-theme-source', 'light');
  for (const bad of ['', '#FFF', 'red', 42]) {
    state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__ = bad;
    snapshot = api.snapshot();
    assert.equal(markerForeground(markers[0]), '#0F1115',
      'illegal or blank native foreground ' + JSON.stringify(bad) + ' must fall back to the documentElement light theme');
  }
  // 没有 data-ds-theme-source 时看 documentElement 的 color-scheme（仍不取祖先 color）。
  html.removeAttribute('data-ds-theme-source');
  delete state.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__;
  html.style.setProperty('colorScheme', 'dark');
  snapshot = api.snapshot();
  assert.equal(markerForeground(markers[0]), '#F9FAFB',
    'the documentElement dark color-scheme must be the fallback when the native handoff is absent');
  html.style.setProperty('colorScheme', 'light');
  snapshot = api.snapshot();
  assert.equal(markerForeground(markers[0]), '#0F1115',
    'the documentElement light color-scheme must be the fallback when the native handoff is absent');
  html.style.removeProperty('colorScheme');
  clearSkinAncestorStyle();

  markers = [richMarker('s', [])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  // 真实文本节点（Range 量布局）：contents 包装里的非空文本可见 ⇒ ready。
  markers = [richMarker('s', [makeNode({
    tagName: 'SPAN', attrs: { 'data-slot': 'sidebar.session.row.leading' }, text: '日程标记',
    style: { display: 'contents' }, rect: { left: 0, top: 0, width: 0, height: 0 },
  })])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true, 'a real non-empty text node inside a contents wrapper must be ready');
  assert.equal(snapshot.error, '');

  // 零尺寸真实元素 / 零布局文本容器都不得 ready。
  markers = [richMarker('s', [makeNode({
    tagName: 'BUTTON', style: { display: 'inline-flex' }, rect: { left: 10, top: 20, width: 0, height: 0 },
  })])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'a zero-size real button must never be ready');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  markers = [richMarker('s', [makeNode({
    tagName: 'DIV', attrs: { 'data-slot': 'sidebar.session.row.trailing' }, text: '零尺寸文本',
    style: { display: 'block' }, rect: { left: 10, top: 20, width: 0, height: 0 },
  })])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'text inside a zero-size box must never be ready');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  // ── 真实标记匹配但被隐藏的内容：只有 display:none 的文本 / 嵌套 display:contents /
  //    visibility:hidden 都不算内容，必须报 sidebar-session-row-empty（绝不是
  //    target-mismatch，因为标记值逐字等于注入会话）；heroOptionsUsableContent 只看
  //    textContent / 语义元素，退回它会把这些隐藏文本误判成 ready。
  markers = [richMarker('s', [hiddenTextNode()])];
  snapshot = api.snapshot();
  assert.equal(snapshot.sessionId, 's');
  assert.equal(snapshot.ready, false,
    'real matching marker whose only content is display:none text must never be ready');
  assert.equal(snapshot.error, 'sidebar-session-row-empty',
    'hidden text under a matching marker must report empty, never target-mismatch');

  // display:none 落在 item 包装本身（文本节点直接挂在被隐藏的 item 上）。
  const hiddenItemMarker = richMarker('s', []);
  hiddenItemMarker.__item.__text = '仅隐藏的文本节点';
  hiddenItemMarker.__item.style.setProperty('display', 'none');
  markers = [hiddenItemMarker];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false,
    'a display:none [data-slot-item] carrying a text node must not count as content');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  // 嵌套 display:contents 包装里只有 display:none 的文本 ⇒ 仍为空。
  markers = [richMarker('s', [wrapContents(hiddenTextNode('深层隐藏文本'), 3)])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false,
    'nested display:contents wrappers around display:none text must still report empty');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  // visibility:hidden（自声明 / 祖先继承）里的真实 button 也不可见 ⇒ 空。
  markers = [richMarker('s', [makeNode({
    tagName: 'DIV', text: '不可见文本', style: { visibility: 'hidden' },
  })])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'visibility:hidden text must never be marked ready');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  markers = [richMarker('s', [makeNode({
    tagName: 'DIV', style: { visibility: 'hidden' }, children: [wrapContents(richButton('Hidden pin'), 2)],
  })])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false,
    'a real button under inherited visibility:hidden must not count as visible content');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  const hiddenVisibilityItem = richMarker('s', [wrapContents(richButton('Hidden item pin'), 1)]);
  hiddenVisibilityItem.__item.style.setProperty('visibility', 'hidden');
  markers = [hiddenVisibilityItem];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false,
    'a visibility:hidden [data-slot-item] must hide its button content');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  // 嵌套 display:contents 包装里的真实非零 button ⇒ 恢复 ready。
  const visibleNested = richMarker('s', [wrapContents(richButton('Pin'), 4)]);
  markers = [visibleNested];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true,
    'a real non-zero button inside nested display:contents wrappers must make the row ready');
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.sessionId, 's');
  assert.equal(opened, 0, 'visibility recovery must never adopt a session');

  // 由隐藏文本切换成真实非零 button ⇒ 同一锚点恢复 ready；再隐藏 ⇒ 退回 empty。
  const toggled = richMarker('s', [hiddenTextNode()]);
  markers = [toggled];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-empty');
  toggled.__item.replaceChildren(wrapContents(richButton('Pin'), 2));
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true,
    'replacing hidden text with a real non-zero button must restore ready on the same marker');
  assert.equal(snapshot.error, '');
  toggled.__item.replaceChildren(wrapContents(hiddenTextNode('再次隐藏'), 2));
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false,
    'hiding the real button again must drop the row back to not ready');
  assert.equal(snapshot.error, 'sidebar-session-row-empty');

  // 切目标：内容隐藏 / 可见都不得动摇精确目标保护；错值恒报 target-mismatch。
  toggled.setAttribute('data-dshm-native-sidebar-session-row', 'other');
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-target-mismatch',
    'exact target mismatch must win over hidden content');
  toggled.setAttribute('data-dshm-native-sidebar-session-row', 's');
  toggled.__item.replaceChildren(richButton('Pin'));
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);
  toggled.setAttribute('data-dshm-native-sidebar-session-row', 'other');
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-target-mismatch',
    'exact target mismatch must stay guarded even with visible real content');

  // 重复锚点：即使两条都带真实可见 button，也必须报 ambiguous，绝不挑第一条。
  markers = [richMarker('s', [richButton('Pin')]), richMarker('s', [richButton('Pin')])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'duplicate matching markers with visible content must stay ambiguous');
  assert.equal(snapshot.error, 'sidebar-session-row-ambiguous');
  markers = [richMarker('s', [hiddenTextNode()]), richMarker('s', [hiddenTextNode()])];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-ambiguous',
    'duplicate matching markers with only hidden text must still report ambiguous');

  // ── 真实 hit-test：视口内中心命中 marker 或其子树才 ready；离屏 / 被遮罩覆盖 /
  //    inert / pointer-events:none 都不是可交互命中，必须报 not-hittable 而非 empty。
  const hitMarker = richMarker('s', [richButton('Pin')]);
  markers = [hitMarker];
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true, 'the in-viewport marker hit at its center must be ready');
  assert.equal(snapshot.error, '');

  // 离屏：完全滑出右侧 / 左侧 ⇒ 可见交集为空，elementFromPoint 不可命中 ⇒ not-hittable。
  hitMarker.__setRect({ left: 820, top: 20, width: 200, height: 40 });
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'an off-viewport marker must never be ready');
  assert.equal(snapshot.error, 'sidebar-session-row-not-hittable',
    'an offscreen marker with visible content must report not-hittable, not empty');
  hitMarker.__setRect({ left: -220, top: 20, width: 200, height: 40 });
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-not-hittable');
  hitMarker.__setRect({ left: 10, top: 20, width: 200, height: 40 });
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true, 'restoring the marker into the viewport must restore readiness');
  assert.equal(snapshot.error, '');

  // 中心点被另一元素（抽屉遮罩层）覆盖 ⇒ elementFromPoint 返回覆盖层 ⇒ not-hittable。
  overlay = makeNode({
    tagName: 'DIV', attrs: { 'data-sidebar-mask': '' }, style: { display: 'block' },
    rect: { left: 0, top: 0, width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT },
  });
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false, 'a marker covered at its center must never be ready');
  assert.equal(snapshot.error, 'sidebar-session-row-not-hittable');
  overlay = null;
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true, 'removing the covering overlay must restore readiness');
  assert.equal(snapshot.error, '');

  // inert 标记自身（真实 modal / 全局安全保护）⇒ not-hittable。
  hitMarker.setAttribute('inert', '');
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-not-hittable',
    'an inert marker must report not-hittable');
  hitMarker.removeAttribute('inert');
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);

  // pointer-events:none ⇒ 不接命中 ⇒ not-hittable。
  hitMarker.style.setProperty('pointerEvents', 'none');
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'sidebar-session-row-not-hittable',
    'a pointer-events:none marker must report not-hittable');
  hitMarker.style.removeProperty('pointerEvents');
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);

  // 销毁前的正例，确保卸载发生在 ready 状态也能撤干净。
  markers = [richMarker('s', [richButton('Pin')])];
  mountMarkers();
  snapshot = api.snapshot();
  assert.equal(snapshot.ready, true);

  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined, 'the probe bridge must be removed on unload');
  assert.equal(state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
    'the root mode attribute must be removed on unload');
  assert.equal(api.snapshot().ready, false, 'a destroyed row projection must never report ready');
  assert.equal(opened, 0);
  assert.equal(ownStyleOf(markers[0]).has(FOREGROUND_PROP), false,
    'unloading the row projection must restore the marker inline foreground property');

  // 其它模式不参与行投影前景交接：带同一个全局启动也不得改写任何 marker / 属性。
  const foreignMarker = richMarker('s', [richButton('Pin')]);
  const foreignState = boot(source, 'settings', {
    globals: { __DSHM_NATIVE_ROW_FOREGROUND__: '#F9FAFB' },
    querySelectorAll: (selector) => (selector === '[data-dshm-native-sidebar-session-row]' ? [foreignMarker] : []),
  });
  assert.notEqual(foreignState.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'),
    'sidebar-session-row', 'non-row modes must never adopt the row projection scope');
  assert.equal(ownStyleOf(foreignMarker).has(FOREGROUND_PROP), false,
    'non-row modes must not apply the row foreground handoff');
  assert.equal(foreignState.sandbox.__DSHM_NATIVE_ROW_FOREGROUND__, '#F9FAFB',
    'non-row modes must not consume or rewrite the row foreground global');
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
  // 行内投影与 `plugins.*` 槽位内嵌共用同一闸门，两种形态都必须在加载期放行。
  assert.ok(source.includes('  private surfaceWebEnabled(): boolean {\n' +
    '    return !(this.rowProjectionMode() || this.managerSlotMode()) || this.surfaceState !== STATE_FAILED;\n  }'),
    'the row projection and manager slot webs must share one failure-only enable gate');
  assert.ok(source.includes('.enabled(this.surfaceWebEnabled())'),
    'the row projection web must stay enabled while it loads, or the document never starts');
  assert.equal(source.includes('.enabled(this.rowProjectionMode() || this.managerSlotMode()'),
    false, 'the failure gate must be a named predicate, not an inline expression');
  assert.ok(source.includes("if (this.rowProjectionMode()) { this.onRowProjectionHover(hovered); }"),
    'the row projection must report its own hover so the host can hold the anchor');
  // 前景交接：只在该形态由 ArkUI 当前 desktop_surface_label_primary 资源解析真实 #RRGGBB，
  // 经 document start 的 __DSHM_NATIVE_ROW_FOREGROUND__ 交给页面；校验失败则传空串由页面退根主题。
  const resolveAt = source.indexOf('  private resolveRowProjectionForeground(): string {');
  const resolveEnd = resolveAt >= 0 ? source.indexOf('\n  }\n', resolveAt) : -1;
  assert.ok(resolveAt >= 0 && resolveEnd > resolveAt,
    'the row projection must resolve its foreground from the current ArkUI resource');
  const resolveBody = source.slice(resolveAt, resolveEnd);
  assert.ok(resolveBody.includes("$r('app.color.desktop_surface_label_primary').id"),
    'the row foreground must read the desktop_surface_label_primary resource, not a hardcoded light/dark value');
  assert.ok(resolveBody.includes('getUIContext().getHostContext()?.resourceManager'),
    'the row foreground must read the current host resource manager');
  assert.ok(resolveBody.includes('getColorSync(resourceId)'),
    'the row foreground must resolve the actual current #RRGGBB with getColorSync');
  assert.ok(resolveBody.includes('raw & 0xFFFFFF'),
    'the row foreground must strip the ARGB alpha channel before formatting #RRGGBB');
  assert.ok(resolveBody.includes('toString(16).toUpperCase()') && resolveBody.includes("'#' + hex"),
    'the row foreground must be formatted as uppercase #RRGGBB');
  assert.ok(resolveBody.includes('/^[0-9A-F]{6}$/'),
    'the row foreground must be strictly validated as six hex digits');
  assert.ok(resolveBody.includes("return '';"),
    'the row foreground must fall back to an empty string when the resource cannot be resolved');
  const scriptsAt = source.indexOf('  private startScripts(): Array<ScriptItem> {');
  const scriptsEnd = scriptsAt >= 0 ? source.indexOf('\n  }\n', scriptsAt) : -1;
  assert.ok(scriptsAt >= 0 && scriptsEnd > scriptsAt, 'startScripts must stay extractable');
  const scriptsBody = source.slice(scriptsAt, scriptsEnd);
  assert.ok(scriptsBody.includes("const rowForegroundRaw: string = this.rowProjectionMode() ? this.resolveRowProjectionForeground() : '';"),
    'the row foreground must only be resolved in the sidebar-session-row mode');
  assert.ok(scriptsBody.includes("const rowForeground: string = /^#[0-9A-F]{6}$/.test(rowForegroundRaw) ? rowForegroundRaw : '';"),
    'the row foreground handed to document start must be format-checked again');
  assert.ok(scriptsBody.includes('const rowForegroundAssignment: string = this.rowProjectionMode() ?'),
    'only the sidebar-session-row mode may assign the row foreground global');
  assert.ok(scriptsBody.includes('globalThis.__DSHM_NATIVE_ROW_FOREGROUND__ = ${JSON.stringify(rowForeground)};'),
    'document start must pass the validated row foreground through __DSHM_NATIVE_ROW_FOREGROUND__');
  assert.equal(scriptsBody.split('globalThis.__DSHM_NATIVE_ROW_FOREGROUND__').length - 1, 1,
    'the row foreground global must be assigned exactly once in the document start script');
  assert.ok(scriptsBody.includes('globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = ${mode};${rowForegroundAssignment}'),
    'the row foreground handoff must ride document start together with the surface mode');
  assert.equal(source.split('__DSHM_NATIVE_ROW_FOREGROUND__').length - 1, 1,
    'the row foreground global may only be assigned once in the desktop surface document start');
  assert.ok(source.includes('if (this.rowProjectionMode()) { return false; }'),
    'the row projection must never take keyboard focus away from the native rows');
  // 行内投影 / 侧栏页脚 / 管理器 / 侧栏槽位 / 用户子槽都是"就地透明投影"：加载期不画居中卡。
  // 断言按谓词集合核对：换行与先后顺序随合并变化，但这六个互斥条件一个都不能少。
  const statusGateMatch = source.replace(/\s+/g, ' ')
    .match(/if \(([^;{}]*?)\) \{ this\.statusOverlay\(\) \}/);
  assert.ok(statusGateMatch !== null,
    'the row projection must be gated by a named status-card predicate');
  const statusGateTerms = statusGateMatch[1].split(' && ').map((term) => term.trim());
  const composerSeatsStatusGuard =
    'desktopNativePluginSurfaceMode(this.mode) !== DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS';
  for (const term of statusGateTerms) {
    assert.ok(/^!this\.[A-Za-z]+Mode\(\)$/.test(term) || term === composerSeatsStatusGuard,
      `the loading / failure card gate must stay a conjunction of mode guards, saw ${term}`);
  }
  for (const predicate of ['inlineActionMenu', 'rowProjection', 'sidebarFooter', 'managerSlot',
    'sidebarSlot', 'userSlot']) {
    assert.ok(statusGateTerms.includes(`!this.${predicate}Mode()`),
      `the ${predicate} projection must never paint the loading / failure card`);
  }
  assert.ok(source.includes('incognitoMode: !(this.inputOverlayMode() || this.rowProjectionMode() || this.sidebarFooterMode() ||'),
    'the row projection must share the workspace storage or first-run dialogs replay forever');

  const start = source.indexOf('    // 行内投影只认精确会话');
  // 行内投影分支止于下一个形态分支；不能把 sidebar-slot / footer 的同一句
  // `this.bodyReady = next > 0;` 也算进行内块，否则"去掉行内高度闸"的自测变异会漏红。
  const end = source.indexOf('    // 侧栏槽位投影：与页脚同一条纪律', start);
  assert.ok(start >= 0 && end > start, 'the row projection snapshot branch must stay extractable');
  const block = source.slice(start, end);
  assert.ok(block.includes('snapshot.sessionId === this.sessionId'),
    'the row projection must only accept the injected session');
  assert.ok(block.includes('snapshot.contentHeight'),
    'the row projection must size itself from the page-measured height');
  assert.ok(block.includes('this.rowProjectionHeight !== next'),
    'the row projection must keep its measured height gate');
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

  // 行内投影卡：真源 `HoverCard.module.css:93-105` `.preview` =
  // r-lg(16) + bg-layer-1 + elevation-panel（0.5px border-l4 + panel shadow），
  // 空态（bodyReady=false）整条透明，描边与阴影一并收起。
  assert.ok(source.includes('(this.bodyReady ? $r(\'app.color.desktop_surface_layer1\') : Color.Transparent) : this.pageBackground())'),
    'the row projection card must sit on the layer-1 preview surface');
  assert.equal(source.includes("(this.bodyReady ? $r('app.color.desktop_surface_layer2') : Color.Transparent) : this.pageBackground())"),
    false, 'the row projection card must not fall back to the old layer-2 card surface');
  assert.ok(source.includes('.borderRadius(this.rowProjectionMode() ? DESKTOP_RADIUS_LG : 0)'),
    'the row projection card must take radius-lg like the WebUI hover card');
  assert.ok(source.includes('.border({ width: this.rowProjectionMode() && this.bodyReady ? DESKTOP_HAIRLINE_BORDER : 0,\n      color: $r(\'app.color.desktop_hairline_l4\') })'),
    'the row projection card must carry the hairline l4 stroke only once bodyReady');
  assert.ok(source.includes('.shadow({ radius: this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_RADIUS : 0,'),
    'the row projection card must use the real elevation-panel radius once bodyReady');
  assert.ok(source.includes('offsetY: this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_OFFSET_Y : 0,'),
    'the row projection card must use the shared elevation offset');
  assert.ok(source.includes("color: $r('app.color.desktop_surface_shadow_panel') })"),
    'the row projection card shadow must use the elevation-panel shadow token');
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

// 跨越真实脚本白名单和 ArkTS 解析器两道边界。只验证页面 snapshot() 会遗漏中途丢字段。
// Render each real client mode and round-trip its natural dimensions through the ArkWeb
// script and parser. A tiny bubble must not turn into a 900px assistant-actions card.
function checkUserSlotDimensions(read, surfaceSource) {
  const Host = runInNewContext(stripTypeScriptTypes('class Host {\n' + projectionMethods(surfaceSource,
    ['userSlotMode', 'reportUserSlotSize', 'applyAssistantActionsSnapshot']) + '\n} Host'),
    { ...modeConstants, STATE_READY: 'ready', desktopNativePluginSurfaceMode: value => value });
  for (const [mode, slot] of Object.entries({
    'user-images': 'conversation.chat.user.images', 'user-content': 'conversation.chat.user.content',
    'user-text': 'conversation.user.text', 'user-text-node': 'conversation.user.text.node',
  })) {
    let registered = true;
    let refresh = () => {};
    const styles = [];
    const attrs = new Map([['data-dshm-native-' + mode, 'u1'], ['data-dshm-native-plugin-session', 's']]);
    const size = { width: 55.2, height: 23.2 };
    const button = {
      nodeType: 1, childNodes: [], style: {}, hasAttribute: () => false,
      matches: selector => selector.includes('button'), getBoundingClientRect: () => size,
    };
    const owner = {
      nodeType: 1, style: { display: 'contents' }, childNodes: [button],
      hasAttribute: key => key === 'data-slot', getAttribute: key => key === 'data-plugin' ? 'qa-owner' : null,
    };
    const marker = {
      nodeType: 1, style: {}, childElementCount: 1, children: [owner], childNodes: [owner], textContent: '',
      hasAttribute: name => attrs.has(name), getAttribute: name => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, value), removeAttribute: name => attrs.delete(name),
      querySelectorAll: selector => selector.includes(slot) ? [owner] : [],
      getBoundingClientRect: () => size, scrollWidth: 61, scrollHeight: 18,
    };
    const entries = name => registered && name === slot ? [{ module: 'qa-owner', options: { id: 'qa' } }] : [];
    const state = boot(original, mode, {
      documentHead: { appendChild: tag => styles.push(tag.textContent), removeChild() {} },
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
        __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: { messageId: 'u1', turn: 4, seq: 7 },
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true, getComputedStyle: node => node.style ?? {},
        setTimeout: () => 1, clearTimeout() {},
      },
      ctx: { slots: { entriesOfSlot: entries, entries,
        subscribe(name, fn) { if (name === slot) refresh = fn; return () => {}; } } },
      querySelectorAll: selector => selector === '[data-dshm-native-' + mode + ']' ? [marker] : [],
    });
    const css = styles.join('').replace(/\s+/g, '');
    assert.ok(css.includes('width:max-content') && !css.includes('calc(100vw-32px)'),
      'user slots must use intrinsic sizing without the assistant card inset');
    const dims = value => [value.userSlotWidth, value.userSlotHeight];
    const snapshot = state.api.snapshot();
    assert.equal(snapshot.ready && snapshot.registered, true, mode + ' must render its registered owner');
    assert.deepEqual(dims(snapshot), [61, 24], mode + ' must measure scroll overflow and fractional bounds');
    const parsed = read(mode, null, state.api);
    assert.equal(parsed.selected, 'u1');
    assert.equal(parsed.registered && parsed.ready, true);
    assert.deepEqual(dims(parsed), [61, 24], 'bridge must preserve ' + mode + ' natural dimensions');
    const sizes = [];
    let closed = 0;
    const host = Object.assign(new Host(), {
      sessionId: 's', assistantTargetId: 'u1', mode, bodyReady: false,
      userSlotReportedWidth: 0, userSlotReportedHeight: 0,
      onUserSlotSize: (...args) => sizes.push(args), onClose() { closed++; },
    });
    for (const patch of [{ registered: false }, { sessionId: 'other' }, { selected: 'other' },
      { ready: false }, { userSlotWidth: 0 }, { userSlotHeight: 0 }]) {
      host.applyAssistantActionsSnapshot({ ...parsed, ...patch });
      assert.equal(host.bodyReady, false, 'native user slot must reject ' + JSON.stringify(patch));
    }
    assert.deepEqual(sizes, []);
    host.applyAssistantActionsSnapshot(parsed);
    host.applyAssistantActionsSnapshot(parsed);
    assert.equal(host.bodyReady, true);
    assert.deepEqual(sizes, [['s', mode, 'u1', 61, 24]], 'same size should be published only once');
    button.style.display = 'none';
    assert.equal(state.api.snapshot().ready, false, 'a hidden outlet cannot replace the native bubble');
    button.style.display = 'block';
    marker.scrollHeight = 999;
    size.width = 1200;
    assert.deepEqual(dims(state.api.snapshot()), [900, 720], 'responsive slot size must be remeasured and bounded');
    if (mode === 'user-text-node') {
      const from = (value, api = {}) => read(mode, null, { ...state.api, ...api, snapshot: () => value });
      for (const patch of [{ registered: false }, { ready: false }, { error: 'assistant-actions-empty' },
        { userSlotWidth: 0 }, { userSlotHeight: -5 }, { userSlotHeight: NaN }, { userSlotWidth: '60' }]) {
        assert.deepEqual(dims(from({ ...snapshot, ...patch })), [0, 0], 'invalid projection must have no size');
      }
      for (const patch of [{ mode: 'user-images' }, { sessionId: 'other' }, { selected: 'other' },
        { messageId: 'other' }, { turn: 5 }, { seq: 8 }]) {
        const rejected = from({ ...snapshot, ...patch });
        assert.equal(rejected.ready, false, 'wrong user target ' + JSON.stringify(patch));
        assert.deepEqual(dims(rejected), [0, 0]);
      }
      for (const patch of [{ mode: 'user-images' }, { sessionId: 'other' }, { selected: 'other' }]) {
        assert.equal(from(snapshot, patch).ready, false, 'wrong bridge ' + JSON.stringify(patch));
      }
    }
    registered = false;
    refresh();
    const withdrawn = state.api.snapshot();
    assert.equal(withdrawn.ready, false);
    assert.deepEqual(dims(withdrawn), [undefined, undefined], 'withdrawn slot must not publish stale dimensions');
    const revoked = read(mode, null, state.api);
    assert.deepEqual(dims(revoked), [0, 0]);
    host.applyAssistantActionsSnapshot(revoked);
    assert.equal(host.bodyReady, false);
    assert.deepEqual(sizes.at(-1), ['s', mode, 'u1', 0, 0], 'withdrawal must release the native bubble');
    assert.equal(closed, 1, 'no invisible web surface should intercept touches after withdrawal');
    assert.equal(attrs.has('data-dshm-native-user-slot-visible'), false);
    for (const stop of state.cleanups) stop();
  }
}

function nodeSnapshotParsers(source, bounds) {
  const fn = name => {
    const start = source.indexOf('function ' + name + '(');
    const end = source.indexOf('\n}', start);
    assert.ok(start >= 0 && end > start, 'missing native snapshot helper ' + name);
    return source.slice(start, end + 2);
  };
  const whitelist = source.slice(source.indexOf('const SEAT_KINDS:'), source.indexOf('const MAX_SEAT_NODES:'));
  const parser = [whitelist, ...['desktopSidebarPanelId', 'safeDesktopNativePluginLabel', 'menuTargetId',
    'parseDesktopNativePluginSnapshot', 'parseDesktopNativeNodeGeometry', 'emptyDesktopNativePluginSnapshot'].map(fn),
    '({ parseDesktopNativePluginSnapshot, parseDesktopNativeNodeGeometry })'].join('\n');
  const field = type => (row, key) => typeof row?.[key] === type ? row[key] : undefined;
  return runInNewContext(stripTypeScriptTypes(parser, { mode: 'strip' }), {
    ...bounds, parseJson(text) { try { return JSON.parse(text); } catch { return undefined; } }, getString: field('string'), getNumber: field('number'), getBoolean: field('boolean'),
    getArray: (row, key) => Array.isArray(row?.[key]) ? row[key] : undefined,
    isStringArray: Array.isArray, toStringArray: rows => rows, DESKTOP_SIDEBAR_SLOT_IDS: [],
    DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_CREATE: 'create', DESKTOP_NATIVE_PLUGIN_SIDEBAR_ACTION_BROWSE: 'browse',
    parseToastActionRegions: () => [], parseInputOverlayRegions: () => [], parseInputOverlaySideSize: () => 0,
  }, { timeout: 1000 });
}

function checkNodeBridgeSnapshots(source, surface, bounds) {
  const { parseDesktopNativePluginSnapshot: parse } = nodeSnapshotParsers(source, bounds);
  const read = (mode, payload, api = { mode, sessionId: 's', snapshot: () => payload }) => {
    surface.mode = mode;
    surface.sessionId = 's';
    const raw = runInNewContext(surface.snapshotScript(), {
      window: { location: { origin: surface.origin } },
      globalThis: { __DSHM_NATIVE_PLUGIN_SURFACE__: api, __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode },
      document: { querySelectorAll: () => [], querySelector: () => null },
    }, { timeout: 1000 });
    assert.equal(typeof raw, 'string');
    const result = JSON.parse(JSON.stringify(parse(raw)));
    assert.deepEqual(JSON.parse(JSON.stringify(parse(JSON.stringify(raw)))), result, 'ArkWeb quoted JSON must also parse');
    return result;
  };
  surface.assistantTargetJson = JSON.stringify({ messageId: 'u1', turn: 4, seq: 7 });
  checkUserSlotDimensions(read, source);
  const names = ['tool.call.toolview', 'conversation.user.text.node'];
  const entries = slot => names.includes(slot) ? [{ module: 'third-party-qa', options: {} }] : [];
  const probe = boot(original, 'conversation-node', {
    ctx: { slots: { entriesOfSlot: entries, entries, subscribe: () => () => {} } },
    globals: { __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's', __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1, clearTimeout() {} },
    querySelectorAll: () => [],
  });
  const signal = read('conversation-node', null, probe.api);
  assert.equal(signal.ready, false, 'the probe has no assistant-step');
  assert.deepEqual(signal.seatSlotNames.map(row => row.name), names, 'bridge must preserve registration before ready');
  for (const stop of probe.cleanups) stop();
  const anchor = { key: '9:tool-callt', x: 12, y: 34, width: 100, height: 26 };
  const seat = { nodeKey: anchor.key, kind: 'tool-node', slot: names[0] };
  const lane = { mode: 'node-lane', sessionId: 's', ready: true, nodeAnchorSessionId: 's', nodeGeometryVersion: 'lane-2',
    seatNodes: [seat], seatSlotNames: signal.seatSlotNames, nodeAnchors: [anchor] };
  const projected = read('node-lane', lane);
  const natural = read('node-lane', { ...lane, nodeAnchors: [{ ...anchor, contentHeight: 81 }] });
  assert.deepEqual(natural.nodeAnchors, [{ ...anchor, contentHeight: 81 }],
    'bridge must carry natural height separately from the measured hit rect');
  for (const key of ['seatNodes', 'seatSlotNames', 'nodeAnchors', 'nodeAnchorSessionId', 'nodeGeometryVersion']) {
    assert.deepEqual(projected[key], lane[key], 'bridge must carry ' + key);
  }
  for (const override of [{ mode: 'conversation-node' }, { sessionId: 'other' }, { ready: false },
    { nodeAnchorSessionId: 'other' }, { nodeGeometryVersion: 'x'.repeat(65) }]) {
    assert.deepEqual(read('node-lane', { ...lane, ...override }).nodeAnchors, [], 'unbound anchors must be rejected');
  }
  assert.deepEqual(read('node-lane', { ...lane, sessionId: 'other' }).seatSlotNames, []);
  assert.equal(read('node-lane', { ...lane, nodeAnchors: Array(50).fill(anchor) }).nodeAnchors.length, 32);
  const panel = { sessionId: 's', details: true, fold: true };
  const facts = read('session-panel', panel);
  assert.ok(facts.details && facts.fold, 'bridge must carry session panel factory facts');
  assert.equal(read('session-panel', { ...panel, sessionId: 'other' }).details, false);
  assert.equal(read('session-panel', { ...panel, fold: 'true' }).fold, false);
  const row = { panelId: 'example', label: 'Demo', icon: true, trailing: false };
  for (const mode of ['settings', 'general-extensions']) {
    const payload = { mode, sidebarPanelSlots: [row, { ...row, panelId: 'sidebar.bad' }] };
    assert.deepEqual(read(mode, payload).sidebarPanelSlots, [row], 'bridge must carry sidebar panel slots');
    assert.deepEqual(read(mode, { ...payload, mode: 'node-lane' }).sidebarPanelSlots, []);
  }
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
    ['  private assistantActionsMode(): boolean {', '\n  /** 命令 / 工具共用原位通道'],
    ['  private userSlotMode(): boolean {', '\n  /** 原版新会话选项'],
    ['  private snapshotScript(): string {', '\n  private selectScript'],
  ];
  const fragments = helperPairs.map(([startMarker, endMarker]) => {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, `input-overlay snapshot script dependency must stay extractable: ${startMarker}`);
    return source.slice(start, end);
  });
  const numericConstants = Object.fromEntries([...source.matchAll(
    /const (MAX_SECTIONS|MAX_MENU_ITEMS|MAX_TOAST_ACTION_REGIONS|MAX_INLINE_CONTENT_HEIGHT|MAX_CHAT_BODY_SLOTS|MAX_COMPOSER_DOCK_HEIGHT|MAX_COMPOSER_SEATS|MAX_MENU_TARGET_ID_CHARS|MAX_SEAT_NODES|MAX_SECTION_LABEL_CHARS): number = (\d+);/g,
  )].map((match) => [match[1], Number(match[2])]));
  for (const name of ['MAX_SECTIONS', 'MAX_MENU_ITEMS', 'MAX_TOAST_ACTION_REGIONS', 'MAX_INLINE_CONTENT_HEIGHT',
    'MAX_CHAT_BODY_SLOTS', 'MAX_COMPOSER_DOCK_HEIGHT', 'MAX_COMPOSER_SEATS']) {
    assert.ok(Number.isSafeInteger(numericConstants[name]), `snapshot numeric bound ${name} must remain explicit`);
  }
  // snapshotScript 的字符串模板在运行期还要读侧栏槽位白名单的长度；从源码提取同一份常量，
  // 让被测片段与生产同源，而不是在沙箱里裸成 ReferenceError。
  const sidebarSlotIdsMatch = source.match(/const DESKTOP_SIDEBAR_SLOT_IDS: string\[\] = \[([\s\S]*?)\];/);
  assert.ok(sidebarSlotIdsMatch, 'snapshot sidebar slot whitelist must stay explicit');
  const sidebarSlotIds = [...sidebarSlotIdsMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.ok(sidebarSlotIds.length > 0, 'snapshot sidebar slot whitelist must not be empty');
  const SnapshotSurface = runInNewContext(stripTypeScriptTypes(
    `class InputOverlaySnapshotSurface {\n${fragments.join('\n')}\n}\nInputOverlaySnapshotSurface`, { mode: 'strip' }), {
      ...modeConstants,
      ...numericConstants,
      DESKTOP_SIDEBAR_SLOT_IDS: sidebarSlotIds,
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
  checkNodeBridgeSnapshots(source, surface, numericConstants);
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
  /*
   * 独立 composer.dock 高度必须由脚本显式透传并夹到 0..240vp：
   * 漏传会让原生永远不预留高度；不夹上限会让异常大值把输入卡撑爆；坏值必须收成 0。
   */
  assert.equal(typeof result.composerDockHeight, 'number',
    'the generated snapshot script must always report composerDockHeight');
  assert.equal(result.composerDockHeight, 0, 'a snapshot without a dock contribution must report zero height');
  const dockSnapshot = { ...sourceSnapshot, composerDockHeight: 48 };
  const withDock = evaluate('input-overlay', dockSnapshot);
  assert.equal(withDock.composerDockHeight, 48,
    'the generated snapshot script must pass the measured dock height through unchanged');
  const clampedDock = evaluate('input-overlay', { ...sourceSnapshot, composerDockHeight: 999 });
  assert.equal(clampedDock.composerDockHeight, 240,
    'an oversized dock height must clamp to the 240vp cap inside the snapshot script');
  const badDock = evaluate('input-overlay', { ...sourceSnapshot, composerDockHeight: 'tall' });
  assert.equal(badDock.composerDockHeight, 0,
    'a malformed dock height must collapse to zero');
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
    // 挂载门禁会清空独立停靠槽并收回已发布矩形；装配真实方法而不是空桩。
    fragment(source, '  private dropComposerSeatRect(id: string): void {',
      '\n  /** 把逐槽几何拼成页面注入表', 'composer seat rect withdrawal'),
    fragment(source, '  private publishComposerSeatRects(): void {',
      '\n  /** 原版该槽已就绪', 'composer seat rect publishing'),
    fragment(source, '  private clearComposerDockState(): void {',
      '\n  /**\n   * 输入浮层快照上报的 composer.dock 高度', 'composer dock state reset'),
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
  const dockSeatId = /const COMPOSER_DOCK_SEAT_ID: string = '([^']+)';/.exec(source);
  assert.ok(dockSeatId !== null,
    'conversation input-overlay fixture requires the standalone dock seat constant');
  const Pane = runInNewContext(stripTypeScriptTypes(`${draftCode}\nclass InputOverlayPane {\n${paneCode}\n}\nInputOverlayPane`, {
    mode: 'strip',
  }), { Math, JSON, COMPOSER_DOCK_SEAT_ID: dockSeatId[1] });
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
    // 换会话分支会清空原版座位缓存并撤销侧槽预留；夹具必须带着生产的初始字段。
    pane.composerSeatSurfaceMounted = false;
    pane.composerSeatReadyIds = [];
    pane.composerSeatBox = new Map();
    pane.composerSeatRects = '';
    // 独立停靠槽字段与视口偏移：生产清槽与重发矩形都会读写它们。
    pane.composerDockSession = '';
    pane.composerDockHeight = 0;
    pane.inputOverlayViewportX = 0;
    pane.inputOverlayViewportY = 0;
    pane.inputRightWidth = 0;
    pane.inputRightAnchor = '';
    pane.inputLeftWidth = 0;
    pane.inputLeftAnchor = '';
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
  const helperStart = source.indexOf('  private resetInputRightPlaceholder(): void {', start);
  const end = source.indexOf('\n  private completeComposerHydrationIfApplied(): boolean {', start);
  assert.ok(start >= 0 && helperStart > start && end > helperStart,
    'input-overlay mount gate and its side-slot reset helper must stay extractable');
  const method = source.slice(start, end);
  // 方法块现在会清空独立停靠槽；夹具必须装配真实的清槽 / 收回矩形 / 拼接矩形方法，
  // 而不是用空桩绕过生产分支（否则 clearComposerDockState 缺失会直接炸）。
  const dockMethodHeaders = [
    '  private clearComposerDockState(): void {',
    '  private dropComposerSeatRect(id: string): void {',
    '  private publishComposerSeatRects(): void {',
  ];
  const dockMethods = dockMethodHeaders.map((header) => {
    const methodStart = source.indexOf(header);
    const methodEnd = methodStart < 0 ? -1 : source.indexOf('\n  }', methodStart);
    assert.ok(methodStart >= 0 && methodEnd > methodStart,
      'input-overlay mount fixture requires the real dock helper: ' + header.trim());
    return source.slice(methodStart, methodEnd + 4);
  }).join('\n');
  const dockSeatIdMatch = /const COMPOSER_DOCK_SEAT_ID: string = '([^']+)';/.exec(source);
  assert.ok(dockSeatIdMatch !== null,
    'input-overlay mount fixture requires the standalone dock seat constant');
  const Surface = runInNewContext(stripTypeScriptTypes(
    `class InputOverlayMountSurface {\n${method}\n${dockMethods}\n}\nInputOverlayMountSurface`, { mode: 'strip' }),
  { COMPOSER_DOCK_SEAT_ID: dockSeatIdMatch[1] },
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
  // 会话切换分支会清空原版座位缓存并撤销侧槽预留；这些字段必须与生产初始状态一致。
  surface.composerSeatSurfaceMounted = false;
  surface.composerSeatProbe = false;
  surface.composerSeatReadyIds = [];
  surface.composerSeatBox = new Map();
  surface.composerSeatRects = '';
  // 独立停靠槽状态与视口偏移同样按生产初始值装配，供 clearComposerDockState / publishComposerSeatRects 使用。
  surface.composerDockSession = '';
  surface.composerDockHeight = 0;
  surface.inputOverlayViewportX = 0;
  surface.inputOverlayViewportY = 0;
  surface.inputRightCaptureJson = '';
  surface.inputRightWidth = 0;
  surface.inputRightAnchor = '';
  surface.inputLeftWidth = 0;
  surface.inputLeftAnchor = '';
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
  assert.equal(surface.composerSeatSurfaceMounted, false,
    'without a third-party seat probe the composer-seats WebView must stay unmounted');
  surface.composerSeatProbe = true;
  update();
  assert.equal(surface.composerSeatSurfaceMounted, true,
    'the probe plus an exact hydrated session may mount the composer-seats surface');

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

  // Same-session updates must preserve the original seat cache and the side-slot reservation.
  surface.composerSeatBox.set('conversation.composer', [1, 2, 3, 4]);
  surface.composerSeatReadyIds = ['conversation.composer'];
  surface.composerSeatSurfaceMounted = true;
  surface.composerSeatRects = '{"conversation.composer":[1,2,3,4]}';
  surface.inputRightWidth = 96;
  surface.inputRightAnchor = 'conversation.input.right';
  surface.inputRightCaptureJson = '{"serial":1}';
  update();
  assert.equal(surface.composerSeatBox.size, 1, 'same-session updates must keep the original seat cache');
  assert.deepEqual(surface.composerSeatReadyIds, ['conversation.composer']);
  assert.equal(surface.composerSeatSurfaceMounted, true);
  assert.equal(surface.composerSeatRects, '{"conversation.composer":[1,2,3,4]}');
  assert.equal(surface.inputRightWidth, 96, 'same-session updates must keep the side-slot width');
  assert.equal(surface.inputRightAnchor, 'conversation.input.right');
  assert.equal(surface.inputRightCaptureJson, '{"serial":1}');

  // A stale A document cannot leak into B. The surface waits for B's snapshot
  // and owner hydration, then accepts B even when it is a valid blank session.
  surface.sessionId = 'session-B';
  surface.draftSessionId = 'session-B';
  surface.composerSession = 'session-A';
  surface.snapshot = { sessionId: 'session-A', loading: false, blank: false };
  update();
  assert.equal(surface.inputOverlaySurfaceMounted, false, 'old-session body must be hidden after selection changes');
  assert.equal(surface.composerSeatSurfaceMounted, false, 'an unmounted surface must not claim seat handoffs');
  assert.equal(surface.composerSeatReadyIds.length, 0);
  surface.composerSession = 'session-B';
  surface.snapshot = { sessionId: 'session-B', loading: false, blank: true };
  surface.inputOverlayStateSessionReady = false;
  surface.composerHydratingSession = 'session-B';
  update();
  assert.equal(surface.composerSeatBox.size, 0, 'the new snapshot session must drop the previous seat cache');
  assert.equal(surface.composerSeatRects, '', 'the new snapshot session must drop previous seat rects');
  assert.equal(surface.inputRightWidth, 0, 'the new snapshot session must revoke the side-slot reservation');
  assert.equal(surface.inputRightAnchor, '');
  assert.equal(surface.inputRightCaptureJson, '');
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

/*
 * 原生输入区投影（composer-seats / input-overlay）真实撤销：
 *   · Surface 统一由 revokeComposerProjection() 收口：清空四个投影字段、收回 dock 高度、
 *     撤掉贡献探针，并在 composer-seats 下把空 ready 清单推给宿主；
 *   · fail() / aboutToDisappear() / onPageBegin() 必须真实调用该收口（失败、卸载、文档重载）；
 *   · 宿主 pane 保留 clearComposerDockState()；轨迹切换与嵌入切换必须主动清空 dock 状态 /
 *     摘掉 dock 矩形（或触发会按 !showTrajectory / !embedded 卸载并清理的更新路径）。
 */
function checkComposerProjectionCleanup(nativeSource = nativeSurface, paneSource = conversationPane) {
  const REVOKE_SIGNATURE = 'private revokeComposerProjection(): void {';
  const revokeBody = methodBodyOf(nativeSource, REVOKE_SIGNATURE);
  assert.ok(revokeBody.length > 0,
    'the ArkUI surface must expose one unified revokeComposerProjection() withdrawal method');
  for (const line of [
    "this.composerSeatRectsInjected = '';",
    "this.composerSeatIds = '';",
    "this.composerSeatReadyIds = '';",
    'this.composerSeatHitRects = [];',
    'this.resetComposerDockHeight();',
    'this.publishComposerSeatProbe(false);',
    "this.onComposerSeats('', '');",
    'DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS',
  ]) {
    assert.ok(revokeBody.includes(line),
      'revokeComposerProjection() must withdraw every composer projection field and report the empty list: ' + line);
  }
  // 真跑统一撤销方法：composer-seats 下所有字段清零、dock 高度收回、探针熄灭、空清单回调一次；
  // 其它外观只清投影字段，不向 composer-seats 回调乱发空清单。
  const RevokeClass = runInNewContext(stripTypeScriptTypes(
    `class ComposerProjectionRevoke {\n  ${REVOKE_SIGNATURE}\n${revokeBody}\n  }\n}\nComposerProjectionRevoke`,
    { mode: 'strip' }), {
    ...modeConstants,
    desktopNativePluginSurfaceMode: (mode) => mode,
  }, { timeout: 1000 });
  for (const mode of [modeConstants.DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS, 'input-overlay', 'settings']) {
    const target = new RevokeClass();
    const calls = [];
    target.mode = mode;
    target.inputOverlayMode = () => mode === 'input-overlay';
    target.composerSeatRectsInjected = '{"conversation.composer":{"x":1}}';
    target.composerSeatIds = 'conversation.composer';
    target.composerSeatReadyIds = 'conversation.composer';
    target.composerSeatHitRects = [{ id: 'conversation.composer', x: 1, y: 2, width: 3, height: 4 }];
    target.resetComposerDockHeight = () => { calls.push('resetDock'); };
    target.publishComposerSeatProbe = (value) => { calls.push('probe:' + String(value)); };
    target.onComposerSeats = (session, ids) => { calls.push('seats:' + session + ':' + ids); };
    target.revokeComposerProjection();
    if (mode === modeConstants.DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {
      assert.equal(target.composerSeatRectsInjected, '', 'revoke must clear the injected rect payload');
      assert.equal(target.composerSeatIds, '', 'revoke must clear the published seat ids');
      assert.equal(target.composerSeatReadyIds, '', 'revoke must clear the ready seat list');
      assert.ok(Array.isArray(target.composerSeatHitRects) && target.composerSeatHitRects.length === 0,
        'revoke must clear the hit rect table');
      assert.ok(calls.includes('seats::'),
        'revoke must push the exact empty ready list to the host in composer-seats mode');
    } else if (mode === 'input-overlay') {
      assert.ok(calls.includes('resetDock'), 'revoke must retract the standalone dock height in input-overlay mode');
      assert.ok(calls.includes('probe:false'), 'revoke must extinguish the composer seat contribution probe in input-overlay mode');
      assert.equal(calls.some((entry) => entry.startsWith('seats:')), false,
        'revoke must not push composer-seat callbacks outside composer-seats mode');
    } else {
      assert.deepEqual(calls, [], 'revoke must not touch composer projection callbacks in unrelated modes');
    }
  }
  // 失败 / 卸载 / 重载（onPageBegin）都必须是真实调用，而不是只在方法里复制一半清理。
  const lifecycle = [
    ['fail', 'private fail(): void {'],
    ['aboutToDisappear', 'aboutToDisappear(): void {'],
    ['onPageBegin', '.onPageBegin((event: OnPageBeginEvent): void => {'],
  ];
  for (const [label, signature] of lifecycle) {
    const body = methodBodyOf(nativeSource, signature);
    assert.ok(body.length > 0, label + ' must remain extractable from the native surface source');
    assert.ok(body.includes('this.revokeComposerProjection();'),
      label + ' must call revokeComposerProjection() so failure / unload / reload cannot leave a stale projection');
  }
  const restartBody = methodBodyOf(nativeSource, 'private restart(): void {');
  assert.ok(restartBody.includes('this.revokeComposerProjection();') ||
    restartBody.includes("this.onComposerSeats('', '');"),
  'restart must keep withdrawing the composer projection');

  // 宿主 pane：独立停靠槽清理不能丢字段或漏掉 dock 矩形。
  const clearBody = methodBodyOf(paneSource, 'private clearComposerDockState(): void {');
  assert.ok(clearBody.length > 0, 'the pane must keep clearComposerDockState()');
  for (const line of ["this.composerDockSession = '';", 'this.composerDockHeight = 0;',
    'this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID);']) {
    assert.ok(clearBody.includes(line), 'clearComposerDockState() must clear the dock state and rect: ' + line);
  }

  /** 读取 @Watch('name') 挂在某个字段上的方法体。 */
  const watcherBodiesFor = (field) => {
    const out = [];
    const watchPattern = new RegExp("@Watch\\(['\"]([^'\"]+)['\"]\\)\\s*(?:(?:@[A-Za-z]+\\([^)]*\\)|private|public|protected|readonly)\\s*)*" + field + "\\b", 'g');
    let match;
    while ((match = watchPattern.exec(paneSource)) !== null) {
      const methodName = match[1];
      const methodPattern = new RegExp('(?:private\\s+)?' + methodName + '\\s*\\([^)]*\\)\\s*(?::\\s*[^{}]+)?\\{', 'g');
      const methodMatch = methodPattern.exec(paneSource);
      if (methodMatch !== null) {
        const body = methodBodyOf(paneSource, methodMatch[0]);
        if (body.length > 0) out.push(body);
      }
    }
    return out;
  };
  const hasDirectCleanup = (text) => text.includes('this.clearComposerDockState();') ||
    text.includes('this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID)');
  const hasSurfaceUpdateCall = (text) => text.includes('this.updateComposerSeatSurfaceMount();') ||
    text.includes('this.updateInputOverlaySurfaceMount();');
  const updateMountBody = methodBodyOf(paneSource, 'private updateComposerSeatSurfaceMount(): void {');
  assert.ok(updateMountBody.length > 0, 'the pane must keep updateComposerSeatSurfaceMount()');
  const mountGateMatch = /if \(this\.composerSeatSurfaceMounted[\s\S]{0,400}?\) \{/.exec(paneSource);
  const mountGate = mountGateMatch === null ? '' : mountGateMatch[0];
  // 可选：生产把嵌入 / 轨迹门禁收进一个布尔 helper。
  const helperNames = [];
  const helperPattern = /private\s+([A-Za-z0-9_]+)\(\):\s*boolean\s*\{/g;
  let helperMatch;
  while ((helperMatch = helperPattern.exec(paneSource)) !== null) {
    const helperBody = methodBodyOf(paneSource, helperMatch[0]);
    if (helperBody.includes('this.embedded') && helperBody.includes('this.showTrajectory')) {
      helperNames.push(helperMatch[0].slice('private '.length, helperMatch[0].indexOf('(')));
    }
  }
  const gateText = [updateMountBody, mountGate].join('\n');
  const gateGuards = (field) => gateText.includes('!this.' + field) ||
    helperNames.some((name) => gateText.includes('this.' + name + '()'));
  const trajectoryWatchers = watcherBodiesFor('showTrajectory');
  const trajectoryBodies = methodBodyOf(paneSource, 'private selectView(trajectory: boolean): void {') +
    '\n' + trajectoryWatchers.join('\n');
  assert.ok(trajectoryBodies.trim().length > 0, 'the pane must keep the trajectory switch path');
  const trajectoryCleanup = hasDirectCleanup(trajectoryBodies) ||
    (hasSurfaceUpdateCall(trajectoryBodies) && gateGuards('showTrajectory'));
  assert.ok(trajectoryCleanup,
    'switching to the trajectory view must actively clear the composer dock state / rect (or run a guarded surface update)');
  const embeddedWatchers = watcherBodiesFor('embedded');
  const embeddedBodies = embeddedWatchers.join('\n');
  const embeddedCleanup = embeddedWatchers.length > 0 && (hasDirectCleanup(embeddedBodies) ||
    (hasSurfaceUpdateCall(embeddedBodies) && gateGuards('embedded'))) ||
    (gateGuards('embedded') && hasSurfaceUpdateCall(methodBodyOf(paneSource, 'private updateInputOverlaySurfaceMount(): void {')));
  assert.ok(embeddedCleanup,
    'the embedded pane must actively clear the composer dock state / rect on embed changes and unmount the seats surface');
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
   *   · `right.width/height` 只认有限正数，异常页面不能把原生工具栏撑开；
   *   · 四个来源（controls / portals / right.controls / left.controls）共用 32 条预算：
   *     完全相同矩形去重但保留同名不同位置的控件（两颗铅笔），首组占满 32 条时左右槽仍要有覆盖，
   *     非法值绝不进入 responseRegion，未饱和时保持原顺序（对照组 → portals → 右槽 → 左槽）。
   */
  const parserSignature = 'function parseInputOverlayRegions(root: Object): DesktopNativeOverlayRect[] {';
  const parserStart = source.indexOf(parserSignature);
  // 允许新生产函数在解析器前放同文件的小助手：从紧邻的导出接口之后开始切，助手一并带入沙箱。
  const anchorText = 'export interface DesktopNativeNodeAnchor {';
  const anchorIndex = parserStart >= 0 ? source.lastIndexOf(anchorText, parserStart) : -1;
  const anchorEnd = anchorIndex >= 0 ? source.indexOf('\n}\n', anchorIndex) : -1;
  const start = anchorEnd > 0 && anchorEnd < parserStart ? anchorEnd + 3 : parserStart;
  const end = source.indexOf('/** `snapshot()` 的归一化结果', parserStart);
  assert.ok(parserStart >= 0 && end > parserStart, 'input-overlay right-slot parsing must stay extractable');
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
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const rect = (id, x, y, width, height) => ({ id, rect: { x, y, width, height } });
  const rectOf = (x, y, width, height) => ({ x, y, width, height });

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

  // 四组有效项未饱和：顺序必须保持 controls → portals → right → left，且左槽同样进入命中表。
  const fourGroups = parse.parseInputOverlayRegions({
    controls: [rect('c1', 10, 10, 20, 20)],
    portals: [rect('p1', 40, 10, 20, 20)],
    right: { width: 120, height: 28, controls: [rect('r1', 70, 10, 22, 28)] },
    left: { width: 96, height: 28, controls: [rect('l1', 100, 10, 20, 20)] },
  });
  assert.deepEqual(plain(fourGroups), [
    rectOf(10, 10, 20, 20), rectOf(40, 10, 20, 20), rectOf(70, 10, 22, 28), rectOf(100, 10, 20, 20),
  ], 'all four sources must be covered in their original order before the 32-region budget is saturated');

  // 完全相同矩形必须去掉（含跨组重复），但去重只看几何、不看 id：
  // 两颗同名（同 id）不同位置的铅笔必须都保留，顺序按首次出现稳定。
  const duplicateFixture = parse.parseInputOverlayRegions({
    controls: [rect('c1', 10, 10, 20, 20), rect('c-same', 10, 10, 20, 20)],
    portals: [rect('p1', 40, 10, 20, 20), rect('p-same', 10, 10, 20, 20)],
    right: { width: 120, height: 28, controls: [
      rect('pencil', 70, 10, 22, 28),
      rect('pencil', 100, 10, 22, 28),
      rect('r-same', 40, 10, 20, 20),
    ] },
    left: { width: 96, height: 28, controls: [
      rect('left-a', 130, 10, 20, 20),
      rect('left-same', 70, 10, 22, 28),
    ] },
  });
  assert.deepEqual(plain(duplicateFixture), [
    rectOf(10, 10, 20, 20), rectOf(40, 10, 20, 20),
    rectOf(70, 10, 22, 28), rectOf(100, 10, 22, 28), rectOf(130, 10, 20, 20),
  ], 'identical rectangles must collapse to their first occurrence while both same-id pencils at different positions survive');

  // 重复项不得偷吃 32 条预算：40 个相同矩形 + 40 个相同 portal + 两颗铅笔 + 左槽，去重后只有 5 条。
  const duplicateHeavy = parse.parseInputOverlayRegions({
    controls: Array.from({ length: 40 }, (_, index) => rect('c-' + index, 10, 10, 20, 20)),
    portals: Array.from({ length: 40 }, (_, index) => rect('p-' + index, 40, 10, 20, 20)),
    right: { width: 120, height: 28, controls: [
      rect('pencil', 70, 10, 22, 28), rect('pencil', 100, 10, 22, 28),
    ] },
    left: { width: 96, height: 28, controls: [rect('left-a', 130, 10, 20, 20)] },
  });
  assert.deepEqual(plain(duplicateHeavy), [
    rectOf(10, 10, 20, 20), rectOf(40, 10, 20, 20),
    rectOf(70, 10, 22, 28), rectOf(100, 10, 22, 28), rectOf(130, 10, 20, 20),
  ], 'duplicate rectangles must be dropped before the 32-item budget so they cannot crowd out side slots');

  // 非法值一律过滤（不可有限 / 零宽 / 负高 / 越界 / 非数字 / 缺字段），且不得占预算或进入响应区。
  const invalidFixture = {
    controls: [
      null, undefined, 'x', 7, {}, { rect: null },
      { rect: { x: NaN, y: 0, width: 10, height: 10 } },
      { rect: { x: 0, y: Infinity, width: 10, height: 10 } },
      { rect: { x: 0, y: 0, width: -Infinity, height: 10 } },
      { rect: { x: 0, y: 0, width: 0, height: 10 } },
      { rect: { x: 0, y: 0, width: 10, height: -1 } },
      { rect: { x: 0, y: 0, width: 4097, height: 10 } },
      { rect: { x: 0, y: 0, width: 10, height: 4097 } },
      { rect: { x: 16385, y: 0, width: 10, height: 10 } },
      { rect: { x: 0, y: -16385, width: 10, height: 10 } },
      { rect: { x: '1', y: 0, width: 10, height: 10 } },
      { rect: { x: 0, y: 0, width: 10 } },
    ],
    portals: [{ rect: { x: 0, y: 0, width: 10 } }, { rect: { x: 0, y: 0, width: 10, height: 0 } }],
    right: { width: 120, height: 28, controls: [
      { id: 'bad-right', rect: { x: 0, y: 0, width: 0, height: 28 } },
      rect('good-right', 300, 400, 90, 28),
    ] },
    left: { width: 96, height: 28, controls: [
      { id: 'bad-left', rect: { x: 0, y: 0, width: 10, height: NaN } },
      rect('good-left', 20, 400, 40, 28),
    ] },
  };
  assert.deepEqual(plain(parse.parseInputOverlayRegions(invalidFixture)), [
    rectOf(300, 400, 90, 28), rectOf(20, 400, 40, 28),
  ], 'malformed or out-of-range rectangles must never reach responseRegion');

  // 复现事故：浮层首组自带 32 条合法矩形，旧实现把 32 条预算全占满，左右槽控件被挤掉。
  // 四组有效项都必须有覆盖，总数仍封顶 32，且每一项都来自输入、无重复。
  const controls32 = Array.from({ length: 32 }, (_, index) => rect('overlay-' + index, 10 + index * 20, 100, 12, 12));
  const portals2 = [rect('portal-a', 10, 200, 12, 12), rect('portal-b', 40, 200, 12, 12)];
  const rightPencil = rectOf(300, 400, 90, 28);
  const leftControl = rectOf(20, 400, 40, 28);
  const saturatedExact = parse.parseInputOverlayRegions({
    controls: controls32,
    portals: portals2,
    right: { width: 120, height: 28, controls: [rect('right-continue', 300, 400, 90, 28)] },
    left: { width: 96, height: 28, controls: [rect('left-only', 20, 400, 40, 28)] },
  });
  const saturatedExactPlain = plain(saturatedExact);
  assert.equal(saturatedExactPlain.length, 32, 'a saturated snapshot must still cap the hit table at 32 regions');
  const sourceRects = controls32.map((item) => item.rect).concat(portals2.map((item) => item.rect),
    [rightPencil, leftControl]);
  const sourceKeys = sourceRects.map((item) => [item.x, item.y, item.width, item.height].join(','));
  const exactKeys = saturatedExactPlain.map((item) => [item.x, item.y, item.width, item.height].join(','));
  assert.equal(new Set(exactKeys).size, exactKeys.length, 'saturated regions must be unique after geometry dedupe');
  assert.ok(exactKeys.every((key) => sourceKeys.includes(key)), 'saturated regions must only contain source rectangles');
  assert.ok(exactKeys.some((key) => key === [300, 400, 90, 28].join(',')),
    '32 overlay controls must never squeeze the right-slot rectangle out of responseRegion');
  assert.ok(exactKeys.some((key) => key === [20, 400, 40, 28].join(',')),
    '32 overlay controls must never squeeze the left-slot rectangle out of responseRegion');
  assert.ok(exactKeys.some((key) => controls32.some((item) => key === [item.rect.x, item.rect.y, item.rect.width,
    item.rect.height].join(','))), 'overlay controls must keep at least one covered region when saturated');
  assert.ok(exactKeys.some((key) => portals2.some((item) => key === [item.rect.x, item.rect.y, item.rect.width,
    item.rect.height].join(','))), 'overlay portals must keep at least one covered region when saturated');

  // 更极端的饱和：首组 40 条 + portals 12 条 + 两侧槽，仍须四组都有覆盖并封顶 32。
  const controls40 = Array.from({ length: 40 }, (_, index) => rect('overlay-' + index, 10 + index * 20, 100, 12, 12));
  const portals12 = Array.from({ length: 12 }, (_, index) => rect('portal-' + index, 10 + index * 20, 200, 12, 12));
  const saturatedWide = plain(parse.parseInputOverlayRegions({
    controls: controls40,
    portals: portals12,
    right: { width: 120, height: 28, controls: [rect('right-continue', 300, 400, 90, 28)] },
    left: { width: 96, height: 28, controls: [rect('left-only', 20, 400, 40, 28)] },
  }));
  assert.equal(saturatedWide.length, 32, 'an oversubscribed snapshot must still cap the hit table at 32 regions');
  const wideKeys = saturatedWide.map((item) => [item.x, item.y, item.width, item.height].join(','));
  assert.equal(new Set(wideKeys).size, wideKeys.length, 'oversubscribed regions must be unique');
  assert.ok(wideKeys.includes([300, 400, 90, 28].join(',')), 'right-slot coverage must survive oversubscription');
  assert.ok(wideKeys.includes([20, 400, 40, 28].join(',')), 'left-slot coverage must survive oversubscription');
  assert.ok(wideKeys.some((key) => controls40.some((item) => key === [item.rect.x, item.rect.y, item.rect.width,
    item.rect.height].join(','))), 'overlay controls must keep coverage under oversubscription');
  assert.ok(wideKeys.some((key) => portals12.some((item) => key === [item.rect.x, item.rect.y, item.rect.width,
    item.rect.height].join(','))), 'overlay portals must keep coverage under oversubscription');
  assert.ok(wideKeys.every((key) => sourceKeys.includes(key) || portals12.some((item) =>
    key === [item.rect.x, item.rect.y, item.rect.width, item.rect.height].join(','))),
  'oversubscribed regions must only contain source rectangles');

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

function checkInputOverlayRightFocusRestore(source) {
  /*
   * 右槽焦点恢复护栏（applyInputOverlayMode 里的 rightFocus*）：
   *   · 按真实 DOM 身份（点中节点或其 [data-slot-item] 所属项）跟踪，不按 aria-label：
   *     两颗同名铅笔 A/B 各属一项，A 的旧编辑框重试不得在点 B 后继续夺焦；
   *   · 新的 pointerdown / 焦点切到别的控件 / 原组件内部重挂新焦点 / 目标 detach / 销毁
   *     都要取消旧重试；宿主焦点交接造成的短暂 window blur + focusout 仍要恢复焦点；
   *   · 既有输入浮层命中区（含同名铅笔矩形）用例不在本函数内改动。
   */
  const makeRig = () => {
    let now = 1000;
    const timers = [];
    let nextTimer = 1;
    const docListeners = new Map();
    const winListeners = new Map();
    const bindStore = (store) => ({
      add(type, fn, capture) {
        const list = store.get(type) ?? [];
        list.push({ fn, capture: (capture === true || capture?.capture === true) });
        store.set(type, list);
      },
      remove(type, fn, capture) {
        const list = store.get(type) ?? [];
        store.set(type, list.filter((item) => item.fn !== fn || item.capture !== (capture === true || capture?.capture === true)));
      },
      fire(event, capture) {
        for (const item of (store.get(event.type) ?? []).slice()) {
          if (event.stopped) break;
          if (item.capture === capture) item.fn(event);
        }
      },
      size() {
        let total = 0;
        for (const list of store.values()) total += list.length;
        return total;
      },
    });
    const docEvents = bindStore(docListeners);
    const winEvents = bindStore(winListeners);
    // A stopped window capture never reaches document or the plugin. Native focus/blur
    // reach the target but do not bubble. React's delegated focusout can close the editor.
    const dispatch = (type, target, extra = {}) => {
      const event = {
        type, target, relatedTarget: null, isTrusted: true, stopped: false,
        defaultPrevented: false, preventDefault() { this.defaultPrevented = true; },
        stopImmediatePropagation() { this.stopped = true; }, ...extra,
      };
      winEvents.fire(event, true);
      if (target !== win) {
        docEvents.fire(event, true);
        if (!event.stopped) target.onPluginEvent?.(event);
        if (type === 'blur' || type === 'focus') return event;
        docEvents.fire(event, false);
      }
      winEvents.fire(event, false);
      return event;
    };
    let doc = null;
    let docHasFocus = true;
    const element = (tag, attrs = {}, parent = null) => {
      const node = {
        nodeType: 1, tagName: ['svg', 'path'].includes(tag) ? tag : tag.toUpperCase(),
        attrs: new Map(Object.entries(attrs)),
        parentElement: parent,
        children: [],
        __detached: false,
        focusCalls: [],
        getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; },
        setAttribute(name, value) { this.attrs.set(name, String(value)); },
        removeAttribute(name) { this.attrs.delete(name); },
        get isConnected() {
          let cursor = this;
          while (cursor !== null && cursor !== undefined) {
            if (cursor.__detached === true) return false;
            cursor = cursor.parentElement;
          }
          let root = this;
          while (root.parentElement !== null && root.parentElement !== undefined) root = root.parentElement;
          return root === doc.body || root === doc.documentElement || root.__attached === true;
        },
        contains(other) {
          let cursor = other;
          while (cursor !== null && cursor !== undefined) {
            if (cursor === this) return true;
            cursor = cursor.parentElement;
          }
          return false;
        },
        closest(selector) {
          let cursor = this;
          while (cursor !== null && cursor !== undefined) {
            if (selector === '[data-dshm-native-input-right]'
              && cursor.attrs.has('data-dshm-native-input-right')) return cursor;
            if (selector === '[data-slot-item]' && cursor.attrs.has('data-slot-item')) return cursor;
            cursor = cursor.parentElement;
          }
          return null;
        },
        focus(options) {
          this.focusCalls.push(options ?? null);
          if (this.isConnected !== true) return;
          doc.activeElement = this;
          dispatch('focus', this);
          dispatch('focusin', this);
        },
      };
      if (parent !== null) parent.children.push(node);
      return node;
    };
    const html = element('html', {});
    html.__attached = true;
    const body = element('body', {}, html);
    const bodyPresses = [];
    body.dispatchEvent = (event) => {
      assert.equal(event.type, 'pointerdown');
      assert.equal(event.isTrusted, false);
      bodyPresses.push(event);
      return !dispatch(event.type, body, { isTrusted: false }).defaultPrevented;
    };
    const rightRoot = element('div', { 'data-dshm-native-input-right': 's' }, body);
    const content = element('span', { 'data-dshm-native-input-right-content': 's' }, rightRoot);
    const itemA = element('div', { 'data-slot-item': '', 'data-plugin': 'dsh-editable-send' }, content);
    const itemB = element('div', { 'data-slot-item': '', 'data-plugin': 'dsh-continue-button' }, content);
    const pencilA = element('button', { 'aria-label': '改要发送的文本' }, itemA);
    const svgA = element('svg', {}, pencilA);
    const pencilB = element('button', { 'aria-label': '改要发送的文本' }, itemB);
    const svgB = element('svg', {}, pencilB);
    const outsideControl = element('button', { 'aria-label': '其它控件' }, body);
    doc = {
      documentElement: html,
      body,
      head: { appendChild() {}, removeChild() {} },
      activeElement: body,
      hasFocus() { return docHasFocus; },
      createElement: () => ({ dataset: {}, style: {}, textContent: '' }),
      addEventListener: docEvents.add,
      removeEventListener: docEvents.remove,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    const FakeDate = class extends Date {
      static now() { return now; }
    };
    const state = boot(source, 'input-overlay', {
      globals: {
        document: doc, Event,
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
        __DSHM_NATIVE_PLUGIN_INPUT_OVERLAY_CLIENT__: {
          sessionId: 's',
          snapshot() {
            // The pencil disappears before ArkUI's delayed outside check. The new editor
            // occupies a different rectangle, leaving the original touch over empty space.
            const rect = pencilA.isConnected
              ? { x: 400, y: 50, width: 32, height: 32 }
              : { x: 230, y: 50, width: 150, height: 32 };
            return { ready: true, sessionId: 's', controls: [], portals: [], right: { controls: [{ rect }] } };
          },
        },
        setTimeout(run, delay) {
          const id = nextTimer++;
          timers.push({ id, run, delay, due: now + (delay ?? 0), done: false });
          return id;
        },
        clearTimeout(id) {
          for (const timer of timers) if (timer.id === id) timer.done = true;
        },
        addEventListener: winEvents.add,
        removeEventListener: winEvents.remove,
        Date: FakeDate,
      },
      documentBody: body,
      querySelector: () => null,
      querySelectorAll: () => [],
    });
    const win = runInContext('window', state.sandbox);
    const pending = () => timers.filter((timer) => !timer.done).sort((a, b) => a.due - b.due);
    return {
      state, doc, body, rightRoot, content, itemA, itemB, pencilA, svgA, pencilB, svgB, outsideControl,
      element, timers, pending, docEvents, winEvents,
      advance(ms) { now += ms; },
      runNext() {
        const timer = pending()[0];
        if (timer === undefined) return false;
        timer.done = true;
        now = Math.max(now, timer.due);
        timer.run();
        return true;
      },
      dispatch, bodyPresses,
      pointer(target) { dispatch('pointerdown', target, { pointerType: 'touch', clientX: 416, clientY: 66 }); },
      windowFocus() {
        docHasFocus = true;
        dispatch('focus', win);
      },
      setDocumentFocus(value) { docHasFocus = value === true; },
      now() { return now; },
      keydown(key, target, extra = {}) {
        return dispatch('keydown', target, { key, code: key, ...extra });
      },
      focusOut(target, relatedTarget = null) {
        const blur = dispatch('blur', target, { relatedTarget });
        const out = dispatch('focusout', target, { relatedTarget });
        return { stopped: out.stopped, blur };
      },
      // 原组件进入内联编辑：铅笔被替换成同项内新输入框，useEffect 自己挂上焦点。
      openEditor(item, pencil) {
        pencil.__detached = true;
        const input = element('input', { 'aria-label': '要发送的文本' }, item);
        input.focus();
        return input;
      },
      // 模拟宿主交接把 DOM 焦点退回 body（window blur 后），触发原焦点元素的 focusout。
      hostBlur(from) {
        dispatch('blur', win);
        doc.activeElement = body;
        return this.focusOut(from);
      },
    };
  };

  // ① 短暂窗口 blur：同名铅笔 A 的编辑框被宿主退回 body 后，仍把焦点还给 A 的输入框。
  {
    const rig = makeRig();
    assert.equal(rig.pencilA.getAttribute('aria-label'), rig.pencilB.getAttribute('aria-label'),
      'fixture: the two pencils must share the same aria-label');
    rig.pointer(rig.svgA);
    const inputA = rig.openEditor(rig.itemA, rig.pencilA);
    const ownA = inputA.focusCalls.length;
    assert.equal(rig.doc.activeElement, inputA, 'fixture: the component focuses its own editor');
    const outA = rig.hostBlur(inputA);
    assert.equal(outA.stopped, true, 'transient host blur on the clicked item must be intercepted');
    assert.equal(rig.pending().length, 1, 'a restore retry must be scheduled');
    assert.equal(rig.pending()[0].delay, 0, 'restore starts on the next tick');
    assert.equal(rig.runNext(), true);
    assert.equal(inputA.focusCalls.length, ownA + 1, 'the clicked editor must get focus back once');
    assert.equal(rig.doc.activeElement, inputA, 'focus returns to the original editor');
    assert.equal(rig.pending().length, 0, 'a settled restore must not keep retrying');
    assert.equal(rig.runNext(), false);
    for (const stop of rig.state.cleanups) stop();
  }

  // ② A/B 两个同名控件切换：新 pointerdown 立即取消 A 的旧重试，A 的失焦不再被拦、也不能夺回焦点。
  {
    const rig = makeRig();
    rig.pointer(rig.svgA);
    const inputA = rig.openEditor(rig.itemA, rig.pencilA);
    const ownA = inputA.focusCalls.length;
    const outA = rig.hostBlur(inputA);
    assert.equal(outA.stopped, true);
    const stale = rig.pending()[0];
    assert.ok(stale !== undefined, 'A retry must be pending before switching to B');
    rig.advance(40);
    rig.pointer(rig.svgB);
    assert.equal(stale.done, true, 'new pointerdown must cancel the old retry timer');
    stale.run();
    assert.equal(inputA.focusCalls.length, ownA, 'old editor A must never reclaim focus after pointerdown on B');
    assert.equal(rig.doc.activeElement, rig.body, 'focus must not jump back to A');
    const lateOldOut = rig.focusOut(inputA);
    assert.equal(lateOldOut.stopped, false, 'A focusout after pointerdown on B must stay with the plugin');
    assert.equal(rig.pending().length, 0, 'A focusout must not arm a retry after B was pressed');
    const inputB = rig.openEditor(rig.itemB, rig.pencilB);
    const ownB = inputB.focusCalls.length;
    const outB = rig.hostBlur(inputB);
    assert.equal(outB.stopped, true, 'B owns the new focus guard, not A');
    assert.equal(rig.pending().length, 1);
    rig.runNext();
    assert.equal(inputB.focusCalls.length, ownB + 1, 'B editor gets focus back once');
    assert.equal(inputA.focusCalls.length, ownA, 'A editor must stay untouched');
    assert.equal(rig.doc.activeElement, inputB);
    assert.equal(rig.pending().length, 0);
    for (const stop of rig.state.cleanups) stop();
  }

  // ③ 切换焦点：焦点落到别的控件时取消旧重试；即便没有 focusin，恢复回调也不能从新控件手里抢焦点。
  {
    const rig = makeRig();
    rig.pointer(rig.svgA);
    const inputA = rig.openEditor(rig.itemA, rig.pencilA);
    const ownA = inputA.focusCalls.length;
    assert.equal(rig.hostBlur(inputA).stopped, true);
    const stale = rig.pending()[0];
    assert.ok(stale !== undefined);
    rig.advance(40);
    rig.outsideControl.focus();
    assert.equal(stale.done, true, 'focus moving to another control must cancel the old retry');
    stale.run();
    assert.equal(inputA.focusCalls.length, ownA, 'old editor must not steal focus from the newly focused control');
    assert.equal(rig.doc.activeElement, rig.outsideControl);
    assert.equal(rig.pending().length, 0);
    rig.pointer(rig.svgA);
    assert.equal(rig.hostBlur(inputA).stopped, true);
    const noEvent = rig.pending()[0];
    assert.ok(noEvent !== undefined);
    rig.doc.activeElement = rig.outsideControl;
    noEvent.done = true;
    noEvent.run();
    assert.equal(inputA.focusCalls.length, ownA, 'a restore callback must yield when another real control owns focus');
    assert.equal(rig.doc.activeElement, rig.outsideControl);
    assert.equal(rig.pending().length, 0);
    for (const stop of rig.state.cleanups) stop();
  }

  // ④ 原组件内部重挂焦点：同一所属项内换了新输入框并自己聚焦，旧编辑框的恢复必须释放。
  {
    const rig = makeRig();
    rig.pointer(rig.svgA);
    const inputA = rig.openEditor(rig.itemA, rig.pencilA);
    const ownA = inputA.focusCalls.length;
    assert.equal(rig.hostBlur(inputA).stopped, true);
    const stale = rig.pending()[0];
    assert.ok(stale !== undefined);
    rig.advance(40);
    inputA.__detached = true;
    const remounted = rig.element('input', { 'aria-label': '要发送的文本' }, rig.itemA);
    remounted.focus();
    assert.equal(rig.doc.activeElement, remounted);
    assert.equal(stale.done, true, 'internal re-focus in the same item settles the old restore');
    stale.run();
    assert.equal(inputA.focusCalls.length, ownA, 'replaced editor must not steal focus from the remounted editor');
    assert.equal(rig.doc.activeElement, remounted);
    assert.equal(rig.pending().length, 0);
    // 即便没有派发 focusin，只要焦点已经落在同一所属项的新节点上，恢复回调也必须认为已恢复。
    rig.pointer(rig.svgA);
    const inputA3 = rig.element('input', {}, rig.itemA);
    assert.equal(rig.hostBlur(inputA).stopped, true);
    const again = rig.pending()[0];
    assert.ok(again !== undefined);
    rig.doc.activeElement = inputA3;
    again.done = true;
    again.run();
    assert.equal(inputA.focusCalls.length, ownA, 'restore must not pull focus off a sibling node inside the same item');
    assert.equal(rig.doc.activeElement, inputA3);
    assert.equal(rig.pending().length, 0);
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑤ detach 与销毁释放：detach 目标不再被 focus；销毁取消在途定时器、摘除全部监听且之后不再排重试。
  {
    const rig = makeRig();
    rig.pointer(rig.svgA);
    const inputA = rig.openEditor(rig.itemA, rig.pencilA);
    const ownA = inputA.focusCalls.length;
    assert.equal(rig.hostBlur(inputA).stopped, true);
    const stale = rig.pending()[0];
    assert.ok(stale !== undefined);
    inputA.__detached = true;
    stale.done = true;
    stale.run();
    assert.equal(inputA.focusCalls.length, ownA, 'detached target must not be focused again');
    assert.equal(rig.pending().length, 0, 'detach releases the retry');
    assert.equal(rig.runNext(), false);
    rig.pointer(rig.svgB);
    const inputB = rig.openEditor(rig.itemB, rig.pencilB);
    const ownB = inputB.focusCalls.length;
    assert.equal(rig.hostBlur(inputB).stopped, true);
    const destroyTimer = rig.pending()[0];
    assert.ok(destroyTimer !== undefined);
    for (const stop of rig.state.cleanups) stop();
    assert.equal(destroyTimer.done, true, 'dispose must cancel the pending restore timer');
    destroyTimer.run();
    assert.equal(inputB.focusCalls.length, ownB, 'disposed surface must not keep restoring focus');
    assert.equal(rig.docEvents.size(), 0, 'document listeners must be removed on dispose');
    assert.equal(rig.winEvents.size(), 0, 'window listeners must be removed on dispose');
    rig.advance(10);
    rig.windowFocus();
    rig.pointer(rig.svgB);
    rig.hostBlur(inputB);
    assert.equal(rig.pending().length, 0, 'no retry may be scheduled after dispose');
  }

  // fast19a 的首次触摸。FIRST19 的 other 可对应 button 内的 SVG path。
  // 两次 window focus 后 mousedown 让 button 获焦，click 替换 button，4ms 后 editor 获焦。
  const armRightEditor = (rig, delay = 11, warm = false) => {
    const pointerAt = rig.now();
    const path = rig.element('path', {}, rig.svgA);
    if (!warm) rig.setDocumentFocus(false);
    assert.equal(rig.doc.hasFocus(), warm);
    rig.pointer(path);
    rig.advance(1);
    rig.dispatch('touchstart', path);
    rig.advance(24);
    if (!warm) rig.windowFocus();
    rig.advance(1);
    if (!warm) rig.windowFocus();
    rig.advance(1);
    rig.dispatch('pointerup', path, { pointerType: 'touch' });
    rig.dispatch('touchend', path);
    rig.advance(warm ? 0 : 3);
    rig.dispatch('mousedown', path);
    rig.advance(1);
    rig.pencilA.focus();
    rig.advance(1);
    rig.dispatch('mouseup', path);
    rig.dispatch('click', path);
    rig.advance(1);
    rig.doc.activeElement = rig.body;
    const buttonOut = rig.focusOut(rig.pencilA);
    assert.equal(buttonOut.blur.stopped || buttonOut.stopped, false, 'the replacing button must blur normally');
    rig.pencilA.__detached = true;
    rig.pencilA.parentElement = null;
    rig.advance(warm ? 0 : 4);
    const input = rig.openEditor(rig.itemA, rig.pencilA);
    const focusedAt = rig.now();
    assert.equal(focusedAt - pointerAt, warm ? 30 : 37);
    assert.equal(rig.doc.hasFocus(), true);
    rig.advance(delay);
    return { input, focusedAt, pointerAt };
  };
  const settleRightFocus = (rig) => {
    let steps = 0;
    while (rig.pending().length > 0 && steps < 32) {
      rig.runNext();
      steps += 1;
    }
    assert.equal(rig.pending().length, 0, 'the restore must settle instead of retrying forever');
  };
  const armWarmRightEditor = (rig, delay) => armRightEditor(rig, delay, true);

  // 首击时 document.hasFocus() 仍为 true，activeElement 已退到 body。
  // 分别模拟原生 blur 和委托 focusout 关闭插件；仅检查 stopped 会漏掉冒泡阶段才拦截的错误。
  for (const closeOn of ['blur', 'focusout']) {
    const rig = makeRig();
    const { input, focusedAt } = armRightEditor(rig);
    assert.equal(rig.now() - focusedAt, 11);
    assert.equal(input.focusCalls.length, 1);
    input.onPluginEvent = (event) => {
      if (event.type === closeOn) input.__detached = true;
    };
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input);
    assert.equal(input.isConnected, true, 'first tap must prevent plugin dismissal on ' + closeOn);
    assert.equal(out.blur.stopped && out.stopped, true, 'intercept both events before plugin dismissal');
    assert.equal(rig.pending().length, 1, 'blur and focusout must share one retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, 2);
    assert.equal(rig.doc.activeElement, input);
    rig.pointer(rig.outsideControl);
    rig.doc.activeElement = rig.body;
    const leave = rig.focusOut(input, rig.outsideControl);
    assert.equal(leave.blur.stopped || leave.stopped, false);
    assert.equal(input.isConnected, false, 'a genuine exit must reach the plugin on ' + closeOn);
    assert.equal(rig.pending().length, 0);
    for (const stop of rig.state.cleanups) stop();
  }

  // FIRST19 仅记录可信事件。触控后原生延迟到达的同点命中检查不能合成 body pointerdown，
  // 否则它会在真正失焦之前清掉刚布置的保护。对比不同坐标和保护过期后的同坐标。
  for (const [dx, dy, elapsed, dismiss] of [[0, 0, 0, false], [3, -3, 0, false],
    [80, 0, 0, true], [0, 0, 500, true]]) {
    const rig = makeRig();
    const { input } = armRightEditor(rig, 1);
    rig.advance(elapsed);
    const api = rig.state.api;
    assert.equal(api.snapshot().right.controls[0].rect.x, 230);
    assert.equal(api.dismissIfOutside(416 + dx, 66 + dy), dismiss,
      'delayed outside check after replacement dx=' + dx + ' dy=' + dy + ' elapsed=' + elapsed);
    assert.equal(rig.bodyPresses.length, Number(dismiss));
    rig.advance(10);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input);
    assert.equal(out.blur.stopped, !dismiss);
    assert.equal(out.stopped, !dismiss);
    settleRightFocus(rig);
    assert.equal(rig.doc.activeElement, dismiss ? rig.body : input);
    assert.equal(input.focusCalls.length, dismiss ? 1 : 2);
    for (const stop of rig.state.cleanups) stop();
  }

  // 新的可信外部按下即使恰好复用同一坐标，也要清掉旧触点并让插件处理离开。
  {
    const rig = makeRig();
    const { input } = armRightEditor(rig);
    let outsidePresses = 0;
    rig.outsideControl.onPluginEvent = (event) => {
      if (event.type === 'pointerdown' && event.isTrusted) outsidePresses++;
    };
    rig.pointer(rig.outsideControl);
    assert.equal(outsidePresses, 1);
    assert.equal(rig.state.api.dismissIfOutside(416, 66), true);
    assert.equal(rig.bodyPresses.length, 1);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input);
    assert.equal(out.blur.stopped || out.stopped, false);
    assert.equal(rig.pending().length, 0);
    for (const cleanup of rig.state.cleanups) cleanup();
  }

  // 页面拦截后，指针和子元素 focus 只到 window capture，focusin 不到 document。
  {
    const rig = makeRig();
    const stop = (event) => event.stopImmediatePropagation();
    const types = ['pointerdown', 'focus', 'focusin'];
    for (const type of types) rig.winEvents.add(type, stop, true);
    const { input } = armRightEditor(rig);
    for (const type of types) rig.winEvents.remove(type, stop, true);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input);
    assert.equal(out.blur.stopped && out.stopped, true, 'window capture must protect the new editor');
    settleRightFocus(rig);
    assert.equal(rig.doc.activeElement, input);
    assert.equal(input.focusCalls.length, 2);
    for (const cleanup of rig.state.cleanups) cleanup();
  }

  // ⑥ 触屏首击：pointerdown 时 hasFocus=false 且不依赖 window blur；同右槽同项的新 editor
  //    focusin 后 300ms 内的“空 relatedTarget 伪 blur+focusout”必须拦下并把焦点还给新 editor。
  {
    const rig = makeRig();
    const { input, focusedAt } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    assert.equal(rig.doc.activeElement, input, 'fixture: the new editor owns DOM focus after focusin');
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, true,
      'empty-relatedTarget pseudo blur after the new editor focusin must be intercepted');
    settleRightFocus(rig);
    assert.ok(rig.now() - focusedAt <= 300, 'the restore must stay inside the 300ms focusin window');
    assert.equal(input.focusCalls.length, own + 1, 'the new editor gets focus back exactly once');
    assert.equal(rig.doc.activeElement, input, 'focus returns to the new editor in the same right-slot item');
    assert.equal(rig.pending().length, 0, 'a settled restore must not keep retrying');
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑥b 300ms 窗口内靠后的伪失焦同样要拦截；恢复后真实把焦点交给别的控件则不拦截、不再抢回。
  {
    const rig = makeRig();
    const { input } = armRightEditor(rig, 250);
    const own = input.focusCalls.length;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, true, 'pseudo blur still inside the 300ms window must be intercepted');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own + 1);
    assert.equal(rig.doc.activeElement, input);
    rig.doc.activeElement = rig.body;
    const leave = rig.focusOut(input, rig.outsideControl);
    assert.equal(leave.stopped, false, 'a real focus move to another control must not be intercepted');
    assert.equal(rig.pending().length, 0, 'a real focus move must not arm a retry');
    rig.outsideControl.focus();
    assert.equal(rig.doc.activeElement, rig.outsideControl);
    assert.equal(input.focusCalls.length, own + 1, 'the editor must not reclaim focus after a real switch');
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑥c 复点（warm）：pointerdown 时 document.hasFocus()=true；同右槽同项的新 editor focusin 后
  //     300ms 内的“空 relatedTarget blur + focusout”同样必须拦下并把焦点还给新 editor；
  //     window capture 上目标为子节点的 blur 不得被误当成真窗口失焦而清掉保护。
  {
    const rig = makeRig();
    const { input, focusedAt, pointerAt } = armWarmRightEditor(rig, 10);
    const own = input.focusCalls.length;
    assert.equal(rig.doc.hasFocus(), true,
      'fixture: warm pseudo blur happens while document.hasFocus() is true');
    assert.equal(rig.doc.activeElement, input, 'fixture: the new editor owns DOM focus after focusin');
    const out = rig.focusOut(input, null);
    const blur = out.blur;
    assert.equal(blur.stopped, true,
      'empty-relatedTarget blur on the warm new editor must be intercepted');
    assert.equal(out.stopped, true,
      'empty-relatedTarget focusout on the warm new editor must be intercepted');
    settleRightFocus(rig);
    assert.ok(rig.now() - focusedAt <= 300, 'the warm restore must stay inside the 300ms focusin window');
    assert.ok(rig.now() - pointerAt <= 300, 'the warm restore must stay inside the 300ms pointerdown window');
    assert.equal(input.focusCalls.length, own + 1, 'the warm new editor gets focus back exactly once');
    assert.equal(rig.doc.activeElement, input,
      'focus returns to the warm new editor in the same right-slot item');
    assert.equal(rig.pending().length, 0, 'a settled warm restore must not keep retrying');
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑥d 复点（warm）窗口靠后：pointerdown 后约 30ms focusin、250ms 后才出现的空 relatedTarget
  //     伪失焦仍须在 300ms 内被拦下并还焦。
  {
    const rig = makeRig();
    const { input, focusedAt } = armWarmRightEditor(rig, 250);
    const own = input.focusCalls.length;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, true,
      'empty-relatedTarget pseudo blur still inside the warm 300ms window must be intercepted');
    settleRightFocus(rig);
    assert.ok(rig.now() - focusedAt <= 300, 'the late warm restore must stay inside the 300ms focusin window');
    assert.equal(input.focusCalls.length, own + 1, 'the warm editor gets focus back exactly once');
    assert.equal(rig.doc.activeElement, input, 'focus returns to the warm editor in the same right-slot item');
    assert.equal(rig.pending().length, 0, 'a settled late warm restore must not keep retrying');
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑥e 复点（warm）负向：指针直接落在已有可编辑目标本身时，不得布防、不得拦截其失焦，
  //     也不得额外 focus 夺焦（已有输入框不是铅笔替换出来的新 editor）。
  {
    const rig = makeRig();
    const existing = rig.element('input', { type: 'text', 'aria-label': '要发送的文本' }, rig.itemA);
    assert.equal(existing.isConnected, true, 'fixture: the existing editor is connected inside the right slot');
    assert.equal(rig.doc.hasFocus(), true, 'fixture: the document already has focus');
    const before = existing.focusCalls.length;
    rig.pointer(existing);
    rig.advance(30);
    existing.focus();
    const own = existing.focusCalls.length;
    assert.equal(own, before + 1, 'fixture: clicking the existing editor focuses it once');
    assert.equal(rig.doc.activeElement, existing);
    rig.advance(10);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(existing, null);
    assert.equal(out.stopped, false,
      'clicking an existing editable target itself must not arm focus interception');
    assert.equal(rig.pending().length, 0,
      'clicking an existing editable target itself must not arm a focus retry');
    settleRightFocus(rig);
    assert.equal(existing.focusCalls.length, own,
      'the existing editable target must not receive a forced refocus');
    assert.equal(rig.doc.activeElement, rig.body,
      'the existing editable target must not steal focus back');
    for (const stop of rig.state.cleanups) stop();
  }
  {
    const rig = makeRig();
    const existing = rig.element('input', { type: 'text', 'aria-label': '要发送的文本' }, rig.itemB);
    existing.focus();
    const own = existing.focusCalls.length;
    rig.pointer(existing);
    rig.advance(10);
    assert.equal(existing.focusCalls.length, own,
      'pointerdown on an already-focused editable target must not refocus it');
    assert.equal(rig.pending().length, 0, 'pointerdown on an existing editor must not arm a retry');
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑥f 复点（warm）负向：真实换控件（relatedTarget 指向另一控件，或焦点先落到另一控件）
  //     必须放行并撤销 warm 保护，不得拦截 focusout，也不得把焦点抢回新 editor。
  {
    const rig = makeRig();
    const { input } = armWarmRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, rig.outsideControl);
    assert.equal(out.stopped, false, 'warm guard must not intercept focus moving to another control');
    assert.equal(rig.pending().length, 0, 'warm guard must not arm a retry on a real control switch');
    rig.outsideControl.focus();
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own,
      'the warm editor must not reclaim focus after a real control switch');
    assert.equal(rig.doc.activeElement, rig.outsideControl);
    for (const stop of rig.state.cleanups) stop();
  }
  {
    const rig = makeRig();
    const { input } = armWarmRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.outsideControl.focus();
    rig.advance(10);
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, 'warm guard must release once another control owns focus');
    assert.equal(rig.pending().length, 0, 'a released warm guard must not arm a retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own,
      'the warm editor must not steal focus from a control focused before focusout');
    assert.equal(rig.doc.activeElement, rig.outsideControl);
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑥g 复点（warm）负向：Tab / Enter / Escape 快捷键离开必须先撤销 warm 保护，
  //     空 relatedTarget 的 focusout 不得拦截、不得还焦。
  for (const key of ['Tab', 'Enter', 'Escape']) {
    const rig = makeRig();
    const { input } = armWarmRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.keydown(key, input);
    if (key === 'Escape') input.__detached = true;
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, key + ' leaving the warm editor must not be intercepted');
    assert.equal(rig.pending().length, 0, key + ' must not arm a warm focus retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own,
      key + ' must never get focus pulled back in the warm state');
    assert.equal(rig.doc.activeElement, rig.body);
    for (const stop of rig.state.cleanups) stop();
  }

  // ⑦ 真实离开：焦点切到另一控件、Tab / Enter / Escape、指针转移到别处或同槽另一项、
  //    以及卸载，都不得拦截 focusout，也不得把焦点抢回旧 editor。
  {
    // 另一控件：relatedTarget 指向外部控件，activeElement 暂时回到 body 也不拦。
    const rig = makeRig();
    const { input } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, rig.outsideControl);
    assert.equal(out.stopped, false, 'focus moving to another control must not be intercepted');
    assert.equal(rig.pending().length, 0, 'focus moving to another control must not arm a retry');
    rig.outsideControl.focus();
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own, 'another control must keep focus');
    assert.equal(rig.doc.activeElement, rig.outsideControl);
    for (const stop of rig.state.cleanups) stop();
  }
  {
    // Tab：键盘把焦点移走，即使 focusout 的 relatedTarget 为空也必须放行。
    const rig = makeRig();
    const { input } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.keydown('Tab', input);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, 'Tab moving focus away must not be intercepted');
    assert.equal(rig.pending().length, 0, 'Tab must not arm a focus retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own, 'Tab must never get focus pulled back');
    assert.equal(rig.doc.activeElement, rig.body);
    for (const stop of rig.state.cleanups) stop();
  }
  {
    // Enter：提交离开，空 relatedTarget 的 focusout 必须放行且不抢焦。
    const rig = makeRig();
    const { input } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.keydown('Enter', input);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, 'Enter leaving the editor must not be intercepted');
    assert.equal(rig.pending().length, 0, 'Enter must not arm a focus retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own, 'Enter must never get focus pulled back');
    assert.equal(rig.doc.activeElement, rig.body);
    for (const stop of rig.state.cleanups) stop();
  }
  {
    // Escape：取消并卸载编辑器，detach 的目标不得被拦截或重新聚焦。
    const rig = makeRig();
    const { input } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.keydown('Escape', input);
    input.__detached = true;
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, 'Escape cancelling the editor must not be intercepted');
    assert.equal(rig.pending().length, 0, 'Escape must not arm a focus retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own, 'Escape must never focus the abandoned editor');
    assert.equal(rig.doc.activeElement, rig.body);
    for (const stop of rig.state.cleanups) stop();
  }
  {
    // 指针转移到右槽之外：新的 pointerdown 立即让旧编辑器放手。
    const rig = makeRig();
    const { input } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.pointer(rig.outsideControl);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, 'pointerdown outside the right slot must not be intercepted');
    assert.equal(rig.pending().length, 0, 'pointerdown outside the right slot must not arm a retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own, 'old editor must not reclaim focus after an outside pointerdown');
    assert.equal(rig.doc.activeElement, rig.body);
    for (const stop of rig.state.cleanups) stop();
  }
  {
    // 指针转移到同右槽另一项（同名铅笔 B）：A 的伪失焦不得被拦截，也不能抢回焦点。
    const rig = makeRig();
    const { input } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    rig.pointer(rig.svgB);
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, 'pointer transfer to another right-slot item must not be intercepted');
    assert.equal(rig.pending().length, 0, 'pointer transfer to another item must not arm a retry');
    settleRightFocus(rig);
    assert.equal(input.focusCalls.length, own, 'old item editor must not reclaim focus after switching item');
    assert.equal(rig.doc.activeElement, rig.body);
    for (const stop of rig.state.cleanups) stop();
  }
  {
    // 卸载：监听摘除后同形 focusout 不得再被拦截，也不得再排恢复。
    const rig = makeRig();
    const { input } = armRightEditor(rig, 10);
    const own = input.focusCalls.length;
    for (const stop of rig.state.cleanups) stop();
    rig.doc.activeElement = rig.body;
    const out = rig.focusOut(input, null);
    assert.equal(out.stopped, false, 'an unloaded surface must not intercept focusout');
    assert.equal(rig.pending().length, 0, 'an unloaded surface must not arm a focus retry');
    assert.equal(input.focusCalls.length, own, 'an unloaded surface must not focus the old editor');
    assert.equal(rig.doc.activeElement, rig.body);
    assert.equal(rig.docEvents.size(), 0, 'focus listeners must stay removed after dispose');
    assert.equal(rig.winEvents.size(), 0, 'window listeners must stay removed after dispose');
  }
}

/**
 * 输入浮层真实触控焦点门禁：
 *   · ArkWeb 的按下即 requestFocus 只能服务于 input-overlay 浮层，其它宿主形态不得在
 *     触摸按下时抢走原生焦点（输入浮层内联编辑器依赖先获焦，避免获焦重置 DOM 焦点）；
 *   · 必须保留 alive / 已有焦点去重 / webFocusable 门，按下接线只在 TouchType.Down；
 *   · focusOnTouch 也必须限定在浮层形态，禁止无条件 focusOnTouch(true)。
 */
function checkInputOverlayTouchFocus(nativeSource = nativeSurface) {
  const focusMethod = 'private focusInputOverlayPageOnPress(): void {';
  const focusBody = methodBodyOf(nativeSource, focusMethod).replace(/\s+/g, ' ');
  assert.ok(focusBody.length > 0, 'ArkUI must carry the input-overlay press focus helper');
  assert.ok(focusBody.includes('!this.alive'),
    'the touch focus helper must require the surface to be alive');
  assert.ok(focusBody.includes('!this.inputOverlayMode()'),
    'the touch requestFocus helper must stay limited to input-overlay mode');
  assert.ok(focusBody.includes('this.pageWebFocused'),
    'the touch focus helper must skip when the page already owns focus');
  assert.ok(focusBody.includes('!this.webFocusable()'),
    'the touch focus helper must honor the shared focusable gate');
  const requestAt = focusBody.indexOf('.requestFocus(this.pageWebFocusId)');
  assert.ok(requestAt >= 0,
    'the input-overlay touch focus helper must request focus for its own page id');
  assert.ok(focusBody.indexOf('!this.inputOverlayMode()') < requestAt,
    'requestFocus must only run after the input-overlay mode guard');
  assert.equal(focusBody.split('requestFocus(').length - 1, 1,
    'the input-overlay touch focus helper must contain exactly one requestFocus call');
  const pageWeb = methodBodyOf(nativeSource, 'private pageWeb() {').replace(/\s+/g, ' ');
  assert.ok(pageWeb.length > 0, 'ArkUI must carry the plugin page Web builder');
  assert.ok(pageWeb.includes('.onTouch((event: TouchEvent): void => { if (event.type === TouchType.Down) { this.focusInputOverlayPageOnPress(); } })'),
    'the touch-down handler must hand focus to the input-overlay helper only');
  assert.ok(pageWeb.includes('.onFocus((): void => { this.pageWebFocused = true; })'),
    'the Web page must record when it owns focus');
  assert.ok(pageWeb.includes('.onBlur((): void => { this.pageWebFocused = false; })'),
    'the Web page must clear its focus flag on blur');
  assert.ok(pageWeb.includes('.focusOnTouch(this.inputOverlayMode() || this.approvalSurfaceMode())'),
    'focusOnTouch must stay limited to overlay modes instead of becoming unconditional');
  assert.equal(nativeSource.includes('.focusOnTouch(true)'), false,
    'no plugin surface WebView may enable unconditional focusOnTouch(true)');
  assert.equal(pageWeb.includes('requestFocus('), false,
    'the Web chain must not call requestFocus directly outside the gated input-overlay helper');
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
    '      mode === DESKTOP_NATIVE_PLUGIN_MODE_FORGE_REVIEW ||\n' +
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

/*
 * 用户节点子槽面（user-images / user-content / user-text / user-text-node）：
 * · 槽没有第三方外部注册 ⇒ registered=false、error=user-slot-unregistered、不挂可见属性；
 * · 有注册且唯一标记的 messageId / 会话逐字命中 ⇒ ready、可见属性=messageId；
 * · 跨消息 / 跨会话 / 多标记一律不 ready；
 * · 四个 mode 必须同时存在于宿主与 ArkUI 两侧，user-node 族四个槽名不能被删。
 */
function checkUserSlotSurfaces(source, surfaceSource = nativeSurface) {
  const timers = [];
  const marker = (messageId = 'u1', sessionId = 's1') => {
    const attrs = new Map([
      ['data-dshm-native-user-images', messageId],
      ['data-dshm-native-plugin-session', sessionId],
    ]);
    return {
      getAttribute: (name) => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, value),
      removeAttribute: (name) => attrs.delete(name),
      childElementCount: 1,
      children: { length: 1 },
      textContent: '',
      attrs,
    };
  };
  const bootSlot = (registered, markers = [], mode = 'user-images', onSubscribe = () => {}) => boot(source, mode, {
    globals: {
      getComputedStyle: (node) => node.style ?? {},
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's1',
      __DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__: { messageId: 'u1', turn: 4, seq: 7 },
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: (run) => { timers.push(run); return timers.length; },
      clearTimeout: () => {},
    },
    ctx: {
      slots: {
        entriesOfSlot: (name) => (registered && name === (mode === 'user-images' ? 'conversation.chat.user.images' : 'conversation.user.text.node')
          ? [{ module: 'third-party-qa', options: { id: 'qa' } }] : []),
        entries: () => [],
        subscribe: (name, fn) => { if (name === 'conversation.user.text.node') onSubscribe(fn); return () => {}; },
      },
    },
    querySelectorAll: (selector) => (selector === '[data-dshm-native-' + mode + ']' ? markers : []),
  });

  const unregisteredMarker = marker();
  const unregistered = bootSlot(false, [unregisteredMarker]);
  let snapshot = unregistered.api.snapshot();
  assert.equal(snapshot.mode, 'user-images');
  assert.equal(snapshot.slot, 'conversation.chat.user.images');
  assert.equal(snapshot.registered, false);
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'user-slot-unregistered');
  assert.equal(unregisteredMarker.getAttribute('data-dshm-native-user-slot-visible'), null,
    'an unregistered slot must never light the surface');

  const readyMarker = marker();
  const registered = bootSlot(true, [readyMarker]);
  snapshot = registered.api.snapshot();
  assert.equal(snapshot.registered, true);
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(readyMarker.getAttribute('data-dshm-native-user-slot-visible'), 'u1');

  assert.equal(bootSlot(true, [marker('u2')]).api.snapshot().ready, false,
    'another message must not satisfy the target');
  assert.equal(bootSlot(true, [marker('u1', 's2')]).api.snapshot().ready, false,
    'another session must not satisfy the target');
  assert.equal(bootSlot(true, [marker(), marker()]).api.snapshot().error, 'assistant-actions-ambiguous');

  // 注册在别的 key 的赢家、空包装或隐藏内容，均不能接管当前消息。
  const textMarker = marker();
  textMarker.attrs.set('data-dshm-native-user-text-node', 'u1');
  textMarker.hasAttribute = (name) => textMarker.attrs.has(name);
  let owner = '@deepseek-ai/dsh-client-ui-conversation';
  const button = {
    nodeType: 1, childNodes: [], style: {}, hasAttribute: () => false,
    matches: (selector) => selector.includes('button'),
    getBoundingClientRect: () => ({ width: 60, height: 24 }),
  };
  const anchor = {
    getAttribute: (name) => name === 'data-plugin' ? owner : null,
    style: { display: 'contents' }, childNodes: [button], hasAttribute: (name) => name === 'data-slot',
  };
  textMarker.querySelectorAll = (selector) =>
    selector === '[data-slot="conversation.user.text.node"][data-plugin]' ? [anchor] : [];
  let refresh = () => {};
  const textSlot = bootSlot(true, [textMarker], 'user-text-node', (fn) => { refresh = fn; });
  const expectText = (visible, reason) => {
    refresh();
    const state = textSlot.api.snapshot();
    assert.equal(state.registered, true, reason);
    assert.equal(state.ready, visible, reason);
    assert.equal(state.error, visible ? '' : 'user-slot-unregistered', reason);
    assert.equal(textMarker.getAttribute('data-dshm-native-user-slot-visible'), visible ? 'u1' : null, reason);
    assert.equal(textMarker.hasAttribute('data-dshm-native-user-measure'), false, reason);
  };
  expectText(false, 'official-only text for a message with no matching plugin key');
  owner = 'third-party-qa';
  expectText(true, 'rendered third-party button');
  button.style.visibility = 'hidden';
  expectText(false, 'hidden button');
  button.style = { opacity: '0' };
  expectText(false, 'transparent button');
  button.style = {};
  anchor.childNodes = [];
  expectText(false, 'empty text outlet');
  anchor.childNodes = [button];
  expectText(true, 'restored button');
  owner = 'another-plugin';
  expectText(false, 'rendered module must match a live winner');

  for (const mode of ['user-images', 'user-content', 'user-text', 'user-text-node']) {
    const constant = mode.toUpperCase().replace(/-/g, '_');
    assert.ok(source.includes("const MODE_" + constant + " = '" + mode + "';"),
      `host must expose the ${mode} mode constant`);
    assert.ok(surfaceSource.includes('DESKTOP_NATIVE_PLUGIN_MODE_' + constant + ": string = '" + mode + "';"),
      `ArkUI must expose the ${mode} mode constant`);
  }
  assert.ok(source.includes("'conversation.chat.user.images', 'conversation.chat.user.content',"),
    'the user-node family must keep all four registered slot names');
  assert.ok(surfaceSource.includes('private userSlotMode(): boolean'),
    'ArkUI must carry an explicit user-slot mode family gate');
  assert.ok(surfaceSource.includes("snapshot.error === 'user-slot-unregistered'"),
    'ArkUI must treat an unregistered user slot as "stay hidden", not as a failure card');
  // 居中卡闸门是一组合取条件：换行 / 先后顺序会随合并变化，逐个守卫都要在。
  const userStatusGate = surfaceSource.replace(/\s+/g, ' ')
    .match(/if \(([^;{}]*?)\) \{ this\.statusOverlay\(\) \}/);
  assert.ok(userStatusGate !== null,
    'the user-slot projection must be gated by a named status-card predicate');
  const userStatusGateTerms = userStatusGate[1].split(' && ').map((term) => term.trim());
  const composerSeatsGuard = 'desktopNativePluginSurfaceMode(this.mode) !== DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS';
  for (const term of userStatusGateTerms) {
    assert.ok(/^!this\.[A-Za-z]+Mode\(\)$/.test(term) || term === composerSeatsGuard,
      `the loading / failure card gate must stay a conjunction of mode guards, saw ${term}`);
  }
  for (const predicate of ['inputOverlay', 'fileViewer', 'inline', 'approvalSurface', 'inlineActionMenu',
    'rowProjection', 'sidebarFooter', 'sidebarSlot', 'userSlot', 'managerSlot']) {
    assert.ok(userStatusGateTerms.includes(`!this.${predicate}Mode()`),
      `the ${predicate} projection must never paint the loading / failure card over the original bubble`);
  }
  assert.ok(userStatusGateTerms.includes(composerSeatsGuard),
    'the composer-seats projection must never paint the loading / failure card over the original composer');
}

/**
 * Forge 评审入口：页面侧与 `forge-review` 载体共用同一把「真实注册 + main key」双闸门，
 * 常驻设置自举面把结论带回宿主；宿主据此决定会话标题菜单是否露出入口。
 * 任一道闸被拿掉（或入口挪出闸门）都必须判红，否则未注册的 Forge 入口会重新出现。
 */
function checkForgeReviewEntry(source, nativeSource, page) {
  const start = source.indexOf('function readForgeReviewHit(ctx) {');
  const end = start < 0 ? -1 : source.indexOf('\n}', start);
  assert.ok(start >= 0 && end > start, 'the Forge entry preflight must stay an extractable function');
  const block = source.slice(start, end);
  assert.ok(block.includes('liveEntries(ctx, FORGE_REVIEW_SLOT).length > 0'),
    'the Forge entry must require a real forge.review.conversation registration');
  assert.ok(block.includes('readMainKeys(ctx).has(FORGE_REVIEW_PANEL)'),
    'the Forge entry must require the forge-review main panel key');
  assert.ok(source.includes('forgeReview: readForgeReviewHit(ctx)'),
    'the resident settings bootstrap must report the Forge preflight');
  assert.ok(nativeSource.includes('forgeReview: boolean;'),
    'the native snapshot must carry the Forge preflight');
  assert.ok(nativeSource.includes('this.reportForgeReview(snapshot.forgeReview);'),
    'only the settings surface may report the Forge preflight');
  assert.ok(nativeSource.includes('private reportForgeReview(registered: boolean): void {'),
    'the Forge preflight must be deduped before it reaches the host');
  assert.ok(page.includes('onForgeReview: (registered: boolean): void => {'),
    'the workspace must receive the Forge preflight');
  const gate = page.indexOf('if (this.forgeReviewRegistered) {');
  const entry = page.indexOf("$r('app.string.desktop_forge_review_title')");
  assert.ok(gate >= 0 && entry > gate,
    'the Forge menu entry must live inside the registration gate');
  assert.ok(page.indexOf("this.panel = 'forge-review';") > gate,
    'the Forge panel must only open through the registration gate');
}

const picker = 'const onboardingActive=useSessions(state=>{return true;}); onboardingActive';
const adapted = settingsEmbedOnboardingSource(picker);
assert.equal(settingsEmbedOnboardingSource(adapted), adapted);
// workspace-skin 后面还可能跟本轮新增的载体（conversation-header / conversation-body），
// 变异体不能假定它是数组末尾：从它开始整段截掉，重建上一轮（v18）的 guard 列表，
// 由 settingsEmbedOnboardingSource 一步迁回当前全表。这样判据仍然证明"旧表能自愈"。
const withoutSkin = adapted.replace(/,"workspace-skin"[^\]]*\]/, ']');
assert.notEqual(withoutSkin, adapted);
assert.equal(settingsEmbedOnboardingSource(withoutSkin), adapted);
// 上一轮列表还带 approval / plan-review 预留：重跑补丁必须整段迁回当前列表，不叠第二条 guard。
const withReservedModes = adapted.replace('"conversation-body"]',
  '"conversation-body","conversation-approval","plan-review-actions"]');
assert.notEqual(withReservedModes, adapted, 'expected the previous conversation mode list to differ');
assert.equal(settingsEmbedOnboardingSource(withReservedModes), adapted,
  'the previous approval / plan-review guard list must migrate without a duplicate guard');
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
checkConversationRootScoping(original);
checkToolNodeCordisSurface(original);
checkUserSlotSurfaces(original);
checkForgeReviewEntry(original, nativeSurface, workspacePage);
checkNodeLaneSurface(original, nativeSurface, conversationPane, processPane);
checkNodeProjection();
await checkImmediateLane();
checkColdUserSlots();
checkHeroOptions(original);
checkSidebarSessionDetails(original);
checkSidebarSessionRow(original);
checkSidebarSessionRowSurface(nativeSurface);
checkSidebarFooter(original);
checkSidebarFooterSurface(nativeSurface);
checkShellSlotSurfaces(original, nativeSurface, workspacePage);
checkSlotSurfaceTier(nativeSurface, pluginsPane);
checkCordisPanelTarget(original, nativeSurface);
checkSurfaceWindowOpen(nativeSurface);
checkPluginEpochReload(nativeSurface);
checkComposerDock(original);
checkComposerSeats(original, nativeSurface, conversationPane);
checkComposerDockSeat(original, nativeSurface, conversationPane);
checkHeroFrame(original, nativeSurface, conversationPane);
checkConversationBodyOverlay(conversationPane);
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
checkInputOverlayRightFocusRestore(original);
checkInputOverlaySurfaceMount(conversationPane);
checkInputOverlayTouchFocus(nativeSurface);
checkComposerProjectionCleanup(nativeSurface, conversationPane);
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
  // composer-seats：藏 body（portal 一起消失）/ 取消外部接管门 / bar 不让位 ⇒ 逐一判红。
  const seatsHideBody = original.replace(
    "COMPOSER_SEATS_SCOPE + ' #root{visibility:hidden!important}'",
    "COMPOSER_SEATS_SCOPE + ' body{visibility:hidden!important}'");
  assert.ok(seatsHideBody !== original, 'expected composer seeds css mutation anchor was not found');
  assert.throws(() => checkComposerSeats(seatsHideBody));
  const seatsNoContributionGate = original.replace('composerSeatExternalContribution(node)', 'true');
  assert.ok(seatsNoContributionGate !== original,
    'expected composer seats third-party contribution mutation anchor was not found');
  assert.throws(() => checkComposerSeats(seatsNoContributionGate));
  const seatsNoProbe = original.replace('composerSeatContributionProbe(state.sessionId)', 'false');
  assert.ok(seatsNoProbe !== original, 'expected composer seats probe mutation anchor was not found');
  assert.throws(() => checkComposerSeats(seatsNoProbe));
  const seatsNoYield = original.replace("barSeat.error = 'composer-seat-superseded';", '');
  assert.ok(seatsNoYield !== original, 'expected composer seeds bar yield mutation anchor was not found');
  assert.throws(() => checkComposerSeats(seatsNoYield));
  // 重载不推空清单 ⇒ 停用第三方后宿主停在上一轮 ready，原生控件不回退，fixture 必须红。
  // 矩形全局名写错（曾把夹具写成 PLUGIN 段）⇒ 页面读不到矩形、逐槽回退，fixture 必须红。
  const seatsWrongRectGlobal = original.replace(
    "const COMPOSER_SEATS_RECTS_GLOBAL = '__DSHM_NATIVE_COMPOSER_SEAT_RECTS__';",
    "const COMPOSER_SEATS_RECTS_GLOBAL = '__DSHM_NATIVE_PLUGIN_COMPOSER_SEAT_RECTS__';");
  assert.ok(seatsWrongRectGlobal !== original,
    'expected composer seats rect-global mutation anchor was not found');
  assert.throws(() => checkComposerSeats(seatsWrongRectGlobal));
  const restartClearSnippet = "    if (desktopNativePluginSurfaceMode(this.mode) === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS) {\n" +
    "      this.onComposerSeats('', '');\n    }\n";
  const restartBody = methodBodyOf(nativeSurface, 'private restart(): void {');
  const seatsNoRestartClear = restartBody.includes(restartClearSnippet)
    ? replaceInMethod(nativeSurface, 'private restart(): void {', restartClearSnippet, '')
    : replaceInMethod(nativeSurface, 'private restart(): void {', 'this.revokeComposerProjection();', '');
  assert.ok(seatsNoRestartClear !== nativeSurface,
    'expected composer seats restart-clear mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, seatsNoRestartClear, conversationPane));
  // 空注册仍不透明 / 仍接命中 ⇒ WebView 遮挡原生输入区，fixture 必须红。
  const seatsOpaqueWhenEmpty = conversationPane.replace(
    '.opacity(this.composerSeatReadyIds.length > 0 ? 1 : 0)', '.opacity(1)');
  assert.ok(seatsOpaqueWhenEmpty !== conversationPane,
    'expected composer seats empty-opacity mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsOpaqueWhenEmpty));
  const seatsHitWhenEmpty = conversationPane.replace(
    '.hitTestBehavior(this.composerSeatReadyIds.length > 0 ? HitTestMode.Transparent : HitTestMode.None)',
    '.hitTestBehavior(HitTestMode.Transparent)');
  assert.ok(seatsHitWhenEmpty !== conversationPane,
    'expected composer seats empty-hit mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsHitWhenEmpty));
  const seatsProbeBypassed = conversationPane.replace(
    'this.composerSeatProbe && this.inputOverlaySurfaceMounted &&',
    'true && this.inputOverlaySurfaceMounted &&');
  assert.ok(seatsProbeBypassed !== conversationPane,
    'expected composer seats probe gate mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsProbeBypassed));
  // 原生输入卡单一 visibility 判据：重复 / 滞后可见性覆盖、接管落 None 或 Visible、忽略控件隐藏、
  // 接管仍可交互 / 可访问 / 收快捷键 ⇒ 逐一判红。
  const seatsCardDuplicateVisibility = conversationPane.replace(
    '    .enabled(this.composerCardInteractive())',
    '    .visibility(this.composerControlsVisible() ? Visibility.Visible : Visibility.None)\n    .enabled(this.composerCardInteractive())');
  assert.ok(seatsCardDuplicateVisibility !== conversationPane,
    'expected composer card duplicate-visibility mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardDuplicateVisibility));
  const seatsCardLateVisibility = conversationPane.replace(
    '    .overlay(this.ComposerSkinLace(), { align: Alignment.Top })\n    .clip(inTabBar)',
    '    .overlay(this.ComposerSkinLace(), { align: Alignment.Top })\n    .visibility(this.composerControlsVisible() ? Visibility.Visible : Visibility.None)\n    .clip(inTabBar)');
  assert.ok(seatsCardLateVisibility !== conversationPane,
    'expected composer card late-visibility mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardLateVisibility));
  const seatsCardTakeoverNone = conversationPane.replace(
    'return this.composerSeatTakeover() ? Visibility.Hidden : Visibility.Visible;',
    'return this.composerSeatTakeover() ? Visibility.None : Visibility.Visible;');
  assert.ok(seatsCardTakeoverNone !== conversationPane,
    'expected composer card takeover-hidden mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardTakeoverNone));
  const seatsCardTakeoverShown = conversationPane.replace(
    'return this.composerSeatTakeover() ? Visibility.Hidden : Visibility.Visible;',
    'return this.composerSeatTakeover() ? Visibility.Visible : Visibility.Visible;');
  assert.ok(seatsCardTakeoverShown !== conversationPane,
    'expected composer card takeover-visible mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardTakeoverShown));
  const seatsCardHiddenIgnored = conversationPane.replace(
    'if (!this.composerControlsVisible()) { return Visibility.None; }',
    'if (false) { return Visibility.None; }');
  assert.ok(seatsCardHiddenIgnored !== conversationPane,
    'expected composer card controls-hidden mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardHiddenIgnored));
  const seatsCardTakeoverInteractive = conversationPane.replace(
    'return this.composerControlsVisible() && !this.composerSeatTakeover();',
    'return this.composerControlsVisible();');
  assert.ok(seatsCardTakeoverInteractive !== conversationPane,
    'expected composer card interactive mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardTakeoverInteractive));
  const seatsCardTakeoverHittable = conversationPane.replace(
    '.hitTestBehavior(this.composerCardInteractive() ? HitTestMode.Default : HitTestMode.None)',
    '.hitTestBehavior(HitTestMode.Default)');
  assert.ok(seatsCardTakeoverHittable !== conversationPane,
    'expected composer card hit-test mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardTakeoverHittable));
  const seatsCardTakeoverAccessible = conversationPane.replace(
    ".accessibilityLevel(this.composerCardInteractive() ? 'auto' : 'no-hide-descendants')",
    ".accessibilityLevel('auto')");
  assert.ok(seatsCardTakeoverAccessible !== conversationPane,
    'expected composer card accessibility mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardTakeoverAccessible));
  const seatsCardTakeoverKey = conversationPane.replace(
    ".onKeyEvent((event: KeyEvent): boolean => this.composerCardInteractive() ? this.stopShortcutKey(event, 'composer') : false)",
    ".onKeyEvent((event: KeyEvent): boolean => this.stopShortcutKey(event, 'composer'))");
  assert.ok(seatsCardTakeoverKey !== conversationPane,
    'expected composer card key-event mutation anchor was not found');
  assert.throws(() => checkComposerSeats(original, nativeSurface, seatsCardTakeoverKey));
  // composer.dock 独立停靠槽：官方项未隐藏 / 高度不封顶 / 接管不让位 / 卸载不撤投影 ⇒ 逐一判红。
  const dockOfficialShown = original.replace(
    "if (externalItems.includes(item)) continue;",
    "if (true) continue;");
  assert.ok(dockOfficialShown !== original,
    'expected composer dock official-sibling mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockOfficialShown, nativeSurface, conversationPane));
  const dockHeightUnclamped = original.replace(
    "return Math.min(COMPOSER_DOCK_MAX_HEIGHT, height);",
    "return height;");
  assert.ok(dockHeightUnclamped !== original,
    'expected composer dock height cap mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockHeightUnclamped, nativeSurface, conversationPane));
  const dockNoTakeoverYield = original.replace(
    "if (takeover) { entry.error = 'composer-seat-superseded'; return entry; }",
    "if (false) { entry.error = 'composer-seat-superseded'; return entry; }");
  assert.ok(dockNoTakeoverYield !== original,
    'expected composer dock takeover-yield mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockNoTakeoverYield, nativeSurface, conversationPane));
  const dockUnloadKeepsShow = original.replaceAll(
    "node.removeAttribute('data-dshm-composer-dock-show');",
    "/* kept */");
  assert.ok(dockUnloadKeepsShow !== original,
    'expected composer dock unload-projection mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockUnloadKeepsShow, nativeSurface, conversationPane));
  // 统一撤销：失败 / 卸载 / 重载任一漏调、或撤销方法漏清 ready / 漏推空清单 / 漏收 dock 高度 ⇒ 判红。
  for (const lifecycleSignature of [
    'private fail(): void {',
    'aboutToDisappear(): void {',
    '.onPageBegin((event: OnPageBeginEvent): void => {',
  ]) {
    const missingRevokeCall = replaceInMethod(nativeSurface, lifecycleSignature,
      'this.revokeComposerProjection();', '');
    assert.ok(missingRevokeCall !== nativeSurface,
      'expected composer projection revoke call mutation anchor was not found: ' + lifecycleSignature);
    assert.throws(() => checkComposerProjectionCleanup(missingRevokeCall, conversationPane));
  }
  for (const [label, line] of [
    ['ready-list', "this.composerSeatReadyIds = '';"],
    ['hit-rects', 'this.composerSeatHitRects = [];'],
    ['empty-seats-callback', "this.onComposerSeats('', '');"],
    ['dock-height', 'this.resetComposerDockHeight();'],
    ['seat-probe', 'this.publishComposerSeatProbe(false);'],
  ]) {
    const partialRevoke = replaceInMethod(nativeSurface, 'private revokeComposerProjection(): void {', line, '');
    assert.ok(partialRevoke !== nativeSurface,
      'expected partial revoke mutation anchor was not found: ' + label);
    assert.throws(() => checkComposerProjectionCleanup(partialRevoke, conversationPane),
      'a partial revoke (' + label + ') must fail the composer projection gate');
  }
  // 宿主轨迹切换：主动清理 / 强制更新 / 卸载门禁任一被拿掉 ⇒ 判红。
  const dropCleanupTokens = (base, signature) => {
    let out = base;
    for (const token of ['this.clearComposerDockState();', 'this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID);',
      'this.updateComposerSeatSurfaceMount();', 'this.updateInputOverlaySurfaceMount();']) {
      out = replaceInMethod(out, signature, token, '');
    }
    return out;
  };
  const dropGateGuard = (base, field) => {
    let out = replaceInMethod(base, 'private updateComposerSeatSurfaceMount(): void {',
      '!this.' + field, 'true');
    const gateStart = out.indexOf('if (this.composerSeatSurfaceMounted');
    if (gateStart >= 0) {
      const chunkEnd = Math.min(out.length, gateStart + 500);
      const chunk = out.slice(gateStart, chunkEnd);
      if (chunk.includes('!this.' + field)) {
        out = out.slice(0, gateStart) + chunk.replace('!this.' + field, 'true') + out.slice(chunkEnd);
      }
    }
    const helperRe = /private\s+([A-Za-z0-9_]+)\(\):\s*boolean\s*\{/g;
    let helperHit;
    while ((helperHit = helperRe.exec(base)) !== null) {
      const helperBody = methodBodyOf(base, helperHit[0]);
      if (helperBody.includes('this.embedded') && helperBody.includes('this.showTrajectory')) {
        out = replaceInMethod(out, helperHit[0], '!this.' + field, 'true');
      }
    }
    return out;
  };
  const selectViewSignature = 'private selectView(trajectory: boolean): void {';
  let trajectoryMutant = dropCleanupTokens(conversationPane, selectViewSignature);
  const showWatch = /@Watch\('([^']+)'\)\s*(?:private\s+)?showTrajectory\b/.exec(conversationPane);
  if (showWatch !== null) {
    const watcherSignature = new RegExp('(?:private\\s+)?' + showWatch[1] + '\\s*\\([^)]*\\)\\s*(?::\\s*[^{}]+)?\\{').exec(conversationPane);
    if (watcherSignature !== null) trajectoryMutant = dropCleanupTokens(trajectoryMutant, watcherSignature[0]);
  }
  trajectoryMutant = dropGateGuard(trajectoryMutant, 'showTrajectory');
  assert.ok(trajectoryMutant !== conversationPane,
    'expected trajectory cleanup mutation anchor was not found');
  assert.throws(() => checkComposerProjectionCleanup(nativeSurface, trajectoryMutant),
    'a trajectory switch that leaves the dock projection behind must fail the gate');
  // 宿主清除 helper 漏摘 dock 矩形 ⇒ 判红。
  const clearDropsRect = replaceInMethod(conversationPane, 'private clearComposerDockState(): void {',
    'this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID);', '');
  assert.ok(clearDropsRect !== conversationPane,
    'expected clearComposerDockState dock-rect mutation anchor was not found');
  assert.throws(() => checkComposerProjectionCleanup(nativeSurface, clearDropsRect));
  // 宿主嵌入切换：@Watch 清理与服务挂载门禁任一被拿掉 ⇒ 判红。
  let embeddedMutant = conversationPane;
  const embeddedWatch = /@Watch\('([^']+)'\)\s*(?:(?:@[A-Za-z]+\([^)]*\)|private|public|protected|readonly)\s*)*embedded\b/.exec(conversationPane);
  if (embeddedWatch !== null) {
    const embeddedMethod = new RegExp('(?:private\\s+)?' + embeddedWatch[1] + '\\s*\\([^)]*\\)\\s*(?::\\s*[^{}]+)?\\{').exec(conversationPane);
    if (embeddedMethod !== null) embeddedMutant = dropCleanupTokens(embeddedMutant, embeddedMethod[0]);
  }
  embeddedMutant = dropGateGuard(embeddedMutant, 'embedded');
  assert.ok(embeddedMutant !== conversationPane,
    'expected embedded composer projection cleanup mutation anchor was not found');
  assert.throws(() => checkComposerProjectionCleanup(nativeSurface, embeddedMutant),
    'an embedded pane that leaves the dock projection behind must fail the gate');
  // fixed 祖先偏移（will-change:transform）回归：不补偿 / 仅补偿 x / 二次累积 / 取消不恢复 ⇒ 逐一判红。
  const DOCK_POINTER_LINE = "style.setProperty('pointer-events', interactive === true ? 'auto' : 'none', 'important');";
  const injectPinTail = (tail) => original.replace(
    DOCK_POINTER_LINE,
    DOCK_POINTER_LINE + '\n\t\t' + tail);
  // 这些静态偏移变异体模拟"没有落地后二次修正"的旧单段钉住实现：先去掉 settle 调用，
  // 否则二次实测会把注入的固定偏移错误重新修回正确位置，变异体就无法代表目标缺陷。
  const withoutSeatSettle = (source) => source.replaceAll(
    '\tsettleComposerSeatPin(node, rect);\n',
    '');
  const dockFixedUncompensated = withoutSeatSettle(injectPinTail(
    "style.setProperty('transform', 'none', 'important');" +
    " style.setProperty('left', px(rect.x), 'important');" +
    " style.setProperty('top', px(rect.y), 'important');"));
  assert.ok(dockFixedUncompensated !== original,
    'expected composer dock fixed-origin mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockFixedUncompensated, nativeSurface, conversationPane));
  const dockFixedOnlyHorizontal = withoutSeatSettle(injectPinTail(
    "style.setProperty('top', px(rect.y), 'important');"));
  assert.ok(dockFixedOnlyHorizontal !== original,
    'expected composer dock fixed-origin vertical mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockFixedOnlyHorizontal, nativeSurface, conversationPane));
  const dockFixedAccumulates = withoutSeatSettle(injectPinTail(
    "const __dockAcc = (node.__dshmFixedAcc || 0) + 280;" +
    " node.__dshmFixedAcc = __dockAcc;" +
    " style.setProperty('left', px(rect.x - __dockAcc), 'important');"));
  assert.ok(dockFixedAccumulates !== original,
    'expected composer dock fixed-origin accumulation mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockFixedAccumulates, nativeSurface, conversationPane));
  const dockFixedCancelKeeps = original.replace(
    "\t\t\t\t} else {\n\t\t\t\t\tstyle.removeProperty(key);\n\t\t\t\t}",
    "\t\t\t\t} else if (key !== 'left' && key !== 'top' && key !== 'transform') {\n" +
    "\t\t\t\t\tstyle.removeProperty(key);\n\t\t\t\t}");
  assert.ok(dockFixedCancelKeeps !== original,
    'expected composer dock unpin-restore mutation anchor was not found');
  assert.throws(() => checkComposerDockSeat(dockFixedCancelKeeps, nativeSurface, conversationPane));
  // 动态祖先位移：position:fixed 落地后祖先 748 → 770；只做首次补偿、漏掉落地后的二次修正 ⇒ 判红。
  const dockFixedMissingSecondCorrection = original.replaceAll(
    '\tsettleComposerSeatPin(node, rect);\n',
    '');
  assert.ok(dockFixedMissingSecondCorrection !== original,
    'expected composer dock fixed second-correction mutation anchor was not found');
  assert.ok(dockFixedMissingSecondCorrection.includes('function settleComposerSeatPin(node, rect) {'),
    'the second-correction mutation must only drop the settle calls, not the helper');
  assert.throws(() => checkComposerDockSeat(dockFixedMissingSecondCorrection, nativeSurface, conversationPane));
  // composer.dock 高度探测直接量 display:contents wrapper（不量内层真实按钮）⇒ 真实 DOM 高度断言必须判红。
  const wrapperMeasureStart = original.indexOf('function composerDockHeightProbe(sessionId) {');
  const wrapperMeasureEnd = original.indexOf('\n}\n', wrapperMeasureStart);
  assert.ok(wrapperMeasureStart >= 0 && wrapperMeasureEnd > wrapperMeasureStart,
    'expected composer dock height probe function anchor was not found');
  const wrapperMeasureMutant = original.slice(0, wrapperMeasureStart) + [
    'function composerDockHeightProbe(sessionId) {',
    "\tif (typeof sessionId !== 'string' || sessionId.length === 0) return 0;",
    '\tif (composerSeatTakeoverActive(sessionId)) return 0;',
    "\tconst owned = composerSeatOwnedNodes({ seat: COMPOSER_DOCK_SEAT, hero: false }, sessionId);",
    '\tif (owned.length !== 1) return 0;',
    '\tconst items = composerSeatExternalItems(owned[0]);',
    '\tlet minTop = Infinity;',
    '\tlet maxBottom = -Infinity;',
    '\tfor (const item of items) {',
    '\t\tlet rect = null;',
    "\t\ttry { rect = typeof item.getBoundingClientRect === 'function' ? item.getBoundingClientRect() : null; } catch (error) { rect = null; }",
    '\t\tif (rect === null || rect === undefined) continue;',
    '\t\tconst width = Number(rect.width);',
    '\t\tconst height = Number(rect.height);',
    '\t\tif (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) continue;',
    '\t\tconst top = Number(rect.top);',
    '\t\tconst bottom = Number(rect.bottom);',
    '\t\tif (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) continue;',
    '\t\tif (top < minTop) minTop = top;',
    '\t\tif (bottom > maxBottom) maxBottom = bottom;',
    '\t}',
    '\tif (!Number.isFinite(minTop) || !Number.isFinite(maxBottom) || maxBottom <= minTop) return 0;',
    '\tconst height = Math.ceil(maxBottom - minTop);',
    '\tif (!Number.isFinite(height) || height <= 0) return 0;',
    '\treturn Math.min(COMPOSER_DOCK_MAX_HEIGHT, height);',
    '}',
  ].join('\n') + original.slice(wrapperMeasureEnd + 2);
  assert.ok(wrapperMeasureMutant !== original,
    'expected composer dock wrapper-measure mutation to change the probe');
  assert.throws(() => checkComposerDockSeat(wrapperMeasureMutant, nativeSurface, conversationPane));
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
    "(this.bodyReady ? $r('app.color.desktop_surface_layer1') : Color.Transparent) : this.pageBackground())",
    "(this.bodyReady ? $r('app.color.workspace_panel') : Color.Transparent) : this.pageBackground())");
  assert.ok(projectionOpaque !== nativeSurface,
    'expected row projection surface mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(projectionOpaque, pluginsPane));
  const projectionShadowFlat = nativeSurface.replace(
    "color: $r('app.color.desktop_surface_shadow_panel') })",
    "color: $r('app.color.desktop_hairline_l4') })");
  assert.ok(projectionShadowFlat !== nativeSurface,
    'expected row projection shadow mutation anchor was not found');
  assert.throws(() => checkSlotSurfaceTier(projectionShadowFlat, pluginsPane));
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
  const signalMissingRead = original.replace('state.chatBodySlots = readRegisteredChatBodySlots(ctx);',
    'state.chatBodySlots = [];');
  assert.ok(signalMissingRead !== original, 'expected chat body signal read anchor was not found');
  assert.throws(() => checkAssistantRenderChatBodySignal(signalMissingRead));
  // 2) 恒真：空注册也被当成有注册 ⇒ 无注册 fixture 报非 0，必须红。
  const signalAlwaysOn = original.replace(
    'if (hasThirdPartySlotRegistration(ctx, name)) registered.push(name);',
    'registered.push(name);');
  assert.ok(signalAlwaysOn !== original, 'expected chat body signal always-on anchor was not found');
  assert.throws(() => checkAssistantRenderChatBodySignal(signalAlwaysOn));
  // 3) 被绕过：计数不看清单、直接给常量 ⇒ 无注册 fixture 报 1，必须红。
  const signalBypassed = original.replace(
    'chatBodySlotCount: chatBodySlotNames.length,\n\t\tchatBodySlotNames,\n\t\t// 多 kind 选座',
    'chatBodySlotCount: 1,\n\t\tchatBodySlotNames,\n\t\t// 多 kind 选座');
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
  for (const field of ['seatSlotNames', 'seatNodes', 'nodeAnchors', 'nodeAnchorSessionId', 'nodeGeometryVersion',
    'details', 'fold', 'sidebarPanelSlots', 'userSlotWidth', 'userSlotHeight']) {
    const missing = replaceInMethod(nativeSurface, 'private snapshotScript(): string {', field + ': ', 'omitted: ');
    assert.notEqual(missing, nativeSurface, 'missing snapshot field anchor ' + field);
    assert.throws(() => checkInputOverlaySnapshotScript(missing), /bridge must/, 'dropping ' + field + ' must fail');
  }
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
  // 输入浮层命中表反例：
  //   · 首组占满 32 条（几何去重正确但预算贪婪按序消耗）⇒ 左右槽/portals 被挤掉，必须判红；
  //   · 按 id 去重（同 id 不同位置的铅笔被误删、同矩形不同 id 没去掉）⇒ 必须判红；
  //   · 完全不去重（重复项偷吃预算）⇒ 必须判红。
  const overlayParserSignature = 'function parseInputOverlayRegions(root: Object): DesktopNativeOverlayRect[] {';
  const replaceOverlayParser = (bodyLines) => {
    const parserAt = nativeSurface.indexOf(overlayParserSignature);
    const closeAt = parserAt >= 0 ? nativeSurface.indexOf('\n}\n', parserAt) : -1;
    assert.ok(parserAt >= 0 && closeAt > parserAt,
      'expected input-overlay region parser mutation anchor was not found');
    return nativeSurface.slice(0, parserAt) + overlayParserSignature + '\n' + bodyLines.join('\n') +
      '\n}\n' + nativeSurface.slice(closeAt + 3);
  };
  const overlayParserRows = [
    "  const controls: Object[] = getArray(root, 'controls') ?? [];",
    "  const portals: Object[] = getArray(root, 'portals') ?? [];",
    "  const right: Object | undefined = getRecord(root, 'right');",
    "  const rightControls: Object[] = right === undefined ? [] : (getArray(right, 'controls') ?? []);",
    "  const left: Object | undefined = getRecord(root, 'left');",
    "  const leftControls: Object[] = left === undefined ? [] : (getArray(left, 'controls') ?? []);",
    "  const rows: Object[] = controls.concat(portals, rightControls, leftControls);",
    "  const regions: DesktopNativeOverlayRect[] = [];",
    "  const seen: string[] = [];",
    "  for (let index = 0; index < rows.length && regions.length < 32; index++) {",
    "    const rect: Object | undefined = getRecord(rows[index], 'rect');",
    "    if (rect === undefined) { continue; }",
    "    const x: number | undefined = getNumber(rect, 'x');",
    "    const y: number | undefined = getNumber(rect, 'y');",
    "    const width: number | undefined = getNumber(rect, 'width');",
    "    const height: number | undefined = getNumber(rect, 'height');",
    "    if (x === undefined || y === undefined || width === undefined || height === undefined ||",
    "      !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) ||",
    "      width <= 0 || height <= 0 || width > 4096 || height > 4096 || Math.abs(x) > 16384 || Math.abs(y) > 16384) {",
    "      continue;",
    "    }",
  ];
  // 首组占满 32 条：几何去重与顺序都对，但预算按原顺序贪婪消耗，controls 32 条后左右槽消失。
  const inputOverlayRegionsGreedy32 = replaceOverlayParser(overlayParserRows.concat([
    "    const key: string = x + ',' + y + ',' + width + ',' + height;",
    "    if (seen.indexOf(key) >= 0) { continue; }",
    "    seen.push(key);",
    "    regions.push({ x: x, y: y, width: width, height: height });",
    "  }",
    "  return regions;",
  ]));
  assert.ok(inputOverlayRegionsGreedy32 !== nativeSurface,
    'expected input-overlay greedy-32 mutation anchor was not found');
  assert.throws(() => checkInputOverlayRightSnapshot(inputOverlayRegionsGreedy32),
    'letting the first group occupy all 32 regions must fail the input-overlay hit-table gate');
  // 用 id 错误去重：同 id 不同位置的两颗铅笔只留一颗、同矩形不同 id 的重复项反而漏删。
  const inputOverlayRegionsDedupeById = replaceOverlayParser(overlayParserRows.concat([
    "    const row: Object = rows[index];",
    "    const idValue = row !== null && typeof row === 'object' ? row['id'] : undefined;",
    "    const key: string = idValue === undefined || idValue === null ? 'row-' + index : 'id-' + String(idValue);",
    "    if (seen.indexOf(key) >= 0) { continue; }",
    "    seen.push(key);",
    "    regions.push({ x: x, y: y, width: width, height: height });",
    "  }",
    "  return regions;",
  ]));
  assert.ok(inputOverlayRegionsDedupeById !== nativeSurface,
    'expected input-overlay id-dedupe mutation anchor was not found');
  assert.throws(() => checkInputOverlayRightSnapshot(inputOverlayRegionsDedupeById),
    'deduplicating input-overlay rectangles by id must fail the input-overlay hit-table gate');
  // 完全不去重：重复项偷吃预算并放大响应区。
  const inputOverlayRegionsNoDedupe = replaceOverlayParser(overlayParserRows.concat([
    "    regions.push({ x: x, y: y, width: width, height: height });",
    "  }",
    "  return regions;",
  ]));
  assert.ok(inputOverlayRegionsNoDedupe !== nativeSurface,
    'expected input-overlay no-dedupe mutation anchor was not found');
  assert.throws(() => checkInputOverlayRightSnapshot(inputOverlayRegionsNoDedupe),
    'keeping duplicate input-overlay rectangles must fail the input-overlay hit-table gate');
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
  // 右槽焦点恢复：新 pointerdown 不取消旧重试 / detach 仍对游离目标调 focus ⇒ 必须判红。
  const rightFocusNoPointerCancel = original.replace(
    "\t\t\tclearRightFocusRestore();\n\t\t\tif (rightSlotOf(target) === null) { clearRightPointer(); return; }",
    "\t\t\tif (rightSlotOf(target) === null) { clearRightPointer(); return; }");
  assert.ok(rightFocusNoPointerCancel !== original,
    'expected right-focus pointerdown cancel mutation anchor was not found');
  assert.throws(() => checkInputOverlayRightFocusRestore(rightFocusNoPointerCancel),
    'a new pointerdown that keeps the old retry pending must fail the right-focus gate');
  const rightFocusDetachedRetry = original.replace(
    "\t\t\tif (target.isConnected !== true) { clearRightFocusRestore(); return; }",
    "\t\t\tif (false) { clearRightFocusRestore(); return; }");
  assert.ok(rightFocusDetachedRetry !== original,
    'expected right-focus detached-target mutation anchor was not found');
  assert.throws(() => checkInputOverlayRightFocusRestore(rightFocusDetachedRetry),
    'retrying focus on a detached editor must fail the right-focus gate');
  // 去掉同点检查，或让首次 pointerdown / focus 仅靠 document，必须分别命中对应行为断言。
  for (const [anchor, replacement, failure] of [
    ['if (rightPressPoint !== null && Date.now() <= rightPressPoint.deadline',
      'if (false', /delayed outside check after replacement/],
    ["window.addEventListener('pointerdown', noteRightPointer, true);", '', /window capture must protect/],
    ["window.addEventListener('focus', noteRightWindowFocus, true);", '', /window capture must protect/],
  ]) {
    const mutated = original.replace(anchor, replacement);
    assert.notEqual(mutated, original, 'missing right-slot first-tap mutation anchor ' + anchor);
    assert.throws(() => checkInputOverlayRightFocusRestore(mutated), failure);
  }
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
  // 行投影前景交接：忽略原生官方值 / 放行空白与非法值 / 丢掉 documentElement 主题退路 ⇒ 运行时门禁必须红。
  const rowIgnoresForeground = original.replace(
    '\tif (native.length > 0) return native;\n',
    '\tif (native.length > 0 && false) return native;\n');
  assert.ok(rowIgnoresForeground !== original,
    'expected row foreground native-handoff mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRow(rowIgnoresForeground),
    'ignoring the native #RRGGBB foreground must fail the row projection runtime gate');
  const rowAcceptsIllegalForeground = original.replace(
    'const SIDEBAR_SESSION_ROW_FOREGROUND_PATTERN = /^#[0-9A-Fa-f]{6}$/;',
    'const SIDEBAR_SESSION_ROW_FOREGROUND_PATTERN = /^.*$/;');
  assert.ok(rowAcceptsIllegalForeground !== original,
    'expected row foreground format mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRow(rowAcceptsIllegalForeground),
    'accepting blank or malformed native foreground values must fail the row projection runtime gate');
  const rowDropsDocumentTheme = original.replace(
    "\tif (source === 'dark') return true;\n",
    "\tif (source === 'dark') return false;\n");
  assert.ok(rowDropsDocumentTheme !== original,
    'expected row foreground documentElement-theme mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRow(rowDropsDocumentTheme),
    'losing the documentElement dark-theme fallback must fail the row projection runtime gate');
  const rowForegroundReadsAncestor = original.replace(
    "\treturn sidebarSessionRowDocumentDark() ? SIDEBAR_SESSION_ROW_FOREGROUND_DARK : SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT;\n",
    "\ttry { const root = document.documentElement; const own = root && root.style; const skin = own && typeof own.getPropertyValue === 'function' ? String(own.getPropertyValue('color')) : ''; if (/^#[0-9A-Fa-f]{6}$/.test(skin)) return skin.toUpperCase(); } catch (error) {}\n\treturn sidebarSessionRowDocumentDark() ? SIDEBAR_SESSION_ROW_FOREGROUND_DARK : SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT;\n");
  assert.ok(rowForegroundReadsAncestor !== original,
    'expected row foreground skin-ancestor mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRow(rowForegroundReadsAncestor),
    'reading a skin-rewritten ancestor color instead of the documentElement theme must fail the runtime gate');
  // 侧栏行内投影退回 heroOptionsUsableContent（只读 textContent / 语义元素，不看
  // display:none / visibility:hidden）⇒ 隐藏文本反例必须判红。
  const rowStart = original.indexOf('function scanSidebarSessionRow(sessionId) {');
  const rowEnd = original.indexOf('\n}\n', rowStart) + 3;
  assert.ok(rowStart >= 0 && rowEnd > rowStart,
    'expected row projection scan function anchor was not found');
  const rowUsesHeroOptionsUsable = original.slice(0, rowStart) + [
    'function scanSidebarSessionRow(sessionId) {',
    "\tif (typeof sessionId !== 'string' || sessionId.length === 0) {",
    "\t\treturn { ready: false, error: 'sidebar-session-row-missing-session' };",
    '\t}',
    "\tif (typeof document === 'undefined' || document === null) {",
    "\t\treturn { ready: false, error: 'sidebar-session-row-missing' };",
    '\t}',
    "\tlet list = [];",
    '\ttry {',
    "\t\tlist = document.querySelectorAll('[' + SIDEBAR_SESSION_ROW_ATTR + ']');",
    '\t} catch (error) {',
    "\t\treturn { ready: false, error: 'sidebar-session-row-missing' };",
    '\t}',
    "\tif (list.length === 0) return { ready: false, error: 'sidebar-session-row-missing' };",
    "\tif (list.length > 1) return { ready: false, error: 'sidebar-session-row-ambiguous' };",
    '\tconst marker = list[0];',
    '\tif (readHeroOptionsAttr(marker, SIDEBAR_SESSION_ROW_ATTR) !== sessionId) {',
    "\t\treturn { ready: false, error: 'sidebar-session-row-target-mismatch' };",
    '\t}',
    '\tif (heroOptionsUsableContent(marker) <= 0) {',
    "\t\treturn { ready: false, error: 'sidebar-session-row-empty' };",
    '\t}',
    "\treturn { ready: true, error: '' };",
    '}',
    '',
  ].join('\n') + original.slice(rowEnd);
  assert.ok(rowUsesHeroOptionsUsable !== original,
    'expected row projection heroOptionsUsableContent fallback mutation to change source');
  assert.throws(() => checkSidebarSessionRow(rowUsesHeroOptionsUsable));
  // 行内投影宿主没内容也接命中、或没量到高度也露出 ⇒ ArkUI 半边必须红。
  const rowAlwaysCaptures = replaceInMethod(nativeSurface, 'private rowProjectionHitMode(): HitTestMode {',
    'return this.bodyReady ? HitTestMode.Default : HitTestMode.None;', 'return HitTestMode.Default;');
  assert.ok(rowAlwaysCaptures !== nativeSurface, 'expected row projection hit-test mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowAlwaysCaptures));
  const rowEmptyCardBlocks = nativeSurface.replace(
    'return !(this.rowProjectionMode() || this.managerSlotMode()) || this.surfaceState !== STATE_FAILED;',
    'return !(this.rowProjectionMode() || this.managerSlotMode()) ||' +
    ' (this.bodyReady && this.surfaceState !== STATE_FAILED);');
  assert.ok(rowEmptyCardBlocks !== nativeSurface, 'expected row projection enabled mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowEmptyCardBlocks));
  const rowStealsFocus = nativeSurface.replace(
    'if (this.rowProjectionMode()) { return false; }',
    'if (this.rowProjectionMode()) { return this.bodyReady; }');
  assert.ok(rowStealsFocus !== nativeSurface, 'expected row projection focus mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowStealsFocus));
  // 行投影前景交接：漏注入 / 所有模式都注入 / 读错资源 / 不校验格式 ⇒ ArkUI 静态门禁必须红。
  const rowForegroundDropped = nativeSurface.replace(
    'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = ${mode};${rowForegroundAssignment}',
    'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = ${mode};');
  assert.ok(rowForegroundDropped !== nativeSurface,
    'expected row foreground document-start mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowForegroundDropped),
    'dropping the row foreground global from document start must fail the row projection gate');
  const rowForegroundAllModes = nativeSurface.replace(
    "const rowForegroundRaw: string = this.rowProjectionMode() ? this.resolveRowProjectionForeground() : '';",
    'const rowForegroundRaw: string = this.resolveRowProjectionForeground();');
  assert.ok(rowForegroundAllModes !== nativeSurface,
    'expected row foreground mode-guard mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowForegroundAllModes),
    'resolving the row foreground in every mode must fail the row projection gate');
  const rowForegroundWrongResource = nativeSurface.replace(
    "$r('app.color.desktop_surface_label_primary').id",
    "$r('app.color.desktop_surface_layer1').id");
  assert.ok(rowForegroundWrongResource !== nativeSurface,
    'expected row foreground resource mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowForegroundWrongResource),
    'using a non-label resource for the row foreground must fail the row projection gate');
  const rowForegroundUnchecked = nativeSurface.replace(
    "const rowForeground: string = /^#[0-9A-F]{6}$/.test(rowForegroundRaw) ? rowForegroundRaw : '';",
    'const rowForeground: string = rowForegroundRaw;');
  assert.ok(rowForegroundUnchecked !== nativeSurface,
    'expected row foreground format-check mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowForegroundUnchecked),
    'handing an unchecked row foreground to document start must fail the row projection gate');
  const rowReadyWithoutHeight = replaceInMethod(nativeSurface, 'private consume(text: string): void {',
    'this.bodyReady = next > 0;', 'this.bodyReady = exact && snapshot.ready;');
  assert.ok(rowReadyWithoutHeight !== nativeSurface, 'expected row projection height gate mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowReadyWithoutHeight));
  // 侧栏槽位：退回模拟主面板 / 不读真实锚点 / 无条件挂 15 个槽位，都必须红。
  const sidebarSlotNoDom = original.replace(
    "list = document.querySelectorAll('[' + SIDEBAR_SLOT_ATTR + '=\"' + slotId + '\"]');",
    'list = [];');
  assert.ok(sidebarSlotNoDom !== original, 'expected sidebar slot DOM anchor mutation was not found');
  assert.throws(() => checkSidebarSlot(sidebarSlotNoDom));
  const sidebarSlotFakePanel = original.replace(
    'function applySidebarSlotMode(ctx) {\n\tactiveMode = MODE_SIDEBAR_SLOT;',
    'function applySidebarSlotMode(ctx) {\n\tctx.effect(() => ctx.slots.register({ name: \'main\', key: MAIN_KEY }, () => null));\n\tactiveMode = MODE_SIDEBAR_SLOT;');
  assert.ok(sidebarSlotFakePanel !== original, 'expected sidebar slot fake panel mutation was not found');
  assert.throws(() => checkSidebarSlot(sidebarSlotFakePanel));
  const sidebarSlotEarlyMount = workspacePage.replace(
    'if (this.hostUrl.length > 0 && this.sidebarSlotHit(slotId)) {',
    'if (this.hostUrl.length > 0) {');
  assert.ok(sidebarSlotEarlyMount !== workspacePage,
    'expected sidebar slot mount gate mutation was not found');
  assert.throws(() => checkSidebarSlot(original, sidebarSlotEarlyMount));
  // 逐会话行投影：丢掉本行 sessionId 闸 / 不传 slotSessionId / 并进 15 槽位共用落点，都必须红。
  const rowSlotNoSessionGate = workspacePage.replace(
    'if (sessionId.length > 0 && this.hostUrl.length > 0 &&',
    'if (this.hostUrl.length > 0 &&');
  assert.ok(rowSlotNoSessionGate !== workspacePage,
    'expected row slot session gate mutation was not found');
  assert.throws(() => checkSidebarSlot(original, rowSlotNoSessionGate));
  const rowSlotNoSessionProp = workspacePage.replace('slotSessionId: sessionId,', "slotSessionId: '',");
  assert.ok(rowSlotNoSessionProp !== workspacePage,
    'expected row slot session prop mutation was not found');
  assert.throws(() => checkSidebarSlot(original, rowSlotNoSessionProp));
  const rowSlotMerged = workspacePage.replace(
    "DesktopSidebarSlotMount({\n        launchUrl: this.hostUrl,\n        slotId: 'sidebar.workspaces.session.row.action',",
    "this.SidebarSlotProjection('sidebar.workspaces.session.row.action',");
  assert.ok(rowSlotMerged !== workspacePage,
    'expected row slot merge mutation was not found');
  assert.throws(() => checkSidebarSlot(original, rowSlotMerged));
  // 行距第三参：写死 true / 退回默认值 / 少传一支 / 再复制一支 Flow 落点，四处都必须红。
  const flowSpacingHardcoded = workspacePage.replace('compact: compact, flowSpacing: flowSpacing',
    'compact: compact, flowSpacing: true');
  assert.ok(flowSpacingHardcoded !== workspacePage,
    'expected flowSpacing forward mutation was not found');
  assert.throws(() => checkSidebarSlot(original, flowSpacingHardcoded),
    'a builder that hard-codes flowSpacing must fail the gate');
  const flowSpacingDropped = workspacePage.replace(
    "this.SidebarSlotProjection('sidebar.panellist', this.sidebarCollapsed, true)",
    "this.SidebarSlotProjection('sidebar.panellist', this.sidebarCollapsed, false)");
  assert.ok(flowSpacingDropped !== workspacePage,
    'expected flowSpacing drop mutation was not found');
  assert.throws(() => checkSidebarSlot(original, flowSpacingDropped),
    'a zero-spacing position that stops asking for the gap must fail the gate');
  const flowSpacingDefaulted = workspacePage.replace(
    "this.SidebarSlotProjection('sidebar.brand.mark', true, false)",
    "this.SidebarSlotProjection('sidebar.brand.mark', true)");
  assert.ok(flowSpacingDefaulted !== workspacePage,
    'expected flowSpacing default mutation was not found');
  assert.throws(() => checkSidebarSlot(original, flowSpacingDefaulted),
    'a call site that relies on the parameter default must fail the gate');
  const flowSpacingSecondMount = workspacePage.replace(
    'private SidebarSlotProjection(slotId: string, compact: boolean, flowSpacing: boolean) {',
    `private SidebarSlotProjectionFlow(slotId: string, compact: boolean) {
    if (this.hostUrl.length > 0 && this.sidebarSlotHit(slotId)) {
      DesktopSidebarSlotMount({ launchUrl: this.hostUrl, slotId: slotId, compact: compact })
    }
  }

  @Builder
  private SidebarSlotProjection(slotId: string, compact: boolean, flowSpacing: boolean) {`);
  assert.ok(flowSpacingSecondMount !== workspacePage,
    'expected duplicated slot builder mutation was not found');
  assert.throws(() => checkSidebarSlot(original, flowSpacingSecondMount),
    'a second duplicated projection builder must fail the five-mount budget');
  // 客户端半边：忽略会话绑定 / 多行时随便挑一行 / 退回按槽名全页扫描，都必须红。
  const rowSlotIgnoresBinding = original.replace(
    "const found = sessionRowSlotAnchor(slotId, boundSession);",
    "const found = sessionRowSlotAnchor(slotId, '');");
  assert.ok(rowSlotIgnoresBinding !== original,
    'expected row slot binding mutation was not found');
  assert.throws(() => checkSidebarSlot(rowSlotIgnoresBinding));
  const rowSlotAmbiguousAccepted = original.replace(
    "\tif (rows.length > 1) return { marker: null, error: 'sidebar-slot-row-ambiguous' };",
    '\tif (rows.length > 1) rows = [rows[0]];');
  assert.ok(rowSlotAmbiguousAccepted !== original,
    'expected row slot ambiguity mutation was not found');
  assert.throws(() => checkSidebarSlot(rowSlotAmbiguousAccepted));
  const rowSlotGlobalScan = original.replace(
    "\tconst rowSelector = '[' + SIDEBAR_ROW_KEY_ATTR + '=\"' + SIDEBAR_SESSION_ROW_PREFIX + sessionId + '\"]';",
    "\tconst rowSelector = '[' + SIDEBAR_SLOT_ATTR + '=\"' + slotId + '\"]';");
  assert.ok(rowSlotGlobalScan !== original,
    'expected row slot global scan mutation was not found');
  assert.throws(() => checkSidebarSlot(rowSlotGlobalScan));
  const rowStatusCard = nativeSurface.replace(/!this\.rowProjectionMode\(\) &&\s+/, '');
  assert.ok(rowStatusCard !== nativeSurface, 'expected row projection status card mutation anchor was not found');
  assert.throws(() => checkSidebarSessionRowSurface(rowStatusCard));
  // 用户四子槽退回"加载期画卡"：原生气泡会被居中卡遮住，必须红。
  // 闸门已扩成十条合取条件：逐项拿掉任一守卫，该投影都会被居中卡盖住，必须逐个判红。
  const userSlotGateRaw = nativeSurface.match(/if \(([^;{}]*?)\) \{ this\.statusOverlay\(\) \}/);
  assert.ok(userSlotGateRaw !== null, 'expected user-slot status card guard anchor was not found');
  const userSlotGateTerms = userSlotGateRaw[1]
    .split('&&').map((term) => term.trim()).filter((term) => term.length > 0);
  assert.equal(userSlotGateTerms.length > 1, true, 'the status card guard must stay a conjunction');
  for (const term of userSlotGateTerms) {
    const rest = userSlotGateTerms.filter((item) => item !== term);
    const userSlotStatusCard = nativeSurface.replace(userSlotGateRaw[0],
      'if (' + rest.join(' && ') + ') { this.statusOverlay() }');
    assert.ok(userSlotStatusCard !== nativeSurface,
      'expected user-slot status card mutation anchor was not found for ' + term);
    assert.throws(() => checkUserSlotSurfaces(original, userSlotStatusCard));
    if (['inlineActionMenu', 'rowProjection', 'sidebarFooter', 'managerSlot', 'sidebarSlot', 'userSlot']
      .some((predicate) => term === `!this.${predicate}Mode()`)) {
      assert.throws(() => checkSidebarSessionRowSurface(userSlotStatusCard));
    }
  }
  // Forge 入口：菜单闸门拿掉 / 预检少一道注册闸 ⇒ 未注册入口会重新露出，必须红。
  const forgeGateOpen = workspacePage.replace('if (this.forgeReviewRegistered) {', 'if (true) {');
  assert.ok(forgeGateOpen !== workspacePage, 'expected Forge entry gate mutation anchor was not found');
  assert.throws(() => checkForgeReviewEntry(original, nativeSurface, forgeGateOpen));
  const forgeNoMainKey = original.replace(
    'return liveEntries(ctx, FORGE_REVIEW_SLOT).length > 0\n\t\t\t&& readMainKeys(ctx).has(FORGE_REVIEW_PANEL);',
    'return liveEntries(ctx, FORGE_REVIEW_SLOT).length > 0;');
  assert.ok(forgeNoMainKey !== original, 'expected Forge preflight gate mutation anchor was not found');
  assert.throws(() => checkForgeReviewEntry(forgeNoMainKey, nativeSurface, workspacePage));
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
  // 会话视图信号绕过真实会话绑定（单行恒真）⇒ 仅注入 ID / 错误会话也会带出槽名，fixture 必须红。
  const conversationSignalBypass = original.replace(
    'const sessionBound = boundConversationSessionRoot(conversationViews.sessionId) !== null;',
    'const sessionBound = true;');
  assert.ok(conversationSignalBypass !== original,
    'expected conversation views session binding mutation anchor was not found');
  assert.throws(() => checkConversationViews(conversationSignalBypass));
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
  // 目录现在有多个报到入口（设置自举 / 侧栏槽位预检）；每个入口都要推后收尾计时器，
  // 自测把所有调用一起摘掉，才能证明这条判据真的守住了每个报到点。
  const bootstrapNoSettleRearm = workspacePage.replaceAll(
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

  // 会话整域面：只读包装自身 / 只查首节点 / 快照不报正文注册 ⇒ 真实 DOM 用例必须判红。
  const regionIgnoresItems = original.replace(
    "items = typeof node.querySelectorAll === 'function' ? node.querySelectorAll(REGION_SLOT_ITEM_SELECTOR) : [];",
    'items = [];');
  assert.ok(regionIgnoresItems !== original, 'expected region item scan mutation anchor was not found');
  assert.throws(() => checkConversationRegion(regionIgnoresItems));
  const regionFirstOnly = original.replace(
    'for (const node of regionSlotNodes(slot, sessionId)) {',
    'for (const node of regionSlotNodes(slot, sessionId).slice(0, 1)) {');
  assert.ok(regionFirstOnly !== original, 'expected region first-node mutation anchor was not found');
  assert.throws(() => checkConversationRegion(regionFirstOnly));
  const regionNoBodySignal = original.replace(
    'regionBody: regionHasThirdParty(REGION_SPECS[MODE_CONVERSATION_BODY], region.sessionId)',
    'regionBody: false');
  assert.ok(regionNoBodySignal !== original, 'expected region body signal mutation anchor was not found');
  assert.throws(() => checkConversationRegion(regionNoBodySignal));
  // region17：直接删掉最近槽约束 ⇒ 嵌套子槽项会把外层 header / 正文包装点亮，真实 DOM fixture 必须判红。
  const regionNearestSlotDropped = original.replace(
    /if \(!regionSlotItemOwned\(node, name, item\)\) continue;\s*/, '');
  assert.ok(regionNearestSlotDropped !== original,
    'expected region nearest-slot ownership mutation anchor was not found');
  assert.throws(() => checkConversationRegion(regionNearestSlotDropped),
    'deleting the nearest-slot ownership constraint must fail the nested-slot region fixture');
  // region17：多根串扰变异 —— 选座退回全文档扫描、去掉主根归属过滤 ⇒ 内嵌根 / 别的会话会污染主面。
  const regionDocumentScoped = original
    .replace(/const root = regionScopeRoot\(sessionId\);\s*\n\s*if \(root === null\) return \[\];/,
      'const root = document;')
    .replace(/if \(typeof node\.closest === 'function' && node\.closest\('\[data-slot="main\.conversation"\]'\) !== root\) continue;/, '');
  assert.ok(regionDocumentScoped !== original,
    'expected region scope-root mutation anchor was not found');
  assert.equal(regionDocumentScoped.includes('const root = document;'), true,
    'expected region scope-root mutation must switch to document-wide scanning');
  assert.throws(() => checkConversationRegion(regionDocumentScoped),
    'dropping the single-root scope must fail the multi-root / cross-session region fixture');
  // region 隔离反向变异（conversation-header / conversation-body 两模式）：
  // 丢隔离规则 / 放宽 visibility / 丢 pointer-events / 丢自身或子树豁免 / 只修头不修正文，逐一判红。
  const regionIsolationCall = /regionRule\(\s*'([^']*:not\(\s*\[data-dshm-native-region-target\]\s*\)\s*:not\(\s*\[data-dshm-native-region-target\]\s*\*\s*\)[^']*)'\s*\)/
    .exec(original);
  assert.ok(regionIsolationCall !== null,
    'self-test: expected region isolation rule anchor was not found');
  const regionIsolationText = regionIsolationCall[0];
  const regionIsolationDropped = original.replace(regionIsolationText, "regionRule('')");
  assert.ok(regionIsolationDropped !== original, 'self-test: region isolation drop mutation must change the source');
  assert.throws(() => checkConversationRegion(regionIsolationDropped),
    'dropping the conversation region isolation rule must fail the region gate');
  assert.ok(/visibility\s*:\s*hidden\s*!important/.test(regionIsolationText),
    'self-test: expected region isolation visibility hidden anchor was not found');
  const regionIsolationVisible = original.replace(regionIsolationText,
    regionIsolationText.replace(/visibility\s*:\s*hidden\s*!important/, 'visibility:visible!important'));
  assert.ok(regionIsolationVisible !== original, 'self-test: region visibility weakening mutation must change the source');
  assert.throws(() => checkConversationRegion(regionIsolationVisible),
    'weakening region isolation visibility:hidden!important must fail the region gate');
  const regionIsolationSelfExempt = original.replace(regionIsolationText,
    regionIsolationText.replace(/:not\(\s*\[data-dshm-native-region-target\]\s*\)/, ''));
  assert.ok(regionIsolationSelfExempt !== original, 'self-test: region self-exemption mutation must change the source');
  assert.throws(() => checkConversationRegion(regionIsolationSelfExempt),
    'hiding the region target itself with the isolation rule must fail the region gate');
  const regionIsolationSubtreeExempt = original.replace(regionIsolationText,
    regionIsolationText.replace(/:not\(\s*\[data-dshm-native-region-target\]\s*\*\s*\)/, ''));
  assert.ok(regionIsolationSubtreeExempt !== original, 'self-test: region subtree-exemption mutation must change the source');
  assert.throws(() => checkConversationRegion(regionIsolationSubtreeExempt),
    'hiding the target subtree with the isolation rule must fail the region gate');
  const regionIsolationHeaderOnly = original.replace(
    /REGION_MODES\.map\s*\(\s*\(mode\)\s*=>/,
    "REGION_MODES.filter((mode) => mode === 'conversation-header').map((mode) =>");
  assert.ok(regionIsolationHeaderOnly !== original,
    'self-test: regionRule mode-filter mutation anchor was not found');
  assert.throws(() => checkConversationRegion(regionIsolationHeaderOnly),
    'isolating only conversation-header but not conversation-body must fail the region gate');
  // hero.frame：官方层当贡献 / ArkUI 缺常量 / 新会话挂载不认唯一 hero，逐一判红。
  const heroFrameOfficialReady = original.replace(
    'if (!heroFrameContributionProbe()) {', 'if (false) {');
  assert.ok(heroFrameOfficialReady !== original,
    'expected hero-frame contribution mutation anchor was not found');
  assert.throws(() => checkHeroFrame(heroFrameOfficialReady));
  const heroFrameModeDropped = nativeSurface.replace(
    "export const DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME: string = 'hero-frame';", '');
  assert.ok(heroFrameModeDropped !== nativeSurface,
    'expected hero-frame ArkUI mode mutation anchor was not found');
  assert.throws(() => checkHeroFrame(original, heroFrameModeDropped));
  const heroFrameBlankUngated = conversationPane.replace(
    '    if (this.sessionId.length > 0) { return this.heroFrameProbe && this.composerControlsVisible(); }\n' +
    '    return this.showsNewSessionHero();', '    return true;');
  assert.ok(heroFrameBlankUngated !== conversationPane,
    'expected hero-frame blank mount mutation anchor was not found');
  assert.throws(() => checkHeroFrame(original, nativeSurface, heroFrameBlankUngated));
  // wave5：删掉可见标记声明 / 轨迹行标记调用 / 卸载时的标记回收，逐一判红。
  const seatVisibleDropped = original.replace(
    "const SEAT_VISIBLE_ATTR = 'data-dshm-native-seat-visible';", '');
  assert.ok(seatVisibleDropped !== original, 'expected wave5 seat-visible anchor was not found');
  assert.throws(() => checkConversationNodeSurface(seatVisibleDropped), /wave5/);

  // 同文档嵌入根隔离（2026-12-15）：三种门禁任一被抽掉，新增夹具必须判红。
  const hiddenAncestorAdmitted = original.replace(
    '\t\tif (conversationContentNodeHidden(node)) continue;\n', '');
  assert.ok(hiddenAncestorAdmitted !== original,
    'expected conversation root hidden-ancestor gate mutation anchor was not found');
  assert.throws(() => checkConversationRootScoping(hiddenAncestorAdmitted));
  const nestedSeatAdmitted = original.replace(
    '\t\tif (!conversationNodeOwnedByRoot(node, root)) continue;\n', '');
  assert.ok(nestedSeatAdmitted !== original,
    'expected conversation root nested ownership gate mutation anchor was not found');
  assert.throws(() => checkConversationRootScoping(nestedSeatAdmitted));
  const foreignRootBlocksTarget = original.replace(
    "\t\tif (typeof owner !== 'string' || owner.length === 0 || owner !== sessionId) continue;\n", '');
  assert.ok(foreignRootBlocksTarget !== original,
    'expected conversation root owner filter mutation anchor was not found');
  assert.throws(() => checkConversationRootScoping(foreignRootBlocksTarget));

  const trajectoryTagDropped = original.replace(
    'taggedTrajectoryRows = tagTrajectoryRows(taggedTrajectoryRows, sessionRoot);', '');
  assert.ok(trajectoryTagDropped !== original, 'expected trajectory tagger call anchor was not found');
  assert.throws(() => checkConversationNodeSurface(trajectoryTagDropped));

  // 两处直接调用（未注册分支 + 卸载回收）都摘掉：只 replace 第一处会漏掉卸载路径，
  // 变异体仍能通过运行期断言，`assert.throws` 反而判红失败。
  const trajectoryUntagDropped = original.split('untagTrajectoryRows(taggedTrajectoryRows);').join('');
  assert.ok(trajectoryUntagDropped !== original, 'expected trajectory untag anchor was not found');
  assert.throws(() => checkConversationNodeSurface(trajectoryUntagDropped));

  // wave6：原位通道的判红变异体 —— 几何属性 / 顶部浮卡回退 / 单块挂载。
  const seatGeometryDropped = original.replace("const SEAT_GEOMETRY_ATTR = 'data-dshm-native-seat-geometry';", '');
  assert.ok(seatGeometryDropped !== original, 'expected wave6 seat-geometry anchor was not found');
  assert.throws(() => checkNodeLaneSurface(seatGeometryDropped), /wave6/);

  const topCardRestored = original.replace('inset:auto!important;left:0!important;top:0!important;',
    'inset:auto!important;left:50%!important;top:8px!important;');
  assert.ok(topCardRestored !== original, 'expected wave6 in-place css anchor was not found');
  assert.throws(() => checkNodeLaneSurface(topCardRestored), /top card|centre/);

  const laneMountDropped = conversationPane.replace('mode: DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE,', '');
  assert.ok(laneMountDropped !== conversationPane, 'expected the pane lane mount anchor was not found');
  assert.throws(() => checkNodeLaneSurface(original, nativeSurface, laneMountDropped));

  // wave7 逐调用：步骤卸载回收 / 模糊 key 回潮 / 命令回到分组私有 key 都必须判红。
  const stepAreaDropped = processPane.replace(
    '.onDisAppear((): void => { this.onStepAreaChange(row.id, 0, 0, 0, 0); })', '');
  assert.ok(stepAreaDropped !== processPane, 'expected the step-level disappear anchor was not found');
  assert.throws(() => checkNodeLaneSurface(original, nativeSurface, conversationPane, stepAreaDropped));

  const fuzzyKeyRestored = original.replace('rects.set(row.key, { x, y, width, height });',
    'rects.set(String(row.key).slice(-1), { x, y, width, height });');
  assert.ok(fuzzyKeyRestored !== original, 'expected the exact seat key anchor was not found');
  assert.throws(() => checkNodeLaneSurface(fuzzyKeyRestored), /exact core node key/);

  const commandGroupKeyRestored = conversationPane.replace("this.chatNodeKey('command', command.id)",
    'cell.row.key');
  assert.ok(commandGroupKeyRestored !== conversationPane, 'expected the command core key anchor was not found');
  assert.throws(() => checkNodeLaneSurface(original, nativeSurface, commandGroupKeyRestored));

  // wave8 命中闸门：过期版本 / 空版本 / 错位矩形任何一条失守，都必须判红。
  const staleHitGateDropped = nativeSurface.replace(
    'this.nodeAnchorVersion !== this.nodeGeometryPushedVersion', 'false');
  assert.ok(staleHitGateDropped !== nativeSurface,
    'expected the stale anchor-version gate anchor was not found');
  // 变异体必须死在**自己那道闸**上，而不是别处的连带异常：逐条核对失败原因。
  const expectRed = (run, pattern, label) => {
    let caught = null;
    try { run(); } catch (error) { caught = error; }
    assert.ok(caught !== null, label + ' mutation must be rejected');
    assert.match(String(caught.message), pattern, label + ' must fail on its own gate');
  };
  expectRed(() => checkNodeLaneSurface(original, staleHitGateDropped, conversationPane, processPane),
    /stale anchor version/, 'stale version');
  expectRed(() => checkNodeProjection(staleHitGateDropped), /revoke .*lane-0/, 'stale projected row');
  const oldGeometry = replaceInMethod(conversationPane,
    'private acceptNodeProjection(session: string, keys: string[], geometry: string, heights: number[],\n    settled: boolean): void {',
    'geometry !== this.nodeGeometryJson', 'false');
  expectRed(() => checkNodeProjection(nativeSurface, oldGeometry), /late old geometry/, 'old projected geometry');
  for (const [file, from, to, reason] of [
    [conversationPane, "'layoutRevision': this.nodeLayoutRevision", "'layoutRevision': 1", /coalesced scroll/],
    [conversationPane, 'this.projectedNodeGeometry === this.nodeGeometryJson', 'false', /delayed watcher/],
    [nativeSurface, '(hits.length === 0 || this.isNodeProjectionCurrent(this.sessionId, this.nodeGeometry, hits))',
      'true', /old Web hits/],
    [nativeSurface, 'hits.length > 0 && !this.isNodeProjectionCurrent(this.sessionId, this.nodeGeometry, hits)',
      'false', /old Web hits/],
    [processPane, 'if (this.stepProjected(row)) { return; }', '', /projected tool click/],
  ]) {
    const mutated = file.replace(from, to);
    assert.notEqual(mutated, file, 'missing projection handoff mutation anchor ' + from);
    expectRed(() => checkNodeProjection(file === nativeSurface ? mutated : nativeSurface,
      file === conversationPane ? mutated : conversationPane, file === processPane ? mutated : processPane),
      reason, from);
  }
  const collapsedStep = processPane.replace('this.stepProjected(row) ? Visibility.Hidden',
    'this.stepProjected(row) ? Visibility.None');
  expectRed(() => checkNodeProjection(nativeSurface, conversationPane, collapsedStep),
    /preserve native row layout/, 'collapsed projected step');

  for (const [from, to, reason] of [
    ['previewPrefix + this.transcriptRowKey(row)', 'this.transcriptRowKey(row)', /fresh LazyForEach key/],
    ['this.userNodeSlotNames.length > 0 && this.userNodeSlotsKnown',
      'this.userNodeSlotsKnown && this.userNodeSlotNames.length > 0', /subscribe to empty slot state/],
    ['@State private nodeToolEnabled:', 'private nodeToolEnabled:', /reactive nodeToolEnabled/],
  ]) {
    expectRed(() => checkColdUserSlots(conversationPane.replace(from, to)), reason, from);
  }
  const wrongAnchor = workspacePage.replace('this.readUserSlotRect(anchorId, mode)', 'this.readUserSlotRect(messageId, mode)');
  expectRed(() => checkColdUserSlots(conversationPane, wrongAnchor), /resolve the native event id/, 'web id as layout id');
  const staleSize = replaceInMethod(workspacePage,
    'private acceptUserSlotSize(serial: number, session: string, mode: string, messageId: string,\n    width: number, height: number): void {',
    'this.pluginShellSerial !== serial', 'false');
  expectRed(() => checkColdUserSlots(conversationPane, staleSize), /ignore a stale size callback/, 'stale slot size');
  const duplicateBubble = conversationPane.replace("this.userSlotProjected(anchorId, 'bubble') ? Visibility.Hidden",
    "this.userSlotProjected(anchorId, 'bubble') ? Visibility.Visible");
  expectRed(() => checkColdUserSlots(duplicateBubble), /hide exactly the projected native part/, 'double-painted bubble');
  for (const [from, to, message] of [
    ['if (this.nodeGeometryInFlight) { return; }', '', /poll must not race/],
    ['!this.current(run, epoch) || geometrySerial !== this.nodeGeometrySerial', '!this.current(run, epoch)',
      /out-of-order poll/],
    ['if (geometrySerial !== this.nodeGeometrySerial) { return; }', '', /stale failed poll/],
    ['this.controller.getUrl() !== documentUrl || text.length', 'text.length', /changed document URL/],
    ['v.nodeGeometryVersion !== version ||', '', /wrong version/],
    ['this.nodeGeometryInFlight.length > 0', 'false', /intermediate scroll updates/],
  ]) {
    const mutated = nativeSurface.replace(from, to);
    assert.notEqual(mutated, nativeSurface, 'missing immediate lane mutation anchor ' + from);
    await assert.rejects(checkImmediateLane(original, mutated), message);
  }
  const lostProbe = conversationPane.replace('this.onNodeLaneSlots(session, names);', '');
  expectRed(() => checkNodeLaneSurface(original, nativeSurface, lostProbe),
    /persistent probe/, 'dead registration callback');
  const foreignLane = conversationPane.replace('session !== this.sessionId || !this.userNodeProbeAvailable()', 'false');
  expectRed(() => checkNodeLaneSurface(original, nativeSurface, foreignLane),
    /foreign registration/, 'foreign probe');
  const staleOwner = original.replace('if (wrapper.closest(\'[data-chat-node-key]\') !== node) continue;', '');
  expectRed(() => checkNodeLaneSurface(staleOwner), /invalid wrapper.*owner/, 'nested owner');

  const emptyVersionHitAllowed = nativeSurface.replace(
    '!this.nodeHitSessionExact() || this.nodeAnchorVersion.length === 0 ||',
    '!this.nodeHitSessionExact() ||');
  assert.ok(emptyVersionHitAllowed !== nativeSurface,
    'expected the empty anchor-version gate anchor was not found');
  expectRed(() => checkNodeLaneSurface(original, emptyVersionHitAllowed, conversationPane, processPane),
    /empty anchor version/, 'empty version');

  const displacedHitAllowed = nativeSurface.replace(
    'Math.abs(anchor.x - rect.x) > 0.5 || Math.abs(anchor.y - rect.y) > 0.5 ||', 'false ||');
  assert.ok(displacedHitAllowed !== nativeSurface,
    'expected the displaced-rect gate anchor was not found');
  expectRed(() => checkNodeLaneSurface(original, displacedHitAllowed, conversationPane, processPane),
    /displaced \(misaligned\) rect/, 'misaligned rect');

  // 页面侧同口径：无版本推送被放行 / 错位 key 也能套上矩形 ⇒ 判红。
  const versionGateDropped = original.replace(
    "if (typeof version !== 'string' || version.length === 0 || version.length > 64) return false;",
    "if (false) return false;");
  assert.ok(versionGateDropped !== original, 'expected the seat-geometry version gate anchor was not found');
  expectRed(() => checkNodeLaneSurface(versionGateDropped), /version-less payload/, 'page version gate');
  expectRed(() => checkToolNodeCordisSurface(versionGateDropped), /version-less payload/, 'cordis version gate');

  const misplacedRectAccepted = original.replace('if (rects.has(key)) {', 'if (rects.size > 0) {');
  assert.ok(misplacedRectAccepted !== original, 'expected the exact rect-key match anchor was not found');
  // 错位 key 一旦被放行，连第一拍「精确 key + 版本」的命中断言都过不去。
  expectRed(() => checkNodeLaneSurface(misplacedRectAccepted),
    /exact core key \+ host version must be accepted/, 'misplaced rect');
  assert.throws(() => checkToolNodeCordisSurface(misplacedRectAccepted));

  // Cordis 业务子槽：从 tool-node 白名单里拿掉 ⇒ 动态包的真实视图不再算注册，必须红。
  const cordisSlotDropped = original.replace(
    "'tool-node': ['tool.call.toolview', 'tool.call.images', TOOL_VIEW_CORDIS_SLOT],",
    "'tool-node': ['tool.call.toolview', 'tool.call.images'],");
  assert.ok(cordisSlotDropped !== original, 'expected the cordis tool-view slot anchor was not found');
  assert.throws(() => checkToolNodeCordisSurface(cordisSlotDropped));

  // 轨迹族：注册门被短路 / 其它族的行被改写，都必须红（正向夹具用真实外部注册）。
  const trajectoryGateDropped = original.replace(
    'const registered = lane ? nodeLaneRegistered(state) : seatFamilyRegistered(state, entry.kind);\n' +
    '\t\t\tif (sessionRoot === null || !registered) {',
    'const registered = lane ? nodeLaneRegistered(state) : seatFamilyRegistered(state, entry.kind);\n' +
    '\t\t\tif (false) {');
  assert.ok(trajectoryGateDropped !== original, 'expected the trajectory registration gate anchor was not found');
  assert.throws(() => checkConversationNodeSurface(trajectoryGateDropped));
  const trajectoryRelabelsFamilies = original.replace(
    'if (kind.length > 0 && kind !== TRAJECTORY_ROW_KIND) continue;', '');
  assert.ok(trajectoryRelabelsFamilies !== original,
    'expected the trajectory family-isolation anchor was not found');
  assert.throws(() => checkConversationNodeSurface(trajectoryRelabelsFamilies));

  // 寄生占位（本轮修复）：Column 根 / 占位探针 / layoutWeight 回潮 / 轨迹未分层 / 未 ready 抢命中，
  // 每条变异体都必须死在自己那道闸上。
  const bodyRootColumn = conversationPane.replace(
    '    Stack({ alignContent: Alignment.TopStart }) {\n      // 顺序要紧',
    '    Column() {\n      // 顺序要紧');
  assert.ok(bodyRootColumn !== conversationPane, 'expected the body overlay root anchor was not found');
  expectRed(() => checkConversationBodyOverlay(bodyRootColumn),
    /overlay Stack, not a Column/, 'body root column');

  const passthrough = conversationPane.replace(
    '.hitTestBehavior(this.projectedNodeKeys.length > 0 ? HitTestMode.Default : HitTestMode.None)',
    '.hitTestBehavior(HitTestMode.Transparent)');
  expectRed(() => checkConversationBodyOverlay(passthrough), /outer node lane/, 'duplicate native clicks');
  for (const layer of ['responseRegion', 'mouseResponseRegion']) {
    const missing = conversationPane.replace('.' + layer + '(this.projectedNodeRegions())', '');
    expectRed(() => checkConversationBodyOverlay(missing), /outer node lane/, 'unbounded ' + layer);
  }

  const probeOccupiesLayout = conversationPane.replace(
    '          .position({ x: 0, y: 0 })\n          .width(1).height(1)', '          .width(1).height(1)');
  assert.ok(probeOccupiesLayout !== conversationPane,
    'expected the user-node probe absolute-position anchor was not found');
  expectRed(() => checkConversationBodyOverlay(probeOccupiesLayout),
    /absolutely positioned/, 'user-node probe placeholder');

  const transcriptFillDropped = conversationPane.replace(
    "        .width('100%').height('100%')\n" +
    '        .visibility(this.showTrajectory ? Visibility.None : Visibility.Visible)',
    '        .layoutWeight(1)\n' +
    '        .visibility(this.showTrajectory ? Visibility.None : Visibility.Visible)');
  assert.ok(transcriptFillDropped !== conversationPane,
    'expected the transcript fill anchor was not found');
  expectRed(() => checkConversationBodyOverlay(transcriptFillDropped),
    /transcript Stack must fill the overlay/, 'transcript layout weight');

  const laneFillDropped = conversationPane.replace(
    "          .width('100%').height('100%')\n          .zIndex(2)", '          .zIndex(2)');
  assert.ok(laneFillDropped !== conversationPane, 'expected the node lane fill anchor was not found');
  expectRed(() => checkConversationBodyOverlay(laneFillDropped),
    /node lane must fill the overlay/, 'node lane layout child');

  const trayPluginBlocks = conversationPane.replace(
    '.hitTestBehavior(this.trajectoryPluginReady ? HitTestMode.Default : HitTestMode.None)',
    '.hitTestBehavior(HitTestMode.Default)');
  assert.ok(trayPluginBlocks !== conversationPane,
    'expected the trajectory plugin hit gate anchor was not found');
  expectRed(() => checkConversationBodyOverlay(trayPluginBlocks),
    /never block the native tray/, 'unready trajectory plugin');

  const trayFillDropped = conversationPane.replace(
    "            .width('100%').height('100%')\n            // 整面替换（wave6）", '            // 整面替换（wave6）');
  assert.ok(trayFillDropped !== conversationPane, 'expected the native tray fill anchor was not found');
  expectRed(() => checkConversationBodyOverlay(trayFillDropped),
    /native tray must fill the same Stack/, 'native tray size');

  mutants.forEach((source) => {
    assert.ok(source !== original, 'expected mutation anchor was not found');
    assert.throws(() => check(source));
  });
}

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
/*
 * wave6 / wave7 原位通道（node-lane）：命令 / 工具两族并成**一条**透明文档，seats 不再收成顶部浮卡，
 * 而是按宿主实测的逐节点矩形在原位固定，命中只发生在这些矩形上。
 *
 * 核心 key 契约（原仓 `dsh-client-ui-conversation` 的 `conversationContextKey`）：
 *   `${kind.length}:${kind}${id}` ⇒ 命令 `7:command<id>`、工具 `9:tool-call<callId>`。
 * 宿主按同一编码下发，页面只做**逐字**匹配；禁止末段 / 前缀模糊变体。
 *
 * 断言分三层：
 *   1. 页面源码：有 lane 模式 / 几何属性 / 逐条对位 / 无末段 key / 无顶部浮卡（top:8px 必须消失）；
 *   2. 页面运行期：严格会话 + 精确 key 双匹配、坏会话 / 坏形态 / 模糊 key 拒绝、
 *      同坐标碰撞按 key 分流、少一条即回收、空几何全收回；
 *   3. ArkUI 源码：lane 常量、几何 prop / 解析 / 范围命中、命令 / 工具核心 key 编码、
 *      工具按**具体 tool call** 的步骤级 onAreaChange 透传、单块挂载。
 */
/*
 * 正文承载面（寄生占位门禁）：
 *   ConversationBody 同时决定正文、输入区基线与 node-lane 逐节点矩形的参考系。它的根只允许是一层
 *   overlay Stack；任何插件面 / 族注册探针都必须是这层 Stack 的叠加子项：
 *     · Column 根 + 1vp 探针 ⇒ 探针实占布局，hero / 输入卡 / 发送钮整体从基线上移 1vp；
 *     · Column 根 + 全高 node-lane ⇒ 正文 layoutWeight(1) 被挤成 0，正文与命中矩形一起归零；
 *     · 轨迹托盘与轨迹插件必须同处一块 full-size Stack，插件未 ready 时透明且不接命中。
 *   只核结构与语义锚点，不解锁也不拦截正文里的其它行。
 */
function checkConversationBodyOverlay(paneSource = conversationPane) {
  const start = paneSource.indexOf('  private ConversationBody() {');
  assert.ok(start >= 0, 'the conversation body builder must stay named ConversationBody');
  const end = paneSource.indexOf('\n  @Builder', start + 1);
  assert.ok(end > start, 'the conversation body builder must stay delimited by the next @Builder');
  const body = paneSource.slice(start, end);

  const braceClose = (text, open) => {
    assert.equal(text[open], '{', 'the measured anchor must open a block');
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  };

  // 1. 根节点：唯一的 overlay Stack。Column 根 = 插件面 / 探针重新变成占位兄弟。
  const rootToken = 'Stack({ alignContent: Alignment.TopStart }) {';
  const rootOpen = body.indexOf(rootToken);
  assert.ok(rootOpen >= 0, 'the conversation body must root at an overlay Stack');
  assert.ok(!body.slice(0, rootOpen).includes('Column() {'),
    'the body root must be a single overlay Stack, not a Column');
  assert.ok(body.indexOf(rootToken, rootOpen + rootToken.length) > rootOpen,
    'the trajectory tray must stack in its own layer inside the body root');
  const rootClose = braceClose(body, rootOpen + rootToken.length - 1);
  assert.ok(rootClose > rootOpen, 'the conversation body overlay Stack must close');
  assert.ok(body.slice(rootClose + 1).trimStart().startsWith('.width'),
    'the overlay Stack must own the body size and footer padding');

  // 2. 正文测量原点：transcript Stack 撑满 overlay，且不得再吃 layoutWeight。
  const transcriptToken =
    'Stack({ alignContent: this.showsNewSessionHero() ? Alignment.Center : Alignment.Start }) {';
  const transcriptOpen = body.indexOf(transcriptToken);
  assert.ok(transcriptOpen > rootOpen && transcriptOpen < rootClose,
    'the transcript Stack must stay the direct child of the body overlay Stack');
  const transcriptClose = braceClose(body, transcriptOpen + transcriptToken.length - 1);
  assert.ok(transcriptClose > transcriptOpen && transcriptClose < rootClose,
    'the transcript Stack must close inside the body overlay Stack');
  assert.ok(body.slice(transcriptClose, transcriptClose + 260).includes(".width('100%').height('100%')"),
    'the transcript Stack must fill the overlay so nodePaneX/Y keep their origin');

  // 3. 寄生占位：正文面里不允许出现 layoutWeight —— 它一出现就说明有兄弟在抢正文高度。
  assert.ok(!body.includes('.layoutWeight('),
    'no layoutWeight may remain inside the conversation body (a sibling would squeeze the transcript to 0)');

  // 4. 族注册探针：绝对定位、1vp、零命中、零无障碍。
  const probeAt = body.indexOf('mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE,');
  assert.ok(probeAt > transcriptClose && probeAt < rootClose,
    'the user-node probe must overlay the body root, not sit inside the transcript');
  const probeBlock = body.slice(probeAt, probeAt + 1200);
  assert.ok(probeBlock.includes('.position({ x: 0, y: 0 })'),
    'the 1vp user-node probe must be absolutely positioned so it cannot occupy layout');
  assert.ok(probeBlock.includes('.width(1).height(1)'), 'the user-node probe must stay a 1vp surface');
  assert.ok(probeBlock.includes('.opacity(0)'), 'the user-node probe must stay invisible');
  assert.ok(probeBlock.includes('hitTestBehavior(HitTestMode.None)'),
    'the user-node probe must never take hits');
  assert.ok(probeBlock.includes("accessibilityLevel('no-hide-descendants')"),
    'the user-node probe must stay out of the accessibility tree');

  // 5. node-lane：同一层 overlay、全尺寸叠加，不给正文让位也不被正文挤掉。
  const laneAt = body.indexOf('mode: DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE,');
  assert.ok(laneAt > transcriptClose && laneAt < rootClose,
    'the node lane must overlay the body root, not sit as a second layout child');
  const laneBlock = body.slice(laneAt, rootClose);
  assert.ok(laneBlock.includes('nodeGeometry: this.nodeGeometryJson })'),
    'the node lane must keep shipping measured per-node geometry');
  assert.ok(laneBlock.includes(".width('100%').height('100%')\n          .zIndex(2)"),
    'the node lane must fill the overlay instead of asking for a layout weight');
  assert.ok(laneBlock.includes('.responseRegion(this.projectedNodeRegions())') &&
    laneBlock.includes('.mouseResponseRegion(this.projectedNodeRegions())') &&
    laneBlock.includes('.hitTestBehavior(this.projectedNodeKeys.length > 0 ? HitTestMode.Default : HitTestMode.None)'),
    'the outer node lane must capture only projected rows for touch and mouse');

  // 6. 轨迹：原生托盘与插件面同一块 full-size Stack；插件未 ready 直接让位。
  const trajectoryAt = body.indexOf('if (this.showTrajectory) {');
  assert.ok(trajectoryAt >= 0 && trajectoryAt < rootClose, 'the trajectory branch must stay in the body');
  const trayStackOpen = body.indexOf(rootToken, trajectoryAt);
  assert.ok(trayStackOpen > trajectoryAt && trayStackOpen < rootClose,
    'the native tray and the trajectory plugin must stack inside one full-size Stack');
  const trayStackClose = braceClose(body, trayStackOpen + rootToken.length - 1);
  assert.ok(trayStackClose > trayStackOpen && trayStackClose < rootClose,
    'the trajectory Stack must close inside the body');
  const trayBlock = body.slice(trayStackOpen, trayStackClose);
  const trayAt = trayBlock.indexOf('DesktopTrajectoryPane({');
  const trayPluginAt = trayBlock.indexOf('mode: DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE,');
  assert.ok(trayAt > 0 && trayPluginAt > trayAt,
    'the native tray must stay under the trajectory plugin in the same Stack');
  assert.ok(trayBlock.slice(trayAt, trayPluginAt).includes(".width('100%').height('100%')"),
    'the native tray must fill the same Stack as the trajectory plugin');
  assert.ok(trayBlock.includes('this.trajectoryPluginReady ? Visibility.Hidden : Visibility.Visible'),
    'a ready trajectory plugin must replace the native tray without moving it');
  assert.ok(trayBlock.includes('hitTestBehavior(this.trajectoryPluginReady ? HitTestMode.Default : HitTestMode.None)'),
    'an unready trajectory plugin must never block the native tray');
  assert.ok(trayBlock.includes("accessibilityLevel(this.trajectoryPluginReady ? 'auto' : 'no-hide-descendants')"),
    'an unready trajectory plugin must stay out of the accessibility tree');
}

function projectionMethods(src, names) {
  return names.map(name => {
    const sync = src.indexOf('  private ' + name + '(');
    const start = sync >= 0 ? sync : src.indexOf('  private async ' + name + '(');
    assert.ok(start >= 0, 'missing projection method ' + name);
    const signature = src.slice(start, src.indexOf('{', start) + 1);
    return signature + methodBodyOf(src, signature) + '}';
  }).join('\n');
}

// Exercise the real cold-paint handoff and the LazyForEach key diff. Updating the backing
// array alone is insufficient: the visible cell must be notified even for identical event IDs.
function checkColdUserSlots(pane = conversationPane, workspace = workspacePage) {
  const desktop = file => readFileSync(new URL('../entry/src/main/ets/desktop/' + file + '.ets', import.meta.url), 'utf8');
  const list = desktop('DesktopTranscriptListSource');
  const presentation = desktop('DesktopTranscriptPresentation');
  const slotActions = desktop('DesktopUserMessageActions');
  const globals = {
    ...modeConstants, Speaker: { USER: 'user', ASSISTANT: 'assistant' }, TrajectoryKind: { ERROR: 'error' },
    DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE: 'user-text-node', DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES: 'user-images',
    DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT: 'user-text', DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT: 'user-content',
    DataOperationType: { RELOAD: 'reload', CHANGE: 'change' },
    desktopNativePluginAssistantTargetJson: (messageId, turn, seq) => JSON.stringify({ messageId, turn, seq }),
  };
  const compile = code => runInNewContext(stripTypeScriptTypes(code.replace(/^export /gm, '')), globals);
  const view = compile(presentation.slice(presentation.indexOf('function itemTurn(')) + '\n' +
    list.slice(list.indexOf('export class DesktopTranscriptListSource')) + '\nclass View {\n' +
    projectionMethods(pane, ['reconcileStartupHistory', 'lastHistoryMessage', 'refreshTranscript', 'transcriptRowKey',
      'userSlotSourceName', 'userNodeSlotsExact', 'userSlotRegistered', 'onUserNodeSeatSlotNames',
      'sameUserNodeSlotNames', 'isUserNodeSlotName', 'showsOriginalUserBefore', 'showsOriginalUserSlot',
      'openOriginalUserSlot', 'resetUserNodeSlots', 'userSlotLayoutId',
      'userSlotProjected', 'userSlotMinWidth', 'userSlotMinHeight']) +
    '\n} Object.assign(new View(), { transcriptList: new DesktopTranscriptListSource() })');
  assert.ok(pane.includes('this.reconcileStartupHistory(newSubmission);\n    this.refreshTranscript(!sameSession);'));
  assert.ok(pane.includes('}, (cell: DesktopTranscriptListItem): string => cell.key)'));
  for (const field of ['userNodeSlotNames', 'nodeCommandEnabled', 'nodeToolEnabled']) {
    assert.ok(pane.includes('@State private ' + field + ':'), 'lazy cells require reactive ' + field);
  }
  const events = [];
  view.transcriptList.registerDataChangeListener({ onDatasetChange: operations => events.push(...operations) });
  Object.assign(view, {
    sessionId: 's', expandedReasoning: new Map(), assistantReasoningFlags: new Map(), transcriptOverrides: new Map(),
    historyRowOffset: () => 0, refreshMessageReveal() {}, pluginCommandEntryAvailable: () => true,
    userNodeSlotsKnown: false, userNodeSlotsSession: '', embedded: false,
  });
  const preview = { id: 'ev-7', sequence: 7, message: { id: 'ev-7', speaker: 'user', body: 'same prompt' } };
  const live = { ...preview, humanPrompt: true, originalUserMessageId: 'msg-42', turn: 3 };
  const tail = { id: 'ev-8', sequence: 8, message: { id: 'ev-8', speaker: 'assistant', body: 'same answer' } };
  const paint = (item, coldPaint, loading = false) => {
    view.snapshot = { sessionId: 's', historyLoaded: !loading, loading, coldPaint, submissionEchoes: [],
      transcript: [item, tail], transcriptPolicy: {}, transcriptTurns: [] };
    view.reconcileStartupHistory(false);
    view.refreshTranscript(false);
    return view.transcriptList.getData(0);
  };
  const seed = paint(preview, true);
  events.length = 0;
  assert.equal(paint(live, false, true).row.item, preview, 'keep preview while history loads');
  const first = paint(live, false);
  assert.equal(first.row.item, live, 'same-text history must hand off to the authoritative prompt');
  assert.notEqual(first.key, seed.key, 'same event id requires a fresh LazyForEach key');
  assert.ok(events.some(op => op.type === 'change' && op.index === 0 && op.key === first.key));
  events.length = 0;
  assert.equal(paint({ ...live }, false).key, first.key);
  assert.equal(events.length, 0, 'steady live history must reuse the row');
  let names = [];
  let reads = 0;
  Object.defineProperty(view, 'userNodeSlotNames', {
    get() { reads++; return names; }, set(value) { names = value; },
  });
  const visible = (item = live, mode = 'user-text-node') =>
    view.showsOriginalUserSlot(mode, item, [], item.message.body, false);
  assert.equal(visible(), false);
  assert.ok(reads > 0, 'first render must subscribe to empty slot state before the probe replies');
  const slot = 'conversation.user.text.node';
  view.onUserNodeSeatSlotNames('other', [slot]);
  assert.equal(visible(), false);
  view.onUserNodeSeatSlotNames('s', [slot]);
  assert.equal(visible(), true);
  assert.equal(visible(preview), false);
  assert.equal(visible(live, 'user-text'), false);
  const clicks = [];
  view.onOriginalUserSlot = (...args) => clicks.push(args);
  view.openOriginalUserSlot('user-text-node', first.row.item, false);
  assert.deepEqual(clicks, [['s', 'user-text-node', 'msg-42', 3, 7]]);
  view.resetUserNodeSlots();
  view.openOriginalUserSlot('user-text-node', live, false);
  assert.equal(clicks.length, 1, 'withdrawn slots must ignore stale clicks');

  assert.equal(pane.split('this.userSlotLayoutId(originalUser, pendingInbox)').length - 1, 4,
    'images, references, plain bubbles and the whole content stack must all validate the layout id');
  for (const target of ["anchorId, 'images'", "item.id, 'bubble'", "anchorId, 'bubble'", "item.id, 'content'"]) {
    const check = 'this.userSlotProjected(' + target + ')';
    assert.ok(pane.includes('.visibility(' + check + ' ? Visibility.Hidden : Visibility.Visible)'),
      'hide exactly the projected native part without collapsing its layout');
    assert.ok(pane.includes('.hitTestBehavior(' + check + ' ? HitTestMode.None : HitTestMode.Default)'));
    assert.ok(pane.includes(".accessibilityLevel(" + check + " ? 'no-hide-descendants' : 'auto')"));
    assert.ok(pane.includes('this.userSlotAreaChanged(' + target + ')'));
  }
  assert.ok(pane.includes('desktopUserSlotImagesNodeId(anchorId)') && pane.includes('desktopUserSlotBubbleNodeId(anchorId)'));
  const anchorId = view.userSlotLayoutId(live, false);
  assert.equal(anchorId, 'ev-7');
  assert.equal(view.userSlotLayoutId(preview, false), '');
  assert.equal(view.userSlotLayoutId(live, true), '');
  view.embedded = true;
  assert.equal(view.userSlotLayoutId(live, false), '');
  assert.ok(workspace.includes('this.acceptUserSlotSize(shellSerial, session, mode, messageId, width, height);'));
  assert.ok(workspace.includes('userSlotProjection: this.pluginShellUserProjection'));
  assert.ok(pane.includes('@Prop userSlotProjection:'));
  view.embedded = false;
  view.userBubbleMaxWidth = () => 72;
  const shell = compile(slotActions.slice(slotActions.indexOf('export function desktopUserSlotBubbleNodeId'),
    slotActions.indexOf('@Component', slotActions.indexOf('export function desktopUserSlotImagesNodeId'))) +
    '\nclass Shell {\n' + projectionMethods(workspace, ['openOriginalUserSlot', 'userSlotAnchorId',
      'userSlotNodeIds', 'userSlotOverlayKind', 'readUserSlotRect', 'refreshUserSlotAnchor', 'sameUserSlotRect',
      'acceptUserSlotSize', 'closePluginShellOverlay', 'dismissOutsideUserSlot']) +
    '\n} new Shell()');
  let y = 80;
  const nodes = new Map();
  Object.assign(shell, {
    sessionId: 's', pluginShellTarget: '', workbenchSnapshot: () => view.snapshot, pluginShellAvailable: () => true,
    workbenchBounds: { globalPosition: { x: 10, y: 20 } }, sessionContentBounds: { globalPosition: { y: 30 }, height: 300 },
    getUIContext: () => ({ vp2px: vp => vp * 2, px2vp: px => px / 2,
      getComponentUtils: () => ({ getRectangleById: id => nodes.get(id) }) }),
    openPluginShellTarget(target, mode, session, _, id, kind) {
      assert.equal(id, 'msg-42');
      assert.equal(session, 's');
      this.pluginShellUserProjection = undefined;
      this.pluginShellSerial = 4;
      this.pluginShellSession = session;
      this.pluginShellTargetId = id;
      this.pluginShellTarget = target;
      this.pluginShellMode = mode;
      this.pluginShellTargetKind = kind;
    },
    clearOriginalFileMenu() {},
  });
  for (const override of [{ coldPaint: true }, { sessionId: 'other' }, { transcript: [live, live] },
    ...[{ turn: 4 }, { sequence: 9 }, { originalUserMessageId: 'other' }, { humanPrompt: false },
      { inheritedHistory: true }, { message: tail.message }].map(patch => ({ transcript: [{ ...live, ...patch }] }))]) {
    assert.equal(shell.userSlotAnchorId({ ...view.snapshot, ...override }, 'msg-42', 3, 7), '',
      'ambiguous, foreign or ineligible rows cannot supply a layout id');
  }
  shell.openOriginalUserSlot(...clicks[0]);
  assert.equal(shell.pluginShellTarget, '', 'no fallback overlay for a recycled cell');
  for (const mode of ['user-text-node', 'user-text', 'user-images', 'user-content']) {
    nodes.clear();
    y = 80;
    const prefix = mode === 'user-content' ? 'desktopUserSlotContent-' :
      mode === 'user-images' ? 'desktopUserSlotImages-' : 'desktopUserSlotBubble-';
    nodes.set(prefix + anchorId,
      { size: { width: 200, height: 60 }, windowOffset: { x: 40, get y() { return y; } } });
    shell.openOriginalUserSlot('s', mode, 'msg-42', 3, 7);
    assert.equal(shell.pluginShellUserAnchorId, 'ev-7', 'layout lookup must resolve the native event id');
    assert.deepEqual(JSON.parse(shell.pluginShellTarget), { messageId: 'msg-42', turn: 3, seq: 7 });
    assert.deepEqual({ ...shell.pluginShellUserRect }, { x: 10, y: 20, width: 100, height: 30 });
    y = 50;
    shell.refreshUserSlotAnchor();
    assert.deepEqual({ ...shell.pluginShellUserRect }, { x: 10, y: 10, width: 100, height: 25 });
    y = 80;
    shell.refreshUserSlotAnchor();
    const kind = mode.startsWith('user-text') ? 'bubble' : mode.slice('user-'.length);
    const projected = (id = anchorId, part = kind) => {
      view.userSlotProjection = shell.pluginShellUserProjection;
      return view.userSlotProjected(id, part);
    };
    assert.equal(projected(), false, 'a target alone must not hide the native bubble');
    for (const stale of [[3, 's', mode, 'msg-42'], [4, 'other', mode, 'msg-42'],
      [4, 's', 'user-before', 'msg-42'], [4, 's', mode, 'ev-7']]) {
      shell.acceptUserSlotSize(...stale, 84, 46);
      assert.equal(projected(), false, 'ignore a stale size callback ' + stale.join('/'));
    }
    shell.acceptUserSlotSize(4, 's', mode, 'msg-42', 84, 46);
    assert.equal(projected(), true, 'only a confirmed size may replace the targeted ' + kind);
    assert.equal(projected('ev-8'), false, 'a sibling message must remain native');
    for (const part of ['bubble', 'images', 'content']) {
      assert.equal(projected(anchorId, part), part === kind, 'keep unrelated native parts in ' + mode);
    }
    view.sessionId = 'other';
    assert.equal(projected(), false, 'a session change must restore the bubble');
    view.sessionId = 's';
    assert.deepEqual([view.userSlotProjection.width, view.userSlotProjection.height], [84, 46]);
    assert.equal(view.userSlotMinWidth(anchorId, kind), 72, 'width is capped by the native bubble limit');
    assert.equal(view.userSlotMinHeight(anchorId, kind), 46);
    shell.acceptUserSlotSize(3, 's', mode, 'msg-42', 0, 0);
    assert.equal(projected(), true, 'a stale withdrawal must not revoke the new projection');
    shell.acceptUserSlotSize(4, 's', mode, 'msg-42', 0, 0);
    assert.equal(projected(), false, 'zero size must restore the native row immediately');
    assert.equal(view.userSlotMinHeight(anchorId, kind), 0);
    shell.acceptUserSlotSize(4, 's', mode, 'msg-42', 84, 46);
    y = 50;
    shell.refreshUserSlotAnchor();
    assert.deepEqual({ ...shell.pluginShellUserRect }, { x: 26, y: 10, width: 84, height: 25 },
      'only the visible part of the right-aligned slot may take clicks');
    y = 900;
    shell.refreshUserSlotAnchor();
    assert.equal(shell.pluginShellTarget, '', 'offscreen anchors close the overlay');
    assert.equal(projected(), false, 'closing an offscreen projection restores the native row');
    y = 80;
    shell.openOriginalUserSlot('s', mode, 'msg-42', 3, 7);
    shell.acceptUserSlotSize(4, 's', mode, 'msg-42', 61, 24);
    assert.deepEqual({ ...shell.pluginShellUserRect }, { x: 49, y: 23, width: 61, height: 24 });
    shell.dismissOutsideUserSlot(59, 43);
    assert.equal(projected(), true, 'touch inside the measured plugin must reach it');
    shell.dismissOutsideUserSlot(58, 43);
    assert.equal(projected(), false, 'touch in the unused part of the bubble must dismiss the plugin');
  }
}

// Run the actual ArkTS snapshot branch, geometry gate, parent callback and per-row selectors together.
function checkNodeProjection(surface = nativeSurface, pane = conversationPane, process = processPane) {
  assert.ok(pane.includes('this.acceptNodeProjection(session, keys, geometry, heights, settled);') &&
    pane.includes('projectedNodeKeys: this.projectedNodeKeys') &&
    pane.includes('projectedNodeHeights: this.projectedNodeHeights'), 'projection callback and step props');
  for (const [src, test] of [[pane, 'this.commandProjected(item.command.id)'], [process, 'this.stepProjected(row)']]) {
    assert.ok(src.includes('.visibility(' + test + ' ? Visibility.Hidden : Visibility.Visible)'),
      'preserve native row layout when the projected content takes over');
    assert.ok(src.includes('.hitTestBehavior(' + test + ' ? HitTestMode.None : HitTestMode.Default)'));
    assert.ok(src.includes(".accessibilityLevel(" + test + " ? 'no-hide-descendants' : 'auto')"));
  }
  assert.ok(process.includes('.constraintSize({ minHeight: this.stepMinHeight(row) })'));
  assert.ok(pane.includes("minHeight: this.projectedNodeHeights.get(this.chatNodeKey('command', item.command.id)) ?? 0"));
  const compile = body => runInNewContext(stripTypeScriptTypes('class Lane {\n' + body + '\n} new Lane()'),
    { DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: 'node-lane', STATE_READY: 'ready' });
  const start = surface.lastIndexOf('if (this.nodeLaneMode()) {', surface.indexOf('const exactLaneSession:'));
  assert.ok(start >= 0, 'missing lane snapshot branch');
  const snapshotBody = methodBodyOf(surface.slice(start), 'if (this.nodeLaneMode()) {');
  const host = compile(projectionMethods(surface, ['nodeHitSessionExact', 'setNodeHitRects', 'refreshNodeHitRects'])
    + '\napply(snapshot) {' + snapshotBody + '}');
  const view = compile(projectionMethods(pane, ['chatNodeKey', 'commandProjected', 'resetNodeProjection',
    'acceptNodeProjection', 'shiftNodeLaneRects', 'publishNodeLaneRects', 'onNodeLaneSlots',
    'clearNodeLaneRects', 'nodeLaneAvailable', 'resetNodeLaneSlots', 'recordNodeLaneStepRect',
    'writeNodeLaneRect', 'queueNodeLanePublish', 'projectedNodeRegions', 'isNodeProjectionCurrent'])
    + '\n' + projectionMethods(process, ['stepProjected', 'stepMinHeight']));
  // Run the actual GenericStep click handler as a last line of defence if a Web tap
  // also reaches the underlying native button. Both ordinary and question rows matter.
  const step = methodBodyOf(process, 'private GenericStep(row: DesktopToolStep) {');
  const clickBody = methodBodyOf(step.slice(step.indexOf("key('desktopProcessStep-'")), '.onClick((): void => {');
  assert.ok(clickBody.length > 0, 'native tool click handler must stay extractable');
  const click = runInNewContext(stripTypeScriptTypes('(function(row) {' + clickBody + '})'));
  const inspected = [];
  view.inspect = id => inspected.push(id);
  view.onInspect = id => inspected.push(id);
  const cmd = { key: '7:commandx', x: 5, y: 12, width: 200, height: 30 };
  const tool = { ...cmd, key: '9:tool-callx', y: 90 };
  Object.assign(view, {
    sessionId: 's', snapshot: { sessionId: 's' }, nodeSeatSession: 's',
    nodePaneMeasured: true, nodePaneX: 7, nodePaneY: 22, nodeLayoutRevision: 0, projectedNodeGeometry: '',
    nodeSeatRects: new Map([cmd, tool].map(row => [row.key, { ...row }])), outlineHeight: 400,
    projectedNodeKeys: [], projectedNodeHeights: new Map(), nodeCommandEnabled: false, nodeToolEnabled: false,
    userNodeProbeAvailable: () => true, showsNewSessionHero: () => false,
  });
  assert.match(pane, /@Watch\('resetNodeProjection'\)\s+(?:private )?nodeGeometryJson:/);
  let geometry = '';
  Object.defineProperty(view, 'nodeGeometryJson', {
    get: () => geometry,
    set(value) { geometry = value; view.resetNodeProjection(); },
  });
  view.onNodeLaneSlots('s', ['conversation.chat.commandview', 'tool.call.images']);
  const initial = geometry;
  const reports = [];
  Object.assign(host, {
    sessionId: 's', nodeGeometry: geometry, nodeGeometryPushed: geometry, nodeGeometryPushedVersion: 'lane-1',
    nodeRects: JSON.parse(geometry).rects, nodeHitRects: [], nodeAnchors: [],
    nodeProjectionPending: false, nodeProjectionHeights: [],
    nodeLaneMode: () => true, pushNodeGeometry() {},
    isNodeProjectionCurrent: (...args) => view.isNodeProjectionCurrent(...args),
    onNodeProjection(...args) { reports.push(args); view.acceptNodeProjection(...args); },
  });
  const apply = (overrides = {}) => host.apply({
    sessionId: 's', ready: true, nodeAnchorSessionId: 's', nodeGeometryVersion: 'lane-1',
    seatSlotNames: [{ kind: 'command-view' }, { kind: 'tool-node' }],
    nodeAnchors: [cmd, { ...tool, contentHeight: 76 }], ...overrides,
  });
  const verify = (command, step, label) => {
    assert.equal(view.commandProjected('x'), command, label + ' command');
    assert.equal(view.stepProjected({ id: 'x' }), step, label + ' tool');
    assert.equal(view.commandProjected('xx') || view.stepProjected({ id: 'xx' }), false, label + ' sibling');
    assert.deepEqual(Array.from(host.nodeHitRects, r => r.key),
      [command && cmd.key, step && tool.key].filter(Boolean), label + ' hit regions');
  };
  apply();
  verify(true, true, 'confirmed');
  assert.equal(view.stepMinHeight({ id: 'x' }), 76);
  assert.equal(view.stepMinHeight({ id: 'xx' }), 0);
  assert.equal(host.nodeHitRects[1].height, 30, 'contentHeight must never replace the host hit rectangle');
  assert.deepEqual(Array.from(reports.at(-1)[3]), [0, 76], 'missing contentHeight defaults to zero');
  apply();
  assert.equal(reports.length, 1, 'unchanged projection must not refresh the native list');
  apply({ nodeAnchors: [{ ...tool, contentHeight: 999 }, { ...cmd, contentHeight: 42.5 }] });
  assert.deepEqual(Array.from(reports.at(-1)[3]), [43, 720], 'height-only updates follow key order and bounds');
  host.setNodeHitRects([], false);
  verify(false, false, 'pending geometry');
  assert.equal(view.stepMinHeight({ id: 'x' }), 720, 'a pending resize must not collapse the measured row');
  apply({ nodeAnchors: [cmd] });
  verify(true, false, 'missing tool owner');
  apply({ seatSlotNames: [{ kind: 'tool-node' }] });
  verify(false, true, 'unregistered command family');
  for (const field of ['x', 'y', 'width', 'height']) {
    apply({ nodeAnchors: [{ ...cmd, [field]: cmd[field] + 1, contentHeight: cmd.height }, tool] });
    verify(false, true, 'displaced ' + field);
  }
  for (const bad of [{ sessionId: 'other' }, { nodeAnchorSessionId: 'other' },
    { nodeGeometryVersion: 'lane-0' }, { nodeGeometryVersion: '' }, { ready: false }, { nodeAnchors: [] }]) {
    apply();
    apply(bad);
    verify(false, false, 'revoke ' + JSON.stringify(bad));
  }
  apply();
  view.shiftNodeLaneRects(50);
  assert.deepEqual(Array.from(view.projectedNodeKeys), [], 'scroll must immediately restore native rows');
  view.acceptNodeProjection(...reports.at(-1));
  assert.deepEqual(Array.from(view.projectedNodeKeys), [], 'late old geometry must not hide a row');
  host.nodeGeometry = geometry;
  host.nodeRects = JSON.parse(geometry).rects;
  assert.deepEqual(host.nodeRects.map(row => row.key), [tool.key], 'scrolled-off command must be pruned');
  const moved = { ...host.nodeRects[0], contentHeight: 76 };
  apply({ nodeAnchors: [moved] });
  verify(false, false, 'geometry not yet pushed');
  host.nodeGeometryPushed = geometry;
  host.nodeGeometryPushedVersion = 'lane-2';
  apply({ nodeAnchors: [moved] });
  verify(false, false, 'old version on new geometry');
  apply({ nodeAnchors: [moved], nodeGeometryVersion: 'lane-2' });
  verify(false, true, 'fresh tool projection');
  apply({ nodeAnchors: [], nodeGeometryVersion: 'lane-2' });
  verify(false, false, 'confirmed withdrawal');
  assert.equal(view.stepMinHeight({ id: 'x' }), 0, 'withdrawal releases the reserved height');
  view.acceptNodeProjection('other', [tool.key], geometry, [76], true);
  assert.equal(view.stepProjected({ id: 'x' }), false, 'foreign callback');
  view.acceptNodeProjection('s', [cmd.key, '9:tool-callremoved'], geometry, [40, 80], true);
  assert.equal(view.projectedNodeKeys.length, 0, 'unmounted and scrolled-off rows stay native');
  view.snapshot.sessionId = 'other';
  view.acceptNodeProjection('s', [tool.key], geometry, [76], true);
  assert.equal(view.stepProjected({ id: 'x' }), false, 'session switch in flight');
  view.clearNodeLaneRects();
  view.acceptNodeProjection('s', [cmd.key], initial, [80], true);
  assert.equal(view.commandProjected('x'), false, 'late projection after teardown');

  view.snapshot.sessionId = 's';
  view.nodeSeatSession = 's';
  view.onNodeLaneSlots('s', []);
  // An intermediate onDidScroll shift can be corrected by onAreaChange before the child
  // sees a prop update. Identical coordinates still need a fresh layout identity.
  view.onNodeLaneSlots('s', ['tool.call.images']);
  const measureStep = () => {
    view.recordNodeLaneStepRect('x', tool.x + view.nodePaneX, tool.y + view.nodePaneY, tool.width, tool.height);
    if (view.nodePublishPending) view.publishNodeLaneRects();
  };
  let serial = 2;
  const deliverGeometry = () => {
    if (host.nodeGeometry === geometry) return;
    host.nodeGeometry = host.nodeGeometryPushed = geometry;
    host.nodeRects = JSON.parse(geometry).rects;
    host.nodeGeometryPushedVersion = 'lane-' + (++serial);
    host.setNodeHitRects([], false);
  };
  const pollTool = () => apply({ nodeGeometryVersion: host.nodeGeometryPushedVersion,
    nodeAnchors: [{ ...tool, contentHeight: 76 }] });
  measureStep();
  deliverGeometry();
  pollTool();
  verify(false, true, 'initial tool-only projection');
  for (const delta of [-5, 5]) {
    view.shiftNodeLaneRects(delta);
    assert.notEqual(geometry, host.nodeGeometry, 'scroll must publish an intermediate position');
    measureStep();
    assert.deepEqual(JSON.parse(geometry).rects, host.nodeRects, 'layout returns to the original coordinates');
    assert.notEqual(geometry, host.nodeGeometry, 'coalesced scroll must still invalidate the old projection');
    pollTool();
    verify(false, false, 'old Web hits must be withdrawn when the parent rejects them');
    deliverGeometry();
    pollTool();
    verify(false, true, 'settled tool must not double-paint after a coalesced scroll');
    inspected.length = 0;
    click.call(view, { id: 'x' });
    click.call(view, { id: 'x', questionExit: {} });
    assert.deepEqual(inspected, [], 'projected tool click must never expand the underlying native step');
    click.call(view, { id: 'xx' });
    assert.deepEqual(inspected, ['xx'], 'unprojected siblings remain interactive');
    const { x, y, width, height } = tool;
    assert.deepEqual(Array.from(view.projectedNodeRegions(), r => ({ ...r })), [{ x, y, width, height }]);
    const stable = geometry;
    measureStep();
    assert.equal(geometry, stable, 'unchanged area must not mint another layout revision');
    view.resetNodeProjection();
    assert.equal(view.stepProjected({ id: 'x' }), true, 'a delayed watcher must not clear confirmed geometry');
    view.projectedNodeKeys = [];
    pollTool();
    verify(false, true, 'unchanged Web hits must restore lost native projection state');
  }
  view.recordNodeLaneStepRect('x', 0, 0, 0, 0);
  pollTool();
  assert.equal(host.nodeHitRects.length, 0, 'a detached step must immediately release Web hits');
  view.publishNodeLaneRects();
  assert.equal(geometry, '');
  assert.equal(view.stepProjected({ id: 'x' }), false, 'recycled step must return to native');
  inspected.length = 0;
  click.call(view, { id: 'x' });
  assert.deepEqual(inspected, ['x'], 'a released tool must accept native clicks again');
}

function checkNativeLaneRegistration(paneSource, nativeSource) {
  const methods = [
    'nodeLaneAvailable(): boolean', 'resetNodeLaneSlots(): void',
    'onNodeLaneSlots(session: string, names: string[]): void',
    'publishNodeLaneRects(): void', 'shiftNodeLaneRects(offset: number): void',
  ].map(signature => signature + ' {' + methodBodyOf(paneSource, 'private ' + signature + ' {') + '}');
  const Lane = runInNewContext(stripTypeScriptTypes('class Lane {\n' + methods.join('\n') + '\n} Lane'),
    { DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: 'node-lane' });
  const rows = ['7:commandc', '9:tool-callt'].map(key => [key, { key, x: 0, y: 25, width: 100, height: 16 }]);
  const pane = Object.assign(new Lane(), {
    sessionId: 's', nodeSeatSession: 's', nodeSeatRects: new Map(rows), nodeGeometryJson: '', nodeLayoutRevision: 0,
    nodeCommandEnabled: false, nodeToolEnabled: false, outlineHeight: 400,
    userNodeProbeAvailable: () => true, showsNewSessionHero: () => false,
  });
  pane.onNodeLaneSlots('other', ['tool.call.images']);
  assert.equal(pane.nodeLaneAvailable(), false, 'foreign registration must not mount a lane');
  pane.onNodeLaneSlots('s', ['conversation.user.text']);
  assert.equal(pane.nodeLaneAvailable(), false, 'no full page for unrelated registrations');
  pane.shiftNodeLaneRects(5);
  pane.shiftNodeLaneRects(5);
  for (const slot of ['conversation.chat.commandview', 'tool.call.images', 'tool.call.toolview', 'tool.view.cordis']) {
    pane.onNodeLaneSlots('s', [slot]);
    assert.equal(pane.nodeLaneAvailable(), true, 'late registration must restore the lane');
    const rects = JSON.parse(pane.nodeGeometryJson).rects;
    assert.deepEqual(rects.map(rect => rect.key), [slot.startsWith('tool.') ? rows[1][0] : rows[0][0]],
      'only the registered family may receive measured rows');
    assert.equal(rects[0].y, 15, 'successive scroll deltas must both be applied');
    pane.onNodeLaneSlots('s', []);
    assert.equal(pane.nodeLaneAvailable(), false, 'withdrawal must unmount the lane');
    assert.equal(pane.nodeGeometryJson, '', 'withdrawal must clear exported geometry');
  }
  pane.onNodeLaneSlots('s', ['tool.call.images']);
  pane.resetNodeLaneSlots();
  assert.equal(pane.nodeLaneAvailable(), false, 'epoch changes must suspend the lane');
  assert.equal(pane.nodeGeometryJson, '');
  assert.equal(nativeSource.split('this.nodeLaneMode() ? this.nodeLaneContainerHitMode() :').length - 1, 2,
    'both outer lane containers must release the native hover target');
  assert.ok(methodBodyOf(nativeSource, 'private nodeLaneContainerHitMode(): HitTestMode {')
    .includes('this.bodyReady && this.nodeHitRects.length > 0 ? HitTestMode.Transparent : HitTestMode.None;'),
    'empty lane containers must opt out of hit testing');
  const restart = methodBodyOf(nativeSource, 'private restart(): void {');
  assert.ok(restart.includes("this.seatSlotNamesReported = '';"), 'a new document must republish unchanged names');
  assert.ok(nativeSource.includes("  'tool.view.cordis',"), 'native parser must accept the Cordis child slot');
  assert.ok(nativeSource.includes("command && anchor.key.startsWith('7:command')") &&
    nativeSource.includes("tool && anchor.key.startsWith('9:tool-call')"),
    'native hit testing must recheck the registered family');
}

function attachLaneContribution(node, slot, module = 'third-party-qa') {
  const wrapper = {
    childElementCount: 1, textContent: '', module, slot, owner: node,
    closest: selector => selector === '[data-chat-node-key]' ? wrapper.owner : null,
    getAttribute: name => name === 'data-slot' ? wrapper.slot : name === 'data-plugin' ? wrapper.module : null,
  };
  node.querySelectorAll = selector => selector === '[data-slot][data-plugin]' ? [wrapper] : [];
  return wrapper;
}

function bootNodeLane(source) {
  const laneRootRef = {};
  const seat = (kind, key) => {
    const attrs = { 'data-chat-node-key': key, 'data-chat-flow-kind': kind };
    const style = new Map();
    return {
      attrs,
      closest: (selector) => selector === '[data-conversation-content]' ? laneRootRef.root : null,
      style: {
        setProperty: (name, value) => {
          if (name === 'inset') { style.set('left', value); style.set('top', value); }
          style.set(name, value);
        },
        removeProperty: (name) => { style.delete(name); },
        get: (name) => style.get(name) ?? null,
      },
      getAttribute: (name) => (name in attrs ? attrs[name] : null),
      setAttribute: (name, value) => { attrs[name] = String(value); },
      removeAttribute: (name) => { delete attrs[name]; },
    };
  };
  // 核心节点 key：命令 `7:command<id>`、工具 `9:tool-call<callId>`（`${kind.length}:${kind}${id}`）。
  const commandSeat = seat('command', '7:commandc1');
  const toolSeat = seat('tool-call', '9:tool-callt1');
  const collisionSeat = seat('command', '7:commandc2');
  // 同尾但**没有**核心前缀的旧 key：严格匹配下必须永远不命中。
  const tailSeat = seat('command', 'c9');
  const commandWrapper = attachLaneContribution(commandSeat, 'conversation.chat.commandview');
  attachLaneContribution(toolSeat, 'tool.call.toolview');
  attachLaneContribution(collisionSeat, 'conversation.chat.commandview');
  const seats = [commandSeat, toolSeat, collisionSeat, tailSeat];
  const laneQuery = (selector) => {
    const match = /^\[data-chat-flow-kind="([^"]+)"\](.*)$/.exec(selector);
    if (match === null) return [];
    const needsGeometry = match[2].includes('[data-dshm-native-seat-geometry]');
    return seats.filter((entry) => entry.attrs['data-chat-flow-kind'] === match[1] &&
      (!needsGeometry || entry.attrs['data-dshm-native-seat-geometry'] !== undefined));
  };
  const activeSlots = new Set(['conversation.chat.commandview', 'tool.call.toolview']);
  const state = boot(source, 'node-lane', {
    conversationRootRef: laneRootRef,
    ctx: {
      slots: {
        // 真实台账条目必须带外部 owner；`[{}]` 只表示“有条目”但无来源，按门禁不得算注册。
        entriesOfSlot: (name) => (activeSlots.has(name)
          ? [{ module: 'third-party-qa', options: {} }] : []),
        entries: (name) => (activeSlots.has(name)
          ? [{ module: 'third-party-qa', options: {} }] : []),
        subscribe: () => () => {},
      },
    },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1,
      clearTimeout: () => {},
      innerHeight: 800,
    },
    querySelectorAll: laneQuery,
  });
  return { state, laneRootRef, laneQuery, commandSeat, toolSeat, collisionSeat, tailSeat, activeSlots, commandWrapper };
}

// Execute the generated ArkWeb push against the real client. Defer only delivery:
// the DOM has already moved when the host receives a late acknowledgement.
async function checkImmediateLane(source = original, surface = nativeSurface) {
  const bounds = Object.fromEntries(Array.from(surface.matchAll(/const ([A-Z_]+): number = (\d+);/g),
    match => [match[1], Number(match[2])]));
  const Host = runInNewContext(stripTypeScriptTypes('class Host {\n' + projectionMethods(surface, [
    'nodeLaneMode', 'nodeGeometryChanged', 'pushNodeGeometry', 'nodeGeometryScript', 'sendNodeGeometry',
    'current', 'consume', 'nodeHitSessionExact', 'refreshNodeHitRects', 'setNodeHitRects', 'poll',
    'nodeLaneContainerHitMode', 'webHitTest', 'overlayResponseRegion',
  ]) + '\n} Host'), {
    ...modeConstants, ...bounds, ...nodeSnapshotParsers(surface, bounds),
    desktopNativePluginSurfaceMode: mode => mode, STATE_READY: 'ready', STATE_LOADING: 'loading',
    HitTestMode: { Default: 'default', None: 'none', Transparent: 'transparent' },
  });
  const { state, activeSlots, commandSeat } = bootNodeLane(source);
  const mode = 'node-lane';
  const origin = 'https://client.example';
  const url = origin + '/lane';
  const rect = y => ({ key: '7:commandc1', x: 10, y, width: 100, height: 30 });
  const payload = y => ({ sessionId: 's', mode, rects: y === null ? [] : [rect(y)] });
  const receipt = state.api.setNodeGeometryAndSnapshot;
  assert.equal(typeof receipt, 'function', 'a node lane must return immediate geometry receipts');
  for (const version of [undefined, '', 'v'.repeat(65)]) {
    assert.equal(receipt(payload(20), version), null, 'invalid receipt version');
  }
  for (const bad of [{ sessionId: 'other' }, { mode: 'tool-node' }]) {
    assert.equal(receipt({ ...payload(20), ...bad }, 'lane-1'), null, 'foreign receipt payload');
  }
  const cleared = receipt(payload(null), 'lane-clear');
  assert.equal(cleared.nodeGeometryVersion, 'lane-clear');
  assert.equal(cleared.nodeAnchorSessionId, 's');
  assert.equal(cleared.nodeAnchors.length, 0);

  const jobs = [];
  const projections = [];
  let documentUrl = url;
  const host = Object.assign(new Host(), {
    mode, origin, sessionId: 's', alive: true, hostVisible: true, readyDoc: true, bodyReady: false,
    busy: false, revision: 5, documentEpoch: 2, nodeGeometrySerial: 0, nodeGeometryInFlight: '',
    nodeGeometryQueued: false, nodeGeometryPushed: '', nodeGeometryPushedVersion: '', nodeHitRects: [],
    nodeAnchorVersion: '', nodeAnchorSession: '', nodeAnchors: [], nodeProjectionPending: false,
    nodeProjectionHeights: [], acceptDocument: value => value === url,
    composerSeatRectsChanged() {}, publishChatBodySlots() {}, publishComposerSeats() {},
    shellSlotProbeMode: () => false, shellSlotMode: () => false, managerSlotMode: () => false,
    inputTriggerMode: () => false, inputOverlayMode: () => false, snapshotScript: () => 'slow-poll',
    onNodeProjection(session, keys) { projections.push(Array.from(keys)); },
    isNodeProjectionCurrent: (session, geometry, hits) =>
      session === host.sessionId && geometry === host.nodeGeometry &&
      JSON.stringify(projections.at(-1) ?? []) === JSON.stringify(hits.map(row => row.key)),
    controller: {
      getUrl: () => documentUrl,
      runJavaScript(script) {
        return new Promise((resolve, reject) => jobs.push({ script, resolve, reject }));
      },
    },
  });
  const move = y => {
    host.nodeGeometry = y === null ? '' : JSON.stringify(payload(y));
    host.nodeGeometryChanged();
  };
  const verify = (y, reason) => {
    const active = y !== null;
    assert.equal(host.webHitTest(), active ? 'default' : 'none', reason);
    assert.equal(host.nodeLaneContainerHitMode(), active ? 'transparent' : 'none', reason);
    assert.deepEqual(projections.at(-1) ?? [], active ? [rect(y).key] : [], reason);
    const area = host.overlayResponseRegion();
    if (active) assert.deepEqual(Array.from(area, r => ({ ...r })), [{ x: 10, y, width: 100, height: 30 }], reason);
    else assert.equal(area.width * area.height, 0, reason);
  };
  const take = () => {
    assert.equal(jobs.length, 1, 'one geometry push in flight, no extra poll or intermediate frame');
    return jobs.shift();
  };
  const run = (job, edit = result => result, href = url) => {
    const window = { location: { origin, href } };
    window.top = window;
    window.__DSHM_NATIVE_PLUGIN_SURFACE__ = { ...state.api,
      setNodeGeometryAndSnapshot: (geometry, version) => edit(receipt(geometry, version)) };
    return runInNewContext(job.script, { window, globalThis: window }, { timeout: 1000 });
  };
  const flush = () => new Promise(resolve => setImmediate(resolve));
  move(20);
  const initial = take();
  assert.equal(run(initial, value => value, url + '/other'), '', 'wrong document URL must not run the page update');
  assert.equal(commandSeat.style.get('top'), null);
  const result = run(initial);
  const report = JSON.parse(result);
  assert.equal(report.nodeGeometryVersion, host.nodeGeometryPushedVersion);
  assert.equal(report.nodeAnchorSessionId, 's');
  assert.deepEqual(report.nodeAnchors, [rect(20)], 'receipt must describe a real DOM anchor');
  assert.ok(report.seatSlotNames.some(slot => slot.kind === 'command-view' &&
    slot.name === 'conversation.chat.commandview'), 'receipt must include the registered command family');
  const pendingPoll = host.poll();
  assert.equal(jobs.length, 0, 'poll must not race an in-flight geometry push');
  await pendingPoll;
  assert.equal(commandSeat.style.get('top'), '20px');
  verify(null, 'no hits before the first receipt');
  initial.resolve(result);
  await flush();
  verify(20, 'the first receipt must activate its row without waiting for a poll');

  const poll = host.poll();
  const stalePoll = take();
  assert.equal(stalePoll.script, 'slow-poll');
  move(30);
  const moving = take();
  const late = run(moving);
  verify(null, 'scroll must immediately revoke old hits');
  move(40);
  move(50);
  assert.equal(jobs.length, 0, 'intermediate scroll updates must coalesce');
  const mark = projections.length;
  moving.resolve(late);
  await flush();
  assert.equal(projections.slice(mark).some(keys => keys.length), false, 'late geometry must never flash');
  verify(null, 'old receipt while latest geometry is pending');
  const latest = take();
  const current = run(latest);
  assert.equal(commandSeat.style.get('top'), '50px', 'only the newest geometry should be resent');
  latest.resolve(JSON.stringify(current));
  await flush();
  verify(50, 'latest quoted receipt');
  stalePoll.resolve(result);
  await poll;
  verify(50, 'out-of-order poll must not revoke the current projection');
  const interrupted = host.poll();
  const delayedFailure = take();
  move(55);
  const next = take();
  next.resolve(run(next));
  await flush();
  verify(55, 'another scroll receipt');
  delayedFailure.reject(new Error('old page failed'));
  await interrupted;
  verify(55, 'a stale failed poll must not release the new projection');
  move(null);
  verify(null, 'empty geometry immediately releases the row');
  const clear = take();
  clear.resolve(run(clear));
  await flush();
  verify(null, 'confirmed empty geometry');

  let y = 60;
  for (const [reason, edit] of [
    ['wrong version', r => ({ ...r, nodeGeometryVersion: 'lane-0' })],
    ['empty version', r => ({ ...r, nodeGeometryVersion: '' })],
    ['wrong mode', r => ({ ...r, mode: 'tool-node' })],
    ['wrong session', r => ({ ...r, sessionId: 'other' })],
    ['foreign owner', r => ({ ...r, nodeAnchorSessionId: 'other' })],
    ['unregistered', r => ({ ...r, seatSlotNames: [] })],
    ['page error', r => ({ ...r, error: 'assistant-actions-history-failed' })],
    ['missing anchors', r => ({ ...r, nodeAnchors: [] })],
    ['misaligned', r => ({ ...r, nodeAnchors: [{ ...rect(y), x: 42 }] })],
    ['wrong key', r => ({ ...r, nodeAnchors: [{ ...rect(y), key: '7:commandc2' }] })],
    ['too many anchors', r => ({ ...r, nodeAnchors: Array(33).fill(rect(y)) })],
    ['no receipt', () => null],
  ]) {
    move(++y);
    const request = take();
    request.resolve(run(request, edit));
    await flush();
    verify(null, reason);
  }
  move(++y);
  const navigated = take();
  const pending = run(navigated);
  documentUrl = url + '/other';
  navigated.resolve(pending);
  await flush();
  verify(null, 'a changed document URL invalidates an otherwise current receipt');
  documentUrl = url;
  move(++y);
  take().reject(new Error('ArkWeb navigation'));
  await flush();
  verify(null, 'failed page execution must preserve native fallback');
  activeSlots.clear();
  move(++y);
  const unregistered = take();
  unregistered.resolve(run(unregistered));
  await flush();
  verify(null, 'withdrawal of all registered owners');
  activeSlots.add('conversation.chat.commandview');
  move(++y);
  const recovered = take();
  recovered.resolve(run(recovered));
  await flush();
  verify(y, 'fresh receipt after recovery');
  move(++y);
  const abandoned = take();
  const oldSession = run(abandoned);
  host.sessionId = 'other';
  host.documentEpoch++;
  abandoned.resolve(oldSession);
  await flush();
  verify(null, 'late acknowledgement after a session change');
  for (const stop of state.cleanups) stop();
  assert.equal(receipt(payload(20), 'lane-after-dispose'), null, 'a disposed lane must reject pushes');
}

function checkNodeLaneSurface(source, nativeSource = nativeSurface, paneSource = conversationPane,
  processSource = processPane) {
  // ── 1. 页面源码锚点 ────────────────────────────────────────────────────
  for (const token of ["const MODE_NODE_LANE = 'node-lane';", 'const SEAT_GEOMETRY_GLOBAL = ',
    'const SEAT_GEOMETRY_ATTR = ', 'const NODE_LANE_KINDS = ', 'function nodeLaneRegistered(',
    'function applySeatGeometry(', 'function readSeatGeometry(',
    'function syncNodeLaneSeats(', 'function scanNodeLaneSeats(']) {
    assert.ok(source.includes(token), `wave6 node lane must keep ${token.trim()}`);
  }
  // 核心 key 是 `${kind.length}:${kind}${id}`；末段 / 前缀变体会让同尾节点在不同会话 / 不同 kind 间串目标。
  assert.ok(!source.includes('canonicalSeatKey'),
    'wave7 must remove last-segment / prefix key canonicalisation');
  assert.ok(source.includes('rects.set(row.key, { x, y, width, height });'),
    'seat geometry must be keyed by the exact core node key');
  const cssStart = source.indexOf('function nodeFamilySurfaceCss(mode) {');
  const cssEnd = source.indexOf('function readAssistantActionsAttrText(', cssStart);
  assert.ok(cssStart >= 0 && cssEnd > cssStart, 'the node-family css must stay extractable');
  const css = source.slice(cssStart, cssEnd);
  assert.ok(!css.includes('top:8px'), 'the node-family css must not fall back to a fixed top card');
  assert.ok(!css.includes('left:50%'), 'the node-family css must not centre seats in the pane');
  assert.ok(css.includes('SEAT_GEOMETRY_ATTR'),
    'the node-family css must key visibility off the native geometry attribute');
  assert.ok(css.includes(']){display:none!important}'),
    'a seat without native geometry must stay hidden');

  // ── 2. 页面运行期：双匹配 / 清除 / 末段 key ────────────────────────────
  const { state, laneRootRef, laneQuery, commandSeat, toolSeat, collisionSeat, tailSeat, activeSlots, commandWrapper } = bootNodeLane(source);
  assert.equal(state.api.mode, 'node-lane', 'the lane document must report its own mode');
  let snapshot = state.api.snapshot();
  assert.equal(snapshot.ready, true, 'a registered lane with seats must be ready');
  assert.equal(snapshot.seatAnchored, 0, 'no native geometry means no anchored seat yet');

  // 会话 + key + 版本三重匹配：命中 c1，其余 seat 不得带上几何。
  // 版本号取宿主真实格式（`lane-<序号>`），页面把它应用过的那个原样回报。
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane',
    rects: [{ key: '7:commandc1', x: 10, y: 20, width: 100, height: 30 }] }, 'lane-1'), true,
  'matching session + exact core key + host version must be accepted');
  assert.equal(commandSeat.style.get('left'), '10px', 'the matched seat must be fixed at its measured x');
  assert.equal(commandSeat.style.get('top'), '20px', 'the matched seat must be fixed at its measured y');
  assert.equal(commandSeat.style.get('width'), '100px', 'the matched seat must take its measured width');
  assert.equal(commandSeat.attrs['data-dshm-native-seat-geometry'], '1');
  assert.equal(toolSeat.style.get('left'), null, 'a seat without a rect must stay unpositioned');
  assert.equal(toolSeat.attrs['data-dshm-native-seat-geometry'], undefined);
  assert.equal(tailSeat.style.get('left'), null, 'a legacy tail key must never match an exact core key');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.seatAnchored, 1);
  assert.equal(snapshot.nodeGeometryVersion, 'lane-1',
    'the lane snapshot must echo the applied host version');
  assert.equal(snapshot.nodeAnchorSessionId, 's', 'the lane anchor ledger must belong to the exact session');
  assert.equal(JSON.stringify(snapshot.nodeAnchors),
    JSON.stringify([{ key: '7:commandc1', x: 10, y: 20, width: 100, height: 30 }]),
    'the seatAnchors snapshot must carry only the exact key that really got positioned');

  // 会话不符 / 形态不符 / 空版本 ⇒ 整份拒绝，不能把别的会话的矩形套到当前正文上。
  assert.equal(state.api.setNodeGeometry({ sessionId: 'other', mode: 'node-lane',
    rects: [{ key: '9:tool-callt1', x: 1, y: 1, width: 10, height: 10 }] }, 'lane-2'), false,
  'a foreign session must be rejected');
  assert.equal(toolSeat.style.get('left'), null, 'a rejected payload must not move any seat');
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'command-view',
    rects: [{ key: '9:tool-callt1', x: 1, y: 1, width: 10, height: 10 }] }, 'lane-2'), false,
  'a payload for another mode must be rejected');
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane',
    rects: [{ key: '9:tool-callt1', x: 1, y: 1, width: 10, height: 10 }] }), false,
  'a version-less payload must be rejected');
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane',
    rects: [{ key: '9:tool-callt1', x: 1, y: 1, width: 10, height: 10 }] }, ''), false,
  'an empty version must be rejected');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.nodeGeometryVersion, 'lane-1',
    'a rejected payload must leave the applied version untouched');
  assert.equal(snapshot.seatAnchored, 1, 'a rejected payload must leave the previous anchor in place');

  // 末段 / 前缀变体必须被判作「没有可对齐的节点」：整份载荷有效，但没有任何 seat 命中。
  // 错位（key 对不上本拍 seat）的矩形既不能移动旧 seat，也不能留在 seatAnchors 里。
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane',
    rects: [{ key: 'command:s:c9', x: 5, y: 6, width: 40, height: 24 }] }, 'lane-3'), true,
  'a structurally valid payload with a non-core key must not fail the whole lane');
  assert.equal(tailSeat.style.get('left'), null, 'a legacy tail key must not match the exact core key');
  assert.equal(commandSeat.style.get('left'), null, 'a fuzzy payload must withdraw every prior exact anchor');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.seatAnchored, 0, 'no seat may match a last-segment / prefix key variant');
  assert.equal(JSON.stringify(snapshot.nodeAnchors), JSON.stringify([]),
    'a misplaced rect must never survive into the seatAnchors snapshot');

  // 坐标碰撞：三条 seat 处在同一矩形，仍按**各自 key** 独立定位；同尾无前缀的 seat 不沾光。
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [
    { key: '7:commandc1', x: 10, y: 20, width: 100, height: 30 },
    { key: '9:tool-callt1', x: 10, y: 20, width: 100, height: 30 },
    { key: '7:commandc2', x: 10, y: 20, width: 100, height: 30 }
  ] }, 'lane-4'), true, 'colliding coordinates must still be routed by exact node key');
  for (const matched of [commandSeat, toolSeat, collisionSeat]) {
    assert.equal(matched.style.get('left'), '10px', 'same coordinates must not cross-talk between node keys');
    assert.equal(matched.style.get('top'), '20px', 'same coordinates must not cross-talk between node keys');
    assert.equal(matched.attrs['data-dshm-native-seat-geometry'], '1');
  }
  assert.equal(tailSeat.style.get('left'), null, 'a same-tail seat without the exact key must stay unpositioned');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.seatAnchored, 3);
  assert.equal(snapshot.nodeGeometryVersion, 'lane-4', 'the collision payload version must be echoed');
  assert.equal(snapshot.nodeAnchors.length, 3,
    'all three colliding rects must be reported under their own exact keys');
  assert.equal(new Set(snapshot.nodeAnchors.map((anchor) => anchor.key)).size, 3,
    'the anchored snapshot must keep every node key distinct');

  // 同族另一行保留，只有真实渲染且归属正确的行可接管原生交互。
  const anchoredKeys = () => Array.from(state.api.snapshot().nodeAnchors, item => item.key).sort();
  activeSlots.delete('tool.call.toolview');
  assert.deepEqual(anchoredKeys(), ['7:commandc1', '7:commandc2'], 'command-only must leave tool rows native');
  activeSlots.add('tool.call.toolview');
  activeSlots.delete('conversation.chat.commandview');
  assert.deepEqual(anchoredKeys(), ['9:tool-callt1'], 'tool-only must leave command rows native');
  activeSlots.add('conversation.chat.commandview');
  for (const [field, bad] of [['childElementCount', 0], ['owner', collisionSeat], ['module', 'another-plugin'],
    ['slot', 'tool.call.toolview']]) {
    const saved = commandWrapper[field];
    commandWrapper[field] = bad;
    assert.deepEqual(anchoredKeys(), ['7:commandc2', '9:tool-callt1'], 'invalid wrapper must release exactly its row: ' + field);
    assert.equal(commandSeat.style.get('left'), null, 'revoked row must not retain fixed geometry');
    commandWrapper[field] = saved;
    assert.equal(anchoredKeys().length, 3, 'restored content must re-anchor without a scroll');
  }

  // 回收：少一条矩形（滚出屏 / 行复用 / 折叠收起到别处）⇒ 那条 seat 立刻失去 inline 几何。
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane',
    rects: [{ key: '7:commandc1', x: 10, y: 20, width: 100, height: 30 }] }, 'lane-5'), true,
  'a pruned payload must be accepted');
  assert.equal(commandSeat.style.get('left'), '10px', 'the retained row keeps its anchor');
  assert.equal(toolSeat.style.get('left'), null, 'a recycled / scrolled-out tool row must lose its anchor');
  assert.equal(toolSeat.attrs['data-dshm-native-seat-geometry'], undefined);
  assert.equal(collisionSeat.style.get('left'), null, 'a removed row must lose its anchor');
  snapshot = state.api.snapshot();
  assert.equal(snapshot.seatAnchored, 1);
  assert.equal(JSON.stringify(snapshot.nodeAnchors.map((anchor) => anchor.key)),
    JSON.stringify(['7:commandc1']), 'a pruned payload must drop the recycled keys from seatAnchors');

  // 空几何 ⇒ 全部收回（滚动出屏 / 复用 / 未注册的中性结论），版本仍要跟到最新一拍。
  assert.equal(state.api.setNodeGeometry({ sessionId: 's', mode: 'node-lane', rects: [] }, 'lane-6'), true);
  assert.equal(commandSeat.style.get('left'), null, 'an empty payload must withdraw every anchor');
  assert.equal(commandSeat.attrs['data-dshm-native-seat-geometry'], undefined);
  snapshot = state.api.snapshot();
  assert.equal(snapshot.seatAnchored, 0);
  // 空载荷同样连版本一起收回：宿主没有可比版本 ⇒ 命中区必关，不会留下旧矩形的半开状态。
  assert.equal(snapshot.nodeGeometryVersion, '',
    'an empty payload must withdraw the applied version so no stale anchor can survive');
  assert.equal(JSON.stringify(snapshot.nodeAnchors), JSON.stringify([]),
    'an empty payload must not report any seat anchor');

  for (const stop of state.cleanups) stop();

  // 未注册：两个族槽都没有 ⇒ 空态，不 ready、不定位（原生行照常可读）。
  const emptyState = boot(source, 'node-lane', {
    conversationRootRef: laneRootRef,
    ctx: { slots: { entriesOfSlot: () => [], entries: () => [], subscribe: () => () => {} } },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1,
      clearTimeout: () => {},
      innerHeight: 800,
    },
    querySelectorAll: laneQuery,
  });
  snapshot = emptyState.api.snapshot();
  assert.equal(snapshot.ready, false, 'an unregistered lane must not claim readiness');
  assert.equal(snapshot.error, 'assistant-actions-empty', 'an unregistered lane must report the empty conclusion');
  for (const stop of emptyState.cleanups) stop();

  // ── 3. ArkUI 源码锚点 ──────────────────────────────────────────────────
  assert.ok(nativeSource.includes("export const DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE: string = 'node-lane';"),
    'ArkUI must expose the node-lane mode constant');
  assert.ok(nativeSource.includes("if (value === DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE) {"),
    'the node-lane mode must stay in the surface mode allowlist');
  assert.ok(nativeSource.includes("  @Prop @Watch('nodeGeometryChanged') nodeGeometry: string = '';"),
    'the lane surface must accept the measured node geometry');
  assert.ok(nativeSource.includes('export function parseDesktopNativeNodeGeometry('),
    'the lane geometry parser must stay a named export');
  assert.ok(nativeSource.includes('  private nodeLaneMode(): boolean {'),
    'the lane must dispatch through a dedicated helper');
  assert.ok(nativeSource.includes('this.nodeHitRects.map((rect: DesktopNativeNodeSeatRect): Rectangle => ({'),
    'the lane response region must be built from the host rects that the page really anchored');
  // 过期 / 空 / 错位一律不可点击：命中区必须同时过会话、版本、逐条 key + 坐标三道闸。
  const hitGateStart = nativeSource.indexOf('  private refreshNodeHitRects(): void {');
  const hitGateEnd = nativeSource.indexOf('  private nodeHitSessionExact(): boolean {', hitGateStart);
  assert.ok(hitGateStart >= 0 && hitGateEnd > hitGateStart, 'the node hit gate must stay extractable');
  const hitGate = nativeSource.slice(hitGateStart, hitGateEnd);
  assert.ok(hitGate.includes('!this.nodeHitSessionExact() || this.nodeAnchorVersion.length === 0 ||'),
    'an empty anchor version must never open the hit region');
  assert.ok(hitGate.includes('this.nodeAnchorVersion !== this.nodeGeometryPushedVersion'),
    'a stale anchor version must never open the hit region');
  assert.ok(hitGate.includes('if (anchor.key !== rect.key) { continue; }'),
    'a hit rect must only match the exact node key');
  assert.ok(hitGate.includes('Math.abs(anchor.x - rect.x) > 0.5 || Math.abs(anchor.y - rect.y) > 0.5'),
    'a displaced (misaligned) rect must never become clickable');
  assert.ok(nativeSource.includes("this.nodeGeometryPushedVersion = version;"),
    'every geometry push must mint a fresh version');
  assert.ok(nativeSource.includes("this.nodeAnchorVersion = '';"),
    'a fresh push must void the previous anchor version before the page answers');
  assert.ok(nativeSource.includes('if (this.nodeLaneMode()) { return this.bodyReady && this.nodeHitRects.length > 0 ? HitTestMode.Default : HitTestMode.None; }'),
    'the lane may only take hits once the page-anchored rects exist');

  // 单块挂载：不再为命令 / 工具各挂一块整页 Web，且必须带着几何与注册回调。
  assert.ok(paneSource.includes('mode: DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE,'),
    'the conversation pane must mount the lane surface');
  assert.ok(!paneSource.includes('mode: DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_VIEW,'),
    'the pane must not mount a separate command-view web');
  assert.ok(!paneSource.includes('mode: DESKTOP_NATIVE_PLUGIN_MODE_TOOL_NODE,'),
    'the pane must not mount a separate tool-node web');
  assert.ok(paneSource.includes('nodeGeometry: this.nodeGeometryJson })'),
    'the pane must hand the measured geometry down to the lane');
  const probe = paneSource.slice(paneSource.indexOf('mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE,'),
    paneSource.indexOf('if (this.nodeLaneAvailable()) {'));
  assert.ok(probe.includes('this.onNodeLaneSlots(session, names);'),
    'the persistent probe must gate the lane with session-bound names');
  checkNativeLaneRegistration(paneSource, nativeSource);
  assert.ok(paneSource.includes('  private recordNodeLaneRect(cell: DesktopTranscriptListItem, area: Area): void {'),
    'the pane must record each real row rect from onAreaChange');
  // 命令 / 工具核心 key 编码：`${kind.length}:${kind}${id}`，不再用宿主私有 `command:<会话>:<id>`。
  assert.ok(paneSource.includes('  private chatNodeKey(kind: string, id: string): string {'),
    'the pane must derive the core chat node key from kind length');
  assert.ok(paneSource.includes("this.chatNodeKey('command', command.id)"),
    'a command row must be keyed as its core command node key');
  assert.ok(paneSource.includes("this.chatNodeKey('tool-call', callId)"),
    'a tool step must be keyed as its core tool-call node key');
  // 工具族逐调用：步骤级回调 + 专用记录函数；过程分组行本身不再占 seat。
  assert.ok(paneSource.includes('  private recordNodeLaneStepRect(callId: string, globalX: number, globalY: number,'),
    'the pane must record one rect per concrete tool call');
  assert.ok(paneSource.includes('  private clearStepNodeRects(steps: DesktopToolStep[]): void {'),
    'collapsing a process group must clear its per-call rects');
  assert.ok(!paneSource.includes("kind + '|' + cell.row.key"),
    'the tool family must not be keyed by the process group key');
  assert.ok(paneSource.includes('onStepAreaChange: (callId: string, x: number, y: number, width: number, height: number): void => {'),
    'the pane must forward the step-level area callback');
  assert.ok(paneSource.includes('this.recordNodeLaneStepRect(callId, x, y, width, height);'),
    'the pane must store the exact tool-call rect');
  assert.ok(paneSource.includes('  private shiftNodeLaneRects(offset: number): void {'),
    'the pane must shift and prune the rects while scrolling');
  assert.ok(paneSource.includes('.onAreaChange((_oldArea: Area, area: Area): void => {\n' +
    '                  this.recordNodeLaneRect(cell, area);'), 'the command row must report its own area');
  assert.ok(paneSource.includes('          this.shiftNodeLaneRects(offset);'),
    'the transcript scroll must keep the lane rects in sync');

  // 步骤级 onAreaChange（Windows / 折叠展开 / 复用 / 卸载的回收）：工具族必须落在具体 tool call 上。
  assert.ok(processSource.includes('onStepAreaChange: (callId: string, x: number, y: number, width: number, height: number) => void ='),
    'DesktopProcessPane must expose the step-level area callback');
  assert.ok(processSource.includes('      this.onStepAreaChange(row.id, Number(area.globalPosition.x), Number(area.globalPosition.y),'),
    'every tool step must report its own onAreaChange');
  assert.ok(processSource.includes('.onDisAppear((): void => { this.onStepAreaChange(row.id, 0, 0, 0, 0); })'),
    'a collapsed / recycled tool step must withdraw its own rect');
}

/**
 * 整壳槽位九项（本轮转正）：每一项都必须同时具备
 *   · 宿主 client.js 的模式常量与 `applyShellSlotMode` 分派；
 *   · 页面 `snapshot()` 的第三方真实注册判定、原版锚点与实测尺寸；
 *   · ArkUI 侧模式常量 / 归一化 / 透明宿主分支；
 *   · DesktopWorkspace 的原生位置挂载。
 * 未注册时快照必须 `ready=false`，卸载必须摘掉标记与全局桥。
 */
function checkShellSlotSurfaces(source, surface, pageSource) {
  const rows = [
    ['shell-leading', 'shell.leading', ['shell.leading']],
    ['shell-bottom', 'shell.bottom', ['shell.bottom']],
    ['shell-quota-notice', 'shell.quota-notice', ['shell.quota-notice']],
    ['root-slot', 'root', ['root']],
    ['workspace-picker-directory-flow', 'workspace.picker.directoryFlow', ['workspace.picker.directoryFlow']],
    ['workspace-toast', 'workspace.toast', ['workspace.toast']],
    ['context-menu-button', 'contextMenu.button', ['contextMenu.content', 'contextMenu.icon']],
    ['workspace-picker', 'workspace.picker', ['workspace.picker.directoryFlow']],
    ['workspace-toast-content', 'workspace.toast.content', ['workspace.toast']],
  ];
  const constName = (mode) => `MODE_${mode.replace(/-/g, '_').toUpperCase()}`;
  for (const [mode, slot, inspect] of rows) {
    assert.ok(source.includes(`${constName(mode)} = '${mode}';`),
      `host client.js must declare ${mode}`);
    assert.ok(surface.includes(`'${mode}'`), `ArkUI must export ${mode}`);
    const markerAttributes = new Map();
    const marker = {
      setAttribute: (key, value) => { markerAttributes.set(key, value); },
      getAttribute: (key) => (markerAttributes.has(key) ? markerAttributes.get(key) : null),
      removeAttribute: (key) => { markerAttributes.delete(key); },
      getBoundingClientRect: () => ({ width: 120, height: 40 }),
      isConnected: true,
    };
    const state = boot(source, mode, {
      ctx: {
        slots: {
          entriesOfSlot: () => [{ module: 'third-party-qa', options: { id: slot } }],
          entries: () => [],
          subscribe: () => () => {},
          inject: (_name, register) => register(),
          register: () => () => {},
        },
      },
      querySelectorAll: () => [marker],
    });
    const snapshot = state.api.snapshot();
    assert.equal(snapshot.mode, mode, `${mode} snapshot mode`);
    assert.equal(snapshot.slot, slot, `${mode} snapshot slot`);
    assert.equal(snapshot.registered, inspect.length, `${mode} must count third-party registrations`);
    assert.equal(snapshot.ready, true, `${mode} must be ready with a measurable original anchor`);
    assert.ok(snapshot.width > 0 && snapshot.height > 0, `${mode} must report measured size`);
    for (const stop of state.cleanups) { stop(); }
    assert.equal(marker.getAttribute('data-dshm-native-shell-slot'), null,
      `${mode} must remove its marker on unload`);
    assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined,
      `${mode} must remove the bridge on unload`);
  }

  // 未注册：快照必须保持 ready=false，原生宿主据此透明、不遮挡。
  const idle = boot(source, 'shell-bottom', {
    ctx: { slots: { entriesOfSlot: () => [], entries: () => [], subscribe: () => () => {} } },
  });
  assert.equal(idle.api.snapshot().registered, 0, 'unregistered shell slot must not report registrations');
  assert.equal(idle.api.snapshot().ready, false, 'unregistered shell slot must not become ready');

  // ArkUI：九个模式都要有归一化、透明宿主分支与就绪消费。
  for (const mode of ['SHELL_LEADING', 'SHELL_BOTTOM', 'SHELL_QUOTA_NOTICE', 'ROOT_SLOT',
    'WORKSPACE_PICKER_DIRECTORY_FLOW', 'WORKSPACE_TOAST', 'CONTEXT_MENU_BUTTON',
    'WORKSPACE_PICKER', 'WORKSPACE_TOAST_CONTENT']) {
    assert.ok(surface.includes(`if (value === DESKTOP_NATIVE_PLUGIN_MODE_${mode}) {`),
      `ArkUI must normalize mode ${mode}`);
    assert.ok(pageSource.includes(`DESKTOP_NATIVE_PLUGIN_MODE_${mode}`),
      `DesktopWorkspace must mount mode ${mode}`);
  }
  assert.ok(surface.includes('private shellSlotMode(): boolean {'), 'ArkUI shellSlotMode predicate is missing');
  assert.ok(pageSource.includes('private ShellSlotProjectionLayer()'),
    'DesktopWorkspace shell slot projection layer is missing');
  assert.ok(pageSource.includes('this.ShellSlotProjectionLayer()'),
    'DesktopWorkspace must mount the shell slot projection layer');
  assert.ok(surface.includes('this.bodyReady = snapshot.ready === true;'),
    'shell slots must consume the page ready flag');
  assert.ok(surface.includes('if (this.shellSlotMode()) { return this.bodyReady ? 1 : 0; }'),
    'shell slots must hide the ArkWeb until the original slot is ready');
  assert.ok(surface.includes('if (this.shellSlotMode()) { return this.bodyReady ? HitTestMode.Default : HitTestMode.None; }'),
    'shell slots must not capture hits before the original slot is ready');
}

if (process.argv.includes('--self-test')) {
  // 整壳槽位：抽掉宿主分派 / ArkUI 归一化 / 工作台挂载，三类变异体都必须判红。
  const shellDispatchDropped = original.replace(
    'applyShellSlotMode(ctx, MODE_SHELL_BOTTOM);', '/* dropped */;');
  assert.ok(shellDispatchDropped !== original, 'expected shell slot dispatch mutation anchor was not found');
  assert.throws(() => checkShellSlotSurfaces(shellDispatchDropped, nativeSurface, workspacePage));

  const shellNormalizeDropped = nativeSurface.replace(
    'if (value === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM) {', 'if (false) {');
  assert.ok(shellNormalizeDropped !== nativeSurface, 'expected shell slot normalization mutation anchor was not found');
  assert.throws(() => checkShellSlotSurfaces(original, shellNormalizeDropped, workspacePage));

  const shellMountDropped = workspacePage.replace(
    'private ShellSlotProjectionLayer()', 'private ShellSlotProjectionLayerRemoved()');
  assert.ok(shellMountDropped !== workspacePage, 'expected shell slot mount mutation anchor was not found');
  assert.throws(() => checkShellSlotSurfaces(original, nativeSurface, shellMountDropped));

  // 工厂投影：右坞 factories 表 / 官方来源剔除 / 面板行唯一性 / 面板 id 闸门，
  // 四处任一处被抽掉，正反夹具都必须判红（门禁不许削弱）。
  const dockFactoriesDropped = original.replace(
    'factories: rightDockFactoryFacts(ctx),', 'factories: [],');
  assert.ok(dockFactoriesDropped !== original, 'expected right-dock factories mutation anchor was not found');
  assert.throws(() => checkRightDockFactories(dockFactoriesDropped));

  const officialFactoryAdmitted = original.replace(
    "	if (moduleId.startsWith('@deepseek-ai/')) return false;", "	if (false) return false;");
  assert.ok(officialFactoryAdmitted !== original, 'expected official factory filter mutation anchor was not found');
  assert.throws(() => checkRightDockFactories(officialFactoryAdmitted));

  const panelRowAmbiguityDropped = original.replace(
    "	if (matched.length > 1) return { marker: null, error: 'sidebar-slot-panel-row-ambiguous' };", '');
  assert.ok(panelRowAmbiguityDropped !== original, 'expected panel row ambiguity mutation anchor was not found');
  assert.throws(() => checkSidebarFactoryPanelRows(panelRowAmbiguityDropped));

  const panelIdGateDropped = original.replace(
    "	if (SIDEBAR_PANEL_ROW_FACTORY_IDS.indexOf(slotId) < 0) return '';", '');
  assert.ok(panelIdGateDropped !== original, 'expected panel id gate mutation anchor was not found');
  assert.throws(() => checkSidebarFactoryPanelRows(panelIdGateDropped));

  // 面板行工厂的**贡献闸门**：官方工厂包裹第三方子项要放行、纯官方行要拦住，
  // 闸门本身与子项锚点清单任一处被抽掉，正反夹具都必须判红。
  const panelWrapperGateDropped = original.replace(
    "	if (!sidebarFactoryWrapperThirdParty(wrappers[0])) {", "	if (false) {");
  assert.ok(panelWrapperGateDropped !== original,
    'expected panel wrapper contribution gate mutation anchor was not found');
  assert.throws(() => checkSidebarFactoryPanelRows(panelWrapperGateDropped));

  const factoryChildAnchorsDropped = original.replace(
    "const SIDEBAR_FACTORY_CHILD_ATTRS = [SIDEBAR_FACTORY_CHILD_ATTR, 'data-slot-item', 'data-slot-children'];",
    'const SIDEBAR_FACTORY_CHILD_ATTRS = [];');
  assert.ok(factoryChildAnchorsDropped !== original,
    'expected factory child anchor list mutation anchor was not found');
  assert.throws(() => checkSidebarFactoryPanelRows(factoryChildAnchorsDropped));
}

/*
 * 会话整域回退面（mode `conversation-header` / `conversation-body`）：
 *   · 选座只认 stock `[data-slot]` / `[data-slot-factory]` 包装；包装自身或其后代注册项
 *     （`data-slot-item` / `data-slot-children` / `data-slot-factory-children`）的
 *     `data-plugin` 只要**不是** stock 包模块名（`dsh-client-…` / `@deepseek-ai/…`）即命中；
 *   · 包装按真实 DOM 全量扫描：官方项在前、第三方项在后，或同槽有多个包装时都不能只看
 *     第一个节点（`querySelector` 会漏掉后面的第三方）；
 *   · 命中才给包装打 `data-dshm-native-region-target` 并置 `ready`；槽在屏但仍是 stock 注册
 *     时给 `region-native-fallback`（原生继续画自己的 UI），槽不在屏给 `<域>-not-visible`；
 *   · 同一份快照还带 `regionHeader` / `regionBody`：ArkUI 只用一块探针页就能决定要不要
 *     按需再挂正文面（未注册会话不常驻两块完整 WebView）；
 *   · 会话 id 为空 ⇒ `missing-session`，不排任何重试；
 *   · 卸载清账：去掉选座标记与根属性，不留计时器。
 */
function checkConversationRegion(source, nativeSource = nativeSurface, pane = conversationPane,
  regionSource = conversationRegionSurface) {
  // 审批卡 / 计划评审动作条不在本域接通，由对应领域组负责：这里不留同名模式预留。
  assert.equal(nativeSource.includes('CONVERSATION_APPROVAL'), false,
    'the ArkUI approval region mode reservation must be removed from this domain');
  // 计划评审现在是**独立原生面**（DesktopInteractionPane 挂载），不能再被当成会话整域
  // 的预留模式；这里仍然守住「本域不接管」：常量只允许出现在专属面与 allowlist。
  assert.ok(nativeSource.includes(
    "export const DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS: string = 'plan-review-actions';"),
  'plan review must stay a dedicated native surface, not a conversation-region reservation');
  assert.equal(regionSource.includes('PLAN_REVIEW_ACTIONS'), false,
    'the conversation region surface must never claim the plan-review mode');
  // 一块探针页复用同一份注册快照：头部形态的页面快照带 regionBody，正文面按需挂。
  assert.ok(regionSource.includes('bodyRegistered: boolean;'),
    'the region snapshot must carry the sibling body registration');
  assert.ok(regionSource.includes("getBoolean(root, 'regionBody') ?? false"),
    'the region snapshot parser must read regionBody');
  assert.ok(regionSource.includes('onRegionBodyRegistered: (registered: boolean) => void'),
    'the probe surface must expose the body registration callback');
  // 宿主组件独立成文件后，面板必须真的引用并挂载它，否则快照字段只是一份死代码。
  assert.ok(pane.includes("import { DesktopConversationRegionSurface } from './DesktopConversationRegionSurface';"),
    'the pane must consume the conversation region surface');
  assert.ok(pane.includes('      this.ConversationRegionLayers()'),
    'the region surfaces must be mounted into the conversation stack');
  // 几何按原位量：不再固定 44，也不再用 100% 盖住输入区。
  assert.ok(pane.includes('private conversationHeaderExtent(): number {'),
    'the header region needs a measured extent');
  assert.ok(pane.includes('.height(this.conversationHeaderExtent())'),
    'the header region must use the measured header extent');
  assert.ok(pane.includes('private conversationBodyExtent(): number {'),
    'the body region needs the measured transcript extent');
  assert.ok(pane.includes('return Math.max(0, this.conversationBodyHeight - this.conversationFooterHeight);'),
    'the body region must stop above the measured input area');
  assert.ok(pane.includes('.position({ x: 0, y: this.conversationBodyTop })'),
    'the body region must sit below the header, in place');
  assert.equal(pane.includes(".height(44)"), false,
    'the header region must not stay a fixed 44 strip');
  // 按需挂载：正文面由探针快照置真，且换会话后与目标会话不符即不构建。
  assert.ok(pane.includes('@State private regionBodyMounted: boolean = false;'),
    'the body surface must stay unmounted until a third-party body registration appears');
  assert.ok(pane.includes('this.regionBodyMounted && this.regionBodySession === this.sessionId &&'),
    'the body surface must be destroyed for any other target session');
  assert.ok(pane.includes('onRegionBodyRegistered: (registered: boolean): void => {'),
    'the pane must consume the probe body registration');
  assert.equal(source.includes('MODE_CONVERSATION_APPROVAL'), false,
    'the approval region mode reservation must be removed from this domain');
  assert.ok(source.includes("const MODE_PLAN_REVIEW_ACTIONS = 'plan-review-actions';"),
    'plan review must be a dedicated surface, not a conversation-region reservation');
  assert.equal(source.includes("'conversation-approval'"), false,
    'the conversation-approval mode string must not remain in this domain');
  // 集合闸门仍然存在：REGION_SPECS 只能有头部 / 正文两个整域，计划评审不得混入。
  const specsStart = source.indexOf('const REGION_SPECS = Object.freeze({');
  const specsEnd = source.indexOf('const REGION_MODES =', specsStart);
  assert.ok(specsStart >= 0 && specsEnd > specsStart, 'the region spec table must stay extractable');
  const specs = source.slice(specsStart, specsEnd);
  assert.equal(specs.includes('PLAN_REVIEW') || specs.includes('plan-review-actions'), false,
    'the plan-review-actions mode must never join the conversation region specs');
  // 新机制（check-region17 真实 DOM 发现）：只隐藏 body 会被非目标后代的显式 visibility:visible
  // 穿透。conversation-header / conversation-body 两种 region 模式都必须：
  //   · 在本模式作用域内对 body 的后代（目标元素及其子树之外）强制 visibility:hidden!important
  //     并 pointer-events:none!important，彻底隔断第三方皮肤/显式可见样式；
  //   · 目标元素自身与其子树继续 visibility:visible!important；
  //   · 通过 regionRule() 覆盖 REGION_MODES 全部模式（header + body），不能只修其中一种。
  const regionCssStart = source.indexOf("regionRule('{background:transparent!important}')");
  const regionCssEnd = source.indexOf("].join('');", regionCssStart);
  const regionCss = regionCssStart >= 0 && regionCssEnd > regionCssStart
    ? source.slice(regionCssStart, regionCssEnd) : '';
  assert.ok(regionCss.length > 0, 'the conversation region CSS block must stay extractable');
  const flatRegionCss = regionCss.replace(/'\s*\+\s*'/g, '');
  const isolationMatch = /([^{}]*body\s+\*\s*:not\(\s*\[data-dshm-native-region-target\]\s*\)\s*:not\(\s*\[data-dshm-native-region-target\]\s*\*\s*\)\s*)\{([^{}]*)\}/.exec(flatRegionCss);
  assert.ok(isolationMatch !== null,
    'both conversation-header and conversation-body regions must isolate non-target body descendants ' +
    'with :not([data-dshm-native-region-target]):not([data-dshm-native-region-target] *)');
  const isolationSelector = isolationMatch[1];
  const isolationDecls = new Map();
  for (const raw of isolationMatch[2].split(';')) {
    const at = raw.indexOf(':');
    if (at < 0) continue;
    isolationDecls.set(raw.slice(0, at).trim().toLowerCase(),
      raw.slice(at + 1).trim().replace(/\s+/g, ' ').toLowerCase());
  }
  assert.ok(/body\s+(?:\*|\s*:not\()/.test(isolationSelector),
    'region isolation must target body descendants, not only body itself');
  assert.ok(/^hidden\s*!important$/.test(isolationDecls.get('visibility') ?? ''),
    'region isolation must force visibility:hidden!important on non-target body descendants ' +
    '(explicit visibility:visible must not pierce through)');

  if (isolationSelector.includes('regionRule(')) {
    assert.ok(source.includes('const REGION_MODES = Object.freeze(Object.keys(REGION_SPECS));'),
      'regionRule() must expand through REGION_MODES so both header and body are isolated');
    assert.ok(/REGION_MODES\.map\s*\(\s*\(\s*mode\s*\)\s*=>\s*'html\['\s*\+\s*MODE_ATTR\s*\+\s*'="'\s*\+\s*mode\s*\+\s*'"\]'\s*\+\s*(?:selector|suffix)\s*\)/
      .test(source),
      'regionRule() must emit the html mode scope for every region mode without filtering modes');
    assert.ok(specs.includes('[MODE_CONVERSATION_HEADER]:') && specs.includes('[MODE_CONVERSATION_BODY]:'),
      'REGION_SPECS must keep both conversation-header and conversation-body entries');
  } else {
    assert.ok(isolationSelector.includes('html[data-dshm-native-plugin-surface="conversation-header"]'),
      'region isolation selector must include the conversation-header scope');
    assert.ok(isolationSelector.includes('html[data-dshm-native-plugin-surface="conversation-body"]'),
      'region isolation selector must include the conversation-body scope');
  }
  assert.ok(/\[data-dshm-native-region-target\]\s*\{[^}]*visibility\s*:\s*visible\s*!important/
    .test(flatRegionCss),
    'region target itself must stay visibility:visible!important');
  const timers = [];
  const wrappers = [];
  const item = (module) => ({ getAttribute: (name) => (name === 'data-plugin' ? module : null) });
  const wrapper = (slot, module, items = [], factory = false) => {
    const attributes = new Map([['data-plugin', module]]);
    const node = {
      childElementCount: items.length > 0 ? items.length : (module.length > 0 ? 1 : 0),
      getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
      setAttribute: (name, value) => { attributes.set(name, value); },
      removeAttribute: (name) => { attributes.delete(name); },
      // 真实 stock scoped-slots：list 的每一项 / hoc 的每一层 / factory 的每个 local
      // 各自带 `data-plugin`，第三方可能排在官方项之后。
      querySelectorAll: (selector) => (typeof selector === 'string'
        && selector.indexOf('data-slot-item') >= 0 ? items : []),
    };
    const entry = { slot, factory, node, attributes, items };
    wrappers.push(entry);
    return entry;
  };
  // 真实虚拟 DOM：带父子链 / closest / 最近槽 / 属性选择器，供整域 fixture 模拟
  // scoped-slots 的嵌套包装结构（不是只返回预置 items 的扁平假节点）。
  const domRoots = [];
  const parseSelectorParts = (selector) => String(selector).split(',').map((part) => part.trim())
    .filter((part) => part.length > 0);
  const splitComplexSelector = (part) => {
    const tokens = [];
    let current = '';
    let depth = 0;
    let quote = '';
    let pending = ' ';
    const push = (combinator) => {
      const compound = current.trim();
      if (compound.length > 0) {
        tokens.push({ compound, combinator: tokens.length === 0 ? '' : combinator });
      }
      current = '';
    };
    for (let index = 0; index < part.length; index += 1) {
      const ch = part[index];
      if (quote.length > 0) {
        current += ch;
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
      if (ch === '[' || ch === '(') { depth += 1; current += ch; continue; }
      if (ch === ']' || ch === ')') { depth = Math.max(0, depth - 1); current += ch; continue; }
      if (depth === 0 && ch === '>') {
        if (current.trim().length > 0) push(pending);
        pending = '>';
        continue;
      }
      if (depth === 0 && /\s/.test(ch)) {
        if (current.trim().length > 0) { push(pending); pending = ' '; }
        continue;
      }
      current += ch;
    }
    push(pending);
    return tokens;
  };
  const matchesCompound = (node, compound, scope) => {
    let rest = compound;
    while (rest.length > 0) {
      if (rest.indexOf(':scope') === 0) {
        if (node !== scope) return false;
        rest = rest.slice(6);
        continue;
      }
      if (rest[0] === '[') {
        let end = 1;
        let quote = '';
        for (; end < rest.length; end += 1) {
          const ch = rest[end];
          if (quote.length > 0) { if (ch === quote) quote = ''; continue; }
          if (ch === '"' || ch === "'") { quote = ch; continue; }
          if (ch === ']') break;
        }
        if (end >= rest.length) return false;
        const body = rest.slice(1, end).trim();
        rest = rest.slice(end + 1);
        const match = /^([^\s=~^$*|]+)(?:=(?:"([^"]*)"|'([^']*)'|(.*)))?$/.exec(body);
        if (match === null) return false;
        const name = match[1];
        if (typeof node.getAttribute !== 'function' || node.getAttribute(name) === null) return false;
        const expected = match[2] !== undefined ? match[2] :
          (match[3] !== undefined ? match[3] : match[4]);
        if (expected !== undefined && node.getAttribute(name) !== expected) return false;
        continue;
      }
      const nameMatch = /^[*A-Za-z0-9_-]+/.exec(rest);
      if (nameMatch === null) return false;
      const name = nameMatch[0].toLowerCase();
      rest = rest.slice(nameMatch[0].length);
      if (name !== '*' && name !== String(node.tagName ?? '').toLowerCase()) return false;
    }
    return true;
  };
  const matchesSelector = (node, selector, scope = null) => {
    for (const part of parseSelectorParts(selector)) {
      const tokens = splitComplexSelector(part);
      if (tokens.length === 0) continue;
      const matchFrom = (index, current) => {
        if (!matchesCompound(current, tokens[index].compound, scope)) return false;
        if (index === 0) return true;
        if (tokens[index].combinator === '>') {
          return current.parentElement !== null && matchFrom(index - 1, current.parentElement);
        }
        let parent = current.parentElement;
        while (parent !== null) {
          if (matchFrom(index - 1, parent)) return true;
          parent = parent.parentElement;
        }
        return false;
      };
      if (matchFrom(tokens.length - 1, node)) return true;
    }
    return false;
  };
  const descendantsOf = (node) => {
    const out = [];
    const walk = (current) => {
      for (const child of current.children) {
        out.push(child);
        walk(child);
      }
    };
    walk(node);
    return out;
  };
  const domNode = (tag, attrs = {}, children = []) => {
    const attributes = new Map(Object.entries(attrs));
    const node = {
      tagName: String(tag).toUpperCase(),
      id: '',
      parentElement: null,
      parentNode: null,
      children: [],
      classList: { add() {}, remove() {}, contains: () => false },
      style: { display: 'block', visibility: 'visible' },
      getBoundingClientRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
      setAttribute: (name, value) => { attributes.set(name, String(value)); },
      removeAttribute: (name) => { attributes.delete(name); },
      hasAttribute: (name) => attributes.has(name),
      matches: (selector) => matchesSelector(node, selector),
      closest: (selector) => {
        let current = node;
        while (current !== null) {
          if (matchesSelector(current, selector)) return current;
          current = current.parentElement;
        }
        return null;
      },
      querySelectorAll: (selector) => descendantsOf(node)
        .filter((entry) => matchesSelector(entry, selector, node)),
      querySelector: (selector) => descendantsOf(node)
        .find((entry) => matchesSelector(entry, selector, node)) ?? null,
    };
    Object.defineProperty(node, 'childElementCount', { get: () => node.children.length });
    for (const child of children) {
      child.parentElement = node;
      child.parentNode = node;
      node.children.push(child);
    }
    return node;
  };
  const slotNode = (slot, module, isFactory = false, children = []) => domNode('div',
    isFactory ? { 'data-slot-factory': slot, 'data-plugin': module }
      : { 'data-slot': slot, 'data-plugin': module }, children);
  const itemNode = (module) => domNode('div', { 'data-slot-item': '', 'data-plugin': module },
    [domNode('span', {})]);
  const factoryChildNode = (slot, module) => domNode('div',
    { 'data-slot-factory-children': slot + ':qa', 'data-plugin': module }, [domNode('span', {})]);
  const documentDomNodes = () => {
    const out = [];
    for (const root of domRoots) { out.push(root); out.push(...descendantsOf(root)); }
    return out;
  };
  const domQueryAll = (selector) => String(selector).indexOf('style[') === 0 ? [] :
    documentDomNodes().filter((entry) => matchesSelector(entry, selector));
  const domQueryOne = (selector) => {
    if (String(selector).indexOf('style[') === 0) return null;
    return documentDomNodes().find((entry) => matchesSelector(entry, selector)) ?? null;
  };
  /**
   * 真实会话整域树（对齐 WebUI ConversationMainPanel / ConversationHeader / ConversationContent）：
   *   main.conversation
   *     ├ conversation.header → conversation.session.header → actions(list) / utilities(list)
   *     └ conversation.content (factory)
   *          └ [data-conversation-content][data-conversation-session=<id>]
   *               └ conversation.hero.frame → conversation.session → conversation.view(list)
   *                    / conversation.composer.bar → conversation.composer.dock(list)
   */
  const buildConversationRoot = (sessionId, options = {}) => {
    const actions = slotNode('conversation.session.header.actions', 'dsh-client-ui-conversation',
      false, options.headerActionItems ?? []);
    const utilities = slotNode('conversation.session.header.utilities', 'dsh-client-ui-conversation',
      false, options.headerUtilityItems ?? []);
    const sessionHeader = slotNode('conversation.session.header', 'dsh-client-ui-conversation',
      false, [actions, utilities]);
    const header = slotNode('conversation.header', 'dsh-client-ui-conversation', false, [
      domNode('header', { 'data-window-drag': '' }, [
        domNode('div', { 'data-conversation-header-leading': '' }, [
          slotNode('conversation.header.leading', 'dsh-client-ui-conversation'),
        ]),
        sessionHeader,
      ]),
    ]);
    const view = slotNode('conversation.view', 'dsh-client-ui-conversation',
      false, options.viewItems ?? []);
    const session = slotNode('conversation.session', 'dsh-client-ui-conversation', false, [view]);
    const composerDock = slotNode('conversation.composer.dock', 'dsh-client-ui-conversation',
      false, options.composerDockItems ?? []);
    const composerBar = slotNode('conversation.composer.bar', 'dsh-client-ui-conversation',
      false, [composerDock]);
    const frame = slotNode('conversation.hero.frame', 'dsh-client-ui-conversation',
      false, [domNode('div', { 'data-conversation-scroll': '' }, [session, composerBar])]);
    const contentBody = domNode('div', {
      'data-conversation-content': '',
      'data-conversation-session': sessionId,
      'data-conversation-region': 'chat',
      'data-content-phase': 'active',
    }, [frame]);
    const factory = slotNode('conversation.content', 'dsh-client-ui-conversation', true,
      [contentBody, ...(options.factoryChildren ?? [])]);
    const root = slotNode('main.conversation', 'dsh-client-ui-conversation', false, [header, factory]);
    return { root, header, sessionHeader, actions, utilities, factory, contentBody, frame, session, view,
      composerDock, composerBar };
  };
  const buildEmbeddedRoot = (sessionId, options = {}) => {
    const session = slotNode('conversation.session', 'dsh-client-ui-conversation', false, [
      slotNode('conversation.view', 'dsh-client-ui-conversation', false, options.viewItems ?? []),
    ]);
    const contentBody = domNode('div', {
      'data-conversation-content': '',
      'data-conversation-session': sessionId,
      'data-conversation-region': 'chat',
      'data-content-phase': 'active',
    }, [slotNode('conversation.hero.frame', 'dsh-client-ui-conversation', false, [
      domNode('div', { 'data-conversation-scroll': '' }, [session]),
    ])]);
    const factory = slotNode('conversation.content', 'dsh-client-ui-conversation', true,
      [contentBody, ...(options.factoryChildren ?? [])]);
    return { root: factory, factory, contentBody, session };
  };
  const taggedRegionNodes = () => documentDomNodes()
    .filter((entry) => entry.hasAttribute('data-dshm-native-region-target'));
  const legacyWrapperQuery = (selector) => {
    // 生产选择器只有 `[data-slot="<槽名>"], [data-slot-factory="<槽名>"]`：按出现的
    // 槽名逐段比对，返回该槽的**全部**包装（同槽多包装 / 工厂包装都要算）。
    const out = [];
    for (const part of selector.split('], ')) {
      const hit = part.match(/data-slot(?:-factory)?="([^"]+)"/);
      if (hit === null) continue;
      for (const entry of wrappers) if (entry.slot === hit[1]) out.push(entry.node);
    }
    return out;
  };
  // 旧的扁平包装桩没有父子链：补一个最小主会话根 + 会话正文标记，让作用域修复后
  // 这些既有断言仍在“当前目标会话主根”内验证同一语义；真实嵌套 DOM 由 domRoots 覆盖。
  const legacyMainAttrs = new Map([['data-slot', 'main.conversation'], ['data-plugin', 'dsh-client-ui-conversation']]);
  const legacyContent = {
    getAttribute: (name) => (name === 'data-conversation-content' ? ''
      : (name === 'data-conversation-session' ? 'fixture-session' : null)),
    closest: (selector) => (matchesSelector(legacyContent, selector) ? legacyContent
      : (String(selector).indexOf('main.conversation') >= 0 ? legacyMainRoot : null)),
    matches: (selector) => String(selector).indexOf('data-conversation-content') >= 0,
  };
  const legacyMainRoot = {
    tagName: 'DIV',
    parentElement: null,
    getAttribute: (name) => (legacyMainAttrs.has(name) ? legacyMainAttrs.get(name) : null),
    setAttribute: (name, value) => { legacyMainAttrs.set(name, String(value)); },
    removeAttribute: (name) => { legacyMainAttrs.delete(name); },
    hasAttribute: (name) => legacyMainAttrs.has(name),
    closest: (selector) => (matchesSelector(legacyMainRoot, selector) ? legacyMainRoot : null),
    matches: (selector) => matchesSelector(legacyMainRoot, selector),
    querySelectorAll: (selector) => {
      if (String(selector).indexOf('data-conversation-content') >= 0) return [legacyContent];
      if (String(selector).indexOf('data-slot-item') >= 0 || String(selector).indexOf('data-slot-children') >= 0) return [];
      return legacyWrapperQuery(String(selector));
    },
    querySelector: (selector) => legacyMainRoot.querySelectorAll(selector)[0] ?? null,
  };
  const fixture = {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: (run) => { timers.push(run); return timers.length; },
      clearTimeout: () => {},
    },
    conversationBinding: false,
    querySelector: (selector) => (domRoots.length > 0 ? domQueryOne(selector) : null),
    querySelectorAll: (selector) => {
      if (domRoots.length > 0) return domQueryAll(selector);
      if (String(selector) === '[data-slot="main.conversation"]') return [legacyMainRoot];
      return legacyWrapperQuery(String(selector));
    },
  };
  const reset = () => { wrappers.length = 0; domRoots.length = 0; };

  // 无第三方注册：槽在屏但注册方是 stock ⇒ 明确的原生兜底结论，不是失败。
  wrapper('conversation.session.header.actions', 'dsh-client-ui-conversation');
  const fallback = boot(source, 'conversation-header', fixture);
  let snapshot = fallback.api.snapshot();
  assert.equal(snapshot.mode, 'conversation-header');
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'region-native-fallback');
  assert.equal(snapshot.regionSlot, '');
  assert.equal(snapshot.regionPlugin, '');
  assert.equal(snapshot.regionHeader, false, 'a stock-only header must not report a registration');
  assert.equal(snapshot.regionBody, false);
  assert.equal(fallback.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'),
    'conversation-header');

  // 包装自身就是第三方：只有它才点亮 ready，并把命中的槽 / 模块写进快照与选座属性。
  reset();
  const own = wrapper('conversation.session.header.actions', 'third-party-qa');
  const ready = boot(source, 'conversation-header', fixture);
  snapshot = ready.api.snapshot();
  assert.equal(snapshot.ready, true);
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.regionSlot, 'conversation.session.header.actions');
  assert.equal(snapshot.regionPlugin, 'third-party-qa');
  assert.equal(snapshot.sessionId, 'fixture-session');
  assert.equal(snapshot.regionHeader, true);
  assert.equal(own.node.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
  for (const stop of ready.cleanups) stop();
  assert.equal(own.node.getAttribute('data-dshm-native-region-target'), null,
    'the region marker must be removed on unload');
  assert.equal(ready.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null);

  // 真实 list 形状：包装自身是 stock，第三方注册项排在**官方项之后**。
  // 只看包装的 `data-plugin` / 只 `querySelector` 首节点都会漏掉它。
  reset();
  const list = wrapper('conversation.session.header.actions', 'dsh-client-ui-conversation',
    [item('dsh-client-ui-conversation'), item('third-party-qa')]);
  const listed = boot(source, 'conversation-header', fixture);
  snapshot = listed.api.snapshot();
  assert.equal(snapshot.ready, true, 'a third-party list item after the stock one must be selected');
  assert.equal(snapshot.regionSlot, 'conversation.session.header.actions');
  assert.equal(snapshot.regionPlugin, 'third-party-qa');
  assert.equal(list.node.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
  for (const stop of listed.cleanups) stop();

  // 同槽两个包装：第一个只有 stock，第二个才是第三方 ⇒ 必须跳过第一个。
  reset();
  wrapper('conversation.session.header.actions', 'dsh-client-ui-conversation');
  const later = wrapper('conversation.session.header.actions', 'dsh-client-ui-conversation',
    [item('third-party-qa')]);
  const afterOfficial = boot(source, 'conversation-header', fixture);
  snapshot = afterOfficial.api.snapshot();
  assert.equal(snapshot.ready, true, 'a later wrapper must not be shadowed by the first stock wrapper');
  assert.equal(snapshot.regionPlugin, 'third-party-qa');
  assert.equal(later.node.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
  for (const stop of afterOfficial.cleanups) stop();

  // 工厂槽：`[data-slot-factory]` 包装 + `[data-slot-factory-children]` 第三方条目。
  reset();
  const factory = wrapper('conversation.content', 'dsh-client-ui-conversation',
    [item('third-party-qa')], true);
  const body = boot(source, 'conversation-body', fixture);
  snapshot = body.api.snapshot();
  assert.equal(snapshot.ready, true, 'a third-party factory child must be selected');
  assert.equal(snapshot.regionSlot, 'conversation.content');
  assert.equal(snapshot.regionPlugin, 'third-party-qa');
  assert.equal(snapshot.regionBody, true);
  assert.equal(factory.node.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
  for (const stop of body.cleanups) stop();

  // 同一份探针页同时报两段：只有正文有第三方时，头部探针也必须把 regionBody 置真，
  // 但自己仍不 ready（不抢原生头部）。
  reset();
  const probeHeader = wrapper('conversation.session.header.actions', 'dsh-client-ui-conversation');
  wrapper('conversation.content', 'dsh-client-ui-conversation', [item('third-party-qa')], true);
  const probe = boot(source, 'conversation-header', fixture);
  snapshot = probe.api.snapshot();
  assert.equal(snapshot.ready, false, 'the probe page must not claim the header when only the body is registered');
  assert.equal(snapshot.error, 'region-native-fallback');
  assert.equal(snapshot.regionHeader, false);
  assert.equal(snapshot.regionBody, true, 'the probe must report body registration for on-demand mounting');
  assert.equal(probeHeader.node.getAttribute('data-dshm-native-region-target'), null);
  for (const stop of probe.cleanups) stop();

  // ── 真实嵌套槽虚拟 DOM（mm-region17）：贴纸/列表项只能命中它自己最近的槽包装。
  // 头部子树里的非整域子槽（utilities）只让该子槽自己拥有，不能把整个 conversation.header 点亮；
  // 正文子树里的 view / composer.dock 同理，不能把 main.conversation / conversation.content /
  // conversation.session 判成被接管，更不能让 regionBody 误报为真。
  reset();
  const nestedHeaderTree = buildConversationRoot('fixture-session', {
    headerUtilityItems: [itemNode('third-party-qa')],
  });
  domRoots.push(nestedHeaderTree.root);
  for (const mode of ['conversation-header', 'conversation-body']) {
    const nestedHeader = boot(source, mode, fixture);
    snapshot = nestedHeader.api.snapshot();
    assert.equal(snapshot.ready, false,
      mode + ': a third-party item inside conversation.session.header.utilities must not take over the region');
    assert.equal(snapshot.regionHeader, false,
      mode + ': a nested utilities item must not report the whole header as third-party');
    assert.equal(snapshot.regionBody, false,
      mode + ': a nested header utilities item must not report the body as third-party');
    assert.equal(snapshot.regionSlot, '');
    assert.equal(snapshot.regionPlugin, '');
    assert.equal(taggedRegionNodes().length, 0,
      mode + ': no wrapper may receive the region target marker for a nested non-region slot item');
    for (const stop of nestedHeader.cleanups) stop();
  }
  assert.equal(nestedHeaderTree.header.getAttribute('data-dshm-native-region-target'), null);
  assert.equal(nestedHeaderTree.factory.getAttribute('data-dshm-native-region-target'), null);

  reset();
  const nestedBodyTree = buildConversationRoot('fixture-session', {
    viewItems: [itemNode('third-party-qa')],
    composerDockItems: [itemNode('third-party-qa')],
  });
  domRoots.push(nestedBodyTree.root);
  for (const mode of ['conversation-header', 'conversation-body']) {
    const nestedBody = boot(source, mode, fixture);
    snapshot = nestedBody.api.snapshot();
    assert.equal(snapshot.ready, false,
      mode + ': nested conversation.view / composer.dock items must not take over the whole region');
    assert.equal(snapshot.regionBody, false,
      mode + ': nested body sub-slot items must not light up main.conversation / conversation.session');
    assert.equal(snapshot.regionHeader, false,
      mode + ': nested body sub-slot items must not light up the header either');
    assert.equal(snapshot.regionSlot, '');
    assert.equal(snapshot.regionPlugin, '');
    assert.equal(taggedRegionNodes().length, 0,
      mode + ': nested conversation.view items must never tag the outer wrappers');
    for (const stop of nestedBody.cleanups) stop();
  }
  assert.equal(nestedBodyTree.session.getAttribute('data-dshm-native-region-target'), null);
  assert.equal(nestedBodyTree.view.getAttribute('data-dshm-native-region-target'), null);

  // 真实目标会话同层项：conversation.session.header.actions 是头部整域槽表里的槽，
  // 它自己的 list 项（官方在前、第三方在后）必须点亮头部；外层 conversation.header 不被标记，
  // 且同页的正文探针只报 regionHeader=true，regionBody 必须保持 false。
  reset();
  const headerTargetTree = buildConversationRoot('fixture-session', {
    headerActionItems: [itemNode('dsh-client-ui-conversation'), itemNode('third-party-qa')],
  });
  domRoots.push(headerTargetTree.root);
  const headerHit = boot(source, 'conversation-header', fixture);
  snapshot = headerHit.api.snapshot();
  assert.equal(snapshot.ready, true, 'a same-slot third-party action item in the target session must light the header');
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.regionSlot, 'conversation.session.header.actions');
  assert.equal(snapshot.regionPlugin, 'third-party-qa');
  assert.equal(snapshot.sessionId, 'fixture-session');
  assert.equal(snapshot.regionHeader, true);
  assert.equal(snapshot.regionBody, false,
    'a header action item must never leak into the body domain');
  assert.equal(headerTargetTree.actions.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
  assert.equal(headerTargetTree.header.getAttribute('data-dshm-native-region-target'), null,
    'the outer conversation.header wrapper must not be tagged for a nested actions item');
  assert.equal(headerTargetTree.factory.getAttribute('data-dshm-native-region-target'), null);
  assert.equal(headerTargetTree.session.getAttribute('data-dshm-native-region-target'), null);
  for (const stop of headerHit.cleanups) stop();
  assert.equal(headerTargetTree.actions.getAttribute('data-dshm-native-region-target'), null);

  const headerProbeBody = boot(source, 'conversation-body', fixture);
  snapshot = headerProbeBody.api.snapshot();
  assert.equal(snapshot.ready, false,
    'the body probe must stay not-ready when only a header action item is registered');
  assert.equal(snapshot.regionBody, false);
  assert.equal(snapshot.regionHeader, true);
  assert.equal(taggedRegionNodes().length, 0,
    'the body probe must not tag main.conversation / conversation.content for a header item');
  for (const stop of headerProbeBody.cleanups) stop();

  // 真实目标会话同层项：conversation.content 工厂自己的 local（factory-children）必须点亮正文；
  // 头部探针同页只报 regionBody=true，且不能给头部包装打标。
  reset();
  const bodyTargetTree = buildConversationRoot('fixture-session', {
    factoryChildren: [factoryChildNode('conversation.content', 'third-party-qa')],
  });
  domRoots.push(bodyTargetTree.root);
  const bodyHit = boot(source, 'conversation-body', fixture);
  snapshot = bodyHit.api.snapshot();
  assert.equal(snapshot.ready, true, 'a same-factory third-party local in the target session must light the body');
  assert.equal(snapshot.error, '');
  assert.equal(snapshot.regionSlot, 'conversation.content');
  assert.equal(snapshot.regionPlugin, 'third-party-qa');
  assert.equal(snapshot.sessionId, 'fixture-session');
  assert.equal(snapshot.regionBody, true);
  assert.equal(snapshot.regionHeader, false);
  assert.equal(bodyTargetTree.factory.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
  assert.equal(bodyTargetTree.root.getAttribute('data-dshm-native-region-target'), null,
    'the outer main.conversation wrapper must not be tagged for a factory local');
  assert.equal(bodyTargetTree.header.getAttribute('data-dshm-native-region-target'), null);
  for (const stop of bodyHit.cleanups) stop();
  assert.equal(bodyTargetTree.factory.getAttribute('data-dshm-native-region-target'), null);

  const bodyProbeHeader = boot(source, 'conversation-header', fixture);
  snapshot = bodyProbeHeader.api.snapshot();
  assert.equal(snapshot.ready, false,
    'the header probe must stay not-ready when only a body factory local is registered');
  assert.equal(snapshot.regionHeader, false);
  assert.equal(snapshot.regionBody, true);
  assert.equal(taggedRegionNodes().length, 0,
    'the header probe must not tag the header for a body factory local');
  for (const stop of bodyProbeHeader.cleanups) stop();

  // 别的会话不能污染：页面主会话根实际属于 session-B，注入目标仍是 fixture-session；
  // 即使 session-B 的同层头部项 / 工厂项都在，目标会话也不能 ready / 打标。
  reset();
  const foreignMainTree = buildConversationRoot('session-B', {
    headerActionItems: [itemNode('third-party-qa')],
    factoryChildren: [factoryChildNode('conversation.content', 'third-party-qa')],
  });
  domRoots.push(foreignMainTree.root);
  for (const mode of ['conversation-header', 'conversation-body']) {
    const foreign = boot(source, mode, fixture);
    snapshot = foreign.api.snapshot();
    assert.equal(snapshot.ready, false,
      mode + ': another session root must never satisfy the injected target session');
    assert.equal(snapshot.sessionId, 'fixture-session');
    assert.equal(snapshot.regionHeader, false);
    assert.equal(snapshot.regionBody, false);
    assert.equal(snapshot.regionSlot, '');
    assert.equal(snapshot.regionPlugin, '');
    assert.equal(taggedRegionNodes().length, 0,
      mode + ': a different session root must not receive the region target marker');
    for (const stop of foreign.cleanups) stop();
  }

  // 另一个嵌入根（侧栏子会话 / forge ReviewChat）不能让主面误触：文档序把嵌入根放在前面，
  // 目标会话主根自身没有任何第三方注册；无论嵌入根属于别的会话还是恰好同会话 id，
  // 主面都不能 ready / regionHeader / regionBody，也不能给嵌入根打标。
  for (const embeddedSession of ['session-B', 'fixture-session']) {
    reset();
    const embedded = buildEmbeddedRoot(embeddedSession, {
      viewItems: [itemNode('third-party-qa')],
      factoryChildren: [factoryChildNode('conversation.content', 'third-party-qa')],
    });
    const plainMain = buildConversationRoot('fixture-session');
    domRoots.push(embedded.root, plainMain.root);
    for (const mode of ['conversation-header', 'conversation-body']) {
      const embeddedBoot = boot(source, mode, fixture);
      snapshot = embeddedBoot.api.snapshot();
      assert.equal(snapshot.ready, false,
        mode + ': an embedded conversation.content root (' + embeddedSession +
        ') must not make the main surface ready');
      assert.equal(snapshot.regionHeader, false,
        mode + ': an embedded root must not light the header of the main surface');
      assert.equal(snapshot.regionBody, false,
        mode + ': an embedded root must not light the body of the main surface');
      assert.equal(snapshot.regionSlot, '');
      assert.equal(snapshot.regionPlugin, '');
      assert.equal(taggedRegionNodes().length, 0,
        mode + ': the main surface must not tag an embedded root or its own wrappers');
      for (const stop of embeddedBoot.cleanups) stop();
    }
    assert.equal(embedded.factory.getAttribute('data-dshm-native-region-target'), null);
  }

  // 会话 id 缺失：不进入等待、不排重试。
  reset();
  const missing = boot(source, 'conversation-body', {
    globals: {
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => { throw new Error('missing-session must not schedule a retry'); },
      clearTimeout: () => {},
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  snapshot = missing.api.snapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.error, 'missing-session');
}

/*
 * 会话整域回退面宿主（DesktopConversationRegionSurface.ets）行为门禁：
 *   · 提取真实 ArkTS 方法与顶层解析 / 可见性函数，在 vm 里用同步 timer / thenable 驱动；
 *   · bodyRegistered 真值表：ready=false 但 sessionId 命中且 regionBody=true 仍要上报挂载；
 *     空 / 错会话、空 origin、readyDoc=false、失效文档（epoch 变化 / 已卸载）一律拒绝；
 *   · 导航代数独立于文档代数：about:blank 的 onPageBegin（只增 documentEpoch）不得撤掉待执行
 *     导航；切换 / reload / 卸载撤销旧导航、轮询并撤回已上报的正文信号。
 */
function checkConversationRegionSurfaceBehavior(regionSource = conversationRegionSurface) {
  const methods = arkMethodMap(regionSource);
  const closure = arkMethodClosure(methods, ['aboutToAppear', 'aboutToDisappear', 'reload', 'navigate', 'poll']);
  for (const name of ['aboutToAppear', 'aboutToDisappear', 'reload', 'navigate', 'poll',
    'withdrawBodyRegistration', 'cancelNavigate', 'stopPolling', 'report', 'acceptDocument']) {
    assert.ok(closure.some((method) => method.name === name),
      'conversation region behavior gate must extract method: ' + name);
  }
  const topLevel = ['emptyDesktopConversationRegionSnapshot', 'parseDesktopConversationRegionSnapshot',
    'desktopConversationRegionVisible'].map((name) => {
    const start = regionSource.indexOf('function ' + name + '(');
    assert.ok(start >= 0, 'conversation region helper must stay extractable: ' + name);
    const end = arkBalanced(regionSource, regionSource.indexOf('{', start), '{', '}');
    assert.ok(end > start, 'conversation region helper must stay balanced: ' + name);
    return regionSource.slice(start, end + 1);
  });
  const timers = new Map();
  let nextTimerId = 1;
  const constants = Object.assign({}, arkSimpleConstants(regionSource), {
    parseJson: (text) => { try { return JSON.parse(text); } catch (error) { return undefined; } },
    getBoolean: (root, key) => (root !== null && typeof root === 'object' && typeof root[key] === 'boolean'
      ? root[key] : undefined),
    getString: (root, key) => (root !== null && typeof root === 'object' && typeof root[key] === 'string'
      ? root[key] : undefined),
    url: { URL: { parseURL: (href) => {
      const parsed = new URL(href);
      return { protocol: parsed.protocol, origin: parsed.origin };
    } } },
    desktopNativePluginTarget: (value) => (typeof value === 'string' ? value.split('#')[0] : ''),
    desktopNativePluginOrigin: (value) => {
      try { return typeof value === 'string' && value.length > 0 ? new URL(value).origin : ''; } catch (error) { return ''; }
    },
    setTimeout: (run, ms) => { const id = nextTimerId++; timers.set(id, { run, ms, cleared: false }); return id; },
    clearTimeout: (id) => { const timer = timers.get(id); if (timer !== undefined) timer.cleared = true; },
    regionThenable: (text) => ({ then: (run) => { run(text); return { catch() {} }; } }),
  });
  const harnessSource = [
    'class RegionSurfaceHarness {',
    '  constructor() {',
    '    this.alive = false; this.attached = false; this.readyDoc = false; this.documentEpoch = 0;',
    '    this.navigateGeneration = 0; this.navigateTimer = -1; this.pollTimer = -1; this.visible = false;',
    '    this.reportedPlugin = ""; this.reportedBodyRegistered = false; this.target = ""; this.origin = "";',
    '    this.sessionId = ""; this.mode = ""; this.launchUrl = "";',
    '    this.readyCalls = []; this.bodyCalls = []; this.loads = []; this.scripts = [];',
    '    this.nextText = ""; this.onScript = null;',
    '    this.onRegionReady = (ready, slot, plugin) => { this.readyCalls.push([ready, slot, plugin]); };',
    '    this.onRegionBodyRegistered = (registered) => { this.bodyCalls.push(registered); };',
    '    this.controller = {',
    '      loadUrl: (href) => { this.loads.push(href); },',
    '      runJavaScript: (script) => {',
    '        this.scripts.push(script);',
    '        if (this.onScript !== null) this.onScript(this);',
    '        return regionThenable(typeof this.nextText === "function" ? this.nextText(this) : this.nextText);',
    '      },',
    '    };',
    '  }',
    ...closure.map((method) => method.text),
    '}',
    ...topLevel,
    '({ Harness: RegionSurfaceHarness, parse: parseDesktopConversationRegionSnapshot, visible: desktopConversationRegionVisible })',
  ].join('\n');
  let model;
  try {
    model = runInNewContext(stripTypeScriptTypes(harnessSource, { mode: 'strip' }), constants, { timeout: 3000 });
  } catch (error) {
    assert.fail('conversation region surface methods must compile after extraction: ' + error.message);
  }
  const { Harness, parse, visible } = model;
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const snapshotText = (fields) => JSON.stringify(Object.assign({
    ready: false, error: 'region-native-fallback', regionSlot: 'conversation-header', regionPlugin: '',
    sessionId: 's1', regionBody: false,
  }, fields));
  const live = (fields = {}) => {
    const harness = new Harness();
    harness.sessionId = 's1';
    harness.origin = 'https://origin';
    harness.alive = true;
    harness.readyDoc = true;
    Object.assign(harness, fields);
    return harness;
  };

  // 解析归一化：坏形状 / 空串 / null / 非布尔一律空快照；双层字符串化照常解析。
  const emptySnapshot = { ready: false, error: '', slot: '', plugin: '', sessionId: '', bodyRegistered: false };
  assert.deepEqual(plain(parse('not-json')), emptySnapshot);
  assert.deepEqual(plain(parse('null')), emptySnapshot);
  const parsed = parse(snapshotText({ ready: true, regionSlot: 'conversation-body', regionPlugin: 'qa', regionBody: true }));
  assert.equal(parsed.ready, true); assert.equal(parsed.slot, 'conversation-body');
  assert.equal(parsed.plugin, 'qa'); assert.equal(parsed.sessionId, 's1'); assert.equal(parsed.bodyRegistered, true);
  assert.equal(parse(snapshotText({ regionBody: 'yes' })).bodyRegistered, false);
  assert.equal(parse(JSON.stringify(snapshotText({ regionBody: true }))).bodyRegistered, true,
    'double-encoded snapshot text must still parse');

  // 可见性真值表：ready=false / 空会话（宿主或快照）/ 错会话均不露出。
  assert.equal(visible({ ready: false, sessionId: 's1' }, 's1'), false);
  assert.equal(visible({ ready: true, sessionId: '' }, ''), false);
  assert.equal(visible({ ready: true, sessionId: 's1' }, ''), false);
  assert.equal(visible({ ready: true, sessionId: 's2' }, 's1'), false);
  assert.equal(visible({ ready: true, sessionId: 's1' }, 's2'), false);
  assert.equal(visible({ ready: true, sessionId: 's1' }, 's1'), true);

  // bodyRegistered 真值表（同源有效文档 + 宿主非空会话逐字命中，不依赖整域 ready）。
  const bodyCases = [
    ['ready=false but session hit and regionBody=true still mounts', {}, { ready: false, regionBody: true }, true],
    ['ready=true with regionBody=true also reports', {}, { ready: true, regionBody: true, regionPlugin: 'qa' }, true],
    ['regionBody=false stays unmounted', {}, { ready: false, regionBody: false }, false],
    ['wrong session is rejected even with regionBody=true', {}, { sessionId: 'other', regionBody: true }, false],
    ['empty snapshot session is rejected', {}, { sessionId: '', regionBody: true }, false],
    ['empty host session is rejected even when both sides are empty', { sessionId: '' }, { sessionId: '', regionBody: true }, false],
    ['empty origin is rejected', { origin: '' }, { regionBody: true }, false],
  ];
  for (const [label, fields, snapshotFields, expected] of bodyCases) {
    const harness = live(fields);
    harness.nextText = snapshotText(snapshotFields);
    harness.poll();
    assert.deepEqual(plain(harness.bodyCalls), expected ? [true] : [], label);
  }
  // 只在变化时上报：重复 true 不重复回调；true -> false 立即撤回。
  const steady = live();
  steady.nextText = snapshotText({ regionBody: true });
  steady.poll(); steady.poll();
  assert.deepEqual(plain(steady.bodyCalls), [true], 'body registration must only report on change');
  assert.equal(steady.readyCalls.length, 0, 'ready=false must never light the whole-region ready signal');
  steady.nextText = snapshotText({ regionBody: false });
  steady.poll();
  assert.deepEqual(plain(steady.bodyCalls), [true, false], 'withdrawing regionBody must report false');
  // 失效文档：readyDoc=false 连脚本都不跑；在途回调遇到文档代数变化 / 卸载一律丢弃。
  const unready = live({ readyDoc: false });
  unready.nextText = snapshotText({ regionBody: true });
  const timersBeforeUnready = timers.size;
  unready.poll();
  assert.equal(unready.scripts.length, 0, 'poll must not query an unready document');
  assert.equal(timers.size, timersBeforeUnready, 'unready poll must not schedule a retry');
  const stale = live();
  stale.nextText = snapshotText({ regionBody: true });
  stale.onScript = (harness) => { harness.documentEpoch++; };
  stale.poll();
  assert.deepEqual(plain(stale.bodyCalls), [], 'stale document callbacks must be dropped');
  assert.equal(stale.readyCalls.length, 0);
  const gone = live();
  gone.nextText = snapshotText({ ready: true, regionBody: true, regionPlugin: 'qa' });
  gone.onScript = (harness) => { harness.alive = false; };
  gone.poll();
  assert.deepEqual(plain(gone.bodyCalls), [], 'callbacks after unmount must be dropped');
  assert.equal(gone.readyCalls.length, 0);

  // 导航：about:blank 的文档开始（只增 documentEpoch）不得取消待执行导航。
  const pageBeginAnchor = '.onPageBegin((_event: OnPageBeginEvent): void => {';
  const pageBeginStart = regionSource.indexOf(pageBeginAnchor);
  assert.ok(pageBeginStart >= 0, 'conversation region surface must keep its onPageBegin handler');
  const pageBeginEnd = arkBalanced(regionSource, regionSource.indexOf('{', pageBeginStart), '{', '}');
  const pageBegin = regionSource.slice(pageBeginStart, pageBeginEnd + 1);
  assert.equal(pageBegin.includes('cancelNavigate'), false,
    'onPageBegin must not cancel the pending navigation (about:blank start would strand the page)');
  assert.ok(pageBegin.includes('this.documentEpoch++;') && pageBegin.includes('this.readyDoc = false;') &&
    pageBegin.includes('this.withdrawBodyRegistration();'),
    'onPageBegin must invalidate the old document and withdraw its body signal');

  const nav = new Harness();
  nav.sessionId = 's1';
  nav.launchUrl = 'https://origin/one#frag';
  nav.aboutToAppear();
  assert.equal(nav.target, 'https://origin/one'); assert.equal(nav.origin, 'https://origin');
  nav.attached = true;
  nav.navigate();
  const firstTimer = timers.get(nav.navigateTimer);
  assert.ok(firstTimer !== undefined && firstTimer.cleared === false, 'navigate must schedule a delayed load');
  nav.documentEpoch++;   // about:blank 的 onPageBegin
  assert.equal(timers.get(nav.navigateTimer).cleared, false, 'document epoch must be independent of navigation');
  firstTimer.run();
  assert.deepEqual(plain(nav.loads), ['https://origin/one'], 'about:blank start must not strand the target navigation');

  // 旧导航在切换 / reload 后撤销；已上报正文信号与 ready 一并撤回。
  nav.readyDoc = true;
  nav.nextText = snapshotText({ ready: true, regionBody: true, regionPlugin: 'qa' });
  nav.poll();
  assert.deepEqual(plain(nav.readyCalls), [[true, 'conversation-header', 'qa']]);
  assert.deepEqual(plain(nav.bodyCalls), [true]);
  nav.navigate();
  const staleNavTimer = timers.get(nav.navigateTimer);
  nav.launchUrl = 'https://origin/two';
  nav.reload();
  assert.equal(staleNavTimer.cleared, true, 'reload must clear the old navigation timer');
  assert.deepEqual(plain(nav.readyCalls[nav.readyCalls.length - 1]), [false, '', ''], 'reload must withdraw ready');
  assert.deepEqual(plain(nav.bodyCalls), [true, false], 'reload must withdraw the body registration');
  const switchedTimer = timers.get(nav.navigateTimer);
  assert.ok(switchedTimer !== undefined && switchedTimer.cleared === false);
  staleNavTimer.run();
  assert.deepEqual(plain(nav.loads), ['https://origin/one'], 'a superseded navigation must never load the old target');
  switchedTimer.run();
  assert.deepEqual(plain(nav.loads), ['https://origin/one', 'https://origin/two']);

  // 卸载撤销待执行导航、停止轮询，并撤回已上报的正文 / ready 信号。
  nav.readyDoc = true;
  nav.nextText = snapshotText({ ready: true, regionBody: true, regionPlugin: 'qa' });
  nav.poll();
  assert.equal(nav.bodyCalls[nav.bodyCalls.length - 1], true);
  const livePollTimer = timers.get(nav.pollTimer);
  assert.ok(livePollTimer !== undefined && livePollTimer.cleared === false && livePollTimer.ms === constants.REGION_SETTLE_MS,
    'a settled poll must schedule the next poll');
  nav.navigate();
  const dyingTimer = timers.get(nav.navigateTimer);
  nav.aboutToDisappear();
  assert.equal(dyingTimer.cleared, true, 'unmount must clear the pending navigation timer');
  assert.equal(nav.alive, false); assert.equal(nav.attached, false); assert.equal(nav.readyDoc, false);
  assert.deepEqual(plain(nav.readyCalls[nav.readyCalls.length - 1]), [false, '', ''], 'unmount must withdraw ready');
  assert.equal(nav.bodyCalls[nav.bodyCalls.length - 1], false, 'unmount must withdraw the body registration');
  const loadsBeforeDyingRun = nav.loads.length;
  dyingTimer.run();
  assert.equal(nav.loads.length, loadsBeforeDyingRun, 'unmounted surface must not navigate');
  assert.equal(nav.navigateTimer, -1);
  assert.equal(livePollTimer.cleared, true, 'unmount must stop the polling timer');
  assert.equal(nav.pollTimer, -1);
}

/*
 * 会话消息流缺口（flow / text-interaction / markdown.fence，生产 client.js 能力）：
 *   · CSS：regionRule() 必须为 conversation-header / conversation-body 各生成完整合法规则
 *     （逐条 html[...] {decls}），不能再用逗号拼接导致第二条规则被浏览器丢弃；消息流目标规则
 *     同样两种模式齐全且保留原版滚动容器视口语义；
 *   · 选座：conversation.chat.flow（single）/ text-interaction（keyed）/ markdown.fence（hoc）
 *     只有第三方胜出注册 + 当前注入会话唯一正文根 + 唯一消息列/flow 槽 + 唯一滚动容器才命中；
 *   · stock 默认原生：官方前缀 / 内置模块 / 未胜出 / 第三方但空内容 / 显式 stock fence 标记
 *     全部退回 region-native-fallback，不写任何选座属性；
 *   · 会话隔离：别的会话根 / 嵌套子会话 / 多消息列 / 多 flow 槽 / 隐藏根不命中；
 *   · body 不包含输入 / 标题：目标只能是原版 ChatView 滚动容器，输入区与标题节点绝不打标，
 *     也不在目标子树内；卸载时双标记（region-target / chat-flow-target）一并摘除。
 */
function checkConversationChatFlow(source) {
  assert.ok(source.includes('const CHAT_FLOW_SLOT = \'conversation.chat.flow\';'),
    'production client must carry the chat flow gap slot model');
  assert.ok(source.includes('function chatFlowGapTarget(ctx, sessionId)'),
    'production client must carry chatFlowGapTarget');
  assert.ok(source.includes("const CHAT_FLOW_TARGET_ATTR = 'data-dshm-native-chat-flow-target';"),
    'production client must carry the chat flow target marker');
  // 原版 ChatGroupSeat.tsx:206 的步骤过程内容 <div data-step-process-content data-chat-flow="">
  // 是真实消息列内部的子层，不是第二条消息列。选择器写法不固定（可在选择器内排除，
  // 也可在查询 / 归属判定阶段过滤），这里只检查真实排除机制存在，实际行为由下方
  // step-process 正反夹具验证：不得因写法变化误报，也不能漏掉排除。
  const columnSelectorMatch = /const CHAT_FLOW_COLUMN_SELECTOR = '([^']*)';/.exec(source);
  assert.ok(columnSelectorMatch !== null,
    'production client must define the chat-flow message column selector');
  assert.ok(columnSelectorMatch[1].includes('[data-chat-flow]'),
    'the chat-flow message column selector must anchor on stock [data-chat-flow]');
  assert.ok(source.includes('data-step-process-content'),
    'production client must recognize the stock [data-step-process-content] chat-flow sublayer');
  const stepProcessGuarded = columnSelectorMatch[1].includes(':not([data-step-process-content])')
    || (source.includes('function conversationNodeInProcessContent(node)')
      && /function queryConversationRoot\([^)]*\)[\s\S]*?conversationNodeInProcessContent\(/.test(source)
      && /function chatFlowAreaFor\([^)]*\)[\s\S]*?conversationNodeInProcessContent\(/.test(source));
  assert.ok(stepProcessGuarded,
    'the chat-flow message column selection must exclude nested [data-step-process-content] chat-flow sublayers');

  const parseCssRules = (css) => {
    const rules = [];
    let index = 0;
    const length = css.length;
    const skipSpace = () => { while (index < length && /\s/.test(css[index])) index += 1; };
    while (true) {
      skipSpace();
      if (index >= length) break;
      let selector = '';
      while (index < length && css[index] !== '{') {
        const ch = css[index];
        if (ch === '}' || ch === ';') {
          throw new Error('malformed CSS near offset ' + index + ': unexpected ' + JSON.stringify(ch) +
            ' before rule block');
        }
        selector += ch;
        index += 1;
      }
      if (index >= length) throw new Error('malformed CSS: rule selector without declaration block');
      selector = selector.trim();
      if (selector.length === 0) throw new Error('malformed CSS: empty selector');
      const splicedByComma = selector.startsWith(',') || selector.endsWith(',') || /,\s*,/.test(selector);
      if (splicedByComma) selector = selector.replace(/^[,\s]+/, '').trim();
      if (selector.length === 0) throw new Error('malformed CSS: empty selector after comma');
      if (selector.includes('}')) throw new Error('malformed CSS: rule splice in selector: ' + selector);
      index += 1;
      let depth = 1;
      let declarations = '';
      let quote = '';
      while (index < length) {
        const ch = css[index];
        if (quote.length > 0) {
          declarations += ch;
          if (ch === quote) quote = '';
          index += 1;
          continue;
        }
        if (ch === '"' || ch === "\'") {
          quote = ch;
          declarations += ch;
          index += 1;
          continue;
        }
        if (ch === '{') throw new Error('malformed CSS: nested block in declarations of ' + selector);
        if (ch === '}') {
          depth -= 1;
          index += 1;
          if (depth === 0) break;
          declarations += ch;
          continue;
        }
        declarations += ch;
        index += 1;
      }
      if (depth !== 0) throw new Error('malformed CSS: unterminated declaration block for ' + selector);
      rules.push({ selector, declarations: declarations.trim(), spliced: splicedByComma });
    }
    return rules;
  };

  const styleTags = [];
  const cssState = boot(source, 'conversation-body', {
    documentHead: {
      appendChild: (tag) => { styleTags.push(tag); return tag; },
      removeChild: () => {},
    },
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 'fixture-session',
      __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
      setTimeout: () => 1,
      clearTimeout: () => {},
    },
    ctx: { slots: { entriesOfSlot: () => [], entries: () => [], subscribe: () => () => {} } },
  });
  const css = styleTags.map((tag) => tag.textContent).filter((text) => typeof text === 'string').join('\n');
  assert.ok(css.length > 0, 'conversation region must inject its stylesheet');
  for (const stop of cssState.cleanups) stop();

  const rules = parseCssRules(css);
  const splitSelectorList = (selector) => {
    const parts = [];
    let current = '';
    let depth = 0;
    let quote = '';
    for (let index = 0; index < selector.length; index += 1) {
      const ch = selector[index];
      if (quote.length > 0) {
        current += ch;
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
      if (ch === '[' || ch === '(') { depth += 1; current += ch; continue; }
      if (ch === ']' || ch === ')') { depth = Math.max(0, depth - 1); current += ch; continue; }
      if (ch === ',' && depth === 0) {
        if (current.trim().length > 0) parts.push(current.trim());
        current = '';
        continue;
      }
      current += ch;
    }
    if (current.trim().length > 0) parts.push(current.trim());
    return parts;
  };
  const headerPrefix = 'html[data-dshm-native-plugin-surface="conversation-header"]';
  const bodyPrefix = 'html[data-dshm-native-plugin-surface="conversation-body"]';
  const isRegionScoped = (part) => part.startsWith(headerPrefix) || part.startsWith(bodyPrefix);
  const headerActionsSelector = '[data-slot="conversation.session.header.actions"]';
  // regionRule 必须把后缀里的逗号选择器列表逐项限定在会话区域模式内；
  // 任何未带 mode 前缀的通用 html[data-dshm-native-plugin-surface] 或裸选择器都会
  // 泄漏到 session-header / sidebar-slot 等其他模式，把 header.actions 等节点隐藏。
  for (const rule of rules) {
    const selectors = splitSelectorList(rule.selector);
    const touchesRegion = selectors.some((part) => isRegionScoped(part)
      || part.includes('[data-dshm-native-region-target]')
      || part.includes('[data-dshm-native-chat-flow-target]')
      || part.includes(headerActionsSelector));
    if (!touchesRegion) continue;
    for (const part of selectors) {
      assert.ok(isRegionScoped(part),
        'conversation region rules must scope every selector to conversation-header/body only; ' +
        'unscoped or generic-surface selector would leak to other modes and hide header.actions: ' + part);
    }
  }
  for (const rule of rules) {
    for (const part of splitSelectorList(rule.selector)) {
      if (!part.includes(headerActionsSelector)) continue;
      assert.ok(isRegionScoped(part),
        'header.actions may only be hidden inside conversation region modes, never leaked to other modes: ' + part);
    }
  }
  const regionSelectors = { header: new Map(), body: new Map() };
  const recordRegionSelector = (mode, suffix, declarations) => {
    const map = regionSelectors[mode];
    if (!map.has(suffix)) map.set(suffix, []);
    map.get(suffix).push(declarations);
  };
  let regionSelectorCount = 0;
  for (const rule of rules) {
    const selectors = splitSelectorList(rule.selector);
    const headerSelectors = selectors.filter((part) => part.startsWith(headerPrefix));
    const bodySelectors = selectors.filter((part) => part.startsWith(bodyPrefix));
    if (headerSelectors.length === 0 && bodySelectors.length === 0) continue;
    assert.equal(rule.spliced, false,
      'regionRule must emit a complete valid CSS rule, not a comma-spliced rule after a previous block: ' +
      rule.selector);
    assert.ok(rule.declarations.length > 0, 'region rule must carry declarations: ' + rule.selector);
    for (const part of headerSelectors) {
      recordRegionSelector('header', part.slice(headerPrefix.length), rule.declarations);
      regionSelectorCount += 1;
    }
    for (const part of bodySelectors) {
      recordRegionSelector('body', part.slice(bodyPrefix.length), rule.declarations);
      regionSelectorCount += 1;
    }
  }
  assert.ok(regionSelectorCount >= 14,
    'regionRule must emit complete rules for every conversation region rule in both modes, saw ' +
    regionSelectorCount + ' scoped selectors');
  assert.ok(regionSelectors.header.size >= 5,
    'regionRule must emit the shared conversation region rules for conversation-header, saw ' +
    regionSelectors.header.size);
  for (const [suffix, headerDeclarations] of regionSelectors.header) {
    const bodyDeclarations = regionSelectors.body.get(suffix);
    assert.ok(Array.isArray(bodyDeclarations) && bodyDeclarations.length > 0,
      'conversation-body must carry the same rule as conversation-header for ' + suffix);
    assert.deepEqual(headerDeclarations, bodyDeclarations,
      'both conversation region modes must share identical declarations for ' + suffix);
  }
  // 消息流专属规则只能挂在 conversation-body 且必须带 :has(chat-flow-target) 门，
  // 不得经 regionRule 或逗号拼接泄漏到 conversation-header / 其他表面模式。
  for (const rule of rules) {
    for (const part of splitSelectorList(rule.selector)) {
      if (!part.includes('[data-dshm-native-chat-flow-target]')
        && !part.includes(':has([data-dshm-native-chat-flow-target])')) continue;
      assert.ok(part.startsWith(bodyPrefix) &&
        part.includes(':has([data-dshm-native-chat-flow-target])') &&
        !part.startsWith(headerPrefix),
        'chat-flow rules must stay gated to conversation-body + chat-flow target only: ' + part);
    }
  }
  for (const suffix of regionSelectors.body.keys()) {
    if (regionSelectors.header.has(suffix)) continue;
    assert.ok(suffix.includes(':has([data-dshm-native-chat-flow-target])'),
      'body-only region rules must be gated by :has([data-dshm-native-chat-flow-target]): ' + suffix);
  }
  const declarationsForShared = (suffix, message) => {
    const declarations = regionSelectors.header.get(suffix);
    assert.ok(Array.isArray(declarations) && declarations.length > 0, message);
    return declarations.join('\n');
  };
  const chatFlowGate = ':has([data-dshm-native-chat-flow-target])';
  const bodyOnlyRules = [...regionSelectors.body.entries()].filter(([suffix]) =>
    suffix.startsWith(chatFlowGate));
  assert.ok(bodyOnlyRules.length >= 4,
    'chat-flow body rules must be emitted for the chat-flow target, saw ' + bodyOnlyRules.length);
  const chatFlowTargetSuffix = [...regionSelectors.body.keys()].find((suffix) =>
    suffix.startsWith(chatFlowGate) &&
    suffix.includes('[data-dshm-native-region-target][data-dshm-native-chat-flow-target]'));
  assert.ok(chatFlowTargetSuffix !== undefined,
    'conversation-body must carry a chat-flow target rule gated on the chat-flow target marker');
  const chatFlowDeclarations = regionSelectors.body.get(chatFlowTargetSuffix).join('\n');
  const declarationValues = (declarations, property) => {
    const values = [];
    for (const segment of declarations.split(';')) {
      const colon = segment.indexOf(':');
      if (colon < 0) continue;
      if (segment.slice(0, colon).trim().toLowerCase() !== property) continue;
      values.push(segment.slice(colon + 1).trim().toLowerCase());
    }
    return values;
  };
  // 原版文字抗锯齿要求（见 ../mm-lcd18.txt）：消息流滚动目标必须脱离 fixed 合成层，
  // 使用 position:absolute!important 与 z-index:auto!important；其余会话区域保持 fixed。
  assert.deepEqual(declarationValues(chatFlowDeclarations, 'position'), ['absolute!important'],
    'chat-flow target must use position:absolute!important for stock text antialiasing');
  assert.deepEqual(declarationValues(chatFlowDeclarations, 'z-index'), ['auto!important'],
    'chat-flow target must use z-index:auto!important (no elevated stacking layer)');
  for (const mode of ['header', 'body']) {
    const sharedRegionDeclarations = regionSelectors[mode].get(' [data-dshm-native-region-target]');
    assert.ok(Array.isArray(sharedRegionDeclarations) && sharedRegionDeclarations.length > 0,
      'shared region target rule must exist for ' + mode);
    const sharedJoined = sharedRegionDeclarations.join('\n');
    assert.deepEqual(declarationValues(sharedJoined, 'position'), ['fixed!important'],
      'non-chat-flow region targets must keep position:fixed!important: ' + mode);
    assert.equal(/position\s*:\s*absolute/i.test(sharedJoined), false,
      'non-chat-flow region targets must not become absolute: ' + mode);
  }
  assert.ok(/overflow-y\s*:\s*auto\s*!important/i.test(chatFlowDeclarations),
    'chat-flow target must keep vertical scrolling on the stock scroll container');
  assert.ok(/overscroll-behavior\s*:\s*contain\s*!important/i.test(chatFlowDeclarations),
    'chat-flow target must contain overscroll');
  assert.ok(/touch-action\s*:\s*pan-y/i.test(chatFlowDeclarations),
    'chat-flow target must allow vertical panning');
  assert.ok(/padding\s*:\s*16px\s+calc\(/i.test(chatFlowDeclarations),
    'chat-flow target must preserve the stock padding clearance');
  assert.ok(/visibility\s*:\s*visible\s*!important/i.test(chatFlowDeclarations),
    'chat-flow target itself must stay visible');
  const isolationSuffix = ' body *:not([data-dshm-native-region-target]):not([data-dshm-native-region-target] *)';
  const isolationDeclarations = declarationsForShared(isolationSuffix,
    'region isolation rule must be a complete rule in both modes');
  assert.ok(/visibility\s*:\s*hidden\s*!important/i.test(isolationDeclarations),
    'region isolation must keep visibility:hidden!important');
  // body 不包含输入 / 标题：消息流目标模式下 Web composer / 会话标题必须按原版语义锚点
  // 用完整规则 display:none + visibility:hidden 隔离；绝不能无差别隐藏第三方自己的
  // textarea / contenteditable 控件。逐 token 校验语义锚点覆盖，另外禁止宽泛标签/属性选择器。
  const hideBodyRules = bodyOnlyRules.filter(([, declarations]) => declarations.some((ruleDeclarations) =>
    /display\s*:\s*none\s*!important/i.test(ruleDeclarations) &&
    /visibility\s*:\s*hidden\s*!important/i.test(ruleDeclarations)));
  assert.ok(hideBodyRules.length > 0,
    'conversation-body chat-flow mode must emit an input/title isolation rule');
  const semanticHideAnchors = ['[data-composer-seat]', '[data-conversation-region="composer"]',
    '[data-slot="conversation.composer"]', '[data-slot="conversation.composer.bar"]',
    '[data-slot="conversation.header"]', '[data-slot="conversation.session.header"]',
    '[data-conversation-header-leading]', '[data-dshm-session-header-utilities]',
    '[data-conversation-header-corner]', '[data-conversation-tabs]', headerActionsSelector];
  for (const token of semanticHideAnchors) {
    const covered = hideBodyRules.some(([suffix]) => suffix.includes(token));
    assert.ok(covered,
      'input/title isolation rule must cover the stock semantic anchor ' + token +
      ' inside the chat-flow guarded body mode');
  }
  for (const [suffix] of bodyOnlyRules) {
    assert.equal(/(^|[^a-z0-9_-])textarea([^a-z0-9_-]|$)/i.test(suffix), false,
      'chat-flow body rules must not hide third-party textarea controls by a bare tag selector: ' + suffix);
    assert.equal(/\bcontenteditable\b/i.test(suffix), false,
      'chat-flow body rules must not hide third-party contenteditable controls by a generic attribute selector: ' + suffix);
  }
  const headerActionsHide = hideBodyRules.filter(([suffix]) => suffix.includes(headerActionsSelector));
  assert.ok(headerActionsHide.length > 0,
    'chat-flow body mode must hide Web header.actions inside the scoped region rule');
  assert.equal([...regionSelectors.header.keys()].some((suffix) => suffix.includes(headerActionsSelector)), false,
    'header.actions must not be hidden by conversation-header region rules');

  // 消息流内代码块横幅（原版 sticky 工具栏包装层）：嵌入滚动后必须提升为独立合成层，
  // 复现原版灰度抗锯齿；只允许命中 conversation-body + 真实 chat-flow 目标内部
  // 直接承载横幅的包装层，且只能写 transform:translateZ(0)!important，不得改动 sticky 定位，
  // 也不得经 header / 其他表面模式 / 逗号列表 / 裸选择器逸出范围。
  const bannerGate = '[data-code-block-banner]';
  const bannerSuffix = chatFlowGate +
    ' [data-dshm-native-region-target][data-dshm-native-chat-flow-target] *:has(> [data-code-block-banner])';
  const bannerDeclarations = [];
  for (const rule of rules) {
    const selectors = splitSelectorList(rule.selector);
    for (const part of selectors) {
      if (!part.includes(bannerGate)) continue;
      assert.equal(rule.spliced, false,
        'code-block banner compositing rule must be a complete CSS rule, not comma-spliced: ' + rule.selector);
      assert.equal(selectors.length, 1,
        'code-block banner compositing rule must not share a selector list that can leak scope: ' + rule.selector);
      assert.equal(part, bodyPrefix + bannerSuffix,
        'code-block banner compositing rule must stay scoped to conversation-body + chat-flow target ' +
        '*:has(> [data-code-block-banner]) only: ' + part);
      bannerDeclarations.push(rule.declarations);
    }
  }
  assert.equal(bannerDeclarations.length, 1,
    'conversation-body chat-flow mode must emit exactly one code-block banner compositing rule, saw ' +
    bannerDeclarations.length);
  const bannerDeclaration = bannerDeclarations[0];
  const bannerSegments = bannerDeclaration.split(';').map((segment) => segment.trim()).filter((segment) => segment.length > 0);
  assert.deepEqual(bannerSegments.map((segment) => segment.split(':')[0].trim().toLowerCase()), ['transform'],
    'code-block banner compositing rule must declare only transform and must not alter sticky positioning: ' +
    bannerDeclaration);
  assert.deepEqual(declarationValues(bannerDeclaration, 'transform'), ['translatez(0)!important'],
    'code-block banner wrapper must keep transform:translateZ(0)!important for stock text antialiasing: ' +
    bannerDeclaration);

  // ── 真实形状虚拟 DOM：main.conversation > [data-conversation-content] > scroll > column[data-chat-flow]，
  //    同根带原生标题与输入区，供会话隔离 / body 不含输入标题 / 空态行为验证。 ──
  const parseCompound = (compound) => {
    let rest = compound.trim();
    let tag = '';
    const tagMatch = /^([A-Za-z][\w-]*|\*)/.exec(rest);
    if (tagMatch !== null) { tag = tagMatch[1].toLowerCase(); rest = rest.slice(tagMatch[0].length); }
    const attrs = [];
    const notAttrs = [];
    while (rest.length > 0) {
      if (rest.startsWith(':not(')) {
        const close = rest.indexOf(')');
        if (close < 0) return null;
        const inner = parseCompound(rest.slice(5, close));
        if (inner === null || inner.tag.length > 0 || inner.attrs.length === 0 || inner.notAttrs.length > 0) return null;
        notAttrs.push(...inner.attrs);
        rest = rest.slice(close + 1);
        continue;
      }
      const match = /^\[([^\]=~^$*|]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
      if (match === null) return null;
      attrs.push({ name: match[1].trim(), value: match[2] ?? match[3] ?? match[4] });
      rest = rest.slice(match[0].length);
    }
    return { tag, attrs, notAttrs };
  };
  const matchesSelector = (node, selector) => String(selector).split(',').some((part) => {
    const compound = parseCompound(part);
    if (compound === null) return false;
    if (compound.tag.length > 0 && compound.tag !== '*' &&
      node.tagName.toLowerCase() !== compound.tag) return false;
    for (const attr of compound.attrs) {
      if (!node.hasAttribute(attr.name)) return false;
      if (attr.value !== undefined && node.getAttribute(attr.name) !== attr.value) return false;
    }
    for (const attr of compound.notAttrs) {
      if (node.hasAttribute(attr.name)) return false;
    }
    return true;
  });
  const buildDom = () => {
    const body = (() => {
      const attributes = new Map();
      const node = {
        tagName: 'BODY', id: '', parentElement: null, parentNode: null, children: [],
        style: { display: 'block', visibility: 'visible' }, textContent: '',
        getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
        setAttribute: (name, value) => { attributes.set(name, String(value)); },
        removeAttribute: (name) => { attributes.delete(name); },
        hasAttribute: (name) => attributes.has(name),
      };
      return node;
    })();
    const roots = [];
    const makeNode = (tag, attrs = {}, settings = {}) => {
      const attributes = new Map(Object.entries(attrs));
      const node = {
        tagName: String(tag).toUpperCase(),
        id: settings.id ?? '',
        parentElement: null,
        parentNode: null,
        children: [],
        style: Object.assign({ display: 'block', visibility: 'visible' }, settings.style ?? {}),
        textContent: settings.text ?? '',
        classList: { add() {}, remove() {}, contains: () => false },
        getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
        setAttribute: (name, value) => { attributes.set(name, String(value)); },
        removeAttribute: (name) => { attributes.delete(name); },
        hasAttribute: (name) => attributes.has(name),
        matches(selector) { return matchesSelector(node, selector); },
        closest(selector) {
          let current = node;
          while (current !== null && current !== undefined) {
            if (typeof current.matches === 'function' && current.matches(selector)) return current;
            current = current.parentElement;
          }
          return null;
        },
        contains(other) {
          let current = other;
          while (current !== null && current !== undefined) {
            if (current === node) return true;
            current = current.parentElement;
          }
          return false;
        },
        querySelectorAll(selector) {
          const out = [];
          const walk = (current) => {
            for (const child of current.children) {
              if (matchesSelector(child, selector)) out.push(child);
              walk(child);
            }
          };
          walk(node);
          return out;
        },
        querySelector(selector) { return node.querySelectorAll(selector)[0] ?? null; },
        getBoundingClientRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      };
      Object.defineProperty(node, 'childElementCount', { get: () => node.children.length });
      return node;
    };
    const append = (parent, child) => {
      parent.children.push(child);
      child.parentElement = parent;
      child.parentNode = parent;
      return child;
    };
    const createTree = (spec = {}) => {
      const session = spec.session ?? 'fixture-session';
      const main = makeNode('div', { 'data-slot': 'main.conversation', 'data-plugin': 'dsh-client-ui-conversation' });
      append(body, main);
      const content = makeNode('div', {
        'data-conversation-content': '',
        'data-conversation-session': session,
      });
      append(main, content);
      const titleWrap = makeNode('header', { 'data-conversation-header': '' });
      const title = makeNode('h1', { 'data-conversation-title': '' }, { text: 'Session title' });
      append(titleWrap, title);
      append(content, titleWrap);
      const composer = makeNode('div', { 'data-conversation-region': 'composer' });
      const input = makeNode('textarea', { 'data-composer-seat': '' });
      append(composer, input);
      const scroll = makeNode('div', { 'data-conversation-overscroll': '' },
        { style: { display: 'block', visibility: 'visible', overflowY: 'auto' } });
      append(content, scroll);
      if (spec.composerInsideScroll === true) append(scroll, composer);
      else append(content, composer);
      const columns = [];
      const flowSlots = [];
      const fenceNodes = [];
      const stepContents = [];
      let stepOnlyRow = null;
      let nestedRefs = null;
      const columnCount = spec.stepProcessOnly === true ? 0 : (spec.columns ?? 1);
      for (let index = 0; index < columnCount; index += 1) {
        const column = makeNode('div', { 'data-chat-flow': '' });
        append(scroll, column);
        columns.push(column);
      }
      let firstHost = columns[0] ?? null;
      if (spec.stepProcessOnly === true) {
        stepOnlyRow = makeNode('div', { 'data-step-process': '' });
        append(scroll, stepOnlyRow);
        firstHost = makeNode('div', { 'data-step-process-content': '', 'data-chat-flow': '' });
        append(stepOnlyRow, firstHost);
        stepContents.push(firstHost);
      }
      if (firstHost !== null) {
        const flowAttrs = { 'data-slot': 'conversation.chat.flow' };
        if (typeof spec.flowPlugin === 'string' && spec.flowPlugin.length > 0) {
          flowAttrs['data-plugin'] = spec.flowPlugin;
        }
        const flowSlot = makeNode('div', flowAttrs, { text: spec.flowText ?? '' });
        if (spec.flowContent === true) {
          append(flowSlot, makeNode('span', { 'data-flow-child': '' }, { text: 'flow content' }));
        }
        append(firstHost, flowSlot);
        flowSlots.push(flowSlot);
        // 原版 ChatGroupSeat.tsx:206：步骤过程内容自身带 [data-step-process-content][data-chat-flow]。
        const stepCount = spec.stepProcessOnly === true ? 0
          : (spec.stepProcess === true ? (spec.stepProcessCount ?? 1) : 0);
        for (let stepIndex = 0; stepIndex < stepCount; stepIndex += 1) {
          const stepBody = makeNode('div', { 'data-step-process': '', 'data-chat-step': String(stepIndex) });
          append(flowSlot, stepBody);
          const stepContent = makeNode('div', {
            'data-step-process-content': '', 'data-chat-flow': '',
          });
          append(stepBody, stepContent);
          append(stepContent, makeNode('div', { 'data-chat-flow-kind': 'assistant-step' }));
          append(stepContent, makeNode('div', { 'data-slot': 'conversation.chat.node' }, { text: 'step content' }));
          stepContents.push(stepContent);
        }
        for (const fenceSpec of (spec.fences ?? [])) {
          const fenceAttrs = { 'data-slot': 'conversation.chat.markdown.fence' };
          if (typeof fenceSpec.plugin === 'string' && fenceSpec.plugin.length > 0) {
            fenceAttrs['data-plugin'] = fenceSpec.plugin;
          }
          const fence = makeNode('div', fenceAttrs, { text: fenceSpec.text ?? '' });
          if (fenceSpec.content === true) append(fence, makeNode('code', {}, { text: 'code' }));
          if (typeof fenceSpec.innerPlugin === 'string' && fenceSpec.innerPlugin.length > 0) {
            append(fence, makeNode('div', {
              'data-slot-children': 'conversation.chat.markdown.fence',
              'data-plugin': fenceSpec.innerPlugin,
            }));
          }
          append(firstHost, fence);
          fenceNodes.push(fence);
        }
        if (spec.nested) {
          const nestedRoot = makeNode('div', {
            'data-conversation-content': '',
            'data-conversation-session': spec.nested.session ?? 'child-session',
          });
          append(firstHost, nestedRoot);
          const nestedScroll = makeNode('div', { 'data-conversation-overscroll': '' },
            { style: { display: 'block', visibility: 'visible', overflowY: 'auto' } });
          append(nestedRoot, nestedScroll);
          const nestedColumn = makeNode('div', { 'data-chat-flow': '' });
          append(nestedScroll, nestedColumn);
          const nestedFlow = makeNode('div', { 'data-slot': 'conversation.chat.flow' }, { text: 'nested flow' });
          append(nestedColumn, nestedFlow);
          const nestedFences = [];
          for (const fenceSpec of (spec.nested.fences ?? [])) {
            const fenceAttrs = { 'data-slot': 'conversation.chat.markdown.fence' };
            if (typeof fenceSpec.plugin === 'string' && fenceSpec.plugin.length > 0) {
              fenceAttrs['data-plugin'] = fenceSpec.plugin;
            }
            const fence = makeNode('div', fenceAttrs, { text: fenceSpec.text ?? '' });
            if (fenceSpec.content === true) append(fence, makeNode('code', {}, { text: 'code' }));
            append(nestedColumn, fence);
            nestedFences.push(fence);
          }
          nestedRefs = { root: nestedRoot, scroll: nestedScroll, column: nestedColumn,
            flow: nestedFlow, fences: nestedFences };
        }
      }
      roots.push(main);
      return { main, content, scroll, columns, flowSlot: flowSlots[0] ?? null, flowSlots,
        fences: fenceNodes, stepContents, stepOnlyRow, title, titleWrap, composer, input, nested: nestedRefs };
    };
    const queryAll = (selector) => {
      const out = [];
      for (const root of roots) {
        if (matchesSelector(root, selector)) out.push(root);
        out.push(...root.querySelectorAll(selector));
      }
      return out;
    };
    return { body, roots, createTree, queryAll };
  };

  const runFlow = (options = {}) => {
    const dom = buildDom();
    const tree = dom.createTree(options.tree ?? {});
    const foreign = options.foreign ? dom.createTree(options.foreign) : null;
    const fixture = {
      conversationBinding: false,
      documentBody: dom.body,
      globals: {
        __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: options.session ?? 'fixture-session',
        __DSHM_OPEN_WORKSPACE_SESSION__: () => true,
        setTimeout: () => 1,
        clearTimeout: () => {},
      },
      ctx: {
        slots: {
          entriesOfSlot: options.omitEntriesOfSlot ? undefined
            : (name) => (options.ledger && options.ledger[name]) || [],
          entries: (name) => ((options.rawEntries && options.rawEntries[name]) ||
            (options.ledger && options.ledger[name])) || [],
          subscribe: () => () => {},
          inject: (_name, register) => register(),
          register: () => () => {},
        },
      },
      querySelectorAll: (selector) => dom.queryAll(selector),
      querySelector: (selector) => (String(selector).startsWith('style[')
        ? null : (dom.queryAll(selector)[0] ?? null)),
    };
    const state = boot(source, options.mode ?? 'conversation-body', fixture);
    const dispose = () => { for (const stop of state.cleanups) stop(); };
    return { state, tree, foreign, snapshot: state.api.snapshot(), dispose };
  };

  const assertNoMarker = (node, label) => {
    assert.equal(node.getAttribute('data-dshm-native-region-target'), null,
      label + ' must not receive the region target marker');
    assert.equal(node.getAttribute('data-dshm-native-chat-flow-target'), null,
      label + ' must not receive the chat-flow target marker');
  };
  const assertNativeFallback = (run, label) => {
    const snapshot = run.snapshot;
    assert.equal(snapshot.mode, 'conversation-body', label + ': snapshot mode');
    assert.equal(snapshot.ready, false, label + ': must stay native (ready=false)');
    assert.equal(snapshot.error, 'region-native-fallback', label + ': must report native fallback');
    assert.equal(snapshot.regionSlot, '', label + ': must not report a region slot');
    assert.equal(snapshot.regionPlugin, '', label + ': must not report a region plugin');
    assert.equal(snapshot.regionBody, false, label + ': must not report a body takeover');
    assert.equal(snapshot.sessionId, 'fixture-session', label + ': session id stays the injected target');
    assert.equal(snapshot.sections.length, 0, label + ': snapshot sections stay empty');
    assert.equal(snapshot.selected, '', label + ': snapshot selected stays empty');
    assertNoMarker(run.tree.scroll, label + ' scroll container');
    assertNoMarker(run.tree.flowSlot, label + ' flow anchor');
    if (run.tree.columns[0] !== undefined && run.tree.columns[0] !== null) {
      assertNoMarker(run.tree.columns[0], label + ' message column');
    }
    for (const stepContent of (run.tree.stepContents ?? [])) {
      assertNoMarker(stepContent, label + ' step-process chat-flow sublayer');
    }
    assertNoMarker(run.tree.main, label + ' main conversation root');
    assert.equal(run.state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'),
      'conversation-body', label + ': region root mode attribute stays armed');
  };

  // ① stock 默认原生：官方 flow 胜出模块 / 内置模块名即使 DOM 里 flow 有内容，也必须退回原生。
  for (const stockModule of ['dsh-client-ui-chat', '@deepseek-ai/dsh-client-ui-chat', 'dsh-experimental-client-ui-chat']) {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: stockModule, options: { priority: 0 } }] },
      tree: { flowPlugin: stockModule, flowContent: true },
    });
    assertNativeFallback(run, 'stock flow winner ' + stockModule);
    run.dispose();
  }
  // 空账本：三槽都无注册，默认原生；区域槽未出现但聊天区域在屏也必须落 region-native-fallback。
  {
    const run = runFlow({ ledger: {}, tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true } });
    assertNativeFallback(run, 'empty ledger');
    run.dispose();
  }
  // 未胜出：没有 entriesOfSlot 时 entries() 按 priority 升序选 stock ⇒ 高优先级第三方不能点亮。
  {
    const run = runFlow({
      omitEntriesOfSlot: true,
      rawEntries: {
        'conversation.chat.flow': [
          { module: 'third-party-qa', options: { priority: 5 } },
          { module: 'dsh-client-ui-chat', options: { priority: 0 } },
        ],
      },
      tree: { flowPlugin: 'third-party-qa', flowContent: true },
    });
    assertNativeFallback(run, 'unwinning third-party flow');
    run.dispose();
  }
  // abdicated 条目不是有效胜出者。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa', abdicated: true }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true },
    });
    assertNativeFallback(run, 'abdicated flow entry');
    run.dispose();
  }
  // 空态：第三方 flow 胜出但锚点空（无子节点且空白文本）⇒ 不命中。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: false, flowText: '   ' },
    });
    assertNativeFallback(run, 'empty flow anchor');
    run.dispose();
  }
  // flow DOM 显式标着 stock 注册方（即使台账声称第三方）不得借 DOM 点亮。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true },
    });
    assertNativeFallback(run, 'explicit stock flow DOM');
    run.dispose();
  }

  // ② flow 正样本：唯一目标会话根 + 唯一消息列/flow 槽/滚动容器；只给滚动容器打双标记。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true },
    });
    const snapshot = run.snapshot;
    assert.equal(snapshot.ready, true, 'third-party flow winner with content must become ready');
    assert.equal(snapshot.error, '');
    assert.equal(snapshot.regionSlot, 'conversation.chat.flow');
    assert.equal(snapshot.regionPlugin, 'third-party-qa');
    assert.equal(snapshot.sessionId, 'fixture-session');
    assert.equal(snapshot.regionBody, true);
    assert.equal(snapshot.regionHeader, false);
    assert.equal(snapshot.sections.length, 0);
    assert.equal(snapshot.selected, '');
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-chat-flow-target'), 'third-party-qa');
    assertNoMarker(run.tree.flowSlot, 'flow anchor (target must be the scroll container)');
    assertNoMarker(run.tree.columns[0], 'message column');
    assertNoMarker(run.tree.main, 'main root');
    // body 不包含输入 / 标题：目标只是消息滚动容器，标题与输入区既不打标也不在目标子树内。
    assertNoMarker(run.tree.title, 'conversation title');
    assertNoMarker(run.tree.titleWrap, 'conversation header');
    assertNoMarker(run.tree.composer, 'composer region');
    assertNoMarker(run.tree.input, 'composer input');
    assert.equal(run.tree.scroll.contains(run.tree.title), false,
      'the chat-flow target must not contain the conversation title');
    assert.equal(run.tree.scroll.contains(run.tree.input), false,
      'the chat-flow target must not contain the composer input');
    for (const stop of run.state.cleanups) stop();
    assertNoMarker(run.tree.scroll, 'scroll container after unload');
    assert.equal(run.state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
      'region root mode attribute must be removed on unload');
  }
  // 探针页（conversation-header）同页报告 regionBody=true，但不抢头部、不打标。
  {
    const run = runFlow({
      mode: 'conversation-header',
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true },
    });
    assert.equal(run.snapshot.ready, false, 'header probe must not claim the header for a chat-flow gap');
    assert.equal(run.snapshot.regionHeader, false);
    assert.equal(run.snapshot.regionBody, true, 'header probe must report the chat-flow body gap');
    assertNoMarker(run.tree.scroll, 'scroll container in header probe');
    run.dispose();
  }

  // ②b 原版 ChatGroupSeat.tsx:206：步骤过程内容自身带 [data-step-process-content][data-chat-flow]，
  //     属于真实消息列内部的子层而非第二条消息列；排除这类子层后仍须命中唯一真实滚动容器。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true, stepProcess: true, stepProcessCount: 2 },
    });
    const snapshot = run.snapshot;
    assert.equal(run.tree.columns.length, 1, 'the fixture must still have exactly one real message column');
    assert.equal(run.tree.stepContents.length, 2, 'the fixture must carry nested step-process chat-flow sublayers');
    assert.equal(snapshot.ready, true,
      'nested [data-step-process-content][data-chat-flow] sublayers must not hide the real unique message column');
    assert.equal(snapshot.error, '');
    assert.equal(snapshot.regionSlot, 'conversation.chat.flow');
    assert.equal(snapshot.regionPlugin, 'third-party-qa');
    assert.equal(snapshot.regionBody, true);
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-region-target'), 'third-party-qa');
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-chat-flow-target'), 'third-party-qa');
    assertNoMarker(run.tree.stepContents[0], 'first step-process content sublayer');
    assertNoMarker(run.tree.stepContents[1], 'second step-process content sublayer');
    assertNoMarker(run.tree.columns[0], 'real message column beside step-process sublayers');
    assertNoMarker(run.tree.flowSlot, 'flow anchor beside step-process sublayers');
    for (const stop of run.state.cleanups) stop();
    assertNoMarker(run.tree.scroll, 'scroll container after step-process unload');
  }
  // ②c 同一消息列内的步骤过程子层同样不得干扰 text-interaction 路径的唯一列识别。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.text-interaction': [{ module: '@third/text', options: { key: 'main' } }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: false, stepProcess: true },
    });
    assert.equal(run.snapshot.ready, true,
      'step-process sublayers must not block text-interaction from selecting the real message column');
    assert.equal(run.snapshot.regionSlot, 'conversation.chat.text-interaction');
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-chat-flow-target'), '@third/text');
    assertNoMarker(run.tree.stepContents[0], 'step-process sublayer in text-interaction tree');
    run.dispose();
  }

  // ③ text-interaction：第三方 keyed 胜出项 + 目标会话消息流区域 ⇒ 选中滚动容器。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.text-interaction': [{ module: '@third/text', options: { key: 'main' } }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: false },
    });
    assert.equal(run.snapshot.ready, true, 'third-party text-interaction winner must select the chat flow area');
    assert.equal(run.snapshot.regionSlot, 'conversation.chat.text-interaction');
    assert.equal(run.snapshot.regionPlugin, '@third/text');
    assert.equal(run.snapshot.regionBody, true);
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-region-target'), '@third/text');
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-chat-flow-target'), '@third/text');
    assertNoMarker(run.tree.title, 'title alongside text-interaction target');
    assertNoMarker(run.tree.input, 'input alongside text-interaction target');
    assert.equal(run.tree.scroll.contains(run.tree.title), false);
    assert.equal(run.tree.scroll.contains(run.tree.input), false);
    for (const stop of run.state.cleanups) stop();
    assertNoMarker(run.tree.scroll, 'scroll container after text-interaction unload');
  }
  // text 空态：没有第三方 / 只有官方 keyed 项 ⇒ 原生兜底。
  for (const ledger of [{}, { 'conversation.chat.text-interaction': [
    { module: '@deepseek-ai/dsh-client-ui-chat', options: { key: 'main' } }] }]) {
    const run = runFlow({ ledger, tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true } });
    assertNativeFallback(run, 'stock/empty text-interaction');
    run.dispose();
  }

  // ④ fence：hoc 胜出注册 + 目标会话内带内容的真实围栏层命中；内层第三方 HOC 层给出真实模块。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.markdown.fence': [{ module: '@third/fence', options: { key: 'code' } }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true,
        fences: [{ plugin: 'dsh-client-ui-markdown', content: true, innerPlugin: '@third/fence' }] },
    });
    assert.equal(run.snapshot.ready, true, 'third-party fence hoc winner with a contentful fence must be ready');
    assert.equal(run.snapshot.regionSlot, 'conversation.chat.markdown.fence');
    assert.equal(run.snapshot.regionPlugin, '@third/fence');
    assert.equal(run.snapshot.regionBody, true);
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-region-target'), '@third/fence');
    assert.equal(run.tree.scroll.getAttribute('data-dshm-native-chat-flow-target'), '@third/fence');
    assertNoMarker(run.tree.title, 'title alongside fence target');
    assertNoMarker(run.tree.input, 'input alongside fence target');
    assert.equal(run.tree.scroll.contains(run.tree.title), false);
    assert.equal(run.tree.scroll.contains(run.tree.input), false);
    for (const stop of run.state.cleanups) stop();
    assertNoMarker(run.tree.scroll, 'scroll container after fence unload');
  }
  // fence 空态：围栏存在但无内容 ⇒ 不命中。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.markdown.fence': [{ module: '@third/fence' }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true,
        fences: [{ plugin: '@third/fence', content: false, text: '   ' }] },
    });
    assertNativeFallback(run, 'empty fence content');
    run.dispose();
  }
  // fence 显式 stock 外层且无第三方内层：即使台账说第三方也不得借台账点亮 ⇒ 原生兜底。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.markdown.fence': [{ module: '@third/fence' }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true,
        fences: [{ plugin: 'dsh-client-ui-markdown', content: true }] },
    });
    assertNativeFallback(run, 'explicit stock fence');
    run.dispose();
  }
  // fence 缺 data-plugin 的合成场景才信任台账；有内容即命中。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.markdown.fence': [{ module: '@third/fence' }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true, fences: [{ content: true }] },
    });
    assert.equal(run.snapshot.ready, true, 'a contentful fence without explicit plugin attr may trust the ledger');
    assert.equal(run.snapshot.regionSlot, 'conversation.chat.markdown.fence');
    assert.equal(run.snapshot.regionPlugin, '@third/fence');
    run.dispose();
  }

  // ⑤ 会话隔离：别的会话根里的 flow / fence 内容不能让目标会话命中，也不能被目标打标。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: false },
      foreign: { session: 'session-B', flowPlugin: 'third-party-qa', flowContent: true },
    });
    assertNativeFallback(run, 'flow only in foreign session');
    assertNoMarker(run.foreign.scroll, 'foreign session scroll');
    assertNoMarker(run.foreign.flowSlot, 'foreign session flow anchor');
    run.dispose();
  }
  {
    const run = runFlow({
      ledger: { 'conversation.chat.markdown.fence': [{ module: '@third/fence' }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true },
      foreign: { session: 'session-B', flowPlugin: 'dsh-client-ui-chat', flowContent: true,
        fences: [{ plugin: '@third/fence', content: true }] },
    });
    assertNativeFallback(run, 'fence only in foreign session');
    assertNoMarker(run.foreign.scroll, 'foreign session scroll with fence');
    run.dispose();
  }
  {
    const run = runFlow({
      ledger: { 'conversation.chat.text-interaction': [{ module: '@third/text' }] },
      tree: { session: 'session-B', flowPlugin: 'dsh-client-ui-chat', flowContent: true },
    });
    assert.equal(run.snapshot.ready, false, 'text-interaction ledger must wait for the injected session root');
    assert.equal(run.snapshot.regionSlot, '');
    assert.equal(run.snapshot.regionPlugin, '');
    assert.equal(run.snapshot.regionBody, false);
    assertNoMarker(run.tree.scroll, 'text-interaction scroll in foreign session');
    run.dispose();
  }
  // 嵌套子会话里的第三方围栏属于子会话，目标根不得命中 / 打标。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.markdown.fence': [{ module: '@third/fence' }] },
      tree: { flowPlugin: 'dsh-client-ui-chat', flowContent: true,
        nested: { session: 'child-session', fences: [{ plugin: '@third/fence', content: true }] } },
    });
    assertNativeFallback(run, 'fence only in nested subsession');
    assertNoMarker(run.tree.nested.scroll, 'nested subsession scroll');
    assertNoMarker(run.tree.nested.flow, 'nested subsession flow');
    run.dispose();
  }
  // 目标父节点同时包住 composerSeat ⇒ 命中了外层滚动宿主而不是原版 .scroll，必须拒绝（body 不夹带输入区）。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true, composerInsideScroll: true },
    });
    assert.equal(run.snapshot.ready, false,
      'a scroll host that also contains the composer seat must not become the target');
    assert.equal(run.snapshot.regionSlot, '');
    assert.equal(run.snapshot.regionPlugin, '');
    assertNoMarker(run.tree.scroll, 'outer scroll host containing composer');
    assertNoMarker(run.tree.input, 'composer input inside rejected host');
    run.dispose();
  }
  // 多个消息列 / 多个 flow 槽：无法唯一确定消息流区域 ⇒ 不能命中，不给人造多目标打标。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true, columns: 2 },
    });
    assert.equal(run.snapshot.ready, false, 'multiple [data-chat-flow] columns must not become ready');
    assert.equal(run.snapshot.regionSlot, '');
    assert.equal(run.snapshot.regionPlugin, '');
    assertNoMarker(run.tree.scroll, 'scroll container with duplicate columns');
    run.dispose();
  }
  // 两条真实消息列 + 步骤过程子层：排除子层后仍剩两条真实列，必须继续拒绝。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true, columns: 2, stepProcess: true },
    });
    assertNativeFallback(run, 'duplicate real columns beside step-process sublayers');
    assert.equal(run.tree.columns.length, 2);
    assert.equal(run.tree.stepContents.length, 1);
    run.dispose();
  }
  // 只有步骤过程子层、没有真实消息列：子层不得冒充唯一消息列，也不得被选中。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true, stepProcessOnly: true },
    });
    assertNativeFallback(run, 'step-process content without a real message column');
    assert.equal(run.tree.columns.length, 0);
    assert.equal(run.tree.stepContents.length, 1);
    assertNoMarker(run.tree.stepContents[0], 'step-process-only chat-flow sublayer');
    if (run.tree.stepOnlyRow !== null) assertNoMarker(run.tree.stepOnlyRow, 'step-process-only row');
    run.dispose();
  }
  // 重复会话：两个正文根都归属注入会话 ⇒ 绑定根不唯一，整域拒绝且两个根都不打标。
  {
    const run = runFlow({
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { session: 'fixture-session', flowPlugin: 'third-party-qa', flowContent: true, stepProcess: true },
      foreign: { session: 'fixture-session', flowPlugin: 'third-party-qa', flowContent: true },
    });
    const snapshot = run.snapshot;
    assert.equal(snapshot.mode, 'conversation-body');
    assert.equal(snapshot.ready, false, 'duplicate conversation roots for the injected session must not become ready');
    assert.equal(snapshot.regionSlot, '');
    assert.equal(snapshot.regionPlugin, '');
    assert.equal(snapshot.regionBody, false);
    assertNoMarker(run.tree.scroll, 'first duplicate-session scroll container');
    assertNoMarker(run.foreign.scroll, 'second duplicate-session scroll container');
    assertNoMarker(run.tree.flowSlot, 'first duplicate-session flow anchor');
    assertNoMarker(run.foreign.flowSlot, 'second duplicate-session flow anchor');
    run.dispose();
  }
  // 缺会话注入：不进入等待也不命中。
  {
    const run = runFlow({
      session: '',
      ledger: { 'conversation.chat.flow': [{ module: 'third-party-qa' }] },
      tree: { flowPlugin: 'third-party-qa', flowContent: true },
    });
    assert.equal(run.snapshot.ready, false);
    assert.equal(run.snapshot.error, 'missing-session');
    assertNoMarker(run.tree.scroll, 'scroll container with missing session');
    run.dispose();
  }
}

/*
 * 侧栏槽位模式（sidebar-slot）：15 个 `sidebar.*` 槽位从 webui-fallback 转原生的核心判据。
 *   · 只接受白名单槽位 id；未知 id 不注册 main 面板（零副作用）；
 *   · 「第三方真实注册」只按 ctx.slots 台账判定，槽位内置 owner 自己的条目不算；
 *   · 正文必须裁原版 renderer 的真实锚点 `[data-slot="<id>"]`（真实 DOM / 真实 props /
 *     真实侧栏上下文），不得在模拟主面板里拿主面板 props 调 `renderSlot`；
 *   · 没有第三方注册时 ready=false 且 error=sidebar-slot-empty，原生不占位；
 *   · 预检由既有常驻设置自举面一次带回 `sidebarSlots`，DesktopWorkspace 只在命中时挂
 *     `DesktopSidebarSlotMount`，未命中不创建任何侧栏 WebView。
 */
function checkSidebarSlot(source, page = workspacePage) {
  const slot = 'sidebar.brand.mark';
  const thirdParty = { module: 'third-party-qa', options: { id: 'badge' } };
  const ownerOnly = { module: '@deepseek-ai/dsh-client-ui-sidebar', options: { id: 'stock-mark' } };
  const slotItem = {
    tagName: 'DIV',
    textContent: '',
    getAttribute: () => null,
    querySelectorAll: (selector) => selector === '*' ? [{ tagName: 'BUTTON', textContent: '', getAttribute: () => null }] : [],
  };
  const marker = {
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 220, bottom: 22, width: 220, height: 22 }),
    querySelectorAll: (selector) => selector === '[data-slot-item]' ? [slotItem] : [],
  };
  const bootSlot = (slotId, rows, markerList = [marker]) => {
    let panel;
    const slots = {
      entries: () => [],
      entriesOfSlot: (name) => name === slot ? rows : [],
      subscribe: () => () => {},
      inject: (name, register) => {
        if (name === 'main') panel = { viaInject: true };
        return register();
      },
      register: (entry, body) => {
        panel = { key: entry.key, body };
        return () => {};
      },
    };
    const state = boot(source, 'sidebar-slot', {
      globals: { __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__: slotId },
      ctx: { slots },
      querySelectorAll: (selector) => selector === '[data-slot="' + slot + '"]' ? markerList : [],
    });
    state.panel = panel;
    return state;
  };

  const state = bootSlot(slot, [thirdParty]);
  assert.equal(state.panel, undefined, 'the slot surface must never register a fake main panel');
  const snapshot = state.api.snapshot();
  assert.equal(snapshot.mode, 'sidebar-slot');
  assert.equal(snapshot.slotId, slot);
  assert.equal(snapshot.ready, true, 'a third-party registration plus the real anchor must make the slot ready');
  assert.equal(snapshot.sections.length, 1, 'the registration ledger must be reported');
  assert.equal(snapshot.contentHeight, 22, 'the slot must size itself from the real anchor rect');
  assert.equal(source.includes('props.renderSlot(slotId'), false,
    'the slot body must not replay a simulated main-panel renderSlot');
  assert.ok(source.includes("document.querySelectorAll('[' + SIDEBAR_SLOT_ATTR + '=\"' + slotId + '\"]')"),
    'the slot surface must read the real renderer anchor [data-slot="<id>"]');
  assert.ok(source.includes("SIDEBAR_SLOT_SCOPE + ' #root [' + SIDEBAR_SLOT_ATTR + '=\"' + slotId + '\"]'"),
    'the crop CSS must target the real slot anchor inside the app root');

  const stock = bootSlot(slot, [ownerOnly]);
  assert.equal(stock.api.snapshot().ready, false, 'the slot owner itself is not a third-party registration');
  assert.equal(stock.api.snapshot().error, 'sidebar-slot-empty');

  const unmeasured = bootSlot(slot, [thirdParty], [{
    ...marker,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
  }]);
  assert.equal(unmeasured.api.snapshot().ready, false, 'a zero-height anchor must not become ready');
  assert.equal(unmeasured.api.snapshot().error, 'sidebar-slot-unmeasured');

  const unknown = boot(source, 'sidebar-slot', {
    globals: { __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__: 'sidebar.no.such.slot' },
    ctx: { slots: { entries: () => [], entriesOfSlot: () => [], subscribe: () => () => {},
      inject: () => { throw new Error('must not inject'); }, register: () => () => {} } },
  });
  assert.equal(unknown.panel, undefined, 'an unknown slot id must not register a panel');
  assert.equal(unknown.api.snapshot().error, 'sidebar-slot-unknown');

  // 预检：设置自举面快照一次带回命中清单；白名单外的值必须被过滤。
  const hits = boot(source, 'settings', {
    ctx: { slots: {
      entries: () => [], entriesOfSlot: (name) => (name === slot || name === 'sidebar.settings')
        ? [thirdParty] : [], subscribe: () => () => {}, inject: (_name, register) => register(), register: () => () => {},
    } },
  });
  assert.deepEqual(Array.from(hits.api.snapshot().sidebarSlots), [slot, 'sidebar.settings'],
    'the resident settings surface must report only real third-party sidebar hits');

  // 逐会话行槽位：同名锚点每行一份，必须靠**本行 sessionId** 取唯一锚点，绝不跨行复用。
  const rowSlot = 'sidebar.workspaces.session.row.action';
  const rowMarker = (height) => ({
    textContent: '',
    getAttribute: () => null,
    parentElement: null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 96, bottom: height, width: 96, height: height }),
    querySelectorAll: (selector) => selector === '[data-slot-item]' ? [slotItem] : [],
  });
  const rowNode = (height) => ({
    querySelectorAll: (selector) => selector === '[data-slot="' + rowSlot + '"]' ? [rowMarker(height)] : [],
  });
  // 真实 host 隔离：只有被绑定会话的那一行在 DOM 里；别的行故意留着，用来抓“串会话”。
  const bootRow = (boundSession, rendered) => boot(source, 'sidebar-slot', {
    globals: Object.assign({ __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__: rowSlot },
      boundSession === undefined ? {} : { __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_SESSION__: boundSession }),
    ctx: { slots: {
      entries: () => [],
      entriesOfSlot: (name) => name === rowSlot ? [thirdParty] : [],
      subscribe: () => () => {},
      inject: () => { throw new Error('a row slot must never inject a main panel'); },
      register: () => { throw new Error('a row slot must never register a main panel'); },
    } },
    querySelector: () => null,
    querySelectorAll: (selector) => {
      const row = rendered.find((item) => selector === '[data-row-key="session:' + item.id + '"]');
      if (row !== undefined) return row.duplicate === true ? [rowNode(row.height), rowNode(row.height)] : [rowNode(row.height)];
      // 未按会话绑定时客户端会退化成按槽名全页扫描：这里让“别人的行”成为唯一可见锚点。
      if (selector === '[data-slot="' + rowSlot + '"]') return [rowMarker(64)];
      return [];
    },
  });

  const ownRow = bootRow('sess-qa-a', [{ id: 'sess-qa-a', height: 22 }]);
  const ownSnapshot = ownRow.api.snapshot();
  assert.equal(ownSnapshot.slotId, rowSlot, 'the row surface must report the row slot id it was asked to project');
  assert.equal(ownSnapshot.session, 'sess-qa-a',
    'the row surface must report the real per-session binding, not an empty/borrowed one');
  assert.equal(ownSnapshot.sections.length, 1, 'the row slot must still be judged by the real registration ledger');
  assert.equal(ownSnapshot.ready, true, 'one real registration plus the bound row anchor must make the row ready');
  assert.equal(ownSnapshot.contentHeight, 22, 'the row surface must size itself from its own row anchor');

  const foreignRow = bootRow('sess-qa-a', [{ id: 'sess-qa-b', height: 64 }]);
  const foreignSnapshot = foreignRow.api.snapshot();
  assert.equal(foreignSnapshot.ready, false, 'a bound session must never reuse another session row anchor');
  assert.equal(foreignSnapshot.error, 'sidebar-slot-row-missing',
    'a missing own row must report row-missing instead of falling back to a foreign row');
  assert.equal(foreignSnapshot.contentHeight, 0);

  const ambiguousRow = bootRow('sess-qa-a', [{ id: 'sess-qa-a', height: 22, duplicate: true }]);
  assert.equal(ambiguousRow.api.snapshot().ready, false, 'a duplicated own row must not pick one arbitrarily');
  assert.equal(ambiguousRow.api.snapshot().error, 'sidebar-slot-row-ambiguous');

  const unboundRow = bootRow(undefined, [{ id: 'sess-qa-b', height: 64 }]);
  const unboundSnapshot = unboundRow.api.snapshot();
  assert.equal(unboundSnapshot.session, '', 'without a native session binding the surface must not claim a session');
  assert.notEqual(unboundSnapshot.session, 'sess-qa-b', 'an unbound row surface must never borrow the rendered row session');
  assert.ok(source.includes('const sessionRule = boundSession.length > 0'),
    'the row crop rule must be conditional on the real session binding');

  // ArkUI 半边：真实入口 SidebarContent 只在命中时挂载；未命中不创建任何侧栏 WebView。
  assert.ok(page.includes("import { DesktopSidebarSlotMount } from '../desktop/DesktopSidebarSlotMount';"),
    'the real desktop entry must import the slot mount');
  assert.ok(page.includes('onSidebarSlots: (ids: string[]): void => { this.acceptSidebarSlots(ids); }'),
    'the resident bootstrap surface must hand the preflight list to the workspace');
  assert.ok(page.includes('private acceptSidebarSlots(ids: string[]): void {'),
    'the workspace must validate and store the preflight list');
  assert.ok(page.includes('private sidebarSlotHit(slotId: string): boolean {'),
    'the workspace must gate every slot mount on a real hit');
  assert.ok(page.includes('if (this.hostUrl.length > 0 && this.sidebarSlotHit(slotId)) {'),
    'the slot builder must create a WebView only for a hit');
  // 15 个位置仍然只能有**一个**共用落点（多出来的那个必须是逐会话行投影，不是无条件挂载）。
  assert.equal(page.split('private SidebarSlotProjection(').length - 1, 1,
    'all fifteen positions must share exactly one gated slot builder');
  // 十五个位置仍只有**一个**共用落点；另外三支是新增的真实绑定，各自独立成形：
  //   · 逐会话行投影（`SidebarRowSlotProjection`，带本行 sessionId）；
  //   · 根 `sidebar` 槽投影（第三方整体替换侧栏，命中 + 实测就绪才淡出原生）；
  //   · 面板行子项（`sidebar.panel.icon` / `sidebar.panel.trailing`，按 `panelId` 逐行）。
  // 闸门本身不变：任何一支都必须先过命中闸，绝不允许按位置各挂一个 WebView。
  assert.equal(page.split('DesktopSidebarSlotMount({').length - 1, 5,
    'the sidebar must mount exactly five gated surfaces: one shared fifteen-position mount, ' +
    'one per-session row mount, one root sidebar mount and one icon / trailing row mount each');
  const sharedStart = page.indexOf('private SidebarSlotProjection(');
  const sharedEnd = page.indexOf('\n  }\n', sharedStart) + 4;
  assert.ok(sharedStart >= 0 && sharedEnd > sharedStart, 'the shared slot builder must stay extractable');
  const sharedBuilder = page.slice(sharedStart, sharedEnd);
  assert.equal(sharedBuilder.includes('slotSessionId'), false,
    'the shared fifteen-position mount must never carry a session binding');
  assert.equal(sharedBuilder.includes('widthVp'), false,
    'the shared fifteen-position mount must not take the per-row width');
  // 【签名】十五个位置共用**这一支**落点，行距只能是显式第三参：调用方一律给 true / false，
  // 不允许依赖默认值，更不允许再复制一支 \`…Flow\` 落点（那会把挂载点从 5 顶成 6）。
  assert.ok(sharedBuilder.includes(
    'private SidebarSlotProjection(slotId: string, compact: boolean, flowSpacing: boolean) {'),
  'the shared slot builder must take flowSpacing as an explicit third boolean parameter');
  assert.ok(sharedBuilder.includes('compact: compact, flowSpacing: flowSpacing'),
    'the shared builder must forward flowSpacing to the slot mount instead of hard-coding it');
  assert.equal(page.includes('SidebarSlotProjectionFlow'), false,
    'no second flow-spacing builder may duplicate the shared mount point');
  const projectionCalls = [...page.matchAll(/this\.SidebarSlotProjection\(([^)]*)\)/g)]
    .map((match) => match[1].trim());
  assert.ok(projectionCalls.length >= 10,
    'every sidebar position must still go through the one shared builder');
  for (const args of projectionCalls) {
    assert.ok(/,\s*(true|false)$/.test(args),
      'every call site must pass an explicit boolean flowSpacing, got: ' + args);
  }
  // 【flowSpacing 行为】只有落在 `Column({ space: 0 })` 无行距容器里的三个 panellist 位置传 true，
  // 让空槽位 0 占位、实测到内容后才由挂载点自己补那 2vp；其余位置在 `space: 2` 容器里传 false，
  // 否则会叠成双倍行距。
  const flowCalls = projectionCalls.filter((args) => /,\s*true$/.test(args));
  const slotOf = (args) => {
    const hit = /'([^']+)'/.exec(args);
    return hit === null ? '' : hit[1];
  };
  assert.deepEqual(flowCalls.map(slotOf).sort(),
    ['sidebar.panellist', 'sidebar.panellist.actions', 'sidebar.panellist.trailing'],
    'only the zero-spacing panellist positions may ask the mount for the 2vp flow gap');
  for (const args of projectionCalls) {
    if (/,\s*true$/.test(args)) continue;
    assert.ok(/,\s*false$/.test(args), 'a spaced position must pass flowSpacing false: ' + args);
  }
  const panellistAnchor = page.indexOf("if (this.sidebarSlotHit('sidebar.panellist')) {");
  const zeroSpacing = page.lastIndexOf('Column({ space: 0 })', panellistAnchor);
  assert.ok(panellistAnchor >= 0 && zeroSpacing >= 0 && panellistAnchor - zeroSpacing < 500,
    'the flow-spacing panellist positions must stay inside the zero-spacing container');

  // 行投影单独一支：必须自带本行 sessionId、单独命中闸、真实注册，且不与 15 个位置合并。
  const rowStart = page.indexOf('private SidebarRowSlotProjection(sessionId: string, widthVp: number) {');
  const rowEnd = page.indexOf('\n  }\n', rowStart) + 4;
  assert.ok(rowStart >= 0 && rowEnd > rowStart, 'the per-session row projection must stay extractable');
  const rowBuilder = page.slice(rowStart, rowEnd);
  assert.ok(rowBuilder.includes('sessionId.length > 0 &&'),
    'the row projection must refuse to mount without its own real session id');
  assert.ok(rowBuilder.includes('slotSessionId: sessionId,'),
    'the row projection must hand its own session id to the slot mount');
  assert.ok(rowBuilder.includes('widthVp: widthVp'),
    'the row projection must keep the per-row width it was given');
  assert.ok(rowBuilder.includes("this.sidebarSlotHit('sidebar.workspaces.session.row.action')"),
    'the row projection must stay gated on a real third-party hit for the row slot');
  assert.ok(rowBuilder.includes('this.hostUrl.length > 0 &&'),
    'the row projection must stay gated on a live host url');
  assert.equal(rowBuilder.includes('this.SidebarSlotProjection('), false,
    'the row projection must not be merged into the shared fifteen-position builder');
  assert.equal(sharedBuilder.includes('sidebar.panel.'), false,
    'the shared fifteen-position builder must not absorb the per-panel row sub-item mounts');

  // 新增①：根 `sidebar` 槽（第三方整体替换侧栏）单独一支，命中 + 实测就绪才交接；
  // 加载中 / 失败必须原样回原生侧栏（不淡出、不接命中、不清空）。
  assert.ok(page.includes("if (this.sidebarSlotHit('sidebar')) {"),
    'the root sidebar slot must be gated on a real third-party hit, never mounted unconditionally');
  assert.ok(page.includes("slotId: 'sidebar',"),
    'the root mount must project the exact sidebar slot id');
  assert.ok(page.includes('onSlotReady: (ready: boolean): void =>') &&
    page.includes('if (this.sidebarRootSlotReady !== ready) { this.sidebarRootSlotReady = ready; }'),
  'the root mount must hand its measured readiness back to the workspace');
  assert.ok(page.includes('.opacity(this.sidebarRootSlotReady ? 0 : 1)') &&
    page.includes('.hitTestBehavior(this.sidebarRootSlotReady ? HitTestMode.None : HitTestMode.Default)'),
  'the native sidebar must stay visible and hit-testable until the root projection is measured ready');

  // 新增②：面板行子项按 `panelId` 逐行绑定：行清单只来自快照的 `sidebarPanelSlots`，
  // 图标 / 尾部各自独立命中闸，且都带上本行真实面板 id。
  const panelStart = page.indexOf('private SidebarPanelSlotRows() {');
  const panelEnd = page.indexOf('\n  @Builder', panelStart);
  assert.ok(panelStart >= 0 && panelEnd > panelStart, 'the per-panel row builder must stay extractable');
  const panelBuilder = page.slice(panelStart, panelEnd);
  assert.ok(panelBuilder.includes('this.sidebarPanelSlots'),
    'the panel rows must come from the snapshot preflight list, never a heuristic');
  assert.ok(panelBuilder.includes("panel.icon && this.sidebarPanelSlotHit('sidebar.panel.icon', panel.panelId)"),
    'the panel icon sub-item must be gated on that exact panel id');
  assert.ok(panelBuilder.includes("panel.trailing && this.sidebarPanelSlotHit('sidebar.panel.trailing', panel.panelId)"),
    'the panel trailing sub-item must be gated on that exact panel id');
  assert.equal(panelBuilder.split('slotPanelId: panel.panelId,').length - 1, 2,
    'both panel sub-item mounts must carry the real panel id into the page');
  assert.equal(panelBuilder.split('DesktopSidebarSlotMount({').length - 1, 2,
    'a panel row must mount at most its icon and its trailing sub-item');
  const contentStart = page.indexOf('private SidebarContent() {');
  const contentEnd = page.indexOf('\n  @Builder', contentStart);
  assert.ok(contentStart >= 0 && contentEnd > contentStart, 'the real SidebarContent must stay extractable');
  const content = page.slice(contentStart, contentEnd);
  for (const id of ['sidebar.brand.mark', 'sidebar.session.action', 'sidebar.panellist',
    'sidebar.settings', 'sidebar.workspaces']) {
    assert.ok(content.includes("'" + id + "'"), 'SidebarContent must wire the actual position for ' + id);
  }
  assert.ok(content.includes("this.SidebarSlotProjection('sidebar.workspaces', false, false)"),
    'the workspaces slot must be mounted in the real sidebar body with flowSpacing false');

  for (const stop of state.cleanups) stop();
  assert.equal(state.sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, undefined, 'the bridge must be removed on unload');
}

/*
 * 右坞三块**原版文件工厂**（`sidebar.files.navigator` / `.toggle` / `.tree`）的 facts 快照：
 *   · 只能读 `ctx.slots.factory(name)` 的定义来源 + 真实 `[data-slot-factory="<槽名>"]` 几何；
 *   · `entriesOfSlot` 对工厂名**永远为空**，拿它判定就会把「原版右坞真有贡献」误判成零；
 *   · 随包官方定义（`@deepseek-ai/…` / `dsh-client-ui-…`）不算第三方：`defined` 与
 *     `thirdParty` 必须分开报，否则原生会把官方默认实现当第三方接管；
 *   · 无定义 / 无锚点两种空态都落成全零行：不抛、不猜、不把 `sections` 掺进工厂行。
 */
function checkRightDockFactories(source) {
  const ids = ['sidebar.files.navigator', 'sidebar.files.navigator.toggle', 'sidebar.files.tree'];
  const anchor = (width, height) => ({ getBoundingClientRect: () => ({ width, height }) });
  const bootDock = (definitions, anchors, entriesOfSlot) => {
    const dock = dockFixture([]);
    dock.fixture.ctx.slots = {
      factory: (name) => (definitions[name] !== undefined ? definitions[name] : null),
      entries: () => [],
      entriesOfSlot: (name) => (typeof entriesOfSlot === 'function' ? entriesOfSlot(name) : []),
      subscribe: () => () => {},
      inject: (_name, register) => register(),
      register: () => () => {},
    };
    dock.fixture.querySelectorAll = (selector) => {
      const hit = /data-slot-factory="([^"]+)"/.exec(selector);
      if (hit === null) return [];
      return anchors[hit[1]] !== undefined ? anchors[hit[1]] : [];
    };
    const booted = boot(source, 'right-dock', dock.fixture);
    for (let i = 0; i < 8 && i < dock.timers.length && !booted.api.snapshot().ready; i++) dock.timers[i]();
    return booted.api.snapshot();
  };

  // 正夹具：第三方定义 / 官方定义 / `dyn/` 定义各一份，锚点分别 1 个 / 2 个 / 1 个。
  const positive = bootDock({
    'sidebar.files.navigator': { module: 'third-party-qa' },
    'sidebar.files.navigator.toggle': { registrant: '@deepseek-ai/dsh-client-ui-files' },
    'sidebar.files.tree': { module: 'dyn/third-party-tree' },
  }, {
    'sidebar.files.navigator': [anchor(220.4, 40.2)],
    'sidebar.files.navigator.toggle': [anchor(18, 18), anchor(24, 20)],
    'sidebar.files.tree': [anchor(240, 320)],
  });
  assert.deepEqual([...positive.factories].map((row) => row.id), ids,
    'the right dock must report all three original file factories, in registration order');
  assert.deepEqual([...positive.factories].map((row) => [row.defined, row.thirdParty, row.module]),
    [[true, true, 'third-party-qa'], [true, false, '@deepseek-ai/dsh-client-ui-files'], [true, true, 'dyn/third-party-tree']],
    'a bundled official factory definition must never be reported as a third-party contribution');
  assert.deepEqual([...positive.factories].map((row) => [row.present, row.width, row.height]),
    [[1, 221, 41], [2, 24, 20], [1, 240, 320]],
    'factory geometry must come from the real anchors (max box, ceil) and count every wrapper');
  assert.deepEqual([...positive.sections].map((row) => row.id), ['files'],
    'factory facts must not be folded into the tab directory');

  // 反夹具①：没有 factory 定义、也没有锚点 ⇒ 三行全零，且 entriesOfSlot 里的诱饵不能点亮它们。
  const empty = bootDock({}, {}, () => [{ module: 'third-party-qa', options: { id: 'decoy' } }]);
  assert.deepEqual([...empty.factories].map((row) => [row.defined, row.thirdParty, row.module, row.present, row.width, row.height]),
    [[false, false, '', 0, 0, 0], [false, false, '', 0, 0, 0], [false, false, '', 0, 0, 0]],
    'factory slots must be judged by the factory definition, never by entriesOfSlot');
  assert.deepEqual([...empty.sections].map((row) => row.id), ['files'],
    'an empty factory table must not change the tab directory');

  // 反夹具②：定义在、锚点零尺寸 ⇒ 仍报 defined/thirdParty，但几何为零（不许伪造尺寸）。
  const unmeasured = bootDock({ 'sidebar.files.tree': { module: 'third-party-qa' } },
    { 'sidebar.files.tree': [anchor(0, 0)] });
  const unmeasuredRow = unmeasured.factories[2];
  assert.equal(unmeasuredRow.defined, true);
  assert.equal(unmeasuredRow.thirdParty, true);
  assert.equal(unmeasuredRow.present, 1);
  assert.equal(unmeasuredRow.width, 0);
  assert.equal(unmeasuredRow.height, 0, 'a zero-size factory anchor must not report a fake extent');

  // 反夹具③：定义来自随包核心的 `@deepseek-ai/` 模块（不带 `dsh-client-ui-` 前缀，也不是
  // registrant 字段）⇒ 仍是官方默认实现，`thirdParty` 必须为 false，官方过滤不许漏这一类。
  const bundledCore = bootDock({ 'sidebar.files.tree': { module: '@deepseek-ai/dsh-core' } },
    { 'sidebar.files.tree': [anchor(30, 30)] });
  assert.equal(bundledCore.factories[2].defined, true);
  assert.equal(bundledCore.factories[2].module, '@deepseek-ai/dsh-core');
  assert.equal(bundledCore.factories[2].thirdParty, false,
    'a bundled @deepseek-ai module definition must never be reported as third-party');
  assert.ok(source.includes('factories: rightDockFactoryFacts(ctx),'),
    'the right dock snapshot must keep projecting the three original file factories');
}

/*
 * 侧栏两个**面板行工厂**（`sidebar.panel.icon` / `sidebar.panel.trailing`）的真实 panel id：
 *   · 原版 `SidebarRoot` 在**每个**面板行各调一次 `renderFactorySlot(槽名, { id })`，页面上
 *     因此有 N 个同名 `[data-slot-factory]` 包装（官方面板行也有一份）；
 *   · 只能按原生注入的真实面板 id → 台账标签 → 唯一 `button[aria-label]` 行 → 唯一包装，
 *     任一步不唯一就报精确错误，绝不整列放行、绝不串到别的面板行；
 *   · 面板 id 不是面板行工厂槽 / 非法 ⇒ `sidebar-slot-panel-unknown`；台账无此面板 ⇒
 *     `sidebar-slot-panel-label-missing`；行重复 ⇒ `sidebar-slot-panel-row-ambiguous`；
 *   · 空注册（无第三方 factory 定义）⇒ `sidebar-slot-empty`，即使 DOM 里有第三方包装。
 */
function checkSidebarFactoryPanelRows(source) {
  const iconSlot = 'sidebar.panel.icon';
  const trailingSlot = 'sidebar.panel.trailing';
  const thirdPartyModule = 'third-party-qa';
  const officialModule = 'dsh-client-ui-sidebar';
  const item = () => ({
    tagName: 'DIV',
    textContent: '',
    getAttribute: () => null,
    querySelectorAll: (selector) => (selector === '*' ? [{ tagName: 'BUTTON', textContent: '', getAttribute: () => null }] : []),
  });
  // 工厂子项锚点：原版把工厂贡献的 `data-plugin` 写在这些子项上（官方工厂 + 第三方子项）。
  const factoryChild = (plugin) => ({
    getAttribute: (name) => (name === 'data-plugin' ? plugin : null),
    querySelectorAll: () => [],
  });
  const factoryWrapper = (plugin, height, children = []) => ({
    getAttribute: (name) => (name === 'data-plugin' ? plugin : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 24, bottom: height, width: 24, height }),
    querySelectorAll: (selector) => {
      if (selector === '[data-slot-factory-children]') return children;
      if (selector === '[data-slot-item]') return [item()];
      return [];
    },
  });
  const official = (height) => factoryWrapper(officialModule, height);
  const thirdParty = (height) => factoryWrapper(thirdPartyModule, height);
  const row = (label, wrappers) => ({
    getAttribute: (name) => (name === 'aria-label' ? label : null),
    querySelectorAll: (selector) => {
      const hit = /data-slot-factory="([^"]+)"/.exec(selector);
      if (hit === null) return [];
      return wrappers[hit[1]] !== undefined ? wrappers[hit[1]] : [];
    },
  });
  // 台账带真实 module：第三方子项才是注册证据，随包官方条目（`@deepseek-ai/...`）
  // 不算第三方贡献，因此面板行清单只能出现 qa-panel。
  const ledger = [
    { module: 'third-party-qa', options: { id: 'qa-panel', label: () => 'QA panel' } },
    { module: '@deepseek-ai/dsh-client-ui-sidebar', options: { id: 'stock-panel', label: 'Stock panel' } },
  ];
  const bootPanel = (options) => boot(source, 'sidebar-slot', {
    globals: Object.assign({
      __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__: options.slot,
    }, options.panel === undefined ? {} : { __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_PANEL__: options.panel }),
    ctx: { slots: {
      factory: (name) => (options.definitions[name] !== undefined ? options.definitions[name] : null),
      entries: () => [],
      // 两个面板行来源 list 槽都带同一份台账：icon 读 `sidebar.panellist`，
      // trailing 读 `sidebar.panellist.trailing`（工厂 children 声明的真实来源槽）。
      entriesOfSlot: (name) => (name === 'sidebar.panellist' || name === 'sidebar.panellist.trailing'
        ? (options.ledger === undefined ? ledger : options.ledger) : []),
      subscribe: () => () => {},
      inject: (_name, register) => register(),
      register: () => () => {},
    } },
    querySelector: () => null,
    querySelectorAll: (selector) => (selector === 'button[aria-label]' ? options.rows : []),
  });
  const definitions = { [iconSlot]: { module: thirdPartyModule } };
  // 官方面板行故意更高：串到别人的行会量到 60，而不是本行的 28。
  const rows = [
    row('QA panel', { [iconSlot]: [thirdParty(28)] }),
    row('Stock panel', { [iconSlot]: [official(60)] }),
  ];

  const ready = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions, rows });
  const snapshot = ready.api.snapshot();
  assert.equal(snapshot.mode, 'sidebar-slot');
  assert.equal(snapshot.factory, true, 'a panel row factory slot must report itself as a factory slot');
  assert.equal(snapshot.factoryModule, thirdPartyModule);
  assert.equal(snapshot.panelId, 'qa-panel', 'the surface must echo the real panel id it was bound to');
  // 面板行工厂槽的注册证据是**该面板 id 的第三方子项**（来源 list 槽里的真实条目）：
  // 官方 factory 定义本身不是第三方贡献，注册行因此按面板 id 报，不按槽名报。
  assert.deepEqual([...snapshot.sections].map((row) => row.id), ['qa-panel'],
    'a panel row factory slot is registered by its third-party panel sub-item');

  assert.equal(snapshot.ready, true, 'the third-party panel row must become ready');
  assert.equal(snapshot.contentHeight, 28,
    'the surface must measure the bound panel row, never the taller official row');

  // 同一个面板 id 上的第二个面板行工厂（尾部动作）也要能锁到同一行。
  const trailingRows = [
    row('QA panel', { [trailingSlot]: [thirdParty(30)] }),
    row('Stock panel', { [trailingSlot]: [official(70)] }),
  ];
  const trailing = bootPanel({ slot: trailingSlot, panel: 'qa-panel',
    definitions: { [trailingSlot]: { module: thirdPartyModule } }, rows: trailingRows });
  const trailingSnapshot = trailing.api.snapshot();
  assert.equal(trailingSnapshot.panelId, 'qa-panel');
  assert.equal(trailingSnapshot.ready, true, 'the trailing panel row factory must bind by the same panel id');
  assert.equal(trailingSnapshot.contentHeight, 30);

  // 正夹具②：**官方工厂包裹真实第三方子项**。面板行工厂的根 `data-plugin` 是随包官方工厂
  // （原版默认实现），第三方只贡献 `[data-slot-factory-children]` 子项 —— 这是真实形态，
  // 必须放行；不能因为根是官方就把真实的第三方面板子项误拒。
  const mixedChildren = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions,
    rows: [row('QA panel', { [iconSlot]: [factoryWrapper(officialModule, 34, [factoryChild(thirdPartyModule)])] })] });
  assert.equal(mixedChildren.api.snapshot().ready, true,
    'an official factory root with a real third-party child item must still be ready');
  assert.equal(mixedChildren.api.snapshot().contentHeight, 34,
    'the mixed official-root / third-party-child row must measure its own row');
  const mixedTrailing = bootPanel({ slot: trailingSlot, panel: 'qa-panel',
    definitions: { [trailingSlot]: { module: thirdPartyModule } },
    rows: [row('QA panel', { [trailingSlot]: [factoryWrapper(officialModule, 22, [factoryChild(thirdPartyModule)])] })] });
  assert.equal(mixedTrailing.api.snapshot().ready, true,
    'the trailing panel row must also accept a third-party child behind an official factory root');
  // 正夹具③：工厂根**自己**就是第三方（替换了整个工厂定义），没有子项也照样算贡献。
  const thirdPartyRoot = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions,
    rows: [row('QA panel', { [iconSlot]: [factoryWrapper(thirdPartyModule, 18)] })] });
  assert.equal(thirdPartyRoot.api.snapshot().ready, true,
    'a third-party factory root without any child item must still count as a contribution');

  // 反夹具①：没有面板 id ⇒ 不整列扫描，直接给明确原因。
  const missingPanel = bootPanel({ slot: iconSlot, definitions, rows });
  assert.equal(missingPanel.api.snapshot().panelId, '');
  assert.equal(missingPanel.api.snapshot().ready, false);
  assert.equal(missingPanel.api.snapshot().error, 'sidebar-slot-panel-unknown',
    'a panel row factory without a real panel id must never fall back to a whole-column scan');

  // 反夹具②：面板 id 在来源台账里但**取不到真实标签** ⇒ 锚不上行，不猜。
  const ghost = bootPanel({ slot: iconSlot, panel: 'ghost-panel', definitions, rows,
    ledger: [{ module: 'third-party-qa', options: { id: 'ghost-panel' } }] });
  assert.equal(ghost.api.snapshot().panelId, 'ghost-panel');
  assert.equal(ghost.api.snapshot().ready, false);
  assert.equal(ghost.api.snapshot().error, 'sidebar-slot-panel-label-missing');
  // 反夹具②b：面板 id 在来源台账里根本没有第三方子项 ⇒ 连注册都没有，报空而不是整列扫描。
  const noSubItem = bootPanel({ slot: iconSlot, panel: 'ghost-panel', definitions, rows,
    ledger: [{ module: '@deepseek-ai/dsh-client-ui-sidebar', options: { id: 'qa-panel' } }] });
  assert.equal(noSubItem.api.snapshot().ready, false);
  assert.equal(noSubItem.api.snapshot().error, 'sidebar-slot-empty',
    'a panel id without any third-party sub-item must report empty, never a whole-column scan');

  // 反夹具③（重复锚点防串目标）：同名标签的面板行出现两次 ⇒ 歧义，绝不挑第一行。
  const duplicated = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions,
    rows: [
      row('QA panel', { [iconSlot]: [thirdParty(28)] }),
      row('QA panel', { [iconSlot]: [thirdParty(60)] }),
    ] });
  assert.equal(duplicated.api.snapshot().ready, false);
  assert.equal(duplicated.api.snapshot().error, 'sidebar-slot-panel-row-ambiguous');
  assert.equal(duplicated.api.snapshot().contentHeight, 0);

  // 反夹具④：本行里同一工厂出现两个包装 ⇒ 歧义，不猜哪一个。
  const ambiguous = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions,
    rows: [row('QA panel', { [iconSlot]: [thirdParty(28), thirdParty(40)] })] });
  assert.equal(ambiguous.api.snapshot().ready, false);
  assert.equal(ambiguous.api.snapshot().error, 'sidebar-slot-ambiguous');

  // 反夹具⑤：本行包装只有官方来源 ⇒ 官方默认实现不算第三方贡献。
  const officialOnly = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions,
    rows: [row('QA panel', { [iconSlot]: [official(28)] })] });
  assert.equal(officialOnly.api.snapshot().ready, false);
  assert.equal(officialOnly.api.snapshot().error, 'sidebar-slot-official-only');

  // 反夹具⑤b：官方工厂 + **只有官方子项**（随包 `dsh-client-ui-` 与 `@deepseek-ai/` 两种）
  // ⇒ 仍是纯官方默认实现，一行第三方贡献都没有，绝不放行。
  const officialChildren = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions,
    rows: [row('QA panel', { [iconSlot]: [factoryWrapper(officialModule, 26, [
      factoryChild('@deepseek-ai/dsh-client-ui-sidebar'), factoryChild(officialModule)])] })] });
  assert.equal(officialChildren.api.snapshot().ready, false,
    'an official factory root with only official child items must stay official-only');
  assert.equal(officialChildren.api.snapshot().error, 'sidebar-slot-official-only');
  assert.equal(officialChildren.api.snapshot().contentHeight, 0,
    'an official-only panel row must not report a measurable content height');

  // 反夹具⑥（空注册）：来源 list 里**没有任何第三方条目**（只有随包官方行），也没有第三方
  // factory 定义 —— 即使 DOM 里有第三方包装，也不算就绪（台账空永远赢过 DOM）。
  const empty = bootPanel({ slot: iconSlot, panel: 'qa-panel', definitions: {}, rows,
    ledger: [{ module: '@deepseek-ai/dsh-client-ui-sidebar', options: { id: 'stock-panel', label: 'Stock panel' } }] });
  const emptySnapshot = empty.api.snapshot();
  assert.equal(emptySnapshot.sections.length, 0, 'an official-only source list has no registration row');
  assert.equal(emptySnapshot.ready, false);
  assert.equal(emptySnapshot.error, 'sidebar-slot-empty',
    'an empty factory registration ledger must win over a third-party DOM wrapper');

  // 反夹具⑦：面板 id 只对面板行工厂生效；别的侧栏槽位读到它也不能当成面板目标。
  const notPanelRow = boot(source, 'sidebar-slot', {
    globals: {
      __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__: 'sidebar.brand.mark',
      __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_PANEL__: 'qa-panel',
    },
    ctx: { slots: {
      factory: () => null,
      entries: () => [],
      entriesOfSlot: (name) => (name === 'sidebar.brand.mark' ? [{ module: thirdPartyModule, options: { id: 'badge' } }] : []),
      subscribe: () => () => {},
      inject: (_name, register) => register(),
      register: () => () => {},
    } },
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  assert.equal(notPanelRow.api.snapshot().factory, false);
  assert.equal(notPanelRow.api.snapshot().panelId, '',
    'the panel id binding must only apply to the two panel row factory slots');
}

/*
 * 侧栏行内投影的实测高度回传与原生挂载几何（主控 2026-12-14 真机回归）：
 *   · DesktopNativePluginSurface 新增 onRowProjectionHeight(sessionId, height) 与
 *     @Prop rowProjectionMaxHeight = 420；高度按精确会话回传，错误 / 空会话 / 换行都回 0，
 *     宿主不得复用旧高度。
 *   · DesktopWorkspace 的原生挂载几何：保留原位宽度 320、最小 200、右侧留 16、上下至少 8vp；
 *     宽度不够（可用宽度 < 200）不创建宿主；卡片不盖住侧栏；底行按当前会话的实测高度上移 y。
 *   · 打开行菜单时不得再投影本行（含宽容期旧锚点）。
 *   · 窗口尺寸变化（真实 onAreaChange 处理器）后几何随之重算。
 * 判据尽量直接提取真实 ArkTS 方法 / 快照分支，在 vm 里用真实 Area 数值驱动，而不是重写一套算法。
 */
function arkSkipping(source, index) {
  const ch = source[index];
  const next = source[index + 1];
  if (ch === '/' && next === '/') {
    const lineEnd = source.indexOf('\n', index + 2);
    return lineEnd < 0 ? source.length : lineEnd + 1;
  }
  if (ch === '/' && next === '*') {
    const blockEnd = source.indexOf('*/', index + 2);
    return blockEnd < 0 ? source.length : blockEnd + 2;
  }
  if (ch === "'" || ch === '"' || ch === '\x60') {
    const quote = ch;
    let cursor = index + 1;
    while (cursor < source.length) {
      if (source[cursor] === '\\') { cursor += 2; continue; }
      if (source[cursor] === quote) { return cursor + 1; }
      cursor += 1;
    }
    return source.length;
  }
  return index;
}

function arkBalanced(source, openIndex, openChar, closeChar) {
  let depth = 0;
  let index = openIndex;
  while (index < source.length) {
    const skipped = arkSkipping(source, index);
    if (skipped !== index) { index = skipped; continue; }
    const ch = source[index];
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  return -1;
}

function arkMethodMap(source) {
  const methods = new Map();
  const pattern = /^ {2}(?:(?:private|public|protected|static|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/gm;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    const name = match[1];
    if (['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'else'].includes(name)) continue;
    const lineStart = source.lastIndexOf('\n', match.index) + 1;
    const previousEnd = lineStart - 1;
    const previousStart = source.lastIndexOf('\n', previousEnd - 1) + 1;
    const previousLine = previousEnd > 0 ? source.slice(previousStart, previousEnd).trim() : '';
    const isBuilder = previousLine.startsWith('@Builder');
    const openParen = source.indexOf('(', match.index);
    const closeParen = arkBalanced(source, openParen, '(', ')');
    if (closeParen < 0) continue;
    const openBrace = source.indexOf('{', closeParen + 1);
    if (openBrace < 0) continue;
    const closeBrace = arkBalanced(source, openBrace, '{', '}');
    if (closeBrace < 0) continue;
    if (!methods.has(name)) {
      methods.set(name, { name, start: match.index, end: closeBrace + 1,
        text: source.slice(match.index, closeBrace + 1), isBuilder });
    }
    pattern.lastIndex = closeBrace + 1;
  }
  return methods;
}

function arkSimpleConstants(source) {
  const out = {};
  const pattern = /^const ([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*[^=]+)?\s*=\s*(-?\d+(?:\.\d+)?|'[^']*'|"[^"]*"|true|false);/gm;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    try {
      out[match[1]] = runInNewContext('(' + match[2] + ')', {}, { timeout: 200 });
    } catch (error) { /* 非简单字面量常量忽略 */ }
  }
  return out;
}

function arkFieldDefaults(source, namePattern) {
  const out = {};
  const pattern = /^ {2}(?:@State\s+|@Prop\s+|@Watch\([^)]*\)\s+)*(?:private\s+)?(?:readonly\s+)?([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::\s*[^=;]+?)?\s*=\s*([^;]+);/gm;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    if (!namePattern.test(match[1])) continue;
    const raw = match[2].trim();
    if (/^-?\d+(?:\.\d+)?$/.test(raw)) out[match[1]] = Number(raw);
    else if (/^'.*'$/.test(raw) || /^".*"$/.test(raw)) {
      try { out[match[1]] = runInNewContext('(' + raw + ')', {}, { timeout: 200 }); } catch (error) { /* 忽略 */ }
    } else if (raw === 'true' || raw === 'false') out[match[1]] = raw === 'true';
    else if (/^\[\s*\]$/.test(raw)) out[match[1]] = [];
    else if (/^new Map\b/.test(raw)) out[match[1]] = new Map();
    else if (/^new Set\b/.test(raw)) out[match[1]] = new Set();
  }
  return out;
}

function arkMethodClosure(methods, seedNames) {
  const selected = new Set();
  const queue = [];
  for (const name of seedNames) if (typeof name === 'string' && name.length > 0) queue.push(name);
  while (queue.length > 0) {
    const name = queue.shift();
    if (selected.has(name)) continue;
    const method = methods.get(name);
    if (method === undefined || method.isBuilder) continue;
    selected.add(name);
    for (const call of method.text.matchAll(/this\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)) {
      const target = call[1];
      if (methods.has(target) && !selected.has(target) && !methods.get(target).isBuilder) queue.push(target);
    }
  }
  return [...selected].map((name) => methods.get(name));
}

function arkBuilderCallback(page, propName, constants) {
  const pattern = new RegExp(propName + '\\s*:\\s*\\(', 'g');
  let match;
  while ((match = pattern.exec(page)) !== null) {
    const openParen = page.indexOf('(', match.index + propName.length);
    const closeParen = arkBalanced(page, openParen, '(', ')');
    if (closeParen < 0) continue;
    const arrow = page.indexOf('=>', closeParen + 1);
    if (arrow < 0) continue;
    const between = page.slice(closeParen + 1, arrow);
    if (between.includes(';') || between.length > 120) continue;
    let cursor = arrow + 2;
    while (cursor < page.length && /\s/.test(page[cursor])) cursor += 1;
    let bodyStart = cursor;
    let bodyEnd = cursor;
    let block = false;
    if (page[cursor] === '{') {
      block = true;
      bodyEnd = arkBalanced(page, cursor, '{', '}');
      if (bodyEnd < 0) continue;
    } else {
      let depth = 0;
      while (bodyEnd < page.length) {
        const ch = page[bodyEnd];
        if (ch === '(' || ch === '[' || ch === '{') depth += 1;
        else if (ch === ')' || ch === ']' || ch === '}') { if (depth === 0) break; depth -= 1; }
        else if (ch === ',' && depth === 0) break;
        bodyEnd += 1;
      }
      bodyEnd -= 1;
    }
    const params = page.slice(openParen + 1, closeParen);
    const body = page.slice(bodyStart, bodyEnd + 1);
    const fnText = '(function(' + params + ') ' + (block ? body : '{ return (' + body + '); }') + ')';
    try {
      const js = stripTypeScriptTypes(fnText, { mode: 'strip' });
      const fn = runInNewContext(js, Object.assign({}, constants), { timeout: 1000 });
      return { fn, raw: page.slice(match.index, bodyEnd + 1), params };
    } catch (error) { continue; }
  }
  return null;
}

function arkWorkbenchAreaApplier(page, constants) {
  let searchFrom = 0;
  while (true) {
    const anchor = page.indexOf('.onAreaChange(', searchFrom);
    if (anchor < 0) break;
    searchFrom = anchor + 14;
    let cursor = anchor + '.onAreaChange('.length;
    while (cursor < page.length && /\s/.test(page[cursor])) cursor += 1;
    if (page[cursor] !== '(') continue;
    const paramsEnd = arkBalanced(page, cursor, '(', ')');
    if (paramsEnd < 0) continue;
    const arrow = page.indexOf('=>', paramsEnd + 1);
    if (arrow < 0 || arrow - paramsEnd > 80) continue;
    let brace = arrow + 2;
    while (brace < page.length && /\s/.test(page[brace])) brace += 1;
    if (page[brace] !== '{') continue;
    const braceEnd = arkBalanced(page, brace, '{', '}');
    if (braceEnd < 0) continue;
    const body = page.slice(brace, braceEnd + 1);
    if (!body.includes('this.workbenchBounds = area') || !body.includes('this.workbenchWidth')) continue;
    const params = page.slice(cursor + 1, paramsEnd);
    const fnText = '(function(' + params + ') ' + body + ')';
    try {
      const js = stripTypeScriptTypes(fnText, { mode: 'strip' });
      const fn = runInNewContext(js, Object.assign({}, constants), { timeout: 1000 });
      return { apply: (host, area) => fn.call(host, host.workbenchBounds, area), raw: page.slice(anchor, braceEnd + 1) };
    } catch (error) { continue; }
  }
  const methods = arkMethodMap(page);
  for (const method of methods.values()) {
    if (method.isBuilder || !method.text.includes('this.workbenchBounds = area') ||
      !method.text.includes('this.workbenchWidth')) continue;
    const fnText = stripTypeScriptTypes('(function(host, area) { return host.' + method.name + '(area); })', { mode: 'strip' });
    const fn = runInNewContext(fnText, Object.assign({}, constants), { timeout: 1000 });
    return { apply: (host, area) => fn(host, area), raw: method.text };
  }
  return null;
}

function rowProjectionSurfaceModel(nativeSource) {
  const needle = 'if (this.rowProjectionMode()) {';
  const branches = [];
  let search = 0;
  while (search < nativeSource.length) {
    const start = nativeSource.indexOf(needle, search);
    if (start < 0) break;
    const brace = nativeSource.indexOf('{', start);
    const end = arkBalanced(nativeSource, brace, '{', '}');
    if (end < 0) break;
    const block = nativeSource.slice(start, end + 1);
    if (block.includes('rowProjectionHeight') && block.includes('snapshot.sessionId') &&
      block.includes('snapshot.contentHeight')) {
      branches.push({ start, end: end + 1, block });
    }
    search = end + 1;
  }
  assert.equal(branches.length, 1, 'exactly one row projection snapshot branch must stay extractable');
  const branch = branches[0];
  const methods = arkMethodMap(nativeSource);
  const seeds = ['rowProjectionMode'];
  for (const call of branch.block.matchAll(/this\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)) seeds.push(call[1]);
  const helpers = arkMethodClosure(methods, seeds).filter((method) => method.name !== 'rowProjectionMode');
  const lines = [
    'class RowProjectionSurfaceHarness {',
    '  constructor() {',
    '    this.reports = [];',
    '    this.bodyReady = false;',
    '    this.surfaceState = "";',
    '    this.rowProjectionHeight = 0;',
    '    this.rowProjectionMaxHeight = 420;',
    '    this.rowProjectionLastError = "";',
    '    this.sessionId = "";',
    '  }',
    '  rowProjectionMode(): boolean { return true; }',
    '  onRowProjectionHeight(sessionId: string, height: number): void { this.reports.push([sessionId, height]); }',
    ...helpers.map((method) => method.text),
    '  run(snapshot: any): void {',
    branch.block,
    '  }',
    '}',
    'RowProjectionSurfaceHarness',
  ];
  const constants = Object.assign({}, arkSimpleConstants(nativeSource), modeConstants, {
    hilog: { debug() {}, info() {}, warn() {}, error() {} },
    STATE_READY: 'ready', STATE_LOADING: 'loading', STATE_FAILED: 'failed', STATE_UNAVAILABLE: 'unavailable',
  });
  let Harness;
  try {
    Harness = runInNewContext(stripTypeScriptTypes(lines.join('\n'), { mode: 'strip' }), constants, { timeout: 2000 });
  } catch (error) {
    assert.fail('the real row projection snapshot branch must compile after extraction: ' + error.message);
  }
  const helperSource = helpers.map((method) => method.text).join('\n');
  return { Harness, branch, methods, helperSource, fieldDefaults: arkFieldDefaults(nativeSource, /rowProjection/i) };
}


function rowProjectionLimitRefreshModel(nativeSource) {
  const methods = arkMethodMap(nativeSource);
  for (const name of ['rowProjectionMaxHeightChanged', 'refreshRowProjectionLimit', 'poll', 'snapshotScript']) {
    assert.ok(methods.has(name), 'row projection limit refresh source must stay extractable: ' + name);
  }
  const selected = arkMethodClosure(methods, ['rowProjectionMaxHeightChanged', 'refreshRowProjectionLimit', 'poll', 'snapshotScript']);
  const names = new Set(selected.map((method) => method.name));
  for (const name of ['rowProjectionMaxHeightChanged', 'refreshRowProjectionLimit', 'poll', 'snapshotScript']) {
    assert.ok(names.has(name), 'row projection limit refresh closure must include ' + name);
  }
  const sidebarSlotIdsMatch = nativeSource.match(/const DESKTOP_SIDEBAR_SLOT_IDS: string\[\] = \[([\s\S]*?)\];/);
  assert.ok(sidebarSlotIdsMatch, 'row projection snapshot sidebar slot whitelist must stay explicit');
  const sidebarSlotIds = [...sidebarSlotIdsMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const constants = Object.assign({}, arkSimpleConstants(nativeSource), modeConstants, {
    hilog: { debug() {}, info() {}, warn() {}, error() {} },
    STATE_READY: 'ready', STATE_LOADING: 'loading', STATE_FAILED: 'failed', STATE_UNAVAILABLE: 'unavailable',
    DESKTOP_SIDEBAR_SLOT_IDS: sidebarSlotIds,
    desktopNativePluginSurfaceMode: nativeModeFunction(nativeSource),
    desktopSidebarSlotId: (value) => (typeof value === 'string' ? value : ''),
    desktopSidebarPanelFactorySlot: () => false,
  });
  const source = ['class RowProjectionLimitRefreshHarness {', ...selected.map((method) => method.text), '}', 'RowProjectionLimitRefreshHarness'].join('\n');
  let Harness;
  try {
    Harness = runInNewContext(stripTypeScriptTypes(source, { mode: 'strip' }), constants, { timeout: 3000 });
  } catch (error) {
    assert.fail('the real row projection limit refresh methods must compile after extraction: ' + error.message);
  }
  return { Harness, names };
}

function evaluateRowProjectionSnapshotScript(script, naturalHeight) {
  const attributes = new Map();
  const styles = new Map();
  const marker = {
    style: {
      setProperty: (key, value) => { styles.set(key, String(value)); },
      removeProperty: (key) => { styles.delete(key); },
    },
    getAttribute: (key) => (attributes.has(key) ? attributes.get(key) : null),
    setAttribute: (key, value) => { attributes.set(key, String(value)); },
    removeAttribute: (key) => { attributes.delete(key); },
    getBoundingClientRect: () => ({ height: naturalHeight, top: 0, bottom: naturalHeight, left: 0, right: 320, width: 320 }),
    scrollHeight: naturalHeight,
  };
  const document = {
    querySelector: (selector) => (selector === '[data-dshm-native-sidebar-session-row]' ? marker : null),
    querySelectorAll: () => [],
    documentElement: { style: {} },
  };
  const window = {
    location: { origin: 'https://client.example', href: 'https://client.example/app' },
    innerWidth: 900, innerHeight: 600, visualViewport: null,
  };
  const sandbox = {
    window,
    document,
    globalThis: {
      __DSHM_NATIVE_PLUGIN_SURFACE__: {
        mode: 'sidebar-session-row',
        snapshot: () => ({
          mode: 'sidebar-session-row', ready: true, error: '', sessionId: 's1',
          sections: [], menuItems: [], contentHeight: 0,
        }),
      },
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto' }),
  };
  const result = JSON.parse(runInNewContext(script, sandbox, { timeout: 2000 }));
  return { result, attributes, styles, marker };
}

function checkRowProjectionLimitRefresh(nativeSource) {
  const model = rowProjectionLimitRefreshModel(nativeSource);
  const makeRefreshSurface = (initialLimit, measured) => {
    const surface = new model.Harness();
    const scripts = [];
    const reports = [];
    const timers = [];
    surface.mode = 'sidebar-session-row';
    surface.origin = 'https://client.example';
    surface.sessionId = 's1';
    surface.presetSidebarSlotId = '';
    surface.generalInline = false;
    surface.alive = true;
    surface.readyDoc = true;
    surface.controllerAttached = true;
    surface.hostVisible = true;
    surface.revision = 1;
    surface.documentEpoch = 0;
    surface.busy = false;
    surface.surfaceState = 'ready';
    surface.rowProjectionMaxHeight = initialLimit;
    surface.rowProjectionMeasuredHeight = measured;
    surface.rowProjectionHeight = Math.min(measured, initialLimit);
    surface.rowProjectionRefreshPending = false;
    surface.rowProjectionReportedSession = '';
    surface.rowProjectionReportedHeight = 0;
    surface.bodyReady = true;
    surface.onRowProjectionHeight = (sessionId, height) => { reports.push([sessionId, height]); };
    surface.acceptDocument = () => true;
    surface.current = () => true;
    surface.consume = () => {};
    surface.controller = {
      getUrl: () => 'https://client.example/app',
      runJavaScript: (script) => { scripts.push(script); return Promise.resolve('{}'); },
    };
    surface.setTimeoutStub = (fn, ms) => { timers.push(ms); return timers.length; };
    const pollErrors = [];
    const realPoll = surface.poll;
    surface.poll = function () {
      const pending = realPoll.call(this);
      pending.catch((error) => { pollErrors.push(String(error && error.stack ? error.stack : error)); });
      return pending;
    };
    let scriptProbeError = '';
    try { surface.snapshotScript(); } catch (error) { scriptProbeError = String(error && error.stack ? error.stack : error); }
    return { surface, scripts, reports, timers, pollErrors, scriptProbeError };
  };

  // 缩小：400vp 已测卡片在工作台 300vp 时，Watch 必须立刻把 284vp 新上限推给当前文档。
  const shrink = makeRefreshSurface(420, 400);
  shrink.surface.rowProjectionMaxHeight = 284;
  shrink.surface.rowProjectionMaxHeightChanged();
  assert.equal(shrink.surface.rowProjectionHeight, 284,
    'lowering rowProjectionMaxHeight must immediately clamp the native card height to 284');
  assert.deepEqual(shrink.reports[shrink.reports.length - 1], ['s1', 284],
    'lowering rowProjectionMaxHeight must report the new clamped height back to the host');
  assert.equal(shrink.surface.bodyReady, true, 'a resized row projection must stay body-ready');
  assert.equal(shrink.scripts.length, 1,
    'rowProjectionMaxHeightChanged must push a measurement script to the current document immediately: ' + shrink.pollErrors.join(' | ') + ' probe=' + shrink.scriptProbeError);
  assert.equal(shrink.timers.length, 0,
    'rowProjectionMaxHeightChanged must not defer the page limit refresh behind a poll timer');
  assert.match(shrink.scripts[0], /var rowLimit = 284;/,
    'the immediately pushed script must bake in the new 284vp limit');
  const shrunkPage = evaluateRowProjectionSnapshotScript(shrink.scripts[0], 400);
  assert.equal(shrunkPage.result.contentHeight, 400,
    'the shrunk page script must still report the natural content height');
  assert.equal(shrunkPage.attributes.get('data-dshm-native-row-scroll'), 'true',
    'the shrunk page script must enable the internal scroll viewport on the row skeleton');
  assert.equal(shrunkPage.styles.get('max-height'), '284px',
    'the shrunk page script must apply the new 284px max-height immediately');
  assert.equal(shrunkPage.styles.get('overflow-y'), 'auto',
    'the shrunk page script must enable overflow-y scrolling immediately');
  assert.equal(shrunkPage.styles.get('overflow-x'), 'hidden',
    'the shrunk page script must keep horizontal overflow hidden');

  // 放大：上限恢复 420vp 后，同一入口必须立刻撤回 DOM 上的旧限幅与内部滚动。
  const grow = makeRefreshSurface(284, 400);
  grow.surface.rowProjectionMeasuredHeight = 400;
  grow.surface.rowProjectionHeight = 284;
  grow.surface.rowProjectionReportedSession = 's1';
  grow.surface.rowProjectionReportedHeight = 284;
  grow.surface.rowProjectionMaxHeight = 420;
  grow.surface.rowProjectionMaxHeightChanged();
  assert.equal(grow.surface.rowProjectionHeight, 400,
    'raising rowProjectionMaxHeight back to 420 must restore the 400vp native height');
  assert.deepEqual(grow.reports[grow.reports.length - 1], ['s1', 400],
    'raising rowProjectionMaxHeight must report the restored height back to the host');
  assert.equal(grow.scripts.length, 1,
    'raising rowProjectionMaxHeight must also refresh the current document immediately');
  assert.match(grow.scripts[0], /var rowLimit = 420;/,
    'the immediately pushed script must use the restored 420vp limit');
  const grownPage = evaluateRowProjectionSnapshotScript(grow.scripts[0], 400);
  assert.equal(grownPage.result.contentHeight, 400,
    'the grown page script must report the natural content height');
  assert.equal(grownPage.styles.has('max-height'), false,
    'the grown page script must remove the stale max-height so the card is not locked short');
  assert.equal(grownPage.styles.has('overflow-y'), false,
    'the grown page script must remove the stale overflow-y scroll viewport');
  assert.equal(grownPage.attributes.has('data-dshm-native-row-scroll'), false,
    'the grown page script must clear the row scroll marker');
}

function checkSidebarRowProjectionPlacement(nativeSource = nativeSurface, page = workspacePage) {
  // ── 1. 新增属性：高度回传携带会话 id；上限是 @Prop 默认 420，分支不得硬编码旧常量。
  const emitterPattern = /onRowProjectionHeight\s*:\s*\(\s*sessionId\s*:\s*string\s*,\s*height\s*:\s*number\s*\)\s*=>\s*void\s*=\s*\([^)]*\)\s*(?::\s*void)?\s*=>\s*\{[^}]*\}\s*;/;
  assert.match(nativeSource, emitterPattern,
    'DesktopNativePluginSurface must declare onRowProjectionHeight(sessionId: string, height: number) with a no-op default');
  assert.match(nativeSource, /@Prop\s+(?:@Watch\([^)]*\)\s+)?rowProjectionMaxHeight\s*:\s*number\s*=\s*420\s*;/,
    'DesktopNativePluginSurface must declare @Prop rowProjectionMaxHeight: number = 420');
  assert.ok(nativeSource.includes('rowProjectionHeight = 0'), 'row projection height reset must stay explicit');
  const model = rowProjectionSurfaceModel(nativeSource);
  const branchClosure = model.branch.block + '\n' + model.helperSource;
  assert.ok(branchClosure.includes('this.rowProjectionMaxHeight'),
    'the row projection snapshot branch must clamp through the rowProjectionMaxHeight prop, not a stale constant');
  assert.ok(/onRowProjectionHeight\s*\(/.test(branchClosure),
    'the row projection branch must report measured height through onRowProjectionHeight');
  const makeSurface = (sessionId = 's1', maxHeight = 420) => {
    const surface = new model.Harness();
    for (const [name, value] of Object.entries(model.fieldDefaults)) surface[name] = value;
    surface.sessionId = sessionId;
    surface.rowProjectionMaxHeight = maxHeight;
    return surface;
  };
  const snapshotOf = (over) => Object.assign({ sessionId: 's1', ready: true, error: '', contentHeight: 0 }, over);
  const lastReport = (surface) => surface.reports[surface.reports.length - 1];

  const measured = makeSurface();
  measured.run(snapshotOf({ contentHeight: 600 }));
  assert.equal(measured.rowProjectionHeight, 420,
    'the default rowProjectionMaxHeight prop must cap an over-tall row projection at 420');
  assert.equal(measured.bodyReady, true);
  assert.deepEqual(Array.from(lastReport(measured)), ['s1', 420],
    'the measured height must be reported back with the exact session id');
  const exactHeight = makeSurface();
  exactHeight.run(snapshotOf({ contentHeight: 137 }));
  assert.equal(exactHeight.rowProjectionHeight, 137, 'a real measured height below the cap must be kept exactly');
  assert.deepEqual(Array.from(lastReport(exactHeight)), ['s1', 137]);
  const loweredCap = makeSurface('s1', 300);
  loweredCap.run(snapshotOf({ contentHeight: 600 }));
  assert.equal(loweredCap.rowProjectionHeight, 300,
    'the rowProjectionMaxHeight prop must actually drive the clamp (300 must cap 600 at 300)');
  assert.deepEqual(Array.from(lastReport(loweredCap)), ['s1', 300]);

  // 错误 / 空内容 / 错会话 / 空注入会话不得保留旧高度，必须回传 (当前会话, 0)。
  const errored = makeSurface();
  errored.run(snapshotOf({ contentHeight: 180 }));
  assert.deepEqual(Array.from(lastReport(errored)), ['s1', 180]);
  errored.run(snapshotOf({ ready: false, error: 'sidebar-session-row-empty', contentHeight: 0 }));
  assert.equal(errored.rowProjectionHeight, 0, 'an error snapshot must clear the previous measured height');
  assert.equal(errored.bodyReady, false);
  assert.deepEqual(Array.from(lastReport(errored)), ['s1', 0],
    'an error snapshot must notify the host with height 0 so no stale height survives');
  const emptied = makeSurface();
  emptied.run(snapshotOf({ contentHeight: 180 }));
  emptied.run(snapshotOf({ contentHeight: 0 }));
  assert.equal(emptied.rowProjectionHeight, 0, 'a ready snapshot with zero content height must clear the old height');
  assert.deepEqual(Array.from(lastReport(emptied)), ['s1', 0]);
  const wrongSession = makeSurface();
  wrongSession.run(snapshotOf({ contentHeight: 180 }));
  wrongSession.run(snapshotOf({ sessionId: 'other', contentHeight: 180 }));
  assert.equal(wrongSession.rowProjectionHeight, 0, 'another session snapshot must never reuse the previous height');
  assert.equal(wrongSession.bodyReady, false);
  assert.deepEqual(Array.from(lastReport(wrongSession)), ['s1', 0]);
  const freshEmpty = makeSurface('');
  freshEmpty.run(snapshotOf({ sessionId: '', contentHeight: 180 }));
  assert.equal(freshEmpty.rowProjectionHeight, 0, 'an empty injected session must never become ready on height');
  assert.equal(freshEmpty.bodyReady, false);
  assert.equal(freshEmpty.reports.some((entry) => Number(entry[1]) > 0), false,
    'an empty injected session must never report a positive height');
  const emptiedTarget = makeSurface('s1');
  emptiedTarget.run(snapshotOf({ contentHeight: 180 }));
  assert.deepEqual(Array.from(lastReport(emptiedTarget)), ['s1', 180]);
  emptiedTarget.sessionId = '';
  emptiedTarget.run(snapshotOf({ sessionId: '', contentHeight: 180 }));
  assert.equal(emptiedTarget.rowProjectionHeight, 0, 'switching to an empty session must not reuse the old height');
  assert.equal(emptiedTarget.bodyReady, false);
  assert.deepEqual(Array.from(lastReport(emptiedTarget)), ['s1', 0],
    'an empty session after a measured row must clear the old session height with 0');

  // restart 清空旧高度时必须同步回传 0（否则宿主还按上一行的高度算 y）。
  const restartBody = methodBodyOf(nativeSource, 'private restart(): void {');
  assert.ok(restartBody.length > 0, 'the surface restart method must stay extractable');
  const zeroCallback = /onRowProjectionHeight\s*\([^;]*,\s*0\s*\)/;
  let restartNotifies = zeroCallback.test(restartBody);
  const restartQueue = [...restartBody.matchAll(/this\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)].map((call) => call[1]);
  const restartSeen = new Set();
  while (!restartNotifies && restartQueue.length > 0) {
    const name = restartQueue.shift();
    if (restartSeen.has(name)) continue;
    restartSeen.add(name);
    const helper = model.methods.get(name);
    if (helper === undefined) continue;
    if (zeroCallback.test(helper.text)) { restartNotifies = true; break; }
    for (const call of helper.text.matchAll(/this\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)) restartQueue.push(call[1]);
  }
  assert.ok(restartNotifies, 'restart must report height 0 for the row projection so the host drops the old height');

  // ── 1b. 窗口变矮：400vp 已测卡片不能因超过新工作台高度而被卸载，必须按上限收缩并保持上下 8vp。
  checkRowProjectionLimitRefresh(nativeSource);

  // ── 2. 原生宿主：提取真实 rowProjection 方法，用真实 Area 数值驱动挂载几何。
  const pageMethods = arkMethodMap(page);
  const pageConstants = Object.assign({}, arkSimpleConstants(nativeSurface), arkSimpleConstants(page), modeConstants, {
    desktopNativePluginTarget: (url) => url,
    desktopSubagentFromSummary: () => undefined,
    hilog: { debug() {}, info() {}, warn() {}, error() {} },
  });
  const wiring = arkBuilderCallback(page, 'onRowProjectionHeight', pageConstants);
  assert.ok(wiring !== null,
    'DesktopWorkspace must wire the onRowProjectionHeight callback into DesktopNativePluginSurface');
  assert.ok(wiring.raw.includes('this.'), 'the onRowProjectionHeight wiring must call back into the workspace host');
  const geometry = [...pageMethods.values()].find((method) => !method.isBuilder &&
    method.text.slice(0, method.text.indexOf('{')).includes('DesktopSidebarRowProjectionRect') &&
    method.text.includes('sessionRowBounds')) || pageMethods.get('rowProjectionRect');
  assert.ok(geometry !== undefined && !geometry.isBuilder,
    'the row projection mount geometry method must stay extractable');
  const targetMethod = pageMethods.get('rowProjectionTarget') || [...pageMethods.values()].find((method) =>
    !method.isBuilder && method.text.includes('rowProjectionAnchor') && method.text.includes('pluginShellRowLive'));
  const liveRowMethod = pageMethods.get('rowProjectionLiveRow') || [...pageMethods.values()].find((method) =>
    !method.isBuilder && method.text.includes('hoveredSessionRow') && method.text.includes('menuSessionRow') &&
    method.name !== (targetMethod === undefined ? '' : targetMethod.name));
  const builderLayer = [...pageMethods.values()].find((method) => method.name === 'SidebarRowProjectionLayer') ||
    [...pageMethods.values()].find((method) => method.isBuilder && method.text.includes('DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SESSION_ROW') &&
      method.text.includes('onRowProjectionHover'));
  assert.ok(builderLayer !== undefined, 'the SidebarRowProjectionLayer builder must stay extractable');
  assert.ok(/if\s*\([^\n{]*\.width\s*>\s*0\s*\)/.test(builderLayer.text),
    'the row projection host must only be created when the computed mount width is positive');
  assert.ok(builderLayer.text.includes('onRowProjectionHeight:'),
    'the row projection layer must pass onRowProjectionHeight to the mounted surface');
  const applier = arkWorkbenchAreaApplier(page, pageConstants);
  assert.ok(applier !== null, 'the real workbench onAreaChange Area handler must stay extractable');

  const wiringCalls = [...wiring.raw.matchAll(/this\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)].map((call) => call[1]);
  const seeds = [geometry.name, ...wiringCalls];
  if (targetMethod !== undefined) seeds.push(targetMethod.name);
  if (liveRowMethod !== undefined) seeds.push(liveRowMethod.name);
  const selected = arkMethodClosure(pageMethods, seeds);
  assert.ok(selected.some((method) => method.name === geometry.name),
    'the real geometry method must be part of the extracted host');
  const hostClassSource = ['class RowProjectionHost {', ...selected.map((method) => method.text), '}', 'RowProjectionHost'].join('\n');
  let Host;
  try {
    Host = runInNewContext(stripTypeScriptTypes(hostClassSource, { mode: 'strip' }), pageConstants, { timeout: 3000 });
  } catch (error) {
    assert.fail('the extracted row projection host methods must compile: ' + error.message);
  }
  const fieldDefaults = arkFieldDefaults(page, /^rowProjection/i);
  const areaOf = (globalX, globalY, width, height) => ({
    globalPosition: { x: globalX, y: globalY },
    width, height,
  });
  const MARGIN = 8;
  const SIDE_MARGIN = 16;
  const MIN_WIDTH = 200;
  const MAX_WIDTH = 320;
  const GAP = 6;
  const PROBE_HEIGHT = 48;
  const createHost = (options = {}) => {
    const host = new Host();
    for (const [name, value] of Object.entries(fieldDefaults)) host[name] = value;
    const width = options.width === undefined ? 900 : options.width;
    const height = options.height === undefined ? 600 : options.height;
    const originX = options.originX === undefined ? 100 : options.originX;
    const originY = options.originY === undefined ? 50 : options.originY;
    const sidebarWidth = options.sidebarWidth === undefined ? 260 : options.sidebarWidth;
    const rowY = options.rowY === undefined ? 150 : options.rowY;
    host.sessionId = 's1';
    host.workbenchBounds = areaOf(originX, originY, width, height);
    host.sidebarListBounds = areaOf(originX, originY, sidebarWidth, height - 80);
    host.sessionRowBounds = new Map([
      ['s1', areaOf(originX, originY + rowY, sidebarWidth, 36)],
      ['s2', areaOf(originX, originY + 120, sidebarWidth, 36)],
    ]);
    host.workbenchWidth = width;
    host.workbenchHeight = height;
    host.panel = 'session';
    host.settingsOpen = false;
    host.pageVisible = true;
    host.ready = true;
    host.hostUrl = 'https://dshm.example/app';
    host.sessionSummaries = [{ id: 's1', blank: false }, { id: 's2', blank: false }];
    host.archivedIds = new Set();
    host.groups = [];
    host.data = {};
    host.pluginShellTarget = '';
    host.pluginShellSourceOwner = null;
    host.pluginShellSourceHost = '';
    host.pluginShellSession = '';
    host.pluginShellTargetKind = '';
    host.pluginShellMode = '';
    host.menuSessionRow = options.menuSessionRow === undefined ? '' : options.menuSessionRow;
    host.hoveredSessionRow = options.hoveredSessionRow === undefined ? 's1' : options.hoveredSessionRow;
    host.keyboardModality = false;
    host.focusedSessionRow = '';
    host.rowProjectionAnchor = options.rowProjectionAnchor === undefined ? '' : options.rowProjectionAnchor;
    host.sidebarRowContext = undefined;
    host.sessionDrag = undefined;
    host.workspaceDragId = '';
    host.sidebarResizing = false;
    host.dockDragTitle = '';
    host.dockDragWidth = 0;
    host.dockDragFraction = 0;
    host.sidebarResizing = false;
    host.sidebarWidth = sidebarWidth;
    host.sidebarTrackWidth = sidebarWidth;
    host.sidebarUserWidth = 0;
    host.sidebarCollapsed = false;
    host.sidebarManualCollapsed = false;
    host.sidebarAutoCollapsed = false;
    host.defaultDockWidth = 0;
    host.resizeSettingsSurface = () => {};
    host.openFirstTimelineTree = () => {};
    host.setSidebarCollapsedNow = () => {};
    host.clampSidebarWidth = (value) => Math.max(160, Math.min(280, value));
    return host;
  };
  const rectOf = (host, id = 's1') => host[geometry.name](id);
  const reportHeight = (host, sessionId, height) => { wiring.fn.call(host, sessionId, height); };
  const sidebarRight = (host) => {
    const list = host.sidebarListBounds;
    return Number(list.globalPosition.x) + Number(list.width) - Number(host.workbenchBounds.globalPosition.x);
  };
  const assertContains = (host, rect, label) => {
    assert.ok(rect.width > 0, label + ': mounted rectangle must have positive width');
    assert.ok(rect.x >= Math.round(sidebarRight(host)),
      label + ': card left ' + rect.x + ' must not cover the sidebar right edge ' + sidebarRight(host));
    assert.ok(rect.x >= Math.round(sidebarRight(host)) + GAP - 1,
      label + ': card must keep the original gap to the right of the sidebar');
    assert.ok(rect.x + rect.width <= host.workbenchWidth - SIDE_MARGIN,
      label + ': card right ' + (rect.x + rect.width) + ' must stay within window - 16 ('
        + (host.workbenchWidth - SIDE_MARGIN) + ')');
    assert.ok(rect.width >= MIN_WIDTH && rect.width <= MAX_WIDTH,
      label + ': width ' + rect.width + ' must stay in [200, 320]');
  };
  const expectedClampedY = (rowY, cardHeight, windowHeight) =>
    Math.max(MARGIN, Math.min(rowY, windowHeight - MARGIN - cardHeight));

  // 宽窗：原位 320 宽，贴在侧栏右缘之外，不压侧栏。
  const wide = createHost({ width: 900, height: 600, rowY: 150 });
  const wideRect = rectOf(wide);
  assert.equal(wideRect.width, 320, 'a wide window must keep the original 320vp card width');
  assert.equal(wideRect.x, Math.round(sidebarRight(wide)) + GAP, 'the card x must preserve the original sidebar gap');
  assert.equal(wideRect.y, 150, 'a row with room below keeps its own y');
  assertContains(wide, wideRect, 'wide');

  // 中等窗宽：可用宽度在 200..320 之间时取实际可用宽度，右侧正好留 16。
  const medium = createHost({ width: 500, height: 600, rowY: 150 });
  const mediumRect = rectOf(medium);
  assert.equal(mediumRect.width, 218, 'a medium window must shrink the card to the available width (500 - 266 - 16)');
  assert.equal(mediumRect.x + mediumRect.width, 500 - SIDE_MARGIN, 'the card right edge must keep exactly 16vp margin');
  assertContains(medium, mediumRect, 'medium');

  // 窄窗：可用宽度 < 200 时不创建（width 0），绝不允许旧的 Math.max(200, ...) 撑出右缘。
  for (const narrowWidth of [450, 481]) {
    const narrow = createHost({ width: narrowWidth, height: 600, rowY: 150 });
    const narrowRect = rectOf(narrow);
    assert.equal(narrowRect.width, 0,
      'a window with less than 200vp available (width ' + narrowWidth + ') must not create the card host');
    assert.equal(narrowRect.x, 0, 'an unmounted row projection must report a zero x');
    assert.equal(narrowRect.y, 0, 'an unmounted row projection must report a zero y');
  }
  const boundary = createHost({ width: 482, height: 600, rowY: 150 });
  const boundaryRect = rectOf(boundary);
  assert.equal(boundaryRect.width, 200, 'exactly 200vp available must mount at the 200vp minimum width');
  assert.equal(boundaryRect.x + boundaryRect.width, 482 - SIDE_MARGIN);
  assertContains(boundary, boundaryRect, 'boundary');

  // 底行：按当前会话的实测高度上移 y，底部至少留 8vp；旧实现 y 固定在行顶会越界。
  const bottom = createHost({ width: 900, height: 400, rowY: 360 });
  const unmeasuredRect = rectOf(bottom);
  assert.equal(unmeasuredRect.y, expectedClampedY(360, PROBE_HEIGHT, 400),
    'an unmeasured bottom row must reserve the 48vp probe height and stay 8vp above the bottom edge');
  assert.ok(unmeasuredRect.y + PROBE_HEIGHT <= 400 - MARGIN,
    'the unmeasured probe card must not cross the bottom margin');
  reportHeight(bottom, 's1', 180);
  let bottomRect = rectOf(bottom);
  assert.equal(bottomRect.y, expectedClampedY(360, 180, 400),
    'the bottom row must move up using the exact measured height of the current session');
  assert.equal(bottomRect.y, 212, '360 row with 180 measured card in a 400 window must clamp y to 212');
  assert.equal(bottomRect.y + 180, 400 - MARGIN, 'the bottom row card must end exactly 8vp above the window bottom');
  reportHeight(bottom, 's1', 300);
  bottomRect = rectOf(bottom);
  assert.equal(bottomRect.y, expectedClampedY(360, 300, 400),
    'a taller measured card must move y up further so the bottom stays inside the 8vp margin');
  reportHeight(bottom, 's1', 30);
  bottomRect = rectOf(bottom);
  assert.equal(bottomRect.y, 360, 'a short measured card on a bottom row keeps the row top when it already fits');
  reportHeight(bottom, 's1', 180);
  assert.equal(rectOf(bottom).y, 212);

  // 顶行：y 不小于 8vp。
  const top = createHost({ width: 900, height: 400, rowY: 2 });
  reportHeight(top, 's1', 180);
  const topRect = rectOf(top);
  assert.equal(topRect.y, MARGIN, 'a top row must keep at least 8vp above the card');
  assert.ok(topRect.y >= MARGIN);

  // 清空：报告 0 后必须丢弃旧高度，几何回到探测高度，不能继续用 180 / 300 的旧值。
  const cleared = createHost({ width: 900, height: 400, rowY: 360 });
  reportHeight(cleared, 's1', 180);
  assert.equal(rectOf(cleared).y, 212);
  reportHeight(cleared, 's1', 0);
  assert.equal(rectOf(cleared).y, expectedClampedY(360, PROBE_HEIGHT, 400),
    'clearing the session height to 0 must drop the old 180vp height and fall back to the probe height');
  assert.notEqual(rectOf(cleared).y, 212, 'a cleared height must never keep the old adjusted y');

  // 会话精确性：别的会话（含空会话）上报的高度不得作用到当前行，也不得被当前行复用。
  const isolated = createHost({ width: 900, height: 400, rowY: 360 });
  reportHeight(isolated, 's2', 300);
  assert.equal(rectOf(isolated, 's1').y, expectedClampedY(360, PROBE_HEIGHT, 400),
    'a height reported for another session must not be applied to this row');
  reportHeight(isolated, 's1', 180);
  assert.equal(rectOf(isolated, 's1').y, 212);
  reportHeight(isolated, 's2', 300);
  reportHeight(isolated, 's2', 0);
  assert.equal(rectOf(isolated, 's1').y, 212,
    'reports from another session must not overwrite or clear the current session height');
  const emptyCallback = createHost({ width: 900, height: 400, rowY: 360 });
  reportHeight(emptyCallback, '', 300);
  assert.equal(rectOf(emptyCallback, 's1').y, expectedClampedY(360, PROBE_HEIGHT, 400),
    'an empty-session height report must never be reused by a real row');
  reportHeight(emptyCallback, '', 0);
  assert.equal(rectOf(emptyCallback, 's1').y, expectedClampedY(360, PROBE_HEIGHT, 400));
  // 当前目标已被清空（无悬停 / 无锚点）且页面报空会话 0：旧高度必须收回，目标恢复后不得复用旧值。
  const droppedTarget = createHost({ width: 900, height: 400, rowY: 360 });
  reportHeight(droppedTarget, 's1', 180);
  assert.equal(rectOf(droppedTarget, 's1').y, 212);
  droppedTarget.hoveredSessionRow = '';
  droppedTarget.rowProjectionAnchor = '';
  reportHeight(droppedTarget, '', 0);
  droppedTarget.hoveredSessionRow = 's1';
  assert.equal(rectOf(droppedTarget, 's1').y, expectedClampedY(360, PROBE_HEIGHT, 400),
    'an empty-session clear must drop the old measured height instead of reusing it when the row returns');
  assert.notEqual(rectOf(droppedTarget, 's1').y, 212);

  // 窗口变化：走真实的 workbench onAreaChange 处理器，几何必须随 Area 重算。
  const resized = createHost({ width: 900, height: 400, rowY: 360 });
  reportHeight(resized, 's1', 180);
  assert.equal(rectOf(resized).y, 212);
  applier.apply(resized, areaOf(100, 50, 450, 400));
  assert.equal(resized.workbenchWidth, 450, 'the real Area handler must update workbenchWidth');
  assert.equal(rectOf(resized).width, 0, 'narrowing the window below the 200vp budget must unmount the card');
  applier.apply(resized, areaOf(100, 50, 482, 400));
  const resizedBoundary = rectOf(resized);
  assert.equal(resizedBoundary.width, 200, 'resizing back to the 200vp budget must mount at the minimum width');
  assertContains(resized, resizedBoundary, 'resize-boundary');
  applier.apply(resized, areaOf(100, 50, 900, 300));
  const resizedHeight = rectOf(resized);
  assert.equal(resized.workbenchHeight, 300, 'the real Area handler must update workbenchHeight');
  assert.equal(resizedHeight.width, 320, 'widening back must restore the 320vp card width');
  assert.equal(resizedHeight.y, expectedClampedY(360, 180, 300),
    'changing the window height must recompute y from the current measured height');
  assert.equal(resizedHeight.y, 112);
  assert.equal(resizedHeight.y + 180, 300 - MARGIN);
  applier.apply(resized, areaOf(100, 50, 900, 600));
  assert.equal(rectOf(resized).y, 360, 'growing the window back must let the row return to its own y');

  // 窗口变矮：400vp 已测卡片在工作台 300vp 时仍有投影（width > 0），按上限缩到 284vp 且上下各留 8vp；
  // 放大回 600vp 后恢复 400vp / 原 y，绝不经历卸载重建。
  const shrunkWindow = createHost({ width: 900, height: 600, rowY: 150 });
  reportHeight(shrunkWindow, 's1', 400);
  const beforeShrink = rectOf(shrunkWindow);
  assert.equal(beforeShrink.width, 320, 'the 400vp measured card must be mounted at full window height');
  assert.equal(beforeShrink.height, 400, 'the measured 400vp card height must be kept when it fits');
  applier.apply(shrunkWindow, areaOf(100, 50, 900, 300));
  const shrunkRect = rectOf(shrunkWindow);
  assert.ok(shrunkRect.width > 0,
    'shrinking the workbench to 300vp must keep the 400vp measured row projection mounted instead of returning an empty rect');
  assert.equal(shrunkRect.height, 284,
    'a 400vp measured card in a 300vp workbench must clamp to 284vp (300 - 8 - 8)');
  assert.ok(shrunkRect.y >= MARGIN, 'the shrunk card must keep at least 8vp above it, got y=' + shrunkRect.y);
  assert.equal(shrunkRect.y + shrunkRect.height, 300 - MARGIN,
    'the shrunk card must end exactly 8vp above the 300vp workbench bottom');
  applier.apply(shrunkWindow, areaOf(100, 50, 900, 600));
  const restoredRect = rectOf(shrunkWindow);
  assert.equal(restoredRect.width, 320, 'growing back must keep the same mounted card');
  assert.equal(restoredRect.height, 400, 'growing back must restore the original 400vp measured height');
  assert.equal(restoredRect.y, 150, 'growing back must restore the row own y');

  // 打开行菜单：不得继续投影本行（即使悬停 / 旧锚点还停留在这行上）。
  assert.ok(targetMethod !== undefined, 'the row projection target selector must stay extractable');
  const menuOpen = createHost({ width: 900, height: 600, rowY: 150,
    menuSessionRow: 's1', hoveredSessionRow: 's1', rowProjectionAnchor: 's1' });
  assert.equal(menuOpen[targetMethod.name](), '',
    'an open row menu on s1 must not keep projecting that row even while it is hovered and anchored');
  const menuAnchorOnly = createHost({ width: 900, height: 600, rowY: 150,
    menuSessionRow: 's1', hoveredSessionRow: '', rowProjectionAnchor: 's1' });
  assert.equal(menuAnchorOnly[targetMethod.name](), '',
    'the hold-period anchor must not keep projecting a row whose menu is open');
  if (liveRowMethod !== undefined) {
    const liveMenu = createHost({ menuSessionRow: 's1', hoveredSessionRow: 's1', rowProjectionAnchor: 's1' });
    assert.notEqual(liveMenu[liveRowMethod.name](), 's1',
      'rowProjectionLiveRow must not treat an open menu row as the projected row');
  }
  const normalHover = createHost({ width: 900, height: 600, rowY: 150,
    menuSessionRow: '', hoveredSessionRow: 's1' });
  assert.equal(normalHover[targetMethod.name](), 's1',
    'a normal hovered row without an open menu must still be projected');

  // ── 4. 顶层 Stack 兄弟顺序：行卡必须晚于页脚（同层同默认 zIndex，后挂者在上），
  //       且早于菜单 / 弹窗等上层浮层；页脚自身内部命中配置保持不变。
  const rowLayerBuilder = pageMethods.get('SidebarRowProjectionLayer');
  const footerLayerBuilder = pageMethods.get('SidebarFooterLayer');
  assert.ok(rowLayerBuilder !== undefined && footerLayerBuilder !== undefined,
    'both sidebar projection layer builders must stay extractable');
  assert.equal(rowLayerBuilder.text.includes('.zIndex('), false,
    'SidebarRowProjectionLayer must keep the shared default zIndex instead of a custom zIndex');
  assert.equal(footerLayerBuilder.text.includes('.zIndex('), false,
    'SidebarFooterLayer must keep the shared default zIndex so sibling order decides paint and hit-test order');
  assert.ok(footerLayerBuilder.text.includes('.hitTestBehavior(HitTestMode.Transparent)'),
    'the footer layer must keep its transparent hit-test container so only real footer content takes hits');
  assert.ok(footerLayerBuilder.text.includes('onFooterHeight:'),
    'the footer layer must keep consuming the measured footer height');
  const buildStart = page.indexOf('\n  build() {');
  assert.ok(buildStart >= 0, 'DesktopWorkspace build() must stay extractable');
  const buildEnd = page.indexOf("\n    }.width('100%').height('100%')", buildStart);
  assert.ok(buildEnd > buildStart, 'DesktopWorkspace build root Stack must stay extractable');
  const build = page.slice(buildStart, buildEnd);
  const footerCall = build.indexOf('this.SidebarFooterLayer()');
  const rowCall = build.indexOf('this.SidebarRowProjectionLayer()');
  assert.ok(footerCall >= 0, 'build() must keep calling SidebarFooterLayer');
  assert.ok(rowCall >= 0, 'build() must keep calling SidebarRowProjectionLayer');
  assert.ok(build.indexOf('this.SidebarRowProjectionLayer()', rowCall + 1) < 0,
    'build() must mount SidebarRowProjectionLayer exactly once');
  assert.ok(build.slice(Math.max(0, footerCall - 80), footerCall).includes('if (this.sidebarFooterVisible()) {'),
    'SidebarFooterLayer must stay gated by sidebarFooterVisible() so no-projection behavior is unchanged');
  assert.ok(rowCall > footerCall,
    'SidebarRowProjectionLayer must be mounted after SidebarFooterLayer: equal default zIndex means the later sibling paints and hit-tests above the footer projection');
  for (const overlay of [
    'this.PluginShellOverlay(',
    'DesktopAccountOnboardingLayer({',
    'DesktopRemoteFeedbackToast({',
    'DesktopTerminalCleanupOverlay({',
    'Image(this.themeFadePixel)',
  ]) {
    const overlayCall = build.indexOf(overlay);
    assert.ok(overlayCall >= 0, 'build() must keep the upper overlay ' + overlay);
    assert.ok(rowCall < overlayCall,
      'SidebarRowProjectionLayer must stay below the menu / dialog overlay ' + overlay);
  }
}


const SIDEBAR_DRAWER_MODES = [
  'sidebar-session-details',
  'sidebar-session-row',
  'sidebar-footer',
  'sidebar-slot',
  'sidebar-more',
];

/**
 * 侧栏抽屉隔离行为门禁（真实 client.js 接口 + 真实 DOM 树 + 最小 CSS 级联）：
 * 覆盖除既有 row 源码门禁外的四个同族模式（sidebar-slot / sidebar-session-details /
 * sidebar-footer / sidebar-more），并复核 row：
 *   · 窄屏折叠抽屉里，唯一目标所在侧栏列的 inert 被精准摘掉，transform 不再把
 *     fixed 后代移出视口、遮罩不命中，目标在视口内真实可命中；
 *   · 宽屏（无抽屉帧）不释放 inert、不改列样式；
 *   · 主界面（center/rightbar/bottom）的 inert 原样保留；
 *   · 非目标元素 / 祖先 inert / 弹窗 portal 的 inert 一律不碰；
 *   · 卸载后恢复被摘掉的列 inert、撤销样式与根属性，观察器失效。
 * 不按内部函数名断言，不把 native-menu 纳入门禁。
 */
function checkSidebarDrawerBehavior(source) {
  const VIEW_WIDTH = 320;
  const VIEW_HEIGHT = 640;
  const matchesSimple = (node, simple) => {
    let text = simple.trim();
    if (text.length === 0) return false;
    if (text === '*') return true;
    if (/::|:(hover|focus|active|first-child|last-child|not)\(/.test(text)) return false;
    const hasMatch = /:has\(([^()]+)\)/.exec(text);
    if (hasMatch !== null) {
      const inner = hasMatch[1].trim();
      let hasHit = false;
      try { hasHit = node.querySelectorAll(inner).length > 0; } catch (error) { hasHit = false; }
      if (!hasHit) return false;
      text = text.replace(hasMatch[0], '');
    }
    const tag = /^([A-Za-z][A-Za-z0-9-]*)/.exec(text);
    if (tag !== null) {
      if (node.tagName !== tag[1].toUpperCase()) return false;
      text = text.slice(tag[0].length);
    }
    const idMatch = /#([A-Za-z0-9_-]+)/.exec(text);
    if (idMatch !== null) {
      if (node.id !== idMatch[1]) return false;
      text = text.replace(idMatch[0], '');
    }
    const attrPattern = /\[\s*([A-Za-z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\s*\]/g;
    let consumed = 0;
    let m;
    while ((m = attrPattern.exec(text)) !== null) {
      const name = m[1];
      const expected = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
      const actual = node.getAttribute(name);
      if (actual === null) return false;
      if (expected !== undefined && actual !== expected.trim()) return false;
      consumed += m[0].length;
    }
    return consumed === text.length;
  };
  const parseSelector = (selector) => {
    const tokens = [];
    const parts = String(selector).trim().replace(/\s*([>+~])\s*/g, ' $1 ').split(/\s+/).filter(Boolean);
    for (const part of parts) {
      if (part === '>' || part === '+' || part === '~') tokens.push({ combinator: part });
      else {
        const previous = tokens.length > 0 ? tokens[tokens.length - 1] : null;
        if (previous !== null && previous.simple !== undefined) tokens.push({ combinator: ' ' });
        tokens.push({ simple: part });
      }
    }
    return tokens;
  };
  const matchesComplex = (node, tokens) => {
    if (tokens.length === 0 || tokens[0].combinator !== undefined) return false;
    const matchFrom = (current, index) => {
      if (current === null || current === undefined || current.nodeType !== 1) return false;
      if (!matchesSimple(current, tokens[index].simple)) return false;
      if (index === 0) return true;
      const comb = tokens[index - 1].combinator;
      if (comb === '>') return matchFrom(current.parentElement, index - 2);
      if (comb === '+') return matchFrom(current.previousElementSibling, index - 2);
      if (comb === '~') {
        let prev = current.previousElementSibling;
        while (prev !== null && prev !== undefined) {
          if (matchFrom(prev, index - 2)) return true;
          prev = prev.previousElementSibling;
        }
        return false;
      }
      let ancestor = current.parentElement;
      while (ancestor !== null && ancestor !== undefined) {
        if (matchFrom(ancestor, index - 2)) return true;
        ancestor = ancestor.parentElement;
      }
      return false;
    };
    return matchFrom(node, tokens.length - 1);
  };
  const parseDeclarations = (raw) => {
    const out = [];
    for (const piece of raw.split(';')) {
      const colon = piece.indexOf(':');
      if (colon <= 0) continue;
      const prop = piece.slice(0, colon).trim().toLowerCase();
      let value = piece.slice(colon + 1).trim();
      const important = /!important\s*$/i.test(value);
      if (important) value = value.replace(/!important\s*$/i, '').trim();
      if (prop.length > 0 && value.length > 0) out.push({ prop, value, important });
    }
    return out;
  };
  const makeNode = (spec = {}) => {
    const attrs = new Map(Object.entries(spec.attrs ?? {}).map(([k, v]) => [k, String(v)]));
    const own = new Map(Object.entries(spec.style ?? {}).map(([k, v]) => [k, String(v)]));
    const childElements = [];
    const rect = Object.assign({ left: 0, top: 0, width: 0, height: 0 }, spec.rect ?? {});
    const node = {
      tagName: String(spec.tagName ?? 'DIV').toUpperCase(),
      nodeType: 1,
      id: spec.id ?? '',
      hidden: attrs.has('hidden'),
      parentElement: null,
      parentNode: null,
      dataset: {},
      __text: spec.text ?? '',
      __baseRect: rect,
      style: {
        getPropertyValue: (p) => (own.has(p) ? String(own.get(p)) : ''),
        setProperty: (p, v) => { own.set(p, String(v)); },
        removeProperty: (p) => { own.delete(p); },
        get __own() { return own; },
      },
      getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
      hasAttribute(n) { return attrs.has(n); },
      setAttribute(n, v) { attrs.set(n, String(v)); if (n === 'hidden') node.hidden = true; },
      removeAttribute(n) { attrs.delete(n); if (n === 'hidden') node.hidden = false; },
      appendChild(child) {
        child.parentElement = node; child.parentNode = node; childElements.push(child); return child;
      },
      removeChild(child) {
        const index = childElements.indexOf(child);
        if (index >= 0) childElements.splice(index, 1);
        if (child.parentElement === node) { child.parentElement = null; child.parentNode = null; }
        return child;
      },
      replaceChildren(...next) {
        for (const child of [...childElements]) node.removeChild(child);
        for (const child of next) node.appendChild(child);
      },
      get children() { return childElements; },
      get childNodes() {
        const list = [];
        if (node.__text.length > 0) {
          list.push({ nodeType: 3, nodeName: '#text', textContent: node.__text,
            nodeValue: node.__text, data: node.__text, parentElement: node, ownerDocument: doc });
        }
        return list.concat(childElements);
      },
      get textContent() { return node.__text + childElements.map((c) => c.textContent).join(''); },
      get nextElementSibling() {
        const parent = node.parentElement;
        if (parent === null) return null;
        const index = parent.children.indexOf(node);
        return index >= 0 && index + 1 < parent.children.length ? parent.children[index + 1] : null;
      },
      get previousElementSibling() {
        const parent = node.parentElement;
        if (parent === null) return null;
        const index = parent.children.indexOf(node);
        return index > 0 ? parent.children[index - 1] : null;
      },
      contains(other) {
        let cur = other;
        while (cur !== null && cur !== undefined) { if (cur === node) return true; cur = cur.parentElement; }
        return false;
      },
      querySelectorAll(selector) {
        const found = [];
        const selectors = String(selector).split(',').map(parseSelector);
        const walk = (cur) => {
          for (const child of cur.children) {
            if (selectors.some((tokens) => matchesComplex(child, tokens))) found.push(child);
            walk(child);
          }
        };
        walk(node);
        return found;
      },
      querySelector(selector) { return node.querySelectorAll(selector)[0] ?? null; },
      getBoundingClientRect() {
        return { left: rect.left, top: rect.top, right: rect.left + rect.width,
          bottom: rect.top + rect.height, width: rect.width, height: rect.height, x: rect.left, y: rect.top };
      },
      getClientRects() {
        return rect.width > 0 && rect.height > 0 ? [node.getBoundingClientRect()] : [];
      },
      closest(selector) {
        const tokens = parseSelector(selector);
        let cur = node;
        while (cur !== null && cur !== undefined) { if (matchesComplex(cur, tokens)) return cur; cur = cur.parentElement; }
        return null;
      },
    };
    for (const prop of ['display', 'visibility', 'opacity', 'position', 'width', 'height', 'transform',
      'overflow', 'pointerEvents', 'pointer-events', 'transition']) {
      Object.defineProperty(node.style, prop, {
        get: () => (own.has(prop) ? String(own.get(prop)) : ''),
        set: (v) => { own.set(prop, String(v)); },
        configurable: true,
      });
    }
    node.scrollHeight = spec.scrollHeight ?? rect.height;
    node.clientWidth = rect.width;
    for (const child of spec.children ?? []) node.appendChild(child);
    return node;
  };

  // 捕获 <head> 注入的样式并按 CSS 级联应用到 fixture 节点（!important 覆盖内联）。
  let styles = [];
  const ruleCache = () => {
    const rules = [];
    for (const tag of styles) {
      const text = String(tag.textContent ?? '');
      for (const chunk of text.split('}')) {
        const open = chunk.indexOf('{');
        if (open <= 0) continue;
        const decls = parseDeclarations(chunk.slice(open + 1));
        if (decls.length === 0) continue;
        for (const sel of chunk.slice(0, open).split(',')) {
          const selector = sel.trim();
          if (selector.length === 0) continue;
          rules.push({ selector, tokens: parseSelector(selector), decls });
        }
      }
    }
    return rules;
  };
  const computedStyle = (node, rulesOverride) => {
    const own = node.style && node.style.__own ? node.style.__own : new Map();
    const result = new Map();
    for (const [k, v] of own) result.set(k.toLowerCase(), { value: String(v), important: false, inline: true });
    const rules = rulesOverride ?? ruleCache();
    for (const rule of rules) {
      if (!matchesComplex(node, rule.tokens)) continue;
      for (const d of rule.decls) {
        const prev = result.get(d.prop);
        if (prev !== undefined && prev.inline && !prev.important && !d.important) continue;
        result.set(d.prop, { value: d.value, important: d.important, inline: false });
      }
    }
    const get = (name, fallback) => {
      const entry = result.get(name) ?? result.get(name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()));
      return entry !== undefined ? entry.value : fallback;
    };
    const inherited = (name, fallback) => {
      const val = get(name, '');
      if (val.length > 0) return val;
      if (node.parentElement !== null && node.parentElement !== undefined) {
        return computedStyle(node.parentElement, rulesOverride)[name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())];
      }
      return fallback;
    };
    const visibility = get('visibility', '') || inherited('visibility', 'visible');
    const style = {
      display: get('display', 'block'),
      visibility,
      opacity: get('opacity', '1'),
      transform: get('transform', 'none'),
      overflow: get('overflow', 'visible'),
      pointerEvents: get('pointer-events', '') || get('pointerEvents', '') || 'auto',
      transition: get('transition', ''),
      getPropertyValue: (prop) => get(prop, ''),
    };
    return style;
  };
  const inertBlocked = (node) => {
    let cur = node;
    while (cur !== null && cur !== undefined) {
      if (cur.nodeType === 1 && cur.getAttribute('inert') !== null) return true;
      cur = cur.parentElement;
    }
    return false;
  };
  const shiftOf = (node, rules) => {
    let shiftX = 0;
    let shiftY = 0;
    let cur = node;
    while (cur !== null && cur !== undefined && cur.nodeType === 1) {
      const transform = computedStyle(cur, rules).transform;
      const pct = /translateX\(\s*(-?[\d.]+)%\s*\)/.exec(transform);
      if (pct !== null) shiftX += (Number(pct[1]) / 100) * Number(cur.__baseRect.width || 0);
      const px = /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/.exec(transform);
      if (px !== null) { shiftX += Number(px[1]); shiftY += Number(px[2]); }
      cur = cur.parentElement;
    }
    return { x: shiftX, y: shiftY };
  };
  const effectiveRect = (node, rules) => {
    const style = computedStyle(node, rules);
    if (style.display === 'none') return null;
    const shift = shiftOf(node, rules);
    let box = { left: node.__baseRect.left + shift.x, top: node.__baseRect.top + shift.y,
      width: node.__baseRect.width, height: node.__baseRect.height };
    let ancestor = node.parentElement;
    while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1) {
      const aStyle = computedStyle(ancestor, rules);
      if (aStyle.display === 'none') return null;
      if (aStyle.overflow === 'hidden' || aStyle.overflow === 'clip') {
        const aShift = shiftOf(ancestor, rules);
        const aBox = { left: ancestor.__baseRect.left + aShift.x, top: ancestor.__baseRect.top + aShift.y,
          width: ancestor.__baseRect.width, height: ancestor.__baseRect.height };
        const left = Math.max(box.left, aBox.left);
        const top = Math.max(box.top, aBox.top);
        const right = Math.min(box.left + box.width, aBox.left + aBox.width);
        const bottom = Math.min(box.top + box.height, aBox.top + aBox.height);
        box = { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
      }
      ancestor = ancestor.parentElement;
    }
    if (box.width <= 0 || box.height <= 0) return null;
    return box;
  };
  const hitTest = (root, x, y, rules) => {
    if (x < 0 || y < 0 || x >= VIEW_WIDTH || y >= VIEW_HEIGHT) return null;
    let hit = null;
    const visit = (node) => {
      if (node.nodeType !== 1) return;
      if (node.getAttribute('inert') !== null) return;
      const style = computedStyle(node, rules);
      if (style.display === 'none') return;
      if (node.tagName !== 'HTML' && node.tagName !== 'BODY' && style.pointerEvents !== 'none') {
        if (style.visibility !== 'hidden' && style.visibility !== 'collapse') {
          const box = effectiveRect(node, rules);
          if (box !== null && x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height) {
            hit = node;
          }
        }
      }
      for (const child of node.children) visit(child);
    };
    visit(root);
    return hit;
  };

  const buildFixture = (mode, scenario) => {
    const styleTags = [];
    const observers = [];
    const timers = [];
    let menuOpen = false;
    let clicks = 0;
    const html = makeNode({ tagName: 'HTML', id: '', rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
    html.clientWidth = VIEW_WIDTH;
    html.clientHeight = VIEW_HEIGHT;
    const head = {
      querySelector(selector) {
        if (String(selector).startsWith('style[')) return styleTags[0] ?? null;
        return null;
      },
      querySelectorAll() { return styleTags.slice(); },
      appendChild(tag) {
        tag.parentNode = head; styleTags.push(tag); styles.push(tag); return tag;
      },
      removeChild(tag) {
        const index = styleTags.indexOf(tag);
        if (index >= 0) styleTags.splice(index, 1);
        const sIndex = styles.indexOf(tag);
        if (sIndex >= 0) styles.splice(sIndex, 1);
        tag.parentNode = null;
        return tag;
      },
    };
    const body = makeNode({ tagName: 'BODY', rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
    html.appendChild(body);
    const appRoot = makeNode({ tagName: 'DIV', id: 'root', rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
    body.appendChild(appRoot);

    const button = makeNode({ tagName: 'BUTTON', text: 'Action', attrs: { 'aria-label': 'Action' },
      rect: { left: 20, top: 28, width: 80, height: 24 } });
    const slotItem = makeNode({ tagName: 'DIV', attrs: { 'data-slot-item': '' }, rect: { left: 10, top: 20, width: 180, height: 40 } });
    if (scenario === 'wide') slotItem.appendChild(button);

    let markerSpec = { tagName: 'SECTION', rect: { left: 10, top: 20, width: 200, height: 80 } };
    let markerAttr = null;
    if (mode === 'sidebar-session-details') { markerAttr = 'data-dshm-native-sidebar-session-details'; }
    else if (mode === 'sidebar-session-row') { markerAttr = 'data-dshm-native-sidebar-session-row'; }
    else if (mode === 'sidebar-footer') { markerAttr = 'data-dshm-native-sidebar-footer'; }
    else if (mode === 'sidebar-slot') { markerAttr = 'data-slot'; }
    let markerValue = 's';
    if (mode === 'sidebar-slot') markerValue = 'sidebar.brand.mark';
    if (mode === 'sidebar-more') { markerSpec = null; }
    const marker = markerSpec === null ? null : makeNode(Object.assign({}, markerSpec, {
      attrs: Object.assign({}, scenario === 'target-inert' ? { inert: '' } : {}, markerAttr ? { [markerAttr]: markerValue } : {}),
    }));
    if (marker !== null) {
      if (scenario !== 'wide') {
        marker.appendChild(slotItem);
        slotItem.appendChild(button);
        if (mode === 'sidebar-footer') {
          marker.__baseRect = { left: 8, top: 480, width: 160, height: 64 };
          slotItem.__baseRect = { left: 8, top: 480, width: 160, height: 40 };
        }
        if (mode === 'sidebar-more') marker.__baseRect = { left: 8, top: 560, width: 120, height: 32 };
      }
    }
    // 侧栏列 + 目标链；窄屏折叠抽屉按真实 AppFrame 结构：frame > mask + column。
    const column = makeNode({ tagName: 'DIV', rect: { left: 0, top: 0, width: 280, height: 640 },
      style: { transform: scenario === 'wide' ? 'translateX(0)' : 'translateX(-100%)', visibility: 'hidden', overflow: 'hidden' } });
    column.setAttribute('inert', '');
    const otherColumn = makeNode({ tagName: 'DIV', attrs: { inert: '' }, rect: { left: 0, top: 0, width: 80, height: 100 } });
    const center = makeNode({ tagName: 'DIV', attrs: { inert: '' }, rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
    const rightbar = makeNode({ tagName: 'DIV', attrs: { inert: '' }, rect: { left: 280, top: 0, width: 40, height: VIEW_HEIGHT } });
    const popup = makeNode({ tagName: 'DIV', attrs: { role: 'dialog', inert: '' }, rect: { left: 20, top: 20, width: 200, height: 200 } });
    const trigger = makeNode({ tagName: 'BUTTON', attrs: Object.assign({ 'data-dshm-sidebar-more-trigger': '' }, scenario === 'target-inert' ? { inert: '' } : {}),
      rect: { left: 8, top: 560, width: 120, height: 32 } });
    const menu = makeNode({ tagName: 'DIV', attrs: { role: 'menu' }, rect: { left: 8, top: 500, width: 160, height: 120 } });
    // 给 marker/trigger 一个 rect 便于 hit-test（窄屏列内按基础坐标，祖先 transform 由级联决定）。
    if (marker !== null && scenario !== 'wide') {
      marker.__baseRect = mode === 'sidebar-footer'
        ? { left: 8, top: 480, width: 160, height: 64 }
        : { left: 10, top: 20, width: 200, height: 80 };
    }
    const targetNode = mode === 'sidebar-more' ? trigger : marker;

    if (scenario === 'ancestor-inert') {
      const frameAttrs = { 'data-sidebar-drawer': '', 'data-sidebar-collapsed': '', inert: '' };
      const frame = makeNode({ tagName: 'DIV', attrs: frameAttrs, rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
      const mask = makeNode({ tagName: 'DIV', attrs: { 'data-sidebar-mask': '' }, rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
      frame.appendChild(mask);
      frame.appendChild(column);
      appRoot.appendChild(frame);
    } else if (scenario === 'wide') {
      const shell = makeNode({ tagName: 'DIV', rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
      shell.appendChild(column);
      appRoot.appendChild(shell);
    } else {
      const frame = makeNode({ tagName: 'DIV', attrs: { 'data-sidebar-drawer': '', 'data-sidebar-collapsed': '' },
        rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
      const mask = makeNode({ tagName: 'DIV', attrs: { 'data-sidebar-mask': '' }, rect: { left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT } });
      frame.appendChild(mask);
      frame.appendChild(column);
      appRoot.appendChild(frame);
    }
    const sidebarRoot = makeNode({ tagName: 'DIV' });
    column.appendChild(sidebarRoot);
    if (targetNode !== null) sidebarRoot.appendChild(targetNode);
    body.appendChild(center);
    body.appendChild(rightbar);
    body.appendChild(popup);
    body.appendChild(otherColumn);
    if (mode === 'sidebar-more') body.appendChild(menu);

    const clickHandlers = new Map();
    const documentQueryOne = (selector) => {
      if (String(selector).startsWith('style[')) return styleTags[0] ?? null;
      if (mode === 'sidebar-more') {
        if (selector === '[data-dshm-sidebar-more-trigger]') return trigger;
        if (selector === '.dshm-sidebar-more-menu') return menuOpen ? menu : null;
        if (selector === '[role="dialog"][aria-modal="true"]') return null;
        if (selector === '[role="alert"][style*="--dsh-toast-hold"]') return null;
        if (selector.startsWith('style[data-plugin-css=')) return null;
      }
      return body.querySelector(selector);
    };
    const documentQueryAll = (selector) => {
      if (mode === 'sidebar-session-details' && selector === '[data-dshm-native-sidebar-session-details]') {
        return marker !== null ? [marker] : [];
      }
      if (mode === 'sidebar-session-row' && selector === '[data-dshm-native-sidebar-session-row]') {
        return marker !== null ? [marker] : [];
      }
      if (mode === 'sidebar-footer' && selector === '[data-dshm-native-sidebar-footer]') {
        return marker !== null ? [marker] : [];
      }
      if (mode === 'sidebar-slot' && selector === '[data-slot="sidebar.brand.mark"]') {
        return marker !== null ? [marker] : [];
      }
      if (selector === '[data-sidebar-drawer]') return body.querySelectorAll(selector);
      return body.querySelectorAll(selector);
    };
    trigger.click = () => { clicks += 1; menuOpen = true; };
    const doc = {
      documentElement: html,
      head,
      body,
      createElement: () => ({ dataset: {}, textContent: '', style: {} }),
      createRange: () => ({ selectNodeContents() {}, getClientRects() { return []; }, getBoundingClientRect() { return { width: 0, height: 0 }; } }),
      querySelector: documentQueryOne,
      querySelectorAll: documentQueryAll,
      elementFromPoint: (x, y) => hitTest(html, x, y),
      addEventListener(type, fn) { clickHandlers.set(type, fn); },
      removeEventListener() {},
    };
    const globals = {
      __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: 's',
      __DSHM_NATIVE_PLUGIN_SURFACE_SIDEBAR_WIDTH__: 160,
      __DSHM_NATIVE_PLUGIN_SURFACE_SLOT_ID__: 'sidebar.brand.mark',
      setTimeout: (fn) => { const id = timers.length + 1; timers.push({ id, fn, done: false }); return id; },
      clearTimeout: (id) => { const t = timers.find((x) => x.id === id); if (t) t.done = true; },
      MutationObserver: class {
        constructor(run) { this.run = run; this.active = false; this.observer = this; observers.push(this); }
        observe() { this.active = true; }
        disconnect() { this.active = false; }
      },
      innerWidth: VIEW_WIDTH,
      innerHeight: VIEW_HEIGHT,
      getComputedStyle: (node) => computedStyle(node),
    };
    const thirdParty = { module: 'third-party-qa', options: { id: 'badge' } };
    const ctx = {
      slots: {
        entries: () => [], entriesOfSlot: (name) => name === 'sidebar.brand.mark' ? [thirdParty] : [],
        subscribe: () => () => {}, inject: () => () => {}, register: () => () => {},
      },
    };
    const state = boot(source, mode, {
      globals, ctx, documentElement: html, documentBody: body, documentHead: head,
      querySelector: documentQueryOne, querySelectorAll: documentQueryAll,
      elementFromPoint: (x, y) => hitTest(html, x, y, ruleCache()),
    });
    return { state, html, body, column, otherColumn, center, rightbar, popup, marker, trigger, menu,
      observerList: observers, styleTags, get menuOpen() { return menuOpen; }, clicks: () => clicks,
      rules: () => ruleCache(), hitTest: (x, y) => hitTest(html, x, y, ruleCache()),
      computed: (node) => computedStyle(node, ruleCache()) };
  };

  for (const mode of SIDEBAR_DRAWER_MODES) {
    if (mode === 'sidebar-session-row') {
      // row 保留既有专门门禁，但行为侧同样复核隔离 / 宽屏 / 清理，不把它扩大到 native-menu。
      assert.ok(source.includes("const MODE_NATIVE_MENU = 'native-menu';"),
        'native-menu must stay a separate mode outside the sidebar drawer isolation gate');
    }
    // ── 窄屏折叠抽屉：目标列 inert 被精确摘掉，列/遮罩不再挡住目标，其余 inert 原样保留。
    const narrow = buildFixture(mode, 'narrow');
    const snap = narrow.state.api.snapshot();
    assert.equal(snap.mode ?? narrow.state.api.mode, mode, mode + ' must declare the exact mode');
    assert.equal(snap.ready, true, mode + ' must become ready in the narrow collapsed drawer fixture, got ' +
      JSON.stringify(snap));
    const rules = narrow.rules();
    assert.equal(narrow.column.hasAttribute('inert'), false,
      mode + ': only the sidebar column wrapping the unique target may lose its drawer inert');
    assert.equal(narrow.computed(narrow.column).transform, 'none',
      mode + ': the target sidebar column must neutralize translateX(-100%) scoped to this mode');
    assert.equal(narrow.computed(narrow.column).overflow, 'visible',
      mode + ': the target sidebar column must stop clipping the fixed target');
    assert.equal(narrow.computed(narrow.column).visibility, 'hidden',
      mode + ': the sidebar column must stay visibility:hidden so only the target is revealed');
    const mask = narrow.body.querySelector('[data-sidebar-mask]');
    assert.ok(mask !== null, mode + ': fixture must keep the drawer mask');
    const target = mode === 'sidebar-more' ? narrow.trigger : narrow.marker;
    if (mode === 'sidebar-more') {
      assert.ok(narrow.clicks() === 1, 'sidebar-more: the real trigger must be clicked exactly once after the drawer column is unlocked');
      assert.equal(narrow.menu.getAttribute('inert'), null,
        'sidebar-more: the portal menu itself must stay non-inert in the isolated mode');
    } else {
      const targetStyle = narrow.computed(target);
      assert.equal(targetStyle.visibility, 'visible', mode + ': the target itself must be visible');
      const targetBox = target.__baseRect;
      const pointX = targetBox.left + Math.min(targetBox.width / 2, 40);
      const pointY = targetBox.top + Math.min(targetBox.height / 2, 20);
      const hit = narrow.hitTest(pointX, pointY);
      assert.ok(hit !== null && (hit === target || target.contains(hit)),
        mode + ': the fixed target must be hittable in the viewport without the drawer mask covering it');
    }
    assert.equal(narrow.center.hasAttribute('inert'), true, mode + ': main center inert must stay untouched');
    assert.equal(narrow.rightbar.hasAttribute('inert'), true, mode + ': rightbar inert must stay untouched');
    assert.equal(narrow.popup.hasAttribute('inert'), true, mode + ': popup/dialog inert must stay untouched');
    assert.equal(narrow.otherColumn.hasAttribute('inert'), true, mode + ': non-target inert must stay untouched');
    // 卸载：恢复列 inert、撤样式与根属性、观察器不再写入。
    for (const stop of narrow.state.cleanups) stop();
    assert.equal(narrow.column.hasAttribute('inert'), true, mode + ': leaving the mode must restore the column inert');
    assert.equal(narrow.state.sandbox.document.documentElement.getAttribute('data-dshm-native-plugin-surface'), null,
      mode + ': leaving the mode must clear the root mode attribute');
    assert.equal(narrow.styleTags.length, 0, mode + ': leaving the mode must remove its injected styles');
    for (const observer of narrow.observerList) {
      if (typeof observer.run === 'function') observer.run([], observer);
    }
    if (narrow.column.hasAttribute('data-dshm-native-sidebar-session-row') === false) {
      assert.equal(narrow.center.hasAttribute('inert'), true);
    }
    assert.equal(narrow.center.hasAttribute('inert'), true, mode + ': departed observer must not touch main inert');

    // ── 宽屏（无抽屉帧）：不摘 inert、不改列样式。
    const wide = buildFixture(mode, 'wide');
    wide.state.api.snapshot();
    assert.equal(wide.column.hasAttribute('inert'), true,
      mode + ': a wide/non-drawer page must keep the column inert untouched');
    assert.equal(wide.computed(wide.column).transform, 'translateX(0)',
      mode + ': wide screen column styles must stay untouched');
    assert.equal(wide.center.hasAttribute('inert'), true, mode + ': wide screen main inert stays untouched');
    for (const stop of wide.state.cleanups) stop();

    // ── 祖先 inert 保护：列自身 inert 不得被摘，祖先与弹窗 inert 原样保留。
    const ancestor = buildFixture(mode, 'ancestor-inert');
    ancestor.state.api.snapshot();
    assert.equal(ancestor.column.hasAttribute('inert'), true,
      mode + ': an inert ancestor must prevent releasing the column inert');
    const frameNode = ancestor.body.querySelector('[data-sidebar-drawer]');
    assert.equal(frameNode.hasAttribute('inert'), true, mode + ': ancestor inert must stay untouched');
    assert.equal(ancestor.popup.hasAttribute('inert'), true, mode + ': popup inert must stay untouched');
    for (const stop of ancestor.state.cleanups) stop();
    assert.equal(ancestor.column.hasAttribute('inert'), true);

    // ── 目标自身 inert（禁用的弹窗/安全保护）：不碰它，row 也不能报 ready。
    const selfInert = buildFixture(mode, 'target-inert');
    const selfSnap = selfInert.state.api.snapshot();
    if (mode === 'sidebar-session-row') {
      assert.equal(selfSnap.ready, false, 'sidebar-session-row: an inert marker must never report ready');
    }
    if (selfInert.marker !== null) {
      assert.equal(selfInert.marker.hasAttribute('inert'), true,
        mode + ': inert on the target itself must never be removed');
    }
    if (mode === 'sidebar-more') {
      assert.equal(selfInert.trigger.hasAttribute('inert'), true,
        mode + ': inert on the trigger itself must never be removed');
    }
    for (const stop of selfInert.state.cleanups) stop();
  }
}

let sidebarProjectionDrawerGateInfo = null;

/**
 * 侧栏行内投影（mode `sidebar-session-row`）窄视口抽屉中和与 inert 释放门禁：
 *   · 只按真实 candidate client.js 的 row-only 实现验证本模式与其抽屉祖先：
 *     抽屉帧 `[data-sidebar-drawer]`、遮罩 `[data-sidebar-drawer] > [data-sidebar-mask]`、
 *     侧栏列 `[data-sidebar-drawer] > [data-sidebar-mask] + div`；不得使用 CSS 规范禁止的
 *     嵌套 `:has()`，也不依赖 CSS Modules 哈希类名；
 *   · 行投影 CSS 规则只能挂在 `html[data-dshm-native-plugin-surface="sidebar-session-row"]`
 *     作用域下：列去掉 transform / transition 并保持 visibility:hidden、overflow:visible，
 *     遮罩彻底隐藏且不接指针；不碰 z-index / display；
 *   · inert 由 row 专用的 createSidebarSessionRowInertGuard 只摘“包裹当前唯一 marker 的
 *     折叠抽屉侧栏列”，祖先链有 inert 时不碰；MutationObserver 只盯 inert 属性，卸载时
 *     disconnect 并恢复；不假设其它投影模式共用生成器或清理器。
 */
function checkSidebarProjectionNarrowDrawer(source) {
  const BACKTICK = String.fromCharCode(96);
  const functionPattern = /function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/g;
  const functions = [];
  let match;
  while ((match = functionPattern.exec(source)) !== null) {
    const open = source.indexOf('{', match.index + match[0].length - 1);
    let depth = 0;
    let quote = '';
    let escaped = false;
    let end = -1;
    for (let index = open; index < source.length; index += 1) {
      const ch = source[index];
      if (quote.length > 0) {
        if (escaped) { escaped = false; continue; }
        if (ch === '\\') { escaped = true; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === "'" || ch === '"' || ch === BACKTICK) { quote = ch; continue; }
      if (ch === '/' && source[index + 1] === '/') {
        const newline = source.indexOf('\n', index);
        index = newline < 0 ? source.length : newline;
        continue;
      }
      if (ch === '/' && source[index + 1] === '*') {
        const close = source.indexOf('*/', index + 2);
        index = close < 0 ? source.length : close + 1;
        continue;
      }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) { end = index; break; }
      }
    }
    assert.ok(end > open, 'client.js function ' + match[1] + ' must have a balanced body');
    functions.push({ name: match[1], body: source.slice(open + 1, end), text: source.slice(match.index, end + 1) });
  }
  const functionMap = new Map(functions.map((fn) => [fn.name, fn]));

  // ── 1) 真实 row-only 抽屉选择器与 CSS：从源码求值，不假设共享生成器。 ──
  const attrStart = source.indexOf('const SIDEBAR_SESSION_ROW_ATTR =');
  const cssStart = source.indexOf('const SIDEBAR_SESSION_ROW_CSS = [');
  const cssTerminator = "].join('');";
  const cssEnd = cssStart >= 0 ? source.indexOf(cssTerminator, cssStart) : -1;
  assert.ok(attrStart >= 0 && cssStart > attrStart && cssEnd > cssStart,
    'the sidebar-session-row selector constants and CSS block must stay extractable');
  const evalSource = "const MODE_SIDEBAR_SESSION_ROW = 'sidebar-session-row';\n"
    + source.slice(attrStart, cssEnd + cssTerminator.length)
    + '\nthis.__rowDrawer = { attr: SIDEBAR_SESSION_ROW_ATTR, scope: SIDEBAR_SESSION_ROW_SCOPE,'
    + ' frame: SIDEBAR_SESSION_ROW_FRAME_SELECTOR, mask: SIDEBAR_SESSION_ROW_MASK_SELECTOR,'
    + ' column: SIDEBAR_SESSION_ROW_COLUMN_SELECTOR, css: SIDEBAR_SESSION_ROW_CSS,'
    + ' foreground: { global: SIDEBAR_SESSION_ROW_FOREGROUND_GLOBAL,'
    + ' prop: SIDEBAR_SESSION_ROW_FOREGROUND_PROP, light: SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT,'
    + ' dark: SIDEBAR_SESSION_ROW_FOREGROUND_DARK, pattern: SIDEBAR_SESSION_ROW_FOREGROUND_PATTERN.source } };';
  const evalBox = {};
  try {
    runInNewContext(evalSource, evalBox, { timeout: 1000 });
  } catch (error) {
    assert.fail('the sidebar-session-row drawer selectors and CSS must be evaluable from source: ' + error.message);
  }
  const row = evalBox.__rowDrawer;
  assert.equal(row.attr, 'data-dshm-native-sidebar-session-row');
  assert.equal(row.scope, 'html[data-dshm-native-plugin-surface="sidebar-session-row"]',
    'the row drawer reset must stay scoped to the sidebar-session-row mode');
  assert.equal(row.frame, '[data-sidebar-drawer]',
    'the row drawer frame must use the stable [data-sidebar-drawer] ancestor');
  assert.equal(row.mask, '[data-sidebar-drawer] > [data-sidebar-mask]',
    'the row drawer mask must be the direct child of the [data-sidebar-drawer] frame');
  assert.equal(row.column, '[data-sidebar-drawer] > [data-sidebar-mask] + div',
    'the row drawer column must be located by [data-sidebar-drawer] > [data-sidebar-mask] + div');
  assert.equal(typeof row.css, 'string');
  assert.ok(row.css.length > 0, 'the sidebar-session-row CSS must not be empty');
  assert.equal(row.css.includes(':has('), false,
    'the sidebar-session-row CSS must not use nested :has() selectors');
  assert.equal(/\.(sidebarCol|drawerMask|frame)\b/i.test(row.css), false,
    'the row drawer CSS must not depend on CSS Modules hashed class names');
  assert.equal(/\[class\s*[*^$|~]?=/i.test(row.css), false,
    'the row drawer CSS must use stable data-* attributes, not class substring matching');
  assert.ok(row.foreground !== undefined && row.foreground !== null,
    'the row projection must expose its foreground handoff constants');
  assert.equal(row.foreground.global, '__DSHM_NATIVE_ROW_FOREGROUND__',
    'the row projection must read the native foreground from the exact document-start global');
  assert.equal(row.foreground.prop, '--dshm-native-row-foreground',
    'the row foreground must travel through the scoped marker custom property');
  const tokenValueOf = (tokens, name) => {
    const entry = (tokens.color ?? []).find((item) => item.name === name);
    return entry === undefined ? '' : String(entry.value).toUpperCase();
  };
  assert.equal(row.foreground.light, '#0F1115',
    'the row light fallback must stay the official desktop_surface_label_primary light value');
  assert.equal(row.foreground.dark, '#F9FAFB',
    'the row dark fallback must stay the official desktop_surface_label_primary dark value');
  assert.equal(tokenValueOf(desktopSurfaceTokensBase, 'desktop_surface_label_primary'), row.foreground.light,
    'the row light foreground must match the ArkUI desktop_surface_label_primary resource');
  assert.equal(tokenValueOf(desktopSurfaceTokensDark, 'desktop_surface_label_primary'), row.foreground.dark,
    'the row dark foreground must match the ArkUI desktop_surface_label_primary resource');
  assert.equal(/^#[0-9A-Fa-f]{6}$/.test('#0F1115') && /^#[0-9A-Fa-f]{6}$/.test('#F9FAFB') &&
    !/^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})$/.test('#0F1115'), true,
  'sanity check for the foreground format helper');
  const rules = row.css.split('}').map((chunk) => chunk.trim()).filter((chunk) => chunk.length > 0)
    .map((chunk) => {
      const open = chunk.indexOf('{');
      assert.ok(open > 0, 'every sidebar-session-row rule must be a selector{declarations} block');
      return {
        selectors: chunk.slice(0, open).split(',').map((part) => part.trim()).filter((part) => part.length > 0),
        declarations: chunk.slice(open + 1).trim(),
      };
    });
  assert.ok(rules.length >= 3, 'the row CSS must cover the marker, drawer column and drawer mask');
  const allowedRowAttrs = new Set(['data-dshm-native-plugin-surface', row.attr, 'data-sidebar-drawer',
    'data-sidebar-mask', 'data-conversation-region', 'data-composer-seat', 'data-conversation-tabs',
    'data-conversation-header-leading', 'data-rightbar-col', 'data-menu-material', 'data-shell-overlay', 'role']);
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      assert.ok(selector === row.scope || selector.startsWith(row.scope + ' '),
        'every row drawer selector must stay scoped to the sidebar-session-row mode, saw ' + selector);
      assert.equal(selector.slice(row.scope.length).includes('data-dshm-native-plugin-surface'), false,
        'row drawer rules must never leak into another projection mode scope, saw ' + selector);
      const withoutAttrs = selector.replace(/\[[^\]]*\]/g, '');
      assert.equal(withoutAttrs.includes('.') || withoutAttrs.includes('#'), false,
        'row CSS selectors must not hardcode class or id selectors, saw ' + selector);
      for (const word of withoutAttrs.match(/[A-Za-z_-][A-Za-z0-9_-]*/g) ?? []) {
        assert.ok(['html', 'body', 'div', 'not'].includes(word),
          'row CSS selectors may only use the mode scope, body/div/universal, stable attributes and :not(), saw ' + word);
      }
      for (const attr of [...selector.matchAll(/\[\s*([A-Za-z0-9_:-]+)/g)].map((m) => m[1])) {
        assert.ok(allowedRowAttrs.has(attr),
          'row CSS must only use stable stock data attributes and never hardcode third-party selectors, saw ' + attr);
      }
    }
  }
  const declarationsFor = (selector, label) => {
    const matched = rules.filter((rule) => rule.selectors.includes(selector));
    assert.ok(matched.length > 0, 'the sidebar-session-row CSS must include the ' + label + ' rule');
    return matched.map((rule) => rule.declarations).join(';');
  };
  const hasImportant = (decls, property, value) => new RegExp(
    '(^|;)\\s*' + property + '\\s*:\\s*' + value + '\\s*!important\\s*(;|$)').test(decls);
  const declarationValue = (decls, property) => {
    const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matched = new RegExp('(?:^|;)\\s*' + escaped + '\\s*:\\s*([^;]+?)\\s*(?:;|$)').exec(decls);
    return matched === null ? '' : matched[1].trim();
  };
  const foregroundPattern = new RegExp(row.foreground.pattern);
  assert.equal(foregroundPattern.test('#0F1115') && foregroundPattern.test('#F9FAFB'), true,
    'the row foreground format must accept the official #RRGGBB values');
  assert.equal(foregroundPattern.test('') || foregroundPattern.test('   ') || foregroundPattern.test('#FFF') ||
    foregroundPattern.test('red') || foregroundPattern.test('#0F1115 ') || foregroundPattern.test('rgb(0,0,0)'), false,
  'the row foreground format must reject blank, named, short and spaced values');
  const columnDecls = declarationsFor(row.scope + ' ' + row.column, 'drawer sidebar column');
  assert.ok(hasImportant(columnDecls, 'transform', 'none'),
    'the sidebar column must neutralize translateX(-100%) with transform:none!important');
  assert.ok(hasImportant(columnDecls, 'transition', 'none'),
    'the sidebar column must drop the drawer slide transition');
  assert.ok(hasImportant(columnDecls, 'overflow', 'visible'),
    'the sidebar column must stop clipping the fixed row marker');
  assert.ok(hasImportant(columnDecls, 'visibility', 'hidden'),
    'the sidebar column must stay visibility:hidden!important so only the marker is visible');
  assert.equal(/z-index\s*:/i.test(columnDecls), false,
    'the sidebar column must keep its stock z-index untouched');
  assert.equal(/display\s*:/i.test(columnDecls), false,
    'the sidebar column must never change display; only the marker decides what is projected');
  const maskDecls = declarationsFor(row.scope + ' ' + row.mask, 'drawer sidebar mask');
  assert.ok(hasImportant(maskDecls, 'display', 'none'),
    'the drawer mask must be display:none!important so it cannot paint or take hits');
  assert.ok(hasImportant(maskDecls, 'visibility', 'hidden'),
    'the drawer mask must stay visibility:hidden!important');
  assert.ok(hasImportant(maskDecls, 'opacity', '0'),
    'the drawer mask must stay fully transparent');
  assert.ok(hasImportant(maskDecls, 'pointer-events', 'none'),
    'the drawer mask must never intercept pointer events in the projection');
  assert.ok(hasImportant(maskDecls, 'backdrop-filter', 'none'),
    'the drawer mask must drop backdrop-filter in the transparent projection');

  // ── 1b) marker 前景孤岛：只在 marker 自身上设置 color 与 --dsw-alias-label-primary，
  //        且只隐藏 marker 子树之外显式逃逸的全局装饰 / 命中，不碰 marker 内部插件。 ──
  const markerSelector = row.scope + ' [' + row.attr + ']';
  const markerDecls = declarationsFor(markerSelector, 'row marker foreground');
  const foregroundRef = new RegExp('var\\(\\s*' + row.foreground.prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    + '\\s*,[^)]+\\)\\s*!important');
  const markerColor = declarationValue(markerDecls, 'color');
  assert.ok(foregroundRef.test(markerColor),
    'the row marker must set color from the native foreground custom property with an official fallback, saw ' + markerColor);
  const markerAlias = declarationValue(markerDecls, '--dsw-alias-label-primary');
  assert.ok(foregroundRef.test(markerAlias),
    'the row marker must set --dsw-alias-label-primary from the native foreground custom property, saw ' + markerAlias);
  for (const rule of rules) {
    const onlyMarker = rule.selectors.every((selector) => selector === markerSelector);
    if (onlyMarker) continue;
    assert.equal(/(?:^|;)\s*(?:color|--dsw-alias-label-primary)\s*:/i.test(rule.declarations), false,
      'row foreground color / --dsw-alias-label-primary must only be declared on the marker itself, never on children or the page');
  }
  const isolationRules = rules.filter((rule) => rule.selectors.some((selector) =>
    selector.startsWith(row.scope + ' body *:not(')));
  assert.equal(isolationRules.length, 1,
    'the row projection must isolate non-marker page content with one scoped body descendant rule');
  assert.equal(isolationRules[0].selectors.length, 1,
    'the row isolation rule must stay a single scoped selector');
  const isolationSelector = isolationRules[0].selectors[0];
  assert.ok(isolationSelector.includes(':not([' + row.attr + '])'),
    'the row isolation rule must exclude the marker itself so the row projection stays visible');
  assert.ok(isolationSelector.includes(':not([' + row.attr + '] *)'),
    'the row isolation rule must exclude the marker subtree so plugin controls inside the row are never hidden');
  const isolationDecls = isolationRules[0].declarations;
  assert.ok(hasImportant(isolationDecls, 'visibility', 'hidden'),
    'the row isolation rule must force visibility:hidden!important on outside-marker content');
  assert.ok(hasImportant(isolationDecls, 'pointer-events', 'none'),
    'the row isolation rule must force pointer-events:none!important on outside-marker content');
  assert.ok(rules.some((rule) => rule.selectors.includes(markerSelector)
    && hasImportant(rule.declarations, 'visibility', 'visible')),
  'the marker rule must keep visibility:visible!important so the row stays projected');

  // ── 2) row 专用 inert 守卫：只认包裹唯一 marker 的折叠抽屉列与祖先链。 ──
  const guard = functionMap.get('createSidebarSessionRowInertGuard');
  assert.ok(guard !== undefined,
    'the sidebar-session-row projection must keep its row-scoped inert guard');
  const guardBody = guard.body;
  assert.ok(/sidebarSessionRowDrawerColumn\s*\(\s*sessionId\s*,\s*true\s*\)/.test(guardBody),
    'the inert guard must only target the collapsed drawer column wrapping the unique marker');
  assert.ok(guardBody.includes('sidebarSessionRowHasInertAncestor(column)'),
    'the inert guard must leave the column alone when an ancestor is inert');
  assert.ok(/removeAttribute\s*\(\s*['"]inert['"]\s*\)/.test(guardBody),
    'the inert guard must actually release the sidebar column inert attribute');
  const inertRemoveArgs = [...guardBody.matchAll(/removeAttribute\s*\(\s*([^)]*?)\s*\)/g)].map((m) => m[1]);
  assert.ok(inertRemoveArgs.length > 0, 'expected at least one inert removal');
  for (const arg of inertRemoveArgs) {
    assert.ok(/^['"]inert['"]$/.test(arg),
      'the inert guard must only ever remove the inert attribute, saw removeAttribute(' + arg + ')');
  }
  assert.equal(/querySelectorAll\s*\(\s*['"]\[inert\]['"]\s*\)/.test(guardBody), false,
    'the inert guard must never sweep every [inert] element on the page');
  assert.ok(/typeof\s+MutationObserver\s*(?:===|!==)\s*['"]function['"]/.test(guardBody),
    'the inert guard must feature-detect MutationObserver instead of assuming it exists');
  assert.ok(/attributes\s*:\s*true/.test(guardBody) && /attributeFilter\s*:\s*\[\s*['"]inert['"]\s*\]/.test(guardBody),
    'the inert observer must watch only the inert attribute');
  assert.ok(/observer\.observe\s*\(\s*document\.documentElement\s*,/.test(guardBody),
    'the inert observer must observe the document root subtree');
  assert.ok(/observer\.disconnect\s*\(\s*\)/.test(guardBody),
    'the inert guard must disconnect its observer on dispose');
  assert.ok(/return\s*\{\s*sync\s*,\s*dispose\s*\}/.test(guardBody),
    'the inert guard must expose sync and dispose');
  assert.ok(guardBody.includes("'data-sidebar-drawer'") && guardBody.includes("'data-sidebar-collapsed'"),
    'dispose must only restore columns still inside a collapsed drawer frame');

  const drawerColumn = functionMap.get('sidebarSessionRowDrawerColumn');
  assert.ok(drawerColumn !== undefined, 'sidebarSessionRowDrawerColumn must stay extractable');
  let drawerColumnBody = drawerColumn.body;
  for (const call of drawerColumn.body.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
    if (call[1] === 'sidebarSessionRowDrawerColumn') continue;
    const delegated = functionMap.get(call[1]);
    if (delegated !== undefined && call[1].includes('DrawerColumn')) drawerColumnBody += '\n' + delegated.body;
  }
  assert.ok(drawerColumn.body.includes('sidebarSessionRowUniqueMarker(sessionId)'),
    'drawer column lookup must start from the unique marker of the injected session');
  assert.ok(drawerColumnBody.includes("sidebarSessionRowAttr(node, 'data-sidebar-drawer') !== null"),
    'drawer column lookup must climb ancestors to the [data-sidebar-drawer] frame');
  assert.ok(drawerColumnBody.includes("sidebarSessionRowAttr(node, 'data-sidebar-collapsed') !== null"),
    'collapsed-only lookup must require the [data-sidebar-collapsed] ancestor attribute');
  assert.ok(drawerColumnBody.includes("sidebarSessionRowAttr(child, 'data-sidebar-mask') === null"),
    'drawer column lookup must find the drawer mask as a direct child of the frame');
  assert.ok(drawerColumnBody.includes('mask.nextElementSibling') || drawerColumnBody.includes('children[index + 1]'),
    'drawer column lookup must take the element immediately after the drawer mask as the sidebar column');
  assert.ok(/column\.contains\(\s*(?:marker|anchor)\s*\)/.test(drawerColumnBody),
    'drawer column lookup must confirm the column wraps the current marker');
  assert.ok(drawerColumnBody.includes('node = node.parentElement'),
    'drawer column lookup must walk upward through ancestors only');
  assert.ok(/return\s*\{\s*frame\s*,\s*column\s*,\s*(?:marker|marker\s*:\s*anchor|anchor)\s*\}/.test(drawerColumnBody),
    'drawer column lookup must return the frame, column and marker');
  const hasInertAncestor = functionMap.get('sidebarSessionRowHasInertAncestor');
  assert.ok(hasInertAncestor !== undefined, 'sidebarSessionRowHasInertAncestor must stay extractable');
  assert.ok(hasInertAncestor.body.includes('node.parentElement'),
    'inert ancestor check must start at the parent, excluding the column itself');
  assert.ok(hasInertAncestor.body.includes("sidebarSessionRowAttr(parent, 'inert') !== null"),
    'inert ancestor check must test the ancestors inert attribute');

  // ── 3) applySidebarSessionRowMode 必须武装并在卸载时释放该行专用守卫。 ──
  const applyRow = functionMap.get('applySidebarSessionRowMode');
  assert.ok(applyRow !== undefined, 'applySidebarSessionRowMode must stay extractable');
  assert.ok(applyRow.body.includes('const inertGuard = createSidebarSessionRowInertGuard(state.sessionId);'),
    'sidebar-session-row must arm the row-scoped inert guard for the injected session');
  assert.ok(applyRow.body.includes('if (typeof state.syncInert === \'function\') state.syncInert();'),
    'the row snapshot must sync the inert guard before scanning DOM');
  assert.ok(applyRow.body.includes('state.syncInert = inertGuard.sync;'),
    'the row mode must bind the inert guard sync');
  const cleanupIndex = applyRow.body.lastIndexOf('return () => {');
  assert.ok(cleanupIndex >= 0, 'applySidebarSessionRowMode must keep its effect cleanup');
  const cleanup = applyRow.body.slice(cleanupIndex);
  assert.ok(cleanup.includes('state.syncInert = null;') && cleanup.includes('inertGuard.dispose();'),
    'the row cleanup must unbind and dispose the scoped inert guard');
  sidebarProjectionDrawerGateInfo = {
    rowFrame: row.frame, rowMask: row.mask, rowColumn: row.column, rowScope: row.scope,
    guardName: guard.name, guardText: guard.text,
  };
}

checkSidebarProjectionNarrowDrawer(original);
checkSidebarDrawerBehavior(original);
checkConversationRegion(original);
checkConversationRegionSurfaceBehavior(conversationRegionSurface);
checkConversationChatFlow(original);
checkSidebarSlot(original);
checkRightDockFactories(original);
checkSidebarFactoryPanelRows(original);
checkSidebarRowProjectionPlacement(nativeSurface, workspacePage);

if (process.argv.includes('--self-test')) {
  // 行内投影高度回传 / 原生挂载位置：正例已在上方主测通过；以下逐条注入退化必须判红。
  const pageMethods = arkMethodMap(workspacePage);
  const geometry = [...pageMethods.values()].find((method) => !method.isBuilder &&
    method.text.slice(0, method.text.indexOf('{')).includes('DesktopSidebarRowProjectionRect') &&
    method.text.includes('sessionRowBounds'));
  assert.ok(geometry !== undefined, 'self-test: the row projection geometry method must stay extractable');

  // ① 快照分支不再回传实测高度 ⇒ 宿主永远收不到 (session, height)。
  const noPositiveReport = nativeSurface.replace('this.onRowProjectionHeight(sessionId, nextHeight);', '');
  assert.ok(noPositiveReport !== nativeSurface, 'self-test: expected row projection positive report anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(noPositiveReport, workspacePage));

  // ② 高度上限写死 420、忽略 @Prop rowProjectionMaxHeight ⇒ 宿主收紧上限时卡仍超高。
  const ignoreMaxProp = nativeSurface.replaceAll('this.rowProjectionMaxHeight', '420');
  assert.ok(ignoreMaxProp !== nativeSurface, 'self-test: expected rowProjectionMaxHeight prop anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(ignoreMaxProp, workspacePage));

  // ③ 错误 / 清空时保留旧高度（next=0 不写回 rowProjectionHeight）⇒ 旧高度残留。
  const staleHeight = replaceInMethod(nativeSurface, 'private consume(text: string): void {',
    'if (this.rowProjectionHeight !== next) { this.rowProjectionHeight = next; }',
    'if (next > 0 && this.rowProjectionHeight !== next) { this.rowProjectionHeight = next; }');
  assert.ok(staleHeight !== nativeSurface, 'self-test: expected row projection height assignment anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(staleHeight, workspacePage));

  // ④ 归零回传被丢掉 ⇒ 宿主收不到 0，无法清除旧会话高度。
  const noZeroReport = nativeSurface.replace('this.onRowProjectionHeight(target, 0);', '');
  assert.ok(noZeroReport !== nativeSurface, 'self-test: expected row projection zero report anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(noZeroReport, workspacePage));

  // ⑤ 重载 / 清空不通知宿主 → 旧高度跨轮存活。
  const resetNoReport = nativeSurface.replace("this.publishRowProjectionHeight('', 0);", '');
  assert.ok(resetNoReport !== nativeSurface, 'self-test: expected resetRowProjectionHeight publish anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(resetNoReport, workspacePage));

  // ⑥ 投影几何退回旧实现（Math.max(200, ...) 撑出右缘、y 固定行顶、无菜单/会话校验）。
  const legacyGeometry = [
    '  private rowProjectionRect(id: string): DesktopSidebarRowProjectionRect {',
    '    const area: Area | undefined = this.sessionRowBounds.get(id);',
    '    const origin: Area | undefined = this.workbenchBounds;',
    '    const list: Area | undefined = this.sidebarListBounds;',
    '    if (area === undefined || origin === undefined || list === undefined) { return { x: 0, y: 0, width: 0 }; }',
    '    const height: number = Number(area.height);',
    '    const listRight: number = Number(list.globalPosition.x) + Number(list.width) - Number(origin.globalPosition.x);',
    '    if (!(height > 0) || !(listRight > 0) || listRight >= this.workbenchWidth - 80) { return { x: 0, y: 0, width: 0 }; }',
    '    const x: number = Math.round(listRight) + 6;',
    '    return {',
    '      x: x,',
    '      y: Number(area.globalPosition.y) - Number(origin.globalPosition.y),',
    '      width: Math.max(200, Math.min(320, this.workbenchWidth - x - 16))',
    '    };',
    '  }',
  ].join('\n');
  const legacyHost = workspacePage.slice(0, geometry.start) + legacyGeometry + workspacePage.slice(geometry.end);
  assert.ok(legacyHost !== workspacePage, 'self-test: legacy geometry mutation must change the workspace source');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, legacyHost),
    'the legacy overflow geometry must fail the new mount placement gate');

  // ⑦ 菜单开启的行仍被当成投影目标（去掉 menuSessionRow 判断）⇒ 菜单与投影卡同时出现。
  const menuIgnored = workspacePage.replace(/this\.menuSessionRow\b/g, "''");
  assert.ok(menuIgnored !== workspacePage, 'self-test: expected menuSessionRow anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, menuIgnored),
    'projecting the row while its menu is open must fail the new gate');

  // ⑧ 宿主 builder 不再把 onRowProjectionHeight 接回桌面 ⇒ 实测高度断链。
  const unwired = workspacePage.replaceAll('onRowProjectionHeight:', 'onRowProjectionHeightDisabled:');
  assert.ok(unwired !== workspacePage, 'self-test: expected onRowProjectionHeight wiring anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, unwired),
    'missing onRowProjectionHeight wiring must fail the new gate');

  // ⑨ 高度回填不再校验会话是否就是当前目标 ⇒ 另一行迟到的回调会覆盖当前行高度 / 清零。
  const crossSession = workspacePage.replace('if (sessionId !== target) {', 'if (false) {');
  assert.ok(crossSession !== workspacePage, 'self-test: expected applyRowProjectionHeight session guard anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, crossSession),
    'ignoring the session id in height callbacks must fail the new gate');

  // ⑨b 顶层 Stack 顺序变异体：行卡与页脚先后颠倒 / 行卡越过菜单弹窗 / 自定义 zIndex 都必须判红。
  const footerGateAnchor = "      if (this.sidebarFooterVisible()) {\n        this.SidebarFooterLayer()\n      }";
  const rowCallAnchor = '      this.SidebarRowProjectionLayer()';
  assert.ok(workspacePage.includes(footerGateAnchor), 'self-test: expected footer layer gate anchor was not found');
  assert.ok(workspacePage.includes(rowCallAnchor), 'self-test: expected row projection layer call anchor was not found');
  const rowBeforeFooter = workspacePage
    .replace(footerGateAnchor, '')
    .replace(rowCallAnchor, rowCallAnchor + '\n' + footerGateAnchor);
  assert.ok(rowBeforeFooter !== workspacePage, 'self-test: row-before-footer mutation must change the workspace source');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, rowBeforeFooter),
    'mounting SidebarRowProjectionLayer before SidebarFooterLayer must fail the hierarchy gate');
  const themeFadeAnchor = '      if (this.themeFadePixel !== undefined) {';
  assert.ok(workspacePage.includes(themeFadeAnchor), 'self-test: expected theme fade overlay anchor was not found');
  const rowAboveOverlays = workspacePage
    .replace(rowCallAnchor, '')
    .replace(themeFadeAnchor, rowCallAnchor + '\n' + themeFadeAnchor);
  assert.ok(rowAboveOverlays !== workspacePage, 'self-test: row-above-overlays mutation must change the workspace source');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, rowAboveOverlays),
    'mounting SidebarRowProjectionLayer above menus / dialogs must fail the hierarchy gate');
  const rowWidthAnchor = '.width(this.rowProjectionRect(this.rowProjectionTarget()).width)';
  assert.ok(workspacePage.includes(rowWidthAnchor), 'self-test: expected row projection width anchor was not found');
  const zIndexRow = workspacePage.replace(rowWidthAnchor, rowWidthAnchor + '.zIndex(10)');
  assert.ok(zIndexRow !== workspacePage, 'self-test: row zIndex mutation must change the workspace source');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, zIndexRow),
    'a custom zIndex on the row projection layer must fail the shared-layer gate');
  const footerTransparentAnchor = "    .hitTestBehavior(HitTestMode.Transparent)\n  }\n\n  @Builder\n  private WorkbenchContent() {";
  assert.ok(workspacePage.includes(footerTransparentAnchor),
    'self-test: expected footer transparent hit-test anchor was not found');
  const opaqueFooter = workspacePage.replace(footerTransparentAnchor,
    "    .hitTestBehavior(HitTestMode.Block)\n  }\n\n  @Builder\n  private WorkbenchContent() {");
  assert.ok(opaqueFooter !== workspacePage, 'self-test: footer hit-test mutation must change the workspace source');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, opaqueFooter),
    'changing the footer layer hit-test container must fail the placement gate');

  // ⑨c 窗口变矮 / 限幅刷新：去掉按工作台高度收敛的实测上限 ⇒ 400vp 卡在 300vp 工作台被卸载或超高。
  const unclampedMaxCardPage = workspacePage.replaceAll(
    'const cap: number = Math.min(ROW_PROJECTION_MAX_HEIGHT, this.rowProjectionMaxCardHeight());',
    'const cap: number = ROW_PROJECTION_MAX_HEIGHT;');
  assert.ok(unclampedMaxCardPage !== workspacePage,
    'self-test: expected rowProjectionMeasuredFor max-card cap anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(nativeSurface, unclampedMaxCardPage),
    'a measured height that ignores rowProjectionMaxCardHeight must fail the resize clamp gate');

  // ⑨d rowProjectionMaxHeightChanged 不立即刷新页面限幅 ⇒ 只能等 900ms 轮询，必须判红。
  const noImmediateLimitRefresh = nativeSurface.replace('    this.refreshRowProjectionLimit();\n', '');
  assert.ok(noImmediateLimitRefresh !== nativeSurface,
    'self-test: expected rowProjectionMaxHeightChanged refresh call anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(noImmediateLimitRefresh, workspacePage),
    'rowProjectionMaxHeightChanged without an immediate page limit refresh must fail the gate');

  // ⑨e 页面脚本把行限幅写死成 420、忽略最新 rowProjectionMaxHeight ⇒ 缩小后 DOM 不切滚动视口。
  const staleScriptLimit = nativeSurface.replace(
    'const rowMaxRaw: number = this.rowProjectionMaxHeight;',
    'const rowMaxRaw: number = 420;');
  assert.ok(staleScriptLimit !== nativeSurface,
    'self-test: expected snapshotScript rowMaxRaw prop anchor was not found');
  assert.throws(() => checkSidebarRowProjectionPlacement(staleScriptLimit, workspacePage),
    'a row snapshot script with a hardcoded 420 limit must fail the immediate limit refresh gate');

  // ⑩ sidebar-session-row 窄投影抽屉门禁自测：只验证真实 row-only 实现。
  assert.ok(sidebarProjectionDrawerGateInfo !== null,
    'self-test: the drawer gate must record the row selectors and inert guard');
  const drawerInfo = sidebarProjectionDrawerGateInfo;
  const columnDecl = "const SIDEBAR_SESSION_ROW_COLUMN_SELECTOR = SIDEBAR_SESSION_ROW_MASK_SELECTOR + ' + div';";
  assert.ok(original.includes(columnDecl), 'self-test: expected row column selector anchor was not found');
  const nestedHas = original.replace(columnDecl,
    "const SIDEBAR_SESSION_ROW_COLUMN_SELECTOR = 'div[data-sidebar-drawer] > div:has(> [data-sidebar-mask]) + div';");
  assert.ok(nestedHas !== original, 'self-test: nested :has mutation must change the source');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(nestedHas),
    'invalid nested :has() drawer selector must fail the row projection gate');

  const maskAnchor = "pointer-events:none!important;backdrop-filter:none!important}',";
  assert.ok(original.includes(maskAnchor), 'self-test: expected mask pointer-events anchor was not found');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(maskAnchor,
    "pointer-events:auto!important;backdrop-filter:none!important}',")),
    'a drawer mask that still takes pointer events must fail the gate');

  const columnAnchor = "visibility:hidden!important;overflow:visible!important}',";
  assert.ok(original.includes(columnAnchor), 'self-test: expected row column visibility anchor was not found');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(columnAnchor,
    "visibility:visible!important;overflow:visible!important}',")),
    'forcing visibility:visible on the sidebar column would leak the whole sidebar and must fail the gate');

  const columnRuleAnchor = "SIDEBAR_SESSION_ROW_SCOPE + ' ' + SIDEBAR_SESSION_ROW_COLUMN_SELECTOR";
  assert.ok(original.includes(columnRuleAnchor), 'self-test: expected row column rule scope anchor was not found');
  const leakedScope = original.replace(columnRuleAnchor,
    "'html[data-dshm-native-plugin-surface=\"sidebar-session-details\"] ' + SIDEBAR_SESSION_ROW_COLUMN_SELECTOR");
  assert.ok(leakedScope !== original, 'self-test: scope leak mutation must change the source');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(leakedScope),
    'row drawer rules leaking into another projection mode scope must fail the gate');

  // ⑩b 行投影前景 / 隔离门禁自测：丢 marker 自身或子树豁免、丢前景令牌、跨模式作用域、
  //     写死第三方 class 都必须判红。
  const isolationAnchor = ":not([' + SIDEBAR_SESSION_ROW_ATTR + ']):not([' + SIDEBAR_SESSION_ROW_ATTR + '] *)";
  assert.ok(original.includes(isolationAnchor), 'self-test: expected row isolation selector anchor was not found');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(isolationAnchor,
    ":not([' + SIDEBAR_SESSION_ROW_ATTR + '] *)")),
    'hiding the marker itself with the isolation rule must fail the row projection gate');
  const isolationSubtreeAnchor = ":not([' + SIDEBAR_SESSION_ROW_ATTR + ']):not([' + SIDEBAR_SESSION_ROW_ATTR + '] *)";
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(isolationSubtreeAnchor,
    ":not([' + SIDEBAR_SESSION_ROW_ATTR + '])")),
    'hiding plugin controls inside the marker subtree must fail the row projection gate');
  const rowAliasAnchor = "--dsw-alias-label-primary:var(' + SIDEBAR_SESSION_ROW_FOREGROUND_PROP + ',' + SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT + ')!important}";
  assert.ok(original.includes(rowAliasAnchor), 'self-test: expected row marker alias anchor was not found');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(rowAliasAnchor, '}')),
    'dropping --dsw-alias-label-primary from the marker must fail the row projection gate');
  const rowColorAnchor = "color:var(' + SIDEBAR_SESSION_ROW_FOREGROUND_PROP + ',' + SIDEBAR_SESSION_ROW_FOREGROUND_LIGHT + ')!important;";
  assert.ok(original.includes(rowColorAnchor), 'self-test: expected row marker color anchor was not found');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(rowColorAnchor, "color:#0F1115!important;")),
    'hardcoding a light-only marker color without the native foreground property must fail the row projection gate');
  const isolationRuleAnchor = "SIDEBAR_SESSION_ROW_SCOPE + ' body *:not([' + SIDEBAR_SESSION_ROW_ATTR";
  assert.ok(original.includes(isolationRuleAnchor), 'self-test: expected row isolation rule scope anchor was not found');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(isolationRuleAnchor,
    "'html[data-dshm-native-plugin-surface=\"sidebar-session-details\"] body *:not([' + SIDEBAR_SESSION_ROW_ATTR")),
    'row isolation rules leaking into another projection mode scope must fail the gate');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(isolationRuleAnchor,
    "SIDEBAR_SESSION_ROW_SCOPE + ' .thirdPartySkin *:not([' + SIDEBAR_SESSION_ROW_ATTR")),
    'hardcoding a third-party class selector in the row isolation rule must fail the gate');

  const broadInertSweep = drawerInfo.guardText.replace(/\{/,
    "{ document.querySelectorAll('[inert]').forEach((el) => el.removeAttribute('inert'));");
  assert.ok(broadInertSweep !== drawerInfo.guardText, 'self-test: expected inert guard body anchor');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(drawerInfo.guardText, broadInertSweep)),
    'sweeping every [inert] element on the page must fail the row inert gate');


  // 侧栏抽屉隔离行为门禁自测（四模式 + row）：
  // ① 列 transform 中和被改回 translateX(-100%) ⇒ 固定目标被移出视口，行为门禁必须判红。
  const drawerTransformMutation = original.replace(/transform:none!important/g, 'transform:translateX(-100%)!important');
  assert.ok(drawerTransformMutation !== original, 'self-test: expected drawer transform:none anchor was not found');
  assert.throws(() => checkSidebarDrawerBehavior(drawerTransformMutation),
    'drawer column transform not neutralized must fail the sidebar drawer behavior gate');
  // ② inert 释放被禁用（removeAttribute 改名）⇒ 折叠抽屉列的 inert 摘不掉，目标仍被阻断。
  const inertReleaseDisabled = original.replace(/removeAttribute\(\s*(['"])inert\1\s*\)/g,
    "removeAttribute('inert-disabled')");
  assert.ok(inertReleaseDisabled !== original, 'self-test: expected inert removeAttribute anchor was not found');
  assert.throws(() => checkSidebarDrawerBehavior(inertReleaseDisabled),
    'missing drawer column inert release must fail the sidebar drawer behavior gate');
  // ③ 离开时不再恢复列 inert（setAttribute('inert') 被改名）⇒ 卸载销毁门禁必须判红。
  const inertRestoreDisabled = original.replace(/setAttribute\(\s*(['"])inert\1/g,
    "setAttribute('data-inert-keep'");
  assert.ok(inertRestoreDisabled !== original, 'self-test: expected inert setAttribute restore anchor was not found');
  assert.throws(() => checkSidebarDrawerBehavior(inertRestoreDisabled),
    'not restoring the column inert on dispose must fail the sidebar drawer behavior gate');
  // ④ 隔离范围泄漏到 native-menu：把抽屉列的清除规则也挂到 native-menu 作用域必须判红。
  const nativeMenuLeak = original.replace(/(const SIDEBAR_SLOT_SCOPE =\s*'html\[data-dshm-native-plugin-surface="' \+ )MODE_SIDEBAR_SLOT/,
    "$1'native-menu'");
  assert.ok(nativeMenuLeak !== original, 'self-test: expected sidebar-slot scope anchor was not found');
  assert.throws(() => checkSidebarDrawerBehavior(nativeMenuLeak),
    'drawer isolation leaking out of the sidebar-slot mode scope must fail the behavior gate');


  // 会话消息流缺口（flow / text / fence）与 regionRule CSS 拼接/逗号泄漏门禁自测：
  // ① 逗号选择器列表脱离 :is() 整体作用域（只给首项挂 mode 前缀，尾项裸奔）⇒
  //    规则泄漏到其他表面模式并隐藏 header.actions，必须判红。
  const commaOpen = "CHAT_FLOW_BODY_SCOPE + ' :is(' +";
  const commaClose = "'){display:none!important;visibility:hidden!important}'";
  const flowCommaLeak = original
    .replace(commaOpen, "CHAT_FLOW_BODY_SCOPE + ' ' +")
    .replace(commaClose, "{display:none!important;visibility:hidden!important}'");
  assert.ok(flowCommaLeak !== original,
    'self-test: expected chat-flow comma selector list anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowCommaLeak),
    'comma selector leakage outside the region mode scope (hiding header.actions in other modes) must fail the chat flow gate');
  // ①b regionRule 正常但输入 / 标题隔离规则被改成可见 ⇒ body 重新夹带 Web 输入区 / 标题，必须判红。
  const flowInputTitleShown = original.replace(
    '{display:none!important;visibility:hidden!important}',
    '{display:block!important;visibility:visible!important}');
  assert.ok(flowInputTitleShown !== original,
    'self-test: expected input/title isolation CSS anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowInputTitleShown),
    'showing Web composer/header inside the region target must fail the body boundary gate');
  // ①c 隐藏规则把裸 textarea / contenteditable 加回 :is() 列表 ⇒ 会无差别隐藏第三方自己的
  //     输入控件，必须判红；删掉原版语义锚点（composer seat）同样必须判红。
  const flowHideRuleOpen = "CHAT_FLOW_BODY_SCOPE + ' :is(' +";
  assert.ok(original.includes(flowHideRuleOpen),
    'self-test: expected chat-flow hide rule anchor was not found');
  const flowBareTextareaHidden = original.replace(flowHideRuleOpen,
    flowHideRuleOpen + "\n\t\t'textarea,' +");
  assert.ok(flowBareTextareaHidden !== original,
    'self-test: expected bare textarea mutation to change the source');
  assert.throws(() => checkConversationChatFlow(flowBareTextareaHidden),
    'indiscriminately hiding third-party textareas by bare tag selector must fail the chat flow gate');
  const flowBareContenteditableHidden = original.replace(flowHideRuleOpen,
    flowHideRuleOpen + "\n\t\t'[contenteditable=\"true\"],' +");
  assert.ok(flowBareContenteditableHidden !== original,
    'self-test: expected bare contenteditable mutation to change the source');
  assert.throws(() => checkConversationChatFlow(flowBareContenteditableHidden),
    'indiscriminately hiding third-party contenteditable nodes must fail the chat flow gate');
  const flowComposerAnchorDropped = original.replace(
    /\n[ \t]*'\[(?:data-dshm-native-region-target\] )?data-composer-seat\],' \+/, '');
  assert.ok(flowComposerAnchorDropped !== original,
    'self-test: expected composer seat semantic anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowComposerAnchorDropped),
    'dropping a stock composer semantic anchor from the hide rule must fail the chat flow gate');
  // ② regionRule 只保留 conversation-header（丢正文模式规则）必须判红。
  const flowHeaderOnlyRegion = original.replace(
    'const REGION_MODES = Object.freeze(Object.keys(REGION_SPECS));',
    "const REGION_MODES = Object.freeze(['conversation-header']);");
  assert.ok(flowHeaderOnlyRegion !== original,
    'self-test: expected REGION_MODES anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowHeaderOnlyRegion),
    'dropping conversation-body rules from regionRule must fail the chat flow gate');
  // ③ chat-flow 目标规则不再保持原版滚动容器语义（改坏 overflow-y）必须判红。
  const flowScrollBroken = original.replace(
    'overflow-y:auto!important;',
    'overflow-y:hidden!important;');
  assert.ok(flowScrollBroken !== original,
    'self-test: expected chat-flow target overflow anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowScrollBroken),
    'breaking the chat-flow scroll container rule must fail the gate');
  // ③a 原版文字抗锯齿要求：消息流目标改回 position:fixed、恢复巨大 z-index、
  //     删掉 z-index:auto 都必须判红；非消息流区域保持 fixed，改成 absolute 同样判红。
  const flowTargetRuleOpen = "CHAT_FLOW_BODY_SCOPE + ' [data-dshm-native-region-target][data-dshm-native-chat-flow-target]{";
  const flowTargetStart = original.indexOf(flowTargetRuleOpen);
  assert.ok(flowTargetStart >= 0, 'self-test: expected chat-flow target rule anchor was not found');
  const flowTargetEnd = original.indexOf("}',", flowTargetStart);
  assert.ok(flowTargetEnd > flowTargetStart, 'self-test: expected chat-flow target rule terminator was not found');
  const flowTargetRule = original.slice(flowTargetStart, flowTargetEnd);
  assert.ok(flowTargetRule.includes('position:absolute!important'),
    'self-test: expected chat-flow target position:absolute!important anchor was not found');
  assert.ok(flowTargetRule.includes('z-index:auto!important'),
    'self-test: expected chat-flow target z-index:auto!important anchor was not found');
  const mutateFlowTargetRule = (from, to) => {
    assert.ok(flowTargetRule.includes(from),
      'self-test: expected chat-flow target declaration anchor was not found: ' + from);
    return original.slice(0, flowTargetStart) +
      flowTargetRule.replace(from, to) +
      original.slice(flowTargetEnd);
  };
  const flowFixedRegression = mutateFlowTargetRule('position:absolute!important', 'position:fixed!important');
  assert.ok(flowFixedRegression !== original, 'self-test: chat-flow fixed mutation must change the source');
  assert.throws(() => checkConversationChatFlow(flowFixedRegression),
    'restoring position:fixed on the chat-flow target must fail the text antialiasing gate');
  const flowZIndexRegression = mutateFlowTargetRule('z-index:auto!important', 'z-index:2147483000!important');
  assert.ok(flowZIndexRegression !== original, 'self-test: chat-flow z-index mutation must change the source');
  assert.throws(() => checkConversationChatFlow(flowZIndexRegression),
    'restoring an elevated z-index on the chat-flow target must fail the stacking gate');
  const flowZIndexDropped = mutateFlowTargetRule(';z-index:auto!important', '');
  assert.ok(flowZIndexDropped !== original, 'self-test: chat-flow z-index drop mutation must change the source');
  assert.throws(() => checkConversationChatFlow(flowZIndexDropped),
    'dropping z-index:auto!important from the chat-flow target must fail the gate');
  // ③b 消息流内代码块横幅（原版固定工具栏包装层）必须保留
  //     CHAT_FLOW_BODY_SCOPE ... *:has(> [data-code-block-banner]){transform:translateZ(0)!important}；
  //     删除规则 / 关闭合成提升 / 去掉 !important / 夹带定位属性 / 脱离 chat-flow 目标 /
  //     放宽 :has 关系 / 放宽到通配符 / 泄漏到通用表面或 conversation-header，全部必须判红。
  const bannerRuleAnchor = "CHAT_FLOW_BODY_SCOPE + ' [data-dshm-native-region-target][data-dshm-native-chat-flow-target] *:has(> [data-code-block-banner]){transform:translateZ(0)!important}'";
  assert.ok(original.includes(bannerRuleAnchor),
    'self-test: expected chat-flow code-block banner compositing rule anchor was not found');
  const mutateBannerRule = (from, to) => {
    assert.ok(bannerRuleAnchor.includes(from),
      'self-test: expected chat-flow code-block banner mutation anchor was not found: ' + from);
    const mutated = original.replace(bannerRuleAnchor, bannerRuleAnchor.replace(from, to));
    assert.ok(mutated !== original, 'self-test: chat-flow code-block banner mutation must change the source');
    return mutated;
  };
  const flowBannerDropped = original.replace(bannerRuleAnchor, "''");
  assert.ok(flowBannerDropped !== original, 'self-test: chat-flow code-block banner drop must change the source');
  assert.throws(() => checkConversationChatFlow(flowBannerDropped),
    'dropping the chat-flow code-block banner compositing rule must fail the text rendering gate');
  const flowBannerNone = mutateBannerRule('transform:translateZ(0)!important', 'transform:none!important');
  assert.throws(() => checkConversationChatFlow(flowBannerNone),
    'disabling the banner compositing layer (transform:none) must fail the text rendering gate');
  const flowBannerNoImportant = mutateBannerRule('transform:translateZ(0)!important', 'transform:translateZ(0)');
  assert.throws(() => checkConversationChatFlow(flowBannerNoImportant),
    'dropping !important from the banner compositing transform must fail the gate');
  const flowBannerExtraProperty = mutateBannerRule('{transform:translateZ(0)!important}',
    '{transform:translateZ(0)!important;position:static!important}');
  assert.throws(() => checkConversationChatFlow(flowBannerExtraProperty),
    'altering sticky positioning inside the banner compositing rule must fail the gate');
  const flowBannerTargetEscaped = mutateBannerRule(
    ' [data-dshm-native-region-target][data-dshm-native-chat-flow-target] *:has(> [data-code-block-banner])',
    ' *:has(> [data-code-block-banner])');
  assert.throws(() => checkConversationChatFlow(flowBannerTargetEscaped),
    'dropping the chat-flow target scope from the banner rule must fail the scope-escape gate');
  const flowBannerDescendantHas = mutateBannerRule('*:has(> [data-code-block-banner])',
    '*:has([data-code-block-banner])');
  assert.throws(() => checkConversationChatFlow(flowBannerDescendantHas),
    'broadening :has(> [data-code-block-banner]) to any descendant must fail the scope-escape gate');
  const flowBannerBroadened = mutateBannerRule('*:has(> [data-code-block-banner])', '*');
  assert.throws(() => checkConversationChatFlow(flowBannerBroadened),
    'broadening the banner selector to * must fail the scope-escape gate');
  const flowBannerLeak = mutateBannerRule('CHAT_FLOW_BODY_SCOPE', "'html[data-dshm-native-plugin-surface]'");
  assert.throws(() => checkConversationChatFlow(flowBannerLeak),
    'leaking the banner rule to the generic surface mode must fail the scope-escape gate');
  const flowBannerHeaderLeak = mutateBannerRule('CHAT_FLOW_BODY_SCOPE',
    "'html[data-dshm-native-plugin-surface=\"conversation-header\"]'");
  assert.throws(() => checkConversationChatFlow(flowBannerHeaderLeak),
    'leaking the banner rule into conversation-header must fail the scope-escape gate');
  const sharedRegionRuleAnchor = "regionRule(' [data-dshm-native-region-target]{display:block!important;position:fixed!important;' +";
  assert.ok(original.includes(sharedRegionRuleAnchor),
    'self-test: expected shared region target rule anchor was not found');
  const sharedRegionAbsolute = original.replace(sharedRegionRuleAnchor,
    sharedRegionRuleAnchor.replace('position:fixed!important', 'position:absolute!important'));
  assert.ok(sharedRegionAbsolute !== original,
    'self-test: shared region absolute mutation must change the source');
  assert.throws(() => checkConversationChatFlow(sharedRegionAbsolute),
    'converting non-chat-flow region targets from fixed to absolute must fail the gate');
  // ④ stock 模块过滤被删 ⇒ 官方 text-interaction 胜出项被误当第三方点亮，必须判红。
  const flowStockFilterDropped = original.replace(
    'if (!isThirdPartyModule(moduleId)) continue;',
    'if (false) continue;');
  assert.ok(flowStockFilterDropped !== original,
    'self-test: expected third-party module filter anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowStockFilterDropped),
    'treating stock winners as third-party must fail the stock-native gate');
  // ⑤ flow 空锚点内容校验被删 ⇒ 空 flow 槽也会被接管，必须判红。
  const flowEmptyIgnored = original.replace(
    'if (flowLedger.length > 0 && regionHasContent(area.flow)) {',
    'if (flowLedger.length > 0) {');
  assert.ok(flowEmptyIgnored !== original,
    'self-test: expected flow content guard anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowEmptyIgnored),
    'accepting an empty flow anchor must fail the empty-state gate');
  // ⑥ text-interaction 检测被删 / fence 检测被删 ⇒ 对应正样本必须判红。
  const flowTextDropped = original.replace(
    "const textLedger = thirdPartySlotPlugin(ctx, TEXT_INTERACTION_SLOT, 'keyed');",
    "const textLedger = '';");
  assert.ok(flowTextDropped !== original,
    'self-test: expected text-interaction ledger anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowTextDropped),
    'dropping text-interaction selection must fail the chat flow gate');
  const flowFenceDropped = original.replace(
    "const fenceLedger = thirdPartySlotPlugin(ctx, MARKDOWN_FENCE_SLOT, 'hoc');",
    "const fenceLedger = '';");
  assert.ok(flowFenceDropped !== original,
    'self-test: expected fence ledger anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowFenceDropped),
    'dropping fence selection must fail the chat flow gate');
  // ⑦ 显式 stock fence 标记不再阻断台账 ⇒ stock 围栏被第三方台账借亮，必须判红。
  const flowStockFenceLit = original.replace(
    "if (regionAttrOf(fence, 'data-plugin').length > 0) continue;",
    'if (false) continue;');
  assert.ok(flowStockFenceLit !== original,
    'self-test: expected fence stock marker guard anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowStockFenceLit),
    'letting the ledger light an explicitly stock fence must fail stock-native gate');
  // ⑧ 忽略注入会话、改取文档首个正文根 ⇒ 别的会话根也会被选中，必须判红。
  const flowCrossSession = original.replace(
    /(function chatFlowAreaFor\(sessionId\) \{[\s\S]*?)const root = boundConversationSessionRoot\(sessionId\);/,
    "$1const root = document.querySelector('[data-conversation-content]');");
  assert.ok(flowCrossSession !== original,
    'self-test: expected chatFlowAreaFor session root anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowCrossSession),
    'ignoring the injected session in chatFlowAreaFor must fail the session isolation gate');
  // ⑨ 目标从滚动容器误改成 flow 锚点自身 ⇒ 标题/输入边界与滚动语义破坏，必须判红。
  const flowWrongTarget = original.replace(
    'return { node: area.scroll, slot: CHAT_FLOW_SLOT, plugin: flowLedger };',
    'return { node: area.flow, slot: CHAT_FLOW_SLOT, plugin: flowLedger };');
  assert.ok(flowWrongTarget !== original,
    'self-test: expected chat flow target anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowWrongTarget),
    'tagging the flow anchor instead of the stock scroll container must fail the gate');
  // ⑩ chat-flow 目标标记不打 / 卸载时不摘 ⇒ 双标记契约破坏，必须判红。
  const flowMarkerDropped = original.replace(
    'if (chatFlow === true) node.setAttribute(CHAT_FLOW_TARGET_ATTR, plugin);',
    'if (chatFlow === true) { /* dropped */ }');
  assert.ok(flowMarkerDropped !== original,
    'self-test: expected chat-flow target marker anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowMarkerDropped),
    'missing chat-flow target marker must fail the gate');
  const flowUntagDropped = original.replace(
    '\t\tnode.removeAttribute(CHAT_FLOW_TARGET_ATTR);\n',
    '');
  assert.ok(flowUntagDropped !== original,
    'self-test: expected chat-flow untag anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowUntagDropped),
    'leaving the chat-flow marker behind on unload must fail the gate');
  // ⑩b 目标父节点不再拒绝包住 composerSeat 的外层滚动宿主 ⇒ body 会夹带 Web 输入区，必须判红。
  const flowComposerHostAccepted = original.replace(
    "if (typeof parent.querySelector === 'function' && parent.querySelector('[data-composer-seat]') !== null) return null;",
    'if (false) return null;');
  assert.ok(flowComposerHostAccepted !== original,
    'self-test: expected chatFlowScrollContainer composer-seat guard anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowComposerHostAccepted),
    'accepting a scroll host that contains the composer seat must fail the body boundary gate');
  // ⑪ 消息列唯一性校验被放宽 ⇒ 多列也能命中并打标，必须判红。
  const flowMultiColumn = original.replace(
    /const columns = queryConversationRoot\(root, CHAT_FLOW_COLUMN_SELECTOR\);\n\tif \(columns\.length !== 1\) return null;/,
    'const columns = queryConversationRoot(root, CHAT_FLOW_COLUMN_SELECTOR);\n\tif (columns.length < 1) return null;');
  assert.ok(flowMultiColumn !== original,
    'self-test: expected chatFlowAreaFor column uniqueness anchor was not found');
  assert.throws(() => checkConversationChatFlow(flowMultiColumn),
    'accepting multiple [data-chat-flow] columns must fail the gate');
  // ⑪b 步骤过程内容子层（ChatGroupSeat.tsx:206 的 [data-step-process-content][data-chat-flow]）
  //      不再被排除 ⇒ 真实唯一消息列被搅成多列，必须由行为夹具判红；识别成错误属性同样判红。
  const stepProcessFilterAnchor = 'if (isChatFlowColumnQuery && conversationNodeInProcessContent(node)) continue;';
  assert.ok(original.includes(stepProcessFilterAnchor),
    'self-test: expected chat-flow column step-process filter anchor was not found');
  const flowStepProcessExclusionDropped = original.replace(stepProcessFilterAnchor,
    'if (false) continue;');
  assert.ok(flowStepProcessExclusionDropped !== original,
    'self-test: dropping step-process exclusion must change the source');
  assert.throws(() => checkConversationChatFlow(flowStepProcessExclusionDropped),
    'failing to exclude nested [data-step-process-content] chat-flow sublayers must fail the chat flow gate');
  const stepProcessAttrAnchor = "current.hasAttribute('data-step-process-content')";
  assert.ok(original.includes(stepProcessAttrAnchor),
    'self-test: expected step-process content attribute anchor was not found');
  const flowStepProcessWrongExclusion = original.replace(stepProcessAttrAnchor,
    "current.hasAttribute('data-step-process-body')");
  assert.ok(flowStepProcessWrongExclusion !== original,
    'self-test: changing step-process exclusion attribute must change the source');
  assert.throws(() => checkConversationChatFlow(flowStepProcessWrongExclusion),
    'excluding the wrong sublayer attribute instead of [data-step-process-content] must fail the chat flow gate');

  // 真实触控焦点：requestFocus 仅限 input-overlay 浮层；放宽门 / 无条件 focusOnTouch /
  // 去掉按下接线 / 去掉已有焦点去重 / 删掉 requestFocus 本身，逐项必须判红。
  const touchFocusGuardDropped = nativeSurface.replace(
    'if (!this.alive || !this.inputOverlayMode() || this.pageWebFocused || !this.webFocusable()) { return; }',
    'if (!this.alive || this.pageWebFocused || !this.webFocusable()) { return; }');
  assert.ok(touchFocusGuardDropped !== nativeSurface,
    'self-test: expected touch focus mode guard anchor was not found');
  assert.throws(() => checkInputOverlayTouchFocus(touchFocusGuardDropped),
    'requestFocus without the input-overlay mode guard must fail the touch focus gate');
  const touchFocusUnconditional = nativeSurface.replace(
    '.focusOnTouch(this.inputOverlayMode() || this.approvalSurfaceMode())',
    '.focusOnTouch(true)');
  assert.ok(touchFocusUnconditional !== nativeSurface,
    'self-test: expected focusOnTouch overlay anchor was not found');
  assert.throws(() => checkInputOverlayTouchFocus(touchFocusUnconditional),
    'unconditional focusOnTouch(true) must fail the touch focus gate');
  const touchFocusDedupDropped = nativeSurface.replace(
    'if (!this.alive || !this.inputOverlayMode() || this.pageWebFocused || !this.webFocusable()) { return; }',
    'if (!this.alive || !this.inputOverlayMode() || !this.webFocusable()) { return; }');
  assert.ok(touchFocusDedupDropped !== nativeSurface,
    'self-test: expected touch focus dedup anchor was not found');
  assert.throws(() => checkInputOverlayTouchFocus(touchFocusDedupDropped),
    'requesting focus again while the page already owns it must fail the touch focus gate');
  const touchFocusHandlerDropped = nativeSurface.replace(
    '.onTouch((event: TouchEvent): void => {\n        if (event.type === TouchType.Down) { this.focusInputOverlayPageOnPress(); }\n      })',
    '.onTouch((event: TouchEvent): void => {})');
  assert.ok(touchFocusHandlerDropped !== nativeSurface,
    'self-test: expected touch focus handler anchor was not found');
  assert.throws(() => checkInputOverlayTouchFocus(touchFocusHandlerDropped),
    'dropping the real touch-down focus handoff must fail the touch focus gate');
  const touchFocusRequestDropped = nativeSurface.replace(
    'this.getUIContext().getFocusController().requestFocus(this.pageWebFocusId);',
    '/* dropped */');
  assert.ok(touchFocusRequestDropped !== nativeSurface,
    'self-test: expected touch focus requestFocus anchor was not found');
  assert.throws(() => checkInputOverlayTouchFocus(touchFocusRequestDropped),
    'dropping the real requestFocus call must fail the touch focus gate');

  const armAnchor = 'const inertGuard = createSidebarSessionRowInertGuard(state.sessionId);';
  assert.ok(original.includes(armAnchor), 'self-test: expected row projection inert arming anchor was not found');
  assert.throws(() => checkSidebarProjectionNarrowDrawer(original.replace(armAnchor,
    'const inertGuard = { sync() {}, dispose() {} };')),
    'the row projection without the scoped inert release must fail the gate');
}

if (process.argv.includes('--self-test')) {
  // 会话整域面宿主行为门禁自测：以下任一退化都必须判红。
  const mutateRegion = (from, to) => {
    const mutated = conversationRegionSurface.replace(from, to);
    assert.ok(mutated !== conversationRegionSurface, 'self-test: expected region surface anchor was not found: ' + from);
    return mutated;
  };
  const mutateRegionMethod = (signature, from, to) => {
    const mutated = replaceInMethod(conversationRegionSurface, signature, from, to);
    assert.ok(mutated !== conversationRegionSurface,
      'self-test: expected region surface method anchor was not found: ' + signature + ' / ' + from);
    return mutated;
  };
  const regionBehaviorMutants = [
    ['parser dropping regionBody', mutateRegion("getBoolean(root, 'regionBody') ?? false", 'false')],
    ['visibility accepting empty sessions', mutateRegion(
      'return snapshot.ready && sessionId.length > 0 && snapshot.sessionId === sessionId;',
      'return snapshot.ready && snapshot.sessionId === sessionId;')],
    ['body signal gated on whole-region ready', mutateRegion(
      'const bodyRegistered: boolean = this.alive && this.readyDoc && this.origin.length > 0 &&',
      'const bodyRegistered: boolean = ready && this.alive && this.readyDoc && this.origin.length > 0 &&')],
    ['body signal ignoring session equality', mutateRegion(
      'this.sessionId.length > 0 && snapshot.sessionId === this.sessionId && snapshot.bodyRegistered;',
      'this.sessionId.length > 0 && snapshot.bodyRegistered;')],
    ['body signal accepting empty host session', mutateRegion(
      'this.sessionId.length > 0 && snapshot.sessionId === this.sessionId && snapshot.bodyRegistered;',
      'snapshot.sessionId === this.sessionId && snapshot.bodyRegistered;')],
    ['poll running on unready document', mutateRegion(
      'if (!this.alive || !this.readyDoc) {', 'if (!this.alive) {')],
    ['stale document callback accepted', mutateRegion(
      'if (!this.alive || epoch !== this.documentEpoch) {', 'if (!this.alive) {')],
    ['onPageBegin cancelling pending navigation', mutateRegion(
      '            this.documentEpoch++;\n            this.readyDoc = false;',
      '            this.cancelNavigate();\n            this.documentEpoch++;\n            this.readyDoc = false;')],
    ['reload not withdrawing body signal', mutateRegionMethod(
      'private reload(): void {', '    this.withdrawBodyRegistration();\n', '')],
    ['navigate dropping generation guard', mutateRegion('generation !== this.navigateGeneration ||', 'false ||')],
    ['unmount not cancelling pending navigation', mutateRegionMethod(
      'aboutToDisappear(): void {', '    this.cancelNavigate();\n', '')],
    ['unmount not withdrawing body signal', mutateRegionMethod(
      'aboutToDisappear(): void {', '    this.withdrawBodyRegistration();\n', '')],
  ];
  for (const [label, mutant] of regionBehaviorMutants) {
    assert.throws(() => checkConversationRegionSurfaceBehavior(mutant),
      'self-test: ' + label + ' must fail the conversation region surface behavior gate');
  }
}

console.log('Native plugin settings, right-dock (+ file factories), main panels, session header, shell overlay, native menu, command menu, sidebar-more, sidebar slots (+ panel row factories), conversation views, assistant actions, composer seats, hero frame, node lane and conversation regions passed.');
