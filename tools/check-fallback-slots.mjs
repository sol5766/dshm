#!/usr/bin/env node
/**
 * 门禁：两处明确原版回退槽（`directory.browser.web` / `app-cast.overlay`）的前置条件、
 * 拒绝分支与生命周期离线验收。
 *
 * 【解决什么】两条槽在契约里都标 `webui-fallback`：原生侧要么优先原生选择器、要么把
 * 插件 UI 留在原版 WebUI 壳。离线阶段要守住三件事，避免回退口径被悄悄蒙绿：
 *   ① 契约身份：回退行不得借原生面（mode / via），owner / kind / scope / 前置说明在册；
 *   ② 目录分发与投影守卫：原生分支受访问闸门，web 工厂只在 browse 且非原生面模式登记，
 *      桥缺失时不退回枚举宿主沙箱；外部目录脚本的资格条件与注入标记齐全；
 *   ③ 投屏不预造原生桩：ArkUI 壳层与宿主插件不得出现 app-cast 原生 overlay/视频层空壳；
 *      合成模型覆盖缺前置拒绝、stale entryKey 吊销、重复挂载拒绝、卸载幂等、合成帧不算证据。
 *
 * 【边界（不伪造真机）】本门禁只读源码文本 + 纯内存合成模型：不装载前端、不跑 ArkWeb、
 * 不连宿主、不代表真机。真实 browse 授权上下文、三入口真实 owner 回填、投屏真实帧源/
 * 接收器/视频层属于真机前置，下方 `BLOCKED` 逐条列出阻塞项与所需证据，不由本门禁判绿。
 *
 * 用法：
 *   node tools/check-fallback-slots.mjs              # 判据 + 合成场景验收
 *   node tools/check-fallback-slots.mjs --self-test # 变异体逐条必须判红
 *   node tools/check-fallback-slots.mjs --json      # 机器可读摘要
 *   node tools/check-fallback-slots.mjs --report dist/acceptance/fallback-slots.md
 *
 * 退出码：0 通过；1 判定失败；3 前置文件缺失。
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FALLBACK_SLOTS,
  validateFallbackContract,
  checkDirectoryDispatch,
  checkExternalScriptGuards,
  scanNativeCastStub,
  runFallbackScenarios
} from './lib/qa-slot-runtime/fallback-slots.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARGS = new Set(process.argv.slice(2));

/** 真机/宿主阻塞项：离线验收无法覆盖，必须在设备上取证。 */
export const BLOCKED_PREREQUISITES = {
  'directory.browser.web': [
    '真机上已授权且声明 browse 的原版 WebUI 上下文（离线只有合成上下文，不代表真实授权与可用后端）',
    '三条入口（home hero / 侧栏既有工作区 / 导入目标）在真机各自持有独立 owner 与回传路径，选目录后真实回填到发起流程',
    '真机端到端：取消、旧 owner 迟到回调、会话/宿主变更/权限吊销后的隔离与清空，需设备日志与界面证据'
  ],
  'app-cast.overlay': [
    '真实投屏帧源与接收器、稳定会话与 Host 绑定（离线模型 realFrames=0，不构成真实帧/画面证据）',
    '原生视频层与 overlay 宿主：视频上方、控制栏下方按 entryKey 渲染；离线阶段禁止预造原生桩',
    '真机几何/命中、窗口切换、断连重连、卸载清空与 entryKey 生命周期证据，需设备录屏与日志'
  ]
};

function readRel(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) {
    throw new Error(`缺少受检文件：${rel}`);
  }
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function walkTree(dir, ext, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTree(full, ext, out);
    } else if (entry.name.endsWith(ext)) {
      out.push({ rel: relative(ROOT, full), text: readFileSync(full, 'utf8') });
    }
  }
}

function collectNativeSources() {
  const sources = [];
  for (const root of ['entry/src/main/ets', 'phone/src/main/ets', 'tablet/src/main/ets']) {
    walkTree(join(ROOT, root), '.ets', sources);
  }
  walkTree(join(ROOT, 'hostcore', 'plugins'), '.js', sources);
  return sources;
}

function collect() {
  const contract = JSON.parse(readRel('tools/lib/webui-slot-contract.json'));
  const flow = readRel('hostcore/plugins/dshm-directory-flow/lib/client.js');
  const script = readRel('entry/src/main/ets/desktop/DesktopExternalDirectoryScript.ets');
  return { contract, flow, script, sources: collectNativeSources() };
}

/** 纯判据：返回问题串 + 合成场景结果。 */
export function judge(input) {
  const problems = [];
  problems.push(...validateFallbackContract(input.contract).map((p) => `契约：${p}`));
  problems.push(...checkDirectoryDispatch(input.flow).map((p) => `目录分发：${p}`));
  problems.push(...checkExternalScriptGuards(input.script).map((p) => `外部目录脚本：${p}`));
  problems.push(...scanNativeCastStub(input.sources).map((p) => `投屏桩：${p}`));
  const { checks, realFrameEvidence } = runFallbackScenarios();
  for (const check of checks) {
    if (!check.ok) problems.push(`合成场景 ${check.id}：${check.detail}`);
  }
  return { problems, checks, realFrameEvidence };
}

function buildReport(result) {
  const lines = [];
  lines.push('# 原版回退槽离线验收（R202）');
  lines.push('');
  lines.push(`生成口径：只读源码文本 + 纯内存合成模型；不装载前端、不跑 ArkWeb、不连宿主、不代表真机。`);
  lines.push(`合成场景 ${result.checks.length} 项，失败 ${result.problems.length} 项；真实帧证据：${result.realFrameEvidence ? '有' : '无（合成帧不算真实帧证据）'}。`);
  lines.push('');
  for (const slot of FALLBACK_SLOTS) {
    lines.push(`## ${slot}`);
    lines.push('');
    lines.push('### 离线可验证（本门禁已覆盖）');
    const slotChecks = result.checks.filter((c) => c.id.startsWith(slot === 'directory.browser.web' ? 'directory.' : 'cast.'));
    for (const check of slotChecks) {
      lines.push(`- ${check.ok ? '✅' : '❌'} ${check.id}${check.detail ? `：${check.detail}` : ''}`);
    }
    lines.push('');
    lines.push('### 真机/宿主阻塞（未取证，不得判绿）');
    for (const blocked of BLOCKED_PREREQUISITES[slot]) {
      lines.push(`- ⛔ ${blocked}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function findRow(contract, id) {
  return [...(contract.slots ?? []), ...(contract.factories ?? [])].find((entry) => entry.id === id);
}

/** 变异体自检：每条判据被破坏时必须判红。 */
function selfTest() {
  const failures = [];
  const base = collect();

  const expectRed = (label, mutated) => {
    const { problems } = judge(mutated);
    if (problems.length === 0) failures.push(`${label}：变异体未判红`);
  };

  // 契约变异：目录回退行被改成 native 面；投屏 owner 被改错。
  {
    const bad = { ...base, contract: JSON.parse(JSON.stringify(base.contract)) };
    const row = findRow(bad.contract, 'directory.browser.web');
    row.surface = 'native'; row.mode = 'directory-picker';
    expectRed('契约：directory.browser.web 借原生面', bad);
  }
  {
    const bad = { ...base, contract: JSON.parse(JSON.stringify(base.contract)) };
    const row = findRow(bad.contract, 'app-cast.overlay');
    row.owner = 'wrong-owner';
    expectRed('契约：app-cast.overlay owner 漂移', bad);
  }
  {
    const bad = { ...base, contract: JSON.parse(JSON.stringify(base.contract)) };
    const row = findRow(bad.contract, 'app-cast.overlay');
    delete row.kind;
    expectRed('契约：app-cast.overlay kind 缺失', bad);
  }

  // 目录分发变异：去掉 browse 守卫；去掉 else 不登记。
  {
    const bad = { ...base, flow: base.flow.replace("backend === 'browse' && !globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__", "backend === 'browse'") };
    expectRed('目录分发：web 工厂脱离原生面模式守卫', bad);
  }
  {
    const bad = { ...base, flow: base.flow.replace(/else\s*\{\s*return;\s*\}/, 'else { host.sandbox.enumerate(); }') };
    expectRed('目录分发：桥缺失退回宿主枚举', bad);
  }

  // 外部脚本变异：删掉 baseline 属主守卫。
  {
    const bad = { ...base, script: base.script.replace("access.owner !== true", "false") };
    expectRed('外部目录脚本：属主访问守卫被删', bad);
  }

  // 投屏桩变异：原生侧伪造一个 overlay 桩文件。
  {
    const bad = { ...base, sources: [...base.sources, { rel: 'entry/src/main/ets/desktop/FakeCastOverlay.ets', text: 'struct CastOverlay {}' }] };
    expectRed('投屏桩：原生侧伪造 overlay 组件', bad);
  }

  // 合成模型不变量自检：合成运行必须无失败，且真实帧证据为假。
  const result = judge(base);
  if (result.problems.length > 0) failures.push(`基线自检出现失败：${result.problems[0]}`);
  if (result.realFrameEvidence !== false) failures.push('合成模型错误地给出真实帧证据');

  if (failures.length > 0) {
    console.error(`❌ 自检失败 ${failures.length} 项`);
    for (const f of failures) console.error(`  · ${f}`);
    process.exit(1);
  }
  console.log('✅ fallback-slots 自检通过：契约身份 / 目录分发守卫 / 外部脚本资格 / 投屏禁桩 / 合成拒绝分支与生命周期（全部合成，不读真机）');
}

function main() {
  if (ARGS.has('--self-test')) {
    selfTest();
    return;
  }
  let input;
  try {
    input = collect();
  } catch (error) {
    console.error(`❌ 前置文件缺失：${error.message}`);
    process.exit(3);
    return;
  }
  const result = judge(input);
  if (result.problems.length > 0) {
    console.error(`❌ fallback-slots 未通过 ${result.problems.length} 项`);
    for (const p of result.problems) console.error(`  · ${p}`);
    process.exit(1);
    return;
  }
  const report = buildReport(result);
  if (ARGS.has('--json')) {
    const summary = {
      slots: FALLBACK_SLOTS,
      checks: result.checks,
      realFrameEvidence: result.realFrameEvidence,
      blocked: BLOCKED_PREREQUISITES
    };
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`✅ fallback-slots 通过：契约 ${FALLBACK_SLOTS.length} 条回退行身份、目录分发/投影守卫、投屏禁桩、合成拒绝分支与生命周期 ${result.checks.length} 项`);
    console.log(`   真机阻塞项：${Object.values(BLOCKED_PREREQUISITES).flat().length} 条（见 --report 验收清单）`);
  }
  const reportArg = [...ARGS].find((arg) => arg.startsWith('--report='));
  if (reportArg) {
    const out = reportArg.slice('--report='.length);
    writeFileSync(join(ROOT, out), report, 'utf8');
    console.log(`   验收清单已写入：${out}`);
  }
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-fallback-slots.mjs')) {
  main();
}
