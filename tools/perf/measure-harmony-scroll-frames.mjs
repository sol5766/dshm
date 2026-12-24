#!/usr/bin/env node
/**
 * Measure HarmonyOS scroll frame pacing from a text hitrace capture
 * (`hitrace -t ... graphic ace window`).
 *
 * Each screen present is counted when the RenderService fence-wait span closes.
 * Deduplicate by fence ID. Report both the rate across the touch window and
 * the cadence between actual presents so short bursts stay visible.
 *
 * The app side is `H:SendCommands` (one per submission) and the gesture is
 * `H:DispatchTouchEvent id:<pointer>, pointX=.. pointY=.. type:<n>` with
 * type 0 = down, 1 = up, 2 = move. Only a down..up window on the app PID that
 * contains real movement counts as a scroll gesture; frames and submissions
 * are clipped to that window.
 *
 * Usage:
 *   node tools/perf/measure-harmony-scroll-frames.mjs <trace.txt> [--pid <appPid>]
 *   node tools/perf/measure-harmony-scroll-frames.mjs --self-test
 *
 * Prints one JSON report on stdout. Exit code 1 when there is no scroll
 * gesture or fewer than 2 screen frames in its window.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SCREEN = 0;
const GAP_THRESHOLDS_MS = [16.67, 33.33, 66.67];
const MIN_MOVES = 2;
const MIN_TRAVEL_PX = 8;

const LINE = /^\s*(.*?)-(\d+)\s+\(\s*(\d+)\)\s+\[[^\]]+\]\s+\S+\s+(\d+\.\d+):\s+tracing_mark_write:\s+(.*)$/;
const BEGIN = /^B\|(\d+)\|(.*)\|([^|]*)$/;
const WAIT = /^H:Waiting for PresentFence_(\d+)\s+(\d+)$/;
const SEND = /^H:SendCommands/;
const TOUCH = /^H:DispatchTouchEvent id:(\d+), pointX=([-\d.]+) pointY=([-\d.]+) type=(\d+)$/;

function parseTrace(text) {
  const fenceEvents = [];
  const pendingFences = new Map();
  const sends = [];
  const touches = [];
  const comms = new Map(); // tgid -> render_service line count
  for (const line of text.split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (!m) continue;
    const [, comm, pidText, tgidText, tsText, payload] = m;
    const pid = Number(pidText);
    const tgid = Number(tgidText);
    const ts = Number(tsText) * 1000; // trace seconds -> ms
    const b = BEGIN.exec(payload);
    if (comm.startsWith('PresentFence_')) {
      const waiting = pendingFences.get(pid) ?? [];
      if (b) {
        const fence = WAIT.exec(b[2]);
        waiting.push(fence ? { screen: Number(fence[1]), id: Number(fence[2]) } : undefined);
        pendingFences.set(pid, waiting);
      } else if (payload.startsWith('E|')) {
        const completed = waiting.pop();
        if (completed) fenceEvents.push({ ts, tgid, ...completed });
        if (waiting.length === 0) pendingFences.delete(pid);
      }
    }
    if (!b) continue;
    const name = b[2];
    if (comm.startsWith('render_service')) comms.set(tgid, (comms.get(tgid) ?? 0) + 1);
    if (SEND.test(name)) { sends.push({ ts, pid, tgid }); continue; }
    const t = TOUCH.exec(name);
    if (t) {
      touches.push({ ts, pid, tgid, pointer: Number(t[1]), x: Number(t[2]), y: Number(t[3]), type: Number(t[4]) });
      continue;
    }
  }

  // The probe interleaves render_service threads; prefer the render_service
  // process itself, otherwise trust the process that presents the most fences.
  let renderPid = [...comms.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (renderPid === undefined) {
    const count = new Map();
    for (const ev of fenceEvents) count.set(ev.tgid, (count.get(ev.tgid) ?? 0) + 1);
    renderPid = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }

  const samples = new Map();
  for (const ev of fenceEvents) {
    if (ev.screen !== SCREEN) continue;
    if (renderPid !== undefined && ev.tgid !== renderPid) continue;
    const seen = samples.get(ev.id);
    if (seen === undefined || ev.ts < seen) samples.set(ev.id, ev.ts);
  }

  const appPid = [sends, touches].find((list) => list.length > 0)?.[0]?.tgid;
  return {
    renderPid,
    appPid,
    sends,
    touches,
    frames: [...samples.values()].sort((a, b) => a - b)
  };
}

function scrollGestures(touches, appPid) {
  const own = touches
    .filter((t) => t.tgid === appPid)
    .sort((a, b) => a.ts - b.ts);
  const gestures = [];
  let open;
  for (const t of own) {
    if (t.type === 0) {
      open = { pointer: t.pointer, start: t.ts, end: undefined, x: t.x, y: t.y, moves: 0, travel: 0 };
      continue;
    }
    if (open === undefined || t.pointer !== open.pointer) continue;
    if (t.type === 2) {
      open.moves += 1;
      open.travel = Math.max(open.travel, Math.abs(t.x - open.x), Math.abs(t.y - open.y));
    } else if (t.type === 1) {
      open.end = t.ts;
      gestures.push(open);
      open = undefined;
    }
  }
  return gestures.filter((g) => g.moves >= MIN_MOVES && g.travel >= MIN_TRAVEL_PX);
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function round(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function analyze(text, options = {}) {
  const trace = parseTrace(text);
  const appPid = options.pid ?? trace.appPid;
  if (appPid === undefined) throw new Error('no application PID in trace; pass --pid <pid>');

  const gestures = scrollGestures(trace.touches, appPid);
  if (gestures.length === 0) {
    throw new Error(`no scroll gesture (down/up with >= ${MIN_MOVES} moves and >= ${MIN_TRAVEL_PX}px travel) for PID ${appPid}`);
  }

  const frameIntervals = [];
  let frames = 0;
  let submissions = 0;
  let windowMs = 0;
  let frameSpanMs = 0;
  let moves = 0;
  for (const g of gestures) {
    const inWindow = (ts) => ts >= g.start && ts <= g.end;
    const fts = trace.frames.filter(inWindow);
    const sts = trace.sends.filter((s) => s.tgid === appPid && inWindow(s.ts)).map((s) => s.ts);
    frames += fts.length;
    submissions += sts.length;
    windowMs += (g.end - g.start);
    if (fts.length > 1) frameSpanMs += fts[fts.length - 1] - fts[0];
    moves += g.moves;
    for (let i = 1; i < fts.length; i++) frameIntervals.push(fts[i] - fts[i - 1]);
  }
  if (frames < 2) throw new Error(`need >= 2 screen-0 frames in the gesture window, got ${frames}`);

  const sorted = [...frameIntervals].sort((a, b) => a - b);
  const gaps = Object.fromEntries(GAP_THRESHOLDS_MS.map((limit) => [`${limit}ms`, frameIntervals.filter((d) => d >= limit).length]));

  return {
    appPid,
    renderPid: trace.renderPid,
    screen: SCREEN,
    gestures: gestures.length,
    moves,
    windowMs: round(windowMs),
    fenceSamples: trace.frames.length,
    frames,
    frameSpanMs: round(frameSpanMs),
    screenPresentFps: round(1000 * frames / windowMs),
    activePresentFps: round(frameIntervals.length > 0 ? 1000 / mean(frameIntervals) : 0),
    presentSpanPercent: round(100 * frameSpanMs / windowMs),
    appSubmissions: submissions,
    appSubmitRate: round(1000 * submissions / windowMs),
    p50IntervalMs: round(percentile(sorted, 0.5)),
    p95IntervalMs: round(percentile(sorted, 0.95)),
    gaps
  };
}

function traceLine(comm, pid, tgid, ts, payload) {
  return `${comm}-${pid} (${tgid}) [001] .... ${ts.toFixed(6)}: tracing_mark_write: ${payload}`;
}

function fixture({ jank = false, moves = 3 } = {}) {
  const lines = [];
  const start = 10;
  for (let i = 0; i < 6; i++) {
    // A 40 Hz-ish hole before the last-but-one frame models a dropped present.
    const ts = start + i * 0.008334 + (jank && i === 4 ? 0.0417 : 0);
    lines.push(traceLine('render_service', 200, 200, ts, `B|200|H:PresentFence_0 ${900 + i}|I38`));
    lines.push(traceLine('PresentFence_0', 201, 200, ts + 0.001, `B|200|H:Waiting for PresentFence_0 ${900 + i}|I38`));
    lines.push(traceLine('PresentFence_0', 201, 200, ts + 0.002, 'E|200|I38'));
  }
  for (let i = 0; i < 20; i++) {
    lines.push(traceLine('com.demo.app', 300, 300, start + 0.05 + i * 0.0167, `B|300|H:SendCommands, rsUIContext_:1|M0538`));
  }
  lines.push(traceLine('com.demo.app', 300, 300, start, 'B|300|H:DispatchTouchEvent id:7, pointX=500.000000 pointY=400.000000 type=0|M0539'));
  for (let i = 1; i <= moves; i++) {
    lines.push(traceLine('com.demo.app', 300, 300, start + i * 0.1, `B|300|H:DispatchTouchEvent id:7, pointX=500.000000 pointY=${(400 + i * 30).toFixed(6)} type=2|M0539`));
  }
  lines.push(traceLine('com.demo.app', 300, 300, start + 0.4, 'B|300|H:DispatchTouchEvent id:7, pointX=500.000000 pointY=520.000000 type=1|M0539'));
  return lines.sort((a, b) => Number(LINE.exec(a)[4]) - Number(LINE.exec(b)[4])).join('\n');
}

function selfTest() {
  const clean = analyze(fixture());
  assert.equal(clean.appPid, 300);
  assert.equal(clean.renderPid, 200);
  assert.equal(clean.fenceSamples, 6, 'duplicate fence lane must be deduped by fence id');
  assert.equal(clean.frames, 6);
  assert.equal(clean.gestures, 1);
  assert.equal(clean.screenPresentFps, 15);
  assert.ok(clean.activePresentFps > 115 && clean.activePresentFps < 125);
  assert.equal(clean.appSubmitRate, 50);
  assert.equal(clean.gaps['16.67ms'], 0);
  assert.equal(clean.gaps['33.33ms'], 0);

  const janky = analyze(fixture({ jank: true }));
  assert.equal(janky.gaps['16.67ms'], 1);
  assert.equal(janky.gaps['33.33ms'], 1);
  assert.equal(janky.gaps['66.67ms'], 0);

  const pidded = analyze(fixture(), { pid: 300 });
  assert.equal(pidded.frames, 6);

  // Windows 上 `hdc shell hitrace > file` 落盘是 CRLF；`\r` 是行终止符，
  // 不吞掉它会让整份 trace 一行都匹配不上（2026-12-14 真机 28.9 MB 单测踩到）。
  const crlf = analyze(fixture().replace(/\n/g, '\r\n'));
  assert.equal(crlf.frames, 6, 'CRLF trace must parse identically to LF');
  assert.equal(crlf.gestures, 1);
  assert.equal(crlf.screenPresentFps, 15);

  assert.throws(() => analyze(fixture({ moves: 1 })), /no scroll gesture/);
  assert.throws(() => analyze(fixture(), { pid: 999 }), /no scroll gesture/);
  assert.throws(() => analyze('', { pid: 300 }), /no scroll gesture/);
  console.log('self-test: ok');
}

function main(argv) {
  let tracePath;
  let pid;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--self-test') { selfTest(); return; }
    if (arg === '--pid') {
      pid = Number(argv[++i]);
      if (!Number.isInteger(pid)) throw new Error('--pid needs an integer PID');
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      console.log('usage: measure-harmony-scroll-frames.mjs <trace.txt> [--pid <appPid>] | --self-test');
      return;
    }
    if (tracePath !== undefined) throw new Error(`unexpected argument: ${arg}`);
    tracePath = arg;
  }
  if (tracePath === undefined) throw new Error('missing trace path (or --self-test)');

  const report = analyze(readFileSync(tracePath, 'utf8'), { pid });
  console.log(JSON.stringify(report, null, 2));
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
}
