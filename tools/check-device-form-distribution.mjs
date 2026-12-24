#!/usr/bin/env node
/**
 * default 与 tablet 复用原生 entry 代码，分别采用 2in1 与 tablet 的平台清单。
 * phone 保留独立模块。--artifacts 额外校验三个签名 HAP 的真实权限、设备类型与入口。
 */
import { checkNativeProducts } from './lib/native-product-map.mjs';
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
checkNativeProducts(ROOT, { artifacts: process.argv.includes('--artifacts') });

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
