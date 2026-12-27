#!/usr/bin/env node
/** Replay SessionHub history races without network, a device, or real session data. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../appstate/src/main/ets/' + file, import.meta.url), 'utf8');
const hub = read('store/SessionHub.ets');
const trajectory = read('model/Trajectory.ets');
function extract(source, pattern) {
  const match = source.match(pattern);
  assert.ok(match, 'missing source ' + pattern.source);
  return match[0];
}
function compile(source) {
  assert.match(source, /historyLoading\?: boolean;/);
  assert.match(source, /historyLoading: this\.historyLoading,/);
  const methods = ['selectSession', 'selectSubagent', 'openFollowSession', 'cancelFollow', 'bindMobileHost',
    'finishHistoryLoading', 'refreshTrajectoryByPage', 'handleFollowFrame', 'requestFollowResync',
    'reopenSelectedFollow', 'prefetchSessionOnPress', 'cancelPressPrefetch', 'dropPressPrefetch',
    'clearPressPrefetchTimer', 'isPressPrefetchExpired', 'startPressPrefetch', 'finishPressPrefetch',
    'takePressPrefetch'].map(name => extract(source,
    new RegExp('^  (?:private )?(?:async )?' + name + '\\([\\s\\S]*?^  \\}', 'm')));
  const helpers = ['projectHistory', 'historyWithPrefix', 'maxSeqOfRecords', 'appendOrMerge']
    .map(name => extract(source, new RegExp('^function ' + name + '\\([\\s\\S]*?^\\}', 'm')));
  helpers.push(extract(trajectory, /function indexOfItem\([\s\S]*?^\}/m));
  const constants = ['PAGE_FALLBACK_INTERVAL_MS', 'PAGE_MAX_MESSAGES', 'FOLLOW_MAX_MESSAGES',
    'PRESS_PREFETCH_DELAY_MS', 'PRESS_PREFETCH_TTL_MS', 'PRESS_PREFETCH_MIN_INTERVAL_MS']
    .map(name => extract(source, new RegExp('^const ' + name + ': number = \\d+;', 'm')));
  return stripTypeScriptTypes([...constants, ...helpers, 'class Hub {', ...methods, '}', 'new Hub()'].join('\n'));
}

function fixture(code, { cursor = 199, stream = true } = {}) {
  const timers = new Map(), pages = [], streams = [], notifications = [];
  let serial = 0;
  const field = (obj, key) => obj[key];
  const api = runInNewContext(code, {
    setTimeout(fn, ms) { timers.set(++serial, { fn, ms }); return serial; },
    clearTimeout(id) { timers.delete(id); },
    getArray: field, getRecord: field, getString: field, getNumber: field,
    SESSION_FOLLOW_ENDPOINT: 'follow', argsFor: (_, args) => args, EVENT_TURN_END: 'turn/end',
    followSubagentAddress: (parentSessionId, childSessionId, mode) =>
      ({ kind: 'subagent', parentSessionId, childSessionId, mode }),
    sessionPageEndpoint: () => 'page', sessionPagePayload: (id, seq, max) => ({ id, seq, max }),
    projectSessionPage: value => value, projectWireRecords: row => row.items,
    mergeTrajectoryItem: (prior, next) => ({ ...prior, ...next }),
    isKnownEventType: () => true, mayChangeTurnState: () => false,
    mayChangeSessionTitle: () => false, mayChangeSubagentRoster: () => false
  });
  Object.assign(api, {
    selectedSessionId: '', selectedSubagentParentId: '', followEpoch: 0, followResyncs: 0,
    hostRevision: 0, mobileHostId: '', outboxList: [], parkedOutboxes: new Map(),
    trajectoryList: [], historyTimer: -1, historyPageRequest: 0, historyLoading: false,
    unaryReady: true, lastError: '', cursorOfSession: () => cursor,
    pressPrefetch: undefined, pressPrefetchTimer: -1, pressPrefetchGeneration: 0, pressPrefetchLastAt: -1000000,
    record() {}, stopRunWatch() {}, ensurePageFallback() {}, applySessionProjections() {},
    refreshFeedback() {}, refreshSessionScoped() {},
    notify() { notifications.push([api.selectedSessionId, api.historyLoading, api.trajectoryList.length]); },
    conn: {
      openStream(_, args, sink) {
        if (!stream) return undefined;
        streams.push({ args, sink });
        return () => {};
      },
      call(_, args) {
        const reply = Promise.withResolvers();
        pages.push({ ...reply, args });
        return reply.promise;
      }
    }
  });
  const tick = delay => {
    for (const [key, timer] of [...timers]) {
      if (timer.ms <= delay) {
        timers.delete(key);
        timer.fn();
      }
    }
  };
  return { api, streams, pages, notifications, timers, tick };
}

const record = (seq, body = 'live') => ({
  type: 'event', event: { seq, type: 'message' }, items: [{ id: 'item-' + seq, body }]
});
const page = records => ({ ok: true, value: { records } });
const snapshot = records => ({ type: 'snapshot', records });

async function verify(source) {
  const code = compile(source);
  for (const pageFirst of [true, false]) {
    const { api, notifications, pages, streams, timers } = fixture(code);
    const opening = api.selectSession('A');
    assert.deepEqual(notifications[0], ['A', true, 0], 'first synchronous notification');
    await opening;
    assert.equal(api.historyLoading, true, 'subscribe is not first history');
    assert.equal(pages[0].args.max, 200);
    assert.equal(streams[0].args.maxMessages, 60);
    const records = Array.from({ length: 200 }, (_, i) => record(i, 'page'));
    const live = snapshot(records.slice(-60).map(row => record(row.event.seq)));
    if (pageFirst) {
      pages[0].resolve(page(records));
      await nextTurn();
      assert.equal(api.historyLoading, false);
      streams[0].sink.onItem(live);
    } else {
      streams[0].sink.onItem(live);
      assert.equal(api.historyLoading, false);
      streams[0].sink.onItem(record(200, 'new event'));
      pages[0].resolve(page(records));
      await nextTurn();
      assert.equal(api.trajectoryList.at(-1).body, 'new event', 'late page dropped live event');
    }
    assert.equal(api.trajectoryList.length, pageFirst ? 200 : 201, 'preserve the longer history');
    assert.equal(api.trajectoryList[0].body, 'page');
    assert.equal(api.trajectoryList[199].body, 'live', 'live tail takes precedence');
    assert.equal(timers.size, 0);
    const saved = api.trajectoryList;
    await api.selectSession('A');
    assert.equal(streams.length, 1, 'do not reopen a live session');
    streams[0].sink.onEnd();
    await api.selectSession('A');
    assert.equal(api.trajectoryList, saved, 'reconnecting cleared visible rows');
    assert.equal(api.historyLoading, false);
    streams[0].sink.onEnd();
    streams[0].sink.onError('late', 'late');
    assert.ok(api.followCancel, 'old stream terminated new stream');
    assert.equal(api.lastError, '');
  }
  for (const changeHost of [false, true]) {
    const { api, streams, pages, notifications } = fixture(code);
    await api.selectSession('A');
    streams[0].sink.onItem(snapshot([record(1)]));
    if (changeHost) api.bindMobileHost('other');
    else await api.selectSession('B');
    assert.deepEqual(notifications.at(-1).slice(1), [!changeHost, 0]);
    await api.selectSession('A');
    pages[0].resolve(page([record(1, 'stale')]));
    streams[0].sink.onItem(snapshot([record(2)]));
    await nextTurn();
    assert.equal(api.historyLoading, true, 'old generation ended current loading');
    assert.equal(api.trajectoryList.length, 0);
    streams.at(-1).sink.onItem(snapshot([]));
    assert.equal(api.historyLoading, false, 'empty snapshot must finish loading');
  }
  {
    const { api, streams, pages } = fixture(code);
    await api.selectSession('A');
    const pending = api.refreshTrajectoryByPage();
    pages[1].resolve(page([record(1, 'fresh')]));
    await pending;
    pages[0].resolve(page([record(1, 'stale')]));
    await nextTurn();
    assert.equal(api.trajectoryList[0].body, 'fresh', 'earlier page won');
    streams[0].sink.onItem(snapshot([{ items: [{ id: 'tool', name: 'call' }, { id: 'tool', result: 'ok' }] }]));
    assert.equal(api.trajectoryList.length, 1);
    assert.equal(api.trajectoryList[0].name + ':' + api.trajectoryList[0].result, 'call:ok');
  }
  {
    const { api, streams, tick } = fixture(code, { cursor: -1 });
    await api.selectSubagent('parent', 'child', 'continuable');
    streams[0].sink.onItem(snapshot([record(1)]));
    streams[0].sink.onItem(record(3));
    assert.equal(api.selectedSessionId, 'child', 'resync cleared selection');
    tick(300);
    assert.equal(streams[1].args.address.parentSessionId, 'parent');
    assert.equal(api.trajectoryList.length, 1);
    streams[1].sink.onItem(record(4));
    await api.selectSession('other');
    tick(300);
    assert.equal(api.selectedSessionId, 'other');
    assert.equal(streams.length, 3);
    tick(10000);
    assert.equal(api.historyLoading, false, 'silent stream must time out');
  }
  for (const response of [page([]), { ok: false }, undefined]) {
    const { api, pages } = fixture(code, { stream: false });
    await api.selectSession('A');
    if (response) pages[0].resolve(response);
    else pages[0].reject(new Error('unavailable'));
    await nextTurn();
    assert.equal(api.historyLoading, false, 'empty or failed page must finish loading');
  }
  const { api, streams } = fixture(code, { cursor: -1 });
  await api.selectSession('A');
  streams[0].sink.onError('failure', 'failure');
  assert.equal(api.historyLoading, false);
}

await verify(hub);
if (process.argv.includes('--self-test')) {
  await assert.rejects(verify(hub.replace('this.historyLoading = true;', 'this.historyLoading = false;')),
    /first synchronous notification/);
  await assert.rejects(verify(hub.replace('historyWithPrefix(this.trajectoryList, items)', 'items')),
    /preserve the longer history/);
  await assert.rejects(verify(hub.replace('epoch !== this.followEpoch || request !== this.historyPageRequest || ', '')),
    /old generation ended current loading/);
}
console.log('PASS history loading, page/follow ordering, reconnect and stale responses');
