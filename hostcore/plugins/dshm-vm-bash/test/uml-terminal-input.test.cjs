const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createUmlTerminal } = require('../lib/uml-terminal.cjs');
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('first wire carries the user command and terminal displays payload before END', async () => {
  const { UmlSession } = require('../lib/uml-session.cjs');
  let emit, wire;
  const s = new UmlSession({ timeoutMs: 0, channel: {
    write(text) { wire = text; }, onData(cb) { emit = cb; },
  } });
  const term = await createUmlTerminal({ argv: ['sh'], cwd: '/allowed' }, async () => s);
  let output = '';
  term.output.on('data', chunk => { output += chunk; });
  await term.write('my-command\r');
  await new Promise(setImmediate);
  assert.match(wire, /my-command/);
  assert.match(wire, /\/allowed/);
  const nonce = /GIN_([0-9a-f]{8})/.exec(wire)[1];
  const marker = `__DSHM_END_${nonce}__`;
  for (const byte of Buffer.from(`noise\n__DSHM_BEGIN_${nonce}__\n中文\r\nprogress${marker}7`)) emit(Buffer.from([byte]));
  assert.equal(output, '$ my-command\r\n中文\r\nprogress');
  assert.equal(s.state, 'busy');
  emit('\n');
  await new Promise(setImmediate);
  assert.equal(output, '$ my-command\r\n中文\r\nprogress\r\n[exit 7]\r\n$ ');
  await term.terminate();
});

test('Input is acknowledged before the guest command completes, with serial execution', async () => {
  const commands = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const terminal = await createUmlTerminal({ argv: ['/bin/sh'] }, async () => ({
    exec: async (cmd) => {
      if (cmd.startsWith('stty')) return { stdout: '', code: 0 };
      commands.push(cmd);
      if (commands.length === 1) await gate;
      return { stdout: String(commands.length), code: 0 };
    },
  }));
  let output = '';
  terminal.output.on('data', (data) => { output += data; });
  await terminal.write('first\r\nsecond\r');
  await flush();
  await new Promise(setImmediate);
  assert.equal(commands.length, 1);
  assert.ok(output.includes('first\r\nsecond\r\n'));
  release();
  await flush();
  assert.equal(commands.length, 2);
  assert.match(commands[0], /first/);
  assert.match(commands[1], /second/);
  await terminal.terminate();
  assert.equal((await terminal.done).signal, 'SIGTERM');
});

test('Input memory is bounded and closed terminals reject new writes', async () => {
  const terminal = await createUmlTerminal({ argv: ['/bin/sh'] }, async () => ({ exec: async () => ({ stdout: '', code: 0 }) }));
  await assert.rejects(terminal.write('x'.repeat(262145)), /队列已满/);
  await terminal.terminate();
  await assert.rejects(terminal.write('echo late\r'), /已结束/);
});
