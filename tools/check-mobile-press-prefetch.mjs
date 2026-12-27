#!/usr/bin/env node
/** Replay press-prefetch races in SessionHub without network, a device, or real session data. */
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
  assert.match(source, /pressPrefetch: HubPressPrefetchEntry \| undefined = undefined;/);
  assert.match(source, /const adopted: HubPressPrefetchEntry \| undefined = this\.takePressPrefetch\(sessionId, cursor\);/);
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

function fixture(code, { cursors = { A: 199, B: 7 }, stream = true, start = 100000 } = {}) {
  const timers = new Map(), pages = [], streams = [], notifications = [];
  let serial = 0;
  let clock = start;
  class FakeDate extends Date {
    static now() { return clock; }
  }
  const field = (obj, key) => obj[key];
  const api = runInNewContext(code, {
    Date: FakeDate,
    setTimeout(fn, ms) {
      const id = ++serial;
      timers.set(id, { fn, ms, due: clock + ms });
      return id;
    },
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
    pressPrefetch: undefined, pressPrefetchTimer: -1, pressPrefetchGeneration: 0,
    pressPrefetchLastAt: -1000000,
    unaryReady: true, lastError: '', cursorOfSession: id => cursors[id] ?? -1,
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
    const target = clock + delay;
    for (;;) {
      let dueKey = -1, due = undefined;
      for (const [key, timer] of timers) {
        if (timer.due <= target && (due === undefined || timer.due < due.due)) {
          due = timer;
          dueKey = key;
        }
      }
      if (due === undefined) break;
      timers.delete(dueKey);
      clock = due.due;
      due.fn();
    }
    clock = target;
  };
  const advance = ms => { clock += ms; };
  return { api, streams, pages, notifications, timers, tick, advance, cursors, now: () => clock };
}

const record = (seq, body = 'live') => ({
  type: 'event', event: { seq, type: 'message' }, items: [{ id: 'item-' + seq, body }]
});
const page = records => ({ ok: true, value: { records } });
const snapshot = records => ({ type: 'snapshot', records });
const pageRecords = Array.from({ length: 200 }, (_, i) => record(i, 'page'));
const liveSnapshot = () => snapshot(pageRecords.slice(-60).map(row => record(row.event.seq)));

async function verify(source) {
  const code = compile(source);

  // 预热命中：按下只预读一页；松手选择后复用同一结果且不重复请求，follow 快照与 page 正常合并。
  {
    const { api, pages, streams, notifications, timers, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    assert.equal(pages.length, 0, 'press must delay prefetch to avoid scroll storms');
    assert.equal(api.selectedSessionId, '', 'press must not select a session');
    tick(80);
    assert.equal(pages.length, 1, 'press should prefetch one page after the short delay');
    assert.equal(pages[0].args.id, 'A');
    assert.equal(pages[0].args.max, 200);
    assert.equal(pages[0].args.seq, 199);
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    assert.equal(api.selectedSessionId, '', 'prefetched page must not select the session');
    assert.equal(api.trajectoryList.length, 0, 'prefetched page must not touch visible trajectory');
    assert.equal(notifications.length, 0, 'prefetch must not notify subscribers');
    // 同目标同主机同游标且未过期：重复按下不再发请求。
    api.prefetchSessionOnPress('A');
    tick(300);
    assert.equal(pages.length, 1, 'fresh prefetch must be reused without duplicate request');
    api.bindMobileHost('');
    tick(300);
    assert.equal(pages.length, 1, 'same host bind must keep fresh prefetch');
    const opening = api.selectSession('A');
    assert.deepEqual(notifications[0], ['A', true, 0], 'selection publishes loading immediately');
    await opening;
    assert.equal(pages.length, 1, 'selection must reuse the prefetched page, not request it again');
    assert.equal(streams.length, 1);
    assert.equal(streams[0].args.maxMessages, 60);
    assert.equal(api.trajectoryList.length, 200, 'prefetched page becomes the initial history');
    assert.equal(api.trajectoryList[0].body, 'page');
    assert.equal(api.historyLoading, false, 'prefetched page already finished history loading');
    streams[0].sink.onItem(liveSnapshot());
    assert.equal(api.historyLoading, false);
    assert.equal(api.trajectoryList.length, 200, 'page 200 + follow 60 merge keeps full history');
    assert.equal(api.trajectoryList[0].body, 'page');
    assert.equal(api.trajectoryList[199].body, 'live', 'live tail takes precedence');
    assert.equal(timers.size, 0, 'no lingering prefetch timers');
  }

  // 未完成：松手后复用仍在途的预读请求；快照和实时事件先到，迟到的页只补前缀。
  {
    const { api, pages, streams, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    assert.equal(pages.length, 1);
    await api.selectSession('A');
    assert.equal(pages.length, 1, 'pending prefetch adopted without a second page request');
    streams[0].sink.onItem(liveSnapshot());
    assert.equal(api.historyLoading, false);
    streams[0].sink.onItem(record(200, 'new event'));
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 201, 'late prefetched page kept the live event');
    assert.equal(api.trajectoryList[0].body, 'page');
    assert.equal(api.trajectoryList[199].body, 'live');
    assert.equal(api.trajectoryList[200].body, 'new event');
    assert.equal(pages.length, 1);
  }

  // 取消：延迟中、在途、已就绪三种情况都必须失效；松手选择回退到正常请求。
  {
    const first = fixture(code);
    first.api.prefetchSessionOnPress('A');
    first.tick(40);
    first.api.cancelPressPrefetch();
    first.tick(300);
    assert.equal(first.pages.length, 0, 'cancel before delay must prevent any request');
  }
  {
    const { api, pages, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    assert.equal(pages.length, 1);
    api.cancelPressPrefetch();
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    await api.selectSession('A');
    assert.equal(pages.length, 2, 'cancelled pending prefetch must not be reused');
    pages[1].resolve(page([record(1, 'fresh')]));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1);
    assert.equal(api.trajectoryList[0].body, 'fresh');
  }
  {
    const { api, pages, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    api.cancelPressPrefetch();
    await api.selectSession('A');
    assert.equal(pages.length, 2, 'cancelled ready prefetch must fall back to a normal request');
    pages[1].resolve(page([record(1, 'fresh')]));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1);
    assert.equal(api.trajectoryList[0].body, 'fresh');
  }

  // 换目标 / 游标变化 / 滚屏限流：不匹配或过期的预读不得复用，也不得每行都发请求。
  {
    const { api, pages, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(40);
    api.prefetchSessionOnPress('B');
    tick(40);
    api.prefetchSessionOnPress('A');
    tick(40);
    api.cancelPressPrefetch();
    tick(300);
    assert.equal(pages.length, 0, 'scrolling across rows must not issue prefetch requests');
  }
  {
    const { api, pages, tick, advance } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    assert.equal(pages.length, 1);
    api.prefetchSessionOnPress('B');
    tick(80);
    assert.equal(pages.length, 1, 'rapid target change is throttled instead of firing per row');
    advance(200);
    api.prefetchSessionOnPress('B');
    tick(80);
    assert.equal(pages.length, 2, 'throttled press can prefetch after the interval');
    assert.equal(pages[1].args.id, 'B');
  }
  {
    const { api, pages, tick, cursors } = fixture(code);
    await api.selectSession('B');
    pages[0].resolve(page([record(1, 'other')]));
    await nextTurn();
    api.prefetchSessionOnPress('A');
    tick(80);
    pages[1].resolve(page(pageRecords));
    await nextTurn();
    cursors.A = 250;
    await api.selectSession('A');
    assert.equal(pages.length, 3, 'cursor mismatch must fall back to a normal request');
    assert.equal(pages[2].args.seq, 250);
    pages[2].resolve(page([record(2, 'fresh')]));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1);
    assert.equal(api.trajectoryList[0].body, 'fresh');
  }
  {
    const { api, pages, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    await api.selectSession('B');
    assert.equal(pages.length, 2, 'switching target must drop the previous prefetch');
    assert.equal(pages[1].args.id, 'B');
  }

  // 过期：就绪与在途结果超过 TTL 后都不复用，且旧响应不会覆盖新结果。
  {
    const { api, pages, tick, advance } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    advance(2101);
    await api.selectSession('A');
    assert.equal(pages.length, 2, 'expired prefetch must fall back to a normal request');
    pages[1].resolve(page([record(1, 'fresh')]));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1);
    assert.equal(api.trajectoryList[0].body, 'fresh');
  }
  {
    const { api, pages, tick, advance } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    assert.equal(pages.length, 1);
    advance(2101);
    await api.selectSession('A');
    assert.equal(pages.length, 2, 'expired pending prefetch must fall back to a normal request');
    pages[1].resolve(page([record(1, 'fresh')]));
    await nextTurn();
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1, 'stale prefetched response must be dropped');
    assert.equal(api.trajectoryList[0].body, 'fresh');
  }

  // 换主机：主机代数变化后，已就绪或在途的预读都必须失效。
  {
    const { api, pages, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    api.bindMobileHost('other');
    await api.selectSession('A');
    assert.equal(pages.length, 2, 'host switch must drop prefetched page');
    pages[1].resolve(page([record(1, 'fresh')]));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1);
    assert.equal(api.trajectoryList[0].body, 'fresh');
  }
  {
    const { api, pages, tick } = fixture(code);
    api.prefetchSessionOnPress('A');
    tick(80);
    assert.equal(pages.length, 1);
    api.bindMobileHost('other');
    pages[0].resolve(page(pageRecords));
    await nextTurn();
    await api.selectSession('A');
    assert.equal(pages.length, 2, 'host switch must drop pending prefetch');
    pages[1].resolve(page([record(1, 'fresh')]));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1, 'old-host response must not apply after host switch');
    assert.equal(api.trajectoryList[0].body, 'fresh');
  }

  // 未命中回退：没有预读时保持原有 page/follow 行为。
  {
    const { api, pages, streams } = fixture(code);
    await api.selectSession('B');
    assert.equal(pages.length, 1);
    assert.equal(pages[0].args.id, 'B');
    assert.equal(streams.length, 1);
    pages[0].resolve(page([record(1, 'plain')]));
    await nextTurn();
    assert.equal(api.trajectoryList.length, 1);
    assert.equal(api.trajectoryList[0].body, 'plain');
  }
}

await verify(hub);
if (process.argv.includes('--self-test')) {
  await assert.rejects(verify(hub.replace('return Date.now() > entry.expiresAt;', 'return false;')),
    /expired prefetch must fall back/);
  await assert.rejects(verify(hub
    .replace('if (this.pressPrefetch !== undefined || this.pressPrefetchTimer >= 0) {\n      this.dropPressPrefetch();\n    }\n    this.hostRevision++;', 'this.hostRevision++;')
    .replace('entry.hostRevision !== this.hostRevision || ', '')),
    /host switch must drop/);
  await assert.rejects(verify(hub.replace('entry.cursor !== cursor', 'false')),
    /cursor mismatch must fall back/);
  await assert.rejects(verify(hub.replace('} else if (adopted !== undefined && adopted.pending !== undefined) {',
    '} else if (false) {')), /pending prefetch adopted/);
  await assert.rejects(verify(hub.replace('cancelPressPrefetch(): void {\n    this.dropPressPrefetch();\n  }',
    'cancelPressPrefetch(): void {\n  }')), /cancel before delay/);
  await assert.rejects(verify(hub.replace('if (entry.sessionId !== sessionId || entry.hostRevision !== this.hostRevision || entry.cursor !== cursor) {\n      return undefined;\n    }',
    'if (false) {\n      return undefined;\n    }')), /cursor mismatch must fall back|switching target must drop/);
}
console.log('PASS press prefetch hit, pending adoption, cancel, expiry, host switch, throttling and fallback');