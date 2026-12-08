/**
 * Connection-fact tests.
 *
 * The property under test is not "the numbers are right" (they are wall-clock measurements), it is
 * "the numbers are never invented". Each case below is a way a naive implementation would print a
 * plausible-looking value: a zero RTT after a failed probe, a connect time computed from a single
 * timestamp, a `fallback=none` that hides a real bypass. All of those must come out as `null`/absent.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  buildConnectionReport, measurePortRtt, writeConnectionState, readConnectionState,
  formatConnectionLine, STATE_FILE,
} from '../src/core/metrics.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dshkit-metrics-'));

test('buildConnectionReport: measured values are rounded, not fabricated', () => {
  const r = buildConnectionReport({
    path: 'ssh', startedAt: 1000, connectedAt: 1420, rtt: { rttMs: 2.34, samples: 3 }, fallbackReason: null,
  });
  assert.equal(r.path, 'ssh');
  assert.equal(r.connectMs, 420);
  assert.equal(r.rttMs, 2.3);
  assert.equal(r.rttSamples, 3);
  assert.equal(r.unknown.length, 0);
  assert.equal(r.verified, true);
});

test('buildConnectionReport: missing timestamps and failed probes become null + unknown', () => {
  const r = buildConnectionReport({
    path: 'ssh', startedAt: null, connectedAt: 1420, rtt: { rttMs: null, samples: 0, reason: 'no successful sample' },
  });
  assert.equal(r.connectMs, null);
  assert.equal(r.rttMs, null);
  assert.ok(r.unknown.includes('connectMs'));
  assert.ok(r.unknown.includes('rttMs'));
  assert.equal(r.verified, false);
  assert.match(formatConnectionLine(r), /rtt=unknown \(no successful sample\)/);
});

test('buildConnectionReport: an unknown path is a programming error, not a silent null', () => {
  assert.throws(() => buildConnectionReport({ path: 'relay', startedAt: 1, connectedAt: 2, rtt: null }), /unknown connection path/);
  const nullPath = buildConnectionReport({ path: null, startedAt: 1, connectedAt: 2, rtt: null });
  assert.equal(nullPath.path, null);
  assert.ok(nullPath.unknown.includes('path'));
  assert.equal(nullPath.verified, false);
});

test('buildConnectionReport: the LAN path declared by hostkit start is accepted, not thrown away', () => {
  // hostkit/bin/hostkit.mjs records `path: 'lan'` for its tunnel to the loopback Host. If PATHS
  // forgets 'lan', `start`/`start --pair` aborts before opening the pairing window (flash-and-exit).
  const r = buildConnectionReport({
    path: 'lan', startedAt: 1000, connectedAt: 1100, rtt: { rttMs: 0.8, samples: 3 }, fallbackReason: null,
  });
  assert.equal(r.path, 'lan');
  assert.equal(r.verified, true);
  assert.match(formatConnectionLine(r), /path=lan/);
  const dir = tmp();
  writeConnectionState(dir, r);
  assert.equal(readConnectionState(dir).path, 'lan');
});

test('buildConnectionReport: connectedAt before startedAt yields null, not a negative duration', () => {
  const r = buildConnectionReport({ path: 'loopback', startedAt: 2000, connectedAt: 1000, rtt: null });
  assert.equal(r.connectMs, null);
});

test('measurePortRtt: a live listener produces a positive sample', async () => {
  const server = net.createServer((s) => s.destroy());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const rtt = await measurePortRtt({ port, samples: 2, timeoutMs: 800 });
  assert.equal(typeof rtt.rttMs, 'number');
  assert.ok(rtt.rttMs >= 0);
  assert.equal(rtt.samples, 2);
  await new Promise((r) => server.close(r));
});

test('measurePortRtt: a closed port is reported as unknown, never as 0', async () => {
  const rtt = await measurePortRtt({ port: 1, samples: 2, timeoutMs: 300 });
  assert.equal(rtt.rttMs, null);
  assert.equal(rtt.samples, 0);
  assert.match(rtt.reason, /no successful sample/);
});

test('state file round-trips and is not world-readable', () => {
  const dir = tmp();
  const report = buildConnectionReport({ path: 'ssh', startedAt: 1, connectedAt: 2, rtt: { rttMs: 1.2, samples: 3 } });
  const file = writeConnectionState(dir, report);
  assert.equal(path.basename(file), STATE_FILE);
  assert.equal(readConnectionState(dir).path, 'ssh');

  const mode = fs.statSync(file).mode & 0o777;
  if (process.platform !== 'win32') {
    assert.equal(mode & 0o077, 0, `connection state must not be group/world readable, got ${mode.toString(8)}`);
  }
  assert.equal(readConnectionState(path.join(dir, 'missing')), null);
});

test('formatConnectionLine: never hides an unknown behind a default', () => {
  const line = formatConnectionLine(buildConnectionReport({ path: null, startedAt: null, connectedAt: null, rtt: null }));
  assert.match(line, /path=unknown/);
  assert.match(line, /connect=unknown/);
  assert.match(line, /rtt=unknown/);
  assert.match(line, /unknown=/);
  assert.equal(formatConnectionLine(null), 'connection: not recorded yet');
});
