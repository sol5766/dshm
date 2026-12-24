#!/usr/bin/env node
/*
 * check-uml-terminal.mjs —— 端侧执行后端「UML-only」不变量（2026-12-11 QEMU 移除后）
 *
 * 【为什么替代了 check-vm-bash / check-vm-memory-tier】
 * 2026-12-11 起端侧（手机/平板）全面切到 UML，QEMU 后端（vm.js / qga.js /
 * guest-init.js / terminal.js / vm-worker.cjs 及 kernel_aarch64 / rootfs / libqemu
 * 资产）已整体移除；PC 端走宿主原生 PTY，与本插件无关。旧门禁的核心断言面是 QEMU
 * 参数、9p 共享与 QGA 协议，保留它们等于给已删除的代码续命。这里用一条门禁钉住
 * “UML-only”的**可验证事实**：
 *
 *   ① 代码面：插件 lib 里不得再出现 QEMU 模块与引用；index 只接 UML 后端；
 *   ② 资产面：resfile/vm 里 UML 三件（initramfs / 内核镜像 / worker lib）在位，
 *      且 QEMU 资产（kernel_aarch64 / rootfs / efi-virtio.rom / libqemu /
 *      libslirp）与构建期输入（guestpkgs / python-documents.pack）不得随包回潮；
 *   ③ 行为面：UML 命令脚本必须显式设置 UTF-8 locale（LANG/LC_ALL/LC_CTYPE=C.UTF-8）——
 *      这是「中文文件名显示 ?」的修复（guest 只有 busybox ls，非 UTF-8 locale 下会把
 *      非 ASCII 替换成 ?）；
 *   ④ 行为面：UML 资源分档（12G 经济 / 16G+ 性能）仍在 uml-resources 里生效。
 *
 * 用法：node tools/check-uml-terminal.mjs [--self-test]
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PLUGIN = join(ROOT, 'hostcore/plugins/dshm-vm-bash');
const require = createRequire(import.meta.url);

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/** 对指定插件根做全量判据；返回失败列表（空 = 通过）。 */
async function evaluate(pluginRoot) {
  const LIB = join(pluginRoot, 'lib');
  const fails = [];
  const need = (cond, label) => { if (!cond) fails.push(label); };

  /* ── ① 代码面：QEMU 已移除，index 只接 UML ─────────────────────────── */
  for (const name of ['vm.js', 'qga.js', 'guest-init.js', 'terminal.js', 'vm-worker.cjs']) {
    need(!existsSync(join(LIB, name)), `QEMU 模块必须已移除：lib/${name}`);
  }
  const indexSrc = readFileSync(join(LIB, 'index.js'), 'utf8');
  const indexCode = indexSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  need(!/qemu/i.test(indexCode), 'index.js 代码不得再引用 QEMU（注释除外）');
  need(!/from '\.\/vm\.js'|from '\.\/terminal\.js'|\.\/qga\.js|vm-worker/.test(indexSrc),
    'index.js 不得再 import vm.js/terminal.js/qga.js/vm-worker');
  need(indexSrc.includes("from './uml-exec.cjs'") && indexSrc.includes("from './uml-handle.cjs'")
    && indexSrc.includes("from './uml-terminal.cjs'"), 'index.js 必须接 UML 三件（exec/handle/terminal）');
  const pkg = readJson(join(pluginRoot, 'package.json'));
  need(pkg !== null && Array.isArray(pkg.files) && !pkg.files.some((f) => String(f).includes('vm-worker')),
    'package.json files 不得再列 vm-worker.cjs');

  /* ── ② 资产面：UML 在位，QEMU 不得回潮（判定对象固定为仓库产物目录）── */
  const pathsSrc = readFileSync(join(LIB, 'paths.js'), 'utf8');
  need(pathsSrc.includes('UML_ASSETS') && pathsSrc.includes('umlAssetsPresent'),
    'paths.js 必须保留 UML_ASSETS / umlAssetsPresent');
  need(!/VM_ASSETS|qemuLibraryPath|TERM_PORTS|termSocket|termTty/.test(pathsSrc),
    'paths.js 不得残留 QEMU 资产/终端端口出口');
  const vmDir = join(ROOT, 'hostruntime/src/main/resources/resfile/vm');
  const libsDir = join(ROOT, 'hostruntime/libs/arm64-v8a');
  /*
   * 二进制资产不入库（.gitignore：third_party/、resfile/vm/、libs/），干净克隆里没有。
   * CI 只跑代码面；本地/构建机有资产时才做“在位 + QEMU 不回潮”的字节面判定。
   */
  const haveUmlAssets = existsSync(join(vmDir, 'initramfs.cpio.gz'))
    || existsSync(join(libsDir, 'libuml_kernel_image.so'));
  if (haveUmlAssets) {
    need(existsSync(join(vmDir, 'initramfs.cpio.gz')), 'UML 资产缺失：resfile/vm/initramfs.cpio.gz');
    for (const name of ['libuml_kernel_image.so', 'libuml_shell_worker.so']) {
      need(existsSync(join(libsDir, name)), `UML 资产缺失：libs/${name}`);
    }
    need(!existsSync(join(vmDir, 'guestpkgs')), '构建期 guestpkgs 不应随包：resfile/vm/guestpkgs');
    need(!existsSync(join(vmDir, 'python-documents.pack')), '构建期 python-documents.pack 不应随包：resfile/vm/python-documents.pack');
    for (const name of ['kernel_aarch64', 'rootfs_aarch64.qcow2', 'efi-virtio.rom']) {
      need(!existsSync(join(vmDir, name)), `QEMU 资产不得回潮：resfile/vm/${name}`);
    }
    for (const name of ['libqemu-system-aarch64.so', 'libslirp.so.0']) {
      need(!existsSync(join(libsDir, name)), `QEMU 库不得回潮：libs/${name}`);
    }
  } else {
    console.log('SKIP 资产面：干净克隆未带 UML 二进制资产（只校验代码/行为面）');
  }

  /* ── ③ 行为面：UML 命令脚本显式 UTF-8 locale ──────────────────────── */
  const umlHandle = require(join(LIB, 'uml-handle.cjs'));
  const script = umlHandle.buildInlineScript({ cwd: '/root', argv: ['/bin/bash', '-c', 'ls'] });
  need(typeof script === 'string', 'buildInlineScript 必须可用');
  if (typeof script === 'string') {
    for (const line of ['export LANG=C.UTF-8', 'export LC_ALL=C.UTF-8', 'export LC_CTYPE=C.UTF-8']) {
      need(script.includes(line), `UML 命令脚本缺少 locale：${line}`);
    }
    need(script.indexOf('export LC_ALL=C.UTF-8') !== -1 && script.indexOf('export LC_ALL=C.UTF-8') < script.indexOf("'-c'"),
      'locale 必须在命令执行之前导出');
  }
  const umlTerminalSrc = readFileSync(join(LIB, 'uml-terminal.cjs'), 'utf8');
  need(umlTerminalSrc.includes('buildInlineScript'), 'uml-terminal 必须复用 buildInlineScript（locale 才对终端生效）');
  need(/PROMPT\s*=\s*'\$ '/.test(umlTerminalSrc), 'uml-terminal 必须保留固定提示符');

  /* ── ④ 行为面：UML 资源分档 ────────────────────────────────────────── */
  const resources = require(join(LIB, 'uml-resources.cjs'));
  need(typeof resources.planUmlResources === 'function', 'planUmlResources 必须存在');
  if (typeof resources.planUmlResources === 'function') {
    const small = resources.planUmlResources({ totalMib: 4096, availableMib: 4096, parallel: 2, env: {} });
    const big = resources.planUmlResources({ totalMib: 11700, availableMib: 11700, parallel: 8, env: {} });
    need(small.cpus === 4 && small.memoryMib === 1024, '移动端 UML 默认必须 vCPU=4 / 内存 1024 MiB');
    need(big.cpus === 4 && big.memoryMib === 1024, '不同宿主读数下仍保持 4 vCPU / 1024 MiB');
    need(small.tier === 'performance' && big.tier === 'performance', '固定配额档位必须是 performance');
  }
  return fails;
}

if (process.argv.includes('--self-test')) {
  let red = 0;
  const cases = [
    ['M1 命令脚本去掉 LC_ALL', (root) => {
      const file = join(root, 'lib', 'uml-handle.cjs');
      writeFileSync(file, readFileSync(file, 'utf8').replace("lines.push('export LC_ALL=C.UTF-8');", '/* removed */'));
    }],
    ['M2 index 引用 QEMU 回潮', (root) => {
      const file = join(root, 'lib', 'index.js');
      writeFileSync(file, readFileSync(file, 'utf8') + '\nconst qemuLegacy = 1;\n');
    }],
    ['M3 paths 恢复 TERM_PORTS', (root) => {
      const file = join(root, 'lib', 'paths.js');
      writeFileSync(file, readFileSync(file, 'utf8') + '\nexport const TERM_PORTS = 4;\n');
    }],
  ];
  for (const [label, mutate] of cases) {
    const tmp = mkdtempSync(join(tmpdir(), 'uml-gate-'));
    try {
      cpSync(PLUGIN, tmp, { recursive: true });
      mutate(tmp);
      const failures = await evaluate(tmp);
      if (failures.length > 0) red += 1;
      else console.error('自检未判红：' + label);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  if (red !== cases.length) process.exit(1);
  console.log(`OK：check-uml-terminal --self-test ${red}/${cases.length} 变异体判红`);
  process.exit(0);
}

const fails = await evaluate(PLUGIN);
if (fails.length > 0) {
  console.error('FAIL：');
  for (const item of fails) console.error('  - ' + item);
  process.exit(1);
}
console.log('✅ 通过：UML-only 后端（QEMU 已移除）+ 资产面（有资产时校验）+ 命令脚本 UTF-8 locale + 资源分档。');
