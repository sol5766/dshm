#!/usr/bin/env node
/**
 * P3 真机性能 / 冗余采集器（只读设备，不安装、不卸载、不清数据）。
 *
 * 对应 `docs/PARITY-AND-PLUGIN-GAPS.md` 的 P3：在受控平板上采集首帧、帧率、CPU、
 * 内存、ArkWeb/槽位挂载计数与回收表现。离线源码不变量由 `check-p3-performance-redundancy.mjs`
 * 守住；本工具只负责把真机剖面数据落到 JSON，供后续判读。
 *
 * 采集项：
 *   · 冷启：force-stop → 拉起 EntryAbility → 进程出现 / 就绪标记的墙钟时长（首帧尽力而为，
 *     需配合截图 `snapshot_display` 或帧采样面板复核，本工具不臆造帧率）。
 *   · 稳态 / 滚动：按间隔采样 `/proc/<pid>/status` 的 VmRSS、`/proc/<pid>/stat` 的
 *     utime+stime，折算 CPU% 与 RSS 均值 / 峰值。
 *   · 挂载计数：`uitest dumpLayout` 导出布局，按节点 id 前缀统计管理槽、行 leading /
 *     trailing / action 槽对应的承载面数量（代理 ArkWeb 实例数）。
 *   · 回收：会话切换 / 离开后再取一次布局，对比挂载计数是否回落；记录 RSS 是否随
 *     重复切换单调爬升。
 *
 * 用法（在工程根执行，设备已 `hdc list targets` 可见）：
 *   node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase all
 *   node tools/measure-device-perf.mjs --phase cold-start --duration 20 --interval 250
 *   node tools/measure-device-perf.mjs --phase session-switch --iterations 3 --out dist/perf
 *
 * 仅读设备；不调用 `hdc install`、`hdc uninstall`、`aa force-stop` 之外的写操作。
 * 阈值是初始基线，需用首份真机剖面校准后再固化为门禁。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULTS = {
  device: '7ZU0226403000317',
  bundle: 'com.dshm.dshclient',
  ability: 'EntryAbility',
  duration: 20,
  interval: 250,
  iterations: 3,
  out: 'dist/perf',
  readyMarker: 'READY|FIRST_FRAME|history ready|core ready',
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
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[i + 1];
    if (arg === '--device') { opts.device = next(); i += 1; }
    else if (arg === '--bundle') { opts.bundle = next(); i += 1; }
    else if (arg === '--ability') { opts.ability = next(); i += 1; }
    else if (arg === '--duration') { opts.duration = Number(next()); i += 1; }
    else if (arg === '--interval') { opts.interval = Number(next()); i += 1; }
    else if (arg === '--iterations') { opts.iterations = Number(next()); i += 1; }
    else if (arg === '--out') { opts.out = next(); i += 1; }
    else if (arg === '--ready-marker') { opts.readyMarker = next(); i += 1; }
    else if (arg === '--phase') { opts.phase = next(); i += 1; }
  }
  if (!opts.phase) opts.phase = 'all';
  return opts;
}

/** 解析 hdc 路径：环境变量优先，其次探测常见 SDK 安装位。 */
function resolveHdc() {
  const fromEnv = process.env.DSHM_HDC;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const candidates = [
    join(process.env.USERPROFILE ?? '', 'AppData/Local/Huawei/Sdk/default/openharmony/toolchains/hdc.exe'),
    'C:/Program Files/Huawei/DevEco Studio/sdk/default/openharmony/toolchains/hdc.exe'
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'hdc';
}

const HDC = resolveHdc();

function runHdc(args, opts) {
  const targs = opts.device ? ['-t', opts.device] : [];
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
  // /proc/<pid>/stat：字段 14 utime、15 stime（时钟滴答）；comm 内含空格时按右括号后切分。
  const rb = stat.lastIndexOf(')');
  let utime = null; let stime = null;
  if (rb >= 0) {
    const fields = stat.slice(rb + 2).split(/\s+/);
    // fields[0] 是 state（原 stat 第 3 列）⇒ 原第 14/15 列 utime/stime 位于 fields[11]/fields[12]。
    utime = Number(fields[11]);
    stime = Number(fields[12]);
  }
  return { pid, rssKb, utime, stime, at: Date.now() };
}

function cpuPercent(prev, curr, intervalMs) {
  if (prev === null || curr.utime === null || curr.stime === null) return null;
  const ticksPerSec = 100; // 常见 OH/Linux 内核 HZ
  const elapsedTicks = (curr.utime + curr.stime) - (prev.utime + prev.stime);
  const seconds = Math.max(intervalMs / 1000, 1e-3);
  return Math.round((elapsedTicks / ticksPerSec / seconds) * 1000) / 10;
}

/** 布局挂载计数：按节点 id 前缀统计承载面，代理 ArkWeb 实例数。 */
const SLOT_PREFIXES = {
  manager: 'desktopPluginManagerSlot-',
  rowLeading: 'desktopSessionRowLeadingSlot-',
  rowTrailing: 'desktopSessionRowTrailingSlot-',
  rowAction: 'desktopSessionRowActionSlot-'
};

function dumpLayout(opts, tag) {
  const remote = `/data/local/tmp/perf-${tag}.json`;
  const local = join(resolve(ROOT, opts.out), `layout-${tag}.json`);
  runHdc(['shell', `uitest dumpLayout -p ${remote}`], opts);
  runHdc(['file', 'recv', remote, local], opts);
  if (!existsSync(local)) return { counts: {}, nodes: [] };
  let parsed;
  try { parsed = JSON.parse(readFileSync(local, 'utf8')); } catch { return { counts: {}, nodes: [] }; }
  const nodes = [];
  const walk = (node) => {
    if (!node) return;
    if (node.id) nodes.push(node);
    for (const child of node.children ?? []) walk(child);
  };
  walk(parsed);
  const counts = {};
  for (const [label, prefix] of Object.entries(SLOT_PREFIXES)) {
    counts[label] = nodes.filter((node) => String(node.id).startsWith(prefix)).length;
  }
  counts.rowSlotTotal = counts.rowLeading + counts.rowTrailing + counts.rowAction;
  return { counts, nodes };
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
  const rss = samples.filter((s) => s.rssKb !== null).map((s) => s.rssKb);
  const cpu = samples.filter((s) => s.cpuPct !== null).map((s) => s.cpuPct);
  const summary = {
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
  return { tag, summary };
}

function coldStart(opts) {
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
  // 就绪标记：设备侧持久日志（node-output.log / dshm-host.log），兜底为超时。
  const readyRe = new RegExp(opts.readyMarker, 'i');
  let readyAt = null;
  let readySource = 'timeout';
  const readyDeadline = Date.now() + opts.duration * 1000;
  while (Date.now() < readyDeadline) {
    const logs = ['node-output.log', 'dshm-host.log']
      .map((name) => runHdc(['shell', `cat /data/app/el2/100/base/${opts.bundle}/haps/entry/files/${name}`], opts))
      .join('\n');
    if (readyRe.test(logs)) { readyAt = Date.now(); readySource = 'persistent-log'; break; }
  }
  const layout = dumpLayout(opts, 'cold-start');
  return {
    phase: 'cold-start',
    pid,
    pidDelayMs: pidAt === null ? null : pidAt - t0,
    readyDelayMs: readyAt === null ? null : readyAt - t0,
    readySource,
    layout: layout.counts
  };
}

function sessionSwitch(opts) {
  const rounds = [];
  let prevSteady = null;
  for (let i = 0; i < opts.iterations; i += 1) {
    // 手动在真机上切换到另一个会话；脚本只在动作前后采样并取布局。
    const before = dumpLayout(opts, `switch-${i}-before`);
    const steady = sampleSteady(opts, Math.min(opts.duration, 10), `switch-${i}`);
    const after = dumpLayout(opts, `switch-${i}-after`);
    const rssGrowth = prevSteady === null || prevSteady.summary.rssKb.avg === null
      ? null
      : Math.round(((steady.summary.rssKb.avg - prevSteady.summary.rssKb.avg) / prevSteady.summary.rssKb.avg) * 1000) / 10;
    rounds.push({
      index: i,
      beforeLayout: before.counts,
      afterLayout: after.counts,
      steady,
      rssGrowthPct: rssGrowth
    });
    prevSteady = steady;
  }
  return { phase: 'session-switch', rounds };
}

function evaluate(report, opts) {
  const c = opts.criteria;
  const checks = [];
  const cold = report.phases.find((p) => p.phase === 'cold-start');
  if (cold) {
    if (cold.readyDelayMs !== null) {
      checks.push({
        id: 'cold-first-frame',
        pass: cold.readyDelayMs <= c.coldStartFirstFrameMs,
        observedMs: cold.readyDelayMs,
        thresholdMs: c.coldStartFirstFrameMs,
        note: '就绪标记来自设备侧持久日志，首帧需截图/帧采样面板复核'
      });
    }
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
      }
    }
  }
  return checks;
}

function main() {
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

  mkdirSync(resolve(ROOT, opts.out), { recursive: true });
  const phases = [];
  if (opts.phase === 'all' || opts.phase === 'cold-start') phases.push(coldStart(opts));
  if (opts.phase === 'all' || opts.phase === 'steady') {
    phases.push({ phase: 'steady', ...sampleSteady(opts, opts.duration, 'steady').summary });
  }
  if (opts.phase === 'all' || opts.phase === 'session-switch') phases.push(sessionSwitch(opts));

  const report = {
    capturedAt: new Date().toISOString(),
    device: opts.device,
    bundle: opts.bundle,
    phase: opts.phase,
    phases
  };
  report.checks = evaluate(report, opts);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportPath = join(resolve(ROOT, opts.out), `perf-${stamp}.json`);
  writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  console.log(`采集完成：${reportPath}`);
  for (const check of report.checks) {
    const mark = check.pass ? '✅' : '⚠️';
    console.log(`${mark} ${check.id}: ${JSON.stringify(check.observed ?? check.observedMs ?? check.observedPct)}` +
      (check.note ? `（${check.note}）` : ''));
  }
  const failed = report.checks.filter((c) => !c.pass).length;
  if (failed > 0) console.log(`提示：${failed} 项未达初始阈值，需结合真机剖面判读，不直接等同回归。`);
}

main();
