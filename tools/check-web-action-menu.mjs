#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../dshcompat/src/main/ets/WebActionMenu.ets', import.meta.url), 'utf8');
const literal = source.match(/= (`[\s\S]+`);/)[1];
const accountSource = readFileSync(new URL('../dshcompat/src/main/ets/WebAccountMenu.ets', import.meta.url), 'utf8');
const accountScript = runInNewContext(accountSource.match(/= (\x60[\s\S]+\x60);/)[1]);
const entrySource = readFileSync(new URL('../entry/src/main/ets/pages/WebApp.ets', import.meta.url), 'utf8');
assert.match(entrySource, /script: WEB_ACTION_MENU_SHIM_JS[\s\S]+?script: ACCOUNT_MENU_SHIM_JS/);
const touchSource = readFileSync(new URL('../dshcompat/src/main/ets/TouchFeedback.ets', import.meta.url), 'utf8');
const touchLiteral = touchSource.match(/= (`[\s\S]+`);/)[1];

function fixture(script, options = {}) {
  class Event {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
      this.defaultPrevented = false;
    }
    preventDefault() { if (this.cancelable !== false) { this.defaultPrevented = true; } }
    stopPropagation() {}
  }
  class KeyboardEvent extends Event {}
  class CustomEvent extends Event {}
  class Element {
    attrs = new Map();
    isConnected = true;
    tagName = 'BUTTON';
    setAttribute(key, value) { this.attrs.set(key, value); }
    getAttribute(key) { return this.attrs.get(key) ?? null; }
    hasAttribute(key) { return this.attrs.has(key); }
    removeAttribute(key) { this.attrs.delete(key); }
    getBoundingClientRect() { return { width: 120, left: 40, top: 50, bottom: 60 }; }
  }
  const root = new Element();
  const body = new Element();
  const other = new Element();
  Element.prototype.contains = function (node) {
    return node === this || this === root || this === body;
  };
  const docListeners = new Map();
  const documentEvents = [];
  const winListeners = new Map();
  const windowEvents = [];
  const trigger = new Element();
  let menus = [];
  let style;
  let focusRestored = false;
  const frames = [];
  const calls = [];
  const selections = [];
  const about = [];
  let aboutCalls = 0;
  const category = options.category ?? 'account';
  trigger.setAttribute('aria-expanded', 'false');
  if (category === 'context') trigger.setAttribute('data-context-menu-trigger', '');
  trigger.closest = selector => (selector.startsWith('[aria-haspopup') ||
    (category === 'account' && selector.includes('data-signed-out')) ||
    (category === 'sidebar' && selector.includes('panelRow')) ||
    (category === 'navigation' && selector.includes('viewsMore'))) ? trigger : null;
  trigger.focus = () => { focusRestored = true; document.activeElement = trigger; };
  other.focus = () => { document.activeElement = other; };

  function opacity(menu) {
    const capture = 'data-dshm-native-menu-capture';
    const existing = 'data-dshm-native-menu-existing';
    const covered = 'data-dshm-native-menu-source';
    const rule = style?.textContent ?? '';
    const beforePaint = rule.includes('html[' + capture + '] [role="menu"]:not([' + existing + '])')
      && root.hasAttribute(capture) && !menu.hasAttribute(existing);
    const remainsMasked = rule.includes('[role="menu"][' + covered + ']') && menu.hasAttribute(covered);
    return rule.includes('opacity: 0 !important') && (beforePaint || remainsMasked) ? '0' : '1';
  }

  function newMenu() {
    const menu = new Element();
    menu.getBoundingClientRect = () => ({ width: 120, left: 55, bottom: options.above ? 45 : 95 });
    const items = ['Settings', 'Feedback', 'Account'].map((label, index) => {
      const item = new Element();
      item.textContent = label;
      item.querySelector = () => null;
      item.after = extra => about.push(extra);
      item.disabled = index === 1;
      if (options.checked && index === 2) {
        item.setAttribute('aria-checked', 'true');
        item.setAttribute('role', 'menuitemcheckbox');
      }
      item.click = () => {
        selections.push({ index, opacity: opacity(menu) });
        closeMenu();
      };
      return item;
    });
    menu.querySelector = () => options.unsupported ? {} : null;
    menu.querySelectorAll = () => items;
    return menu;
  }

  function closeMenu() {
    trigger.setAttribute('aria-expanded', 'false');
    menus = menus.filter(menu => {
      if (menu.unrelated) { return true; }
      menu.isConnected = false;
      return false;
    });
  }

  trigger.click = () => {
    // The portal mounts in the Web handler, before the next animation frame.
    if (trigger.getAttribute('aria-expanded') === 'true') { closeMenu(); }
    else {
      trigger.setAttribute('aria-expanded', 'true');
      menus.push(newMenu());
    }
  };
  const document = {
    documentElement: root,
    body,
    activeElement: body,
    head: { appendChild(value) { style = value; style.isConnected = true; } },
    createElement(tag) {
      if (tag === 'style') return { isConnected: false, textContent: '' };
      const element = new Element();
      element.appendChild = child => { element.child = child; };
      element.addEventListener = (type, handle) => { element[type] = handle; };
      return element;
    },
    querySelectorAll() { return menus; },
    addEventListener(type, callback, capture) {
      assert.ok(capture === true || (capture && capture.capture === true),
        'document listeners must register in the capture phase');
      const list = docListeners.get(type) ?? [];
      list.push(callback);
      docListeners.set(type, list);
    }
  };
  function fireDocument(type, event) {
    documentEvents.push(event);
    (docListeners.get(type) ?? []).slice().forEach(callback => callback(event));
  }
  const window = {
    innerWidth: 200,
    innerHeight: 100,
    getComputedStyle: menu => ({ opacity: opacity(menu) }),
    addEventListener(type, callback) {
      const list = winListeners.get(type) ?? [];
      list.push(callback);
      winListeners.set(type, list);
    },
    dispatchEvent(event) {
      windowEvents.push(event);
      (winListeners.get(event.type) ?? []).slice().forEach(callback => callback(event));
      return !event.defaultPrevented;
    },
    __DSHM_BRIDGES__: {
      openProjectAbout() { aboutCalls++; },
      openWebActionMenu(id, x, y, category, rows, above) {
        calls.push({ id, x, y, category, rows, above, opacity: opacity(menus.at(-1)) });
        if (options.closeOnFocus) { closeMenu(); }
        return options.accept ?? true;
      }
    }
  };
  window.top = window;
  runInNewContext(script + '\n' + accountScript, {
    window, document, Element, Event, KeyboardEvent, CustomEvent,
    location: { origin: 'http://127.0.0.1:3120' },
    requestAnimationFrame: fn => frames.push(fn)
  });
  return {
    calls, selections, opacity, about,
    get aboutCalls() { return aboutCalls; },
    isHidden(menu) {
      const covered = 'data-dshm-native-menu-source';
      return menu.hasAttribute(covered) &&
        style.textContent.includes('[role="menu"][' + covered + '] { visibility: hidden !important; }');
    },
    get menu() { return menus.at(-1); },
    get focused() { return focusRestored; },
    get activeElement() { return document.activeElement; },
    get trigger() { return trigger; },
    get other() { return other; },
    get id() { return calls.at(-1)?.id; },
    get windowEvents() { return windowEvents; },
    get documentEvents() { return documentEvents; },
    setActive(element) { document.activeElement = element; },
    addUnrelated() {
      const unrelated = newMenu();
      unrelated.unrelated = true;
      menus.push(unrelated);
      return unrelated;
    },
    open() { fireDocument('click', { isTrusted: true, target: trigger }); trigger.click(); },
    pointerdown() { fireDocument('pointerdown', { isTrusted: true, target: other }); },
    keydown() { fireDocument('keydown', { isTrusted: true, target: other, key: 'Escape' }); },
    draw() {
      let rounds = 0;
      while (frames.length) {
        assert.ok(rounds++ < 32, 'requestAnimationFrame did not settle');
        frames.splice(0).forEach(callback => callback());
      }
    },
    finish(action, id = calls.at(-1)?.id) { window.__DSHM_ACTION_MENU__.finish(id, action); }
  };
}

function verify(template) {
  const script = runInNewContext(template);
  const account = fixture(script);
  const unrelated = account.addUnrelated();
  account.open();
  const accountSource = account.menu;
  assert.equal(account.opacity(accountSource), '0', 'Web menu was visible before the first frame');
  assert.equal(account.opacity(unrelated), '1');
  account.draw();
  assert.deepEqual(account.calls[0], {
    id: 1, x: 0.2, y: 0.5, category: 'account', rows: '0Settings\n1Feedback\n0Account', above: true, opacity: '0'
  });
  assert.equal(account.opacity(accountSource), '0', 'Web menu became visible after native acceptance');
  assert.equal(account.isHidden(accountSource), true, 'Web menu remains visible to accessibility');
  account.finish(0);
  assert.deepEqual(account.selections, [{ index: 0, opacity: '0' }]);

  const context = fixture(script, { category: 'context', closeOnFocus: true });
  context.open();
  assert.equal(context.opacity(context.menu), '0');
  context.draw();
  assert.equal(context.calls[0].category, 'context');
  assert.equal(context.calls[0].y, 0.6);
  assert.equal(context.calls[0].above, false);
  context.finish(2);
  assert.equal(context.opacity(context.menu), '0');
  context.draw();
  assert.deepEqual(context.selections, [{ index: 2, opacity: '0' }]);

  for (const [category, above] of [['sidebar', false], ['navigation', false], ['action', true]]) {
    const menu = fixture(script, { category, above: category !== 'navigation', checked: true });
    menu.open();
    assert.equal(menu.opacity(menu.menu), '0');
    menu.draw();
    assert.deepEqual(menu.calls[0], {
      id: 1, x: 0.2, y: above ? 0.5 : 0.6, category, rows: '0Settings\n1Feedback\n2Account', above, opacity: '0'
    });
    menu.finish(2);
    assert.deepEqual(menu.selections, [{ index: 2, opacity: '0' }]);
  }

  const cancel = fixture(script);
  cancel.open();
  cancel.draw();
  cancel.finish(-1);
  assert.equal(cancel.focused, false, 'programmatic close must not focus the trigger');
  assert.equal(cancel.menu, undefined);
  assert.equal(cancel.selections.length, 0);

  assert.equal(account.about.length, 0, 'native account menu must not duplicate About');
  for (const options of [{ accept: false }, { unsupported: true }, { category: 'action', accept: false }, {}]) {
    const fallback = fixture(script, options);
    fallback.open();
    assert.equal(fallback.opacity(fallback.menu), '0');
    fallback.draw();
    if (!Object.keys(options).length) { fallback.finish(-2); }
    assert.equal(fallback.opacity(fallback.menu), '1', 'the Web fallback did not reappear');
    if (options.unsupported) { assert.equal(fallback.calls.length, 0); }
    if (options.unsupported || options.category === 'action') {
      assert.equal(fallback.about.length, 0);
    } else {
      assert.equal(fallback.about.length, 1);
      fallback.about[0].click({ stopPropagation() {} });
      assert.equal(fallback.aboutCalls, 1);
      assert.equal(fallback.selections.length, 0);
      assert.equal(fallback.menu, undefined);
    }
  }
}

function verifyReturn(template) {
  const script = runInNewContext(template);

  // Genuine Escape: the modality signal is window-only and pre-cancelled;
  // focus lands on the exact trigger only after the queued frames settle.
  const escape = fixture(script);
  escape.open();
  escape.draw();
  escape.finish(-3);
  assert.equal(escape.focused, false, 'Escape focus must wait for queued frames');
  escape.draw();
  assert.equal(escape.focused, true, 'Escape must restore focus to the exact trigger');
  assert.equal(escape.activeElement, escape.trigger);
  const signals = escape.windowEvents.filter(event => event.key === 'ArrowDown');
  assert.equal(signals.length, 1, 'the navigation modality signal must be sent once');
  assert.equal(signals[0].defaultPrevented, true, 'the modality signal must be pre-cancelled');
  assert.equal(escape.documentEvents.filter(event => event.key === 'ArrowDown').length, 0,
    'the modality signal must not reach the document');

  const backwardTab = fixture(script);
  backwardTab.open();
  backwardTab.draw();
  backwardTab.finish(-5);
  assert.equal(backwardTab.focused, false, 'Shift+Tab must wait for native teardown');
  backwardTab.draw();
  assert.equal(backwardTab.activeElement, backwardTab.trigger, 'Shift+Tab returns to the exact trigger');
  assert.equal(backwardTab.selections.length, 0, 'Shift+Tab must not choose the focused item');

  // Outside and programmatic close: zero trigger focus, existing focus preserved.
  for (const action of [-4, -1]) {
    const closed = fixture(script);
    closed.open();
    closed.draw();
    closed.setActive(closed.other);
    closed.finish(action);
    assert.equal(closed.focused, false, `action ${action} must not focus the trigger`);
    assert.equal(closed.activeElement, closed.other, `action ${action} must preserve outside focus`);
    assert.equal(closed.menu, undefined, `action ${action} must dismiss the source`);
  }

  // A different control already active keeps focus; Escape must not steal it.
  const held = fixture(script);
  held.setActive(held.other);
  held.open();
  held.draw();
  held.finish(-3);
  held.draw();
  assert.equal(held.focused, false, 'Escape must not steal a deliberately active control');
  assert.equal(held.activeElement, held.other);

  // Newer trusted pointer, keyboard or menu request supersedes pending focus.
  // Native disposal on a stale document generation is protected outside JS.
  for (const newer of ['pointerdown', 'keydown', 'menu']) {
    const superseded = fixture(script);
    superseded.open();
    superseded.draw();
    superseded.finish(-3);
    if (newer === 'menu') { superseded.open(); }
    else { superseded[newer](); }
    superseded.draw();
    assert.equal(superseded.focused, false, `${newer} must supersede pending Escape focus`);
  }

  // Stale request IDs are ignored; the live request still completes.
  const stale = fixture(script);
  stale.open();
  stale.draw();
  const id = stale.id;
  stale.finish(-3, id + 1);
  stale.draw();
  assert.equal(stale.focused, false, 'a stale request ID must not schedule focus');
  assert.notEqual(stale.menu, undefined, 'a stale request ID must not dismiss the menu');
  stale.finish(0, id);
  assert.deepEqual(stale.selections, [{ index: 0, opacity: '0' }]);
}

function verifyTouch(template) {
  class Element {
    attrs = new Map();
    setAttribute(key, value) { this.attrs.set(key, value); }
    removeAttribute(key) { this.attrs.delete(key); }
    closest() { return this; }
    matches() { return false; }
  }
  const root = new Element();
  const button = new Element();
  const listeners = new Map();
  const windowListeners = new Map();
  let sheet;
  const document = {
    documentElement: root,
    getElementById: () => null,
    createElement: () => ({}),
    head: { appendChild: style => { sheet = style.textContent; } },
    addEventListener: (type, fn) => { listeners.set(type, fn); }
  };
  const window = { addEventListener: (type, fn) => { windowListeners.set(type, fn); } };
  window.top = window;
  runInNewContext(runInNewContext(template), { window, document, Element, location: { origin: 'http://127.0.0.1:3120' } });
  assert.match(sheet, /:where\(button,[^{}]*\) \{ -webkit-user-select: none; user-select: none; \}/);
  assert.match(sheet, /\[data-dshm-touch\][^{}]+:focus \{ outline: none/);
  assert.match(sheet, /\[data-dshm-touch-pressed\][^{}]* \{ background-image: linear-gradient/);
  const event = { pointerType: 'touch', isPrimary: true, pointerId: 3, target: button };
  listeners.get('pointerdown')(event);
  assert.equal(button.attrs.has('data-dshm-touch-pressed'), true);
  listeners.get('pointerup')({ pointerId: 4 });
  assert.equal(button.attrs.has('data-dshm-touch-pressed'), true);
  listeners.get('pointercancel')?.(event);
  windowListeners.get('blur')?.();
  window.__DSHM_FINISH_TOUCH__(0);
  assert.equal(button.attrs.has('data-dshm-touch-pressed'), true);
  window.__DSHM_FINISH_TOUCH__(Date.now());
  assert.equal(button.attrs.has('data-dshm-touch-pressed'), false);
  listeners.get('pointerdown')(event);
  listeners.get('pointerup')(event);
  assert.equal(button.attrs.has('data-dshm-touch-pressed'), false);
  listeners.get('pointerdown')(event);
  document.hidden = true;
  listeners.get('visibilitychange')();
  assert.equal(button.attrs.has('data-dshm-touch-pressed'), false);
  assert.equal(root.attrs.has('data-dshm-touch'), true);
  listeners.get('keydown')();
  assert.equal(root.attrs.has('data-dshm-touch'), false);
}

verify(literal);
verifyReturn(literal);
verifyTouch(touchLiteral);
if (process.argv.includes('--self-test')) {
  for (const [index, mutation] of [
    literal.replace('    startCapture(entry);\n    whenOpen(entry, function (menu)', '    whenOpen(entry, function (menu)'),
    literal.replace('        cover(menu);', ''),
    literal.replace('        revealAccountAbout(entry, menu);', ''),
    literal.replace('visibility: hidden !important;', ''),
    literal.replace('        menu.node.removeAttribute(covered);', ''),
    literal.replace('      modalitySignal();\n      requestAnimationFrame(function () {', '      requestAnimationFrame(function () {'),
    literal.replace('        scheduleReturn(entry, menu);', '        focusTrigger(entry);'),
    literal.replace('    if (event.isTrusted) {\n      interaction += 1;', '    if (false) {\n      interaction += 1;'),
    literal.replace('!deliberateFocus(document.activeElement, entry, menu)', 'true'),
    literal.replace('      if (!entry || entry.id !== id || !entry.menu) { return; }', '      if (!entry || !entry.menu) { return; }'),
    literal.replace('      if (action === -4 || action === -1) {', '      if (false) {')
  ].entries()) {
    assert.notEqual(mutation, literal);
    assert.throws(() => { verify(mutation); verifyReturn(mutation); }, assert.AssertionError, `mutation ${index} escaped`);
  }
}
console.log('PASS Web action menu capture, masking, replay, Escape/outside/programmatic focus and fallback');
