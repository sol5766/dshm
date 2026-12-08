/**
 * History-compaction tests.
 *
 * The acceptance number is ≥40% saved on a realistic mix (60 tool results at ~5 KB each + a few
 * messages). The tests below pin that number *and* the three safety properties that make it usable:
 * protected events are untouched, ids/seq are preserved, and running it twice changes nothing.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  compactHistory, compactHistoryOrThrow, formatStats, PROTECTED_TYPES, SUMMARY_KEY,
} from '../src/core/history.mjs';

function toolResult(seq, bytes) {
  return {
    type: 'event',
    event: {
      type: 'tool/result',
      seq,
      time: 1_700_000_000_000 + seq,
      data: { callId: `call-${seq}`, ok: true, output: 'x'.repeat(bytes), meta: { durMs: 12 } },
    },
  };
}

function toolCall(seq, argsBytes) {
  return {
    type: 'event',
    event: {
      type: 'tool/call',
      seq,
      time: 1_700_000_000_000 + seq,
      data: { callId: `call-${seq}`, name: 'bash', args: { command: 'y'.repeat(argsBytes) } },
    },
  };
}

function message(seq, type, text) {
  return { type: 'event', event: { type, seq, time: 1_700_000_000_000 + seq, data: { text } } };
}

function fixture() {
  const records = [];
  for (let i = 1; i <= 60; i += 1) records.push(toolResult(i, 5000));
  for (let i = 61; i <= 66; i += 1) records.push(message(i, 'user/message', `问题 ${i}`));
  for (let i = 67; i <= 72; i += 1) records.push(message(i, 'assistant/message', `回答 ${i}：` + 'z'.repeat(400)));
  records.push({ type: 'event', event: { type: 'approval/request', seq: 73, time: 1, data: { summary: 'run rm -rf /tmp/x' } } });
  return { records };
}

test('compaction saves at least 40% on a tool-heavy payload', () => {
  const payload = fixture();
  const { stats } = compactHistory(payload);
  assert.ok(stats.savedPct >= 40, `saved ${stats.savedPct}% (need ≥40)`);
  assert.equal(stats.records, payload.records.length);
  assert.equal(stats.compactedRecords, 60);
  assert.ok(stats.fields >= 60, 'every long output field is summarised');
});

test('protected events are byte-identical after compaction', () => {
  const payload = fixture();
  const { payload: out } = compactHistory(payload);
  const originals = payload.records.filter((r) => PROTECTED_TYPES.includes(r.event.type));
  for (const original of originals) {
    const same = out.records.find((r) => r.event.seq === original.event.seq);
    assert.deepEqual(same, original, `protected ${original.event.type} seq=${original.event.seq} changed`);
  }
});

test('ids, order and seq survive; large fields carry an explicit summary envelope', () => {
  const { payload: out } = compactHistory(fixture());
  assert.deepEqual(out.records.map((r) => r.event.seq), fixture().records.map((r) => r.event.seq));
  const first = out.records[0].event.data.output;
  assert.equal(first[SUMMARY_KEY], true);
  assert.equal(first.bytes, 5000);
  assert.equal(first.head.length, 160);
  assert.equal(out.records[0].event.data.callId, 'call-1');
  assert.equal(out.records[0].event.data.meta.durMs, 12, 'small fields are preserved verbatim');
});

test('compaction is idempotent', () => {
  const once = compactHistory(fixture()).payload;
  const twice = compactHistory(once);
  assert.equal(twice.stats.savedBytes, 0);
  assert.equal(JSON.stringify(twice.payload), JSON.stringify(once));
});

test('tool/call args are compacted too', () => {
  const payload = { records: [toolCall(1, 9000)] };
  const { payload: out, stats } = compactHistory(payload);
  assert.ok(stats.savedPct > 40);
  assert.equal(out.records[0].event.data.args.command[SUMMARY_KEY], true);
});

test('non-history shapes pass through with a reason instead of throwing', () => {
  for (const payload of [null, {}, { records: 'nope' }, 42]) {
    const { payload: out, stats } = compactHistory(payload);
    assert.equal(out, payload);
    assert.equal(stats.applied, false);
    assert.equal(stats.reason, 'not-a-history-payload');
  }
});

test('nothing above threshold reports itself instead of pretending to save', () => {
  const payload = { records: [toolResult(1, 10)] };
  const { stats } = compactHistory(payload);
  assert.equal(stats.applied, false);
  assert.equal(stats.reason, 'nothing-above-threshold');
  assert.throws(() => compactHistoryOrThrow(payload), /history not compacted/);
});

test('CLI-facing stats line is human-readable', () => {
  const { stats } = compactHistory(fixture());
  const line = formatStats(stats);
  assert.match(line, /−\d+\.\d%/);
  assert.match(line, /compacted=60/);
});
