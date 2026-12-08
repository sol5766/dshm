#!/usr/bin/env node
/*
 * check-host-vm-graceful-stop.mjs —— P0-1（docs/388）：宿主停止必须等 VM QMP 优雅关机
 *
 * 【为什么需要】QEMU 是**同进程 worker 线程**。旧 `requestStop()` 在 1.5 s 后直接
 * `process.exit(0)`，从不等 guest 刷盘 ⇒ 半写 rootfs.qcow2；而 `stage()` 只在镜像
 * 不存在时才重拷 ⇒ 坏镜像跨启动持久化，VM 以后每次都起不来，只能清应用数据自救。
 *
 * 【修法】插件把导出的 `shutdown()` 注册到进程级 Set，宿主取出并**等它 settle** 再关
 * Host；`stop()` 返回 Promise，等 worker 线程退出才 resolve，另带超时兜底。
 * 本门禁把「接线存在 + 顺序正确 + 有超时兜底 + stop() 可等待」逐条钉死。
 *
 * 【用法】node tools/check-host-vm-graceful-stop.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');

const MAIN = 'hostcore/app/main.js';
const INDEX = 'hostcore/plugins/dshm-vm-bash/lib/index.js';
const VM = 'hostcore/plugins/dshm-vm-bash/lib/vm.js';

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

/** 纯静态判据：输入三份源码文本，返回失败原因数组（空数组 = 通过）。 */
function evaluate({ mainSrc, indexSrc, vmSrc }) {
  const fails = [];
  const need = (cond, label) => { if (!cond) fails.push(label); };

  // A. 宿主：读钩子 → 收集 → 等 settle → 才关 Host；且必须有超时兜底
  need(mainSrc.includes('globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__'), 'A1 宿主未读取关机钩子注册表');
  need(mainSrc.includes('hookList = Array.from(hooks)'), 'A2 宿主未把钩子收集成待等待列表');
  need(mainSrc.includes('const HOST_STOP_HOOK_TIMEOUT_MS = 10000;'), 'A3 宿主缺关机钩子总超时常量');
  need(mainSrc.includes('setTimeout(done, HOST_STOP_HOOK_TIMEOUT_MS)'), 'A4 宿主缺超时兜底定时器');
  need(mainSrc.includes('Promise.allSettled(jobs).then(done, done)'), 'A5 宿主没有等待全部钩子 settle');
  need(mainSrc.includes('clearTimeout(guard)') && mainSrc.includes('finishHostStop();'), 'A6 钩子收尾没有关 Host');
  const iHook = mainSrc.indexOf('globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__');
  const iShutdown = mainSrc.indexOf('shutdown.shutdown(0)');
  need(iHook >= 0 && iShutdown > iHook, 'A7 关机钩子必须在 shutdown.shutdown(0) 之前');

  // B. 插件：注册、卸载移除、shutdown() 返回可等待的 Promise
  need(indexSrc.includes('hooks.add(shutdown)'), 'B1 插件未注册 shutdown 钩子');
  need(indexSrc.includes('hooks.delete(shutdown)'), 'B2 插件卸载未移除钩子');
  need(indexSrc.includes('globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__'), 'B3 插件未使用同一注册表');
  need(/export async function shutdown\(\)\s*\{[\s\S]*?await stopUmlExecution\(\);[\s\S]*?\}/.test(indexSrc), 'B4 shutdown() 未等待 UML 会话结算');
  need(!/await Promise\.all\(\[stop\(\), stopUmlExecution\(\)\]\)/.test(indexSrc), 'B4b UML-only：shutdown 不得再等 QEMU stop()');

  /* 【UML-only 2026-12-01】QEMU 关机链（QMP quit / worker exit）已整体移除。
     保留反向断言，确保它不复活；不再要求 vm.js 的 QEMU 关机常量存在。 */
  need(!indexSrc.includes('createVmTerminal') && !indexSrc.includes('createVmHandle'), 'C1 UML-only：不得再创建 QEMU handle');
  need(!indexSrc.includes('ensureRunning('), 'C2 UML-only：不得再拉 QEMU VM');
  need(!indexSrc.includes("execute: 'quit'"), 'C3 UML-only：不得再发 QMP quit');

  return fails;
}

function sources() {
  return { mainSrc: read(MAIN), indexSrc: read(INDEX), vmSrc: read(VM) };
}

if (SELF_TEST) {
  const base = sources();
  const clean = evaluate(base);
  if (clean.length > 0) {
    console.error('FAIL：未变异的源码就没过判据：' + clean.join('；'));
    process.exit(1);
  }
  const without = (text, token) => text.split(token).join('');
  const mutations = [
    ['M1 删宿主注册表', (s) => ({ ...s, mainSrc: without(s.mainSrc, 'globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__') })],
    ['M2 删钩子收集', (s) => ({ ...s, mainSrc: without(s.mainSrc, 'hookList = Array.from(hooks);') })],
    ['M3 删总超时常量', (s) => ({ ...s, mainSrc: without(s.mainSrc, 'const HOST_STOP_HOOK_TIMEOUT_MS = 10000;') })],
    ['M4 删等待钩子', (s) => ({ ...s, mainSrc: without(s.mainSrc, 'Promise.allSettled(jobs).then(done, done);') })],
    ['M5 钩子挪到关 Host 之后', (s) => ({ ...s, mainSrc: without(s.mainSrc, 'globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__') + '\nconst __late = globalThis.__DSHM_HOST_SHUTDOWN_HOOKS__;\n' })],
    ['M6 插件不注册', (s) => ({ ...s, indexSrc: without(s.indexSrc, 'hooks.add(shutdown);') })],
    ['M7 shutdown 不等待 UML', (s) => ({ ...s, indexSrc: without(s.indexSrc, 'await stopUmlExecution();') })],
    ['M8 UML-only 不得复活 QEMU handle', (s) => ({ ...s, indexSrc: s.indexSrc + '\ncreateVmHandle(spec, acquire);' })],
    ['M9 UML-only 不得复活 ensureRunning', (s) => ({ ...s, indexSrc: s.indexSrc + '\nensureRunning({ cwd });' })],
  ];
  let passed = 0;
  for (const [label, mutate] of mutations) {
    const fails = evaluate(mutate(base));
    if (fails.length === 0) {
      console.error(`FAIL：${label} 没有判红`);
      process.exit(1);
    }
    passed += 1;
  }
  console.log(`OK：check-host-vm-graceful-stop --self-test ${passed}/${mutations.length} 个变异体全部判红`);
  process.exit(0);
}

const fails = evaluate(sources());

/* 【UML-only】真跑改为验证 UML 会话的停止入口可等待（无会话时立即返回）。 */
const url = new URL(`file:///${join(ROOT, 'hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs').split('\\').join('/')}`).href;
const umlExec = await import(url);
const job = Promise.resolve(umlExec.stopUmlExecution());
if (!job || typeof job.then !== 'function') {
  fails.push('D1 真跑：stop() 没有返回 Promise');
} else {
  let timer = null;
  const outcome = await Promise.race([
    Promise.resolve(job).then(() => 'resolved', () => 'rejected'),
    new Promise((r) => { timer = setTimeout(() => r('timeout'), 2000); }),
  ]);
  clearTimeout(timer);
  if (outcome !== 'resolved') {
    fails.push(`D2 真跑：无 VM 时 stop() 未在 2 s 内 resolve（${outcome}）`);
  }
}

if (fails.length > 0) {
  console.error('FAIL：' + fails.join('；'));
  process.exit(1);
}
console.log('OK：宿主关机钩子接线 / 顺序 / 超时兜底 / stop() 可等待（含真跑）');
