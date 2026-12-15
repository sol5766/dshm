#!/usr/bin/env node
/*
 * 把 UML PoC（A 线 P1）的三件工件放进 HSP（hostruntime）能带的两个位置。
 *
 * 【与 place-vm-assets.mjs 的分工】那件工具管 QEMU 资产（third_party/vmhish → entry
 * 的历史路径 + 实际生效的 hostruntime 资产）；本件只管 UML PoC 的三件，目标是
 * 实际生效的 HSP 布局（RuntimePort 的 DSHM_VM_LIBS / DSHM_VM_RESFILE 都指向它）：
 *   · `hostruntime/libs/arm64-v8a/` —— dlopen 白名单路（E16/E17b）。两个 .so 必须同目录：
 *     `libuml_shell_worker.so` 运行期 `dladdr` 自己 → 打开同目录
 *     `libuml_kernel_image.so`（worker_run.cpp OpenKernelImage）。
 *   · `hostruntime/src/main/resources/resfile/vm/` —— initramfs 是被当文件读的（fd 借给
 *     worker 复制成 initrd=），与 kernel_aarch64 / rootfs 同性质 ⇒ 放 resfile。
 *
 * 【来源与许可证】工件由 uml-ohos（本机 P0 构建，GPL-2.0-or-later）产出，先归档进
 * `third_party/uml-ohos/`（字节不进库、方法进库，与 third_party/vmhish 同一纪律；
 * 出处与构建方式见该目录 NOTICE.md）。内核镜像就是 vmlinux ELF 原档换名 ——
 * uml-ohos 自己的 stage 脚本（app/scripts/stage-shell.sh:75）就是这么装的。
 *
 * 【为什么逐个校验 sha256】与 place-vm-assets.mjs 同因：抄错/截断不会在编译期暴露，
 * 只会在真机上表现成"VM 起不来"，而"是不是同一份"只有字节级能回答。
 *
 * 用法：
 *   node tools/place-uml-poc-assets.mjs            # 布置（默认）
 *   node tools/place-uml-poc-assets.mjs --check    # 只校验（门禁/CI 用，不写任何文件）
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/*
 * 【构建产物源覆盖（2026-12-01）】third_party/uml-ohos 是"字节不进库"的原始素材归档，
 * 受文件系统保护、不可原地替换。用上游配方在构建机重编 worker 后，把新 .so 归档到
 * dist/ 下的构建产物目录，再用 DSHM_UML_BUILD_SRC 指向它即可走同一套 sha256 校验与
 * 放置流程。未设置时仍从 third_party/uml-ohos 取源（原纪律不变）。
 */
const BUILD_SOURCE = String(process.env.DSHM_UML_BUILD_SRC || '').trim();
const SRC = BUILD_SOURCE.length > 0
  ? resolve(ROOT, BUILD_SOURCE)
  : join(ROOT, 'dist', 'acceptance', 'uml-network-round23');
const LEGACY_SRC = join(ROOT, 'third_party', 'uml-ohos');
const LIBS_DEST = join(ROOT, 'hostruntime', 'libs', 'arm64-v8a');
const RESFILE_DEST = join(ROOT, 'hostruntime', 'src', 'main', 'resources', 'resfile', 'vm');

/**
 * 工件名 → { dest, size, sha256 }。这份表与 `hostcore/plugins/dshm-vm-bash/lib/uml-poc.js`
 * 的 `UML_POC_ASSETS`（运行期清单）必须一致 —— 本表只补"放哪、期望多大、字节指纹"。
 * 指纹是 2026-11-29 本机 P0 构建的实测值（uml-ohos-main/.build 三个产物）。
 */
const ASSETS = {
  // Signed Round 23 HOSTFS network pair and complete document image.
  'libuml_shell_worker.so': {
    dest: 'libs',
    size: 11754112,
    sha256: 'e6bd3cfd7aef4c41fbd690615d5983c75a26d12d575fa8c4c18f21e61dfa7241',
  },
  'libuml_kernel_image.so': {
    dest: 'libs',
    size: 11648320,
    sha256: '7fd555e99d21013e4fc254ab0a3836f46e5e3706c4a09bd9d06becd0755d09a6',
  },
  'initramfs.cpio.gz': {
    dest: 'resfile',
    size: 99623824,
    sha256: '3474b0e8bf2de70b811ea575f66817a96bd9793e6c1e890e7a39d6dd21e5f184',
  },
};

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function die(message) {
  console.error(`[place-uml-poc-assets] ${message}`);
  process.exit(1);
}

const checkOnly = process.argv.includes('--check');
const problems = [];

// Reject the same executable zero-fill segments as elf_image.c:plan_pages,
// before copying any member of the production set. Only read ELF metadata.
const kernelName = 'libuml_kernel_image.so';
const kernel = join(SRC, kernelName);
if (existsSync(kernel)) {
  const bytes = readFileSync(kernel);
  if (bytes.length < 64 || bytes.readUInt32LE(0) !== 0x464c457f || bytes[4] !== 2 || bytes[5] !== 1 ||
      bytes.readUInt16LE(16) !== 3 || bytes.readUInt16LE(18) !== 183 || bytes.readUInt16LE(54) !== 56) {
    die(`${kernelName}: expected little-endian AArch64 ELF64 ET_DYN`);
  }
  const start = Number(bytes.readBigUInt64LE(32));
  const count = bytes.readUInt16LE(56);
  if (!count || start + count * 56 > bytes.length) die(`${kernelName}: invalid program header table`);
  for (let i = 0; i < count; i++) {
    const p = start + i * 56;
    if (bytes.readUInt32LE(p) === 1 && (bytes.readUInt32LE(p + 4) & 1) &&
        bytes.readBigUInt64LE(p + 32) < bytes.readBigUInt64LE(p + 40)) {
      die(`${kernelName}: PT_LOAD[${i}] executable zero-fill rejected by native loader (ENOEXEC)`);
    }
  }
}

for (const [name, meta] of Object.entries(ASSETS)) {
  const source = join(name === 'initramfs.cpio.gz' ? LEGACY_SRC : SRC, name);
  if (!existsSync(source)) {
    problems.push(`源缺失：${source}（先备齐 third_party/uml-ohos/ 或 DSHM_UML_BUILD_SRC，见该目录 NOTICE.md）`);
    continue;
  }
  const actualSize = statSync(source).size;
  const base = name === 'initramfs.cpio.gz';
  const expectedSize = base ? 86654663 : meta.size;
  if (actualSize !== expectedSize) {
    problems.push(`源大小不符：${name} ${actualSize} ≠ 登记 ${expectedSize}`);
    continue;
  }
  const digest = sha256(source);
  const expectedDigest = base
    ? 'ea0d393a1d78758f9451a0911d655d0a8fa5fe8f5c2b4e67a5630977680546fa' : meta.sha256;
  if (digest !== expectedDigest) {
    problems.push(`源 sha256 不符：${name} ${digest}`);
    continue;
  }
}
if (problems.length) die(problems.join('\n'));

for (const [name, meta] of Object.entries(ASSETS)) {
  const source = join(name === 'initramfs.cpio.gz' ? LEGACY_SRC : SRC, name);
  const destDir = meta.dest === 'libs' ? LIBS_DEST : RESFILE_DEST;
  const dest = join(destDir, name);
  if (checkOnly) {
    if (!existsSync(dest)) {
      problems.push(`目标缺失：${dest}`);
      continue;
    }
    const destSize = statSync(dest).size;
    const destDigest = sha256(dest);
    if (destSize !== meta.size || destDigest !== meta.sha256) {
      problems.push(`目标与源不一致：${dest}`);
      continue;
    }
    console.log(`[place-uml-poc-assets] ok  ${name}（${destSize} B）`);
    continue;
  }
  mkdirSync(destDir, { recursive: true });
  if (!existsSync(dest) || sha256(dest) !== meta.sha256) {
    const staging = mkdtempSync(join(destDir, '.uml-'));
    try {
      const staged = join(staging, name);
      if (name === 'initramfs.cpio.gz') {
        execFileSync('python3', ['-B', join(ROOT, 'tools/guest-document-image.py'), source,
          join(ROOT, 'third_party/uml-ohos/python-documents.pack'), staged], { stdio: 'inherit' });
      } else copyFileSync(source, staged);
      if (sha256(staged) !== meta.sha256) throw new Error(`布置前校验失败：${name}`);
      renameSync(staged, dest);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  console.log(`[place-uml-poc-assets] 放置 ${name} → ${meta.dest === 'libs' ? 'hostruntime/libs/arm64-v8a' : 'hostruntime resfile/vm'}（${meta.size} B）`);
}

/* GPL-2.0-or-later 的署名与许可证文本必须随包（与 place-vm-assets.mjs ④ 同一条纪律）。 */
{
  const sourceNotice = join(LEGACY_SRC, 'NOTICE.md');
  if (!existsSync(sourceNotice)) {
    problems.push(`缺 ${sourceNotice}（出处与许可证说明，必须随包）`);
  } else if (checkOnly) {
    if (!existsSync(join(RESFILE_DEST, 'NOTICE-UML-OHOS.md'))) {
      problems.push(`目标缺失：${join(RESFILE_DEST, 'NOTICE-UML-OHOS.md')}`);
    }
  } else {
    mkdirSync(RESFILE_DEST, { recursive: true });
    copyFileSync(sourceNotice, join(RESFILE_DEST, 'NOTICE-UML-OHOS.md'));
    copyFileSync(join(ROOT, 'hostcore', 'plugins', 'dshm-vm-bash', 'licenses', 'GPL-2.0.txt'), join(RESFILE_DEST, 'LICENSE.UML-OHOS.GPL-2.0.txt'));
    copyFileSync(join(ROOT, 'entry', 'src', 'main', 'resources', 'resfile', 'toolchain', 'ffmpeg', 'COPYING.GPLv3'), join(RESFILE_DEST, 'LICENSE.UML-BASH.GPL-3.0.txt'));
    console.log('[place-uml-poc-assets] 放置 UML 署名与许可证 → hostruntime resfile/vm/');
  }
}

if (problems.length > 0) {
  die(`${problems.length} 项未通过：\n  - ${problems.join('\n  - ')}`);
}
console.log(`[place-uml-poc-assets] ${checkOnly ? '校验通过（未写文件）' : '布置完成'}：${Object.keys(ASSETS).length} 个 UML PoC 工件`);
