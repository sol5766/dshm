#!/usr/bin/env node
/**
 * Deterministic device-session fixture writer.
 *
 * Emits a real alpha.3 `session.v4.jsonl.zstd` (400 turns / 20,000 execution steps by
 * default) using the staged core's official encoder, then re-reads the written
 * bytes through the same official catalog restore path so every row passes the
 * installed Session validator. No model calls, no network.
 *
 * Usage:
 *   node tools/perf/generate-device-session.mjs \
 *     --core <dsh-core dir> --out <sessions root | *.jsonl.zstd> [--cwd <abs path>] \
 *     [--turns 400] [--steps 50] [--id synthetic-perf-400t-20000s]
 *
 * Layout when --out is a directory (the device session root):
 *   <out>/_no-cwd/<id>/session.v4.jsonl.zstd            (default)
 *   <out>/--<project key>--/<id>/session.v4.jsonl.zstd   (with --cwd)
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as zlib from 'node:zlib';

/* Built-in zlib zstd exists from Node 22.15; this checkout's default shell may be older. */
const HAS_ZLIB_ZSTD = typeof zlib.zstdCompressSync === 'function' &&
  typeof zlib.zstdDecompressSync === 'function';

function zstdCli(args, input) {
  const run = spawnSync('zstd', args, { input, maxBuffer: 1 << 30 });
  if (run.error !== undefined || run.status !== 0) {
    throw new Error(`zstd CLI unavailable and node:zlib has no zstd (need Node >= 22.15): ${run.error?.message ?? String(run.stderr)}`);
  }
  return run.stdout;
}

function compressZstd(buffer) {
  return HAS_ZLIB_ZSTD ? zlib.zstdCompressSync(buffer) : zstdCli(['-q', '-19', '--stdout'], buffer);
}

function decompressZstd(buffer) {
  return HAS_ZLIB_ZSTD ? zlib.zstdDecompressSync(buffer) : zstdCli(['-q', '-d', '--stdout'], buffer);
}

/* 会话文件是**多帧** zstd：首帧只有 header，之后每帧一到多轮事件。设备侧持久化读取器
 * 逐帧解压；而 node:zlib 的 `zstdDecompressSync` 对拼接流只回第一帧（Node 22.23 实测），
 * 于是"写完之后再用官方 restore 复核"这道自检会读成 `0 events`（60k/20k 都复现）。
 * 自检必须和设备同一个走法——按帧边界解压，再整体喂给 restore。 */
const ZSTD_FRAME_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

function zstdFrameStarts(buffer) {
  const starts = [];
  let at = buffer.indexOf(ZSTD_FRAME_MAGIC, 0);
  while (at >= 0) {
    starts.push(at);
    at = buffer.indexOf(ZSTD_FRAME_MAGIC, at + 4);
  }
  return starts;
}

/**
 * 解压拼接的多帧 zstd。
 *
 * 帧边界靠 magic 数定位；压缩体里恰好出现同一串字节时会切错，因此结果必须与
 * 写入时的原始字节数对齐（调用方比对 `rawBytes`），对不齐就回退到整段解压。
 */
function decompressZstdFrames(buffer) {
  const starts = zstdFrameStarts(buffer);
  if (starts.length <= 1) {
    return decompressZstd(buffer);
  }
  try {
    const parts = [];
    for (let index = 0; index < starts.length; ++index) {
      const from = starts[index];
      const to = index + 1 < starts.length ? starts[index + 1] : buffer.length;
      parts.push(decompressZstd(buffer.subarray(from, to)));
    }
    return Buffer.concat(parts);
  } catch (error) {
    return decompressZstd(buffer);
  }
}

const TURNS = 400;
const STEPS = 50;
const SEED = 20261210;
const CREATED_AT = Date.UTC(2026, 11, 10, 0);
const SESSION_ID = 'synthetic-perf-400t-20000s';
const PROVIDER = 'synthetic';
const MODEL = 'fixture';

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  if (at < 0) return fallback;
  const value = process.argv[at + 1];
  return value === undefined || value.startsWith('--') ? fallback : value;
}

function fail(message) {
  console.error(`generate-device-session: ${message}`);
  process.exit(2);
}

/** Find the staged core's node_modules without hard-coding its version. */
function defaultCore() {
  const root = resolve(fileURLToPath(new URL('../../dist/core/work', import.meta.url)));
  for (const name of readdirSync(root)) {
    const candidate = join(root, name, 'node_modules');
    try {
      if (statSync(candidate).isDirectory()) return join(root, name);
    } catch (_) { /* not a packed core */ }
  }
  fail('no staged core found; pass --core <dist/core/work/dsh-core-...>');
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Same readable project key rule as the JSONL persistence backend. */
function projectKey(cwd) {
  let readable = '';
  let separatorRun = false;
  for (let index = 0; index < cwd.length; index++) {
    const code = cwd.charCodeAt(index);
    const ch = cwd[index];
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      separatorRun = false;
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0');
      separatorRun = false;
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`;
}

function buildEvents(turns, stepsPerTurn) {
  const random = mulberry32(SEED);
  const events = [];
  const cut = () => CREATED_AT + 5 * (events.length + 1);
  let seq = 0;
  const push = (type, data, surfaceOp) => {
    const event = { type, seq: seq++, time: cut(), data };
    if (surfaceOp !== undefined) event.surfaceOp = surfaceOp;
    events.push(event);
  };

  for (let turn = 1; turn <= turns; turn++) {
    const tag = `p${turn}`;
    push('turn/start', { turn });
    push('user/message', {
      id: `user-${tag}`,
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: turn === 1 ? "DSHM synthetic session " + turns + "x" + stepsPerTurn : "prompt " + tag }]
    }, 'append');
    for (let step = 1; step <= stepsPerTurn; step++) {
      push('step/start', { turn, step });
      const words = 4 + Math.floor(random() * 8);
      push('assistant/message', {
        turn,
        step,
        stream: [],
        message: {
          id: `assistant-${tag}-${step}`,
          role: 'assistant',
          source: { kind: 'model', provider: PROVIDER, model: MODEL },
          content: [{ type: 'text', text: `answer ${tag}.${step} `.repeat(words) }]
        }
      }, 'append');
      push('step/end', { turn, step });
    }
    push('turn/end', { turn, reason: { kind: 'completed' } });
  }
  return events;
}

async function main() {
  const coreArg = arg('core', '');
  const core = coreArg === '' ? defaultCore() : resolve(coreArg);
  const outArg = arg('out', '');
  if (outArg === '') fail('pass --out <sessions root | *.jsonl.zstd>');
  const cwdArg = arg('cwd', '');
  const sessionId = arg('id', SESSION_ID);
  if (!/^synthetic-[a-z0-9-]{1,80}$/.test(sessionId)) fail('--id must start with synthetic-');
  const turns = Number(arg('turns', TURNS));
  const steps = Number(arg('steps', STEPS));
  if (!Number.isSafeInteger(turns) || turns <= 0 || !Number.isSafeInteger(steps) || steps <= 0) {
    fail('--turns/--steps must be positive integers');
  }
  if (cwdArg !== '' && !/^(?:[A-Za-z]:[\\/]|\/)/.test(cwdArg)) fail('--cwd must be an absolute path');

  const catalogUrl = pathToFileURL(
    join(core, 'node_modules', '@deepseek-ai', 'dsh-session-format-catalog', 'lib', 'index.js')).href;
  const { sessionFormatCatalog: catalog } = await import(catalogUrl);

  const header = {
    version: 4,
    id: sessionId,
    createdAt: CREATED_AT,
    isSeeded: false,
    delegationDepth: 0,
    ...cwdArg === '' ? {} : { cwd: cwdArg }
  };

  const events = buildEvents(turns, steps);
  const headerLine = JSON.stringify(catalog.encodeCurrentHeader(header, 0)) + '\n';
  // The persistence reader peeks into the first physical frame for its header.
  const frames = [compressZstd(Buffer.from(headerLine, 'utf8'))];
  const eventsPerTurn = 3 * steps + 3;
  let rawBytes = Buffer.byteLength(headerLine);
  for (let offset = 0; offset < events.length; offset += eventsPerTurn) {
    const batch = events.slice(offset, offset + eventsPerTurn);
    const body = batch.map((event) => JSON.stringify(catalog.encodeCurrentEvent(event))).join('\n') + '\n';
    const bytes = Buffer.from(body, 'utf8');
    frames.push(compressZstd(bytes));
    rawBytes += bytes.length;
  }
  const bytes = Buffer.concat(frames);

  const outPath = outArg.endsWith('.jsonl.zstd')
    ? resolve(outArg)
    : join(resolve(outArg), cwdArg === '' ? '_no-cwd' : projectKey(cwdArg), sessionId, 'session.v4.jsonl.zstd');
  mkdirSync(join(outPath, '..'), { recursive: true });
  writeFileSync(outPath, bytes);

  /* Official restore validation over the bytes actually written. */
  const decoded = decompressZstdFrames(readFileSync(outPath)).toString('utf8');
  if (Buffer.byteLength(decoded) !== rawBytes) {
    fail(`restore input is ${Buffer.byteLength(decoded)} bytes, writer laid down ${rawBytes} `
      + `(frames=${frames.length}); the multi-frame decode lost data`);
  }
  const lines = decoded.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const storedHeader = JSON.parse(lines[0]);
  const restore = catalog.createRestore(storedHeader, { recovery: 'strict', validation: 'current' });
  for (const line of lines.slice(1)) restore.decodeRow(JSON.parse(line));
  const artifact = restore.finish();
  if (artifact.events.length !== events.length) {
    fail(`restore returned ${artifact.events.length} events, expected ${events.length}`);
  }

  console.log(`wrote ${outPath}`);
  console.log(`session=${artifact.header.id} v${artifact.header.version} events=${artifact.events.length} ` +
    `turns=${turns} steps=${turns * steps} bytes=${bytes.length} raw=${rawBytes} frames=${frames.length}`);
  console.log(`cwd-less layout=${cwdArg === '' ? '_no-cwd' : projectKey(cwdArg)}`);
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
