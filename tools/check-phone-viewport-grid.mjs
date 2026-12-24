import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext, Script } from 'node:vm';

const MODULES = ['phone', 'entry', 'tablet'];
const sources = new Map(MODULES.map(m => [m,
  readFileSync(new URL(`../${m}/src/main/ets/pages/WebApp.ets`, import.meta.url), 'utf8')]));
const source = sources.get('phone');
const mark = 'const VIEWPORT_RECONCILE_SCRIPT: string = `';
const templates = [
  '',
  '0px minmax(0px, 1fr) minmax(0px, 0px)',
  '56px minmax(0px, 1fr) minmax(0px, 0px)',
  '280px minmax(0px, 1fr) minmax(0px, 0px)',
  '280px minmax(400px, 1fr) minmax(0px, 320px)',
  '56px minmax(400px, 1fr) minmax(0px, 420px)',
];
const specs = [
  { name: 'drawer-closed', drawer: true },
  { name: 'drawer-open', drawer: true, expanded: true },
  { name: 'drawer-stale', drawer: true, frameWidth: 313.5 },
  { name: 'drawer-boundary', drawer: true, rootWidth: 767 },
  { name: 'non-drawer-boundary', rootWidth: 768 },
  { name: 'non-drawer-collapsed', rootWidth: 900 },
  { name: 'non-drawer-expanded', rootWidth: 1200, expanded: true },
  { name: 'root-window-disagree', windowWidth: 681, frameWidth: 681 },
  { name: 'zero-root-fallback', rootWidth: 0 },
  { name: 'fractional-root', rootWidth: 390.4 },
  { name: 'missing-frame', noFrame: true },
  { name: 'missing-body-visual', noBody: true, noVisual: true },
  { name: 'non-handheld', off: true, rootWidth: 1200 },
  { name: 'non-handheld-missing-frame', off: true, noFrame: true },
  { name: 'missing-root', noRoot: true },
];

function extract(src) {
  const at = src.indexOf(mark);
  assert.ok(at >= 0, 'missing viewport template');
  const from = at + mark.length;
  const end = src.indexOf('`', from);
  assert.ok(end > from && src[end + 1] === ';', 'unclosed viewport template');
  return runInNewContext('`' + src.slice(from, end) + '`', {}, { timeout: 1000 });
}

function behavior(code, spec, template) {
  const writes = [];
  const events = [];
  const style = (name, initial = {}) => new Proxy(initial, {
    set(target, key, value) {
      writes.push([name, key, value]);
      target[key] = value;
      return true;
    },
    deleteProperty(target, key) {
      writes.push([name, key, 'DELETE']);
      return Reflect.deleteProperty(target, key);
    },
    defineProperty(target, key, descriptor) {
      writes.push([name, key, descriptor.value]);
      return Reflect.defineProperty(target, key, descriptor);
    },
  });
  const rootWidth = spec.rootWidth ?? 390;
  const windowWidth = spec.windowWidth ?? 390;
  const root = { clientWidth: rootWidth, clientHeight: 844, style: style('root'),
    getAttribute: key => key === 'class' ? (spec.off ? 'dshm-desktop' : 'dshm-handheld dshm-compact') : null };
  const body = { style: style('body') };
  const frame = { style: style('frame', { gridTemplateColumns: template }),
    hasAttribute: key => key === 'data-sidebar-drawer' ? !!spec.drawer
      : key === 'data-sidebar-collapsed' ? !spec.expanded : false,
    getAttribute: key => frame.hasAttribute(key) ? '' : null,
    getBoundingClientRect: () => ({ width: frame.style.width === '100%'
      ? rootWidth || windowWidth : spec.frameWidth ?? rootWidth }) };
  const document = { documentElement: spec.noRoot ? null : root, body: spec.noBody ? null : body,
    querySelector: selector => {
      assert.equal(selector, '.dshm-frame');
      return spec.noFrame ? null : frame;
    } };
  const dispatch = target => event => events.push([target, event.type, frame.style.gridTemplateColumns]);
  const window = { innerWidth: windowWidth, innerHeight: 844, dispatchEvent: dispatch('window'),
    visualViewport: spec.noVisual ? undefined : { dispatchEvent: dispatch('visualViewport') } };
  const expectedWrites = spec.off || spec.noRoot ? [] : [
    ['root', 'width', '100%'], ['root', 'maxWidth', '100%'],
    ...spec.noBody ? [] : [['body', 'width', '100%'], ['body', 'maxWidth', '100%'], ['body', 'overflowX', 'hidden']],
    ...spec.noFrame ? [] : [['frame', 'width', '100%'], ['frame', 'maxWidth', '100%'], ['frame', 'minWidth', '0']],
  ];
  const expectedEvents = spec.off || spec.noRoot ? [] : [
    ['window', 'resize', template], ...spec.noVisual ? [] : [['visualViewport', 'resize', template]],
  ];
  for (let pass = 0; pass < 2; pass++) {
    writes.length = 0;
    events.length = 0;
    const before = spec.noFrame ? -1 : Math.round(frame.getBoundingClientRect().width);
    const result = runInNewContext(code, { document, window, Event }, { timeout: 1000 });
    assert.equal(frame.style.gridTemplateColumns, template, 'official grid template changed');
    assert.deepEqual(writes, expectedWrites, 'unexpected style writes or missing width reconciliation');
    assert.deepEqual(events, expectedEvents, 'resize targets, order or grid snapshot changed');
    const after = spec.noFrame ? -1 : Math.round(rootWidth || windowWidth);
    assert.equal(result, spec.off || spec.noRoot ? 'off'
      : `vw=${Math.round(rootWidth || windowWidth)} vh=844 frame=${before}->${after}`, 'viewport result changed');
  }
}

export function judge(src) {
  const problems = [];
  let code;
  try { code = extract(src); new Script(code); }
  catch (error) { return [`extract/cook: ${error.message}`]; }
  for (const spec of specs) {
    for (const template of templates) {
      try { behavior(code, spec, template); }
      catch (error) { problems.push(`${spec.name} [${template}]: ${error.message}`); }
    }
  }
  return problems;
}

// The tablet product uses entry's ArkTS callbacks. Replay them independently of the DOM shim.
function tabletGeometry(src, strip) {
  const methods = ['onWebAreaChanged', 'updateOrientationFromWindow', 'scheduleViewportReconcile', 'runViewportReconcile']
    .map(name => {
      const start = src.indexOf('  private ' + name + '(');
      assert.ok(start >= 0, name);
      return src.slice(start, src.indexOf('\n  }', start) + 4);
    }).join('\n');
  const timers = new Map(), calls = [];
  let now = 0, serial = 0;
  const Page = runInNewContext(strip('(class Page { ' + methods + ' })'), {
    VIEWPORT_RECONCILE_SCRIPT: 'resize',
    setTimeout(fn, delay) { timers.set(++serial, () => { now += delay; fn(); }); return serial; },
    clearTimeout(id) { timers.delete(id); }
  });
  const page = Object.assign(new Page(), {
    handheld: true, keyboardVisible: false, webReady: false, landscape: false,
    viewportReconcileTimer: -1, writeDecorTopDiag() {}, syncTitleInset() {},
    controller: { runJavaScript(code) { assert.equal(code, 'resize'); calls.push(now); } }
  });
  const windowSize = (width, height) => page.updateOrientationFromWindow({
    getWindowProperties: () => ({ windowRect: { width, height } })
  });
  const area = (width, height) => page.onWebAreaChanged({ width, height });
  const fire = () => {
    assert.equal(timers.size, 1);
    const [id, callback] = timers.entries().next().value;
    timers.delete(id);
    callback();
  };
  windowSize(2400, 1600);
  assert.equal(page.landscape, true);
  windowSize(0, 100);
  assert.equal(page.landscape, true);
  area(1200, 800);
  assert.equal(calls.length, 0);
  page.webReady = true;
  windowSize(900, 1600);
  assert.equal(page.landscape, false);
  area(450, 800);
  area(450, 800);
  fire();
  fire();
  assert.deepEqual(calls, [0, 120, 240]);
  assert.equal(timers.size, 0);
  area(900, 600);
  area(920, 600);
  assert.equal(page.landscape, true);
  assert.equal(timers.size, 1);
  page.keyboardVisible = true;
  fire();
  area(415, 480);
  assert.equal(page.landscape, true);
  assert.equal(timers.size, 0);
  page.keyboardVisible = false;
  page.handheld = false;
  area(950, 620);
  assert.deepEqual(calls, [0, 120, 240, 240, 240]);
}

function selfTest(src, label) {
  const anchor = "frame.style.minWidth = '0';";
  const mutations = [
    ['restore-clear', anchor, anchor + "\nif (frame.style.gridTemplateColumns) { frame.style.gridTemplateColumns = ''; }"],
    ['write-zero-columns', anchor, anchor + "\nframe.style.gridTemplateColumns = '0px minmax(0,1fr) 0px';"],
    ['remove-handheld-gate', "if (cls.indexOf('dshm-handheld') < 0) { return 'off'; }", ''],
    ['same-value-grid-write', anchor, anchor + '\nframe.style.gridTemplateColumns = frame.style.gridTemplateColumns;'],
    ['remove-width-reconcile', "frame.style.width = '100%';", ''],
    ['remove-window-resize', "window.dispatchEvent(new Event('resize'));", ''],
    ['remove-visual-resize', "window.visualViewport.dispatchEvent(new Event('resize'));", ''],
  ];
  for (const [name, before, after] of mutations) {
    assert.equal(src.split(before).length, 2, `mutation anchor must be unique: ${name}`);
    const mutant = src.replace(before, after);
    new Script(extract(mutant));
    const problems = judge(mutant);
    assert.ok(problems.length > 0, `negative control escaped: ${name}`);
    console.log(`PASS self-test ${label} ${name}: rejected (${problems.length} cases)`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { stripTypeScriptTypes } = await import('node:module');
  const entry = sources.get('entry').replaceAll('\r\n', '\n');
  tabletGeometry(entry, stripTypeScriptTypes);
  if (process.argv.includes('--self-test')) {
    for (const [before, after] of [
      ['this.viewportReconcileAttempts < 3', 'this.viewportReconcileAttempts < 2'],
      ['clearTimeout(this.viewportReconcileTimer);', ''],
      ['width <= 0 || height <= 0', 'false']
    ]) {
      assert.throws(() => tabletGeometry(entry.replaceAll(before, after), stripTypeScriptTypes),
        { code: 'ERR_ASSERTION' }, before);
    }
  }
  console.log('PASS tablet entry window geometry and resize scheduling (mock window and clock)');
  let failed = false;
  for (const m of MODULES) {
    const problems = judge(sources.get(m));
    for (const problem of problems) { console.error(`FAIL ${m}: ${problem}`); failed = true; }
    if (!problems.length) console.log(`PASS ${m} viewport grid: ${specs.length * templates.length} cases, two passes each (mock DOM only)`);
  }
  if (process.argv.includes('--self-test')) for (const m of MODULES) selfTest(sources.get(m), m);
  if (failed) process.exitCode = 1;
}
