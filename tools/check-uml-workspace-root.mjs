#!/usr/bin/env node
/**
 * r71 门禁：UML hostfs 授权根来自用户所选目录的系统授权，不是 DSHM_PUBLIC_DOWNLOAD 固定值。
 *
 * 钉六件（缺一件就是"UML 白启动/根外回退 QEMU"的回归）：
 *  1. Platform 在 persist/check 查证通过后落 DSHM_UML_ROOT_FILE 状态文件；
 *  2. platform Index 导出 setUmlWorkspaceRoot，WebApp / FilePicker 兜底会清根；
 *  3. NodeRuntime → buildHostEnv 在 spawn 前把状态文件路径交给 Host；
 *  4. uml-exec.cjs 优先用户所选根、拒绝过宽根、检测切换并停旧会话换新 FD；
 *  5. 两 FD 槽 ABI 未被偷偷扩成 roots 数组；
 *  6. 冷启动对 activate 成功的登记补写 uml-root 文件（r72 真因）；
 *  7. 插件在 env 缺失时回退固定路径，且文件名与平台统一（r72 兜底）；
 *  8. 纯函数用例：非下载路径、冷启动恢复、越界/符号链接、切根、失败回退、固定路径回退。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const problems = [];
const expect = (file, pattern, label, count = 1) => {
  const text = read(file);
  const hits = text.match(pattern);
  const n = hits === null ? 0 : hits.length;
  if (n < count) problems.push(`${file} 缺少 ${label}（命中 ${n} < ${count}）`);
};

const GRANTS = 'platform/src/main/ets/system/FolderGrants.ets';
const INDEX = 'platform/src/main/ets/Index.ets';
const PICKER = 'platform/src/main/ets/system/FilePicker.ets';
const WEBAPP = 'phone/src/main/ets/pages/WebApp.ets';
const RUNTIME = 'hostruntime/src/main/ets/runtime/NodeRuntime.ets';
const PORT = 'hostruntime/src/main/ets/runtime/RuntimePort.ets';
const EXEC = 'hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs';
const WORKER = 'hostcore/plugins/dshm-vm-bash/lib/uml-worker.cjs';

// 1) Platform 状态文件：原子写 + 0600 + 只写 persisted 的用户真实选择。
expect(GRANTS, /const UML_ROOT_FILE: string = 'dshm-uml-root\.json'/, 'UML 根状态文件常量');
expect(GRANTS, /filesDir 私有沙箱：其他应用无法访问/, '状态文件权限由 filesDir 私有沙箱保证（SDK openSync 无三参/无 chmod）');
if (/UML_ROOT_MODE/.test(read(GRANTS))) problems.push('FolderGrants.ets 仍引用已删除的 UML_ROOT_MODE');
expect(GRANTS, /export async function setUmlWorkspaceRoot/, 'setUmlWorkspaceRoot 定义');
expect(GRANTS, /if \(persisted\) \{\s*await setUmlWorkspaceRoot\(context, uri, path\);\s*\}/, '仅 persisted=true 才写根');
// r72：冷启动不能只 activate 不补写，否则首次 check 漏判 ⇒ 根文件永远缺失。
expect(GRANTS, /const activated: boolean\[\] = new Array<boolean>\(list\.length\)\.fill\(false\)/, '冷启动记录每条 activate 结果');
expect(GRANTS, /activated\[index\] = true/, 'activate 成功打标');
expect(GRANTS, /await setUmlWorkspaceRoot\(context, newest\.uri, newest\.path\)/, '冷启动按最新有效登记补写 uml-root');
expect(GRANTS, /r72 冷启动补写 UML 授权根/, '冷启动补写根因注释仍在');
expect(GRANTS, /fileIo\.renameSync\(temp, target\)/, 'tmp+rename 原子替换');
expect(GRANTS, /fileIo\.fsyncSync\(f\.fd\)/, 'rename 前 fsync');
expect(GRANTS, /OpenMode\.TRUNC \| fileIo\.OpenMode\.WRITE_ONLY\);/, '两参数 openSync 创建临时文件（无第三参 mode）');
if (/OpenMode\.TRUNCATE/.test(read(GRANTS))) problems.push('FolderGrants.ets 用了不存在的 OpenMode.TRUNCATE');
expect(GRANTS, /if \(uri\.length === 0\)/, '空 uri（公共下载兜底）拒绝写入');
expect(GRANTS, /export async function clearUmlWorkspaceRootOnConflict/, '冲突清理函数');
if (/await setUmlWorkspaceRoot\(context, '', ''\)/.test(read(PICKER)) || /await setUmlWorkspaceRoot\(ctx, '', ''\)/.test(read(WEBAPP))) {
  problems.push('兜底分支仍无条件清根（会清掉正常授权）');
}
// 2) 导出与兜底按冲突清根。
expect(INDEX, /setUmlWorkspaceRoot/, 'platform 导出 setUmlWorkspaceRoot');
expect(INDEX, /clearUmlWorkspaceRootOnConflict/, 'platform 导出 clearUmlWorkspaceRootOnConflict');
expect(PICKER, /await clearUmlWorkspaceRootOnConflict\(context, realPath\)/, 'FilePicker 兜底按冲突清根');
expect(WEBAPP, /await clearUmlWorkspaceRootOnConflict\(ctx, path\)/, 'WebApp 兜底按冲突清根');
// 3) spawn 前经 env 交给 Host。
expect(PORT, /DSHM_UML_ROOT_FILE=\$\{umlRootFile\}/, 'buildHostEnv 写 DSHM_UML_ROOT_FILE');
expect(RUNTIME, /dshm-uml-root\.json/, 'NodeRuntime 指向同一 filesDir 状态文件');
// buildHostEnv 尾部后来追加了 pcMode 实参；正则与变异锚点都要覆盖这个尾参（锚点滞后）。
const hostEnvArgs = /buildHostEnv\([^;]*this\.compileCacheDir,\s*umlRootFile,\s*entryModule(?:\s*,\s*\w+)*\)/;
expect(RUNTIME, hostEnvArgs, 'NodeRuntime 把状态文件和入口形态按顺序传给 buildHostEnv');
expect(RUNTIME, /this\.compileCacheDir,\s*umlRootFile\b[^)]*buildHostEnv|this\.compileCacheDir,\s*umlRootFile,\s*entryModule,\s*pcMode\)/, 'NodeRuntime 把状态文件传给 buildHostEnv');
if (process.argv.includes('--self-test')) {
  const src = read(RUNTIME);
  const hostEnvCallTail = 'umlRootFile, entryModule, pcMode);';
  for (const args of ['entryModule, pcMode', 'entryModule, umlRootFile, pcMode']) {
    const changed = src.replace(hostEnvCallTail, args + ');');
    if (changed === src || hostEnvArgs.test(changed)) problems.push('未检测出 UML 根路径遗漏或参数错位');
  }
}
// 4) Host 侧授权根与生命周期。
expect(EXEC, /function readUmlRoot/, '读用户所选授权根');
// r72：env 缺失时回退固定路径，文件名与平台 FolderGrants/NodeRuntime 统一。
expect(EXEC, /const UML_ROOT_FILENAME = 'dshm-uml-root\.json'/, '插件回退文件名与平台统一');
expect(EXEC, /env\.DSHM_SANDBOX_HOME/, '插件回退读 DSHM_SANDBOX_HOME');
expect(EXEC, /path\.join\(sandbox, UML_ROOT_FILENAME\)/, '插件回退拼固定路径');
expect(GRANTS, /const UML_ROOT_FILE: string = 'dshm-uml-root\.json'/, '平台文件名未改成建议稿的 uml-root.json');
expect(RUNTIME, /dshm-uml-root\.json/, 'NodeRuntime 注入文件名未变');
expect(EXEC, /const granted = readUmlRoot\(env\);\s*if \(granted && !isForbiddenRoot\(granted\.path\)\) return granted\.path;/, '用户所选根优先');
expect(EXEC, /function isForbiddenRoot/, '过宽根拒绝');
expect(EXEC, /function syncRootChange/, '切换工作区校正');
expect(EXEC, /function waitForCommandsSettled/, '切根前等旧 FD 命令结算');
expect(EXEC, /old\.retiring = true/, '旧会话先退役不再接新命令');
expect(EXEC, /if \(!revoked\) await waitForCommandsSettled\(old, 1000\)/, '切根限时结算，撤权直接关机');
expect(EXEC, /retiringPromise !== null/, '切换中拒绝复用旧会话');
expect(EXEC, /sess\.umlRootId = plan\.id \|\| plan\.root/, '会话记录根身份');
expect(EXEC, /不静默改用下载目录/, '越界回退 QEMU 带原因');
// 5) 不扩 ABI。
expect(WORKER, /share_fds: koffi\.array\('int', 2\)/, '两 FD 槽 ABI');
if (/share_fds:\s*\[[^\]]*,[^\]]*,[^\]]*\]/.test(read(WORKER))) {
  problems.push('uml-worker.cjs 的 share_fds 被扩成三槽以上，违背两 FD 槽约束');
}
if (/roots\s*:\s*string\[\]/.test(read(EXEC))) {
  problems.push('uml-exec.cjs 出现 roots 数组 ABI，r71 未批准扩 ABI');
}

/* 6) 纯函数用例（全部通过真实导出的函数，不 mock） */
const exec = require('../hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'uml-gate-'));
try {
  const file = path.join(base, 'root.json');
  const user = path.join(base, 'Download', 'harness');
  const app = path.join(base, 'Download', 'com.dshm.dshmbeta');
  fs.mkdirSync(user, { recursive: true });
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ uri: 'file://docs/harness', path: user, at: 7 }));
  const env = { DSHM_UML_ROOT_FILE: file, DSHM_PUBLIC_DOWNLOAD: app };
  if (exec.authorizedRoot(env) !== user) problems.push('用户所选非下载路径未被采纳');
  if (exec.resolveUmlRoot(env).source !== 'workspace-grant') problems.push('根来源不是 workspace-grant');
  const live = { state: 'ready', profile: 'hostfs', authorizedRoot: user };
  if (!exec.umlExecutionDecision({ cwd: user }, live).take) problems.push('授权根内 cwd 未走 UML');
  if (exec.umlExecutionDecision({ cwd: app }, live).take) problems.push('根外 cwd 被静默改用下载目录');
  // 同根重选（仅 at 变化）身份不变 ⇒ 不无谓重启。
  fs.writeFileSync(file, JSON.stringify({ uri: 'file://docs/harness', path: user, at: 999 }));
  if (exec.resolveUmlRoot(env).id !== user) problems.push('同根重选身份变化，会无谓重启');
  fs.writeFileSync(file, '{bad-json');
  if (exec.authorizedRoot(env) !== app) problems.push('坏状态文件未回退应用专属目录');
  // r72：env 不注入时，固定路径 <DSHM_SANDBOX_HOME>/dshm-uml-root.json 必须可读。
  const sandbox = path.join(base, 'sandbox');
  fs.mkdirSync(sandbox, { recursive: true });
  const fallbackFile = path.join(sandbox, 'dshm-uml-root.json');
  fs.writeFileSync(fallbackFile, JSON.stringify({ uri: 'file://docs/harness', path: user, at: 8 }));
  const fallbackEnv = { DSHM_SANDBOX_HOME: sandbox, DSHM_PUBLIC_DOWNLOAD: app };
  if (exec.readUmlRoot(fallbackEnv)?.path !== user) problems.push('env 缺失时固定路径回退未读到用户根');
  if (exec.authorizedRoot(fallbackEnv) !== user) problems.push('固定路径回退未压过应用专属目录');
  if (exec.resolveUmlRoot(fallbackEnv).source !== 'workspace-grant') problems.push('固定路径回退来源不是 workspace-grant');
  // r72：兜底只在 env 缺失时启用；env 一旦有值就以它为准，相对路径不悄悄回退。
  if (exec.readUmlRoot({ DSHM_UML_ROOT_FILE: 'relative.json', DSHM_SANDBOX_HOME: sandbox }) !== null) {
    problems.push('env 给了相对路径时不该回退固定路径（env 有值仍以 env 为准）');
  }
  fs.writeFileSync(file, JSON.stringify({ uri: 'file://docs/harness', path: user, at: 10 }));
  if (exec.readUmlRoot({ DSHM_UML_ROOT_FILE: file, DSHM_SANDBOX_HOME: sandbox })?.path !== user) {
    problems.push('env 有绝对路径时未以 env 为准');
  }
  if (exec.readUmlRoot({}) !== null) problems.push('sandbox 为空时不该猜出授权根');
  for (const wide of ['/', path.parse(base).root, path.join(base, 'Download'), path.join(base, 'Downloads')]) {
    if (!exec.isForbiddenRoot(wide)) problems.push(`过宽根未被拒绝：${wide}`);
  }
  // 设备使用 POSIX。Windows 的 path.normalize('/storage') 会换成反斜杠，
  // 因此单独用设备路径语义回放原函数，真实临时目录测试仍执行本机导出。
  const deviceRoot = source => new Function('path', 'return (' + source + ')')(path.posix);
  const checkDeviceRoots = fn => {
    const rejected = ['/', '/storage', '/data', '/sdcard', '/storage/Users', '/storage/Users/currentUser',
      '/storage/Users/currentUser/Download', '/data/work/..', '/STORAGE/', '/storage/Users/currentUser/Downloads/'];
    const allowed = ['/storage/Users/currentUser/Download/com.dshm.dshmbeta', '/data/storage/el2/base/files/workspace'];
    return [...rejected.filter(root => !fn(root)), ...allowed.filter(root => fn(root))];
  };
  const original = exec.isForbiddenRoot.toString();
  const check = process.platform === 'win32' ? deviceRoot(original) : exec.isForbiddenRoot;
  for (const root of checkDeviceRoots(check)) problems.push(`设备授权根判据错误：${root}`);
  if (process.argv.includes('--self-test')) {
    for (const root of ['/storage', '/data', '/sdcard', '/storage/users', '/storage/users/currentuser']) {
      const mutant = original.replace("'" + root + "'", "'/disabled'");
      if (mutant === original || checkDeviceRoots(deviceRoot(mutant)).length === 0) {
        problems.push(`删除设备根限制未判红：${root}`);
      }
    }
  }
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}

console.log('# UML 用户工作区授权根门禁（r71 + r72 兜底/冷启动补写）');
if (problems.length === 0) {
  console.log('PASS 用户所选根 → Host → UML；冷启动补写/env 缺失固定路径回退/切根/越界/两FD槽均钉住。');
  process.exit(0);
}
for (const p of problems) console.error('  FAIL  ' + p);
process.exit(1);
