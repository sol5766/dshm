// Real Office GET handler, UI poller and startup scheduler. No device, files from
// the user, socket, or wall clock. Requests begin after route authentication.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../../hostcore/' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const app = read('app/dshm-office-content.cjs');
const client = read('plugins/dshm-office-system-preview/lib/client.js');
const bridge = client.slice(client.indexOf('function startOfficeViewBridge()'), client.indexOf('\n}', client.indexOf('function startOfficeViewBridge()')) + 2);
const poll = '/dshm-office/view?since=0';

function fixture(main, source, work) {
  // Share only the event queue with the test, so a real reveal needs no document.
  const state = { seq: 0, events: [] };
  const module = { exports: {} };
  vm.runInNewContext(source.replace('const viewState = { seq: 0, events: [] };', 'const viewState = fixtureState;'),
    { module, fixtureState: state, require: createRequire(import.meta.url), URL, Buffer });
  const officeContent = module.exports;
  let route, hook;
  officeContent.register({ webServer: { register(item) { if (item.path === '/dshm-office/view') route = item; } } },
    { run: () => assert.fail('unexpected Office action') });
  assert.equal(route.auth, 'required');
  const from = main.indexOf("server.on('request', (req, res) => {");
  const end = main.indexOf('/* 入站逐请求日志只用于取证', from);
  assert.ok(from >= 0 && end > from);
  vm.runInNewContext(main.slice(from, end) + '});', {
    officeContent, startupWork: work, server: { on: (_, fn) => { hook = fn; } }
  });
  async function request(url, { method = 'GET', headers, direct, status = direct ?? 200 } = {}) {
    const req = { method, url, socket: { remoteAddress: '127.0.0.1' },
      headers: { host: '127.0.0.1:8081', 'sec-fetch-site': 'same-origin', 'user-agent': 'ArkWeb', ...headers } };
    let finish;
    const res = {
      once(event, fn) { assert.equal(event, 'finish'); finish = fn; },
      writeHead(code) { this.statusCode = code; },
      end(body) { this.body = body; finish?.(); }
    };
    hook(req, res);
    if (direct) { res.writeHead(direct); res.end(); } else await route.handler(req, res);
    assert.equal(res.statusCode, status, url);
    return { quiet: officeContent.isQuietViewPoll(res), body: res.body && JSON.parse(res.body) };
  }
  return { state, request };
}

async function twoDocuments(main, scheduler) {
  let now = 0, exec = null, hits = 0;
  const timers = new Set();
  function at(time, fn) { const task = { time, fn }; timers.add(task); return task; }
  const work = scheduler.create({ setTimer: (fn, delay) => at(now + delay, fn), clearTimer: task => timers.delete(task) });
  const { request } = fixture(main, app, work);
  const results = [];
  function mount() {
    vm.runInNewContext(bridge + '\nstartOfficeViewBridge()', {
      document: { visibilityState: 'visible', addEventListener() {} }, window: {},
      setInterval(fn, ms) { const tick = () => { fn(); at(now + ms, tick); }; at(now + ms, tick); },
      fetch(url) {
        hits++;
        const result = request(url);
        results.push(result); // observe failures even when the production bridge catches them
        return result.then(({ body }) => ({ ok: true, json: async () => body }));
      }
    });
  }
  work.request('exec', () => { exec = now; });
  work.markReady();
  at(0, mount);
  at(600, mount);
  while (timers.size) {
    const task = [...timers].sort((a, b) => a.time - b.time)[0];
    if (task.time > 90000) break;
    now = task.time;
    timers.delete(task);
    task.fn();
    await new Promise(resolve => setImmediate(resolve));
  }
  work.stop();
  await Promise.all(results);
  assert.equal(hits, 151, 'two real 1200ms polls must stay active');
  assert.equal(exec, 1600, 'empty view polls starved startup work or initial user traffic was ignored');
}

async function controls(main, source) {
  let activities = 0;
  const { state, request } = fixture(main, source, { activity: () => { activities++; } });
  async function check(url, expected, options, quiet = false) {
    const before = activities;
    const result = await request(url, options);
    assert.equal(result.quiet, quiet, 'classification: ' + url);
    assert.equal(activities - before, expected, 'activity: ' + url);
    return result.body;
  }
  await check(poll, 0, {}, true);
  for (const suffix of ['', '?since=', '?since=current', '?since=00', '?since=%30', '?since=0&x=0',
    '?since=0&since=0', '?since=1']) await check('/dshm-office/view' + suffix, 1);
  await check(poll, 1, { headers: { 'sec-fetch-mode': 'navigate' } });
  await check(poll, 1, { headers: { 'sec-fetch-user': '?1' } });
  await check(poll, 0, { headers: { origin: 'https://other.invalid' }, status: 403 });
  await check(poll, 0, { method: 'POST', status: 405 });
  await check('/dshm-office/view?since=-1', 0, { status: 400 });
  await check('/dshm-office/view?since=9007199254740992', 0, { status: 400 });
  // A lookalike URL served by a different handler must not inherit the exemption.
  for (const url of [poll, '/dshm-office/view/?since=0', '/dshm-office/view-more?since=0', '/api/action']) {
    await check(url, 1, { direct: 200 });
  }
  await check(poll, 1, { method: 'POST', direct: 204 });
  await check(poll, 1, { direct: 302 });
  await check(poll, 0, { direct: 500 });
  await check(poll, 0, { direct: 401 });
  await check(poll, 0, { headers: { 'user-agent': '' }, direct: 200 });
  state.events.push({ seq: ++state.seq });
  assert.equal((await check(poll, 1)).events.length, 1);
  assert.equal((await check('/dshm-office/view?since=1', 0, {}, true)).events.length, 0);
}

export async function verifyOfficeViewIdle(main, scheduler, selfTest) {
  await twoDocuments(main, scheduler);
  await controls(main, app);
  if (selfTest) {
    const reverted = main.replace(' && !officeContent.isQuietViewPoll(res)', '');
    await assert.rejects(twoDocuments(reverted, scheduler), /starved startup work/);
    for (const needle of ['since === viewState.seq && ', "request.url === VIEW_ROUTE + '?since=' + since &&",
      "request.headers['sec-fetch-mode'] !== 'navigate' && ", " && !request.headers['sec-fetch-user']"]) {
      const broken = app.replace(needle, '');
      assert.notEqual(broken, app);
      await assert.rejects(controls(main, broken), /classification/);
    }
  }
  console.log('PASS Office startup: two active documents, 151 requests, first diagnostic at 1600ms, empty polls only');
}
