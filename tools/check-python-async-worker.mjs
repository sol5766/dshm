import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import bridge from '../hostcore/app/python-bridge-async.cjs';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'python-process-'));
const root = fs.realpathSync(temp);
const session = path.join(root, 'session');
fs.mkdirSync(session);
const options = { executable: process.env.TEST_PYTHON || 'python3', env: process.env,
  workspace: root, roots: [root] };
const runner = bridge.create(options);
const run = (code, extra = {}) => runner.run({ argv: ['-c', code], timeoutMs: 5000, ...extra });
try {
  const crash = await run('import signal, os; os.kill(os.getpid(), signal.SIGSEGV)');
  assert.equal(crash.rc, '139', JSON.stringify(crash));
  assert.equal((await run('import os; print(os.getcwd())', { sessionRoot: session })).stdout.trim(), session);
  assert.equal((await run('import os; print(os.getcwd())')).stdout.trim(), root);
  fs.writeFileSync(path.join(session, 'script.py'), 'import sys; print(sys.argv[1])');
  assert.equal((await run('', { sessionRoot: session, argv: ['script.py', 'a b'] })).stdout, 'a b\n');
  fs.symlinkSync(root, path.join(session, 'outside'));
  fs.writeFileSync(path.join(root, 'outside.py'), 'print(0)');
  /* 2026-12-11 行为变更：cwd 经 symlink 落到授权根外时不再报错，而是收缩到授权根执行（只收不扩）。 */
  const shrunk = await run('import os; print(os.getcwd())', { sessionRoot: session, cwd: path.join(session, 'outside') });
  assert.equal(shrunk.ok, true);
  assert.equal(shrunk.stdout.trim(), session);
  assert.match((await run('', { sessionRoot: session, argv: ['outside/outside.py'] })).error, /outside workspace/);
  const output = await run('print("x" * 400000)');
  assert.match(output.errStderr, /output limit/);
  assert.ok(output.stdout.length <= 256 * 1024);
  const marker = path.join(root, 'leaked');
  const descendants = 'import os, time\nif os.fork() == 0:\n    time.sleep(1)\n'
    + `    open(${JSON.stringify(marker)}, 'w').close()\n    os._exit(0)\n`;
  assert.equal((await run(descendants + 'time.sleep(5)', { timeoutMs: 350 })).rc, '124');
  assert.equal((await run(descendants)).rc, '0');
  await new Promise(resolve => setTimeout(resolve, 1200));
  assert.ok(!fs.existsSync(marker));
  const abort = new AbortController();
  const pending = run('import time; time.sleep(10)', { signal: abort.signal });
  abort.abort();
  const aborted = await pending;
  assert.match(String(aborted.errStderr || aborted.error || ''), /cancelled/);
  assert.equal((await run('print(42)')).stdout, '42\n');
  const missing = bridge.create({ ...options, executable: path.join(root, 'missing') });
  assert.match((await missing.run({ argv: ['-V'], timeoutMs: 5000 })).error, /ENOENT/);
  /* 并发请求串行排队，不再立即报 Python busy。 */
  const firstSlow = run('import time; time.sleep(0.3); print("first")');
  const secondFast = run('print("second")');
  const [slowOut, fastOut] = await Promise.all([firstSlow, secondFast]);
  assert.equal(slowOut.rc, '0');
  assert.equal(slowOut.stdout, 'first\n');
  assert.equal(fastOut.rc, '0');
  assert.equal(fastOut.stdout, 'second\n');
  const stopping = run('import time; time.sleep(5)');
  runner.shutdown();
  const stopped = await stopping;
  assert.match(String(stopped.errStderr || stopped.error || ''), /host stopped/);
  assert.equal((await run('print(42)')).ok, false);
  console.log('Python subprocess behavior passed');
} finally { runner.shutdown(); fs.rmSync(temp, { recursive: true, force: true }); }
