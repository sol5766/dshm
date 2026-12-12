'use strict';
/**
 * 核心树运行时补丁（2026-12-09 复测报告 P0 的两项）。
 *
 * 为什么在宿主启动时打补丁，而不是改核心 zip：这两处位于上游核心包（dsh-fs-local /
 * dshm-vm-bash），改源码需要重新 pack-core 并换整棵树；本模块在核心 `import` 之前
 * 对被解包的核心树做**幂等**文本补丁，升级核心后自动重新应用（按标记判重）。
 *
 * ① dsh-fs-local `writeFileAtomic`：临时文件 + rename 的发布方式在鸿蒙公共目录（hostfs）
 *    被拒（EACCES/EPERM）⇒ apply_patch 报 permission denied。回退为原地截断重写。
 * ② dshm-vm-bash：会话沿用了旧工作区目录时 cwd 落在授权根外 ⇒ bash/python/终端整体不可用。
 *    按既有"祖先收缩"同一口径，收缩到授权根执行（只收不扩，不越权）。
 *
 * fail-open：任何锚点不匹配只记日志、保持原样，绝不阻断宿主启动。
 */

const fs = require('node:fs');
const path = require('node:path');

function applyOnce(file, marker, transform, diag) {
  try {
    if (!fs.existsSync(file)) return;
    const source = fs.readFileSync(file, 'utf8');
    if (source.includes(marker)) return;
    const next = transform(source);
    if (typeof next !== 'string' || next === source) {
      diag('[patch] 锚点未命中，保持原样：' + file);
      return;
    }
    const tmp = file + '.dshm-runtime.tmp';
    fs.writeFileSync(tmp, next);
    fs.renameSync(tmp, file);
    diag('[patch] 已应用：' + file);
  } catch (e) {
    diag('[patch] 运行时补丁失败（忽略）：' + file + ' ' + String(e).slice(0, 160));
  }
}

function swapAll(source, pairs) {
  let out = source;
  for (const pair of pairs) {
    if (out.split(pair[0]).length - 1 !== 1) return source;
    out = out.replace(pair[0], () => pair[1]);
  }
  return out;
}

/** ① fs-local：覆盖已有文件时 rename 失败 → 原地重写。 */
function patchFsLocal(coreDir, diag) {
  const file = path.join(coreDir, 'node_modules', '@deepseek-ai', 'dsh-fs-local', 'lib', 'index.js');
  applyOnce(file, '鸿蒙公共目录（hostfs）不允许 rename 覆盖', (source) => swapAll(source, [[
    '\t\telse await rename(tempPath, absolutePath);',
    [
      '\t\telse try {',
      '\t\t\tawait rename(tempPath, absolutePath);',
      '\t\t} catch (error) {',
      '\t\t\tconst code = error && error.code;',
      '\t\t\tif (code !== "EACCES" && code !== "EPERM") throw error;',
      '\t\t\t/* DSHM 端侧补丁 2026-12-09：鸿蒙公共目录（hostfs）不允许 rename 覆盖已有文件，',
      '\t\t\t * apply_patch 因此报 permission denied；回退为原地截断重写（内容等价）。 */',
      '\t\t\tconst inPlace = await open(absolutePath, "r+");',
      '\t\t\ttry {',
      '\t\t\t\tawait inPlace.writeFile(content, {',
      '\t\t\t\t\t...typeof content === "string" ? { encoding: "utf8" } : {}',
      '\t\t\t\t});',
      '\t\t\t\tawait inPlace.truncate(typeof content === "string" ? Buffer.byteLength(content, "utf8") : content.length);',
      '\t\t\t\tawait inPlace.sync();',
      '\t\t\t} finally {',
      '\t\t\t\tawait inPlace.close();',
      '\t\t\t}',
      '\t\t}',
    ].join('\n'),
  ]]), diag);
  /*
   * 2026-12-11 hostfs 写回退补全：apply_patch 走 patchText → writeFileAtomic，
   * 失败点通常不是 rename，而是 chmod（hostfs 不支持改元数据；guest git 的
   * "hostfs no-chmod compat mode" 就是同一限制）。旧补丁只兜 rename，真机仍报
   * permission denied。这里把 staging 目录与临时文件的 chmod 失败降级为忽略。
   */
  applyOnce(file, 'hostfs 拒绝 chmod', (source) => swapAll(source, [
    [
      '\t\tawait chmod(stagingDir, 448);',
      [
        '\t\ttry { await chmod(stagingDir, 448); } catch (error) {',
        '\t\t\tconst code = error && error.code;',
        '\t\t\tif (code !== "EACCES" && code !== "EPERM" && code !== "ENOTSUP" && code !== "EOPNOTSUPP") throw error;',
        '\t\t\t/* DSHM 端侧补丁 2026-12-11：hostfs 拒绝 chmod，继续写临时文件。 */',
        '\t\t}',
      ].join('\n'),
    ],
    [
      '\t\tawait handle.chmod(384);',
      [
        '\t\ttry { await handle.chmod(384); } catch (error) {',
        '\t\t\tconst code = error && error.code;',
        '\t\t\tif (code !== "EACCES" && code !== "EPERM" && code !== "ENOTSUP" && code !== "EOPNOTSUPP") throw error;',
        '\t\t}',
      ].join('\n'),
    ],
    [
      '\t\tif (mode !== void 0) await handle.chmod(mode);',
      [
        '\t\tif (mode !== void 0) try { await handle.chmod(mode); } catch (error) {',
        '\t\t\tconst code = error && error.code;',
        '\t\t\tif (code !== "EACCES" && code !== "EPERM" && code !== "ENOTSUP" && code !== "EOPNOTSUPP") throw error;',
        '\t\t}',
      ].join('\n'),
    ],
  ]), diag);
}


/**
 * @param {{ coreDir: string, diag: (line: string) => void }} options
 */
function patchCoreRuntimeFixes(options) {
  const coreDir = options && typeof options.coreDir === 'string' ? options.coreDir : '';
  const diag = options && typeof options.diag === 'function' ? options.diag : () => {};
  if (!coreDir) return;
  patchFsLocal(coreDir, diag);
}

module.exports = { patchCoreRuntimeFixes };
