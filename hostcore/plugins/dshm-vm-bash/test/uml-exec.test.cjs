/**
 * P2 纯逻辑测试：console 边界协议 + 会话串行/超时。
 * 运行：node --test hostcore/plugins/dshm-vm-bash/test/uml-exec.test.cjs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { encodeCommand, ConsoleDecoder } = require('../lib/uml-exec-protocol.cjs');

test('encode: 单进程内自带 BEGIN/END，末尾带退出码标记', () => {
  const { wire, marker } = encodeCommand('ls /tmp', { index: 0 });
  /* 【2026-12-01】只起一个 sh -c：BEGIN、用户命令、END 都在同一脚本里（减少 UML �� fork）。 */
  /* 【2026-12-01 第二次降 fork】console 本身是持久 sh，不再套 /bin/sh -c。 */
  assert.equal(wire.startsWith('/bin/sh -c'), false, '不应再有外层 sh -c（多一次 fork）');
  assert.equal((wire.match(/printf /g) || []).length >= 2, true);
  assert.ok(wire.includes("'ls /tmp'"));
  assert.ok(wire.includes('2>&1'));
  /*
   * 【2026-12-01】BEGIN/END 必须**拆开拼**：console 会回显整条 wire，
   * 若写死完整标记，回显会伪造一个"假 BEGIN/END"，导致命令输出重复。
   */
  assert.ok(!wire.includes('__DSHM_BEGIN_'), '完整 BEGIN 不得出现在 wire 里（防回显伪造）');
  assert.ok(!wire.includes(marker), '完整 END 标记不得出现在 wire 里（防回显伪造）');
  const { nonce } = encodeCommand('ls /tmp');
  assert.match(nonce, /^[0-9a-f]{8}$/, 'nonce 是 8 位十六进制');
  assert.ok(wire.includes('%d'));
  /* 不允许再出现"命令作为独立 sh -c 参数"的旧形态（那会多 fork 一次）。 */
  assert.ok(!wire.includes('/bin/sh -c'), '整条 wire 不得出现 sh -c');
  /* eval 包住用户命令：语法错误不会中断脚本，END 标记必达。 */
  assert.ok(wire.includes('eval '));
});

test('encode: 两条命令的 nonce 不同（防止命令自身输出撞标记）', () => {
  const a = encodeCommand('echo hi', { index: 0 });
  const b = encodeCommand('echo hi', { index: 1 });
  assert.notEqual(a.nonce, b.nonce);
});

test('encode: 空命令直接拒绝，不产生半条协议', () => {
  assert.throws(() => encodeCommand(''), /empty command/);
  assert.throws(() => encodeCommand(null), /empty command/);
});

test('decode: 完整标记返回输出与退出码', () => {
  const d = new ConsoleDecoder();
  const { marker, begin, nonce } = encodeCommand('x');
  d.expect(nonce);
  const out = d.push(`noise\n${begin}hello\n${marker}0\n`);
  assert.equal(out.code, 0);
  assert.equal(out.output, 'hello\n');
});

test('decode: 非零退出码原样带回', () => {
  const d = new ConsoleDecoder();
  const { marker, begin, nonce } = encodeCommand('false');
  d.expect(nonce);
  assert.equal(d.push(`${begin}${marker}1\n`).code, 1);
});

test('decode: 用户 NUL、提示符和 ANSI 逐字保留', () => {
  const d = new ConsoleDecoder();
  const { marker, begin, nonce } = encodeCommand('x');
  d.expect(nonce);
  const text = '\u0000out\u0000\n# > \x1b[6n\x1b[31m用户\x1b[0m';
  const out = d.push(Buffer.from(`${begin}${text}${marker}0\n`));
  assert.equal(out.code, 0);
  assert.equal(out.output, text);
});

test('decode: 标记跨 chunk 到达时也能拼出来（不猜结束）', () => {
  const d = new ConsoleDecoder();
  const { marker, begin, nonce } = encodeCommand('x');
  d.expect(nonce);
  const whole = `${begin}abc\n${marker}0\n`;
  assert.equal(d.push(whole.slice(0, 10)), null, '半截不得结束命令');
  const out = d.push(whole.slice(10));
  assert.equal(out.code, 0);
  assert.equal(out.output.slice(-4), 'abc\n');
});

test('decode: 形如标记的输出会被解析出来，但 nonce 不同 ⇒ 由调用方拒绝（不是解码器猜）', () => {
  const d = new ConsoleDecoder();
  const { marker, begin, nonce } = encodeCommand('x');
  d.expect(nonce);
  const out = d.push(`${begin}__DSHM_END_deadbeef__0\nreal\n${marker}0\n`);
  assert.equal(out.nonce, nonce);
  assert.equal(out.output, '__DSHM_END_deadbeef__0\nreal\n');
});

test('decode: 一次到达两条命令的结果时逐条返回，剩余留在缓冲', () => {
  const d = new ConsoleDecoder();
  const a = encodeCommand('a', { index: 6 });
  const b = encodeCommand('b', { index: 7 });
  d.expect(a.nonce);
  const first = d.push(`${a.begin}one\n${a.marker}0\nold-noise\n`);
  assert.equal(first.code, 0);
  assert.equal(first.output, 'one\n');
  d.expect(b.nonce);
  const second = d.push(`${b.begin}two\n${b.marker}3\n`);
  assert.equal(second.code, 3);
  assert.equal(second.output, 'two\n');
});

test('decode: 缓冲有上限，长会话不会被无标记输出撑爆', () => {
  const d = new ConsoleDecoder();
  d.push('x'.repeat(10000));
  assert.ok(d.buffer.length <= 4096);
});

test('reset: 超时后丢弃残留，不污染下一条命令', () => {
  const d = new ConsoleDecoder();
  d.push('partial output');
  d.reset();
  const { marker, begin, nonce } = encodeCommand('x');
  d.expect(nonce);
  assert.equal(d.push(`${begin}${marker}0\n`).output, '');
});

const { UmlSession } = require('../lib/uml-session.cjs');

/** 假 console：写入的命令回显 + 立即产生结果；可配置延迟/乱序/超时。 */
function fakeChannel(handler) {
  let onData = () => {};
  const writes = [];
  return {
    writes,
    write(s) { writes.push(s); handler(s, (out) => onData(out)); },
    onData(cb) { onData = cb; },
    close() {},
  };
}

const reply = (s, emit, { code = 0, extra = '' } = {}) => {
  /* wire 里的标记是拆开拼的（防回显伪造），只按 8 位 nonce 取。 */
  const m = /([0-9a-f]{8})/.exec(s);
  emit(`__DSHM_BEGIN_${m[1]}__\n${extra}out:${s.length}\n__DSHM_END_${m[1]}__${code}\n`);
};

test('exec: 单条命令拿到输出与退出码', async () => {
  const ch = fakeChannel((s, emit) => reply(s, emit, { code: 0 }));
  const s = new UmlSession({ channel: ch });
  const r = await s.exec('echo hi');
  assert.match(r.stdout, /^out:/);
  assert.equal(r.code, 0);
});

test('exec: 非零退出码原样返回', async () => {
  const ch = fakeChannel((s, emit) => reply(s, emit, { code: 42 }));
  const s = new UmlSession({ channel: ch });
  assert.equal((await s.exec('false')).code, 42);
});

test('exec: 并发调用被串行化，且各自拿到自己的结果', async () => {
  const ch = fakeChannel((s, emit) => setTimeout(() => reply(s, emit), 5));
  const s = new UmlSession({ channel: ch });
  const [a, b, c] = await Promise.all([s.exec('a'), s.exec('b'), s.exec('c')]);
  assert.equal(ch.writes.length, 3);
  for (const r of [a, b, c]) assert.equal(r.code, 0);
  assert.ok(ch.writes[0].includes('a'), '第一条先发');
});

test('exec: 非本命令的 nonce 被忽略，不提前结束', async () => {
  const ch = fakeChannel((s, emit) => {
    emit('noise __DSHM_END_deadbeef__0\n');   // 噪声
    reply(s, emit);                            // 真结果
  });
  const s = new UmlSession({ channel: ch });
  const r = await s.exec('x');
  assert.match(r.stdout, /out:/);
});

test('exec: 超时 reject 并把会话判死（不再复用）', async () => {
  const ch = fakeChannel(() => {}); // 永不回应
  const s = new UmlSession({ channel: ch, timeoutMs: 30 });
  await assert.rejects(s.exec('hang'), /uml exec timeout/);
  assert.equal(s.state, 'failed');
  await assert.rejects(s.exec('again'), /session is failed/);
});

test('exec: timeoutMs=0 跨过15秒仍等待且串行执行', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const replies = [];
  const ch = fakeChannel((wire, emit) => replies.push(() => reply(wire, emit)));
  const s = new UmlSession({ channel: ch, timeoutMs: 0 });
  let finished = false;
  const first = s.exec('long-build').then((result) => { finished = true; return result; });
  const second = s.exec('next');
  t.mock.timers.tick(60000);
  await Promise.resolve();
  assert.equal(finished, false);
  assert.equal(s.state, 'busy');
  assert.equal(s.pending.timer, null, '无限期命令不应创建定时器');
  assert.equal(ch.writes.length, 1);
  replies[0]();
  assert.equal((await first).code, 0);
  assert.equal(ch.writes.length, 2);
  replies[1]();
  assert.equal((await second).code, 0);
  assert.equal(s.state, 'ready');
});

test('exec: 显式超时拒绝队列、清理pending且拒绝迟到结果', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let respond;
  const ch = fakeChannel((wire, emit) => { respond = () => reply(wire, emit); });
  const s = new UmlSession({ channel: ch, timeoutMs: 15000 });
  const results = Promise.allSettled([s.exec('hang'), s.exec('queued')]);
  t.mock.timers.tick(14999);
  assert.equal(s.state, 'busy');
  t.mock.timers.tick(1);
  for (const result of await results) {
    assert.equal(result.status, 'rejected');
    assert.equal(result.reason.code, 'uml-timeout');
  }
  assert.equal(s.pending, null);
  assert.equal(s.queue.length, 0);
  respond();
  assert.equal(s.state, 'failed');
  assert.equal(ch.writes.length, 1, '超时不能执行排队命令');
});

test('stop: 发 poweroff、拒掉在途与排队，状态为 stopped', async () => {
  const ch = fakeChannel(() => {});
  const s = new UmlSession({ channel: ch, timeoutMs: 1000 });
  const inflight = s.exec('a');
  const queued = s.exec('b');
  await s.stop();
  await assert.rejects(inflight, /stopped/);
  await assert.rejects(queued, /stopped/);
  assert.equal(s.state, 'stopped');
  assert.ok(ch.writes.some((w) => w.includes('poweroff -f')));
});


test('后端退出：在途命令立即 reject 且带 console 尾部，不等 15s', async () => {
  const ch = fakeChannel(() => {});
  const s = new UmlSession({ channel: ch, timeoutMs: 30000 });
  const p = s.exec('hang');
  s.onExit('UML_SHELL_EXIT=1\npanic-ish tail');
  await assert.rejects(p, /UML console closed while waiting for command.*UML_SHELL_EXIT=1/);
  assert.equal(s.state, 'failed');
});

test('r67: 启动完成后首条及后续命令仍写入同一 backend', async (t) => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const filename = require.resolve('../lib/uml-exec.cjs');
  const localRequire = createRequire(filename);
  const source = fs.readFileSync(filename, 'utf8');
  const listeners = new Set();
  const writes = [];
  let stopped = 0;
  let created = 0;
  let protocolEntered = false;
  let delayedReply;
  const emit = (text) => {
    for (const listener of [...listeners]) listener(text);
  };
  const backend = {
    async start() {
      setImmediate(() => emit('UML_SHELL_READY\n'));
      return { consoleFd: 7 };
    },
    onData(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onExit() {},
    enterProtocol() { protocolEntered = true; },
    write(wire) {
      writes.push(wire);
      if (wire.includes('__DSHM_READY_ ECHO__')) {
        assert.equal(protocolEntered, true, '握手发出前必须停止光标响应，不能让迟到的响应污染首条命令');
        setImmediate(() => emit('__DSHM_READY_ECHO__\n'));
        return;
      }
      /*
       * 【2026-12-01】BEGIN/END 标记在 wire 里是**拆开拼**的（D=头 F=尾），
       * 目的是让 console 回显无法伪造完整标记。测试只需拿到 nonce ——
       * 它在 wire 里以 8 位十六进制出现，且每条命令唯一。
       */
      const nonce = /([0-9a-f]{8})/.exec(wire)?.[1] ?? '';
      assert.ok(nonce, 'wire 必须带 8 位 nonce');
      const marker = `__DSHM_END_${nonce}__`;
      const respond = () => emit(`old-handshake\n__DSHM_BEGIN_${nonce}__\nresult-${writes.length - 1}\n${marker}0\nlate-noise\n`);
      if (wire.includes('long-build')) delayedReply = respond;
      else setImmediate(respond);
    },
    async stop() { stopped++; },
  };
  const isolatedModule = { exports: {} };
  // 仅替换后端硬件边界和目录创建；启动、握手、闭包与会话实现均使用实际源码。
  const load = vm.runInThisContext(`(function(require, module, exports) {\n${source}\n})`, { filename });
  load((id) => {
    if (id === './uml-backend.cjs') return { createUmlBackend: () => { created++; return backend; } };
    if (id === 'node:fs') return { mkdirSync() {} };
    return localRequire(id);
  }, isolatedModule, isolatedModule.exports);
  const execution = isolatedModule.exports;
  t.after(() => execution.stopUmlExecution());

  const previousMode = process.env.DSHM_UML_EXEC;
  process.env.DSHM_UML_EXEC = 'diagnostic';
  t.after(() => { if (previousMode === undefined) delete process.env.DSHM_UML_EXEC; else process.env.DSHM_UML_EXEC = previousMode; });
  const started = await execution.startUmlExecution();
  assert.equal(started.consoleFd, 7);
  assert.ok(started.session instanceof UmlSession);
  assert.equal(execution.getUmlSession(), started.session);
  assert.equal(started.session.state, 'ready');
  assert.equal(writes.length, 1, '启动完成时已完成回显握手');
  assert.deepEqual(await started.session.exec('printf first'), { stdout: 'result-1\n', code: 0 });
  assert.deepEqual(await started.session.exec('printf second'), { stdout: 'result-2\n', code: 0 });
  assert.equal(created, 1);
  assert.equal(writes.length, 3, '握手和两条命令均到达同一后端');
  assert.match(writes[1], /printf first/);
  assert.match(writes[2], /printf second/);
  assert.equal(started.session.timeoutMs, 0, '对外生产会话不能保留自检的15秒限制');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const long = started.session.exec('long-build');
  t.mock.timers.tick(60000);
  await Promise.resolve();
  assert.equal(started.session.state, 'busy');
  assert.equal(stopped, 0, '长命令不能因15秒或空闲回收误停');
  delayedReply();
  assert.deepEqual(await long, { stdout: 'result-3\n', code: 0 });
  await execution.stopUmlExecution();
  assert.equal(stopped, 1, '停止时仍可访问同一后端');
  assert.equal(execution.getUmlSession(), null);
});

test('decode: 超过 4KB 的分片中文输出完整，超限明确失败', () => {
  const frame = encodeCommand('x');
  const d = new ConsoleDecoder();
  d.expect(frame.nonce);
  const expected = '中文😀\u0000# > \x1b[31m'.repeat(1000);
  const bytes = Buffer.from(`${frame.begin}${expected}${frame.marker}0\n`);
  let result = null;
  for (let i = 0; i < bytes.length; i += 7) result = d.push(bytes.subarray(i, i + 7)) || result;
  assert.equal(result.output, expected);
  const limited = new ConsoleDecoder({ maxOutputBytes: 10 });
  limited.expect(frame.nonce);
  assert.throws(() => limited.push(frame.begin + 'x'.repeat(11)), /未静默截断/);
});

test('decode: GBK 旧编码文件名按中文显示（2026-12-07 方块乱码修复）', () => {
  const frame = encodeCommand('x');
  const d = new ConsoleDecoder();
  d.expect(frame.nonce);
  /* '中文.txt' 的 GBK 字节（中=D6D0 文=CEC4），并故意每 3 字节切一刀把双字节拆开。 */
  const gbk = Buffer.from([0xD6, 0xD0, 0xCE, 0xC4, 0x2E, 0x74, 0x78, 0x74]);
  const bytes = Buffer.concat([Buffer.from(frame.begin, 'utf8'), gbk, Buffer.from(`${frame.marker}0\n`, 'utf8')]);
  let result = null;
  for (let i = 0; i < bytes.length; i += 3) result = d.push(bytes.subarray(i, i + 3)) || result;
  assert.equal(result.output, '中文.txt');
  assert.equal(result.code, 0);
});

test('decode: UTF-8 与 GBK 混排、非法字节不崩溃也不丢字节', () => {
  const frame = encodeCommand('x');
  const d = new ConsoleDecoder();
  d.expect(frame.nonce);
  const mixed = Buffer.concat([
    Buffer.from('目录：', 'utf8'),
    Buffer.from([0xD6, 0xD0]),      /* GBK 中 */
    Buffer.from(' end', 'utf8'),
    Buffer.from([0xFF, 0xFE]),      /* GB18030 也不接受的噪声 */
  ]);
  const bytes = Buffer.concat([Buffer.from(frame.begin, 'utf8'), mixed, Buffer.from(`${frame.marker}3\n`, 'utf8')]);
  const out = d.push(bytes);
  assert.equal(out.code, 3);
  assert.match(out.output, /^目录：中 end/);
  assert.ok(out.output.length > 0, '非法段不得被静默丢弃');
});

test('r68: 真实 sh 中失败 cd、exit、语法错误之后仍可复用主 shell', async (t) => {
  const { spawn } = require('node:child_process');
  const { buildInlineScript } = require('../lib/uml-handle.cjs');
  const child = spawn(process.env.DSHM_TEST_SH || '/bin/sh', [], { stdio: ['pipe', 'pipe', 'pipe'] });
  const s = new UmlSession({ channel: {
    write: (wire) => child.stdin.write(wire),
    onData: (cb) => child.stdout.on('data', cb),
    close: () => child.stdin.end(),
  }, timeoutMs: 3000 });
  const exited = new Promise((resolve) => child.on('close', resolve));
  t.after(async () => { child.stdin.end(); await exited; });
  const bad = await s.exec(buildInlineScript({ argv: ['sh', '-c', 'printf NEVER'], cwd: '/dshm-missing-r68' }));
  assert.equal(bad.code, 127);
  assert.doesNotMatch(bad.stdout, /NEVER/);
  assert.equal((await s.exec('exit 42')).code, 42);
  assert.notEqual((await s.exec('if then')).code, 0);
  assert.deepEqual(await s.exec("printf '# > 中文\\n'; printf '\\033[31mOK\\033[0m'"), {
    stdout: '# > 中文\n\x1b[31mOK\x1b[0m', code: 0,
  });
  assert.equal(child.exitCode, null);
});

test('r68: 工作区能力门控只放行显式 guest 根目录诊断', () => {
  const { umlExecutionDecision } = require('../lib/uml-exec.cjs');
  for (const cwd of [undefined, '', '/storage/Users/currentUser/Download/harness', '/data/private', '/tmp', '/workspace', '/../']) {
    assert.equal(umlExecutionDecision({ cwd }, { state: 'ready' }).take, false);
  }
  assert.equal(umlExecutionDecision({ cwd: '/' }, { state: 'ready' }).take, false);
  assert.equal(umlExecutionDecision({ cwd: '/' }, { state: 'ready', diagnostic: true }).take, true);
  assert.equal(umlExecutionDecision({ cwd: '/' }, { state: 'failed' }).take, false);
  const fs = require('node:fs');
  const index = fs.readFileSync(require('node:path').join(__dirname, '../lib/index.js'), 'utf8');
  assert.match(index, /umlExecutionDecision\(execSpec\)/);
  /* UML-only 2026-12-01：QEMU 回落分支已移除，源码必须不再含旧判据 */
  assert.doesNotMatch(index, /!execOff && umlChoice\.take/);
  assert.doesNotMatch(index, /createVmHandle\(/);
});

test('r70: hostfs仅接管授权根内cwd，不信任任意路径和相似前缀', () => {
  const { authorizedRoot, withinRoot, umlExecutionDecision } = require('../lib/uml-exec.cjs');
  assert.equal(authorizedRoot({ DSHM_PUBLIC_DOWNLOAD: '/' }), '');
  assert.equal(authorizedRoot({ DSHM_PUBLIC_DOWNLOAD: 'relative' }), '');
  const root = '/authorized/workspace';
  for (const cwd of [root, root + '/child']) {
    assert.equal(withinRoot(cwd, root), true);
    assert.equal(umlExecutionDecision({ cwd }, { state: 'ready', profile: 'hostfs', authorizedRoot: root }).take, true);
  }
  for (const cwd of [root + '-other', root + '/../secret', '/', '', undefined]) {
    assert.equal(withinRoot(cwd, root), false);
    assert.equal(umlExecutionDecision({ cwd }, { state: 'ready', profile: 'hostfs', authorizedRoot: root }).take, false);
  }
});

test('r72: 授权(profile=hostfs)与工具链自检解耦；pending 不放行、自检失败不回退放行态', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { umlExecutionDecision } = require('../lib/uml-exec.cjs');
  const root = '/authorized/workspace';
  const cwd = root + '/child';
  // mount 未完成时（hostfs-pending）绝不冒充已授权 —— 防止绕过 hostfs 前提。
  assert.equal(umlExecutionDecision({ cwd }, { state: 'ready', profile: 'hostfs-pending', authorizedRoot: root }).take, false);
  // mount 成功即 hostfs：即便 toolchain=incomplete（自检超时/失败）也必须放行。
  assert.equal(umlExecutionDecision({ cwd }, {
    state: 'ready', profile: 'hostfs', authorizedRoot: root, toolchain: 'incomplete',
  }).take, true);
  // 源码契约：profile 在 mountHostfs 成功后立即置 hostfs，异步自检不得再改 profile。
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'uml-exec.cjs'), 'utf8');
  assert.match(src, /await mountHostfs\(sess, plan\.root, shareFd, 0, withinRoot\(plan\.root, plan\.download\)\);[^}]*sess\.profile = 'hostfs';/,
    'mount 成功后必须立即置 hostfs（授权与自检解耦）');
  assert.match(src, /await verifyWorkspace\(sess, wantNetwork, false\)/);
});

test('startup preparation includes wrappers and omits optional inventory', async () => {
  const { verifyWorkspace } = require('../lib/uml-exec.cjs');
  for (const inventory of [false, true]) {
    let script;
    await verifyWorkspace({ exec(cmd) { script = cmd; return { code: 0, stdout: 'DSHM_HOSTFS_VERIFIED' }; } }, false, inventory);
    assert.match(script, /DSHM_GIT_EOF/);
    assert.match(script, /DSHM_NPX/);
    assert.equal(script.includes('import ssl, sqlite3'), inventory);
  }
});

test('queue time ends at dispatch, execution ends at matching END', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const logs = [], replies = [];
  const s = new UmlSession({ timeoutMs: 0, log: msg => logs.push(msg),
    channel: fakeChannel((wire, emit) => replies.push(() => reply(wire, emit))) });
  const a = s.exec('a'), b = s.exec('b');
  t.mock.timers.tick(30);
  replies[0]();
  t.mock.timers.tick(7);
  replies[1]();
  await Promise.all([a, b]);
  assert.match(logs[0], /queued=0ms exec=30ms/);
  assert.match(logs[1], /queued=30ms exec=7ms/);
});

test('offline npx resolves local binaries and preserves the pnpx compatibility link', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'uml-exec.cjs'), 'utf8');
  // initramfs 里 pnpx 的真实路径是 /usr/local/bin/pnpx（cpio 条目实证）。
  assert.match(src, /ln -sf \/usr\/local\/bin\/pnpx \/usr\/bin\/pnpx/,
    '必须无条件 ln -sf 修好已生成的存量坏 shim（if ! -e 不会自愈）');
  assert.doesNotMatch(src, /exec \/usr\/local\/bin\/pnpx/, 'offline npx must not start pnpx dlx');
  const body = src.split("<<'DSHM_NPX'\",\n")[1].split("      'DSHM_NPX',")[0];
  const script = require('node:vm').runInNewContext(`[${body}]`, { network: false }).join('\n');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'offline-npx-'));
  try {
    const bin = path.join(root, 'node_modules/.bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'tool'), '#!/bin/sh\nprintf "%s" "$1"; exit 23\n', { mode: 0o755 });
    for (const [name, code, message] of [['tool', 23, 'two words'], ['missing', 1, 'offline guest']]) {
      const result = require('node:child_process').spawnSync('/bin/sh', ['-c', script, 'npx', name, 'two words'],
        { cwd: bin, timeout: 2000, encoding: 'utf8' });
      assert.ifError(result.error);
      assert.equal(result.status, code);
      assert.ok((result.stdout + result.stderr).includes(message));
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  assert.doesNotMatch(src, /exec \/usr\/bin\/pnpx/,
    '不得再生成指向 /usr/bin/pnpx（不存在）的坏 shim');
});

test('r70: 授权目录逐级打开，拒绝根目录与父级符号链接', (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { openAuthorizedRoot } = require('../lib/uml-exec.cjs');
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'uml-root-'));
  const root = path.join(base, 'workspace');
  fs.mkdirSync(root);
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const fd = openAuthorizedRoot(root);
  try { assert.equal(fs.fstatSync(fd).ino, fs.statSync(root).ino); }
  finally { fs.closeSync(fd); }
  assert.throws(() => openAuthorizedRoot('/'), /无效授权根/);
  fs.symlinkSync(root, path.join(base, 'linked'));
  assert.throws(() => openAuthorizedRoot(path.join(base, 'linked')), /符号链接/);
  fs.symlinkSync(base, path.join(base, 'parent-link'));
  assert.throws(() => openAuthorizedRoot(path.join(base, 'parent-link/workspace')), /符号链接/);
});

test('r68: 超时同时拒绝排队请求', async () => {
  const s = new UmlSession({ channel: fakeChannel(() => {}), timeoutMs: 20 });
  const alive = setTimeout(() => {}, 1000);
  try {
    const results = await Promise.allSettled([s.exec('hang'), s.exec('queued')]);
    assert.ok(results.every((result) => result.status === 'rejected'));
  } finally { clearTimeout(alive); }
});

/* ── 第25轮：排队级取消（cancelQueued）与运行尾部（outputTail） ───────────── */

test('第25轮 P2: cancelQueued 只摘排队命令，在途命令与会话不受影响', async () => {
  const replies = [];
  const ch = fakeChannel((wire, emit) => replies.push(() => reply(wire, emit)));
  const s = new UmlSession({ channel: ch, timeoutMs: 0 });
  const first = s.exec('first', { cancelToken: 'tok-a' });
  const queued = s.exec('queued', { cancelToken: 'tok-b' });
  assert.equal(s.isRunning('tok-a'), true, 'tok-a 已写入 console 在途');
  assert.equal(s.isRunning('tok-b'), false, 'tok-b 还在排队');
  assert.equal(s.cancelQueued('tok-b'), true, '摘除排队命令');
  await assert.rejects(queued, (error) => error.code === 'uml-cancelled');
  assert.equal(s.queue.length, 0, '队列已清空');
  assert.equal(s.state, 'busy', '在途命令不受影响');
  assert.equal(s.cancelQueued('tok-b'), false, '重复取消返回 false');
  assert.equal(s.cancelQueued('tok-a'), false, '在途命令不在队列里，cancelQueued 不认领');
  replies[0]();
  assert.equal((await first).code, 0);
  assert.equal(s.state, 'ready', '会话照常复用：取消没有停机');
});

test('第25轮 P2: 无 cancelToken 的命令不受 cancelQueued 波及', async () => {
  const replies = [];
  const ch = fakeChannel((wire, emit) => replies.push(() => reply(wire, emit)));
  const s = new UmlSession({ channel: ch, timeoutMs: 0 });
  const first = s.exec('first'); // 无 token（挂载/自检类内部命令的形态）
  const queued = s.exec('queued', { cancelToken: 'tok-b' });
  assert.equal(s.cancelQueued('tok-b'), true);
  await assert.rejects(queued, (error) => error.code === 'uml-cancelled');
  replies[0]();
  assert.equal((await first).code, 0, '无 token 的在途命令正常结算');
});

test('第25轮 P3: outputTail 滚动记录运行输出（含闲置期）并剥掉协议标记', async () => {
  let feed = () => {};
  const writes = [];
  const s = new UmlSession({
    channel: {
      write: (wire) => { writes.push(wire); },
      onData: (cb) => { feed = cb; },
      close: () => {},
    },
    timeoutMs: 0,
  });
  /* 闲置期（无 pending）的输出也要滚动进尾部：后端崩溃前"最后在跑什么"往往就落在这里。 */
  feed('idle-noise-before\n');
  const pending = s.exec('cmd');
  const nonce = /([0-9a-f]{8})/.exec(writes[0])[1];
  feed(`__DSHM_BEGIN_${nonce}__\nrun-output\n__DSHM_END_${nonce}__0\n`);
  assert.deepEqual(await pending, { stdout: 'run-output\n', code: 0 });
  const tail = s.outputTail();
  assert.match(tail, /idle-noise-before/, '闲置期数据不丢');
  assert.match(tail, /run-output/, '运行输出在尾部');
  assert.doesNotMatch(tail, /__DSHM_(?:BEGIN|END)_[0-9a-f]{8}__/, '协议标记剥掉');
  for (let i = 0; i < 500; i += 1) feed(`${'x'.repeat(30)}\n`);
  assert.ok(s._runTail.length <= 8192, '运行尾有上限，长会话不会被撑爆');
});

test('第25轮 P3: 后端退出诊断带实际运行输出尾（而不是握手尾）', async (t) => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const filename = require.resolve('../lib/uml-exec.cjs');
  const localRequire = createRequire(filename);
  const listeners = new Set();
  const exits = new Set();
  const emit = (text) => { for (const listener of [...listeners]) listener(text); };
  const backend = {
    async start() {
      setImmediate(() => emit('UML_SHELL_READY\n'));
      return { consoleFd: 5 };
    },
    onData(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    onExit(cb) { exits.add(cb); return () => exits.delete(cb); },
    enterProtocol() {},
    write(wire) {
      if (wire.includes('__DSHM_READY_ ECHO__')) {
        setImmediate(() => emit('__DSHM_READY_ECHO__\n'));
        return;
      }
      const nonce = /([0-9a-f]{8})/.exec(wire)?.[1] ?? '';
      assert.ok(nonce, 'wire 必须带 8 位 nonce');
      setImmediate(() => emit(`__DSHM_BEGIN_${nonce}__\nRUN_OUTPUT_LINE\n__DSHM_END_${nonce}__0\n`));
    },
    async stop() {},
  };
  const isolatedModule = { exports: {} };
  const load = vm.runInThisContext(`(function(require, module, exports) {\n${fs.readFileSync(filename, 'utf8')}\n})`, { filename });
  load((id) => {
    if (id === './uml-backend.cjs') return { createUmlBackend: () => backend };
    if (id === 'node:fs') return { mkdirSync() {} };
    return localRequire(id);
  }, isolatedModule, isolatedModule.exports);
  const execution = isolatedModule.exports;
  t.after(() => execution.stopUmlExecution());
  const previousMode = process.env.DSHM_UML_EXEC;
  process.env.DSHM_UML_EXEC = 'diagnostic';
  t.after(() => { if (previousMode === undefined) delete process.env.DSHM_UML_EXEC; else process.env.DSHM_UML_EXEC = previousMode; });
  const started = await execution.startUmlExecution();
  await started.session.exec('echo boom');            // 至少跑过一条命令，运行尾非空
  const inflight = started.session.exec('sleep-like'); // 在途命令
  for (const exitListener of [...exits]) exitListener(new Error('worker gone'));
  await assert.rejects(inflight, (error) => {
    assert.match(error.message, /RUN_OUTPUT_LINE/, '退出诊断必须带实际运行输出尾');
    assert.doesNotMatch(error.message, /UML_SHELL_READY/, '不得再拿握手尾充当运行现场');
    return true;
  });
});

test('r69: 默认及未知工件在创建目录和 worker 前拒绝启动，off 优先', async (t) => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const filename = require.resolve('../lib/uml-exec.cjs');
  const localRequire = createRequire(filename);
  let created = 0;
  let mkdir = 0;
  const isolated = { exports: {} };
  const load = vm.runInThisContext(`(function(require, module, exports) {\n${fs.readFileSync(filename, 'utf8')}\n})`, { filename });
  load((id) => {
    if (id === './uml-backend.cjs') return { createUmlBackend: () => { created++; throw new Error('不应创建 worker'); } };
    if (id === 'node:fs') return { readFileSync: () => Buffer.from('hostfs UML_HOSTFS_SLOT_ABI=2'), mkdirSync: () => { mkdir++; } };
    return localRequire(id);
  }, isolated, isolated.exports);
  const previous = process.env.DSHM_UML_EXEC;
  t.after(() => { if (previous === undefined) delete process.env.DSHM_UML_EXEC; else process.env.DSHM_UML_EXEC = previous; });
  delete process.env.DSHM_UML_EXEC;
  assert.equal(isolated.exports.inspectUmlArtifacts().profile, 'unverified');
  await assert.rejects(isolated.exports.startUmlExecution(), /工件能力未核验/);
  process.env.DSHM_UML_EXEC = 'off';
  await assert.rejects(isolated.exports.startUmlExecution(), /DSHM_UML_EXEC=off/);
  assert.equal(created, 0);
  assert.equal(mkdir, 0);
});

test('r69: 诊断后端启动失败必须清理实例', async (t) => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const filename = require.resolve('../lib/uml-exec.cjs');
  const localRequire = createRequire(filename);
  let stopped = 0;
  const isolated = { exports: {} };
  const load = vm.runInThisContext(`(function(require, module, exports) {\n${fs.readFileSync(filename, 'utf8')}\n})`, { filename });
  load((id) => {
    if (id === './uml-backend.cjs') return { createUmlBackend: () => ({ start: async () => { throw new Error('启动探测失败'); }, stop: async () => { stopped++; } }) };
    if (id === 'node:fs') return { mkdirSync() {} };
    return localRequire(id);
  }, isolated, isolated.exports);
  const previous = process.env.DSHM_UML_EXEC;
  process.env.DSHM_UML_EXEC = 'diagnostic';
  t.after(() => { if (previous === undefined) delete process.env.DSHM_UML_EXEC; else process.env.DSHM_UML_EXEC = previous; });
  await assert.rejects(isolated.exports.startUmlExecution(), /启动探测失败/);
  await isolated.exports.stopUmlExecution();
  assert.equal(stopped, 1);
  assert.equal(isolated.exports.getUmlSession(), null);
});

test('r69: 诊断启动中停止、握手退出及重启不遗留会话', async (t) => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const filename = require.resolve('../lib/uml-exec.cjs');
  const localRequire = createRequire(filename);
  const backends = [];
  const isolated = { exports: {} };
  const load = vm.runInThisContext(`(function(require, module, exports) {\n${fs.readFileSync(filename, 'utf8')}\n})`, { filename });
  load((id) => {
    if (id === './uml-backend.cjs') return { createUmlBackend: () => {
      const data = new Set();
      const exits = new Set();
      const be = {
        stopped: 0,
        onData(cb) { data.add(cb); return () => data.delete(cb); },
        onExit(cb) { exits.add(cb); return () => exits.delete(cb); },
        emit(text) { for (const cb of [...data]) cb(text); },
        exit() { for (const cb of [...exits]) cb(new Error('测试退出')); },
        async start() { setImmediate(() => be.emit('UML_SHELL_READY\n')); return { consoleFd: 7 }; },
        write() { setImmediate(() => {
          if (backends.length === 1) be.exit();
          else be.emit('__DSHM_READY_ECHO__\n');
        }); },
        async stop() { if (!be.stopped++) be.exit(); },
      };
      backends.push(be);
      return be;
    } };
    if (id === 'node:fs') return { mkdirSync() {} };
    return localRequire(id);
  }, isolated, isolated.exports);
  const execution = isolated.exports;
  const previous = process.env.DSHM_UML_EXEC;
  process.env.DSHM_UML_EXEC = 'diagnostic';
  t.after(async () => {
    await execution.stopUmlExecution();
    if (previous === undefined) delete process.env.DSHM_UML_EXEC; else process.env.DSHM_UML_EXEC = previous;
  });
  await assert.rejects(execution.startUmlExecution(), /测试退出/);
  assert.equal(backends[0].stopped, 1);
  const starting = execution.startUmlExecution();
  const rejected = assert.rejects(starting, /取消/);
  await Promise.all([execution.stopUmlExecution(), execution.stopUmlExecution()]);
  await rejected;
  assert.equal(execution.getUmlSession(), null);
  const live = await execution.startUmlExecution();
  backends[0].exit();
  assert.equal(execution.getUmlSession(), live.session, '旧后端退出不得清空新会话');
});

test('r69: 插件实际 apply 默认不排程 UML，诊断仅显式启动', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const filename = require.resolve('../lib/index.js');
  const source = fs.readFileSync(filename, 'utf8').replace(/^import[\s\S]*?;\n/gm, '').replace(/^export /gm, '');
  for (const mode of ['', 'off', 'diagnostic']) {
    const timers = [];
    const cleanups = [];
    let starts = 0;
    const deps = {
      process: { env: { DSHM_VM_BASH: 'force', DSHM_UML_EXEC: mode } },
      console: { log() {} },
      umlExecModule: { umlStartupDecision: () => ({ enabled: mode === 'diagnostic', reason: '测试门控' }) },
      umlHandleModule: {},
      umlTerminalModule: { createUmlTerminal: async () => ({}) },
      assetsPresent: () => ({ ok: true }),
      umlAssetsPresent: () => ({ ok: true }),
      umlPocPlan: () => ({ enabled: true }),
      prewarmPlan: () => ({ enabled: false }),
      vmTierProfile: () => ({ tier: 'test' }),
      vmMemoryMib: () => 512,
      startUmlExecution: async () => { starts++; },
      stopUmlExecution: async () => {},
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      clearTimeout() {},
    };
    const apply = vm.compileFunction(source.replace(/const \{ startUmlExecution, stopUmlExecution, waitUmlSession \} = umlExecModule;/, '') + '\nreturn apply;', Object.keys(deps))( ...Object.values(deps));
    const runtime = { spawn() {}, spawnTerminal() {}, terminalEnvironment() {}, resolveExecutable() {} };
    apply({ subprocess: runtime, effect: (fn) => cleanups.push(fn()) });
    assert.equal(timers.length, mode === 'diagnostic' ? 1 : 0);
    for (const timer of timers) { assert.equal(timer.ms, 1500); timer.fn(); }
    assert.equal(starts, mode === 'diagnostic' ? 1 : 0);
    for (const cleanup of cleanups) cleanup();
  }
});

test('r70: 插件按需启动、失败仅回退一次，范围外不启UML', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const filename = require.resolve('../lib/index.js');
  const source = fs.readFileSync(filename, 'utf8').replace(/^import[\s\S]*?;\n/gm, '').replace(/^export /gm, '')
    .replace(/const \{ startUmlExecution, stopUmlExecution, waitUmlSession \} = umlExecModule;/, '');
  for (const scenario of ['success', 'failure', 'execution-error', 'outside', 'shell']) {
    let starts = 0, executed = 0, qemu = 0, resets = 0;
    const live = { exec: async () => {
      executed++;
      if (scenario === 'execution-error') throw new Error('已执行命令失败');
      return { code: 7, stdout: 'UML' };
    } };
    const deps = {
      process: { env: { DSHM_VM_BASH: 'force', DSHM_NATIVE_TERMINAL_ONLY: '1' } },
      console: { log() {} },
      umlExecModule: { umlStartupDecision: () => ({ enabled: true, root: '/allowed', artifacts: { profile: 'hostfs' } }),
        umlExecutionDecision: (spec, active) => ({ take: !!active, reason: '测试未就绪' }), withinRoot: (cwd) => cwd === '/allowed' },
      umlHandleModule: require('../lib/uml-handle.cjs'), umlTerminalModule: require('../lib/uml-terminal.cjs'), translateProgram: (program) => `/bin/${program}`,
      assetsPresent: () => ({ ok: true }),
      umlAssetsPresent: () => ({ ok: true }),
      umlPocPlan: () => ({ enabled: true }), prewarmPlan: () => ({ enabled: false }),
      vmTierProfile: () => ({ tier: 'test' }), vmMemoryMib: () => 512,
      startUmlExecution: async () => { starts++; if (scenario === 'failure') throw new Error('自检失败'); return { session: live }; },
      stopUmlExecution: async () => { resets++; }, waitUmlSession: async () => live,
      createVmHandle: () => { qemu++; return { done: Promise.resolve({ exitCode: 3 }), collected: {
        stdout: { readFrom: (offset) => { assert.equal(offset, 0); return { text: 'QEMU' }; } },
        stderr: { readFrom: () => ({ text: '' }) } } }; },
    };
    const apply = vm.compileFunction(source + '\nreturn apply;', Object.keys(deps))(...Object.values(deps));
    const cleanups = [];
    const runtime = { spawn() { throw new Error('不应交回宿主假壳'); } };
    apply({ subprocess: runtime, effect: (fn) => cleanups.push(fn()) });
    let handle;
    try {
      handle = runtime.spawn({ argv: [scenario === 'shell' ? 'zsh' : 'bash', '-c', 'printf test'],
        cwd: scenario === 'outside' ? '/outside' : '/allowed' });
    } catch (error) {
      /* UML-only：启动失败/范围外/shell 不支持时同步抛错，不回退 QEMU */
      if (scenario === 'outside') {
        assert.match(error.message, /bash 工具不可用|UML/);
        assert.equal(starts, 0);
        assert.equal(qemu, 0, 'UML-only：绝不回退 QEMU');
        for (const cleanup of cleanups) cleanup();
        continue;
      }
      throw error;
    }
    if (scenario === 'execution-error' || scenario === 'failure') {
      await assert.rejects(handle.done, scenario === 'failure' ? /自检失败/ : /已执行命令失败/);
      assert.equal(starts, 1);
      assert.equal(executed, scenario === 'execution-error' ? 1 : 0);
      assert.equal(qemu, 0, 'UML-only：绝不回退 QEMU');
      if (scenario === 'failure') {
        /*
         * 2026-12-25（飞书 #143）：acquire 失败不再默认 stopUmlExecution()。
         * 多会话并发时另一个工作区可能正在启动/执行共享 UML；解析/授权/启动失败由
         * uml-exec 内部在真正坏会话时自行清理，单条 acquire 失败不得连坐共享 VM。
         */
        assert.equal(resets, 0, '单条 acquire 失败不得停掉共享 UML 会话');
      }
      for (const cleanup of cleanups) cleanup();
      continue;
    }
    const done = await handle.done;
    assert.equal(starts, 1);
    assert.equal(executed, 1);
    assert.equal(qemu, 0, 'UML-only：不得回退 QEMU');
    assert.equal(done.exitCode, 7);
    for (const cleanup of cleanups) cleanup();
  }
});

test('uml-handle 脚本不重定向常驻 shell 的 stdin', () => {
  const { buildInlineScript } = require('../lib/uml-handle.cjs');
  const s = buildInlineScript({ argv: ['bash','-c','echo hi'], stdio: {} });
  assert.ok(!s.includes('exec < /dev/null'), '全局重定向会杀死常驻 shell');
});

test('R70 production pins and worker network flag', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const execSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'uml-exec.cjs'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'uml-worker.cjs'), 'utf8');

  assert.ok(execSrc.includes('100259bb131ee5accfe6067bb874d53795a896a11f3187c89e85054612a36ff1'));
  assert.ok(execSrc.includes('9f9e0c2ecd7d672be09c1a6e1706d7ac649ad5e28d8e6a7f64d2a33ed0f0a119'));
  assert.ok(execSrc.includes('HOSTFS_PAIRS.get(kernelSha256) === workerSha256'),
    '必须同时按内核+worker 摘要判定网络能力');
  assert.ok(execSrc.includes('networkReady'), '工件检查必须产出 networkReady 判据');
  assert.ok(execSrc.includes('enableNetwork:'), '必须把网络判据传给 worker');

  // worker 侧必须按 workerData 决定，禁止硬编码 1（旧 worker 会 ENOTSUP）。
  assert.ok(/enable_network:\s*workerData\.enableNetwork\s*===\s*true\s*\?\s*1\s*:\s*0/.test(workerSrc),
    'enable_network 必须由 workerData 决定，回退工件发 0');
  assert.ok(!/enable_network:\s*1\s*,/.test(workerSrc), '不得出现硬编码 enable_network: 1');

  // 工件摘要与放置工具一致。
  const placeSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'tools', 'place-uml-poc-assets.mjs'), 'utf8');
  for (const pin of ['e6bd3cfd7aef4c41fbd690615d5983c75a26d12d575fa8c4c18f21e61dfa7241',
    '7fd555e99d21013e4fc254ab0a3836f46e5e3706c4a09bd9d06becd0755d09a6']) {
    assert.ok(placeSrc.includes(pin) && execSrc.includes(pin));
  }
});

test('production admission requires the registered kernel/worker pair', () => {
  const { inspectUmlArtifacts } = require('../lib/uml-exec.cjs');
  const kernels = ['9f9e0c2ecd7d672be09c1a6e1706d7ac649ad5e28d8e6a7f64d2a33ed0f0a119',
    '7fd555e99d21013e4fc254ab0a3836f46e5e3706c4a09bd9d06becd0755d09a6',
    'c3d0dac1483a89dbfaef397ab24674a29dc17d9e01714dcd76e310326f5d31ba'];
  const workers = ['100259bb131ee5accfe6067bb874d53795a896a11f3187c89e85054612a36ff1',
    'e6bd3cfd7aef4c41fbd690615d5983c75a26d12d575fa8c4c18f21e61dfa7241'];
  const initramfs = 'dcbe4d9706ebdff333a3c93fd478fb85d3a14197515882082c556da272465cfa';
  for (const [k, kernel] of kernels.entries()) {
    for (const [w, worker] of workers.entries()) {
      const digests = [kernel, worker, initramfs];
      const result = inspectUmlArtifacts(() => digests.shift());
      assert.equal(result.profile, k === 0 && w === 0 || k === 1 && w === 1 ? 'hostfs' : 'unverified');
      assert.equal(result.networkReady, k === 1 && w === 1);
    }
  }
});

test('r74: UML 资产"文件在但尺寸不符"不再判缺（第16轮 P0，防 bash 全废）', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-uml-assets-'));
  const libs = path.join(stage, 'libs');
  const resfile = path.join(stage, 'resfile');
  fs.mkdirSync(libs, { recursive: true });
  fs.mkdirSync(resfile, { recursive: true });
  const prev = {
    libs: process.env.DSHM_VM_LIBS, res: process.env.DSHM_VM_RESFILE,
  };
  process.env.DSHM_VM_LIBS = libs;
  process.env.DSHM_VM_RESFILE = resfile;
  try {
    const { umlAssetsPresent, UML_ASSETS } = await import(
      pathToFileURL(path.join(__dirname, '..', 'lib', 'paths.js')).href);
    assert.equal(UML_ASSETS.length, 3);
    assert.equal(UML_ASSETS.find((a) => a.name === 'libuml_shell_worker.so').size, 11754112);
    assert.equal(UML_ASSETS.find((a) => a.name === 'libuml_kernel_image.so').size, 11648320);

    // 三件都在、但尺寸都不等于登记基准（模拟重编后变大）⇒ 必须判齐备
    for (const a of UML_ASSETS) {
      const dir = a.dest === 'libs' ? libs : resfile;
      fs.writeFileSync(path.join(dir, a.name), Buffer.alloc(1024));
    }
    const present = umlAssetsPresent();
    assert.equal(present.ok, true, '文件非空即判齐备，尺寸漂移不再挡接管');
    assert.equal(present.missing.length, 0);
    assert.equal(present.mismatches.length, 3, '三件尺寸漂移都记录进 mismatches');
    assert.equal(present.mismatches[0].expected, 11754112);

    // 对照臂：真缺一件 ⇒ 仍判不齐备
    fs.unlinkSync(path.join(libs, 'libuml_shell_worker.so'));
    const broken = umlAssetsPresent();
    assert.equal(broken.ok, false, '文件不存在仍判缺（门禁有牙）');
    assert.ok(broken.missing.some((p) => p.endsWith('libuml_shell_worker.so')));

    // 对照臂：零字节 ⇒ 判缺（不能把空文件当资产）
    fs.writeFileSync(path.join(libs, 'libuml_shell_worker.so'), Buffer.alloc(0));
    const empty = umlAssetsPresent();
    assert.equal(empty.ok, false, '零字节文件判缺');
  } finally {
    if (prev.libs === undefined) delete process.env.DSHM_VM_LIBS; else process.env.DSHM_VM_LIBS = prev.libs;
    if (prev.res === undefined) delete process.env.DSHM_VM_RESFILE; else process.env.DSHM_VM_RESFILE = prev.res;
    fs.rmSync(stage, { recursive: true, force: true });
  }
});
