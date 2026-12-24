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
 * ③ dsh-sandbox-local：手机/平板没有 bubblewrap/Landlock；真正的隔离由 dshm-vm-bash 的
 *    UML guest hostfs（仅挂授权工作区）承担。默认权限「工作区内修改」若走外层
 *    sandbox.prepare 会直接报 "no sandbox backend is usable"，bash / python / 工具链全部不可用。
 *    这里仅对 phone/tablet 的 workspace-write 返回透传 argv，让 dsh-bash-sandbox 继续调用
 *    ctx.subprocess.spawn（被 dshm-vm-bash 改派 UML）；PC 仍走原生 bwrap/landlock。
 */
function patchSandboxLocal(coreDir, diag) {
  const file = path.join(coreDir, 'node_modules', '@deepseek-ai', 'dsh-sandbox-local', 'lib', 'index.js');
  try {
    if (!fs.existsSync(file)) return;
    const source = fs.readFileSync(file, 'utf8');
    const anchor = '\tasync confine(argv, policy, signal) {\n\t\tsignal?.throwIfAborted();\n';
    if (!source.includes(anchor)) { diag('[patch] 锚点未命中，保持原样：' + file); return; }
    const newCount = source.split('DSHM 端侧补丁 2026-12-20（desktop 2026-12-22）').length - 1;
    if (newCount === 1 && !source.includes('DSHM 端侧补丁 2026-12-20：')) return;
    /* 旧版补丁每启动会重复注入（marker 与实际注释不一致）；这里先剥掉历史块再写单份。 */
    const stale = /\t\t\/\* DSHM 端侧补丁 2026-12-20(?:：|（desktop 2026-12-22）：)[\s\S]*?\n\t\t\}\n/g;
    let cleaned = source.replace(stale, '\n');
    const block = [
      '\t\t/* DSHM 端侧补丁 2026-12-20（desktop 2026-12-22）：手机/平板由 UML guest hostfs 做工作区隔离，',
      '\t\t * workspace-write 透传给 dshm-vm-bash；PC/2in1 的 HarmonyOS 沙箱无 bwrap/landlock，',
      '\t\t * workspace-write 透传并由应用沙箱兜底（enforcement 如实标 none，不虚报 full）。 */',
      '\t\tif (policy && policy.mode === "workspace-write") {',
      '\t\t\tconst form = String(process.env.DSHM_DEVICE_FORM || "").trim().toLowerCase();',
      '\t\t\tif (["phone", "tablet"].includes(form) && String(process.env.DSHM_NATIVE_TERMINAL_ONLY || "") !== "1") {',
      '\t\t\t\treturn Promise.resolve({ argv, enforcement: "full", denialSignatures: [], runnerFailureRules: [] });',
      '\t\t\t}',
      '\t\t\tif (form === "desktop" && String(process.env.DSHM_PLATFORM || "").trim().toLowerCase() === "ohos") {',
      '\t\t\t\treturn Promise.resolve({ argv, enforcement: "none", denialSignatures: [], runnerFailureRules: [] });',
      '\t\t\t}',
      '\t\t}',
      '',
    ].join('\n');
    const next = cleaned.replace(anchor, anchor + block);
    if (next !== source) {
      const tmp = file + '.dshm-runtime.tmp';
      fs.writeFileSync(tmp, next);
      fs.renameSync(tmp, file);
      diag('[patch] 已应用：' + file);
    }
  } catch (e) {
    diag('[patch] 运行时补丁失败（忽略）：' + file + ' ' + String(e).slice(0, 160));
  }
}

/**
 * ④ 电脑控制工具注册门禁：双形态平板 PC 模式 deviceForm 可能仍是 tablet，但已由
 *    EntryAbility 发布 DSHM_PC_MODE=1。允许 (desktop || pcMode) + entry 安装包注册 computer_*。
 */
function patchCuaToolsGate(coreDir, diag) {
  const file = path.join(coreDir, 'node_modules', '@deepseek-ai', 'dshm-computer-control-tools', 'lib', 'index.js');
  applyOnce(file, 'DSHM 端侧补丁 2026-12-20：双形态平板 PC 模式也允许 entry 包注册 CUA 工具', (source) => swapAll(source, [[
    '  const entryModule = String(env.DSHM_ENTRY_MODULE || \'\').trim().toLowerCase();\n  return form === \'desktop\' && entryModule === \'entry\';',
    [
      '  const entryModule = String(env.DSHM_ENTRY_MODULE || \'\').trim().toLowerCase();',
      '  const pcMode = String(env.DSHM_PC_MODE || \'\').trim() === \'1\';',
      '  /* DSHM 端侧补丁 2026-12-20：双形态平板 PC 模式也允许 entry 包注册 CUA 工具。 */',
      '  return (form === \'desktop\' || pcMode) && entryModule === \'entry\';',
    ].join('\n'),
  ]]), diag);
}

/**
 * ⑤ 右坞 openTabIn：主栏合成会话在混合壳里没有挂 rightbar.session 槽位，
 *    控制器的 adopted 表缺少其 store，openTabIn 静默 no-op。这里给控制器挂上
 *    store 工厂；openTabIn 发现目标会话无 actions 时惰性 create（其 create 钩子
 *    会同步 adopt），随后正常 placeTab。
 */
function patchSidebarRightLazyAdopt(coreDir, diag) {
  const file = path.join(coreDir, 'node_modules', '@deepseek-ai', 'dsh-client-ui-sidebar-right', 'lib', 'client.js');
  applyOnce(file, 'DSHM 右坞合成会话惰性采纳补丁', (source) => {
    const a = 'openTabIn(sessionId,kind,options={}){const actions=this.actionsFor(sessionId);if(actions!==void 0)this.placeTab(sessionId,actions,kind,options)}';
    const b = 'openTabIn(sessionId,kind,options={}){let actions=this.actionsFor(sessionId);if(actions===void 0&&this.fallbackStore!==void 0){try{this.fallbackStore.create(sessionId)}catch(error){console.error(`DSHM sidebarRight lazy adopt failed`,error)}actions=this.actionsFor(sessionId)}if(actions!==void 0){this.placeTab(sessionId,actions,kind,options);return true}return false}';
    const c = 'const store={...handle,create:scopeKey=>{';
    const d = 'const store={...handle,create:scopeKey=>{';
    if (source.split(a).length - 1 !== 1 || source.split(c).length - 1 !== 1) return source;
    let out = source.replace(a, () => b);
    out = out.replace(c, () => 'controller.fallbackStore=undefined;' + d + '');
    const marker = 'const injected={syncPresentation(';
    if (out.split(marker).length - 1 !== 1) return out;
    out = out.replace(marker, () => 'controller.fallbackStore=store;' + marker);
    return out;
  }, diag);
}

/**
 * ⑥ 手机端 Office 技能文案对齐：手机 jitless 无 WebAssembly，document_render/convert/recalculate
 *    不可用；上游 office 技能却声明可用，模型会误调后失败。按设备形态裁剪说明，PC/平板不动。
 */
function patchOfficeSkillForPhone(coreDir, diag) {
  if (String(process.env.DSHM_DEVICE_FORM || '').trim().toLowerCase() !== 'phone') return;
  const file = path.join(coreDir, 'node_modules', '@deepseek-ai', 'dsh-skill-office', 'assets', 'office', 'SKILL.md');
  applyOnce(file, 'DSHM 手机端 Office 能力裁剪', (source) => {
    if (!source.includes('document_render')) return source;
    const lines = source.split('\n').filter((line) => !line.startsWith('`document_render`, `document_convert`, and `document_recalculate` become available'));
    const mapped = lines.map((line) => {
      if (line.startsWith('description:')) {
        return 'description: Create, read, edit, and validate Word, PowerPoint, and Excel files with Python libraries. On this phone build document_render, document_convert, and document_recalculate are unavailable (no WebAssembly); use system preview for viewing.';
      }
      if (line.includes('document_render') && line.includes('document_convert')) {
        return '本机为手机端（无 WebAssembly）：document_render、document_convert、document_recalculate 不可用，不要调用；请用 python 工具与系统预览完成查看、生成与编辑。';
      }
      return line.replace('use `document_recalculate` when results must show.', 'on this phone build document_recalculate is unavailable.');
    });
    return mapped.join('\n') + '\n\n<!-- DSHM 手机端 Office 能力裁剪 -->\n';
  }, diag);
}

/**
 * ⑦ 同名 bundle 解析回退：上游 `resolveBundleDir` 锚点核心包优先于 profile。核心内置的
 *    `@deepseek-ai/dsh-client-ui-action-cards` 只声明 `dsh.client`（web-app 内置 client 行），
 *    没有 `dsh.bundle`；本地同名 alpha 组合包在 profile 声明了 `dsh.bundle.patch`。上游仍先
 *    读到核心纯客户端行 ⇒ `bundleManifest` 为空 ⇒ 安装报 `not-bundle`，启动加载也会跳过该层。
 *    这里放宽解析：锚点/profile 副本任一声明 `dsh.bundle` 即返回该副本；都没声明时退回首个
 *    存在目录（与上游行为一致）。核心自带 bundle 仍优先于 profile（安装优先契约不变）。
 */
function patchBundleProfileFallback(coreDir, diag) {
  const file = path.join(coreDir, 'node_modules', '@deepseek-ai', 'dsh-app-boot', 'lib', 'index.js');
  applyOnce(file, 'DSHM 同名 bundle profile 回退补丁', (source) => swapAll(source, [[
    'function resolveBundleDir(binName, packageName, installAnchor, profileDir) {\n' +
      '\tfor (const anchor of [installAnchor, join(profileDir, "package.json")]) {\n' +
      '\t\tconst dir = packageDirFromAnchor(anchor, packageName);\n' +
      '\t\tif (dir !== void 0) return dir;\n' +
      '\t}\n' +
      '\tthrow new Error(`${binName}: cannot resolve profile bundle ${JSON.stringify(packageName)} from the dsh installation or ${profileDir}; run \'dsh plugin --profile ${basename(profileDir)} install\' if its dependency is not installed`);\n' +
      '}',
    'function resolveBundleDir(binName, packageName, installAnchor, profileDir) {\n' +
      '\tlet dshmFallback;\n' +
      '\tfor (const anchor of [installAnchor, join(profileDir, "package.json")]) {\n' +
      '\t\tconst dir = packageDirFromAnchor(anchor, packageName);\n' +
      '\t\tif (dir === void 0) continue;\n' +
      '\t\tif (dshmFallback === void 0) dshmFallback = dir;\n' +
      '\t\t/* DSHM 同名 bundle profile 回退补丁 2026-12-22：锚点核心包未声明 dsh.bundle（内置 web\n' +
      '\t\t * client 行）而 profile 同名副本声明了 bundle 时回退到 profile 副本；核心自带 bundle\n' +
      '\t\t * 仍优先于 profile（安装优先契约不变）。 */\n' +
      '\t\tconst dshmManifest = readProfileManifest(binName, dir);\n' +
      '\t\tif (dshmManifest?.dsh?.bundle !== void 0) return dir;\n' +
      '\t}\n' +
      '\tif (dshmFallback !== void 0) return dshmFallback;\n' +
      '\tthrow new Error(`${binName}: cannot resolve profile bundle ${JSON.stringify(packageName)} from the dsh installation or ${profileDir}; run \'dsh plugin --profile ${basename(profileDir)} install\' if its dependency is not installed`);\n' +
      '}',
  ]]), diag);
}

/**
 * @param {{ coreDir: string, diag: (line: string) => void }} options
 */
function patchCoreRuntimeFixes(options) {
  const coreDir = options && typeof options.coreDir === 'string' ? options.coreDir : '';
  const diag = options && typeof options.diag === 'function' ? options.diag : () => {};
  if (!coreDir) return;
  patchFsLocal(coreDir, diag);
  patchSandboxLocal(coreDir, diag);
  patchCuaToolsGate(coreDir, diag);
  patchSidebarRightLazyAdopt(coreDir, diag);
  patchBundleProfileFallback(coreDir, diag);
  patchOfficeSkillForPhone(coreDir, diag);
}

module.exports = { patchCoreRuntimeFixes };

