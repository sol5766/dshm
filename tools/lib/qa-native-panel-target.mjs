import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

function checkWorkspacePanelActions(page, native, validate) {
  const method = (source, name) => {
    const start = source.indexOf('  private ' + name + '(');
    const end = source.indexOf('\n  }', start);
    assert.ok(start >= 0 && end > start, name);
    return source.slice(start, end + 4);
  };
  const body = ['samePanelRows','acceptSidebarPanelSlots','sidebarRows','openPanelDirectory','sidebarPanelAction',
    'panelSelected','sidebarPanelActive','chromeHover','chromeHoverFill']
    .map(name => method(page, name)).join('\n');
  const owner = {};
  const p = runInNewContext(stripTypeScriptTypes(validate + '\nnew (class {\n' + body + '\n})()'),
    { $r: key => key, Color: { Transparent: 'clear' } });
  Object.assign(p, { panel: 'session', data: owner, hostUrl: 'https://host.invalid/', pageActive: true, pageVisible: true,
    sidebarPanelSlots: [], compatibleClientPlugins: true, switching: false, sidebarRootSlotReady: false, hoverPointer: true, hoveredChromeButton: '',
    cordisPanelPlugin: 'old', sidebarPanelTarget: '', armPluginBootstrapSettle() {}, openPlugins(){ this.panel = 'plugins'; },
    tabletNarrowDrawer: () => false, sidebarDrawerOpen: false, closeSidebarDrawer: () => {} });
  const row = (id, flag = true) => ({ panelId: id, label: id, icon: flag, trailing: false });
  const rows = [row('first'), row('second'), row('first'), row('dummy',false), row('dshm-floating-ball',false),
    row('dshm-device-control',false), row('sidebar.footer'), row(' padded'), row('plugins',false)];
  p.acceptSidebarPanelSlots(rows);
  const cache = p.sidebarPanelSlots;
  assert.deepEqual(Array.from(cache, r => r.panelId), ['first','second','dshm-floating-ball','dshm-device-control']);
  p.acceptSidebarPanelSlots(rows);
  assert.equal(p.sidebarPanelSlots, cache, 'unchanged snapshot reuses the rendered rows');
  const click = p.sidebarPanelAction('second', owner);
  for (const patch of [{data:{}},{switching:true},{sidebarRootSlotReady:true},{pageVisible:false},
    {hostUrl:''},{sidebarPanelSlots:[]}]) {
    const key = Object.keys(patch)[0], old = p[key];
    Object.assign(p, patch); click(); p[key] = old;
    assert.equal(p.panel, 'session', key + ' must suppress stale actions');
  }
  click();
  assert.equal(p.panel, 'plugin-panels');
  assert.equal(p.sidebarPanelTarget, 'second');
  assert.equal(p.cordisPanelPlugin, '');
  assert.ok(p.sidebarPanelActive('second') && !p.sidebarPanelActive(''));
  p.panelSelected('first');
  assert.ok(p.sidebarPanelActive('first') && !p.sidebarPanelActive('second'));
  p.openPanelDirectory();
  assert.ok(p.sidebarPanelActive('') && !p.sidebarPanelActive('first'));
  p.panel = 'schedule';
  p.panelSelected('second');
  assert.equal(p.sidebarPanelTarget, '');
  p.sidebarPanelAction('dshm-floating-ball', owner)();
  assert.ok(p.sidebarPanelActive('dshm-floating-ball'));
  p.chromeHover('panel:first', true);
  p.chromeHover('panel:second', true);
  p.chromeHover('panel:first', false);
  assert.equal(p.chromeHoverFill('panel:first'), 'clear');
  assert.equal(p.chromeHoverFill('panel:second'), 'app.color.desktop_surface_hover');
  const rowsUI = method(page, 'SidebarPanelSlotRows');
  for (const token of ['.onClick(this.sidebarPanelAction(panel.panelId, this.data))',
    '.accessibilitySelected(this.sidebarPanelActive(panel.panelId))', '.focusBox(desktopFocusBox())',
    "this.chromeHoverFill('panel:' + panel.panelId)", '.hoverEffect(HoverEffect.None)',
    'this.focusedPanelRow === panel.panelId', "this.sidebarPanelSlotHit('sidebar.panel.trailing', panel.panelId)"]) {
    assert.ok(rowsUI.includes(token), token);
  }
  assert.ok(page.includes('requestedPanelId: this.sidebarPanelTarget'));
  assert.ok(page.includes('onMainPanelSelected: (id: string): void => { this.panelSelected(id); }'));
  assert.ok(native.includes('this.onMainPanelSelected(id);'));
  const component = runInNewContext(stripTypeScriptTypes('new (class {\n' + method(native, 'panelTargetChanged') +
    '\n})()'), { DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL: 'main-panel' });
  let restarts = 0;
  Object.assign(component, {mode:'main-panel', readyDoc:true, selected:'first', requestedPanelId:'first',
    restart() { restarts++; } });
  component.panelTargetChanged();
  assert.equal(restarts, 0, 'acknowledged internal selection does not reload the page');
  component.requestedPanelId = 'second';
  component.panelTargetChanged();
  assert.equal(restarts, 1);
  component.requestedPanelId = '';
  component.panelTargetChanged();
  assert.equal(restarts, 2, 'return to generic catalog clears the explicit target');
  component.mode = 'settings';
  component.panelTargetChanged();
  assert.equal(restarts, 2);
}

// Use the same boot() shim and actual shipped panel bridge as checkMainPanel.
export function checkNativePanelTarget(source, boot, workspacePage, nativeSurface) {
  const fragment = (start, end) => {
    const at = nativeSurface.indexOf(start);
    const stop = nativeSurface.indexOf(end, at);
    assert.ok(at >= 0 && stop > at, start);
    return nativeSurface.slice(at, stop + end.length);
  };
  const id = fragment('function desktopSidebarPanelId(', '\n}');
  checkWorkspacePanelActions(workspacePage, nativeSurface, id);
  const assign = fragment('private mainPanelAssignment(', '\n  }');
  const pane = runInNewContext(stripTypeScriptTypes(id + '\nnew (class Pane { ' + assign + ' })()'),
    { DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL: 'main-panel' });
  const first = 'fixture-one', second = 'two"\\panel\'s';
  pane.requestedPanelId = second;
  pane.cordisPlugin = '';
  const globals = {};
  runInNewContext(pane.mainPanelAssignment('main-panel'), globals);
  assert.deepEqual(globals, { __DSHM_NATIVE_PLUGIN_SURFACE_PANEL_ID__: second });
  for (const mode of ['settings', 'right-dock', 'conversation-views', '']) assert.equal(pane.mainPanelAssignment(mode), '');
  pane.cordisPlugin = 'fixture-client';
  assert.equal(pane.mainPanelAssignment('main-panel'), '');
  pane.cordisPlugin = '';
  for (const bad of ['', 'sidebar.footer', ' tab', 'bad\nid', 'x'.repeat(97)]) {
    pane.requestedPanelId = bad;
    assert.equal(pane.mainPanelAssignment('main-panel'), '', bad);
  }
  assert.ok(nativeSurface.includes('this.mainPanelAssignment(hostMode)'));
  assert.ok(workspacePage.includes('mode: DESKTOP_NATIVE_PLUGIN_MODE_MAIN_PANEL'));

  for (const delayed of [false, true]) {
    const selected = [];
    const main = [first], nav = [first];
    if (!delayed) { main.push(second); nav.push(second); }
    const listeners = new Map();
    const state = boot(source, 'main-panel', {
      globals: { ...globals, setTimeout: () => 1, clearTimeout() {} },
      ctx: {
        slots: {
          entries(name) {
            if (name === 'main') return main.map(key => ({ options: { key } }));
            if (name === 'sidebar.panellist') return nav.map((id, order) => ({ options: { id, order } }));
            return [];
          },
          subscribe(name, callback) { listeners.set(name, callback); return () => listeners.delete(name); }
        },
        layout: {
          panelInfo: { getSnapshot: () => ({ activePanelId: selected.at(-1) ?? '' }) },
          selectPanel: target => selected.push(target)
        }
      },
      querySelector: selector => selector === '[data-global-panel]' ? {} : null
    });
    const check = (target, calls) => {
      const snap = state.api.snapshot();
      assert.equal(snap.selected, target);
      assert.equal(snap.ready, !!target);
      if (!target) assert.equal(snap.error, 'panel-not-ready');
      assert.deepEqual(selected, calls);
    };
    if (delayed) {
      check('', []);
      nav.push(second);
      listeners.get('sidebar.panellist')();
      check('', []);
      main.push(second);
      listeners.get('main')();
    }
    check(second, [second]);
    main.pop();
    listeners.get('main')();
    check('', [second]);
    assert.equal(state.api.select('unregistered'), false);
    check('', [second]);
    assert.equal(state.api.select(first), true);
    main.push(second);
    listeners.get('main')();
    check(first, [second, first]);
    nav.shift();
    listeners.get('sidebar.panellist')();
    check('', [second, first]);
    state.cleanups.reverse().forEach(clean => clean());
    assert.equal(listeners.size, 0);
  }
}
