import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { create } = require('../hostcore/app/dshm-office-transfer.cjs');

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-office-transfer-'));
const phoneHome = path.join(base, 'phone-home');
const pcHome = path.join(base, 'pc-home');
const phoneRoot = path.join(base, 'phone-root');
const pcWorkspace = path.join(base, 'pc-workspace');
for (const dir of [phoneHome, pcHome, phoneRoot, pcWorkspace]) fs.mkdirSync(dir, { recursive: true });

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (check, message, timeout = 8000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(15);
  }
  throw new Error(`timeout: ${message}`);
};
const digestOf = (buffer) => require('node:crypto').createHash('sha256').update(buffer).digest('hex');
const versionBytes = (version, size = 5500) => {
  const buffer = Buffer.alloc(size, 0x41 + version);
  buffer.write(`version-${version}`, 0, 'utf8');
  return buffer;
};

let pc;
let phone;
let connection;
const tunnel = (payload) => pc.handleHostRequest('peer-phone', JSON.parse(JSON.stringify(payload)));
const makeConnection = () => ({ closed: false, officeRequest: tunnel });

const options = { pollMs: 20, stabilityMs: 30, chunkBytes: 512, maxFileBytes: 1024 * 1024 };
pc = create({
  ...options,
  mode: 'host',
  home: pcHome,
  workspace: pcWorkspace,
  roots: [pcWorkspace],
  allowHostImport: true,
  hostName: '测试电脑',
});
connection = makeConnection();
phone = create({
  ...options,
  mode: 'phone',
  home: phoneHome,
  workspace: phoneRoot,
  roots: [phoneRoot],
  getConnection: () => connection,
});

try {
  await Promise.all([pc.ready, phone.ready]);
  const originalPath = path.join(phoneRoot, 'report.docx');
  const originalBytes = versionBytes(0, 7000);
  fs.writeFileSync(originalPath, originalBytes);
  const originalDigest = digestOf(originalBytes);

  const started = await phone.start(originalPath);
  assert.equal(started.state, 'sending');
  assert.equal(started.path, originalPath);
  assert.equal(started.copy, '');
  await waitFor(() => phone._state().phoneJob?.state === 'watching', 'initial watching');
  const committed = phone._state().phoneJob;
  assert.match(committed.pcPath, /电脑编辑转存/);
  assert.equal(committed.pcName, '测试电脑');
  assert.equal(committed.version, 0);
  assert.deepEqual(fs.readFileSync(committed.pcPath), originalBytes);
  assert.deepEqual(fs.readFileSync(originalPath), originalBytes);
  assert.equal(fs.readdirSync(phoneRoot).filter((name) => name.includes('电脑编辑')).length, 0);
  const pcJobId = pc._state().pcJobs[0].id;
  assert.equal((await pc.handleHostRequest('peer-other', { op: 'poll', transferId: pcJobId, since: 0 })).ok, false);
  assert.equal((await pc.handleHostRequest('peer-other', { op: 'read', transferId: pcJobId, version: 0, offset: 0, length: 1 })).ok, false);
  assert.equal((await pc.handleHostRequest('peer-other', { op: 'stop', transferId: pcJobId })).ok, false);

  const pcFile = committed.pcPath;
  fs.writeFileSync(pcFile, versionBytes(1));
  await waitFor(() => phone._state().phoneJob?.state === 'synced' && phone._state().phoneJob.version === 1, 'first mobile copy');
  const copyPath = phone._state().phoneJob.copy;
  assert.match(copyPath, /report-电脑编辑\.docx$/);
  assert.deepEqual(fs.readFileSync(copyPath), versionBytes(1));
  assert.equal(digestOf(fs.readFileSync(originalPath)), originalDigest);
  assert.equal(fs.readdirSync(phoneRoot).filter((name) => name.includes('电脑编辑')).length, 1);

  fs.writeFileSync(pcFile, versionBytes(2));
  await waitFor(() => phone._state().phoneJob?.version === 2 && phone._state().phoneJob.ackedVersion === 2
    && pc._state().pcJobs[0].revisions.length === 0, 'second mobile copy');
  assert.equal(phone._state().phoneJob.copy, copyPath);
  assert.deepEqual(fs.readFileSync(copyPath), versionBytes(2));
  assert.equal(fs.readdirSync(phoneRoot).filter((name) => name.includes('电脑编辑')).length, 1);
  assert.equal(digestOf(fs.readFileSync(originalPath)), originalDigest);

  const localChange = Buffer.from('local mobile change');
  fs.writeFileSync(copyPath, localChange);
  fs.writeFileSync(pcFile, versionBytes(3));
  await waitFor(() => phone._state().phoneJob?.state === 'conflict', 'conflict pause');
  const conflictJob = phone._state().phoneJob;
  assert.notEqual(conflictJob.copy, copyPath);
  assert.match(conflictJob.copy, /report-电脑编辑-电脑版本3\.docx$/);
  assert.deepEqual(fs.readFileSync(copyPath), localChange);
  assert.deepEqual(fs.readFileSync(conflictJob.copy), versionBytes(3));
  assert.equal(fs.readdirSync(phoneRoot).filter((name) => name.includes('电脑编辑')).length, 2);

  fs.writeFileSync(pcFile, versionBytes(4));
  await delay(180);
  assert.equal(phone._state().phoneJob.state, 'conflict');
  assert.deepEqual(fs.readFileSync(conflictJob.copy), versionBytes(3));
  const resumed = await phone.resume();
  assert.equal(resumed.state, 'watching');
  await waitFor(() => phone._state().phoneJob?.state === 'synced' && phone._state().phoneJob.version === 4, 'resume conflict copy');
  assert.equal(phone._state().phoneJob.copy, conflictJob.copy);
  assert.deepEqual(fs.readFileSync(conflictJob.copy), versionBytes(4));
  assert.deepEqual(fs.readFileSync(copyPath), localChange);

  connection = null;
  await waitFor(() => phone._state().phoneJob?.state === 'offline', 'offline detection');
  fs.writeFileSync(pcFile, versionBytes(5));
  await waitFor(() => pc._state().pcJobs[0].version === 5, 'pc watcher while offline');
  assert.equal(phone._state().phoneJob.version, 4);
  connection = makeConnection();
  await waitFor(() => phone._state().phoneJob?.state === 'synced' && phone._state().phoneJob.version === 5, 'reconnect catch-up');
  assert.deepEqual(fs.readFileSync(phone._state().phoneJob.copy), versionBytes(5));

  const replacementOriginal = Buffer.from('original changed on phone');
  fs.writeFileSync(originalPath, replacementOriginal);
  fs.writeFileSync(pcFile, versionBytes(6));
  await waitFor(() => phone._state().phoneJob?.version === 6, 'original changed note');
  assert.match(phone._state().phoneJob.message, /原件已变化/);
  assert.deepEqual(fs.readFileSync(originalPath), replacementOriginal);
  assert.deepEqual(fs.readFileSync(phone._state().phoneJob.copy), versionBytes(6));

  phone.close();
  pc.close();
  await delay(40);

  pc = create({
    ...options, mode: 'host', home: pcHome, workspace: pcWorkspace, roots: [pcWorkspace],
    allowHostImport: true, hostName: '测试电脑',
  });
  const tunnelAfter = (payload) => pc.handleHostRequest('peer-phone', JSON.parse(JSON.stringify(payload)));
  connection = { closed: false, officeRequest: tunnelAfter };
  phone = create({
    ...options, mode: 'phone', home: phoneHome, workspace: phoneRoot, roots: [phoneRoot],
    getConnection: () => connection,
  });
  await Promise.all([pc.ready, phone.ready]);
  assert.equal(phone._state().phoneJob.version, 6);
  assert.equal(phone._state().phoneJob.copy, conflictJob.copy);
  fs.writeFileSync(pcFile, versionBytes(7));
  await waitFor(() => phone._state().phoneJob?.version === 7 && phone._state().phoneJob.state === 'synced', 'restart catch-up');
  assert.deepEqual(fs.readFileSync(phone._state().phoneJob.copy), versionBytes(7));

  connection = null;
  await waitFor(() => phone._state().phoneJob?.state === 'offline', 'offline before batch save');
  fs.writeFileSync(pcFile, versionBytes(8));
  await waitFor(() => pc._state().pcJobs[0].version === 8, 'offline snapshot 8');
  fs.writeFileSync(pcFile, versionBytes(9));
  await waitFor(() => pc._state().pcJobs[0].version === 9 && pc._state().pcJobs[0].revisions.length === 2, 'offline snapshot 9');
  phone.close();
  pc.close();
  await delay(40);
  pc = create({
    ...options, mode: 'host', home: pcHome, workspace: pcWorkspace, roots: [pcWorkspace],
    allowHostImport: true, hostName: '测试电脑',
  });
  connection = { closed: false, officeRequest: (payload) => pc.handleHostRequest('peer-phone', JSON.parse(JSON.stringify(payload))) };
  phone = create({
    ...options, mode: 'phone', home: phoneHome, workspace: phoneRoot, roots: [phoneRoot],
    getConnection: () => connection,
  });
  await Promise.all([pc.ready, phone.ready]);
  await waitFor(() => phone._state().phoneJob?.version === 9 && phone._state().phoneJob.state === 'synced'
    && phone._state().phoneJob.ackedVersion === 9 && pc._state().pcJobs[0].revisions.length === 0, 'reconnected batch revision order');
  assert.deepEqual(fs.readFileSync(phone._state().phoneJob.copy), versionBytes(9));
  assert.equal(phone._state().phoneJob.ackedVersion, 9);
  assert.deepEqual(pc._state().pcJobs[0].revisions, []);
  assert.equal(fs.readdirSync(path.join(pcHome, 'office-transfer', 'pc-snapshots', pc._state().pcJobs[0].id)).length, 0);

  fs.writeFileSync(path.join(base, 'outside.docx'), versionBytes(9));
  await assert.rejects(() => phone.start(path.join(base, 'outside.docx')), /授权工作区/);
  const rejectedName = await pc.handleHostRequest('peer-phone', { op: 'offer', transferId: '12345678-aaaa-bbbb-cccc-123456789012', name: '../evil.docx', size: 1, sha256: 'a'.repeat(64) });
  assert.equal(rejectedName.ok, false);
  const rejectedId = await pc.handleHostRequest('peer-phone', { op: 'poll', transferId: '../../etc', since: 0 });
  assert.equal(rejectedId.ok, false);

  const stopped = await phone.stop();
  assert.equal(stopped, null);
  assert.equal(phone.status(), null);
  assert.equal(pc._state().pcJobs[0].active, false);
  console.log('PASS office transfer: chunks, original kept, single copy updates, conflict copy, offline recovery, restart, validation');
} finally {
  phone?.close();
  pc?.close();
  fs.rmSync(base, { recursive: true, force: true });
}
