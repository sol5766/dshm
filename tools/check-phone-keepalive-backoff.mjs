// Execute production lifecycle methods with a controlled clock and deferred system calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const src = readFileSync('phone/src/main/ets/entryability/EntryAbility.ets', 'utf8');
const methods = ['reconcileHandheldKeepAlive', 'releaseHandheldKeepAlive'].map(name => {
  const start = src.indexOf('  private ' + name + '(');
  assert.ok(start > 0);
  return src.slice(start, src.indexOf('\n  }', start) + 4);
});
let now = 100000;
const Phone = vm.runInNewContext(stripTypeScriptTypes('(class {\n' + methods.join('\n') + '\n})'), {
  Date: { now: () => now }, isHandheldForm: () => true,
  DOMAIN: 0, TAG: '', hilog: { info() {}, warn() {} },
});
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup() {
  const requests = [];
  let releases = 0;
  const phone = Object.assign(new Phone(), {
    appBackgrounded: true, handheldKeepAliveHeld: false, keepAliveGeneration: 0,
    keepAliveRetryAfterMs: 0,
    keepAlive: {
      noteBackground() {}, facts: () => ({ userStopped: false }),
      acquire() {
        requests.push(Promise.withResolvers());
        return requests.at(-1).promise;
      },
      async release() { releases++; },
    },
  });
  const poll = () => phone.reconcileHandheldKeepAlive(true);
  function cycle() {
    phone.appBackgrounded = false;
    phone.releaseHandheldKeepAlive();
    now += 5000;
    phone.appBackgrounded = true;
    poll();
  }
  return { phone, requests, poll, cycle, releases: () => releases };
}
{
  const h = setup();
  h.poll();
  h.poll();
  assert.equal(h.requests.length, 1);
  h.requests[0].resolve(true);
  await flush();
  h.cycle();
  assert.equal(h.requests.length, 2, 'normal release must not start failure backoff');
  h.requests[1].resolve(true);
  await flush();
  h.phone.reconcileHandheldKeepAlive(false);
  assert.equal(h.releases(), 2);
  h.phone.keepAlive.facts = () => ({ userStopped: true });
  h.poll();
  assert.equal(h.requests.length, 2);
}
for (const fail of [r => r.resolve(false), r => r.reject(new Error('denied'))]) {
  const h = setup();
  h.poll();
  fail(h.requests[0]);
  await flush();
  now += 29999;
  h.poll();
  assert.equal(h.requests.length, 1);
  now++;
  h.poll();
  assert.equal(h.requests.length, 2);
}
for (const late of [r => r.resolve(true), r => r.resolve(false), r => r.reject(new Error('late'))]) {
  const h = setup();
  h.poll();
  h.cycle();
  h.requests[1].resolve(true);
  await flush();
  late(h.requests[0]);
  await flush();
  assert.equal(h.phone.handheldKeepAliveHeld, true);
  assert.equal(h.releases(), 1);
  h.poll();
  assert.equal(h.requests.length, 2);
}
console.log('PASS phone normal release, failure backoff, user stop and late callbacks');
