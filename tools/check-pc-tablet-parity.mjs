/**
 * 门禁：入口壳结构（2026-12-01 三端分离口径，经 AGC 包解析实测确认）。
 *
 * 【结构】三端各自独立 HAP，共享 hostruntime HSP：
 *   · `entry`  → deviceTypes: ["2in1"]   （PC/2in1 形态）
 *   · `tablet` → deviceTypes: ["tablet"] （平板形态）
 *   · `phone`  → deviceTypes: ["phone"]  （手机形态）
 *   · `hostruntime` 共享 HSP，三设备面
 *
 * 【历史】2026-11-28 曾按"合并口径"发布（entry=[tablet,2in1]、`tablet/` 仅作镜像不进包），
 * 该口径已于 2026-12-01 作废：tablet 移除 CUSTOM_SANDBOX 后，三端各自独立 HAP 通过
 * AGC 包解析（三 HAP 结构 successStatus=0）。旧"AGC 拒绝拆分 tablet（successStatus=2）"
 * 的实测结论只对合并口径时代有效，不得再引用（见 agent.md §1.2）。
 *
 * 【三端纪律（2026-12-09 用户裁决）】三端各自改各自的：entry（PC/2in1，原生 PTY）不向
 * 移动端同步；平板（tablet）与手机（phone）同属移动端（终端走 UML、权限与系统限制
 * 更多），两端 ArkTS 壳保持一致；共性功能三端同步落地。
 *
 * 用法：`node tools/check-pc-tablet-parity.mjs`（退出码 0 = 结构正确）
 */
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
      + '（平板与 2in1 必须同一个 HAP，拆开会被 AGC 包解析拒绝）');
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

const profilePath = join(ROOT, 'build-profile.json5');
if (!existsSync(profilePath)) {
  problems.push('缺少 build-profile.json5');
} else {
  const profile = JSON.parse(stripJson5(readFileSync(profilePath, 'utf8')));
  const names = new Set((profile.modules ?? []).map((item) => item?.name));
  /* 【2026-12-01 三端 HAP 恢复】tablet 已移除 CUSTOM_SANDBOX（AGC 仅支持 2in1），
     三端各自独立 HAP。这里只禁 pc（PC 侧载专用壳）。 */
  if (names.has('pc')) {
    problems.push('build-profile 仍注册 pc 模块；PC 侧载专用壳不得进 AGC/beta 构建图');
  }
  for (const name of ['entry', 'tablet', 'phone', 'hostruntime']) {
    if (!names.has(name)) problems.push(`build-profile 未注册 ${name} 模块`);
  }
  if ((profile.app?.products ?? []).some((item) => item?.name === 'pc')) {
    problems.push('build-profile 仍包含 pc product；PC 应由 entry 承载');
  }
}

const ffmpeg = join(ROOT, 'entry/src/main/resources/resfile/toolchain/ffmpeg/bin/ffmpeg');
if (!existsSync(ffmpeg)) {
  problems.push('entry 缺少随包 ffmpeg（PC/2in1 档原生媒体能力会缺）');
}

console.log('# 入口壳结构门禁（三端分离口径）');
if (problems.length === 0) {
  console.log('PASS 三端各自独立 HAP：entry=2in1 / tablet=tablet / phone=phone；pc 模块不在构建图；ffmpeg / SuperagentAbility 就位。');
  process.exit(0);
}
for (const problem of problems) console.error(`  FAIL  ${problem}`);
process.exit(1);
