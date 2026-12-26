#!/usr/bin/env node
/**
 * HarmonyOS text HiTrace (graphic ace window), one focused app, display 0.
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

function analyze(text, app, surface) {
  const frames = new Map(), transactions = new Map(), fences = new Map(), presents = new Map();
  const compFence = new Map(), waits = new Map(), active = new Map();
  const inserts = [], pushes = [], drags = [], ui = new Map(), layouts = [], builds = [];
  const scenes = new Map(), spans = [], refreshRates = [];
  const mainStack = [], edits = [], uiTimes = [], appRenders = [];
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
    if (!line.includes(appTag) && !line.includes(rsTag)) continue;
    const match = /-(\d+)\s+\(\s*\d+\)\s+\[\d+\]\s+\S+\s+(\d+\.\d+):\s+tracing_mark_write:\s+([BESF])\|(\d+)\|(?:H:)?([^|]*)/.exec(line);
    if (!match) continue;
    const [, tid, sec, type, pid, name] = match;
    const t = Number(sec) * 1000;
    if (pid === app) {
      if (tid === app && type === 'B') {
        mainStack.push({ name, t });
      } else if (tid === app && type === 'E') {
        const begin = mainStack.pop();
        if (begin) {
          const ms = t - begin.t;
          if (begin.name.startsWith('CustomNodeUpdate name:ConversationInputLine,')) edits.push({ t, ms });
          if (begin.name.startsWith('UIVsyncTask[') && begin.name.includes('[instanceID:')) uiTimes.push({ t, ms });
          if (begin.name.startsWith('FrameNode[TextInput][')) appRenders.push({ t, ms });
        }
      }
      if (type !== 'B') continue;
      const point = name.match(/^DispatchTouchEvent id:\d+, pointX=([-\d.]+) pointY=([-\d.]+) type=(\d+)/);
      if (point) {
        if (point[3] === '0') touch = { start: t, y: +point[2] };
        if (point[3] === '1' && touch) {
          if (Math.abs(+point[2] - touch.y) > 50) drags.push([touch.start, t]);
          else lastUp = t;
          touch = undefined;
        }
      }
      if (name === 'Navigation page push transition start') {
        push = { start: t, up: lastUp };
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
      if (insert?.render && !insert.transaction) {
        const tx = name.match(/transactionFlag:\[(\d+),(\d+)\]/);
        if (tx && tx[1] === app) {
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
        if (origin === app) transactions.set(seq, frame);
      }
    }
    const fence = name.match(/^PresentFence_0 (\d+)/)?.[1];
    if (fence) compFence.set(tid, fence);
    const record = name.match(/^RecordPresentFd vsyncId:(\d+),/)?.[1];
    if (record && compFence.has(tid)) {
      fences.set(record, compFence.get(tid));
      compFence.delete(tid);
    }
  }
  const dirty = [...frames.values()].filter(f => f.dirty);
  for (const f of dirty) f.present = presents.get(fences.get(f.id));
  const between = (a, b) => event => event.t >= a && event.t <= b;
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
    const first = dirty.find(f => f.t >= p.start && f.t < p.end && f.present);
    navigation.push({ ...stage(rs.start, rs.end), upToStartMs: round(p.start - p.up),
      upToPresentMs: round(first?.present - p.up), initialLayout: stats(layouts.filter(between(p.up, rs.start)).map(x => x.ms)) });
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
  return { navigation, drags: drags.map(([a, b]) => stage(a, b)), keyboard, typing };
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
  console.log('PASS PID, window, dirty flag, vsync, fence and frame gaps');
} else {
  if (!/^\d+$/.test(values.pid ?? '') || !values.window || !positionals.length)
    throw Error('Usage: node tools/measure-mobile-frames.mjs --pid PID --window WINDOW TRACE[.gz] ...');
  for (const file of positionals) {
    const raw = readFileSync(file);
    const text = (file.endsWith('.gz') ? gunzipSync(raw) : raw).toString();
    console.log(JSON.stringify(analyze(text, values.pid, values.window)));
  }
}
