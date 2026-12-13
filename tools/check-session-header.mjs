// node tools/check-session-header.mjs [--bench]
// 只使用临时合成会话。CI 锁读取量与隔离结果，耗时和 RSS 仅供本地对比。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';

const source = fs.readFileSync('hostcore/app/main.js', 'utf8');
const start = source.indexOf('const ZSTD_MAGIC =');
const heal = source.indexOf('function healMismatchedSessionLogs()');
const end = source.indexOf('\nhealMismatchedSessionLogs();', heal);
assert.ok(heal >= 0 && end > heal);
// 允许在修改前的 checkout 上用同一份 --bench 脚本测旧实现。
const script = new vm.Script(source.slice(start >= 0 && start < heal ? start : heal, end)
  + '\nhealMismatchedSessionLogs();');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-header-'));
const session = path.join(home, 'sessions', '--demo--', 'id');
const log = path.join(session, 'session.v4.jsonl.zstd');
const quarantine = path.join(home, 'dshm-continue-quarantine', 'sessions');
const frame = data => zlib.zstdCompressSync(data, { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 } });
const header = (cwd, extra = {}) => JSON.stringify({
  type: 'session', id: 'id', version: 4, createdAt: 1, cwd, isSeeded: false, delegationDepth: 0, ...extra,
}) + '\n';
const ok = header('/demo');
const wrong = header('/other');

function run({ shortRead = Infinity, failRead = false } = {}) {
  let read = 0, decoded = 0, opened = 0, closed = 0;
  const io = {
    ...fs,
    openSync(...args) { const fd = fs.openSync(...args); opened++; return fd; },
    closeSync(fd) { fs.closeSync(fd); closed++; },
    readFileSync(...args) { const data = fs.readFileSync(...args); read += data.length; return data; },
    readSync(fd, buf, offset, length, position) {
      if (failRead) throw Error('injected read error');
      const n = fs.readSync(fd, buf, offset, Math.min(length, shortRead), position);
      read += n;
      return n;
    },
  };
  const zstd = { ...zlib, zstdDecompressSync(...args) {
    const data = zlib.zstdDecompressSync(...args);
    decoded += data.length;
    return data;
  } };
  const context = vm.createContext({
    fs: io, path, HOME_DIR: home, Buffer, TextDecoder, diag() {},
    require(name) { assert.equal(name, 'node:zlib'); return zstd; },
  });
  const rss = process.resourceUsage().maxRSS;
  const t = performance.now();
  script.runInContext(context);
  const ms = performance.now() - t;
  const peakDeltaKiB = process.resourceUsage().maxRSS - rss;
  assert.equal(opened, closed, 'all descriptors closed');
  return { read, decoded, ms, peakDeltaKiB, context };
}

function check() {
  const events = frame('{"type":"event"}\n'.repeat(20000));
  fs.writeFileSync(log, Buffer.concat([frame(ok), ...Array(256).fill(events)]));
  assert.ok(fs.statSync(log).size > 8192);
  const bounded = run();
  assert.equal(bounded.read, 8192);
  assert.equal(bounded.decoded, Buffer.byteLength(ok));
  const tail = Buffer.concat([events, events.subarray(0, 7)]);
  const first = frame(ok);
  fs.writeFileSync(log, Buffer.concat([first, tail]));
  const { decoded, context } = run();
  assert.equal(decoded, Buffer.byteLength(ok), 'decode only the header, even on a torn tail');
  assert.ok(fs.existsSync(session));
  // 首帧读取与用量回填共用扫描器；后者必须得到所有完整帧。
  const ranges = Array.from(context.sessionZstdFrames(Buffer.concat([first, tail])), f => [f.start, f.end]);
  assert.deepEqual(ranges, [[0, first.length], [first.length, first.length + events.length]]);

  const corrupt = frame(wrong);
  corrupt[corrupt.length - 1] ^= 1;
  const invalidUtf8 = Buffer.from(wrong);
  invalidUtf8[invalidUtf8.indexOf('/other') + 1] = 0xff;
  for (const data of [Buffer.alloc(0), corrupt, frame(wrong).subarray(0, -1),
    frame(wrong + ok), frame('bad json\n'), frame(header(123)),
    frame(header('/other', { origin: 'x'.repeat(300000) })),
    Buffer.from(header('/other', { origin: 'x'.repeat(300000) })),
    Buffer.from('{"cwd":"/other"'), invalidUtf8, frame(invalidUtf8)]) {
    fs.writeFileSync(log, data);
    assert.ok(run().read <= 256 * 1024);
    assert.ok(fs.existsSync(session), 'uncertain header must not move a session');
  }
  fs.writeFileSync(log, zlib.zstdCompressSync(wrong));
  run({ failRead: true });
  assert.ok(fs.existsSync(session));
  const plain = path.join(session, 'session.jsonl');
  fs.rmSync(log);
  fs.writeFileSync(plain, ok + 'x'.repeat(1024 * 1024));
  assert.equal(run().read, 8192);
  assert.ok(fs.existsSync(session));
  fs.writeFileSync(plain, wrong);
  fs.writeFileSync(log, first);
  run({ shortRead: 1 });
  assert.ok(fs.existsSync(session), 'prefer the newest generation');

  const large = header('/other', { origin: Array.from({ length: 400 }, (_, i) =>
    createHash('sha256').update(String(i)).digest('hex')).join('') });
  assert.ok(frame(large).length > 8192);
  for (const [file, data] of [[log, Buffer.concat([frame(large), events])], [log, zlib.zstdCompressSync(wrong)], [plain, Buffer.from(wrong)]]) {
    if (file === plain) fs.rmSync(log);
    fs.writeFileSync(file, data);
    run({ shortRead: 997 });
    assert.ok(!fs.existsSync(session), 'a genuine mismatch must still be isolated');
    const dirs = fs.readdirSync(quarantine);
    assert.equal(dirs.length, 1);
    const moved = path.join(quarantine, dirs[0]);
    assert.deepEqual(fs.readFileSync(path.join(moved, path.basename(file))), data);
    fs.renameSync(moved, session);
  }
  console.log('PASS session header: bounded I/O, frame boundaries, invalid inputs, quarantine');
}

try {
  fs.mkdirSync(session, { recursive: true });
  if (process.argv.includes('--measure')) {
    // 在独立进程里测量，避免构造测试数据抬高 maxRSS 基线。
    fs.copyFileSync(process.argv[3], log);
    const { read, decoded, ms, peakDeltaKiB } = run();
    assert.ok(decoded >= Buffer.byteLength(ok) && fs.existsSync(session));
    console.log(JSON.stringify({ events: 20000, fileBytes: fs.statSync(log).size, read, decoded, ms, peakDeltaKiB }));
  } else if (process.argv.includes('--bench')) {
    fs.writeFileSync(log, frame(ok));
    for (let i = 0; i < 200; i++) {
      let batch = '';
      for (let j = 0; j < 100; j++) {
        const seq = i * 100 + j;
        const content = createHash('sha512').update('event' + seq).digest('hex').repeat(16);
        batch += JSON.stringify({ type: 'assistant/message', seq, time: seq, data: { content } }) + '\n';
      }
      fs.appendFileSync(log, frame(batch));
    }
    execFileSync(process.execPath, [process.argv[1], '--measure', log], { stdio: 'inherit' });
  } else check();
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
