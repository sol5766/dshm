// Run the phone reader against the real Host event handler's two projections.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { harness } from './check-task-state-concurrency.mjs';

const host = readFileSync('hostcore/app/main.js', 'utf8');
const src = readFileSync('phone/src/main/ets/entryability/EntryAbility.ets', 'utf8');
const reader = src.match(/  private readCardStateRunning\([^]*?\n  }/)[0];
let task, card;
const read = vm.runInNewContext(stripTypeScriptTypes(
  'new class { context = { filesDir: "/files" }; ' + reader + ' }'), {
  Date: { now: () => 1700000010000 }, PHONE_BOOT_MS: 1699999999000, DOMAIN: 0, TAG: '', hilog: { warn() {} },
  fs: {
    accessSync: p => p.endsWith('/task-state.json') ? task !== undefined : card !== undefined,
    readTextSync: p => p.endsWith('/task-state.json') ? task : card,
  },
});
const running = () => read.readCardStateRunning();
for (const first of ['A', 'B']) {
  const h = harness(host);
  function emit(id, type) {
    const aggregate = h.emit(id, type, 1);
    assert.equal(typeof aggregate?.anyActive, 'boolean', 'host must write an aggregate task state');
    assert.ok(aggregate.updatedAt >= 1699999999000 && aggregate.updatedAt <= 1700000010000,
      'host write must be inside the reader clock window');
    task = JSON.stringify(aggregate);
    card = JSON.stringify({ session: h.current() });
    return running();
  }
  assert.equal(emit('A', 'turn/start'), true);
  assert.equal(emit('B', 'turn/start'), true);
  assert.equal(emit(first, 'turn/end'), true, first + ' ended, another session still running');
  assert.equal(emit(first === 'A' ? 'B' : 'A', 'turn/end'), false);
}
task = '{"anyActive":true,"updatedAt":1}';
assert.equal(running(), false, 'ignore stale prior process');
task = '{';
assert.equal(running(), undefined, 'incomplete write preserves existing decision');
card = '{"session":{"state":"running"}}';
task = '{}';
assert.equal(running(), true, 'legacy task file');
task = undefined;
assert.equal(running(), true, 'card only');
console.log('PASS phone multi-session background decision');
