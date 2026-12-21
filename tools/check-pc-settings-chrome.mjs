import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('entry/src/main/ets/pages/WebApp.ets', 'utf8');
function check(text) {
  assert(!/webModal|syncModal|modalVisible|MODAL_SEL/.test(text));
  assert(!text.includes('this.TopBar()'));
  assert.match(text, /titleButtonInset.*this\.usesWebTitle\(\)/);
  assert(text.includes('{ script: WEB_TITLE_SURFACE_JS,'));
  assert(text.includes('this.trackTitleDrag(event)'));
  assert(text.includes('this.beginWindowDrag()'));
  assert(text.includes('this.decorWin.setDecorButtonStyle('));
  const start = text.indexOf('  function findDialogs() {');
  const end = text.indexOf('  function findMenus()', start);
  assert(start >= 0 && end > start);
  for (const desktop of [false, true]) {
    const selector = '[data-shortcut-modal="settings"]';
    const settings = { role: true, modal: true, closest: value => value === selector ? settings : null };
    const nested = { role: false, modal: true, closest: value => value === selector ? settings : null };
    const floating = { role: false, modal: true, closest: () => null };
    const drawer = { ...floating, closest: value => value === '[data-shortcut-modal="sidebar"]' ? drawer : null };
    const other = { role: true, modal: false, closest: () => null };
    const document = { documentElement: { classList: { contains: value => desktop && value === 'dshm-desktop' } },
      querySelectorAll: value => [settings, nested, drawer, floating, other].filter(node =>
        (value.includes('[role="dialog"]') && node.role)
        || (value.includes('[aria-modal="true"]') && node.modal)) };
    const find = vm.runInNewContext(text.slice(start, end) + '\nfindDialogs', { document });
    /* 2026-11-17：设置面板排除扩到全形态（原 11-14 只排 PC 桌面标记）——
       两种形态下设置面板及其内部 dialog 都不打标；非设置弹层（floating/other）照常打标。 */
    assert.deepEqual(Array.from(find()), [floating, other]);
  }
}
check(source);
check(readFileSync('tablet/src/main/ets/pages/WebApp.ets', 'utf8'));
const tabletAbility = readFileSync('tablet/src/main/ets/entryability/EntryAbility.ets', 'utf8');
assert(!tabletAbility.includes('win.setWindowDecorVisible(true)'),
  'tablet PC mode must not restore the desktop system titlebar');
assert(tabletAbility.includes('win.setWindowDecorVisible(false)') && tabletAbility.includes("'hide-pc'"),
  'tablet PC mode hides system titlebar decoration');
assert(/if \(restore\) \{[\s\S]*?win\.setWindowDecorVisible\(false\)[\s\S]*?win\.setWindowTitleButtonVisible\(true, true, true\)/.test(tabletAbility),
  'tablet free/PC window refresh keeps decor hidden and three buttons visible');
assert(/const decorPresent: boolean = decorPresentOf\([\s\S]*?this\.publishDecorKeysVisible\(decorPresent\);/.test(tabletAbility),
  'tablet free/PC window refresh republishes three-key avoidance state');
assert(/this\.freeWindowStatus === window\.WindowStatusType\.FLOATING\s*\|\| \(this\.freeWindowMode === true && this\.freeWindowStatus === window\.WindowStatusType\.MAXIMIZE\)/.test(tabletAbility)
  && /decorPresentOf\([\s\S]*?keysOverlay\);/.test(tabletAbility),
  'tablet maximized free window keeps three-key avoidance (no overlap with right sidebar button)');
console.log('PASS tablet PC mode hides system titlebar decoration while keeping window buttons and immersive inset');
console.log('PASS settings panel keeps official colors on all form factors; no native modal tint; non-settings dialogs still glassed; ArkWeb extends to the top edge');
if (process.argv.includes('--self-test')) {
  const mutants = [
    text => text + '\nwebModal',
    text => text.replace("nodes[i].closest('[data-shortcut-modal=\"settings\"]') !== null", 'false'),
    text => text.replace("nodes[i].closest('[data-shortcut-modal=\"settings\"]') !== null", 'true'),
    text => text + 'this.TopBar()',
    text => text.replace('this.trackTitleDrag(event)', ''),
    text => text.replace("nodes[i].closest('[data-shortcut-modal=\"settings\"]')", "nodes[i].closest('[data-shortcut-modal=\"wrong\"]')"),
    text => text.replace("querySelectorAll('[role=\"dialog\"], [aria-modal=\"true\"]')", "querySelectorAll('[role=\"dialog\"]')"),
    text => text.replace("if (nodes[i].closest('[data-shortcut-modal=\"settings\"]')", 'if (true')
  ];
  for (const mutate of mutants) {
    const changed = mutate(source);
    assert.notEqual(changed, source);
    assert.throws(() => check(changed));
  }
  console.log(`PASS ${mutants.length} regression mutations rejected`);
}

// Run the actual document-start shim. A click can only arm the native drag handler
// for trusted primary input on a non-interactive part of the title strip.
const shim = readFileSync('platform/src/main/ets/window/WebTitleSurface.ets', 'utf8').split('`')[1];
const listeners = {};
const vars = new Map();
let armed = 0;
let inset = 152;
const root = {
  style: { setProperty: (key, value) => vars.set(key, value) },
  setAttribute: key => vars.set(key, true),
  removeAttribute: key => vars.delete(key)
};
const listen = (event, handler) => { listeners[event] = handler; };
class Element {
  constructor(kind) { this.kind = kind; }
  closest(selectors) { return selectors.split(',').includes(this.kind); }
}
const win = { addEventListener: listen };
win.top = win;
const style = {};
const context = {
  window: win, location: {hostname: '127.0.0.1'}, innerWidth: 1200, Element,
  getComputedStyle: node => ({ cursor: node.cursor || 'auto' }),
  document: { documentElement: root, head: { appendChild: el => { el.isConnected = true; } },
    addEventListener: listen, createElement: () => style },
  __DSHM_BRIDGES__: { titleButtonInset: () => inset, platformViewWidth: () => 800,
    allowTitleDrag: () => { armed++; } }
};
vm.runInNewContext(shim, context);
assert.equal(vars.get('--dshm-decor-height'), '57px');
assert.equal(vars.get('--dshm-decor-right'), '228px');
assert.match(style.textContent, /data-conversation-header-leading/);
assert.match(style.textContent, /data-rightbar-col/);
const sidebarFill = 'background:var(--dsw-specific-sidebar-fill);';
assert(style.textContent.includes(sidebarFill));
assert.doesNotMatch(style.textContent.replace(sidebarFill, ''), /background|opacity|pointer-events/);
const press = { isTrusted: true, isPrimary: true, button: 0, clientY: 25, target: new Element('div') };
listeners.pointerdown(press);
for (const key of ['button', 'a', 'input', '[role="tab"]', '[role="dialog"]', '[data-window-drag-exclude]']) {
  listeners.pointerdown({ ...press, target: new Element(key) });
}
for (const bad of [{ isTrusted: false }, { isPrimary: false }, { button: 2 }, { clientY: 57 }]) {
  listeners.pointerdown({ ...press, ...bad });
}
assert.equal(armed, 1);
inset = 0;
listeners.resize();
assert(!vars.has('data-dshm-decor'));
listeners.pointerdown(press);
assert.equal(armed, 1);
console.log('PASS title drag exclusions and native button spacing at non-unit Web scale');

// Edge 的硬件分类始终是 desktop，窗口全屏时没有三键。
const tablet = readFileSync('tablet/src/main/ets/pages/WebApp.ets', 'utf8');
const status = { FULL_SCREEN: 1, MAXIMIZE: 2, FLOATING: 4, SPLIT_SCREEN: 5 };
const policy = tablet.match(/private usesWebTitle\(\): boolean \{([\s\S]*?)\n  \}/)[1];
const usesTitle = vm.runInNewContext('(function(){' + policy + '})', { window: { WindowStatusType: status } });
const edge = { desktopForced: true, shouldShowTopBar: () => true, decorKeysVisible: false };
for (const [mode, free, expected] of [[1, false, false], [1, true, false], [2, true, true],
  [2, false, false], [4, true, true], [5, false, false]]) {
  edge.decorWin = { getWindowStatus: () => mode, isInFreeWindowMode: () => free };
  assert.equal(usesTitle.call(edge), expected);
}
root.toggleAttribute = (key, show) => show ? vars.set(key, true) : vars.delete(key);
let safe = '42,30';
context.__DSHM_BRIDGES__.tabletSafeArea = () => safe;
listeners['dshm-decor-change']();
assert.equal(vars.get('--dshm-safe-top'), '63px');
assert.equal(vars.get('--dshm-safe-bottom'), '45px');
assert(vars.has('data-dshm-safe'));
assert(!vars.has('data-dshm-decor'));
safe = '42,0';
listeners['dshm-decor-change']();
assert.equal(vars.get('--dshm-safe-bottom'), '0px');
inset = 152;
listeners.resize();
assert(!vars.has('data-dshm-safe'));
assert(vars.has('data-dshm-decor'));
assert(style.textContent.includes('margin-block:calc(0px - var(--dshm-safe-top))'));
console.log('PASS tablet/desktop mode, status bar, keyboard and navigation indicator');

const onStatus = vm.runInNewContext('(function(status){' +
  tablet.match(/private onTitleStatusChanged = .*?=> \{([\s\S]*?)\n  \};/)[1] + '})',
  { window: { WindowStatusType: status } });
const insetFor = vm.runInNewContext('(function(){' +
  tablet.match(/private decorTopInsetNow\(\): number \{([\s\S]*?)\n  \}/)[1] + '})',
  { TOP_BAR_HEIGHT: 38, decorTopInsetVp: () => 0 });
Object.assign(edge, { topInsetArmed: true, applyTopInset() {}, readTopAvoidPx() {}, applyBottomAvoid() {}, syncTitleInset() {} });
for (const [mode, free, top, title] of [[1,false,0,false], [4,false,38,false], [5,false,0,false],
  [4,true,0,true], [2,true,0,true], [1,false,0,false]]) {
  edge.decorWin = { getWindowStatus: () => mode, isInFreeWindowMode: () => free };
  onStatus.call(edge, mode);
  assert.equal(insetFor.call(edge), top);
  assert.equal(usesTitle.call(edge), title);
}
console.log('PASS tablet floating, split, PC and fullscreen transitions');
assert.match(style.textContent, /:has\(\[data-session-panel-reserve\]\):not\(:has\(\[data-session-panel\]\)\)\s*\{\s*--dsh-chat-end-reserve:0px/);
