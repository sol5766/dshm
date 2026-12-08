import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const main = readFileSync(new URL('../hostcore/app/main.js', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../hostcore/app/python-bridge-async.cjs', import.meta.url), 'utf8');
const skill = readFileSync(new URL('../hostruntime/src/main/resources/resfile/ohos-skills/ohos-python.md', import.meta.url), 'utf8');
assert.ok(skill.includes('/dshm-python/status') && skill.includes('$DSHM_HOME/host-ready.json'));
const routes = new Map();
let lastRun;
const context = { URL, AbortController, pythonReady: () => true, PYTHON_PREFIX: '/test/python',
  stage() {}, diag() {}, readHostToken: () => 'test-token', startupWork: { discard() {} },
  pythonProbe: null, pythonStatus: { ready: false, bridge: false, initialized: false },
  pythonProcess: { async run(spec) { lastRun = spec; return { ok: true, rc: '0' }; } },
  ctx: { webServer: { register(route) { routes.set(route.path, route.handler); } } } };
const start = main.indexOf('async function pyBridgeRequest(');
const end = main.indexOf('\n}', main.indexOf('function registerPythonHttpBridge(')) + 2;
assert.ok(start > 0 && end > start);
vm.runInNewContext(main.slice(start, end) + '\nregisterPythonHttpBridge(ctx)', context);
assert.equal(routes.size, 3);
async function request(route, query) {
  const response = { once() {}, off() {}, writeHead(status) { this.status = status; },
    end(body) { this.body = JSON.parse(body); } };
  await routes.get('/dshm-python/' + route)({ method: 'GET', url: '?' + new URLSearchParams(query) }, response);
  return response;
}
for (const route of ['run-get', 'exec']) assert.equal((await request(route, {})).status, 401);
assert.equal((await request('status', {})).body.ready, false);
assert.equal((await request('run-get', { token: 'test-token', code: 'print(42)', workspace: '/work' })).status, 200);
assert.equal(lastRun.sessionRoot, '/work');
assert.equal(lastRun.timeoutMs, 120000);
assert.deepEqual(Array.from(lastRun.argv), ['-c', 'print(42)']);
await request('exec', { token: 'test-token', cwd: '/work/sub', argv: 'x.py\x1fa b', timeout: '999' });
assert.deepEqual(Array.from(lastRun.argv), ['x.py', 'a b']);
assert.equal(lastRun.timeoutMs, 300000);
assert.equal(lastRun.cwd, '/work/sub');
assert.doesNotMatch(main + helper, /DSHM_PY_INLINE|\.captureRun\(|require\(['"]\.\/python-worker/);
assert.doesNotMatch(helper, /worker_threads|process\.dlopen/);
console.log('Python route authentication, argv, workspace, deadlines and isolation checks passed');
