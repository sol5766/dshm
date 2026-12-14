import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { registerRemote } = require('../hostcore/app/dshm-remote.cjs');
const { create } = require('../hostcore/app/dshm-office-transfer.cjs');

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-office-route-'));
const phoneHome = path.join(base, 'phone-home');
const pcHome = path.join(base, 'pc-home');
const phoneRoot = path.join(base, 'phone-root');
const pcWorkspace = path.join(base, 'pc-workspace');
for (const dir of [phoneHome, pcHome, phoneRoot, pcWorkspace]) fs.mkdirSync(dir, { recursive: true });

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (check, label, timeout = 9000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await delay(30);
  }
  throw new Error(`timeout: ${label}`);
};

let pc;
let bridge;
let fakeTunnel;
try {
  pc = create({
    mode: 'host', home: pcHome, workspace: pcWorkspace, roots: [pcWorkspace],
    allowHostImport: true, hostName: '测试电脑', pollMs: 20, stabilityMs: 30,
  });
  await pc.ready;
  const routes = new Map();
  const ctx = { webServer: { register(route) { routes.set(route.path, route.handler); } } };
  bridge = registerRemote(ctx, {
    home: phoneHome,
    workspace: phoneRoot,
    roots: [phoneRoot],
    deviceForm: 'phone',
    deviceName: '测试手机',
    diag: () => {},
    load: async () => ({
      PhoneTunnel: {
        async pair() {
          fakeTunnel = {
            name: '测试电脑', closed: false,
            officeRequest: (payload) => pc.handleHostRequest('peer-route', JSON.parse(JSON.stringify(payload))),
            async startLocal() { return 'http://127.0.0.1:4321/__dshm_bootstrap/test'; },
            close() { this.closed = true; },
            resumeLocal() { return ''; },
          };
          return fakeTunnel;
        },
      },
    }),
  });

  async function request(url, body, overrides = {}) {
    const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req, {
      method: overrides.method || (body === undefined ? 'GET' : 'POST'),
      url,
      socket: { remoteAddress: overrides.remoteAddress || '127.0.0.1' },
      headers: {
        host: '127.0.0.1:3121',
        ...(overrides.omitOrigin ? {} : { origin: overrides.origin === undefined ? 'http://127.0.0.1:3121' : overrides.origin }),
        'sec-fetch-site': overrides.site || 'same-origin',
        'content-type': overrides.contentType || 'application/json',
      },
    });
    let status = 0;
    let text = '';
    await routes.get('/dshm-remote')(req, {
      writeHead(code) { status = code; },
      end(value) { text += value || ''; },
    });
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status, json, text };
  }

  const connect = await request('/dshm-remote/api/connect', { uri: 'dshkit://pair?test=1', token: '' });
  assert.equal(connect.status, 200);
  assert.equal(connect.json.ok, true);
  assert.ok(fakeTunnel);

  const forbiddenOrigin = await request('/dshm-remote/api/office', { action: 'status' }, { origin: 'http://evil.invalid' });
  assert.equal(forbiddenOrigin.status, 403);
  const missingOrigin = await request('/dshm-remote/api/office', { action: 'status' }, { omitOrigin: true });
  assert.equal(missingOrigin.status, 403);
  const wrongType = await request('/dshm-remote/api/office', { action: 'status' }, { contentType: 'text/plain' });
  assert.equal(wrongType.status, 403);

  const empty = await request('/dshm-remote/api/office', { action: 'status' });
  assert.equal(empty.status, 200);
  assert.equal(empty.json.ok, true);
  assert.equal(empty.json.job, null);

  const sourcePath = path.join(phoneRoot, 'report.docx');
  const original = Buffer.alloc(140000, 0x41);
  original.write('original', 0);
  fs.writeFileSync(sourcePath, original);
  const started = await request('/dshm-remote/api/office', { action: 'start', path: sourcePath });
  assert.equal(started.status, 200);
  assert.equal(started.json.ok, true);
  assert.equal(started.json.job.path, sourcePath);
  await waitFor(async () => {
    const status = await request('/dshm-remote/api/office', { action: 'status' });
    return status.json.job && status.json.job.state === 'watching';
  }, 'route watching');
  let status = await request('/dshm-remote/api/office', { action: 'status' });
  const pcFile = status.json.job.pcPath;
  assert.ok(pcFile && pcFile.startsWith(pcWorkspace));
  assert.deepEqual(fs.readFileSync(pcFile), original);

  const edited = Buffer.alloc(140000, 0x42);
  edited.write('edited', 0);
  fs.writeFileSync(pcFile, edited);
  await waitFor(async () => {
    const current = await request('/dshm-remote/api/office', { action: 'status' });
    return current.json.job && current.json.job.state === 'synced' && current.json.job.version === 1;
  }, 'route sync');
  status = await request('/dshm-remote/api/office', { action: 'status' });
  assert.deepEqual(fs.readFileSync(status.json.job.copy), edited);
  assert.deepEqual(fs.readFileSync(sourcePath), original);

  const invalidPath = await request('/dshm-remote/api/office', { action: 'start', path: path.join(base, 'outside.docx') });
  assert.equal(invalidPath.status, 400);
  assert.equal(invalidPath.json.ok, false);
  const badResume = await request('/dshm-remote/api/office', { action: 'resume' });
  assert.equal(badResume.status, 400);
  assert.equal(badResume.json.ok, false);
  const stopped = await request('/dshm-remote/api/office', { action: 'stop' });
  assert.equal(stopped.status, 200);
  assert.equal(stopped.json.job, null);
  const afterStop = await request('/dshm-remote/api/office', { action: 'status' });
  assert.equal(afterStop.json.job, null);
  assert.equal(pc._state().pcJobs[0].active, false);
  console.log('PASS authenticated DSHM remote Office route: consent input, multi-chunk transfer, status and stop');
} finally {
  try { bridge?.close(); } catch {}
  try { pc?.close(); } catch {}
  await delay(20);
  fs.rmSync(base, { recursive: true, force: true });
}
