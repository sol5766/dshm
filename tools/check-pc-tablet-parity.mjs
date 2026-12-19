/**
 * default 与 tablet 复用原生 entry 代码，分别采用 2in1 与 tablet 的平台清单。
 * phone 保留独立模块。--artifacts 额外校验三个签名 HAP 的真实权限、设备类型与入口。
 */
import { checkNativeProducts } from './lib/native-product-map.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

function stripJson5(text) {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,(\s*[}\]])/g, '$1');
}

const problems = [];

const SHELLS = [
  ['entry', 'entry/src/main/module.json5', ['2in1']],
  ['tablet', 'tablet/src/main/module.json5', ['tablet']],
  ['phone', 'phone/src/main/module.json5', ['phone']],
  ['hostruntime', 'hostruntime/src/main/module.json5', ['phone', 'tablet', '2in1']],
];
for (const [name, rel, expected] of SHELLS) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) {
    problems.push(`缺少 ${rel}`);
    continue;
  }
  const mod = JSON.parse(stripJson5(readFileSync(abs, 'utf8')));
  const types = mod?.module?.deviceTypes ?? [];
  if (JSON.stringify(types) !== JSON.stringify(expected)) {
    problems.push(`${name} deviceTypes=${JSON.stringify(types)}，期望 ${JSON.stringify(expected)}`
      + '（三端产品 HAP：default=2in1 / tablet=tablet / phone=phone）');
  }
}

const entryManifest = join(ROOT, 'entry/src/main/module.json5');
if (existsSync(entryManifest)) {
  const mod = JSON.parse(stripJson5(readFileSync(entryManifest, 'utf8')));
  const abilities = mod?.module?.abilities ?? [];
  if (!abilities.some((item) => item?.name === 'SuperagentAbility')) {
    problems.push('entry 未声明 SuperagentAbility（PC 侧超管入口会丢）');
  }
}

checkNativeProducts(ROOT, { artifacts: process.argv.includes('--artifacts') });

const ffmpeg = join(ROOT, 'entry/src/main/resources/resfile/toolchain/ffmpeg/bin/ffmpeg');
if (!existsSync(ffmpeg)) {
  problems.push('entry 缺少随包 ffmpeg（PC/2in1 档原生媒体能力会缺）');
}

console.log('# 入口壳结构门禁（三端分离口径）');
if (problems.length === 0) {
  console.log('PASS 三端产品 HAP：default=2in1 / tablet=tablet / phone=phone；pc 模块不在构建图；ffmpeg / SuperagentAbility 就位。');
  process.exit(0);
}
for (const problem of problems) console.error(`  FAIL  ${problem}`);
process.exit(1);
