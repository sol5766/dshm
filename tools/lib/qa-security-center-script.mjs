// Exercise the production document-start adapter and stock security-center panel in a Node-only DOM.
// No network, app state, file picker or write commands are available inside this fixture.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { createContext, runInContext, runInNewContext } from 'node:vm';

const origin = 'http://127.0.0.1:21734';

function getPluginCode(client) {
  const start = client.indexOf('  var LAUNCH_DELAY_MS = 1200;');
  const center = client.slice(start);
  const extract = name => {
    const pos = center.indexOf('  function ' + name + '(');
    const stop = center.indexOf('\n  }', pos);
    assert.ok(pos >= 0 && stop > pos, 'missing original ' + name);
    return center.slice(pos, stop + 4);
  };
  const api = center.slice(center.indexOf('  var model = {'), center.indexOf('  function pageState()'));
  const methods = ['pageState', 'isFailurePage', 'rescueEntryActive', 'el', 'buildSidebarEntry',
    'openPanel', 'closePanel', 'buildPanel', 'renderPanel', 'updateTabUI'].map(extract).join('\n');
  // The panel, tabs, health computation and open/close listeners are original. Stub all data consumers.
  const pageEnd = client.indexOf('})();') + 5;
  assert.ok(start > 0 && pageEnd > 5);
  return client.slice(0, pageEnd) + '\n' + api + methods + `
    const PANEL_ATTR='data-dshm-security-panel', RUNTIME_VERSION_ATTR='data-dshm-security-runtime-version';
    function ensureStyle() {} function renderRuntimeVersion() {} function focusPanelSection() {}
    function capturePanelFocus() {} function restorePanelFocus() {} function renderTaskCard() {}
    function stopJobPolling() {} function refreshState() { opens++; }
    function renderDiagnostics() {} function renderHelpTab() {} function renderBubbleSettings() {}
    window.__DSHM_SECURITY_CENTER__={open:openPanel, close:closePanel};
  `;
}

function fixture(script, plugin, href = origin + '/', child = false) {
  const observers = new Set(), timers = new Map(), listeners = new Map();
  let serial = 0;
  class Node {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.tabIndex = tag === 'button' ? 0 : -1;
    }
    appendChild(node) { this.children.push(node); node.parentNode = this; return node; }
    removeChild(node) { this.children.splice(this.children.indexOf(node), 1); node.parentNode = null; }
    get firstChild() { return this.children[0]; }
    get isConnected() { return this === doc.documentElement || !!this.parentNode?.isConnected; }
    getClientRects() { return [1]; }
    setAttribute(k, v) { this.attrs.set(k, v); if (k === 'tabindex') this.tabIndex = Number(v); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    addEventListener(k, fn) { this.listeners.set(k,fn); }
    click() { this.listeners.get('click')?.({ target: this }); }
    focus() { doc.activeElement = this; }
    blur() { doc.activeElement = doc.body; }
    contains(other) { return other === this || this.children.some(c => c.contains(other)); }
    matches(selector) {
      const [tag, cls, key, val] = (selector.trim().match(/^(\w+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/) ?? []).slice(1);
      return !!(tag || cls || key) && (!tag || this.tagName === tag) &&
        (!cls || this.className?.split(' ').includes(cls)) &&
        (!key || (this.hasAttribute(key) && (val === undefined || this.getAttribute(key) === val)));
    }
    closest(s) { return s.split(',').some(q => this.matches(q)) ? this : this.parentNode?.closest(s); }
    querySelectorAll(s) {
      const direct = s.startsWith(':scope > ');
      const selectors = s.replace(':scope > ', '').split(',');
      const all = direct ? this.children : this.children.flatMap(n => [n, ...n.descendants()]);
      return all.filter(n => selectors.some(q => n.matches(q)));
    }
    descendants() { return this.children.flatMap(n => [n, ...n.descendants()]); }
    querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
  }
  const doc = {
    readyState: 'loading', addEventListener: (type, fn) => listeners.set(type, fn),
    createElement: tag => new Node(tag), getElementById: id => id === 'root' ? doc.root : null,
    querySelectorAll: s => s.startsWith('body > ') ? doc.body.querySelectorAll(s.replace('body > ', ':scope > ')) :
      doc.documentElement.querySelectorAll(s),
    querySelector: s => doc.querySelectorAll(s)[0] ?? null
  };
  const ctx = createContext({
    document: doc, location: { href }, opens: 0, addEventListener: (type, fn) => listeners.set(type, fn),
    setTimeout(fn, ms) { timers.set(++serial, { fn, ms }); return serial; },
    clearTimeout(id) { timers.delete(id); },
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe() { observers.add(this.fn); }
      disconnect() { observers.delete(this.fn); }
    }
  });
  runInContext('globalThis.window=globalThis;window.top=' + (child ? '{}' : 'window'), ctx);
  runInContext(script, ctx);
  const update = () => { for (const fn of [...observers]) fn(); };
  doc.documentElement = new Node('html');
  doc.head = doc.documentElement.appendChild(new Node('head'));
  doc.body = doc.documentElement.appendChild(new Node('body'));
  doc.root = doc.body.appendChild(new Node('div'));
  doc.root.appendChild(new Node('textarea'));
  update();
  runInContext(plugin, ctx);
  const entry = () => doc.root.appendChild(ctx.buildSidebarEntry());
  return { ctx, doc, timers, listeners, observers, entry, update,
    state: () => ctx.__DSHM_CENTER_VIEW_STATE__?.() };
}

function verify(source, store, plugin) {
  const start = store.indexOf('  static isLocalOrigin(');
  const method = store.slice(start, store.indexOf('\n  }', start) + 4);
  const host = 'class HostStore {\n' + method + '\n}\n';
  const fn = runInNewContext(stripTypeScriptTypes(host + source.slice(source.indexOf('export function ')).replace('export ', '') +
    '\ndesktopSecurityCenterScript'));
  for (const value of ['https://example.invalid','http://127.0.0.1:99999','http://127.0.0.1:8080/path','http://localhost:8080']) {
    assert.equal(fn(value), '', 'local allowlist');
  }
  const script = fn(origin);
  assert.doesNotMatch(script, /\b(?:fetch|XMLHttpRequest|localStorage|sessionStorage|confirm|WebSocket|postMessage|console)\b/);
  assert.equal(fixture(script, plugin, origin + '/', true).state(), undefined, 'child frame');
  assert.equal(fixture(script, plugin, origin + '/other').state(), undefined, 'wrong location');
  const s = fixture(script, plugin);
  assert.equal(s.state(), 'pending', 'wait for launcher');
  assert.equal(s.ctx.opens, 0);
  s.entry();
  s.update();
  assert.equal(s.state(), 'ready', 'stock sidebar did not open');
  assert.equal(s.doc.title, 'DSHM_CENTER_READY');
  assert.equal(s.ctx.opens, 1);
  assert.equal(s.ctx.model.tab, 'status');
  assert.equal(s.timers.size, 0, 'no steady polling');
  assert.ok(s.doc.root.inert && s.doc.root.getAttribute('aria-hidden') === 'true', 'underlying page isolated');
  const { overlay, panel, tabButtons, body } = s.ctx.model.panel;
  assert.equal(overlay.inert, false);
  assert.equal(panel.getAttribute('aria-modal'), 'true');
  assert.equal(s.doc.activeElement.className, 'dshm-sec-close');
  for (const key of ['help','bubble']) {
    tabButtons.find(n => n.getAttribute('data-tab') === key).click();
    assert.equal(s.ctx.model.tab, key);
    assert.equal(s.state(), 'ready');
  }
  const other = s.doc.body.appendChild(new s.doc.root.constructor('div'));
  s.update();
  assert.ok(other.inert);
  assert.ok(!panel.inert && !body.inert);
  let stopped = false;
  s.listeners.get('keydown')({target:body,key:'Tab',preventDefault(){ stopped=true; },stopImmediatePropagation(){}});
  assert.ok(stopped && s.doc.activeElement.className === 'dshm-sec-close', 'tab stays in panel');
  panel.querySelector('button.dshm-sec-close').click();
  s.update();
  assert.equal(s.state(), 'closed');
  assert.equal(s.doc.title, 'DSHM_CENTER_CLOSED');
  assert.equal(s.observers.size, 0);
  const edge = fixture(script, plugin);
  const button = edge.doc.body.appendChild(edge.doc.createElement('button'));
  button.setAttribute('data-dshm-security-edge', '1');
  assert.equal(edge.state(), 'ready', 'edge launcher');
  edge.doc.root.removeChild(edge.doc.root.firstChild);
  edge.doc.root.textContent = 'Failed to load plugins';
  edge.ctx.__DSHM_PAGE_STATE__.refresh();
  assert.equal(edge.state(), 'failed', 'failure transition');
  assert.equal(edge.doc.title, 'DSHM_CENTER_FAILED');
  const rescue = fixture(script, plugin);
  rescue.ctx.__DSHM_BOOT_RESCUE_ACTIVE__ = true;
  rescue.entry();
  assert.equal(rescue.state(), 'failed');
  assert.equal(rescue.ctx.opens, 0);
  assert.equal(rescue.ctx.model.panel, null, 'must not enter emergency rescue UI');
  const pending = fixture(script, plugin);
  const timeout = [...pending.timers.values()].find(t => t.ms === 15000);
  assert.ok(timeout, 'no deadline');
  timeout.fn();
  assert.equal(pending.state(), 'failed', 'bounded startup');
}

export function checkSecurityCenterScript(root, selfTest) {
  const read = name => readFileSync(join(root,name),'utf8').replaceAll('\r\n','\n');
  const source = read('entry/src/main/ets/desktop/DesktopSecurityCenterScript.ets');
  const store = read('platform/src/main/ets/system/HostStore.ets');
  const plugin = getPluginCode(read('hostcore/plugins/dshm-boot-rescue/lib/client.js'));
  verify(source, store, plugin);
  if (selfTest) {
    for (const [from, to] of [
      ['!HostStore.isLocalOrigin(origin)', 'false'],
      ['window === window.top && ', ''],
      ['location.href === rootUrl','true'],
      ['!entry || entry.disabled || ', ''],
      ['if (!child.inert) child.inert = true;', ''],
      ["if (event.key !== 'Tab') return;", 'return;'],
      ["if (overlay) finish('closed');", ''],
      ["health === 'failure' || (requested && health !== 'healthy')", 'false'],
      ['window.__DSHM_BOOT_RESCUE_ACTIVE__ === true', 'false'],
      ["deadline = setTimeout(() => finish('failed'), 15000);", '']
    ]) {
      const mutant = source.replace(from,to);
      assert.notEqual(mutant,source,from);
      assert.throws(() => verify(mutant,store,plugin), assert.AssertionError, from);
    }
  }
}
