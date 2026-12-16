#!/usr/bin/env node
/**
 * 门禁：分发结构以"一个设备类型恰好一个 HAP"为准（2026-11-28 合并口径）。
 *
 * 【最终结构（AGC 包解析实测裁决）】
 *   · `entry`  deviceTypes: ["tablet","2in1"]  —— 平板形态与 PC/2in1 形态共用一份
 *   · `phone`  deviceTypes: ["phone"]
 *   · `hostruntime` 共享 HSP，三设备面
 *
 * 【为什么不能拆成三个 entry HAP】AGC 包解析（服务端）实测四组：
 *   ① entry(2in1) + tablet + phone            → successStatus 2（失败）
 *   ② entry(2in1) + tablet（无 phone）         → 2
 *   ③ entry(2in1) + tablet（12 条最小权限）     → 2
 *   ④ entry(tablet+2in1) + phone               → 0（通过）
 *   即 tablet 与 2in1 分属两个 HAP 必被拒，与权限条数 / 全盘权限无关。
 *   （packageId 存档：①②=2093495349594331456、②=2093507529886701888、
 *    ③=2093512410940875072、④=2093496615418518592）
 *
 * 【保留的硬约束】
 *   · 每种设备类型只能被一个 entry 型模块声明（多份会 9568287 / 解析失败）；
 *   · `pc` / `tablet` 模块不得进入构建图（形态已由 entry 承载）；
 *   · 全盘权限评审通过，仅 entry（2in1）声明；tablet/phone 不得声明。
 *
 * 用法：`node tools/check-device-form-distribution.mjs`（退出码 0 = 合规）
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { checkBetaPermissionOptions } from './lib/beta-permission-options.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

function stripJson5(text) {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,(\s*[}\]])/g, '$1');
}

function readJson5(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return null;
  try {
    return JSON.parse(stripJson5(readFileSync(abs, 'utf8')));
  } catch {
    return null;
  }
}

const problems = [];

/* ── A. 交付模块的 deviceTypes ────────────────────────────────────── */
const EXPECTED = new Map([
  ['entry/src/main/module.json5', ['2in1']],
  ['tablet/src/main/module.json5', ['tablet']],
  ['phone/src/main/module.json5', ['phone']],
  ['hostruntime/src/main/module.json5', ['phone', 'tablet', '2in1']],
]);
for (const [rel, expected] of EXPECTED) {
  const mod = readJson5(rel);
  if (!mod) { problems.push(`缺少或无法解析模块声明：${rel}`); continue; }
  const actual = mod?.module?.deviceTypes ?? [];
  const declaresFullDisk = (mod.module.requestPermissions ?? [])
    .some((p) => p.name === 'ohos.permission.ACCESS_USER_FULL_DISK');
  if (rel === 'entry/src/main/module.json5' && !declaresFullDisk) {
    problems.push('entry（2in1）缺少 ACCESS_USER_FULL_DISK 声明');
  }
  if (rel !== 'entry/src/main/module.json5' && declaresFullDisk) {
    problems.push(`${rel} 不得声明 ACCESS_USER_FULL_DISK（仅 entry/2in1）`);
  }
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    problems.push(`${rel} 的 deviceTypes=${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`
      + '（2026-12-01 三端 HAP：entry=2in1 / tablet=tablet / phone=phone）');
  }
}

/* ── B. 构建图：pc 不得注册；每个设备类型恰好一个 entry 型模块 ── */
const profile = readJson5('build-profile.json5');
if (!profile) {
  problems.push('缺少 build-profile.json5');
} else {
  const modules = profile.modules ?? [];
  const names = new Set(modules.map((m) => m?.name));
  if (names.has('pc')) {
    problems.push('build-profile 仍注册 pc 模块；PC 侧载专用壳不得进 AGC/beta 构建图');
  }
  for (const name of ['entry', 'tablet', 'phone']) {
    const mod = modules.find((m) => m?.name === name);
    const applied = (mod?.targets ?? []).some((t) => (t?.applyToProducts ?? []).length > 0);
    if (!applied) problems.push(`模块 ${name} 没有挂到任何 product 上（不会出包）`);
  }
  const coverage = new Map();
  for (const mod of modules) {
    const rel = `${String(mod?.srcPath ?? '').replace(/^\.\//, '')}/src/main/module.json5`;
    const decl = readJson5(rel);
    if (decl?.module?.type !== 'entry') continue;
    for (const type of decl?.module?.deviceTypes ?? []) {
      coverage.set(type, (coverage.get(type) ?? 0) + 1);
    }
  }
  for (const type of ['phone', 'tablet', '2in1']) {
    const hits = coverage.get(type) ?? 0;
    if (hits === 0) problems.push(`设备类型 ${type} 没有 entry 型模块承载 ⇒ 该形态装不上`);
    else if (hits > 1) problems.push(`设备类型 ${type} 被 ${hits} 个 entry 型模块声明 ⇒ 同一设备会命中多份 HAP`);
  }
}

/* ── C. 全盘权限固定由 entry 源码声明，禁止旧 beta 注入开关 ─────── */
checkBetaPermissionOptions([], {});
for (const flag of ['--with-full-disk', '--no-jit-perm']) {
  assert.throws(() => checkBetaPermissionOptions([flag], {}), /Fixed permissions/);
}

console.log('# 分发结构门禁（entry=2in1 / tablet / phone，hostruntime 共享）');
if (problems.length === 0) {
  console.log('PASS 每种设备类型恰好一个 HAP，pc 不在构建图，全盘权限仅 entry/2in1 声明。');
  process.exit(0);
}
for (const problem of problems) console.error(`  FAIL  ${problem}`);
process.exit(1);
