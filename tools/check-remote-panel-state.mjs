import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { registerDeviceControl } from '../hostcore/app/dshm-device-control.cjs';
import { registerRemote } from '../hostcore/app/dshm-remote.cjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const host = read('../hostcore/app/dshm-remote.cjs');
const peer = read('../hostcore/app/remote/phone-client.mjs');
const panel = read('../hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
const device = read('../hostcore/app/dshm-device-control.cjs');

assert.match(host, /remote-history\.json/);
assert.match(host, /rememberPeer\(currentPeer\.uri, currentPeer\.name\)/);
assert.match(host, /current\?\.resumeLocal\(`http:\/\/\$\{host\}`\)/);
assert.match(host, /api\/resume/);
assert.match(peer, /resumeLocal\(parentOrigin\)/);
assert.match(peer, /randomToken\(32\)/);
assert.match(panel, /fetch\('\/dshm-remote\/api\/resume'/);
assert.match(panel, /这里只显示已配对的远端主机/);
assert.doesNotMatch(panel, /再次连接请使用新配对码/, '远程主机区只展示已配对主机，不展示未配对历史设备');
assert.match(panel, /const closePanel = \(\) => \{ selectOffice\(null\); flushDraft\(\); returnToConversation\(\); \}/);
assert.match(panel, /setRemoteUrl\(''\);\s*setRemoteUri\(''\);\s*setRemoteToken\(''\);\s*setRemoteText\('已断开'\)/);
assert.match(panel, /draft\.current\.publicPort = Number\(value\)/);
assert.match(panel, /setAuthenticated\(result\.authenticated === true\)/);
assert.match(device, /autoReconnect: false/);
assert.match(device, /publicPort: Number\.isInteger\(saved\.publicPort\)/);
assert.match(device, /const bootPort = savedPort\(\) > 0 \? savedPort\(\) :/);
assert.match(device, /if \(settings\.autoReconnect && bootPort > 0\)/);
assert.match(device, /if \(result\.ok\) rememberPort\(port\)/);
assert.doesNotMatch(device, /if \(settings\.autoReconnect\)[\s\S]{0,100}\.writeFileSync\(settingsFile[\s\S]{0,100}(privateKey|token|secret)/);
console.log('Remote panel persistence: authorized local reconnect, one-time remote resume, and non-secret history checks passed');

const home = mkdtempSync(join(tmpdir(), 'panel-settings-'));
const routes = new Map();
const ctx = { webServer: { register(route) { routes.set(route.path, route.handler); } } };
async function request(route, url, body) {
  const req = Readable.from(body ? [JSON.stringify(body)] : []);
  Object.assign(req, { method: body ? 'POST' : 'GET', url, socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:3121', origin: 'http://127.0.0.1:3121', 'content-type': 'application/json' } });
  let result;
  await routes.get(route)(req, { writeHead(status) { assert.equal(status, 200); }, end(text) { result = JSON.parse(text); } });
  return result;
}
try {
  const state = '/dshm-device-control/state';
  registerDeviceControl(ctx, { home });
  await request(state, state, { draftPort: 40001, publicPort: 9043 });
  await request(state, state, { draftPort: 0, publicPort: 99999 });
  registerDeviceControl(ctx, { home });
  const restored = await request(state, state);
  assert.equal(restored.draftPort, 0);
  assert.equal(restored.publicPort, 9043);
  assert.equal(restored.authenticated, false);
  const saved = Array.from({ length: 21 }, (_, i) => ({ id: i.toString(16).padStart(32, '0'), host: 'example.test', port: 9043, name: 'device', token: 'fixture' }));
  writeFileSync(join(home, 'device-control', 'remote-history.json'), JSON.stringify(saved));
  registerRemote(ctx, { home });
  const { history } = await request('/dshm-remote', '/dshm-remote/api/status');
  assert.equal(history.length, 20);
  assert.ok(history.every((item) => !('token' in item)));
  console.log('Preferences survive re-registration; restored history is bounded and omits extra fields');
} finally {
  rmSync(home, { recursive: true, force: true });
}
