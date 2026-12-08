import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { once, EventEmitter } from 'node:events';
import { HostkitServer, createLogger } from '../src/server.mjs';
import { DEFAULTS, loadConfig } from '../src/config.mjs';
import { PairingService } from '../src/core/pairing.mjs';
import { PhoneTunnel, parsePhonePairing, certCheck } from '../src/phone-client.mjs';
import { deriveTunnelKeys, agree, SealedChannel, sealPairing, openPairing } from '../src/core/crypto.mjs';
import { acceptUpgrade, connect } from '../src/core/ws.mjs';
import { clientHandshake } from '../src/core/tunnel.mjs';
import { generateIdentityPrivate, identityPublicFromPrivate, randomToken } from '../src/core/crypto.mjs';
import { tempDir } from './helpers/util.helper.mjs';
import path from 'node:path';
import { pairExtras } from '../bin/hostkit.mjs';

function uri(changes = {}) {
  return PairingService.toUri(PairingService.payload({ host: '192.168.1.2', port: 8798,
    hostkitPub: identityPublicFromPrivate(generateIdentityPrivate()), pairId: 'window', pairToken: randomToken(),
    expiresAt: Date.now() + 120000, ...changes }));
}

test('配对显式授权后等待Host公告，不在日志输出token', async () => {
  const supervisor = new EventEmitter();
  let announcement = null;
  supervisor.status = () => ({ supervised: true, announcement });
  const lines = [];
  const logger = { warn: (line) => lines.push(line) };
  assert.deepEqual(await pairExtras({}, { supervisor }, logger), {});
  const waiting = pairExtras({ withDshToken: true }, { supervisor }, logger);
  queueMicrotask(() => {
    announcement = { url: 'http://127.0.0.1:3121/?token=secret-value' };
    supervisor.emit('announcement', announcement);
  });
  assert.deepEqual(await waiting, { dshUrl: 'http://127.0.0.1:3121/', dshToken: 'secret-value' });
  assert.ok(lines.every((line) => !line.includes('secret-value')));
});

test('手机配对校验过期、公钥、地址、公网加密边界', () => {
  assert.equal(parsePhonePairing(uri()).port, 8798);
  for (const invalid of [{ expiresAt: 0 }, { host: '0.0.0.0' }, { port: NaN }, { hostkitPub: 'bad' }, { host: '8.8.8.8' }, { host: '192.168.1.2.evil.example' }, { pairToken: '' }]) {
    assert.throws(() => parsePhonePairing(uri(invalid)));
  }
  assert.equal(parsePhonePairing(uri({ host: 'pc.example', tls: true })).tls, true);
  assert.throws(() => parsePhonePairing(uri({ host: '2001:db8::1' })), /TLS/);
});

test('公网发布地址来自显式配置，未配置 TLS 时拒绝启动', async (t) => {
  const stateDir = tempDir(t, 'public-host-');
  const { config, errors } = loadConfig({ argv: ['start', '--state-dir', stateDir, '--bind', '::', '--advertise-host', 'pc.example'], env: {} });
  assert.deepEqual(errors, []);
  assert.equal(config.advertiseHost, 'pc.example');
  const hostkit = new HostkitServer(config, { logger: createLogger('silent') });
  await assert.rejects(hostkit.start(), /trusted TLS/);
});

test('手机配对票据密封传输，错误PC身份和篡改不可解密', () => {
  const devicePrivate = generateIdentityPrivate();
  const hostPrivate = generateIdentityPrivate();
  const body = { deviceId: 'phone', devicePub: identityPublicFromPrivate(devicePrivate), pairId: 'window', pairToken: 'sensitive-pair-ticket' };
  const packet = sealPairing(body, devicePrivate, identityPublicFromPrivate(hostPrivate));
  assert.ok(!JSON.stringify(packet).includes(body.pairToken));
  assert.deepEqual(openPairing(packet, hostPrivate), body);
  assert.throws(() => openPairing(packet, generateIdentityPrivate()));
  const data = Buffer.from(packet.sealed, 'base64url'); data[0] ^= 1;
  assert.throws(() => openPairing({ ...packet, sealed: data.toString('base64url') }, hostPrivate));
});

test('完整握手随机数参与v2密钥，短前缀碰撞仍拒绝跨会话重放', () => {
  const key = generateIdentityPrivate();
  const pub = identityPublicFromPrivate(key);
  const shared = agree(key, pub);
  const clientNonce = Buffer.alloc(16, 1);
  const serverNonce = Buffer.alloc(16, 2);
  const changed = Buffer.from(serverNonce); changed[15] = 3;
  const first = deriveTunnelKeys(shared, pub, pub, clientNonce, serverNonce);
  const second = deriveTunnelKeys(shared, pub, pub, clientNonce, changed);
  assert.notDeepEqual(first.kEnc, second.kEnc);
  const sender = new SealedChannel(first.kEnc, first.kMac, first.saltHash, 's2c');
  const receiver = new SealedChannel(second.kEnc, second.kMac, second.saltHash, 'c2s');
  sender.setOwnNoncePrefix(serverNonce.subarray(0, 3));
  receiver.setPeerNoncePrefix(changed.subarray(0, 3));
  assert.throws(() => receiver.open(sender.seal('replay')), /auth/);
});

test('证书校验保留主机名验证并拒绝指纹变化', () => {
  const cert = { subjectaltname: 'DNS:pc.example', fingerprint256: 'AA:'.repeat(31) + 'AA' };
  assert.equal(certCheck('a'.repeat(32))('pc.example', cert), undefined);
  assert.match(certCheck('b'.repeat(32))('pc.example', cert).message, /指纹/);
  assert.ok(certCheck('a'.repeat(32))('other.example', cert));
});

for (const address of ['127.0.0.1', '::1']) {
test(`WSS ${address} 通过可信测试CA连接，拒绝不可信证书与错误指纹`, async (t) => {
  const dir = tempDir(t, 'phone-tls-');
  const key = path.join(dir, 'key.pem');
  const certPath = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout', key, '-out', certPath, '-subj', `/CN=${address}`, '-addext', `subjectAltName=IP:${address}`], { stdio: 'ignore' });
  const ca = fs.readFileSync(certPath);
  const sockets = new Set();
  const server = https.createServer({ key: fs.readFileSync(key), cert: ca });
  server.on('upgrade', (req, socket, head) => {
    const ws = acceptUpgrade(req, socket, head); sockets.add(ws);
    ws.on('message', (data, binary) => ws.send(data, { binary }));
  });
  server.listen(0, address); await once(server, 'listening');
  t.after(async () => { for (const ws of sockets) ws.destroy(); await new Promise((resolve) => server.close(resolve)); });
  const url = new URL(`wss://${address === '::1' ? '[::1]' : address}:${server.address().port}/tunnel`);
  const dial = address === '::1' ? (await import('../../hostcore/app/remote/core/ws.mjs')).connect : connect;
  if (address === '::1') {
    const Embedded = (await import('../../hostcore/app/remote-host/server.mjs')).HostkitServer;
    const embedded = new Embedded({ ...DEFAULTS, port: 0, bindHost: '::1', advertiseHost: address, cert: certPath, certKey: key,
      stateDir: dir, identityPath: path.join(dir, 'identity.json'), devicesPath: path.join(dir, 'devices.json'), auditPath: path.join(dir, 'audit.jsonl'), noDiscovery: true }, { logger: createLogger('silent') });
    await embedded.start();
    try {
      const published = embedded.openPairingWindow().uri;
      assert.equal(parsePhonePairing(published).host, address);
      assert.equal(parsePhonePairing(published).tls, true);
    } finally { await embedded.stop(); }
  }
  await assert.rejects(dial(url), /self.signed|certificate/i);
  await assert.rejects(dial(url, { ca, checkServerIdentity: certCheck('0'.repeat(32)) }), /指纹/);
  const ws = await dial(url, { ca, checkServerIdentity: certCheck() });
  const reply = once(ws, 'message'); ws.send('TLS中文', { binary: false });
  assert.equal((await reply)[0].toString(), 'TLS中文'); ws.destroy();
});
}

test('隧道握手拒绝与二维码不同的PC公钥', async () => {
  const ws = new EventEmitter();
  let destroyed = false;
  ws.destroy = () => { destroyed = true; };
  ws.send = () => queueMicrotask(() => ws.emit('message', Buffer.from(JSON.stringify({ v: 2, ok: true, hostkitPub: identityPublicFromPrivate(generateIdentityPrivate()), serverNonce: randomToken(16) }))));
  const key = generateIdentityPrivate();
  await assert.rejects(clientHandshake(ws, { deviceId: 'test', devicePrivate: key, devicePublic: identityPublicFromPrivate(key), hostkitPublic: identityPublicFromPrivate(key) }), /identity mismatch/);
  assert.equal(destroyed, true);
});

for (const shipped of [false, true]) {
test(shipped ? '随包版本：手填令牌、工作区 HTTP 和 MUX、撤销' : '手机环回代理经真实E2E隧道完成授权、HTTP、MUX和撤销', async (t) => {
  const Tunnel = shipped ? (await import('../../hostcore/app/remote/phone-client.mjs')).PhoneTunnel : PhoneTunnel;
  const Server = shipped ? (await import('../../hostcore/app/remote-host/server.mjs')).HostkitServer : HostkitServer;
  const upstreamSockets = new Set();
  const observations = [];
  const pluginBundle = '/*' + 'x'.repeat(3 * 1024 * 1024) + '*/';
  const bundlePath = '/plugins/??first/client.js,second/client.js&rev=test';
  const host = http.createServer((req, res) => {
    observations.push({ host: req.headers.host, origin: req.headers.origin, cookie: req.headers.cookie });
    if (req.url === '/?token=pc-secret') {
      res.writeHead(303, { 'set-cookie': ['dsh-auth=verified; HttpOnly; Path=/'], location: '/' }); res.end();
    } else if (req.headers.cookie !== 'dsh-auth=verified') { res.writeHead(401); res.end(); }
    else if (req.url === bundlePath) { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end(pluginBundle); }
    else { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('PC中文内容'); }
  });
  host.on('upgrade', (req, socket, head) => {
    observations.push({ host: req.headers.host, origin: req.headers.origin, cookie: req.headers.cookie });
    const ws = acceptUpgrade(req, socket, head); upstreamSockets.add(ws);
    ws.on('message', (data, binary) => ws.send(data, { binary }));
  });
  host.listen(0, '127.0.0.1'); await once(host, 'listening');
  const stateDir = tempDir(t, 'phone-e2e-');
  const server = new Server({ ...DEFAULTS, port: 0, bindHost: '127.0.0.1', dshPort: host.address().port,
    stateDir, identityPath: path.join(stateDir, 'identity.json'), devicesPath: path.join(stateDir, 'devices.json'), auditPath: path.join(stateDir, 'audit.jsonl'), noDiscovery: true }, { logger: createLogger('silent') });
  await server.start();
  t.after(async () => { for (const ws of upstreamSockets) ws.destroy(); await server.stop(); await new Promise((resolve) => host.close(resolve)); });
  const pairing = server.openPairingWindow({ host: '127.0.0.1', dshToken: shipped ? '' : 'pc-secret' });
  if (shipped) await assert.rejects(Tunnel.pair(pairing.uri), /缺少DSH token/);
  const phone = await Tunnel.pair(pairing.uri, shipped ? 'pc-secret' : '');
  t.after(() => phone.close());
  const launch = await phone.startLocal(shipped ? 'http://127.0.0.1:3121' : '');
  const origin = new URL(launch).origin;
  assert.equal(phone.server.address().address, '127.0.0.1');
  assert.equal((await fetch(origin)).status, 403);
  const navigation = { 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'navigate' };
  assert.equal((await fetch(launch, { headers: { ...navigation, origin: 'null' } })).status, 403);
  assert.equal((await fetch(launch, { headers: { ...navigation, 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await fetch(origin + '/__dshm_bootstrap/wrong', { headers: navigation })).status, 403);
  const boot = await new Promise((resolve, reject) => {
    http.get(launch, { headers: navigation }, (res) => { res.resume(); resolve(res); }).on('error', reject);
  });
  assert.equal(boot.statusCode, 200);
  if (shipped) {
    assert.match(boot.headers['content-security-policy'], /frame-ancestors http:\/\/127\.0\.0\.1:3121$/);
    assert.equal(phone.workspacePhase, 'loading');
  }
  const cookie = boot.headers['set-cookie'][0].split(';')[0];
  assert.equal((await fetch(launch, { redirect: 'manual' })).status, 403);
  const page = await fetch(origin + '/', { headers: { cookie, 'sec-fetch-site': 'same-origin' } });
  assert.equal(await page.text(), 'PC中文内容');
  if (shipped) {
    const script = await fetch(origin + bundlePath, { headers: { cookie, 'sec-fetch-site': 'same-origin' } });
    assert.equal(script.status, 200);
    assert.equal(await script.text(), pluginBundle);
  }
  for (const headers of [{ cookie }, { cookie, origin: 'null' }, { cookie, origin: 'https://evil.example' }, { cookie, origin, 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await fetch(origin + '/api/test', { headers })).status, 403);
  }
  assert.equal((await fetch(origin + '/', { method: 'OPTIONS', headers: { cookie, origin: 'https://evil.example' } })).status, 403);
  for (const headers of [{ Cookie: cookie }, { Cookie: cookie, Origin: 'null' }, { Cookie: cookie, Origin: 'https://evil.example' }]) {
    await assert.rejects(connect(new URL(origin.replace('http:', 'ws:') + '/api/remote.mux'), { headers }));
  }
  for (const url of ['http://evil.example/', '//evil.example/', '/\\evil.example/']) {
    assert.equal(phone.allowed({ url, headers: { host: new URL(origin).host, origin, cookie } }), false);
  }
  assert.equal(phone.allowed({ url: '/', headers: { host: 'evil.example', origin, cookie } }), false);
  const browser = await connect(new URL(origin.replace('http:', 'ws:') + '/api/remote.mux'), { headers: { Cookie: cookie, Origin: origin } });
  t.after(() => browser.destroy());
  const echoed = once(browser, 'message'); browser.send('MUX中文', { binary: false });
  assert.equal((await echoed)[0].toString(), 'MUX中文');
  if (shipped) assert.equal(phone.workspacePhase, 'ready');
  assert.ok(observations.every((o) => o.host === `127.0.0.1:${host.address().port}` && o.origin === undefined));
  assert.ok(observations.some((o) => o.cookie === 'dsh-auth=verified'));
  const disconnected = once(browser, 'close');
  server.revoke(server.whitelist.list()[0].deviceId);
  await disconnected;
  assert.equal(phone.client.closed, true);
  assert.equal(phone.session, '');
  assert.equal(phone.capability, '');
  assert.equal(phone.cookies.size, 0);
  assert.equal(phone.allowed({ url: '/', headers: { host: new URL(origin).host, origin, cookie } }), false);
});
}

test('主动断开立即清空会话与PC授权', async (t) => {
  const client = new EventEmitter();
  client.close = () => { client.closed = true; client.emit('close'); };
  const phone = new PhoneTunnel(client, 'test');
  phone.cookies.set('auth', 'secret');
  const launch = await phone.startLocal();
  t.after(() => phone.close());
  const origin = new URL(launch).origin;
  const response = await fetch(origin + '/__dshm_disconnect', { method: 'POST', headers: { origin, cookie: `dshm_remote=${phone.session}` } });
  assert.equal(response.status, 200);
  assert.equal(phone.closed, true);
  assert.equal(phone.cookies.size, 0);
  assert.equal(phone.session, '');
  assert.equal(phone.capability, '');
});
