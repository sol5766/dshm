#!/usr/bin/env node
/**
 * P3 真机性能 / 冗余采集器（只读设备，不安装、不卸载、不清数据）。
 *
 * 对应 `docs/PARITY-AND-PLUGIN-GAPS.md` 的 P3：在受控平板上采集首帧、帧率、CPU、
 * 内存、ArkWeb/槽位挂载计数与回收表现。离线源码不变量由 `check-p3-performance-redundancy.mjs`
 * 守住；本工具只负责把真机剖面数据落到 JSON，供后续判读。
 *
 * 采集项：
 *   · 冷启：force-stop → 拉起 EntryAbility → 进程出现 / 就绪标记的墙钟时长。
 *     就绪判定只匹配本次启动之后新增的日志内容（启动前先记录基线文本），旧 READY 行
 *     不再计入；首帧未直接测量，需配合截图 `snapshot_display` 或帧采样面板复核。
 *   · 稳态 / 滚动：按间隔采样 `/proc/<pid>/status` 的 VmRSS、`/proc/<pid>/stat` 的
 *     utime+stime，折算 CPU% 与 RSS 均值 / 峰值。滚动阶段通过 `uitest uiInput swipe`
 *     在内容区按固定节奏上下滑动，坐标 / 时长 / 间隔可配置，默认对平板安全。
 *   · 挂载计数：`uitest dumpLayout` 导出布局，按节点 id 前缀统计管理槽、行 leading /
 *     trailing / action 槽对应的承载面数量（代理 ArkWeb 实例数）。
 *   · 回收：会话切换 / 离开后再取一次布局，对比挂载计数是否回落；记录 RSS 是否随
 *     重复切换单调爬升。脚本不伪造真实切换：`--switch-action` 标明切换方式，缺省
 *     `manual` 表示需要人工在设备旁完成切换，before/after 布局与 RSS 仅作静态对照。
 *
 * 用法（在工程根执行，设备已 `hdc list targets` 可见）：
 *   node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase all
 *   node tools/measure-device-perf.mjs --phase cold-start --duration 20 --interval 250
 *   node tools/measure-device-perf.mjs --phase scroll --scroll-swipes 10 --duration 20
 *   node tools/measure-device-perf.mjs --phase session-switch --iterations 3 --switch-action manual
 *   node tools/measure-device-perf.mjs --self-test
 *
 * 仅读设备；不调用 `hdc install`、`hdc uninstall`、`aa force-stop` 之外的写操作。
 * 阈值是初始基线，需用首份真机剖面校准后再固化为门禁。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDevecoRoot } from './lib/deveco-home.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const LOG_FILES = ['node-output.log', 'dshm-host.log'];
const LOG_DIR = (bundle) => `/data/app/el2/100/base/${bundle}/haps/entry/files`;
/** 端侧启动分段标记 JSONL 目录（platform/diagnostics/StartupMarks.ets 落盘）。 */
const STARTUP_MARK_DIR = (bundle) => `${LOG_DIR(bundle)}/dsh/logs/startup`;

const DEFAULTS = {
  device: '7ZU0226403000317',
  bundle: 'com.dshm.dshclient',
  ability: 'EntryAbility',
  duration: 20,
  interval: 250,
  iterations: 3,
  out: 'dist/perf',
  readyMarker: 'READY|FIRST_FRAME|history ready|core ready',
  // 严格就绪模式：基线缺失 / 日志被轮转截断时，不把现有内容判成本次启动就绪。
  strictReady: false,
  // 冷启首帧直接测量：启动后抓 hilog 缓冲，按窗口 / 渲染首帧标记算墙钟延迟；
  // 缺省关闭以保持既有口径，首帧标记未命中时记 marker-not-found，不伪造首帧。
  firstFrame: false,
  // 滚动阶段：滑动次数、单次滑动时长 ms、两次滑动间隔 ms；坐标缺省按屏幕尺寸百分比
  // 落在内容区中段（避开顶栏 / 侧栏边缘），可用绝对坐标参数覆盖。
  scrollSwipes: 10,
  scrollDuration: 250,
  scrollPause: 350,
  scrollWidth: null,
  scrollHeight: null,
  scrollX1: null,
  scrollY1: null,
  scrollX2: null,
  scrollY2: null,
  // manual：人工在设备旁切换；none：不切换只采样；scripted:<id>：预留，当前不驱动切换。
  switchAction: 'manual',
  // 初始判据（毫秒 / 百分比 / 计数），真机首跑后按基线校准。
  criteria: {
    coldStartFirstFrameMs: 2500,
    warmStartFirstFrameMs: 1500,
    idleCpuPct: 8,
    scrollCpuPct: 25,
    rssGrowthOnSwitchPct: 15,
    maxRowSlotSurfaces: 3,
    // 每轮会话切换后，挂载计数相对上一轮稳态的允许涨幅（面数），防止隐藏面反复重建。
    mountGrowthOnSwitch: 0
  }
};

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
    else if (arg === '--interval') { opts.interval = num(next()); i += 1; }
    else if (arg === '--iterations') { opts.iterations = num(next()); i += 1; }
    else if (arg === '--out') { opts.out = next(); i += 1; }
    else if (arg === '--ready-marker') { opts.readyMarker = next(); i += 1; }
    else if (arg === '--phase') { opts.phase = next(); i += 1; }
    else if (arg === '--strict-ready') { opts.strictReady = true; }
    else if (arg === '--first-frame') { opts.firstFrame = true; }
    else if (arg === '--switch-action') { opts.switchAction = next(); i += 1; }
    else if (arg === '--scroll-swipes') { opts.scrollSwipes = num(next()); i += 1; }
    else if (arg === '--scroll-duration') { opts.scrollDuration = num(next()); i += 1; }
    else if (arg === '--scroll-pause') { opts.scrollPause = num(next()); i += 1; }
    else if (arg === '--scroll-width') { opts.scrollWidth = num(next()); i += 1; }
    else if (arg === '--scroll-height') { opts.scrollHeight = num(next()); i += 1; }
    else if (arg === '--scroll-x1') { opts.scrollX1 = num(next()); i += 1; }
    else if (arg === '--scroll-y1') { opts.scrollY1 = num(next()); i += 1; }
    else if (arg === '--scroll-x2') { opts.scrollX2 = num(next()); i += 1; }
    else if (arg === '--scroll-y2') { opts.scrollY2 = num(next()); i += 1; }
  }
  if (!opts.phase) opts.phase = 'all';
  return opts;
}

/** 解析 hdc 路径：环境变量优先，其次统一解析口给出的 DevEco/CLT 根，再探测用户目录 SDK，最后 PATH。 */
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

function pidOf(bundle, opts) {
  const out = runHdc(['shell', `pidof ${bundle}`], opts ?? { device: undefined });
  const match = /\d+/.exec(out);
  return match ? Number(match[0]) : null;
}

function readProc(pid, opts) {
  const status = runHdc(['shell', `cat /proc/${pid}/status`], opts ?? { device: undefined });
  const stat = runHdc(['shell', `cat /proc/${pid}/stat`], opts ?? { device: undefined });
  const rssMatch = /^VmRSS:\s*(\d+)\s*kB/m.exec(status);
  const rssKb = rssMatch ? Number(rssMatch[1]) : null;
  // /proc/<pid>/stat：comm 内含空格时按右括号后切分；fields[0] 是 state（原第 3 列），
  // 原第 14/15 列 utime/stime 位于 fields[11]/fields[12]（时钟滴答）。
  const rb = stat.lastIndexOf(')');
  let utime = null; let stime = null;
  if (rb >= 0) {
    const fields = stat.slice(rb + 2).split(/\s+/);
    utime = Number(fields[11]);
    stime = Number(fields[12]);
  }
  return { pid, rssKb, utime, stime, at: Date.now() };
}

function cpuPercent(prev, curr, fallbackIntervalMs) {
  if (prev === null || curr.utime === null || curr.stime === null) return null;
  const ticksPerSec = 100; // 常见 OH/Linux 内核 HZ
  const elapsedTicks = (curr.utime + curr.stime) - (prev.utime + prev.stime);
  // 采样间隔不能固定用 spin 的 intervalMs：hdc 读取和滚动注入本身可能阻塞数秒，
  // 必须用两次 /proc 读取的实际时间差，否则滑动阶段 CPU 会被放大数倍。
  const observedMs = Number.isFinite(prev.at) && Number.isFinite(curr.at) && curr.at > prev.at
    ? curr.at - prev.at : fallbackIntervalMs;
  const seconds = Math.max(observedMs / 1000, 1e-3);
  return Math.round((elapsedTicks / ticksPerSec / seconds) * 1000) / 10;
}

/* ── 日志增量匹配（纯函数，可自测） ─────────────────────────────────────── */

/** 读取设备侧持久日志文本；文件缺失或不可读时返回空串。 */
function readRemoteLog(opts, name) {
  return runHdc(['shell', `cat ${LOG_DIR(opts.bundle)}/${name}`], opts);
}

/** 启动前记录各日志基线：保留全文用于前缀比对，同时记录长度便于判读。 */
function captureLogBaseline(opts) {
  return LOG_FILES.map((name) => {
    const text = readRemoteLog(opts, name);
    return { name, exists: text.length > 0, size: text.length, text };
  });
}

/**
 * 由基线与当前内容推导本次启动的增量文本。
 * - 基线文件在启动前不存在：当前内容视为新增（rotated=true）。
 * - 当前文本以基线开头：只取追加部分（truncated=false）。
 * - 否则视为日志被轮转 / 重写：整段当前内容按新增处理并打 truncated 标记，保守判读。
 */
function deriveIncremental(baseline, current) {
  if (baseline === null || baseline.exists === false) {
    return { text: current, truncated: true, rotated: true };
  }
  if (current.startsWith(baseline.text)) {
    return { text: current.slice(baseline.text.length), truncated: false, rotated: false };
  }
  return { text: current, truncated: true, rotated: false };
}

/** 在增量文本上匹配就绪标记；返回是否命中与命中来源文本段。 */
function matchReadyMarker(incremental, markerSource) {
  const re = new RegExp(markerSource, 'i');
  return { matched: re.test(incremental.text), truncated: incremental.truncated, rotated: incremental.rotated };
}

/**
 * 严格模式判定：基线无效（轮转 / 截断）时不把现有内容判就绪；
 * 非严格模式从宽命中，但仍带 truncated/rotated 标记供人工复核。
 */
function readyAllowed(verdict, strictReady) {
  const invalid = verdict.truncated || verdict.rotated;
  return verdict.matched && (!strictReady || !invalid);
}

/* ── 冷启首帧标记解析（纯函数，可自测） ────────────────────────────────── */

/**
 * 首帧标记正则按可信度排序：渲染层首帧 > 窗口阶段 > 应用就绪标记。
 * 正则只做离线匹配，不依赖具体厂商日志原文；未命中记 marker-not-found。
 */
const FIRST_FRAME_PATTERNS = [
  { source: 'render-first-frame', re: /drawFrame|render_service.*(first|frame)|FirstFrame|first-frame|firstFrame/i },
  { source: 'window-stage', re: /onWindowStageCreate|WindowStageCreate|windowStage ready|window shown/i },
  { source: 'startup-marks', re: /DSHM-STARTUP S3|DSHM-TRACE (ArkUI 工作区和会话列表可见|ArkWeb 内容可见帧)|loadContent 回调到达/i },
  { source: 'app-ready', re: /\bREADY\b|FIRST_FRAME|history ready|core ready/i }
];

/** 从一行 hilog / hitrace 文本取墙钟毫秒；支持 [epoch:ms] 与 `MM-DD HH:mm:ss.SSS` 两种时间戳。 */
function lineEpochMs(line) {
  const epoch = /\[epoch:(\d+)\]/.exec(line);
  if (epoch) return Number(epoch[1]);
  const tod = /(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\.(\d{3})/.exec(line);
  if (tod) {
    const today = new Date();
    return new Date(today.getFullYear(), Number(tod[1]) - 1, Number(tod[2]),
      Number(tod[3]), Number(tod[4]), Number(tod[5]), Number(tod[6])).getTime();
  }
  return null;
}

/**
 * 在启动后的日志增量里定位最早的首帧标记，返回相对 startWallMs 的延迟（毫秒）。
 * 早于起点的行（上一轮残留）忽略；多类标记命中取最早，保留来源与原文片段。
 */
function parseFirstFrame(lines, startWallMs) {
  let best = null;
  for (const raw of lines) {
    const line = String(raw ?? '');
    const at = lineEpochMs(line);
    if (at === null || at < startWallMs) continue;
    for (const { source, re } of FIRST_FRAME_PATTERNS) {
      if (re.test(line)) {
        const delayMs = Math.round(at - startWallMs);
        if (best === null || delayMs < best.delayMs) {
          best = { delayMs, source, line: line.trim().slice(0, 200) };
        }
        break;
      }
    }
  }
  return best;
}

/** 读取设备侧 hilog 持久缓冲（只读 dump）。 */
function readHilogDump(opts) {
  return runHdc(['shell', 'hilog -p'], opts);
}

/* ── 启动分段标记 JSONL（端侧打点，纯函数，可自测） ──────────────────────── */

/** 解析 JSONL 文本为标记对象；跳过空行与坏行。 */
function parseStartupMarkLines(text) {
  const out = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj.epochMs === 'number' && typeof obj.id === 'string') out.push(obj);
    } catch { /* 坏行忽略，保留其余标记 */ }
  }
  return out;
}

/** 从 `ls` 输出抽取 `<originMs>-<pid>.jsonl`，按 originMs 新→旧排序。 */
function parseStartupMarkFiles(listing) {
  const re = /(\d+)-(\d+)\.jsonl/g;
  const files = [];
  let match;
  while ((match = re.exec(String(listing ?? ''))) !== null) {
    files.push({ originMs: Number(match[1]), pid: Number(match[2]), file: `${match[1]}-${match[2]}.jsonl` });
  }
  return files.sort((a, b) => b.originMs - a.originMs);
}

/**
 * 选取首帧标记：phase=S_first_frame（id S3/S3F），epochMs 不早于启动起点；
 * 多类命中取最早，返回相对 startWallMs 的延迟。
 */
function firstFrameFromMarks(marks, startWallMs) {
  let best = null;
  for (const mark of marks) {
    const isFrame = mark.phase === 'S_first_frame' || mark.id === 'S3' || mark.id === 'S3F';
    if (!isFrame) continue;
    const at = Number(mark.epochMs);
    if (!Number.isFinite(at) || at < startWallMs) continue;
    const delayMs = Math.round(at - startWallMs);
    if (best === null || delayMs < best.delayMs) {
      best = {
        delayMs,
        source: 'startup-marks-jsonl',
        key: String(mark.key ?? ''),
        pid: typeof mark.pid === 'number' ? mark.pid : null,
        epochMs: at,
        line: JSON.stringify(mark)
      };
    }
  }
  return best;
}

/** 汇总各阶段相对启动起点的延迟（ms）；缺失或早于起点的阶段记 null。 */
function summarizeMarks(marks, startWallMs) {
  const want = ['S0', 'S1', 'S2', 'S3', 'S3F', 'S4', 'S5', 'S6', 'S7'];
  const byId = new Map();
  for (const mark of marks) {
    if (!byId.has(mark.id)) byId.set(mark.id, mark);
  }
  const summary = {};
  for (const id of want) {
    const mark = byId.get(id);
    if (mark && Number.isFinite(mark.epochMs) && mark.epochMs >= startWallMs) {
      summary[id] = { delayMs: Math.round(mark.epochMs - startWallMs), key: String(mark.key ?? '') };
    } else {
      summary[id] = null;
    }
  }
  return summary;
}

/** 列出设备上的启动标记文件（新→旧）；目录缺失/不可读返回空数组。 */
function listStartupMarkFiles(opts) {
  const listing = runHdc(['shell', `ls ${STARTUP_MARK_DIR(opts.bundle)}`], opts);
  return parseStartupMarkFiles(listing);
}

/**
 * 读取本轮启动的标记 JSONL；优先匹配当前 pid 的文件，避免重复冷启时读到上一轮残留。
 * 文件不可读时返回空标记列表。
 */
function readStartupMarks(opts, pid) {
  const files = listStartupMarkFiles(opts);
  if (files.length === 0) return { marks: [], files };
  const chosen = (pid !== null && pid !== undefined)
    ? files.find((f) => f.pid === Number(pid)) ?? files[0]
    : files[0];
  const text = runHdc(['shell', `cat ${STARTUP_MARK_DIR(opts.bundle)}/${chosen.file}`], opts);
  return { marks: parseStartupMarkLines(text), files };
}

/* ── 样本统计（纯函数，可自测） ────────────────────────────────────────── */

/** 汇总一组采样点的 RSS / CPU 均值与峰值；null 样本不计入。 */
function summarizeSamples(samples) {
  const rss = samples.filter((s) => s.rssKb !== null).map((s) => s.rssKb);
  const cpu = samples.filter((s) => s.cpuPct !== null).map((s) => s.cpuPct);
  return {
    samples: samples.length,
    rssKb: {
      avg: rss.length ? Math.round(rss.reduce((a, b) => a + b, 0) / rss.length) : null,
      peak: rss.length ? Math.max(...rss) : null
    },
    cpuPct: {
      avg: cpu.length ? Math.round((cpu.reduce((a, b) => a + b, 0) / cpu.length) * 10) / 10 : null,
      peak: cpu.length ? Math.max(...cpu) : null
    }
  };
}

/* ── 布局挂载计数（纯函数，可自测） ────────────────────────────────────── */

const SLOT_PREFIXES = {
  manager: 'desktopPluginManagerSlot-',
  rowLeading: 'desktopSessionRowLeadingSlot-',
  rowTrailing: 'desktopSessionRowTrailingSlot-',
  rowAction: 'desktopSessionRowActionSlot-'
};

/** 按节点 id 前缀统计承载面数量，代理 ArkWeb 实例数。 */
function countLayoutNodes(nodes) {
  const counts = {};
  for (const [label, prefix] of Object.entries(SLOT_PREFIXES)) {
    counts[label] = nodes.filter((node) => String(node.id).startsWith(prefix)).length;
  }
  counts.rowSlotTotal = counts.rowLeading + counts.rowTrailing + counts.rowAction;
  return counts;
}

function walkLayout(node, out) {
  if (!node) return;
  if (node.id) out.push(node);
  for (const child of node.children ?? []) walkLayout(child, out);
}

function dumpLayout(opts, tag) {
  const remote = `/data/local/tmp/perf-${tag}.json`;
  const local = join(resolve(ROOT, opts.out), `layout-${tag}.json`);
  runHdc(['shell', `uitest dumpLayout -p ${remote}`], opts);
  runHdc(['file', 'recv', remote, local], opts);
  if (!existsSync(local)) return { counts: {}, nodes: [] };
  let parsed;
  try { parsed = JSON.parse(readFileSync(local, 'utf8')); } catch { return { counts: {}, nodes: [] }; }
  const nodes = [];
  walkLayout(parsed, nodes);
  return { counts: countLayoutNodes(nodes), nodes };
}

function sampleSteady(opts, seconds, tag) {
  const samples = [];
  const intervalMs = Math.max(opts.interval, 50);
  const deadline = Date.now() + seconds * 1000;
  let prev = null;
  while (Date.now() < deadline) {
    const pid = pidOf(opts.bundle, opts);
    if (pid === null) {
      samples.push({ at: Date.now(), pid: null, rssKb: null, cpuPct: null });
      break;
    }
    const curr = readProc(pid, opts);
    curr.cpuPct = cpuPercent(prev, curr, intervalMs);
    samples.push(curr);
    prev = curr;
    const before = Date.now();
    while (Date.now() - before < intervalMs) { /* spin */ }
  }
  return { tag, summary: summarizeSamples(samples), samples };
}

/* ── 屏幕尺寸与滚动驱动 ────────────────────────────────────────────────── */

/** 读取屏幕尺寸；`wm size` 不可用时回退到配置 / 默认 2560×1600（平板常见档）。 */
function getScreenSize(opts) {
  const w = opts.scrollWidth;
  const h = opts.scrollHeight;
  if (w && h) return { w, h, source: 'config' };
  const raw = runHdc(['shell', 'wm size'], opts);
  const match = /(\d+)\s*x\s*(\d+)/.exec(raw);
  if (match) return { w: Number(match[1]), h: Number(match[2]), source: 'wm-size' };
  return { w: 2560, h: 1600, source: 'fallback' };
}

/** 解析滑动坐标：显式绝对坐标优先；否则按屏幕尺寸百分比落在内容区中段。 */
function resolveScrollPoints(opts, size) {
  const px = (v, ratio) => (v === null || v === undefined ? Math.round(size.w * ratio) : v);
  const py = (v, ratio) => (v === null || v === undefined ? Math.round(size.h * ratio) : v);
  return {
    x1: px(opts.scrollX1, 0.55),
    y1: py(opts.scrollY1, 0.72),
    x2: px(opts.scrollX2, 0.55),
    y2: py(opts.scrollY2, 0.28)
  };
}

function swipeOnce(opts, points) {
  const args = ['shell', `uitest uiInput swipe ${points.x1} ${points.y1} ${points.x2} ${points.y2} ${opts.scrollDuration}`];
  runHdc(args, opts);
}

function scrollPhase(opts) {
  const size = getScreenSize(opts);
  const points = resolveScrollPoints(opts, size);
  const samples = [];
  const intervalMs = Math.max(opts.interval, 50);
  const deadline = Date.now() + opts.duration * 1000;
  let prev = null;
  let swipesDone = 0;
  let nextSwipeAt = Date.now();
  while (Date.now() < deadline) {
    const now = Date.now();
    if (swipesDone < opts.scrollSwipes && now >= nextSwipeAt) {
      swipeOnce(opts, points);
      swipesDone += 1;
      nextSwipeAt = now + opts.scrollPause;
    }
    const pid = pidOf(opts.bundle, opts);
    if (pid === null) {
      samples.push({ at: now, pid: null, rssKb: null, cpuPct: null });
      break;
    }
    const curr = readProc(pid, opts);
    curr.cpuPct = cpuPercent(prev, curr, intervalMs);
    samples.push(curr);
    prev = curr;
    const before = Date.now();
    while (Date.now() - before < intervalMs) { /* spin */ }
  }
  return {
    phase: 'scroll',
    swipes: swipesDone,
    screenSize: size,
    scroll: { ...points, durationMs: opts.scrollDuration, pauseMs: opts.scrollPause },
    summary: summarizeSamples(samples),
    samples
  };
}

/* ── 冷启 ─────────────────────────────────────────────────────────────── */

function coldStart(opts) {
  // 启动前先记录持久日志基线，避免把上一轮残留的 READY 行算成本次启动就绪。
  const baseline = captureLogBaseline(opts);
  runHdc(['shell', `aa force-stop ${opts.bundle}`], opts);
  const t0 = Date.now();
  runHdc(['shell', `aa start -b ${opts.bundle} -a ${opts.ability}`], opts);
  let pid = null;
  let pidAt = null;
  const pidDeadline = t0 + 10_000;
  while (Date.now() < pidDeadline) {
    pid = pidOf(opts.bundle, opts);
    if (pid !== null) { pidAt = Date.now(); break; }
  }

  // 就绪标记：只在本次启动新增的日志内容上匹配；严格模式下基线缺失 / 轮转不判就绪。
  const readyDeadline = Date.now() + opts.duration * 1000;
  let readyAt = null;
  let readySource = 'timeout';
  let readyNote = '';
  while (Date.now() < readyDeadline) {
    const incrementals = baseline.map((b) => {
      const current = readRemoteLog(opts, b.name);
      return { name: b.name, ...deriveIncremental(b, current) };
    });
    const joined = incrementals.map((inc) => inc.text).join('\n');
    const verdict = matchReadyMarker({ text: joined }, opts.readyMarker);
    const baselineInvalid = incrementals.some((inc) => inc.rotated || inc.truncated);
    if (readyAllowed(verdict, opts.strictReady)) {
      readyAt = Date.now();
      readySource = baselineInvalid ? 'persistent-log-incremental-rotated' : 'persistent-log-incremental';
      readyNote = '日志基线在启动前已记录；命中来自本次启动新增内容';
      break;
    }
    if (opts.strictReady && baselineInvalid) {
      readySource = 'baseline-invalid';
      readyNote = '严格模式：日志基线缺失或被轮转，未把现有内容判成本次就绪';
      break;
    }
  }

  let firstFrame = null;
  let startupMarksSummary = null;
  if (opts.firstFrame) {
    // 端侧 JSONL 标记优先：S3/S3F 由 EntryAbility/页面首帧回调落盘，带 epochMs 与进程内 ts；
    // 缺失时回退 hilog dump 正则匹配，两者都未命中记 marker-not-found，不伪造首帧。
    const deviceMarks = readStartupMarks(opts, pid);
    startupMarksSummary = summarizeMarks(deviceMarks.marks, t0);
    firstFrame = firstFrameFromMarks(deviceMarks.marks, t0);
    if (firstFrame === null) {
      const dump = readHilogDump(opts);
      firstFrame = parseFirstFrame(dump.split(/\r?\n/), t0);
    }
  }

  const layout = dumpLayout(opts, 'cold-start');
  return {
    phase: 'cold-start',
    pid,
    pidDelayMs: pidAt === null ? null : pidAt - t0,
    readyDelayMs: readyAt === null ? null : readyAt - t0,
    readySource,
    readyStrict: opts.strictReady,
    readyNote,
    firstFrameMeasurement: opts.firstFrame
      ? (firstFrame === null ? 'marker-not-found' : firstFrame.source)
      : 'not-measured-directly',
    firstFrameDelayMs: firstFrame === null ? null : firstFrame.delayMs,
    firstFrameSource: firstFrame === null ? null : firstFrame.source,
    firstFrameLine: firstFrame === null ? null : firstFrame.line,
    startupMarks: startupMarksSummary,
    limitations: [
      '就绪为持久日志标记，不等于首帧上屏；首帧需截图时间戳或帧采样面板复核',
      'JSONL 首帧标记取 loadContent 回调 / 页面可见帧打点；hilog 标记依赖渲染 / 窗口阶段日志落盘；未命中记 marker-not-found，需 screenrecord 帧检测复核',
      '日志被轮转 / 重写时，增量匹配会打 truncated/rotated 标记，判读从宽但需人工复核'
    ],
    baseline: baseline.map((b) => ({ name: b.name, exists: b.exists, size: b.size })),
    layout: layout.counts
  };
}

/* ── 会话切换 / 插件面挂载回收 ──────────────────────────────────────────── */

function sessionSwitch(opts) {
  const rounds = [];
  let prevSteady = null;
  let prevAfterLayout = null;
  const action = String(opts.switchAction || 'manual');
  // 脚本不驱动真实会话切换：缺省 manual 表示需人工在设备旁完成；none 只静态采样；
  // scripted:<id> 为预留入口，当前同样不伪造切换结果。
  const scripted = action.startsWith('scripted:');
  const switchDriven = false;
  const switchMarker = action === 'none' ? 'skipped-manual' : 'manual-required';
  const switchNote = scripted
    ? 'scripted 切换为预留入口，当前未驱动真实会话切换；布局 / RSS 仅作静态对照'
    : action === 'none'
      ? '本轮未切换会话；前后布局与 RSS 只反映静态停留状态'
      : '脚本未执行真实会话切换；切换需人工在设备旁完成，before/after 布局与 RSS 仅作静态对照';

  for (let i = 0; i < opts.iterations; i += 1) {
    const before = dumpLayout(opts, `switch-${i}-before`);
    const steady = sampleSteady(opts, Math.min(opts.duration, 10), `switch-${i}`);
    const after = dumpLayout(opts, `switch-${i}-after`);
    const rssGrowth = prevSteady === null || prevSteady.summary.rssKb.avg === null
      ? null
      : Math.round(((steady.summary.rssKb.avg - prevSteady.summary.rssKb.avg) / prevSteady.summary.rssKb.avg) * 1000) / 10;
    const mountDelta = prevAfterLayout === null
      ? null
      : after.counts.rowSlotTotal - prevAfterLayout.rowSlotTotal;
    rounds.push({
      index: i,
      beforeLayout: before.counts,
      afterLayout: after.counts,
      steady,
      rssGrowthPct: rssGrowth,
      mountDeltaRowSlots: mountDelta
    });
    prevSteady = steady;
    prevAfterLayout = after.counts;
  }
  return {
    phase: 'session-switch',
    switchAction: action,
    switchDriven,
    switchMarker,
    switchNote,
    rounds
  };
}

/**
 * 只读诊断阶段：读取最新一轮启动标记 JSONL，相对 S0（origin）epoch 给出各阶段延迟；
 * 不发起 force-stop / aa start，不触碰前台应用。用于在设备繁忙时验证打点与读取链路。
 */
function marksPhase(opts) {
  const deviceMarks = readStartupMarks(opts);
  const marks = deviceMarks.marks;
  const origin = marks.find((m) => m.id === 'S0')?.epochMs ?? (marks[0]?.epochMs ?? null);
  const list = marks.map((m) => ({
    id: m.id,
    phase: m.phase,
    key: String(m.key ?? ''),
    pid: typeof m.pid === 'number' ? m.pid : null,
    epochMs: m.epochMs,
    delayMsFromOrigin: origin === null ? null : Math.round(m.epochMs - origin)
  }));
  const frame = origin === null ? null : firstFrameFromMarks(marks, origin);
  return {
    phase: 'marks',
    source: 'startup-marks-jsonl',
    file: deviceMarks.files[0]?.file ?? null,
    originEpochMs: origin,
    marks: list,
    firstFrame: frame === null ? null : {
      delayMsFromOrigin: frame.delayMs,
      key: frame.key,
      pid: frame.pid,
      epochMs: frame.epochMs
    }
  };
}

/* ── 阈值判定（纯函数，可自测） ────────────────────────────────────────── */

function evaluateChecks(report, criteria) {
  const c = criteria;
  const checks = [];
  const cold = report.phases.find((p) => p.phase === 'cold-start');
  if (cold && cold.readyDelayMs !== null) {
    checks.push({
      id: 'cold-first-frame',
      pass: cold.readyDelayMs <= c.coldStartFirstFrameMs,
      observedMs: cold.readyDelayMs,
      thresholdMs: c.coldStartFirstFrameMs,
      note: `就绪标记来源：${cold.readySource}；首帧需截图/帧采样面板复核`
    });
  }
  for (const phase of report.phases) {
    if (phase.phase === 'steady' && phase.cpuPct?.avg !== null && phase.cpuPct?.avg !== undefined) {
      checks.push({
        id: 'steady-cpu',
        pass: phase.cpuPct.avg <= c.idleCpuPct,
        observedPct: phase.cpuPct.avg,
        thresholdPct: c.idleCpuPct,
        note: '稳态空闲期 CPU 均值；滚动段峰值另见 summary.cpuPct.peak'
      });
    }
    if (phase.phase === 'scroll' && phase.summary?.cpuPct?.peak !== null && phase.summary?.cpuPct?.peak !== undefined) {
      checks.push({
        id: 'scroll-cpu-peak',
        pass: phase.summary.cpuPct.peak <= c.scrollCpuPct,
        observedPct: phase.summary.cpuPct.peak,
        thresholdPct: c.scrollCpuPct,
        note: '长历史滚动段 CPU 峰值；滑动节奏与坐标见 report.scroll'
      });
    }
    if (phase.phase === 'session-switch') {
      for (const round of phase.rounds) {
        const totalRow = round.afterLayout.rowSlotTotal ?? 0;
        checks.push({
          id: `row-slot-count-${round.index}`,
          pass: totalRow <= c.maxRowSlotSurfaces,
          observed: totalRow,
          threshold: c.maxRowSlotSurfaces,
          note: '单个可见会话行的 leading/trailing/action 承载面合计上限'
        });
        if (round.rssGrowthPct !== null) {
          checks.push({
            id: `rss-growth-${round.index}`,
            pass: Math.abs(round.rssGrowthPct) <= c.rssGrowthOnSwitchPct,
            observedPct: round.rssGrowthPct,
            thresholdPct: c.rssGrowthOnSwitchPct,
            note: '切会话后 RSS 相对上一轮稳态的允许涨幅（回收不下滑为正）'
          });
        }
        if (round.mountDeltaRowSlots !== null) {
          checks.push({
            id: `mount-growth-${round.index}`,
            pass: round.mountDeltaRowSlots <= c.mountGrowthOnSwitch,
            observed: round.mountDeltaRowSlots,
            threshold: c.mountGrowthOnSwitch,
            note: '轮次间行槽承载面涨幅；隐藏面不应随重复切换反复重建'
          });
        }
      }
    }
  }
  return checks;
}

/* ── 纯函数自测 ────────────────────────────────────────────────────────── */

function runSelfTest() {
  const failures = [];
  const check = (name, cond) => {
    if (!cond) failures.push(name);
  };

  // 1. 旧日志中的 READY 行不计入本次启动：增量里没有标记就不命中。
  const baselineOld = { name: 'node-output.log', exists: true, size: 19, text: 'old READY line\n' };
  const currentOld = baselineOld.text + 'new frame\n';
  const incOld = deriveIncremental(baselineOld, currentOld);
  const verdictOld = matchReadyMarker(incOld, 'READY|FIRST_FRAME');
  check('selftest/old-ready-ignored: 基线旧 READY 不应命中', verdictOld.matched === false);

  // 2. 新增内容里出现 FIRST_FRAME 应命中，且命中来自增量。
  const incNew = deriveIncremental(baselineOld, baselineOld.text + 'FIRST_FRAME ok\n');
  const verdictNew = matchReadyMarker(incNew, 'READY|FIRST_FRAME');
  check('selftest/new-ready-matched: 增量 FIRST_FRAME 应命中', verdictNew.matched === true);
  check('selftest/new-ready-text: 增量只含追加部分', incNew.text === 'FIRST_FRAME ok\n');

  // 3. 日志被轮转 / 重写：整段按新增并打 truncated 标记。
  const incRot = deriveIncremental(baselineOld, 'fresh log\ncontent\n');
  check('selftest/log-rotated-flag: 轮转应打 truncated', incRot.truncated === true);
  check('selftest/log-rotated-text: 轮转后整段视为增量', incRot.text === 'fresh log\ncontent\n');

  // 4. 基线文件启动前不存在：当前内容视为新增并打 rotated 标记。
  const missingBase = { name: 'dshm-host.log', exists: false, size: 0, text: '' };
  const incMissing = deriveIncremental(missingBase, 'READY boot\n');
  check('selftest/baseline-missing: 缺基线应打 rotated', incMissing.rotated === true);

  // 5. 样本统计：null 不计入，均值 / 峰值正确。
  const samples = [
    { rssKb: 100, cpuPct: 10 },
    { rssKb: null, cpuPct: null },
    { rssKb: 200, cpuPct: 20 },
    { rssKb: 300, cpuPct: 30 }
  ];
  const summary = summarizeSamples(samples);
  check('selftest/summary-rss-avg: RSS 均值', summary.rssKb.avg === 200);
  check('selftest/summary-rss-peak: RSS 峰值', summary.rssKb.peak === 300);
  check('selftest/summary-cpu-avg: CPU 均值', summary.cpuPct.avg === 20);
  check('selftest/summary-cpu-peak: CPU 峰值', summary.cpuPct.peak === 30);
  check('selftest/summary-count: 样本条数（含 null）', summary.samples === 4);

  // 6. 阈值判定：达标通过、越线判红。
  const reportPass = { phases: [{ phase: 'cold-start', readyDelayMs: 2000 }] };
  const reportFail = { phases: [{ phase: 'cold-start', readyDelayMs: 3000 }] };
  const crit = { coldStartFirstFrameMs: 2500 };
  const passCheck = evaluateChecks(reportPass, crit)[0];
  const failCheck = evaluateChecks(reportFail, crit)[0];
  check('selftest/judge-pass: 2000ms 应通过', passCheck.pass === true);
  check('selftest/judge-fail: 3000ms 应判红', failCheck.pass === false);

  // 7. 布局挂载计数：四类前缀分别统计，行槽合计正确。
  const nodes = [
    { id: 'desktopPluginManagerSlot-1' },
    { id: 'desktopPluginManagerSlot-2' },
    { id: 'desktopSessionRowLeadingSlot-1' },
    { id: 'desktopSessionRowTrailingSlot-1' },
    { id: 'desktopSessionRowActionSlot-1' },
    { id: 'desktopOther-1' }
  ];
  const counts = countLayoutNodes(nodes);
  check('selftest/layout-manager: 管理槽计数', counts.manager === 2);
  check('selftest/layout-row-leading: 行 leading 计数', counts.rowLeading === 1);
  check('selftest/layout-row-trailing: 行 trailing 计数', counts.rowTrailing === 1);
  check('selftest/layout-row-action: 行 action 计数', counts.rowAction === 1);
  check('selftest/layout-row-total: 行槽合计', counts.rowSlotTotal === 3);

  // 8. 严格模式：基线无效（轮转 / 截断）时，即使现有内容含标记也不判就绪；非严格模式从宽命中。
  const incStrict = deriveIncremental(baselineOld, 'READY rotated boot\n');
  const strictVerdict = matchReadyMarker(incStrict, 'READY|FIRST_FRAME');
  check('selftest/strict-invalid-blocked: 严格模式基线无效不判就绪',
    readyAllowed(strictVerdict, true) === false);
  check('selftest/nonstrict-invalid-relaxed: 非严格模式基线无效从宽命中',
    readyAllowed(strictVerdict, false) === true);

  // 9. CPU 百分比必须按实际采样时间差：4 秒内 100 ticks = 25%，不能被 intervalMs=250 放大成 400%。
  const cpuPrev = { utime: 1000, stime: 400, at: 10000 };
  const cpuCurr = { utime: 1060, stime: 440, at: 14000 };
  check('selftest/cpu-actual-elapsed: CPU 按实际耗时归一化', cpuPercent(cpuPrev, cpuCurr, 250) === 25);
  check('selftest/cpu-short-elapsed: 500ms 内 50 ticks = 100%', cpuPercent(
    { utime: 10, stime: 0, at: 1000 }, { utime: 40, stime: 20, at: 1500 }, 500) === 100);

  // 10. 首帧标记解析：早于起点的残留行忽略；多类命中取最早；未命中返回 null。
  const t0 = 1_700_000_000_000;
  const ffLines = [
    '[epoch:1699999999000] old READY stale',
    `[epoch:${t0 + 120}] app history ready`,
    `[epoch:${t0 + 60}] render drawFrame first present`,
    `[epoch:${t0 + 300}] onWindowStageCreate`
  ];
  const ff = parseFirstFrame(ffLines, t0);
  check('selftest/firstframe-earliest: 取最早首帧标记', ff !== null && ff.delayMs === 60);
  check('selftest/firstframe-source: 命中渲染层来源', ff !== null && ff.source === 'render-first-frame');
  const ffNone = parseFirstFrame(['[epoch:1699999999000] older line'], t0);
  check('selftest/firstframe-none: 起点前无首帧标记返回 null', ffNone === null);

  // 11. 启动标记 JSONL：坏行跳过、起点前残留忽略、首帧取最早、阶段汇总缺失记 null。
  const marksText = [
    '{"id":"S0","phase":"S_process","key":"onCreate_enter","pid":4242,"ts":1,"epochMs":1700000000000}',
    '{"id":"S2","phase":"S_window","key":"window_stage_create","pid":4242,"ts":20,"epochMs":1700000000020}',
    '{"id":"S3","phase":"S_first_frame","key":"load_content_callback","pid":4242,"ts":94,"epochMs":1700000000094}',
    '{"id":"S3F","phase":"S_first_frame","key":"first_painted_frame","pid":4242,"ts":130,"epochMs":1700000000130}',
    '{"id":"S5","phase":"S_host","key":"host_ready","pid":4242,"ts":400,"epochMs":1700000000400}',
    'this line is not json'
  ].join('\n');
  const marks = parseStartupMarkLines(marksText);
  check('selftest/marks-lines: 坏行跳过，有效标记 5 条', marks.length === 5);
  const ffMark = firstFrameFromMarks(marks, t0);
  check('selftest/marks-firstframe: JSONL 首帧取最早 S3', ffMark !== null && ffMark.delayMs === 94);
  check('selftest/marks-source: 来源为 startup-marks-jsonl', ffMark !== null && ffMark.source === 'startup-marks-jsonl');
  const staleMarks = [{ id: 'S3', phase: 'S_first_frame', epochMs: 1699999999000, key: 'stale' }];
  check('selftest/marks-stale: 起点前残留标记忽略', firstFrameFromMarks(staleMarks, t0) === null);
  const marksSummary = summarizeMarks(marks, t0);
  check('selftest/marks-summary: S3 延迟 94ms', marksSummary.S3 !== null && marksSummary.S3.delayMs === 94);
  check('selftest/marks-summary: S3F 延迟 130ms', marksSummary.S3F !== null && marksSummary.S3F.delayMs === 130);
  check('selftest/marks-summary: 缺失阶段为 null', marksSummary.S6 === null);
  const files = parseStartupMarkFiles('total 12\n1700000000000-100.jsonl\n1700000005000-200.jsonl');
  check('selftest/marks-files: 文件按 originMs 新→旧排序', files.length === 2 && files[0].pid === 200);

  if (failures.length > 0) {
    console.error(`自检失败：${failures.length} 项未通过：`);
    for (const f of failures) console.error(`✗ ${f}`);
    process.exit(3);
  }
  console.log('自检通过：日志增量匹配、严格模式判定、样本统计、阈值判定、布局挂载计数、首帧标记解析全部通过。');
}

/* ── 主流程 ────────────────────────────────────────────────────────────── */

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (process.argv.includes('--self-test')) {
    runSelfTest();
    return;
  }

  const targets = listTargets();
  if (targets.length === 0) {
    console.error('没有在线设备（hdc list targets 为空）。接上平板后重跑。');
    process.exit(2);
  }
  if (!targets.includes(opts.device)) {
    console.error(`未找到设备 ${opts.device}；在线设备：${targets.join(', ')}`);
    process.exit(2);
  }

  mkdirSync(resolve(ROOT, opts.out), { recursive: true });
  const phases = [];
  if (opts.phase === 'all' || opts.phase === 'cold-start') phases.push(coldStart(opts));
  if (opts.phase === 'all' || opts.phase === 'steady') {
    phases.push({ phase: 'steady', ...sampleSteady(opts, opts.duration, 'steady').summary });
  }
  if (opts.phase === 'all' || opts.phase === 'scroll') phases.push(scrollPhase(opts));
  if (opts.phase === 'all' || opts.phase === 'session-switch') phases.push(sessionSwitch(opts));
  if (opts.phase === 'marks') phases.push(marksPhase(opts));

  const report = {
    capturedAt: new Date().toISOString(),
    device: opts.device,
    bundle: opts.bundle,
    phase: opts.phase,
    phases
  };
  report.checks = evaluateChecks(report, opts.criteria);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportPath = join(resolve(ROOT, opts.out), `perf-${stamp}.json`);
  writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  console.log(`采集完成：${reportPath}`);
  for (const checkItem of report.checks) {
    const mark = checkItem.pass ? '✅' : '⚠️';
    console.log(`${mark} ${checkItem.id}: ${JSON.stringify(checkItem.observed ?? checkItem.observedMs ?? checkItem.observedPct)}` +
      (checkItem.note ? `（${checkItem.note}）` : ''));
  }
  const failed = report.checks.filter((c) => !c.pass).length;
  if (failed > 0) console.log(`提示：${failed} 项未达初始阈值，需结合真机剖面判读，不直接等同回归。`);
}

main();
