'use strict';
/*
 * UML（生产 bash 路径）的 guest 资源配额。
 *
 * 当前口径（2026-12-15）：移动端默认固定为 **4 vCPU / 1024 MiB**，不再按宿主当下
 * 核数/内存动态缩放；DSHM_UML_CPUS / DSHM_UML_MEMORY_MIB 仍可显式覆盖，
 * 覆盖值夹在 1..6 核与 512..3072 MiB，避免写出不可启动的配置。
 * hostCpus/totalMib/availableMib 只作为本次启动的诊断读数，不参与配额决策。
 *
 * 不做运行中热改：guest 内存与 vCPU 是启动参数，改它等于重启 VM；而
 * `一进程一 VM`（见 vm.js 头注）意味着本进程内重启不可行。reason 只描述
 * 本次启动为什么是这个数，便于端侧日志对照。
 */

const MIN_CPUS = 1;
const MAX_CPUS = 6;
const MIN_MEMORY_MIB = 512;
const MAX_MEMORY_MIB = 3072;
const DEFAULT_CPUS = 4;
const DEFAULT_MEMORY_MIB = 1024;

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

  const overrideCpus = positiveInt(env.DSHM_UML_CPUS);
  const overrideMem = positiveInt(env.DSHM_UML_MEMORY_MIB);
  const cpus = overrideCpus === null
    ? DEFAULT_CPUS
    : clamp(overrideCpus, MIN_CPUS, MAX_CPUS);
  notes.push(overrideCpus === null
    ? `vCPU=${cpus}（移动端默认）`
    : `vCPU=${cpus}（DSHM_UML_CPUS 覆盖）`);
  const memoryMib = overrideMem === null
    ? DEFAULT_MEMORY_MIB
    : clamp(overrideMem, MIN_MEMORY_MIB, MAX_MEMORY_MIB);
  notes.push(overrideMem === null
    ? `内存=${memoryMib} MiB（移动端默认）`
    : `内存=${memoryMib} MiB（DSHM_UML_MEMORY_MIB 覆盖）`);

  const tier = cpus >= DEFAULT_CPUS && memoryMib >= DEFAULT_MEMORY_MIB ? 'performance' : 'economy';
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
  DEFAULT_CPUS,
  DEFAULT_MEMORY_MIB,
};
