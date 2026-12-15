import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { EventEmitter } from 'node:events';
import { DEFAULTS } from '../hostkit/src/config.mjs';
import { HostkitServer as HostkitServerSource, createLogger } from '../hostkit/src/server.mjs';
import { PhoneTunnel as PhoneTunnelSource } from '../hostkit/src/phone-client.mjs';
import { HostkitServer as HostkitServerCore } from '../hostcore/app/remote-host/server.mjs';
import { PhoneTunnel as PhoneTunnelCore } from '../hostcore/app/remote/phone-client.mjs';

async function exercise(label, HostkitServer, PhoneTunnel, withCallback) {
  const stateDir = mkdtempSync(path.join(os.tmpdir(), 'office-tunnel-'));
  const dsh = http.createServer((request, response) => {
    response.writeHead(200, { 'set-cookie': 'office-auth=verified; Path=/' });
    response.end('{}');
  });
  dsh.listen(0, '127.0.0.1');
  await once(dsh, 'listening');
  const calls = [];
  let releasePending;
  const server = new HostkitServer({
    ...DEFAULTS,
    port: 0,
    bindHost: '127.0.0.1',
    dshPort: dsh.address().port,
    stateDir,
    identityPath: path.join(stateDir, 'identity.json'),
    devicesPath: path.join(stateDir, 'devices.json'),
    auditPath: path.join(stateDir, 'audit.jsonl'),
    noDiscovery: true,
  }, {
    logger: createLogger('silent'),
    ...(withCallback ? { officeRequest: (peerId, payload) => {
      calls.push({ peerId, payload });
      if (payload.action === 'large') return { text: 'x'.repeat(101 * 1024) };
      if (payload.action === 'pending') return new Promise((resolve) => { releasePending = resolve; });
      return { echoed: payload };
    } } : {}),
  });
  let phone;
  try {
    await server.start();
    const pairing = server.openPairingWindow({ host: '127.0.0.1', dshToken: 'office-test-token' });
    phone = await PhoneTunnel.pair(pairing.uri);
    assert.match(phone.officePeerId, /^SHA256:[A-Za-z0-9+/]{43}$/);
    if (!withCallback) {
      await assert.rejects(phone.officeRequest({ action: 'missing' }), /office-unavailable/);
      console.log(`${label}: missing callback rejected through authenticated tunnel`);
      return;
    }
    const payload = { protocol: 'office-copy-v1', action: 'copy', text: 'office data' };
    assert.deepEqual(await phone.officeRequest(payload), { echoed: payload });
    assert.equal(calls[0].peerId, server.whitelist.list()[0].deviceId);
    assert.deepEqual(calls[0].payload, payload);
    const hostFingerprint = createHash('sha256').update(Buffer.from(server.identity.publicKey, 'base64url')).digest('base64').replace(/=+$/, '');
    assert.equal(phone.officePeerId, `SHA256:${hostFingerprint}`);
    await assert.rejects(phone.officeRequest({ text: 'x'.repeat(101 * 1024) }), /100 KiB/);
    await assert.rejects(phone.officeRequest({ action: 'large' }), /office-result-too-large/);
    const originalCall = phone.call.bind(phone);
    phone.call = (frame) => originalCall(frame, 20);
    const timed = phone.officeRequest({ action: 'pending' });
    while (releasePending === undefined) await new Promise((resolve) => setTimeout(resolve, 0));
    await assert.rejects(timed, /超时/);
    releasePending({ timedOut: true });
    releasePending = undefined;
    const pending = phone.officeRequest({ action: 'pending' });
    while (releasePending === undefined) await new Promise((resolve) => setTimeout(resolve, 0));
    phone.client.close();
    await assert.rejects(pending, /断开|close|closed/i);
    releasePending({ ended: true });
    console.log(`${label}: encrypted request/response, authenticated device id, limits, and disconnect passed`);
  } finally {
    phone?.close();
    await server.stop();
    await new Promise((resolve) => dsh.close(resolve));
    rmSync(stateDir, { recursive: true, force: true });
  }
}

await exercise('hostkit source', HostkitServerSource, PhoneTunnelSource, true);
await exercise('hostcore shipped source', HostkitServerCore, PhoneTunnelCore, true);
await exercise('old endpoint compatibility', HostkitServerCore, PhoneTunnelCore, false);

const oldEndpointClient = new EventEmitter();
oldEndpointClient.closed = false;
oldEndpointClient.send = (frame) => queueMicrotask(() => oldEndpointClient.emit('envelope', {
  kind: 'http-res', id: frame.id, status: 404, headers: {}, bodyB64: '',
}));
oldEndpointClient.close = () => { oldEndpointClient.closed = true; oldEndpointClient.emit('close'); };
const legacyPhone = new PhoneTunnelCore(oldEndpointClient, 'legacy');
await assert.rejects(legacyPhone.officeRequest({ action: 'copy' }), /HTTP 404/);
legacyPhone.close();
console.log('legacy HTTP 404: office request rejected cleanly');
