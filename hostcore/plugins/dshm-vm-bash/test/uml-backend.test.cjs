/**
 * UML 后端握手测试（不依赖 koffi / 真机）。
 *
 * 验证的是**顺序**，不是内核：worker 必须先报 consoleFd，宿主包好 Socket 后回 `go`；
 * 提前 `go` 会漏掉最早的 console 输出（JD §7.5 的坑）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUmlBackend } = require('../lib/uml-backend.cjs');

function harness() {
  const worker = new EventEmitter();
  const posted = [];
  worker.postMessage = (m) => posted.push(m);
  worker.terminate = async () => { worker.terminated = true; };

  const socket = new EventEmitter();
  const written = [];
  socket.write = (s) => written.push(s);
  socket.end = () => { socket.ended = true; };
  socket.destroy = () => { socket.destroyed = true; };

  const backend = createUmlBackend({
    workerData: {},
    spawnWorker: () => worker,
    makeSocket: () => socket,
  });
  return { backend, worker, socket, posted, written };
}

test('start: 先 prepared → 包 Socket → 再发 go', async () => {
  const h = harness();
  const started = h.backend.start();
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  const { consoleFd } = await started;
  assert.equal(consoleFd, 7);
  assert.deepEqual(h.posted, [{ type: 'go' }], 'go 必须在 console 就绪之后才发');
});

test('data 帧被转给订阅者（会话层据此解析标记）', async () => {
  const h = harness();
  const seen = [];
  h.backend.onData((b) => seen.push(String(b)));
  const started = h.backend.start();
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  await started;
  h.socket.emit('data', 'hello\n');
  assert.deepEqual(seen, ['hello\n']);
});

test('协议阶段不把用户 ANSI 输出当作交互握手，也支持退订', async () => {
  const h = harness();
  let seen = 0;
  const off = h.backend.onData(() => seen++);
  const started = h.backend.start();
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  await started;
  h.socket.emit('data', Buffer.from('\x1b[6n'));
  assert.equal(h.written.length, 1);
  h.backend.enterProtocol();
  off();
  h.socket.emit('data', Buffer.from('\x1b[6n'));
  assert.equal(h.written.length, 1);
  assert.equal(seen, 1);
});

test('没有 start 就 write 会报错，而不是静默丢命令', () => {
  const h = harness();
  assert.throws(() => h.backend.write('ls\n'), /console not ready/);
});

test('worker 报错先于 prepared：start reject，且不让上层误以为已就绪', async () => {
  const h = harness();
  const started = h.backend.start();
  h.worker.emit('message', { type: 'error', message: 'EINVAL' });
  await assert.rejects(started, /EINVAL/);
});

test('worker 在 prepared 前退出：start reject 并带退出码（phase=prepare）', async () => {
  const h = harness();
  const started = h.backend.start();
  h.worker.emit('exit', 3);
  /*
   * 2026-12-02 审核修复：旧文案「exited 3」早已不在（改为中文诊断文案），且旧 phase
   * 判据写反会把 prepare 标成 running。断言同时钉住 code 与 phase=prepare，防再次反转。
   */
  await assert.rejects(started, /UML worker 退出（code=3，phase=prepare）/);
});

test('returned 触发 onExit(null)；stop 关闭 socket 并终止 worker', async () => {
  const h = harness();
  const exits = [];
  h.backend.onExit((e) => exits.push(e));
  const started = h.backend.start();
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  await started;
  /* 第17轮：内核正常返回（报告 error=0）仍按"干净退出"处理，不带错误对象。 */
  h.worker.emit('message', { type: 'returned', ms: 1200, report: { version: 4, error: 0, entry: 0, shutdown: 1 } });
  assert.equal(exits.length, 1);
  assert.equal(exits[0], null);
  await h.backend.stop();
  assert.equal(h.socket.ended, true);
  assert.equal(h.socket.destroyed, true);
  assert.equal(h.worker.terminated, true);
});

test('第17轮: READY 前返回必须报错并带上原生 errno，不冒充正常退出', async () => {
  const h = harness();
  const exits = [];
  h.backend.onExit((e) => exits.push(e));
  const started = h.backend.start();
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  await started;
  h.worker.emit('message', {
    type: 'returned', ms: 1,
    report: { version: 4, error: 95, entry: 0, shutdown: 0, errnoName: 'EOPNOTSUPP' },
  });
  assert.equal(exits.length, 1);
  assert.match(exits[0].message, /console 就绪前返回/);
  assert.match(exits[0].message, /error=95 EOPNOTSUPP/);
  assert.equal(h.backend.lastReport.error, 95);
  await h.backend.stop();
});

test('native ENOEXEC and a failed report read have distinct diagnostics', async () => {
  for (const [report, expected] of [
    [{ version: 4, error: 8, errnoName: 'ENOEXEC', entry: -1, shutdown: 0 }, /native-result.*error=8 ENOEXEC/],
    [{ readBytes: -1, received: 0, errno: 11 }, /read-exit-report.*readBytes=-1 received=0\/16 recv_errno=11/],
  ]) {
    const h = harness();
    const started = h.backend.start();
    h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
    await started;
    const exited = new Promise(resolve => h.backend.onExit(resolve));
    h.worker.emit('message', { type: 'returned', ms: 1, report });
    assert.match((await exited).message, expected);
    await h.backend.stop();
  }
});

test('第17轮: worker 阶段错误带 step，日志能看出卡在哪一步', async () => {
  const h = harness();
  const started = h.backend.start();
  h.worker.emit('message', { type: 'error', step: 'load-worker-lib', message: 'Error loading shared library libslirp' });
  await assert.rejects(started, /\[阶段 load-worker-lib\].*libslirp/);
});

test('r69: prepared 前停止立即拒绝启动，重复停止只回收一次', async () => {
  const h = harness();
  let terminated = 0;
  h.worker.terminate = async () => { terminated++; };
  const started = h.backend.start();
  const rejected = assert.rejects(started, /已停止/);
  await Promise.all([h.backend.stop(), h.backend.stop()]);
  await rejected;
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  assert.equal(terminated, 1);
  assert.deepEqual(h.posted, []);
});

test('r69: 退出通知去重且监听器自退订不跳过其他监听器', async () => {
  const h = harness();
  const calls = [];
  const off = h.backend.onExit(() => { calls.push('first'); off(); });
  h.backend.onExit(() => calls.push('second'));
  const started = h.backend.start();
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  await started;
  h.socket.emit('close');
  h.worker.emit('exit', 0);
  assert.deepEqual(calls, ['first', 'second']);
  h.backend.onExit(() => calls.push('late'));
  await Promise.resolve();
  assert.deepEqual(calls, ['first', 'second', 'late']);
  await h.backend.stop();
});

test('entered 记录时间戳（用于冷启动读数）', async () => {
  const h = harness();
  const started = h.backend.start();
  h.worker.emit('message', { type: 'prepared', consoleFd: 7 });
  await started;
  h.worker.emit('message', { type: 'entered', t0: 1234 });
  assert.equal(h.backend.enteredAtMs, 1234);
});
