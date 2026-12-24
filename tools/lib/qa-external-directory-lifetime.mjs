import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

function methodEnd(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close < 0) return -1;
      i = close + 1;
    } else if (ch === '\'' || ch === '"' || ch === '`') {
      for (i++; i < source.length && source[i] !== ch; i++) if (source[i] === '\\') i++;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}' && --depth === 0) {
      return i + 1;
    }
  }
  return -1;
}

function compile(source) {
  const a = source.indexOf('export struct DesktopExternalDirectory {');
  const tail = source.indexOf('\n}', a);
  assert.ok(a >= 0 && tail > a, 'DesktopExternalDirectory struct');
  const build = /\n  build\(\)[^\n]*\{/.exec(source);
  assert.ok(build && build.index > a && build.index < tail, 'DesktopExternalDirectory build');
  const open = source.indexOf('{', build.index);
  const close = methodEnd(source, open);
  assert.ok(close > open && close <= tail, 'DesktopExternalDirectory build end');
  const body = (source.slice(source.indexOf('\n', a) + 1, build.index) + source.slice(close, tail)).trimEnd();
  const decls = (source.match(/^const [^\n;]+;/gm) || []).join('\n');
  const code = (decls + '\nclass DesktopExternalDirectory {\n' + body + '\n}\nDesktopExternalDirectory')
    .replace(/@(?:State|Prop|Watch\([^)]*\))[ \t]*/g, '');
  return stripTypeScriptTypes(code);
}

function harness(source) {
  const h = { timers: new Map(), seq: 0, calls: [], stops: 0, focus: [], closed: [], loads: [], launch: '' };
  class Page {
    runJavaScript() { return new Promise((resolve, reject) => h.calls.push({ resolve, reject })); }
    stop() { h.stops++; }
    loadUrl(...args) { h.loads.push(args); }
  }
  const ctx = {
    webview: { WebviewController: Page }, AppStorage: { get: () => h.launch },
    externalDirectoryOrigin: value => /^https:\/\/[a-z0-9.-]+$/.test(value) ? value : '',
    externalDirectoryScript: () => '',
    setTimeout: (fn, ms) => { const id = ++h.seq; h.timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => { h.timers.delete(id); },
    KeyType: { Down: 1 }, KeyCode: { KEYCODE_TAB: 2054 }
  };
  const p = new (runInNewContext(compile(source), ctx))();
  p.getUIContext = () => ({ getFocusController: () => ({ requestFocus: id => h.focus.push(id) }) });
  h.p = p;
  h.start = (origin, visit) => {
    p.origin = origin; p.visit = visit;
    p.current = value => value === visit;
    p.close = value => h.closed.push(value);
    h.launch = origin + '/?token=t';
    p.aboutToAppear();
  };
  h.timer = ms => [...h.timers.values()].find(entry => entry.ms === ms);
  h.fire = ms => {
    const found = [...h.timers.entries()].find(([, entry]) => entry.ms === ms);
    assert.ok(found, 'missing timer ' + ms);
    h.timers.delete(found[0]);
    found[1].fn();
  };
  return h;
}

async function verify(source) {
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const originA = 'https://a.invalid', originB = 'https://b.invalid';
  {
    const h = harness(source);
    h.start(originA, 1);
    const timeout = h.timer(20000), focus = h.timer(30);
    assert.ok(timeout && focus, 'lifecycle timers');
    h.p.stop();
    assert.equal(h.timers.size, 0, 'stop must clear focus and timeout timers');
    h.start(originB, 2);
    const stops = h.stops;
    focus.fn();
    assert.equal(h.focus.length, 0, 'stale focus must not steal focus from next round');
    timeout.fn();
    assert.equal(h.p.failed, false, 'stale timeout must not fail next round');
    assert.equal(h.stops, stops, 'stale timeout must not stop next round');
    h.fire(30);
    assert.deepEqual(h.focus, ['desktopExternalDirectoryClose']);
  }
  for (const state of ['closed', 'ready', 'pending', 'failed', 'reject']) {
    const h = harness(source);
    h.start(originA, 1);
    h.p.poll();
    const stale = h.calls[0];
    h.p.stop();
    h.start(originB, 2);
    h.p.poll();
    assert.equal(h.calls.length, 2, 'initial polls');
    const stops = h.stops;
    if (state === 'reject') stale.reject(new Error('stale')); else stale.resolve(state);
    await tick();
    assert.equal(h.closed.length, 0, state + ': stale promise closed next round');
    assert.equal(h.p.ready, false, state + ': stale promise set ready');
    assert.equal(h.p.failed, false, state + ': stale promise failed next round');
    assert.equal(h.stops, stops, state + ': stale promise stopped next round');
    assert.equal(h.calls.length, 2, state + ': stale promise restarted polling');
    assert.equal([...h.timers.values()].filter(entry => entry.ms === 120).length, 0, state + ': stale poll timer');
  }
  for (const [label, state, mutate] of [
    ['visit', 'closed', h => { h.p.visit = 2; h.p.current = value => value === 2; }],
    ['origin', 'ready', h => { h.p.origin = originB; }]
  ]) {
    const h = harness(source);
    h.start(originA, 1);
    h.p.poll();
    const stale = h.calls[0];
    mutate(h);
    const stops = h.stops;
    stale.resolve(state);
    await tick();
    assert.equal(h.closed.length, 0, label + ': stale promise closed next round');
    assert.equal(h.p.ready, false, label + ': stale promise set ready');
    assert.equal(h.p.failed, false, label + ': stale promise failed next round');
    assert.equal(h.stops, stops, label + ': stale promise stopped next round');
    assert.equal([...h.timers.values()].filter(entry => entry.ms === 120).length, 0, label + ': stale poll timer');
  }
  {
    const h = harness(source);
    h.start(originA, 1);
    const stops = h.stops;
    let writes = 0, ready = h.p.ready;
    Object.defineProperty(h.p, 'ready', { configurable: true, get: () => ready, set: value => { writes++; ready = value; } });
    h.p.poll();
    h.calls[0].resolve('ready');
    await tick();
    assert.equal(h.p.ready, true);
    assert.equal(writes, 1, 'first ready writes state');
    assert.equal([...h.timers.values()].filter(entry => entry.ms === 20000).length, 0, 'ready clears timeout');
    h.fire(120);
    h.calls[1].resolve('ready');
    await tick();
    assert.equal(writes, 1, 'duplicate ready must not rewrite state');
    h.fire(120);
    h.calls[2].resolve('closed');
    await tick();
    assert.deepEqual(h.closed, [1], 'closed still closes active round');
    assert.equal(h.stops, stops + 1);
  }
  {
    const h = harness(source);
    h.start(originA, 1);
    h.p.poll();
    h.calls[0].resolve('ready');
    await tick();
    assert.equal(h.p.ready, true, 'ready before invalidation');
    assert.ok(h.timer(120), 'ready schedules 120 poll timer');
    h.p.current = () => false;
    const stops = h.stops, calls = h.calls.length;
    h.fire(120);
    assert.equal(h.p.failed, true, 'current false must fail when ready timer fires');
    assert.equal(h.stops, stops + 1, 'current false must stop when ready timer fires');
    assert.equal(h.calls.length, calls, 'current false must not poll again');
    assert.equal(h.timers.size, 0, 'current false must clear all timers');
    assert.equal(h.closed.length, 0, 'current false must not close round');
  }
  {
    const h = harness(source);
    h.start(originA, 1);
    h.p.poll();
    h.p.current = () => false;
    const stops = h.stops;
    h.calls[0].resolve('pending');
    await tick();
    assert.equal(h.p.failed, true, 'current false must fail pending promise return');
    assert.equal(h.stops, stops + 1, 'current false must stop pending promise return');
    assert.equal(h.calls.length, 1, 'current false pending must not restart polling');
    assert.equal(h.timers.size, 0, 'current false pending must leave no timers');
    assert.equal(h.closed.length, 0, 'current false pending must not close round');
  }
  for (const [label, launch] of [
    ['empty launch', ''],
    ['missing launch', undefined],
    ['cross-origin launch', originB + '/?token=t'],
    ['empty token launch', originA + '/?token=']
  ]) {
    const h = harness(source);
    h.start(originA, 1);
    h.launch = launch;
    const stops = h.stops;
    h.p.load();
    assert.equal(h.loads.length, 0, label + ': must not loadUrl');
    assert.equal(h.p.failed, true, label + ': must fail');
    assert.equal(h.stops, stops + 1, label + ': must stop page');
    assert.equal(h.timers.size, 0, label + ': must clear timers');
  }
  {
    const h = harness(source);
    h.start(originA, 1);
    const launch = originA + '/?token=t';
    h.launch = launch;
    const stops = h.stops;
    h.p.load();
    assert.deepEqual(h.loads, [[launch]], 'same-origin launch loads once');
    assert.equal(h.p.failed, false, 'same-origin launch must not fail');
    assert.equal(h.stops, stops, 'same-origin launch must not stop');
  }
}

function swapMethod(source, method, replacement) {
  const at = source.search(new RegExp('^  (?:private )?' + method + '\\(', 'm'));
  assert.ok(at >= 0, method);
  const end = source.indexOf('\n  }', at);
  return source.slice(0, at) + replacement + source.slice(end + 4);
}

const OLD = `const EXTERNAL_DIRECTORY_CLOSE_ID: string = 'desktopExternalDirectoryClose';
export struct DesktopExternalDirectory {
  origin: string = ''; visit: number = 0; current: (visit: number) => boolean = (): boolean => false; close: (visit: number) => void = (): void => {}; private ready: boolean = false; private failed: boolean = false; private readonly page: webview.WebviewController = new webview.WebviewController();
  private timer: number = -1; private timeout: number = -1; private focusTimer: number = -1; private alive: boolean = false;
  private valid(): boolean { return this.alive && !this.failed && this.current(this.visit); }
  private stop(): void { this.alive = false; this.ready = false; clearTimeout(this.timer); clearTimeout(this.timeout); try { this.page.stop(); } catch (_) {} }
  aboutToAppear(): void { this.alive = true; this.timeout = setTimeout((): void => { this.fail(); }, 20000); this.focusTimer = setTimeout((): void => { this.focusTimer = -1; try { this.getUIContext().getFocusController().requestFocus(EXTERNAL_DIRECTORY_CLOSE_ID); } catch (_) {} }, 30); }
  private fail(): void { if (!this.alive) { return; } this.failed = true; this.stop(); }
  private poll(): void { if (!this.valid()) { this.fail(); return; } this.page.runJavaScript('check').then((state: string): void => { if (!this.valid()) { this.fail(); return; } if (state === 'closed') { this.stop(); this.close(this.visit); return; } if (state === 'ready') { this.ready = true; clearTimeout(this.timeout); } else if (state !== 'pending' || this.ready) { this.fail(); return; } this.timer = setTimeout((): void => { this.poll(); }, 120); }).catch((): void => { this.fail(); }); }
  build() {
  }
}`;

export async function checkExternalDirectoryLifetime(root, selfTest) {
  const source = readFileSync(join(root, 'entry/src/main/ets/desktop/DesktopExternalDirectory.ets'), 'utf8').replaceAll('\r\n', '\n');
  await verify(source);
  if (!selfTest) return;
  const oldStop = "  private stop(): void { this.alive = false; this.ready = false; clearTimeout(this.timer); clearTimeout(this.timeout); try { this.page.stop(); } catch (_) {} }";
  const oldAppear = "  aboutToAppear(): void { this.alive = true; this.timeout = setTimeout((): void => { this.fail(); }, 20000); this.focusTimer = setTimeout((): void => { this.focusTimer = -1; try { this.getUIContext().getFocusController().requestFocus(EXTERNAL_DIRECTORY_CLOSE_ID); } catch (_) {} }, 30); }";
  for (const mutant of [swapMethod(source, 'stop', oldStop), swapMethod(source, 'aboutToAppear', oldAppear), OLD]) {
    await assert.rejects(verify(mutant), 'old implementation must be rejected');
  }
}
