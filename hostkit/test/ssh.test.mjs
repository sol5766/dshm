/**
 * SSH connector tests.
 *
 * Two things are being pinned here, and only one of them is about "does it connect":
 *   1. The security flags are non-negotiable — strict host key checking against a private known_hosts
 *      file, a loopback-only forward, and a TOFU store that refuses to silently replace a pin.
 *   2. Failure is loud. A publickey rejection must surface the ssh stderr line instead of hanging
 *      until the readiness timeout, because a bridge that looks "still connecting" is worse than one
 *      that says "Permission denied".
 *
 * The ssh binary is faked so these tests run with no sshd, no network, and no operator.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseTarget, fingerprintOfKey, parseKeyscan, pickPreferred, buildForwardArgs,
  SshHostStore, SshForward, pickFreeLoopbackPort,
} from '../src/core/ssh.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dshkit-ssh-'));

test('parseTarget: user / port / ipv6 forms', () => {
  assert.deepEqual(parseTarget('h'), { user: null, host: 'h', port: 22, target: 'h:22' });
  assert.deepEqual(parseTarget('u@h'), { user: 'u', host: 'h', port: 22, target: 'u@h:22' });
  assert.equal(parseTarget('u@h:2222').port, 2222);
  assert.equal(parseTarget('[::1]:2200').host, '::1');
  assert.throws(() => parseTarget(''), /empty/);
  assert.throws(() => parseTarget('u@h:0'), /invalid port/);
  assert.throws(() => parseTarget('u@h:99999'), /invalid port/);
});

test('fingerprintOfKey: SHA256 base64 without padding', () => {
  assert.equal(fingerprintOfKey('AAAAB3NzaC1yc2E='), 'SHA256:zBURJC4mpQ6j/DLIDJakTQANmGP4cn9OftElBH5WBrg');
});

test('parseKeyscan: ignores comments and non-key lines', () => {
  const out = parseKeyscan([
    '# 1.2.3.4:22 SSH-2.0-OpenSSH_9.6',
    '1.2.3.4 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAbc',
    'garbage line',
    '1.2.3.4 ssh-rsa AAAAB3NzaC1yc2E=',
  ].join('\n'));
  assert.equal(out.length, 2);
  assert.equal(out[0].algo, 'ssh-ed25519');
  assert.match(out[0].fingerprint, /^SHA256:/);
});

test('pickPreferred: ed25519 wins so pins do not flap', () => {
  const keys = [{ algo: 'ssh-rsa', key: 'r', fingerprint: 'R' }, { algo: 'ssh-ed25519', key: 'e', fingerprint: 'E' }];
  assert.equal(pickPreferred(keys).fingerprint, 'E');
  assert.equal(pickPreferred([]), null);
});

test('buildForwardArgs: strict host key checking, private known_hosts, loopback-only exit', () => {
  const args = buildForwardArgs({
    target: 'u@h:2222', remotePort: 3111, localPort: 40001, knownHostsFile: '/tmp/kh',
  });
  const joined = args.join(' ');
  assert.ok(args.includes('-N'));
  assert.ok(joined.includes('StrictHostKeyChecking=yes'));
  assert.ok(joined.includes('UserKnownHostsFile=/tmp/kh'));
  assert.ok(joined.includes('ExitOnForwardFailure=yes'));
  assert.ok(args.includes('127.0.0.1:40001:127.0.0.1:3111'));
  assert.ok(args.includes('-C'), 'compression on by default');
  assert.equal(args[args.length - 1], 'u@h', 'port is passed with -p, not appended to the target');
  assert.equal(args[args.indexOf('-p') + 1], '2222');
});

test('buildForwardArgs: refuses to forward anywhere but loopback', () => {
  assert.throws(() => buildForwardArgs({
    target: 'u@h', remotePort: 1, localPort: 2, knownHostsFile: '/tmp/kh', remoteHost: '10.0.0.5',
  }), /loopback/);
});

test('buildForwardArgs: refuses to run without a pinned known_hosts file', () => {
  assert.throws(() => buildForwardArgs({ target: 'u@h', remotePort: 1, localPort: 2 }), /knownHostsFile/);
});

test('SshHostStore: TOFU pin, mismatch is hard error, no silent replacement', () => {
  const dir = tmp();
  const store = new SshHostStore(path.join(dir, 'ssh-hosts.json'));
  const key = { algo: 'ssh-ed25519', key: 'AAAA', fingerprint: 'SHA256:aaa' };
  assert.throws(() => store.assertTrusted('u@h:22', 'SHA256:aaa'), /not trusted/);
  store.trust('u@h:22', key);
  assert.equal(store.assertTrusted('u@h:22', 'SHA256:aaa').fingerprint, 'SHA256:aaa');
  assert.throws(() => store.assertTrusted('u@h:22', 'SHA256:bbb'), /host key mismatch/);
  assert.throws(() => store.trust('u@h:22', { ...key, fingerprint: 'SHA256:bbb' }), /refusing to replace/);

  // Persisted across instances, and the known_hosts line is the form ssh itself parses.
  const again = new SshHostStore(path.join(dir, 'ssh-hosts.json'));
  assert.equal(again.get('u@h:22').fingerprint, 'SHA256:aaa');
  assert.equal(again.knownHostsLine('u@h:22'), 'h ssh-ed25519 AAAA');
  again.trust('u@h:2222', key);
  assert.equal(again.knownHostsLine('u@h:2222'), '[h]:2222 ssh-ed25519 AAAA');
  assert.equal(again.forget('u@h:2222'), true);
});

/** Fake ssh: `fail` mode exits like a publickey rejection; `listen` mode binds the -L port and waits. */
function fakeSsh(mode) {
  const dir = tmp();
  const bin = path.join(dir, 'ssh');
  fs.writeFileSync(bin, `#!/usr/bin/env node
const net = require('node:net');
const args = process.argv.slice(2);
if (process.env.FAKE_SSH_MODE === 'fail') {
  console.error('Permission denied (publickey).');
  process.exit(255);
}
const l = args[args.indexOf('-L') + 1] || '';
const port = Number(l.split(':')[1]);
const srv = net.createServer((s) => s.destroy());
srv.listen(port, '127.0.0.1');
setTimeout(() => process.exit(0), 30000);
`);
  fs.chmodSync(bin, 0o755);
  process.env.FAKE_SSH_MODE = mode;
  return bin;
}

test('SshForward: surfaces the ssh error instead of hanging', async () => {
  const bin = fakeSsh('fail');
  const fwd = new SshForward({
    target: 'u@h', remotePort: 3111, localPort: 0, knownHostsFile: '/tmp/kh', sshBinary: bin,
  });
  await assert.rejects(fwd.start({ readyTimeoutMs: 4000 }), /ssh exited before the forward was ready.*Permission denied/);
  fwd.stop();
});

test('SshForward: start resolves once the forward accepts, stop() releases the port', async () => {
  const bin = fakeSsh('listen');
  const localPort = await pickFreeLoopbackPort();
  const fwd = new SshForward({
    target: 'u@h', remotePort: 3111, localPort, knownHostsFile: '/tmp/kh', sshBinary: bin,
  });
  const info = await fwd.start({ readyTimeoutMs: 8000 });
  assert.equal(info.localPort, localPort);
  fwd.stop();

  // Port must be free again shortly after stop.
  await new Promise((r) => setTimeout(r, 600));
  const net = await import('node:net');
  await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(localPort, '127.0.0.1', () => s.close(() => resolve()));
  });
});
