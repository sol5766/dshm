#!/usr/bin/env node
/**
 * 把 `build-profile.json5` 里 `default` 签名物料同步到 `debug`。
 *
 * 背景：`devecocli signature generate` 会生成名为 `default` 的签名配置（并把它设为
 * product 的 signingConfig）；但 `tools/build-beta.mjs` 固定优先用 `debug` 配置。
 * 不同步就会出现「新 Profile 带 CONTROL_DEVICE，但 beta 仍用旧 Profile」的假成功。
 *
 * 用法：
 *   node tools/sync-debug-signing.mjs
 *
 * 说明：`signature generate` 写出的 build-profile.json5 是纯 JSON；本工具按 JSON 读取。
 * 若文件仍有注释，先重新跑一次 signature generate。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(process.cwd(), 'build-profile.json5');
let profile;
try {
  profile = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`❌ 读取 ${file} 失败：${error.message}`);
  console.error('   先跑 `devecocli signature generate`（它会把文件写成纯 JSON）再重试。');
  process.exit(1);
}

const configs = profile.app?.signingConfigs;
if (!Array.isArray(configs)) {
  console.error('❌ build-profile.json5 缺少 app.signingConfigs');
  process.exit(1);
}

const debug = configs.find((item) => item.name === 'debug');
const source = configs.find((item) => item.name === 'default');
if (!debug || !source?.material) {
  console.error('❌ 找不到 debug 或 default 签名配置；先跑 signature generate');
  process.exit(1);
}

if (typeof source.material.profile !== 'string' || source.material.profile.length === 0) {
  console.error('❌ default.material.profile 为空；signature generate 可能没有成功');
  process.exit(1);
}

debug.material = JSON.parse(JSON.stringify(source.material));
debug.type = source.type ?? debug.type;
writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`, 'utf8');

console.log('✅ 已把 default 签名物料同步到 debug');
console.log(`   profile: ${debug.material.profile}`);
console.log(`   cert   : ${debug.material.certpath}`);
console.log(`   p12    : ${debug.material.storeFile}`);
