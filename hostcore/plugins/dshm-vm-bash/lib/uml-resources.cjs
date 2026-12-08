'use strict';
/*
 * UML（生产 bash 路径）的 guest 资源配额：按宿主**当下**的能力算，不写死。
 *
 * ── 为什么要改（2026-12-04 用户要求）────────────────────────────────────
 * 之前 `uml-worker.cjs` 的启动请求里 `cpu_count` 恒为 1、`guest_memory_bytes`
 * 恒为 512 MiB —— 与设备有多少核、还剩多少内存无关。高配机（16G+、8~20 核）
 * 上 guest 内 `node`/`npm`/`pip` 明明可以更快，却按最低档跑；而低配机上真按
 * 高配给，又会把宿主拖进 OOM。所以这里做成"按可用资源动态取，带上下夹"。
 *
 * ── 判据（全部可注入，便于离线门禁）──────────────────────────────────────
 *   · vCPU：宿主可用核数 − 2（给宿主 UI/渲染留余量），上限 6、下限 1；
 *     可用内存 < 2048 MiB 时再压到 2 核，避免"核多内存少"的假繁荣。
 *   · 内存：`(MemAvailable − 640 MiB 余量) × 40%`，向下取整到 256 MiB，
 *     夹在 [512, min(3072, MemTotal/2)]。
 *   · 显式覆盖：`DSHM_UML_CPUS` / `DSHM_UML_MEMORY_MIB` 优先，仍受同样夹取，
 *     避免手滑写出 0 或 64G 这类值把 VM 送进不可启动状态。
 *
 * ── 刻意不做的 ─────────────────────────────────────────────────────────
 * 不做"运行中热改"：guest 内存与 vCPU 是启动参数，改它等于重启 VM；而
 * `一进程一 VM`（见 vm.js 头注）意味着本进程内重启不可行。`reason` 只描述
 * 本次启动为什么是这个数，便于端侧日志对照。
 */

const MIN_CPUS = 1;
const MAX_CPUS = 6;
const MIN_MEMORY_MIB = 512;
const MAX_MEMORY_MIB = 3072;
const MEMORY_HEADROOM_MIB = 640;
const MEMORY_STEP_MIB = 256;
const MEMORY_SHARE = 0.4;

/** 读 `/proc/meminfo` 的一个字段（MiB）；读不到返回 null。 */
function meminfoMib(field) {
  try {
    const fs = require('node:fs');
    const text = fs.readFileSync('/proc/meminfo', 'utf8');
    const match = new RegExp('^' + field + ':\\s+(\\d+)\\s*kB', 'm').exec(text);
    if (match === null) { return null; }
    const mib = Math.floor(Number(match[1]) / 1024);
    return Number.isFinite(mib) ? mib : null;
  } catch (e) {
    return null;
  }
}

function positiveInt(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/**
 * 计算本次 UML 启动该给多少 vCPU / 内存。
 *
 * @param {object} [options] 全部可注入，便于离线门禁
 * @param {object} [options.env] 环境变量表（默认 `process.env`）
 * @param {number} [options.parallel] 宿主可用核数（默认 `os.availableParallelism()`）
 * @param {number} [options.totalMib] MemTotal（MiB）
 * @param {number} [options.availableMib] MemAvailable（MiB）
 * @returns {{cpus:number, memoryMib:number, bytes:number, tier:string, reason:string,
 *   hostCpus:number, totalMib:number|null, availableMib:number|null}}
 */
function planUmlResources(options) {
  const o = options || {};
  const env = o.env || process.env;
  let parallel = positiveInt(o.parallel);
  if (parallel === null) {
    try {
      parallel = positiveInt(require('node:os').availableParallelism());
    } catch (e) {
      parallel = null;
    }
  }
  const hostCpus = parallel === null ? 4 : parallel;
  const totalMib = o.totalMib === undefined ? meminfoMib('MemTotal') : positiveInt(o.totalMib);
  const availableMib = o.availableMib === undefined
    ? meminfoMib('MemAvailable') : positiveInt(o.availableMib);

  const notes = [];

  /* ── vCPU ───────────────────────────────────────────────────────────── */
  const overrideCpus = positiveInt(env.DSHM_UML_CPUS);
  let cpus;
  if (overrideCpus !== null) {
    cpus = clamp(overrideCpus, MIN_CPUS, Math.min(clamp(hostCpus - 2, MIN_CPUS, MAX_CPUS), availableMib === null || availableMib < 2048 ? 2 : MAX_CPUS));
    notes.push(`vCPU=${cpus}（DSHM_UML_CPUS 覆盖）`);
  } else {
    cpus = clamp(hostCpus - 2, MIN_CPUS, MAX_CPUS);
    notes.push(`vCPU=${cpus}（宿主 ${hostCpus} 核 −2，夹在 ${MIN_CPUS}..${MAX_CPUS}）`);
    if (availableMib !== null && availableMib < 2048 && cpus > 2) {
      cpus = 2;
      notes.push('可用内存 <2048 MiB ⇒ vCPU 压到 2');
    }
  }

  /* ── 内存 ───────────────────────────────────────────────────────────── */
  const totalCap = totalMib === null ? MAX_MEMORY_MIB
    : Math.min(MAX_MEMORY_MIB, Math.max(MIN_MEMORY_MIB, Math.floor(totalMib / 2)));
  const overrideMem = positiveInt(env.DSHM_UML_MEMORY_MIB);
  let memoryMib;
  if (overrideMem !== null) {
    const availableCap = availableMib === null ? MIN_MEMORY_MIB : Math.max(MIN_MEMORY_MIB, availableMib - MEMORY_HEADROOM_MIB);
    memoryMib = clamp(overrideMem, MIN_MEMORY_MIB, Math.min(totalCap, availableCap));
    notes.push(`内存=${memoryMib} MiB（DSHM_UML_MEMORY_MIB 覆盖）`);
  } else if (availableMib === null) {
    memoryMib = Math.min(1024, totalCap);
    notes.push(`内存=${memoryMib} MiB（读不到 MemAvailable ⇒ 保守值）`);
  } else {
    const budget = Math.max(0, availableMib - MEMORY_HEADROOM_MIB);
    const raw = Math.floor((budget * MEMORY_SHARE) / MEMORY_STEP_MIB) * MEMORY_STEP_MIB;
    memoryMib = clamp(raw, MIN_MEMORY_MIB, totalCap);
    notes.push(`内存=${memoryMib} MiB（可用 ${availableMib} MiB −余量 ${MEMORY_HEADROOM_MIB} ×${MEMORY_SHARE}，上限 ${totalCap}）`);
  }

  const tier = cpus >= 4 && memoryMib >= 2048 ? 'performance' : 'economy';
  return {
    cpus,
    memoryMib,
    bytes: memoryMib * 1024 * 1024,
    tier,
    reason: notes.join('；'),
    hostCpus,
    totalMib: totalMib === null ? null : totalMib,
    availableMib: availableMib === null ? null : availableMib,
  };
}

module.exports = {
  planUmlResources,
  MIN_CPUS,
  MAX_CPUS,
  MIN_MEMORY_MIB,
  MAX_MEMORY_MIB,
  MEMORY_HEADROOM_MIB,
};
