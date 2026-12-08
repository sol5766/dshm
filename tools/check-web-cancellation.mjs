import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Script, runInNewContext } from 'node:vm';
import { webCancellationClient, webCancellationSource } from './lib/web-cancellation.mjs';

const zip = process.argv[2];
if (!zip) throw new Error('Usage: node tools/check-web-cancellation.mjs <core.zip>');
const source = execFileSync('unzip', ['-p', zip, `*/${webCancellationClient}`], { encoding: 'utf8' });
const patched = webCancellationSource(source);
new Script(patched);
assert.equal(webCancellationSource(patched), patched);
assert.throws(() => webCancellationSource(source.replace(/const interruptible=[^;]+;/, '')), /anchor/);
assert.ok(patched.includes('const interruptible=running&&steeringAvailable&&!primaryStops;'));
assert.ok(patched.includes('stop:()=>{stop(sessionId)}'));
assert.ok(patched.includes('uiSession,stop)'));

const timers = [];
const begin = patched.indexOf('function createDshmWebStop(');
const end = patched.indexOf('\nconst stop=createDshmWebStop', begin);
assert.ok(begin >= 0 && end > begin);
const createStop = runInNewContext(`(${patched.slice(begin, end)})`, {
  setTimeout: (fn, delay) => timers.push({ fn, delay }),
});
const calls = [];
const notices = [];
function binding(id, cancel, running = true) {
  const state = { running, removed: false };
  let notice;
  return {
    session: { getSnapshot: () => state, cancel: () => { calls.push(id); return cancel(); } },
    shell: {
      notify: (level, text) => { notice = { level, text }; notices.push([id, level, text]); },
      notices: { getSnapshot: () => notice, set: value => { notice = value; } },
    },
  };
}

const { promise, resolve } = Promise.withResolvers();
const a = binding('a', () => promise);
const b = binding('b', () => { throw new Error('transport down'); });
const c = binding('c', () => ({ ok: false }));
const idle = binding('idle', () => assert.fail('idle session cancelled'), false);
const bindings = new Map([['a', a], ['b', b], ['c', c], ['idle', idle]]);
const stop = createStop({ binding: id => bindings.get(id) }, b => b.shell, key => key);
const first = stop('a');
assert.equal(stop('a'), first);
assert.equal(stop('idle'), undefined);
assert.equal(stop('missing'), undefined);
await stop('b');
assert.deepEqual(calls, ['a', 'b']);
assert.deepEqual(notices, [['b', 'error', 'input.stopFailed']]);
resolve({ ok: true });
await first;
assert.equal(a.session.getSnapshot().running, true);
assert.equal(stop('a'), first);
assert.deepEqual(calls, ['a', 'b']);
assert.deepEqual(notices.at(-1), ['a', 'info', 'input.stopRequested']);
for (const { fn } of timers.filter(timer => timer.delay === 750)) fn();
const retry = stop('a');
assert.notEqual(retry, first);
await retry;
assert.deepEqual(calls, ['a', 'b', 'a']);
const notice = a.shell.notices.getSnapshot();
const expirations = timers.filter(timer => timer.delay === 2500);
expirations[0].fn();
assert.equal(a.shell.notices.getSnapshot(), notice);
expirations[1].fn();
assert.equal(a.shell.notices.getSnapshot(), null);
const noticeCount = notices.length;
await stop('c');
assert.equal(notices.length, noticeCount);

const stale = stop('b');
bindings.delete('b');
await stale;
assert.deepEqual(calls, ['a', 'b', 'a', 'c']);

const done = binding('done', () => {
  done.session.getSnapshot().running = false;
  return { ok: true };
});
bindings.set('done', done);
await stop('done');
assert.deepEqual(calls, ['a', 'b', 'a', 'c', 'done']);
assert.equal(notices.length, noticeCount);
console.log('Web cancellation checks passed');
