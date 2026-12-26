#!/usr/bin/env node
/**
 * HarmonyOS text HiTrace (graphic ace window, optionally multimodalinput), one focused app, display 0.
 * node tools/measure-mobile-frames.mjs --pid 1234 --window app0 run.trace.gz
 * node tools/measure-mobile-frames.mjs --self-test
 * Only aggregate times and counts leave the analyzer. Do not commit device traces.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  options: { pid: { type: 'string' }, window: { type: 'string' }, 'self-test': { type: 'boolean' } },
  allowPositionals: true
});
const round = x => Number.isFinite(x) ? Math.round(x * 100) / 100 : null;
const quantile = (xs, q) => [...xs].sort((a, b) => a - b)[Math.ceil(q * xs.length) - 1];
function stats(xs) {
  return { n: xs.length, medianMs: round(quantile(xs, .5)), p95Ms: round(quantile(xs, .95)),
    maxMs: round(quantile(xs, 1)) };
}
function cadence(stamps) {
  const ts = [...new Set(stamps)].sort((a, b) => a - b);
  const intervals = ts.slice(1).map((x, i) => x - ts[i]);
  const span = ts.at(-1) - ts[0];
  return { frames: ts.length, spanMs: round(span),
    fps: span > 0 ? round(intervals.length * 1000 / span) : null,
    gapsOver12_5ms: intervals.filter(x => x > 12.5).length,
    gapsOver16_7ms: intervals.filter(x => x > 16.7).length,
    gapsOver33_4ms: intervals.filter(x => x > 33.4).length, ...stats(intervals) };
}

// Include the last sample before the left submission. The missing MOVE can
// straddle that boundary. Never bridge between two separate drag gestures.
function maxMoveGap(stamps, start, end) {
  let largest;
  for (let i = 1; i < stamps.length; i++) {
    if (stamps[i] > start && stamps[i] <= end) {
      largest = Math.max(largest ?? 0, stamps[i] - stamps[i - 1]);
    }
  }
  return round(largest);
}

// Only adjacent app MOVE events with consecutive, unambiguous service IDs can
// establish a source interval. A lost marker must not inflate the next gap.
function mmiTiming(moves, start, end, origin) {
  const samples = [];
  let maxInterval, maxDelivery;
  for (let i = 0; i < moves.length; i++) {
    const cur = moves[i], prev = moves[i - 1];
    if (cur.t <= start || cur.t > end || cur.service === undefined) continue;
    const delivery = cur.t - cur.service;
    const contiguous = prev?.service !== undefined && +cur.id === +prev.id + 1 && cur.service >= prev.service;
    const interval = contiguous ? cur.service - prev.service : undefined;
    if (contiguous) maxInterval = Math.max(maxInterval ?? 0, interval);
    maxDelivery = Math.max(maxDelivery ?? 0, delivery);
    samples.push({ serviceStartMs: round(cur.service - origin), ielMs: round(cur.t - origin),
      mmiMoveGapMs: round(interval), mmiToIelMs: round(delivery) });
  }
  return { maxMmiMoveGapMs: round(maxInterval), maxMmiToIelMs: round(maxDelivery), mmiMoves: samples };
}

const PHASE_KEYS = ['dispatch', 'waitForUI', 'build', 'layout', 'toPush', 'toMarshal', 'toRS', 'toFence', 'toPresent'];
const span = (a, b) => Number.isFinite(a) && Number.isFinite(b) && b >= a ? round(b - a) : null;
// Keep only monotonic boundaries inside [touch-up, presented]. A missing or
// out-of-order marker yields null phases instead of overlapping intervals, so
// non-null phases never double-count and telescope to upToPresentMs when complete.
function phaseDurations(marks) {
  const first = marks[0], last = marks.at(-1);
  const lo = Number.isFinite(first) ? first : -Infinity;
  const hi = Number.isFinite(last) ? last : Infinity;
  let floor = lo;
  const clean = marks.map(m => {
    if (!Number.isFinite(m) || m < floor || m > hi) return undefined;
    floor = m;
    return m;
  });
  return Object.fromEntries(PHASE_KEYS.map((key, i) =>
    [key, clean[i] !== undefined && clean[i + 1] !== undefined ? round(clean[i + 1] - clean[i]) : null]));
}

function analyze(text, app, surface) {
  const frames = new Map(), transactions = new Map(), fences = new Map(), presents = new Map();
  const compFence = new Map(), waits = new Map(), active = new Map();
  const inserts = [], pushes = [], drags = [], ui = new Map(), layouts = [], builds = [];
  const scenes = new Map(), spans = [], refreshRates = [];
  const tapWork = [], processed = new Map(), recorded = new Map();
  const mainStack = [], edits = [], uiTimes = [], appRenders = [];
  const submissions = new Map(), ielMoves = [], dispatchedMoves = [], skips = [], delays = [], requests = [];
  const mmiStarts = new Map();
  let touch, lastUp, keyTime, insert, push, renderPid;
  // Use the RS process owning the target surface, not a similarly named window.
  const lines = text.split('\n');
  const marker = 'RSUniRender::QuickPrepare:[' + surface + ']';
  for (const line of lines) {
    if (!line.includes(marker) || !line.includes(' pid[' + app + ']')) continue;
    renderPid = line.match(/tracing_mark_write:\s+B\|(\d+)\|/)?.[1];
    if (renderPid) break;
  }
  if (!renderPid) throw Error('No surface for this PID and window. Check the foreground window and trace categories.');
  const appTag = '|' + app + '|', rsTag = '|' + renderPid + '|';
  for (const line of lines) {
    if (!line.includes(appTag) && !line.includes(rsTag) && !line.includes('startTouchEvent pointerId:')) continue;
    const match = /-(\d+)\s+\(\s*\d+\)\s+\[\d+\]\s+\S+\s+(\d+\.\d+):\s+tracing_mark_write:\s+([BESF])\|(\d+)\|(?:H:)?([^|]*)/.exec(line);
    if (!match) continue;
    const [, tid, sec, type, pid, name] = match;
    const t = Number(sec) * 1000;
    if (type === 'B' && line.includes('mmi_service-')) {
      const id = name.match(/^startTouchEvent pointerId:(\d+)\b/)?.[1];
      if (id) mmiStarts.set(id, mmiStarts.has(id) ? undefined : t);
      continue;
    }
    if (pid === app) {
      if (tid === app && type === 'B') {
        mainStack.push({ name, t });
      } else if (tid === app && type === 'E') {
        const begin = mainStack.pop();
        if (begin) {
          const ms = t - begin.t;
          if (/^DispatchTouchEvent .*type=1$/.test(begin.name) || begin.name === 'FlushLayoutTask') {
            tapWork.push({ start: begin.t, end: t, name: begin.name });
          }
          if (begin.name.startsWith('CustomNodeUpdate name:ConversationInputLine,')) edits.push({ t, ms });
          if (begin.name.startsWith('UIVsyncTask[') && begin.name.includes('[instanceID:')) uiTimes.push({ t, start: begin.t, ms });
          if (begin.name.startsWith('FrameNode[TextInput][')) appRenders.push({ t, ms });
        }
      }
      if (type !== 'B') continue;
      const point = name.match(/^DispatchTouchEvent id:\d+, pointX=([-\d.]+) pointY=([-\d.]+) type=(\d+)/);
      if (point) {
        if (point[3] === '0') touch = { start: t, y: +point[2] };
        if (point[3] === '2') dispatchedMoves.push(t);
        if (point[3] === '1' && touch) {
          if (Math.abs(+point[2] - touch.y) > 50) drags.push([touch.start, t]);
          else lastUp = t;
          touch = undefined;
        }
      }
      if (tid === app) {
        if (/^IEL:PointerEvent .*action:3\b/.test(name)) ielMoves.push({ t, id: name.match(/\bid:(\d+)/)?.[1] });
        if (name === 'UI skip') skips.push(t);
        if (name.startsWith('DVSyncDelay::ToDelay, need delay')) delays.push(t);
      }
      if (name === 'Navigation page push transition start') {
        push = { start: t, up: lastUp };
        lastUp = undefined;
        pushes.push(push);
      }
      if (name === 'Navigation page push transition end' && push) push.end = t;
      const task = name.match(/^UIVsyncTask\[timestamp:(\d+)\]\[vsyncID:(\d+)\]\[instanceID:/);
      if (task && !ui.has(task[2])) ui.set(task[2], { t, stamp: +task[1] / 1e6 });
      const layout = name.match(/layoutMeasureDurationStartTimestamp:(\d+)\]\[layoutMeasureDurationEndTimestamp:(\d+)/);
      if (layout) layouts.push({ t, ms: (+layout[2] - +layout[1]) / 1e6 });
      if (name.startsWith('Builder:BuildLazyItem')) builds.push(t);
      if (name.startsWith('IEL:KeyEvent')) keyTime = t;
      const input = name.match(/^TextInput\[(\d+)\]AddInsertCommand/);
      if (input) {
        insert = { t, keyTime, id: input[1] };
        inserts.push(insert);
      }
      if (insert && !insert.render && name.startsWith('FrameNode[TextInput][id:' + insert.id + ']')
        && name.includes('::RenderTask')) insert.render = t;
      const tx = name.match(/transactionFlag:\[(\d+),(\d+)\]/);
      if (tx && tx[1] === app) {
        submissions.set(tx[2], t);
        if (tid === app && push && !push.end && !push.transaction) {
          push.transaction = tx[2];
          push.submit = t;
        }
        if (insert?.render && !insert.transaction) {
          insert.transaction = tx[2];
          insert.submit = t;
        }
      }
      continue;
    }
    if (pid !== renderPid) continue;
    if (type === 'S' || type === 'F') {
      const label = name.split(',')[0];
      if (label === 'SHOW_INPUT_METHOD_ANIMATION' || label === 'ABILITY_OR_PAGE_SWITCH') {
        if (type === 'S') scenes.set(name, t);
        else if (scenes.has(name)) spans.push({ label, start: scenes.get(name), end: t });
      }
      continue;
    }
    if (type === 'E') {
      const stack = waits.get(tid);
      if (stack?.length) {
        const id = stack.pop();
        if (id && !presents.has(id)) presents.set(id, t);
      }
      continue;
    }
    if (type !== 'B') continue;
    if (name === 'WM_' + app + '_RequestNextVSync') requests.push(t);
    if (line.includes('PresentFence_0-')) {
      if (!waits.has(tid)) waits.set(tid, []);
      waits.get(tid).push(name.match(/^Waiting for PresentFence_0 (\d+)/)?.[1]);
    }
    const rate = name.match(/^GenerateVsyncCount:.*currRefreshRate:(\d+)/)?.[1];
    if (rate) refreshRates.push({ t, rate: +rate });
    const id = name.match(/^ReceiveVsync name:rs .*vsyncId:\s*(\d+)/)?.[1];
    if (id) {
      if (!frames.has(id)) frames.set(id, { t, id, dirty: false });
      active.set(tid, frames.get(id));
    }
    const frame = active.get(tid);
    if (frame && name.startsWith(marker) && name.includes(' pid[' + app + ']')
      && /(?:subTreeDirty|dirtyStatus|isPropertyDirty|isSubTreeAllDirty)\[1\]/.test(name)) frame.dirty = true;
    if (frame && name.startsWith('RSMainThread::ProcessCommandUni')) {
      for (const [, origin, seq] of name.matchAll(/\[(\d+),(\d+)\]/g)) {
        if (origin === app) {
          transactions.set(seq, frame);
          processed.set(seq, t);
          const submit = submissions.get(seq);
          if (submit <= t) frame.submit = Math.max(frame.submit ?? 0, submit);
        }
      }
    }
    const fence = name.match(/^PresentFence_0 (\d+)/)?.[1];
    if (fence) compFence.set(tid, fence);
    const record = name.match(/^RecordPresentFd vsyncId:(\d+),/)?.[1];
    if (record && compFence.has(tid)) {
      fences.set(record, compFence.get(tid));
      recorded.set(record, t);
      compFence.delete(tid);
    }
  }
  const dirty = [...frames.values()].filter(f => f.dirty);
  for (const f of dirty) f.present = presents.get(fences.get(f.id));
  const between = (a, b) => event => event.t >= a && event.t <= b;
  // Match the target's long present intervals to their upstream application
  // work. All offsets are relative to touch-down, using the trace clock.
  function dragGaps(a, b) {
    const within = t => t >= a && t <= b;
    const moves = dispatchedMoves.filter(within), arrivals = ielMoves.filter(between(a, b));
    const arrivalTimes = arrivals.map(x => x.t);
    for (const item of arrivals) {
      const service = mmiStarts.get(item.id);
      if (service >= a && service <= item.t) item.service = service;
    }
    const visible = dirty.filter(f => within(f.t) && Number.isFinite(f.present)).sort((x, y) => x.present - y.present);
    const gaps = [];
    for (let i = 1; i < visible.length; i++) {
      const prev = visible[i - 1], next = visible[i];
      const ms = next.present - prev.present;
      if (ms <= 12.5) continue;
      const matched = within(prev.submit) && within(next.submit) && next.submit > prev.submit;
      const start = matched ? prev.submit : prev.t, end = matched ? next.submit : next.t;
      const inGap = t => t > start && t <= end;
      gaps.push({
        presentStartMs: round(prev.present - a), presentEndMs: round(next.present - a), gapMs: round(ms),
        rsStartMs: round(prev.t - a), rsEndMs: round(next.t - a),
        submitStartMs: matched ? round(start - a) : null, submitEndMs: matched ? round(end - a) : null,
        maxIelMoveGapMs: maxMoveGap(arrivalTimes, start, end), maxDispatchMoveGapMs: maxMoveGap(moves, start, end),
        ...(mmiStarts.size ? mmiTiming(arrivals, start, end, a) : {}),
        uiTasks: uiTimes.filter(x => inGap(x.start)).map(x => ({ startMs: round(x.start - a), durationMs: round(x.ms) })),
        lazyBuilds: builds.filter(inGap).length, uiSkips: skips.filter(inGap).length,
        dvSyncDelays: delays.filter(inGap).length, windowRequestsMs: requests.filter(inGap).map(t => round(t - a))
      });
    }
    return gaps;
  }
  const stage = (a, b) => {
    const inRange = between(a, b);
    const windowFrames = dirty.filter(inRange);
    return { durationMs: round(b - a), dirtyFrames: windowFrames.length,
      refreshHz: [...new Set(refreshRates.filter(inRange).map(x => x.rate))],
      presented: cadence(windowFrames.map(f => f.present).filter(Number.isFinite)),
      uiCallbacks: cadence([...ui.values()].filter(inRange).map(f => f.stamp)),
      layout: stats(layouts.filter(inRange).map(f => f.ms)),
      mainThread: stats(uiTimes.filter(inRange).map(f => f.ms)),
      lazyBuilds: builds.filter(t => t >= a && t <= b).length };
  };
  const navigation = [];
  for (const p of pushes) {
    const rs = spans.find(s => s.label === 'ABILITY_OR_PAGE_SWITCH' && s.start >= p.start - 5 && s.start < p.end);
    if (!rs || p.up === undefined) continue;
    // A pressed-state animation can dirty the same window before the push
    // transaction reaches RS. Unmatched submissions must stay unmeasured.
    const first = transactions.get(p.transaction);
    const presented = first?.present >= p.submit && first.t < p.end ? first.present : undefined;
    // All stage boundaries use the ftrace clock, never the embedded monotonic clock.
    // Match the closest completed markers before this push, not the first in a
    // batch of earlier enter/exit cycles.
    let dispatch;
    for (const x of tapWork) {
      if (x.start !== p.up || !x.name.startsWith('DispatchTouchEvent')
        || x.end < x.start || x.end > p.start) continue;
      if (!dispatch || x.end > dispatch.end) dispatch = x;
    }
    let frame;
    for (const x of uiTimes) {
      if (x.start < p.up || x.start > p.start || x.t < p.start || x.t < x.start) continue;
      if (!frame || x.start > frame.start || (x.start === frame.start && x.t < frame.t)) frame = x;
    }
    let layout;
    if (frame) {
      for (const x of tapWork) {
        if (x.name !== 'FlushLayoutTask' || x.start < frame.start
          || x.end < x.start || x.end > p.start) continue;
        if (!layout || x.end > layout.end || (x.end === layout.end && x.start > layout.start)) layout = x;
      }
    }
    // Keep the RS transaction and its fence together even when commands are batched.
    const marks = [p.up, dispatch?.end, frame?.start, layout?.start, layout?.end,
      p.start, p.submit, processed.get(p.transaction), recorded.get(first?.id), presented];
    navigation.push({ ...stage(rs.start, rs.end), phasesMs: phaseDurations(marks),
      upToStartMs: span(p.up, p.start), upToPresentMs: span(p.up, presented),
      initialLayout: stats(layouts.filter(between(p.up, rs.start)).map(x => x.ms)) });
  }
  const keyboard = spans.filter(s => s.label === 'SHOW_INPUT_METHOD_ANIMATION').map(s => stage(s.start, s.end));
  // No idle gap is interpreted as a dropped frame during typing. Only count a
  // character when its TextInput render transaction reaches a target fence.
  for (const k of inserts) k.present = transactions.get(k.transaction)?.present;
  const valid = inserts.filter(k => k.present >= k.submit && k.keyTime <= k.t && k.t - k.keyTime < 100);
  const typingPeriod = inserts.length ? between(inserts[0].t, inserts.at(-1).t + 95) : () => false;
  const typing = inserts.length ? {
    inputRenders: appRenders.filter(typingPeriod).length,
    inputLineUpdates: stats(edits.filter(typingPeriod).map(x => x.ms)),
    inserted: inserts.length, matched: valid.length,
    keyToSubmit: stats(valid.map(k => k.submit - k.keyTime)),
    keyToPresent: stats(valid.map(k => k.present - k.keyTime)),
    insertToPresent: stats(valid.map(k => k.present - k.t)),
    characterFrames: cadence(valid.map(k => k.present)),
    updates: stage(inserts[0].t, (inserts.at(-1).submit ?? inserts.at(-1).t) + 30)
  } : undefined;
  return { navigation, drags: drags.map(([a, b]) => ({ ...stage(a, b), gaps: dragGaps(a, b) })), keyboard, typing };
}
if (values['self-test']) {
  const lines = [];
  function mark(thread, pid, ms, name) {
    const prefix = thread === 60 ? 'PresentFence_0' : 'demo';
    lines.push(prefix + '-' + thread + ' ( ' + pid + ') [002] .... ' + (ms / 1000).toFixed(6) +
      ': tracing_mark_write: ' + (name ? 'B|' + pid + '|H:' + name + '|I38' : 'E|' + pid + '|I38'));
  }
  mark(11,11,1,'DispatchTouchEvent id:0, pointX=11 pointY=0 type=0');
  for (let i = 1; i <= 5; ++i) {
    mark(30,30,10*i,'ReceiveVsync name:rs dataCount:24 vsyncId:' + i);
    mark(30,30,10*i+1,'RSUniRender::QuickPrepare:[demo0] pid[' + (i === 4 ? 12 : 11) + '] subTreeDirty[' + (i === 3 ? 0 : 1) + ']');
    mark(41,30,10*i+2,'PresentFence_0 ' + (20+i));
    mark(41,30,10*i+3,'RecordPresentFd vsyncId:' + i + ', presentFd:1');
    mark(60,30,10*i+4,'Waiting for PresentFence_0 ' + (20+i));
    mark(60,30,10*i+5);
  }
  mark(11,11,66,'DispatchTouchEvent id:0, pointX=11 pointY=174 type=1');
  const text = lines.join('\n');
  const test = data => analyze(data,'11','demo0').drags[0].presented;
  assert.equal(test(text).frames, 3);
  assert.equal(test(text).p95Ms, 30);
  assert.equal(test(text).fps, 50);
  assert.equal(test(text.replace('RecordPresentFd vsyncId:2,', 'other')).frames, 2);
  assert.throws(() => analyze(text,'111','demo0'));
  assert.throws(() => analyze(text,'11','other0'));
  const keys = [];
  for (const [ms, name] of [[2,'IEL:KeyEvent id:100'], [3,'TextInput[9]AddInsertCommand'],
    [4,'FrameNode[TextInput][id:9]::RenderTask'], [5,'MarshRSTransactionData transactionFlag:[11,7]']]) {
    keys.push('demo-11 ( 11) [002] .... ' + (ms/1000).toFixed(6) + ': tracing_mark_write: B|11|H:' + name + '|I39');
  }
  const inputText = keys.join('\n') + '\n' + text.replace('B|30|H:RSUniRender',
    'B|30|H:RSMainThread::ProcessCommandUni [11,7]|M0538\ndemo-30 ( 30) [002] .... 0.011500: tracing_mark_write: B|30|H:RSUniRender');
  assert.equal(analyze(inputText, '11','demo0').typing.keyToPresent.medianMs, 13);
  assert.equal(analyze(inputText.replace('[11,7]', '[11,6]'), '11','demo0').typing.matched, 0);
  const event = (t, name, pid = 11, type = 'B') =>
    `demo-${pid} ( ${pid}) [002] .... ${(t / 1000).toFixed(6)}: tracing_mark_write: ${type}|${pid}|H:${name}|I39`;
  const timeline = (...events) => [...lines, ...events].sort((x, y) =>
    Number(x.match(/(\d+\.\d+):/)[1]) - Number(y.match(/(\d+\.\d+):/)[1])).join('\n');
  const nav = timeline(
    event(2, 'DispatchTouchEvent id:0, pointX=11 pointY=1 type=1'),
    event(2.5, '', 11, 'E'),
    event(3, 'UIVsyncTask[timestamp:1][vsyncID:1][instanceID:1]'),
    event(3.2, 'FlushLayoutTask'), event(3.7, '', 11, 'E'),
    event(4, 'Navigation page push transition start'), event(4.2, '', 11, 'E'),
    event(6, 'ABILITY_OR_PAGE_SWITCH, demo', 30, 'S'),
    event(8, 'MarshRSTransactionData transactionFlag:[11,7]'),
    event(9, 'MarshRSTransactionData transactionFlag:[11,8]'),
    event(9.5, '', 11, 'E'), event(9.6, '', 11, 'E'), event(9.7, '', 11, 'E'),
    event(10.5, 'RSMainThread::ProcessCommandUni [12,7] [11,8]', 30),
    event(20.5, 'RSMainThread::ProcessCommandUni [11,7]', 30),
    event(35, 'ABILITY_OR_PAGE_SWITCH, demo', 30, 'F'),
    event(40, 'Navigation page push transition end'));
  const phases = analyze(nav, '11', 'demo0').navigation[0].phasesMs;
  assert.deepEqual(phases, {dispatch: .5, waitForUI: .5, build: .2, layout: .5,
    toPush: .3, toMarshal: 4, toRS: 12.5, toFence: 2.5, toPresent: 2});
  assert.equal(analyze(nav.replace('FlushLayoutTask', 'other'), '11', 'demo0').navigation[0].phasesMs.layout, null);
  const latency = trace => analyze(trace, '11', 'demo0').navigation[0].upToPresentMs;
  assert.equal(latency(nav), 23, 'ignore an unrelated earlier dirty frame');
  assert.equal(latency(nav.replace('ProcessCommandUni [11,7]', 'ProcessCommandUni [11,99]')), null);
  assert.equal(latency(nav.replace('RecordPresentFd vsyncId:2,', 'missing')), null);
  const swipe = timeline(
    event(11, 'IEL:PointerEvent id:1 action:3'),
    event(12, 'DispatchTouchEvent id:0, pointX=11 pointY=20 type=2'),
    event(16, 'MarshRSTransactionData transactionFlag:[11,9]'),
    event(20.5, 'RSMainThread::ProcessCommandUni [11,9]', 30),
    event(23, 'DVSyncDelay::ToDelay, need delay'),
    event(25, 'IEL:PointerEvent id:2 action:3'),
    event(26, 'UIVsyncTask[timestamp:10][vsyncID:2][instanceID:1]'),
    event(26.1, 'UI skip'), event(26.2, '', 11, 'E'), event(26.5, '', 11, 'E'),
    event(30, 'Builder:BuildLazyItem [999]'),
    event(32, 'WM_11_RequestNextVSync', 30),
    event(37, 'DispatchTouchEvent id:0, pointX=11 pointY=80 type=2'),
    event(44, 'MarshRSTransactionData transactionFlag:[11,10]'),
    event(50.5, 'RSMainThread::ProcessCommandUni [11,10]', 30));
  assert.deepEqual(analyze(swipe, '11', 'demo0').drags[0].gaps, [{
    presentStartMs: 24, presentEndMs: 54, gapMs: 30, rsStartMs: 19, rsEndMs: 49,
    submitStartMs: 15, submitEndMs: 43, maxIelMoveGapMs: 14, maxDispatchMoveGapMs: 25,
    uiTasks: [{ startMs: 25, durationMs: .5 }], lazyBuilds: 1, uiSkips: 1, dvSyncDelays: 1, windowRequestsMs: [31]
  }]);
  const mmi = (ms, id) => event(ms, 'startTouchEvent pointerId:' + id, 80).replace('demo-80', 'mmi_service-80');
  const withService = (...extra) => analyze([swipe, ...extra].join('\n'), '11', 'demo0').drags[0].gaps[0];
  const paired = withService(mmi(9, 1), mmi(22, 2));
  assert.equal(paired.maxMmiMoveGapMs, 13);
  assert.equal(paired.maxMmiToIelMs, 3);
  assert.deepEqual(paired.mmiMoves, [{ serviceStartMs: 21, ielMs: 24, mmiMoveGapMs: 13, mmiToIelMs: 3 }]);
  const third = event(42, 'IEL:PointerEvent id:3 action:3');
  assert.equal(withService(mmi(9, 1), mmi(38, 3), third).maxMmiMoveGapMs, null, 'missing middle MMI');
  assert.equal(withService(mmi(9, 1), mmi(22, 2), mmi(23, 2)).maxMmiMoveGapMs, null, 'ambiguous event ID');
  assert.equal(withService(mmi(9, 1), mmi(26, 2)).maxMmiToIelMs, null, 'source after delivery');
  const skipped = withService(mmi(9, 1), mmi(22, 2), mmi(39, 4), event(41, 'IEL:PointerEvent id:4 action:3'));
  assert.equal(skipped.mmiMoves.at(-1).mmiMoveGapMs, null, 'nonconsecutive event IDs');
  assert.equal(skipped.maxMmiMoveGapMs, 13);
  const rawEvent = (t, thread, pid, name, type = 'B') =>
    `demo-${thread} ( ${pid}) [002] .... ${(t / 1000).toFixed(6)}: tracing_mark_write: ${type}|${pid}|H:${name}|I39`;
  const waitLine = (t, name, type = 'B') =>
    `PresentFence_0-60 ( 30) [002] .... ${(t / 1000).toFixed(6)}: tracing_mark_write: ${type}|30|H:${name}|I39`;
  let batchVsync = 100, batchFence = 100, batchSeq = 20;
  function navBatchCycle(t, opts = {}) {
    const vsync = ++batchVsync, fence = ++batchFence, seq = ++batchSeq;
    const app = (ms, name = '', type = 'B') => event(ms, name, 11, type);
    const rs = (ms, name, type = 'B') => rawEvent(ms, 30, 30, name, type);
    const ev = [];
    if (!opts.noTouch) {
      ev.push(app(t - 2, 'DispatchTouchEvent id:0, pointX=11 pointY=5 type=0'));
      ev.push(app(t - 1.5, '', 'E'));
      ev.push(app(t, 'DispatchTouchEvent id:0, pointX=11 pointY=5 type=1'));
      ev.push(app(t + 0.5, '', 'E'));
    }
    ev.push(app(t + 1, 'UIVsyncTask[timestamp:1][vsyncID:' + vsync + '][instanceID:1]'));
    if (opts.earlyLayout) {
      ev.push(app(t + 1.1, 'FlushLayoutTask'));
      ev.push(app(t + 1.3, '', 'E'));
    }
    if (!opts.noLayout) {
      ev.push(app(t + 1.4, 'FlushLayoutTask'));
      ev.push(app(t + 1.7, '', 'E'));
    }
    ev.push(app(t + 2, 'Navigation page push transition start'));
    ev.push(app(t + 2.2, '', 'E'));
    ev.push(event(t + 3, 'ABILITY_OR_PAGE_SWITCH, demo', 30, 'S'));
    if (!opts.noTx) {
      const submit = t + (opts.submitAt ?? 2.5);
      ev.push(app(submit, 'MarshRSTransactionData transactionFlag:[11,' + seq + ']'));
      ev.push(app(submit + .1, '', 'E'));
    }
    ev.push(app(t + 3.8, '', 'E'));
    ev.push(app(t + 5, 'Navigation page push transition end'));
    ev.push(app(t + 5.1, '', 'E'));
    ev.push(event(t + 6, 'ABILITY_OR_PAGE_SWITCH, demo', 30, 'F'));
    ev.push(rs(t + 4, 'ReceiveVsync name:rs dataCount:24 vsyncId:' + vsync));
    ev.push(rs(t + 4.1, 'RSUniRender::QuickPrepare:[demo0] pid[11] subTreeDirty[1]'));
    if (!opts.noProcess) {
      ev.push(rs(t + (opts.processAt ?? 4.2), 'RSMainThread::ProcessCommandUni [11,' + seq + ']'));
    }
    ev.push(rawEvent(t + (opts.fenceAt ?? 4.3), 41, 30, 'PresentFence_0 ' + fence));
    if (!opts.noRecord) {
      ev.push(rawEvent(t + (opts.recordAt ?? 4.6), 41, 30,
        'RecordPresentFd vsyncId:' + vsync + ', presentFd:1'));
    }
    ev.push(waitLine(t + (opts.waitAt ?? 4.7), 'Waiting for PresentFence_0 ' + fence));
    ev.push(waitLine(t + (opts.presentAt ?? 4.9), '', 'E'));
    return ev;
  }
  const phaseSum = phases => Object.values(phases).reduce((s, x) => s + (x ?? 0), 0);
  const expectedPhases = { dispatch: .5, waitForUI: .5, build: .4, layout: .3, toPush: .3,
    toMarshal: .5, toRS: 1.7, toFence: .4, toPresent: .3 };
  const batchNav = analyze(timeline(...navBatchCycle(200, { earlyLayout: true }),
    ...navBatchCycle(400)), '11', 'demo0').navigation;
  assert.equal(batchNav.length, 2);
  for (const item of batchNav) {
    assert.deepEqual(item.phasesMs, expectedPhases, 'batch cycles must match their own closest markers');
    assert.equal(item.upToPresentMs, 4.9);
    assert.ok(Math.abs(phaseSum(item.phasesMs) - item.upToPresentMs) <= .02);
  }
  assert.equal(analyze(timeline(...navBatchCycle(600), ...navBatchCycle(800, { noTouch: true })),
    '11', 'demo0').navigation.length, 1, 'missing touch-up must not reuse the previous tap');
  const partialNav = analyze(timeline(...navBatchCycle(1000), ...navBatchCycle(1200, { noLayout: true })),
    '11', 'demo0').navigation;
  assert.equal(partialNav.length, 2);
  assert.deepEqual(partialNav[0].phasesMs, expectedPhases);
  assert.equal(partialNav[1].phasesMs.build, null);
  assert.equal(partialNav[1].phasesMs.layout, null);
  assert.equal(partialNav[1].phasesMs.toPush, null);
  assert.equal(partialNav[1].phasesMs.toRS, 1.7);
  assert.ok(phaseSum(partialNav[1].phasesMs) < partialNav[1].upToPresentMs, 'missing marks must not be imputed');
  const noTx = analyze(timeline(...navBatchCycle(1400, { noTx: true })), '11', 'demo0').navigation[0];
  assert.equal(noTx.upToPresentMs, null);
  assert.equal(noTx.phasesMs.layout, .3);
  assert.equal(noTx.phasesMs.toMarshal, null);
  assert.equal(noTx.phasesMs.toPresent, null);
  const noProc = analyze(timeline(...navBatchCycle(1600, { noProcess: true })),
    '11', 'demo0').navigation[0];
  assert.equal(noProc.upToPresentMs, null);
  assert.equal(noProc.phasesMs.toMarshal, .5);
  assert.equal(noProc.phasesMs.toRS, null);
  assert.equal(noProc.phasesMs.toFence, null);
  assert.equal(noProc.phasesMs.toPresent, null);
  const noRec = analyze(timeline(...navBatchCycle(1800, { noRecord: true })),
    '11', 'demo0').navigation[0];
  assert.equal(noRec.upToPresentMs, null);
  assert.equal(noRec.phasesMs.toRS, 1.7);
  assert.equal(noRec.phasesMs.toFence, null);
  assert.equal(noRec.phasesMs.toPresent, null);
  const reorderedRecord = analyze(timeline(...navBatchCycle(2000,
    { fenceAt: 3.9, recordAt: 4.05, processAt: 4.2, waitAt: 4.5, presentAt: 4.9 })),
    '11', 'demo0').navigation[0];
  assert.equal(reorderedRecord.upToPresentMs, 4.9);
  assert.equal(reorderedRecord.phasesMs.toRS, 1.7);
  assert.equal(reorderedRecord.phasesMs.toFence, null);
  assert.equal(reorderedRecord.phasesMs.toPresent, null, 'out-of-order record must not extend past processed');
  assert.equal(phaseSum(reorderedRecord.phasesMs), 4.2);
  const reorderedSubmit = analyze(timeline(...navBatchCycle(2200, { submitAt: 4.4 })),
    '11', 'demo0').navigation[0];
  assert.equal(reorderedSubmit.upToPresentMs, 4.9);
  assert.equal(reorderedSubmit.phasesMs.toMarshal, 2.4);
  assert.equal(reorderedSubmit.phasesMs.toRS, null);
  assert.equal(reorderedSubmit.phasesMs.toFence, null);
  assert.ok(phaseSum(reorderedSubmit.phasesMs) <= reorderedSubmit.upToPresentMs + .02,
    'out-of-order submit must not double-count the tail');
  const mixed = analyze(timeline(...navBatchCycle(2400, { noRecord: true }),
    ...navBatchCycle(2600, { earlyLayout: true }), ...navBatchCycle(2800)),
    '11', 'demo0').navigation;
  assert.equal(mixed.length, 3);
  assert.equal(mixed[0].phasesMs.toPresent, null);
  assert.deepEqual(mixed[1].phasesMs, expectedPhases);
  assert.deepEqual(mixed[2].phasesMs, expectedPhases);
  console.log('PASS target window, navigation transaction, phases, batch isolation, missing/out-of-order marks, typing, MMI pairing, MOVE timing and frame gaps');
} else {
  if (!/^\d+$/.test(values.pid ?? '') || !values.window || !positionals.length)
    throw Error('Usage: node tools/measure-mobile-frames.mjs --pid PID --window WINDOW TRACE[.gz] ...');
  for (const file of positionals) {
    const raw = readFileSync(file);
    const text = (file.endsWith('.gz') ? gunzipSync(raw) : raw).toString();
    console.log(JSON.stringify(analyze(text, values.pid, values.window)));
  }
}
