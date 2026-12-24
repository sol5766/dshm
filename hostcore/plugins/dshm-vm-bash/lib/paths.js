/*
 * 路径推导：UML 资产（随 HAP 分发）与运行目录（el2 可写）。
 *
 * 插件模块目录在核心树内，无法从 __dirname 推出 HAP 的 resfile；
 * el1 包布局固定，另留 DSHM_VM_* 环境变量覆盖口供调试/离线门禁使用。
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';

/** 应用 el1 包根（HAP 安装内容）。 */
export function bundleRoot() {
  const override = String(process.env.DSHM_VM_BUNDLE || '').trim();
  return override.length > 0 ? override : '/data/storage/el1/bundle';
}

/** dlopen 白名单目录：只有这里的 `.so` 能被加载。 */
export function libsDir() {
  const override = String(process.env.DSHM_VM_LIBS || '').trim();
  return override.length > 0 ? override : join(bundleRoot(), 'libs', 'arm64');
}

/** 随包的 UML 数据件目录（initramfs 与许可证文本）。 */
export function resfileVmDir() {
  const override = String(process.env.DSHM_VM_RESFILE || '').trim();
  return override.length > 0
    ? override
    : join(bundleRoot(), 'entry', 'resources', 'resfile', 'vm');
}

/** 运行目录（el2，可写）。 */
export function vmWorkDir() {
  const override = String(process.env.DSHM_VM_DIR || '').trim();
  if (override.length > 0) return override;
  const sandbox = String(process.env.DSHM_SANDBOX_HOME || '').trim();
  return sandbox.length > 0 ? join(sandbox, 'vm') : '';
}

/** 运行目录里的某个路径。 */
export function workPath(...segments) {
  return join(vmWorkDir(), ...segments);
}

/**
 * UML 三件资产清单（与 tools/place-uml-poc-assets.mjs 的 ASSETS 表同一真源）。
 * 运行期只判"存在且非空"，字节级一致性由构建期门禁校验。
 */
export const UML_ASSETS = [
  { dest: 'libs', name: 'libuml_shell_worker.so', size: 11754112 },
  { dest: 'libs', name: 'libuml_kernel_image.so', size: 11648320 },
  { dest: 'resfile', name: 'initramfs.cpio.gz', size: 99623824 }
];

/**
 * UML 三件资产是否随包齐备（UML-only 的接管判据）。
 * 返回 `{ok, missing, mismatches}`：missing 表示不存在或零字节；mismatches 仅登记尺寸漂移。
 */
export function umlAssetsPresent() {
  const missing = [];
  const mismatches = [];
  for (const asset of UML_ASSETS) {
    const dir = asset.dest === 'libs' ? libsDir() : resfileVmDir();
    const full = join(dir, asset.name);
    let actual;
    try {
      actual = statSync(full).size;
    } catch {
      missing.push(full);
      continue;
    }
    if (actual <= 0) {
      missing.push(full);
    } else if (actual !== asset.size) {
      mismatches.push({ path: full, expected: asset.size, actual });
    }
  }
  return { ok: missing.length === 0, missing, mismatches };
}
