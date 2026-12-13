#!/usr/bin/env node
/**
 * Measure frame pacing while the transcript streams, from a text hitrace capture
 * (`hitrace -t 25 -b 16384 graphic ace window`).
 *
 * 与 `measure-harmony-scroll-frames.mjs` 的分工：那个按「手指按下→松开」切窗口，
 * 只覆盖滚动；流式生成没有触摸手势，所以这里按**应用帧提交率**圈窗口——
 * 空闲时只有输入框光标闪烁（约 2–5 次/秒），流式下发时提交率明显更高，
 * 取「提交 ≥ 6 次/秒」的秒并允许 2 秒空档连接，就是 sustained 段。
 * 这样不依赖 trace 时间戳与墙钟的对齐（本机两者差约 3 秒，见 docs/native-workbench.md）。
 *
 * 用法：
 *   node tools/perf/measure-harmony-stream-frames.mjs <trace.txt> [--pid <appPid>]
 *
 * 输出一个 JSON：秒级时间线（上屏帧 / 提交）、自动窗口的帧数与间隔分位数、空闲基线帧率。
 * 帧只在内容变化时出现，所以读数是「上屏节奏」，不是「掉帧率」。
 */
import { readFileSync } from 'node:fs';

const SCREEN = 0;
const LINE = /^\s*(.*?)-(\d+)\s+\(\s*(\d+)\)\s+\[[^\]]+\]\s+\S+\s+(\d+\.\d+):\s+tracing_mark_write:\s+(.*)$/;
const BEGIN = /^B\|(\d+)\|(.*)\|([^|]*)$/;
const WAIT = /^H:Waiting for PresentFence_(\d+)\s+(\d+)$/;
const SEND = /^H:SendCommands/;

const traceFile = process.argv[2];
const pidIndex = process.argv.indexOf('--pid');
const wantedPid = pidIndex > 0 ? Number(process.argv[pidIndex + 1]) : undefined;
const text = readFileSync(traceFile, 'utf8');

const fences = [];
const sends = [];
const open = new Map();
for (const line of text.split('\n')) {
  const m = LINE.exec(line);
  if (!m) continue;
  const [, comm, pidText, tgidText, tsText, payload] = m;
  const pid = Number(pidText);
  const tgid = Number(tgidText);
  const ts = Number(tsText) * 1000;
  if (comm.startsWith('PresentFence_')) {
    const b = BEGIN.exec(payload);
    if (b) {
      const f = WAIT.exec(b[2]);
      open.set(pid, f ? { screen: Number(f[1]), id: Number(f[2]) } : undefined);
    } else if (payload.startsWith('E|')) {
      const done = open.get(pid);
      if (done) fences.push({ ts, tgid, ...done });
      open.delete(pid);
    }
    continue;
  }
  if (pid === 0) continue;
  const b = BEGIN.exec(payload);
  if (!b) continue;
  if (SEND.test(b[2])) sends.push({ ts, pid, tgid });
}

const appSends = wantedPid === undefined ? sends : sends.filter((s) => s.tgid === wantedPid);
const appPid = wantedPid ?? appSends[0]?.tgid;
const frames = fences.filter((f) => f.screen === SCREEN && (appPid === undefined || f.tgid !== undefined)).map((f) => f.ts).sort((a, b) => a - b);

const buckets = new Map();
for (const f of frames) {
  const key = Math.floor(f / 1000);
  buckets.set(key, (buckets.get(key) ?? 0) + 1);
}
const sendBuckets = new Map();
for (const s of appSends) {
  const key = Math.floor(s.ts / 1000);
  sendBuckets.set(key, (sendBuckets.get(key) ?? 0) + 1);
}
const keys = [...new Set([...buckets.keys(), ...sendBuckets.keys()])].sort((a, b) => a - b);
const second0 = keys[0];
const timeline = keys.map((k) => ({ second: k - second0, presents: buckets.get(k) ?? 0, submits: sendBuckets.get(k) ?? 0 }));

const active = appSends.length > 0 ?
  { start: Math.min(...appSends.map((s) => s.ts)), end: Math.max(...appSends.map((s) => s.ts)) } : undefined;
let activeReport = null;
if (active !== undefined) {
  const inWindow = frames.filter((f) => f >= active.start && f <= active.end);
  const gaps = [];
  for (let i = 1; i < inWindow.length; i++) gaps.push(inWindow[i] - inWindow[i - 1]);
  gaps.sort((a, b) => a - b);
  const p = (q) => gaps.length === 0 ? 0 : Math.round(gaps[Math.min(gaps.length - 1, Math.max(0, Math.ceil(q * gaps.length) - 1))] * 100) / 100;
  activeReport = {
    durationMs: Math.round(active.end - active.start),
    frames: inWindow.length,
    fps: Math.round((inWindow.length / Math.max(1, active.end - active.start)) * 1000 * 100) / 100,
    submits: appSends.length,
    submitRate: Math.round((appSends.length / Math.max(1, active.end - active.start)) * 1000 * 100) / 100,
    gapP50ms: p(0.5), gapP95ms: p(0.95), maxGapMs: gaps.length ? Math.round(gaps[gaps.length - 1] * 100) / 100 : 0,
    over33ms: gaps.filter((g) => g > 33.33).length
  };
}

// 自动窗口：流式下发时应用提交率显著高于光标基线（基线约 2–5 次/秒），
// 取「提交 ≥ 6 次/秒」的秒并允许 1 秒空档连接，得到 sustained 段。
const HOT_SUBMITS = 6;
let autoReport = null;
if (keys.length > 0) {
  const hotAbs = [...sendBuckets.entries()].filter(([, n]) => n >= HOT_SUBMITS).map(([k]) => k).sort((a, b) => a - b);
  if (hotAbs.length > 0) {
    const startSec = hotAbs[0] - second0;
    let endSec = startSec;
    for (const sec of hotAbs) {
      const rel = sec - second0;
      if (rel - endSec <= 2) endSec = rel;
    }
    const start = second0 * 1000 + startSec * 1000;
    const end = second0 * 1000 + (endSec + 1) * 1000;
    const inWindow = frames.filter((f) => f >= start && f <= end);
    const gaps = [];
    for (let i = 1; i < inWindow.length; i++) gaps.push(inWindow[i] - inWindow[i - 1]);
    gaps.sort((a, b) => a - b);
    const p = (q) => gaps.length === 0 ? 0 : Math.round(gaps[Math.min(gaps.length - 1, Math.max(0, Math.ceil(q * gaps.length) - 1))] * 100) / 100;
    const submits = appSends.filter((s) => s.ts >= start && s.ts <= end).length;
    const idleFrames = frames.filter((f) => f < start || f > end);
    const idleSpanMs = Math.max(1, (Math.max(...frames) - Math.min(...frames)) - (end - start));
    autoReport = {
      hotSeconds: hotAbs.map((k) => k - second0 - startSec),
      durationMs: Math.round(end - start),
      frames: inWindow.length,
      fps: Math.round((inWindow.length / Math.max(1, end - start)) * 1000 * 100) / 100,
      submits, submitRate: Math.round((submits / Math.max(1, end - start)) * 1000 * 100) / 100,
      gapP50ms: p(0.5), gapP95ms: p(0.95), maxGapMs: gaps.length ? Math.round(gaps[gaps.length - 1] * 100) / 100 : 0,
      over33ms: gaps.filter((g) => g > 33.33).length,
      idleFps: Math.round((idleFrames.length / idleSpanMs) * 1000 * 100) / 100
    };
  }
}

console.log(JSON.stringify({ trace: traceFile, appPid, totalPresents: frames.length, totalSubmits: appSends.length, active: activeReport, auto: autoReport, timeline }, null, 2));
