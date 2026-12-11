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
}

/** ② vm-bash：python acquire / bash spawn / terminal 三处 cwd 收缩。 */
function patchVmBash(coreDir, diag) {
  const file = path.join(coreDir, 'node_modules', '@deepseek-ai', 'dshm-vm-bash', 'lib', 'index.js');
  applyOnce(file, '会话沿用了旧目录', (source) => swapAll(source, [
    [
      [
        '      const plan = umlExecModule.umlStartupDecision();',
        "      if (!plan.enabled || plan.source !== 'workspace-grant' || !umlExecModule.withinRoot(root, plan.root)) {",
        "        throw new Error('Python requires a granted UML workspace');",
        '      }',
      ].join('\n'),
      [
        '      const plan = umlExecModule.umlStartupDecision();',
        '      /* 2026-12-09：会话沿用旧工作区目录时 cwd 在授权根外，收缩到授权根执行（只收不扩）。 */',
        "      if (plan.enabled && plan.source === 'workspace-grant' && !umlExecModule.withinRoot(root, plan.root)) {",
        "        log('python cwd 不在授权根内（会话沿用了旧目录），改在授权根执行');",
        '        root = plan.root;',
        '      }',
        "      if (!plan.enabled || plan.source !== 'workspace-grant' || !umlExecModule.withinRoot(root, plan.root)) {",
        "        throw new Error('Python requires a granted UML workspace');",
        '      }',
      ].join('\n'),
    ],
    [
      [
        '    if (execStartup.enabled && !execStartup.diagnostic && execStartup.root',
        '        && !umlExecModule.withinRoot(spec.cwd, execStartup.root)',
        '        && umlExecModule.withinRoot(execStartup.root, spec.cwd)) {',
        "      log(`bash cwd=${spec.cwd || '(空)'} 是授权根 ${execStartup.root} 的祖先，收缩到授权根`);",
        '      execSpec = { ...spec, cwd: execStartup.root };',
        '    }',
      ].join('\n'),
      [
        '    if (execStartup.enabled && !execStartup.diagnostic && execStartup.root',
        '        && !umlExecModule.withinRoot(spec.cwd, execStartup.root)) {',
        '      /* 2026-12-09：此前只处理"cwd 是授权根祖先"；会话沿用旧目录时双向都不包含，',
        '       * 直接报"cwd 不在授权工作区"导致 bash 整体不可用 —— 一并收缩到授权根。 */',
        '      log(umlExecModule.withinRoot(execStartup.root, spec.cwd)',
        "        ? ('bash cwd=' + spec.cwd + ' 是授权根 ' + execStartup.root + ' 的祖先，收缩到授权根')",
        "        : ('bash cwd=' + spec.cwd + ' 不在授权根 ' + execStartup.root + ' 内（会话沿用了旧目录），改在授权根执行'));",
        '      execSpec = { ...spec, cwd: execStartup.root };',
        '    }',
      ].join('\n'),
    ],
    [
      [
        '        if (startupGate.enabled && !startupGate.diagnostic && startupGate.root',
        '            && !umlExecModule.withinRoot(spec?.cwd, startupGate.root)',
        '            && umlExecModule.withinRoot(startupGate.root, spec?.cwd)) {',
        "          log(`终端 cwd=${spec?.cwd || '(空)'} 是授权根 ${startupGate.root} 的祖先，收缩到授权根`);",
        '          terminalSpec = { ...spec, cwd: startupGate.root };',
        '        }',
      ].join('\n'),
      [
        '        if (startupGate.enabled && !startupGate.diagnostic && startupGate.root',
        '            && !umlExecModule.withinRoot(spec?.cwd, startupGate.root)) {',
        '          /* 2026-12-09：同 bash —— 会话沿用旧目录时也收缩到授权根。 */',
        '          log(umlExecModule.withinRoot(startupGate.root, spec?.cwd)',
        "            ? ('终端 cwd=' + spec?.cwd + ' 是授权根 ' + startupGate.root + ' 的祖先，收缩到授权根')",
        "            : ('终端 cwd=' + spec?.cwd + ' 不在授权根 ' + startupGate.root + ' 内（会话沿用了旧目录），改在授权根执行'));",
        '          terminalSpec = { ...spec, cwd: startupGate.root };',
        '        }',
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
  patchVmBash(coreDir, diag);
}

module.exports = { patchCoreRuntimeFixes };
