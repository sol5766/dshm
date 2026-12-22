#!/usr/bin/env node
/**
 * P3 冷启首帧辅助测量：screenrecord 帧检测（与 `measure-device-perf.mjs` 的 hilog 标记互补）。
 *
 * 口径：
 *   1. 设备侧 `aa force-stop` 后，先起 `screenrecord` 录屏，再 `aa start` 拉起 EntryAbility；
 *   2. 录屏结束后拉回 PC，用本地 ffmpeg `blackdetect` 定位首个「黑场 → 内容」区间，
 *      把黑场结束时刻换算成相对启动 t0 的首帧延迟；
 *   3. hilog 标记受渲染 / 窗口阶段日志落盘影响，screenrecord 帧检测直接看像素，二者互为复核。
 *
 * 纯函数（黑场区间解析 / 首帧偏移）在 `--self-test` 下用合成日志回放，不需要设备或 ffmpeg。
 * 设备流程只读设备 + 录屏临时文件；不安装、不卸载、不清数据。ffmpeg 缺失时保留录屏产物并标注
 * 「分析待本地 ffmpeg」，不伪造首帧结果。
 *
 * 用法（工程根，设备已 `hdc list targets` 可见）：
 *   node tools/perf/measure-cold-start-frames.mjs --device 7ZU0226403000317
 *   node tools/perf/measure-cold-start-frames.mjs --duration 12 --out dist/perf
 *   node tools/perf/measure-cold-start-frames.mjs --self-test
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDevecoRoot } from '../lib/deveco-home.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const DEFAULTS = {
  device: '7ZU0226403000317',
  bundle: 'com.dshm.dshclient',
  ability: 'EntryAbility',
  duration: 12,
  out: 'dist/perf',
  video: 'cold-first.mp4'
};

/** 解析 ffmpeg blackdetect 日志：`black_start:0.0 black_end:1.24 black_duration:1.24`。 */
function parseBlackDetectLog(log) {
  const intervals = [];
  const re = /black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g;
  let match;
  while ((match = re.exec(String(log ?? ''))) !== null) {
    intervals.push({
      start: Number(match[1]),
      end: Number(match[2]),
      duration: Number(match[3])
    });
  }
  return intervals;
}

/**
 * 由黑场区间算首帧偏移（毫秒）。
 * - 没有黑场区间：内容从第一帧就在，偏移 0；
 * - 有黑场：首帧 = 首个黑场区间的结束时刻；
 * - videoStartMs 为录屏相对启动 t0 的起点偏移（录屏通常先于 aa start 起，用于对齐墙钟）。
 */
function firstContentOffsetMs(intervals, videoStartMs = 0) {
  if (!Array.isArray(intervals) || intervals.length === 0) return 0;
  const first = intervals[0];
  return Math.max(0, Math.round(first.end * 1000) - videoStartMs);
}

function resolveHdc() {
  const fromEnv = process.env.DSHM_HDC;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const roots = [
    process.env.DEVECO_HOME,
    resolveDevecoRoot(),
    join(process.env.USERPROFILE ?? '', 'AppData/Local/Huawei/Sdk'),
  ].filter((root) => typeof root === 'string' && root.length > 0);
  const candidates = [];
  for (const root of roots) {
    candidates.push(join(root, 'sdk', 'default', 'openharmony', 'toolchains', 'hdc.exe'));
    candidates.push(join(root, 'default', 'openharmony', 'toolchains', 'hdc.exe'));
    candidates.push(join(root, 'openHarmony', 'Sdk', 'toolchains', 'hdc.exe'));
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'hdc';
}

const HDC = resolveHdc();

function runHdc(args, opts) {
  const targs = opts && opts.device ? ['-t', opts.device] : [];
  try {
    return execFileSync(HDC, [...targs, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    return (err.stdout ?? '') + (err.stderr ?? '');
  }
}

function listTargets() {
  const raw = execFileSync(HDC, ['list', 'targets'], { encoding: 'utf8' });
  return raw.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line.length > 0 && line !== '[Empty]');
}

/**
 * 本地 ffmpeg 解析：环境变量 DSHM_FFMPEG_EXE 优先；其次 pylibs 自带 imageio_ffmpeg
 * 二进制（与 analyze-screenrecord.py 同一套 pylibs 目录）；最后回退 PATH。
 * 只用于决定能否离线解析录屏；缺失时保留录屏产物并标注，不伪造首帧。
 */
function resolveFfmpeg() {
  const envExe = process.env.DSHM_FFMPEG_EXE;
  if (envExe && existsSync(envExe)) return { exe: envExe, source: 'env' };
  const pylibs = [
    process.env.DSHM_PYLIBS,
    'D:\\Temp\\dshm-r206-tools\\pylibs',
    join(ROOT, 'tools', 'perf', '_pylibs')
  ].filter(Boolean);
  for (const dir of pylibs) {
    const binDir = join(dir, 'imageio_ffmpeg', 'binaries');
    try {
      const hits = readdirSync(binDir).filter((f) => /^ffmpeg-.*\.exe$/.test(f));
      if (hits.length > 0) return { exe: join(binDir, hits[0]), source: 'pylibs-imageio' };
    } catch { /* 目录不存在则跳过 */ }
  }
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return { exe: 'ffmpeg', source: 'path' };
  } catch {
    return null;
  }
}

function analyzeVideo(localVideo, opts) {
  const ffmpeg = resolveFfmpeg();
  if (ffmpeg === null) {
    return {
      firstFrameDelayMs: null,
      source: 'screenrecord-staged',
      note: '本地未找到 ffmpeg；录屏已保留，需在带 ffmpeg 的环境跑 blackdetect 复核首帧'
    };
  }
  let log = '';
  try {
    execFileSync(ffmpeg.exe, ['-i', localVideo, '-vf', 'blackdetect=black_thresh=0.92', '-f', 'null', '-'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    log = (err.stdout ?? '') + (err.stderr ?? '');
  }
  const intervals = parseBlackDetectLog(log);
  return {
    firstFrameDelayMs: firstContentOffsetMs(intervals, 0),
    source: 'screenrecord-blackdetect',
    ffmpegSource: ffmpeg.source,
    blackIntervals: intervals
  };
}

function captureColdStart(opts) {
  const remote = `/data/local/tmp/${opts.video}`;
  mkdirSync(resolve(ROOT, opts.out), { recursive: true });
  const localVideo = join(resolve(ROOT, opts.out), opts.video);

  runHdc(['shell', `aa force-stop ${opts.bundle}`], opts);
  // screenrecord 先于 aa start 起；录屏起点相对启动 t0 的偏移在报告里保留。
  const recorder = spawn(HDC, ['-t', opts.device, 'shell', `screenrecord --time-limit ${opts.duration} ${remote}`]);
  const t0 = Date.now();
  runHdc(['shell', `aa start -b ${opts.bundle} -a ${opts.ability}`], opts);
  const startDelayMs = Date.now() - t0;

  const deadline = Date.now() + opts.duration * 1000;
  while (Date.now() < deadline) {
    const before = Date.now();
    while (Date.now() - before < 500) { /* spin */ }
  }
  recorder.kill();
  runHdc(['file', 'recv', remote, localVideo], opts);

  const analysis = existsSync(localVideo) ? analyzeVideo(localVideo, opts)
    : { firstFrameDelayMs: null, source: 'screenrecord-missing', note: '录屏文件未拉回，需复核 hdc 权限' };

  return {
    phase: 'cold-start-first-frame',
    bundle: opts.bundle,
    capturedAt: new Date().toISOString(),
    startDelayMs,
    video: localVideo,
    ...analysis
  };
}

function parseArgs(argv) {
  const opts = { ...DEFAULTS };
  const num = (v) => Number(v);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[i + 1];
    if (arg === '--device') { opts.device = next(); i += 1; }
    else if (arg === '--bundle') { opts.bundle = next(); i += 1; }
    else if (arg === '--ability') { opts.ability = next(); i += 1; }
    else if (arg === '--duration') { opts.duration = num(next()); i += 1; }
    else if (arg === '--out') { opts.out = next(); i += 1; }
    else if (arg === '--video') { opts.video = next(); i += 1; }
  }
  return opts;
}

function runSelfTest() {
  const failures = [];
  const check = (name, cond) => { if (!cond) failures.push(name); };

  const logOne = '[blackdetect @ 0x55f8a2] black_start:0.00 black_end:1.24 black_duration:1.24\n'
    + '[blackdetect @ 0x55f8a2] black_start:3.10 black_end:3.55 black_duration:0.45';
  const intervals = parseBlackDetectLog(logOne);
  check('selftest/black-intervals: 解析出两段黑场', intervals.length === 2);
  check('selftest/first-content: 首帧取首段黑场结束', firstContentOffsetMs(intervals) === 1240);
  check('selftest/video-offset: 对齐录屏起点偏移', firstContentOffsetMs(intervals, 200) === 1040);

  check('selftest/no-black: 无黑场区间偏移为 0', firstContentOffsetMs([]) === 0);
  check('selftest/empty-log: 空日志不抛错', parseBlackDetectLog('').length === 0);

  if (failures.length > 0) {
    console.error(`自检失败：${failures.length} 项未通过：`);
    for (const f of failures) console.error(`✗ ${f}`);
    process.exit(3);
  }
  console.log('自检通过：blackdetect 区间解析、首帧偏移对齐、无黑场兜底全部通过。');
}

function main() {
  if (process.argv.includes('--self-test')) {
    runSelfTest();
    return;
  }
  const opts = parseArgs(process.argv.slice(2));
  const targets = listTargets();
  if (targets.length === 0) {
    console.error('没有在线设备（hdc list targets 为空）。接上平板后重跑。');
    process.exit(2);
  }
  if (!targets.includes(opts.device)) {
    console.error(`未找到设备 ${opts.device}；在线设备：${targets.join(', ')}`);
    process.exit(2);
  }
  const report = captureColdStart(opts);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportPath = join(resolve(ROOT, opts.out), `cold-first-frame-${stamp}.json`);
  writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`采集完成：${reportPath}`);
  console.log(`首帧延迟：${report.firstFrameDelayMs === null ? '未测得（见 note）' : report.firstFrameDelayMs + ' ms'}`
    + `（来源：${report.source}）`);
}

main();
