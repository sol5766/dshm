/**
 * Doctor tests.
 *
 * These cases are taken straight from the PC-side report: loopback-only Host, no LAN address, nobody
 * paired, and the tempting-but-wrong "bind dsh to the LAN" fix. The point is that the doctor names the
 * *actual* blocker, and never suggests exposing dsh.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDoctorReport, formatDoctorReport, isPrivateIPv4, SEVERITY } from '../src/core/doctor.mjs';

const base = {
  dshReachable: true,
  listenerBound: true,
  bindHost: '0.0.0.0',
  port: 8798,
  lanIps: ['192.168.1.20'],
  pairedDevices: 1,
  pairingOpen: false,
  dshHost: '127.0.0.1',
  dshPort: 3121,
};

const byId = (report, id) => report.checks.find((c) => c.id === id);

test('all good: ready, no blockers, sensible next step', () => {
  const r = buildDoctorReport(base);
  assert.equal(r.ready, true);
  assert.deepEqual(r.blockedBy, []);
  assert.match(r.nextStep, /直接连接/);
  assert.equal(byId(r, 'dsh-reachable').severity, SEVERITY.OK);
  assert.equal(byId(r, 'no-lan-bind').severity, SEVERITY.OK);
});

test('the PC-report situation: dsh down + nobody paired is two blockers, not one', () => {
  const r = buildDoctorReport({ ...base, dshReachable: false, pairedDevices: 0, pairingOpen: false });
  assert.equal(r.ready, false);
  assert.deepEqual(r.blockedBy, ['dsh-reachable']);
  assert.equal(byId(r, 'paired').severity, SEVERITY.WARN);
  assert.match(byId(r, 'dsh-reachable').fix, /127\.0\.0\.1/);
});

test('no private LAN address blocks remote access and says why', () => {
  const r = buildDoctorReport({ ...base, lanIps: ['127.0.0.1', 'fe80::1'] });
  assert.equal(r.ready, false);
  assert.deepEqual(r.blockedBy, ['lan-address']);
  assert.match(byId(r, 'lan-address').fix, /同一局域网/);
});

test('a non-loopback dsh host is a hard failure and the fix refuses LAN binding', () => {
  const r = buildDoctorReport({ ...base, dshHost: '192.168.1.20' });
  assert.equal(r.ready, false);
  assert.ok(r.blockedBy.includes('dsh-loopback'));
  const fix = byId(r, 'dsh-loopback').fix;
  assert.match(fix, /127\.0\.0\.1/);
  assert.match(fix, /不要.*0\.0\.0\.0|不要把 dsh 绑到 LAN/);
});

test('listener down is its own blocker', () => {
  const r = buildDoctorReport({ ...base, listenerBound: false });
  assert.deepEqual(r.blockedBy, ['listener']);
});

test('pairing window open but no device: warn, not fail', () => {
  const r = buildDoctorReport({ ...base, pairedDevices: 0, pairingOpen: true });
  assert.equal(r.ready, true, 'a ready-to-pair host is not "broken"');
  assert.equal(byId(r, 'paired').severity, SEVERITY.WARN);
  assert.match(r.nextStep, /扫码|短码/);
});

test('isPrivateIPv4 only accepts RFC1918 ranges', () => {
  for (const ip of ['10.1.2.3', '192.168.0.9', '172.16.5.5', '172.31.255.1']) assert.equal(isPrivateIPv4(ip), true, ip);
  for (const ip of ['172.32.0.1', '8.8.8.8', '127.0.0.1', 'fe80::1', '', null]) assert.equal(isPrivateIPv4(ip), false, String(ip));
});

test('formatted output carries the fix lines', () => {
  const text = formatDoctorReport(buildDoctorReport({ ...base, dshReachable: false }));
  assert.match(text, /\[FAIL\]/);
  assert.match(text, /fix: /);
});

test('token captured: OK when hostkit saw the startup URL', () => {
  const r = buildDoctorReport({ ...base, tokenKnown: true });
  assert.equal(byId(r, 'token').severity, SEVERITY.OK);
});

test('token missing: WARN with a way to get it, but not a blocker', () => {
  const r = buildDoctorReport({ ...base, tokenKnown: false });
  assert.equal(byId(r, 'token').severity, SEVERITY.WARN);
  assert.match(byId(r, 'token').fix, /托管启动|token/);
  assert.equal(r.ready, true, '缺少 token 只是体验问题，不是"连不上"');
});

test('token unknown: the check is omitted rather than guessed', () => {
  const r = buildDoctorReport({ ...base });
  assert.equal(byId(r, 'token'), undefined, '不知道 ≠ 没有');
});
