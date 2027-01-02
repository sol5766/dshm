const test = require('node:test');
const assert = require('node:assert/strict');
const { buildInlineScript, createUmlHandle } = require('../lib/uml-handle.cjs');

test('内联脚本：命令与 env 内联，不引用宿主 tmp 路径', () => {
  const s = buildInlineScript({ argv: ['bash', '-c', 'echo hi'], env: { FOO: 'bar' }, cwd: '/tmp', stdio: { stdout: 'pipe', stderr: 'pipe' } });
  assert.match(s, /export FOO='bar'/);
  assert.match(s, /echo hi/);
  assert.ok(!s.includes('/data/storage/el2'), 'guest 看不到宿主路径');
});

test('r70: bash 参数与位置参数保留，不再由 ash 冒充', () => {
  const script = buildInlineScript({ argv: ['bash', '-lc', 'a=(one two); printf "%s" "${a[1]}"', 'arg0'], cwd: '/workspace' });
  assert.match(script, /\/bin\/bash '-lc'/);
  assert.match(script, /'arg0'/);
});

test('非 -c 形态还原为命令行', () => {
  const s = buildInlineScript({ argv: ['/bin/sh', 'script.sh', 'arg'], stdio: {} });
  assert.match(s, /'\/bin\/sh' 'script\.sh' 'arg'/);
});

test('handle done 带 exitCode，合并流只写 stdout 面（不重复 stderr）', async () => {
  const h = createUmlHandle(
    { argv: ['bash', '-c', 'echo hi'], stdio: { stdout: 'pipe', stderr: 'pipe' } },
    async () => ({ exec: async () => ({ stdout: 'hi\n', code: 7 }) }),
  );
  const r = await h.done;
  assert.deepEqual(r, { exitCode: 7, signal: null });
  assert.equal(h.collected.stdout.readFrom().text, 'hi\n');
  assert.equal(h.collected.stderr.readFrom().text, '');
});

test('UML 未就绪时 acquire 失败 → done reject', async () => {
  const h = createUmlHandle(
    { argv: ['bash', '-c', 'x'], stdio: { stdout: 'pipe', stderr: 'pipe' } },
    async () => { throw new Error('UML 会话 8 s 内未就绪'); },
  );
  await assert.rejects(h.done, /未就绪/);
});

test('r66: readFrom 返回 lossy 字段，handle 无 undefined 值字段（无损 JSON）', async () => {
  const h = createUmlHandle(
    { argv: ['bash', '-c', 'echo hi'], stdio: { stdout: 'pipe', stderr: 'pipe' } },
    async () => ({ exec: async () => ({ stdout: 'hi\n', code: 0 }) }),
  );
  await h.done;
  assert.deepEqual(h.collected.stdout.readFrom(), { text: 'hi\n', lossy: false });
  const keys = Object.keys(h).filter((k) => h[k] === undefined);
  assert.deepEqual(keys, [], `handle 含 undefined 字段：${keys.join(',')}`);
});

test('UTF8 收集上限不切破字符，正常结束后流关闭', async () => {
  const h = createUmlHandle(
    { argv: ['sh', '-c', 'x'], stdio: { stdout: { maxBytes: 4 } } },
    async () => ({ exec: async () => ({ stdout: '中😀文', code: 0 }) }),
  );
  await h.done;
  const out = h.collected.stdout.readFrom();
  assert.equal(out.lossy, true);
  /* 第17轮：截断改为"头+尾+说明"，判据从"逐字等于首字符"改成"不切破字符且首尾都在"。 */
  assert.match(out.text, /^中/, '首个字符完整（没被切破）');
  assert.match(out.text, /输出过长：共 1 行/);
  assert.ok(!out.text.includes('\uFFFD'), '不出现替换字符');
});

test('取消会结算 handle 且不消费迟到输出', async () => {
  let finish;
  const result = new Promise((resolve) => { finish = resolve; });
  const h = createUmlHandle(
    { argv: ['sh', '-c', 'x'], stdio: { stdout: 'pipe' } },
    async () => ({ exec: () => result }),
  );
  h.terminate();
  assert.deepEqual(await h.done, { exitCode: null, signal: 'SIGTERM' });
  await h.waitForExit();
  finish({ stdout: 'late', code: 0 });
  await new Promise(setImmediate);
  assert.equal(h.collected.stdout.readFrom().text, '');
  assert.equal(h.stdout.writableEnded, true);
});

test('已完成handle的terminate与abort不影响共享session后续命令', async () => {
  const controller = new AbortController();
  let stopCount = 0;
  let finishSecond;
  let calls = 0;
  const session = {
    exec: async () => ++calls === 1 ? { stdout: 'first', code: 0 }
      : new Promise((resolve) => { finishSecond = resolve; }),
    cancel: () => { stopCount++; },
  };
  const first = createUmlHandle({ argv: ['sh', '-c', 'first'], signal: controller.signal }, async () => session);
  await first.done;
  const second = createUmlHandle({ argv: ['sh', '-c', 'second'] }, async () => session);
  await new Promise(setImmediate);
  first.terminate();
  first.terminateForHostExit();
  controller.abort();
  assert.equal(stopCount, 0);
  finishSecond({ stdout: 'second', code: 0 });
  assert.deepEqual(await second.done, { exitCode: 0, signal: null });
});

test('执行失败结算后terminate不再停止共享session', async () => {
  let stopCount = 0;
  const handle = createUmlHandle({ argv: ['sh', '-c', 'failed'] }, async () => ({
    exec: async () => { throw new Error('执行失败'); },
    cancel: () => { stopCount++; },
  }));
  await assert.rejects(handle.done, /执行失败/);
  handle.terminate();
  assert.equal(stopCount, 0);
});

test('上层AbortSignal取消在途无限期命令并关闭流，只终止一次', async () => {
  const controller = new AbortController();
  let started;
  const running = new Promise((resolve) => { started = resolve; });
  let finish;
  let stopCount = 0;
  const handle = createUmlHandle({ argv: ['sh', '-c', 'long'], signal: controller.signal,
    stdio: { stdout: 'pipe', stderr: 'pipe' } }, async () => ({
    exec: () => { started(); return new Promise((resolve) => { finish = resolve; }); },
    cancel: () => { stopCount++; },
  }));
  await running;
  controller.abort();
  assert.deepEqual(await handle.done, { exitCode: null, signal: 'SIGTERM' });
  await handle.waitForExit();
  handle.terminate();
  assert.equal(stopCount, 1);
  assert.equal(handle.stdout.writableEnded, true);
  assert.equal(handle.stderr.writableEnded, true);
  finish({ stdout: '迟到结果', code: 0 });
  await new Promise(setImmediate);
  assert.equal(handle.collected.stdout.readFrom().text, '');
});

test('acquire之前取消不执行命令也不终止迟到的共享session', async () => {
  const controller = new AbortController();
  let acquired;
  let execCount = 0;
  let stopCount = 0;
  const session = {
    exec: async () => { execCount++; return { stdout: '', code: 0 }; },
    cancel: () => { stopCount++; },
  };
  const handle = createUmlHandle({ argv: ['sh', '-c', 'never'], signal: controller.signal },
    () => new Promise((resolve) => { acquired = resolve; }));
  await new Promise(setImmediate);
  controller.abort();
  assert.deepEqual(await handle.done, { exitCode: null, signal: 'SIGTERM' });
  acquired(session);
  await new Promise(setImmediate);
  assert.equal(execCount, 0);
  assert.equal(stopCount, 0);
});

test('r66: uml-exec 不含 const backend + backend=null 的赋值错误', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'uml-exec.cjs'), 'utf8');
  assert.match(src, /const backend\s*=\s*createUmlBackend/);
  assert.doesNotMatch(src, /\bbackend\s*=\s*null/, '闭包后端不可被置空');
});

test('第17轮: 超限输出保留头+尾并标注总行数（不再只留开头，也不全量返回）', async () => {
  const lines = Array.from({ length: 600 }, (_, i) => `line-${i}`).join('\n');
  const h = createUmlHandle(
    { argv: ['bash', '-c', 'seq 600'], stdio: { stdout: 'capture', stderr: 'capture' } },
    async () => ({ exec: async () => ({ stdout: lines, code: 0 }) }),
  );
  /* 显式给一个小上限：不依赖 stdio 模式的具体采集口径。 */
  h.collected.stdout.maxBytes = 4096;
  await h.done;
  await h.waitForExit();
  const out = h.collected.stdout.readFrom();
  assert.equal(out.lossy, true);
  assert.equal(out.totalLines, 600);
  assert.match(out.text, /^line-0/, '头部必须保留（能看出命令从哪开始）');
  assert.match(out.text, /line-599$/, '尾部必须保留（错误摘要通常在最后）');
  assert.match(out.text, /输出过长：共 600 行/, '截断处必须说明总量，不能静默丢');
  /*
   * 中间被省略：头部约到 1/4、尾部从约 3/4 开始 ⇒ 中段（line-400 附近）一定不在。
   * 不拿"整段里没有 line-300"当判据 —— 头部本来就能包含到 line-300。
   */
  const marker = out.text.indexOf('…[dshm] 输出过长');
  const headPart = out.text.slice(0, marker);
  const tailPart = out.text.slice(out.text.indexOf('…\n', marker) + 2);
  assert.ok(headPart.length > 0 && tailPart.length > 0, '头尾两段都在');
  assert.ok(!headPart.includes('line-500') && !tailPart.includes('line-100'),
    '中段确实被省略（不是全量返回）');
  assert.match(out.text, /中间省略约 \d+ 行/, '省略量要报出来，便于判断是否改读文件');
});

test('第17轮: 未超限输出逐字返回且不标注（对照臂）', async () => {
  const h = createUmlHandle(
    { argv: ['bash', '-c', 'echo hi'], stdio: { stdout: 'capture', stderr: 'capture' } },
    async () => ({ exec: async () => ({ stdout: 'hi\n', code: 0 }) }),
  );
  h.collected.stdout.maxBytes = 4096;
  await h.done;
  await h.waitForExit();
  const out = h.collected.stdout.readFrom();
  assert.equal(out.lossy, false);
  assert.equal(out.text, 'hi\n');
});

/* ── 第25轮：解包闸门 + 排队取消三态 ─────────────────────────────────────── */

const { UmlSession } = require('../lib/uml-session.cjs');

test('第25轮 P1: 解包闸门拒绝时 done 以 126 结算，诊断写 stderr 面', async () => {
  const previous = process.env.DSHM_UML_EXTRACT_MAX_BYTES;
  process.env.DSHM_UML_EXTRACT_MAX_BYTES = '10';
  try {
    const listing = '-rw-r--r-- root/root  999999 2026-12-03 10:00 big.bin\n';
    const session = {
      profile: 'hostfs',
      authorizedRoot: '/authorized',
      exec: async (cmd) => (cmd.startsWith('tar -tv') ? { stdout: listing, code: 0 } : { stdout: '', code: 0 }),
    };
    const h = createUmlHandle(
      { argv: ['sh', '-c', 'tar xzf /authorized/a.tgz'], cwd: '/authorized', stdio: { stdout: 'pipe', stderr: 'pipe' } },
      async () => session,
    );
    assert.deepEqual(await h.done, { exitCode: 126, signal: null });
    await h.waitForExit();
    const text = h.collected.stderr.readFrom().text;
    assert.match(text, /解包闸门拦截/);
    assert.match(text, /DSHM_UML_EXTRACT_MAX_BYTES=10/);
    assert.equal(h.collected.stdout.readFrom().text, '', '策略拒绝不是命令输出，不写 stdout 面');
    assert.equal(h.stderr.writableEnded, true);
  } finally {
    if (previous === undefined) delete process.env.DSHM_UML_EXTRACT_MAX_BYTES;
    else process.env.DSHM_UML_EXTRACT_MAX_BYTES = previous;
  }
});

test('第25轮 P1: 闸门放行时命令照常执行（不因加闸门改变正常路径）', async () => {
  const listing = '-rw-r--r-- root/root  5 2026-12-03 10:00 tiny\n';
  const calls = [];
  const session = {
    profile: 'hostfs',
    authorizedRoot: '/authorized',
    exec: async (cmd) => { calls.push(cmd); return cmd.startsWith('tar -tv') ? { stdout: listing, code: 0 } : { stdout: 'ran\n', code: 0 }; },
  };
  const h = createUmlHandle(
    { argv: ['sh', '-c', 'tar xzf /authorized/a.tgz'], cwd: '/authorized', stdio: { stdout: 'pipe' } },
    async () => session,
  );
  assert.deepEqual(await h.done, { exitCode: 0, signal: null });
  assert.equal(calls.length, 2, '先清点后执行');
  assert.match(calls[0], /^tar -tvzf/);
  assert.equal(h.collected.stdout.readFrom().text, 'ran\n');
});

test('第25轮 P2: 排队中的命令取消只出队，共享会话不受影响', async () => {
  let onData = () => {};
  const writes = [];
  /* 真实 UmlSession：第一条命令占用 console（永不主动回应），handle 的命令只能排队。 */
  const session = new UmlSession({
    channel: {
      write: (wire) => { writes.push(wire); },
      onData: (cb) => { onData = cb; },
      close: () => {},
    },
    timeoutMs: 0,
  });
  const first = session.exec('busy-first');
  const controller = new AbortController();
  const handle = createUmlHandle(
    { argv: ['sh', '-c', 'queued-second'], signal: controller.signal, stdio: { stdout: 'pipe' } },
    async () => session,
  );
  await new Promise(setImmediate);
  controller.abort();
  assert.deepEqual(await handle.done, { exitCode: null, signal: 'SIGTERM' });
  assert.equal(session.queue.length, 0, '排队命令已从会话队列摘除');
  assert.equal(session.state, 'busy', '在途的第一条命令不受影响，会话没有被停');
  /* 回应第一条 → 会话恢复 ready，可继续接命令：取消没有留下坏会话。 */
  const nonce = /([0-9a-f]{8})/.exec(writes[0])[1];
  onData(`__DSHM_BEGIN_${nonce}__\nfirst-done\n__DSHM_END_${nonce}__0\n`);
  assert.equal((await first).code, 0);
  assert.equal(session.state, 'ready', '会话照常复用：排队级取消零副作用');
});

test('第25轮 P2: cancelQueued 摘到命令时不再停止会话', async () => {
  const controller = new AbortController();
  let stopCount = 0;
  const handle = createUmlHandle(
    { argv: ['sh', '-c', 'queued'], signal: controller.signal },
    async () => ({
      exec: () => new Promise(() => {}),
      cancelQueued: () => true, // 模拟"还在队列里"
      cancel: () => { stopCount += 1; },
    }),
  );
  await new Promise(setImmediate);
  controller.abort();
  assert.deepEqual(await handle.done, { exitCode: null, signal: 'SIGTERM' });
  assert.equal(stopCount, 0, '摘除排队命令后不得再停会话');
});

test('第25轮 P2: 运行中的命令取消仍停会话（console 无单命令中断手段）', async () => {
  const controller = new AbortController();
  let stopCount = 0;
  let started;
  const running = new Promise((resolve) => { started = resolve; });
  const handle = createUmlHandle(
    { argv: ['sh', '-c', 'long'], signal: controller.signal },
    async () => ({
      exec: () => { started(); return new Promise(() => {}); },
      cancelQueued: () => false, // 不在队列：在途
      cancel: () => { stopCount += 1; },
    }),
  );
  await running;
  controller.abort();
  assert.deepEqual(await handle.done, { exitCode: null, signal: 'SIGTERM' });
  assert.equal(stopCount, 1, '运行中命令的取消必须停会话，且只停一次');
  handle.terminate();
  assert.equal(stopCount, 1, '重复 terminate 不叠加停');
});
