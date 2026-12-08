/**
 * r71：UML hostfs 用户所选工作区授权根（非下载目录 / 冷启动恢复 / 切换 / 拒绝 / 在途取消）。
 * 运行：node --test hostcore/plugins/dshm-vm-bash/test/uml-workspace-root.test.cjs
 *
 * 这些测试只用纯逻辑与假后端，不碰真实 koffi/worker、不装包、不联网。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const {
  authorizedRoot, resolveUmlRoot, readUmlRoot, isForbiddenRoot,
  withinRoot, umlExecutionDecision, openAuthorizedRoot,
} = require('../lib/uml-exec.cjs');

function tmpBase(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'uml-wsroot-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
}

function writeRoot(file, p, at = 1, uri = 'file://docs/userdir') {
  fs.writeFileSync(file, JSON.stringify({ uri, path: p, at }));
}

/** 等退役会话真正下线（stopUmlExecution 结算完），避免测试读到中间态。 */
async function waitForNull(execution, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (execution.getUmlSession() !== null && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }
  return execution.getUmlSession() === null;
}

test('r71-1 用户选非下载路径：状态文件优先于 DSHM_PUBLIC_DOWNLOAD，cwd 走 UML', () => {
  const base = tmpBase(test);
  const file = path.join(base, 'root.json');
  const userDir = path.join(base, 'Download', 'harness');
  const appDir = path.join(base, 'Download', 'com.dshm.dshmbeta');
  fs.mkdirSync(userDir, { recursive: true });
  fs.mkdirSync(appDir, { recursive: true });
  writeRoot(file, userDir);
  const env = { DSHM_UML_ROOT_FILE: file, DSHM_PUBLIC_DOWNLOAD: appDir };
  assert.equal(authorizedRoot(env), userDir, '用户所选目录必须压过应用专属下载目录');
  const plan = resolveUmlRoot(env);
  assert.equal(plan.source, 'workspace-grant');
  assert.equal(plan.root, userDir);
  const live = { state: 'ready', profile: 'hostfs', authorizedRoot: userDir };
  assert.equal(umlExecutionDecision({ cwd: userDir }, live).take, true);
  assert.equal(umlExecutionDecision({ cwd: path.join(userDir, 'sub') }, live).take, true);
});

test('r71-2 冷启动恢复：授权根从落盘状态文件读回（URI+path+at），坏文件不猜', () => {
  const base = tmpBase(test);
  const file = path.join(base, 'root.json');
  const userDir = path.join(base, 'docs', '工作区');
  fs.mkdirSync(userDir, { recursive: true });
  writeRoot(file, userDir, 1700000000000, 'file://docs/workspace');
  const restored = readUmlRoot({ DSHM_UML_ROOT_FILE: file });
  assert.deepEqual(restored, { path: userDir, uri: 'file://docs/workspace', at: 1700000000000 });
  assert.equal(authorizedRoot({ DSHM_UML_ROOT_FILE: file, DSHM_PUBLIC_DOWNLOAD: path.join(base, 'download') }), userDir);
  // 文件损坏 / 缺字段 / 不存在一律返回 null；不拿任意字符串当授权根。
  fs.writeFileSync(file, '{ not json');
  assert.equal(readUmlRoot({ DSHM_UML_ROOT_FILE: file }), null);
  fs.writeFileSync(file, JSON.stringify({ uri: 'x', at: 1 }));
  assert.equal(readUmlRoot({ DSHM_UML_ROOT_FILE: file }), null);
  assert.equal(readUmlRoot({ DSHM_UML_ROOT_FILE: path.join(base, 'missing.json') }), null);
  assert.equal(readUmlRoot({ DSHM_UML_ROOT_FILE: 'relative.json' }), null);
});

test('r72-1 env 缺失时回退固定路径 <DSHM_SANDBOX_HOME>/dshm-uml-root.json（与平台统一文件名）', () => {
  const base = tmpBase(test);
  const sandbox = path.join(base, 'sandbox');
  fs.mkdirSync(sandbox, { recursive: true });
  const userDir = path.join(base, 'Download', 'harness');
  fs.mkdirSync(userDir, { recursive: true });
  // 平台只会落这个文件；env 没注入也能读到。文件名必须是 dshm-uml-root.json。
  const fallbackFile = path.join(sandbox, 'dshm-uml-root.json');
  writeRoot(fallbackFile, userDir, 1700000000001, 'file://docs/harness');
  const env = { DSHM_SANDBOX_HOME: sandbox, DSHM_PUBLIC_DOWNLOAD: path.join(base, 'Download', 'com.dshm.dshmbeta') };
  assert.deepEqual(readUmlRoot(env), { path: userDir, uri: 'file://docs/harness', at: 1700000000001 });
  assert.equal(authorizedRoot(env), userDir, '固定路径回退必须压过应用专属下载目录');
  const plan = resolveUmlRoot(env);
  assert.equal(plan.source, 'workspace-grant');
  assert.equal(plan.root, userDir);
  // 别的文件名不是约定落点：r72 建议稿里的 uml-root.json 不算。
  fs.writeFileSync(path.join(sandbox, 'uml-root.json'), JSON.stringify({ uri: 'x', path: userDir, at: 1 }));
  fs.renameSync(fallbackFile, path.join(sandbox, 'other.json'));
  assert.equal(readUmlRoot(env), null, '未使用约定文件名的文件不得被当成授权根');
});

test('r72-2 env 一旦有值就以 env 为准；仅 env 缺失才回退；sandbox 非法不猜根', () => {
  const base = tmpBase(test);
  const sandbox = path.join(base, 'sandbox');
  fs.mkdirSync(sandbox, { recursive: true });
  const explicitFile = path.join(base, 'explicit.json');
  const fallbackFile = path.join(sandbox, 'dshm-uml-root.json');
  const dirA = path.join(base, 'a');
  const dirB = path.join(base, 'b');
  fs.mkdirSync(dirA); fs.mkdirSync(dirB);
  writeRoot(explicitFile, dirA, 1);
  writeRoot(fallbackFile, dirB, 2);
  // env 有值（绝对路径）⇒ 以它为准，压过固定路径。
  assert.deepEqual(readUmlRoot({ DSHM_UML_ROOT_FILE: explicitFile, DSHM_SANDBOX_HOME: sandbox }),
    { path: dirA, uri: 'file://docs/userdir', at: 1 });
  // env 缺失（空串）⇒ 才回退固定路径。
  assert.deepEqual(readUmlRoot({ DSHM_SANDBOX_HOME: sandbox }),
    { path: dirB, uri: 'file://docs/userdir', at: 2 });
  // env 一旦有值就以它为准；相对路径是错误配置 ⇒ 拒绝，不悄悄回退固定路径。
  assert.equal(readUmlRoot({ DSHM_UML_ROOT_FILE: 'relative.json', DSHM_SANDBOX_HOME: sandbox }), null);
  // sandbox 缺失 / 为空 / 相对路径 ⇒ 一律 null，不猜。
  assert.equal(readUmlRoot({}), null);
  assert.equal(readUmlRoot({ DSHM_SANDBOX_HOME: '' }), null);
  assert.equal(readUmlRoot({ DSHM_SANDBOX_HOME: 'relative-sandbox' }), null);
});

test('r71-3 失败授权：无状态文件/无 path ⇒ 回退应用专属目录，失败越界回退 QEMU 带原因', () => {
  const base = tmpBase(test);
  const file = path.join(base, 'root.json');
  const appDir = path.join(base, 'Download', 'com.dshm.dshmbeta');
  fs.mkdirSync(appDir, { recursive: true });
  // 状态文件不存在：只能用应用专属目录（不是整个 Download）。
  assert.equal(authorizedRoot({ DSHM_UML_ROOT_FILE: file, DSHM_PUBLIC_DOWNLOAD: appDir }), appDir);
  // 用户在别处、cwd 落回下载目录：不得静默拿下载目录冒充用户所选根。
  const userDir = path.join(base, 'elsewhere');
  fs.mkdirSync(userDir, { recursive: true });
  writeRoot(file, userDir);
  const live = { state: 'ready', profile: 'hostfs', authorizedRoot: userDir };
  const decision = umlExecutionDecision({ cwd: appDir }, live);
  assert.equal(decision.take, false);
  assert.match(decision.reason, /不静默改用下载目录/);
  assert.equal(withinRoot(appDir, userDir), false);
});

test('r71-4 越界与过宽根：/、/storage、/data、公共 Download 根一律拒绝', () => {
  const base = tmpBase(test);
  const appDir = path.join(base, 'app');
  for (const root of ['/', '/storage', '/data', '/sdcard', '/storage/Users', '/storage/Users/currentUser',
    path.join(base, 'Download'), path.join(base, 'downloads')]) {
    assert.equal(isForbiddenRoot(root), true, root);
    const file = path.join(base, 'wide.json');
    writeRoot(file, root);
    // 过宽根被拒 ⇒ 不挂它，只回退应用专属目录（绝不扩大到整个存储）。
    assert.equal(authorizedRoot({ DSHM_UML_ROOT_FILE: file, DSHM_PUBLIC_DOWNLOAD: appDir }), appDir, root);
  }
  assert.equal(authorizedRoot({ DSHM_UML_ROOT_FILE: path.join(base, 'wide.json'), DSHM_PUBLIC_DOWNLOAD: '/' }), '');
  assert.equal(isForbiddenRoot(path.join(base, 'Download', 'harness')), false);
  assert.equal(isForbiddenRoot(path.join(base, 'workspace')), false);
});

test('r71-5 符号链接越界：状态文件根为链接/父级链接时逐级 O_NOFOLLOW 拒绝', () => {
  const base = tmpBase(test);
  const real = path.join(base, 'real');
  fs.mkdirSync(real, { recursive: true });
  const link = path.join(base, 'linked');
  fs.symlinkSync(real, link);
  const fd = openAuthorizedRoot(real);
  try { assert.equal(fs.fstatSync(fd).ino, fs.statSync(real).ino); }
  finally { fs.closeSync(fd); }
  assert.throws(() => openAuthorizedRoot(link), /符号链接/);
  const parentLink = path.join(base, 'parent-link');
  fs.symlinkSync(base, parentLink);
  assert.throws(() => openAuthorizedRoot(path.join(parentLink, 'real')), /符号链接/);
  // 决策层也不能仅凭字符串前缀放行链接路径。
  const live = { state: 'ready', profile: 'hostfs', authorizedRoot: real };
  assert.equal(umlExecutionDecision({ cwd: link }, live).take, false);
});

/** 用假后端加载隔离的 uml-exec 模块（模块级 session/readyPromise 互不干扰）。 */
function loadIsolated(t) {
  const filename = require.resolve('../lib/uml-exec.cjs');
  const localRequire = createRequire(filename);
  const fsProxy = new Proxy(fs, {
    get(target, key) { return key === 'mkdirSync' ? () => {} : target[key]; },
  });
  const data = new Set();
  const exits = new Set();
  const be = {
    stopped: 0,
    onData(cb) { data.add(cb); return () => data.delete(cb); },
    onExit(cb) { exits.add(cb); return () => exits.delete(cb); },
    emit(text) { for (const cb of [...data]) cb(text); },
    async start() { setImmediate(() => be.emit('UML_SHELL_READY\n')); return { consoleFd: 7 }; },
    enterProtocol() {},
    write(wire) { setImmediate(() => be.emit('__DSHM_READY_ECHO__\n')); },
    async stop() { be.stopped++; },
  };
  const isolated = { exports: {} };
  const load = vm.runInThisContext(`(function(require, module, exports) {\n${fs.readFileSync(filename, 'utf8')}\n})`, { filename });
  load((id) => {
    if (id === './uml-backend.cjs') return { createUmlBackend: () => be };
    if (id === 'node:fs') return fsProxy;
    return localRequire(id);
  }, isolated, isolated.exports);
  const execution = isolated.exports;
  const prevMode = process.env.DSHM_UML_EXEC;
  const prevFile = process.env.DSHM_UML_ROOT_FILE;
  t.after(async () => {
    await execution.stopUmlExecution();
    if (prevMode === undefined) delete process.env.DSHM_UML_EXEC; else process.env.DSHM_UML_EXEC = prevMode;
    if (prevFile === undefined) delete process.env.DSHM_UML_ROOT_FILE; else process.env.DSHM_UML_ROOT_FILE = prevFile;
  });
  return { execution, be };
}

test('r71-6 切换工作区：停掉持旧 FD 的会话，根身份变化后不复用，下条命令用新根', async (t) => {
  const base = tmpBase(test);
  const file = path.join(base, 'root.json');
  const dirA = path.join(base, 'a');
  const dirB = path.join(base, 'b');
  fs.mkdirSync(dirA); fs.mkdirSync(dirB);
  writeRoot(file, dirA, 1);
  const { execution, be } = loadIsolated(t);
  process.env.DSHM_UML_EXEC = 'diagnostic';
  process.env.DSHM_UML_ROOT_FILE = file;
  const started = await execution.startUmlExecution();
  const live = started.session;
  // 诊断模式不设根身份；手动钉成 A，模拟已用 A 根就绪的 hostfs 会话。
  live.umlRootId = dirA;
  assert.equal(execution.getUmlSession(), live);
  assert.equal(execution.syncRootChange(), false);
  // 用户改选 B：状态文件更新 ⇒ 旧会话（持 A 的 FD）退役，等结算后停后端。
  writeRoot(file, dirB, 2);
  assert.equal(execution.syncRootChange(), true);
  assert.equal(live.retiring, true, '旧会话先标退役，不再接新命令');
  assert.equal(await waitForNull(execution), true, '旧会话应在在途结算后被停止');
  const decision = execution.umlExecutionDecision({ cwd: dirB });
  assert.equal(decision.take, false);
  assert.match(decision.reason, /工作区|UML 会话未就绪/);
  await execution.stopUmlExecution();
  assert.equal(be.stopped >= 1, true, '旧后端应已停止以释放旧 FD');
});

test('r71-7 在途取消/关闭：切根等旧 FD 命令结算后才停后端，释放前不读半路径', async (t) => {
  const base = tmpBase(test);
  const file = path.join(base, 'root.json');
  const dirA = path.join(base, 'a');
  fs.mkdirSync(dirA);
  writeRoot(file, dirA, 1);
  const { execution, be } = loadIsolated(t);
  process.env.DSHM_UML_EXEC = 'diagnostic';
  process.env.DSHM_UML_ROOT_FILE = file;
  const started = await execution.startUmlExecution();
  const live = started.session;
  live.umlRootId = dirA;
  assert.equal(live.state, 'ready');
  // 模拟旧 FD 命令在途：会话 busy ⇒ 退役流程必须等它结算，不能立刻 stop/释放 FD。
  live.state = 'busy';
  writeRoot(file, path.join(base, 'b'), 2);
  assert.equal(execution.syncRootChange(), true);
  assert.equal(live.retiring, true);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(be.stopped, 0, '旧命令仍在途时不得停后端/释放旧 FD');
  assert.equal(execution.umlExecutionDecision({ cwd: dirA }).take, false, '退役会话不接新命令');
  live.state = 'ready'; // 旧命令结算
  assert.equal(await waitForNull(execution), true);
  await execution.stopUmlExecution();
  assert.equal(be.stopped >= 1, true, '结算后旧后端才停止并释放旧目录 FD');
});

test('r71-8 同根重选（仅 at 变化）不无谓重启，正常授权保留', async (t) => {
  const base = tmpBase(test);
  const file = path.join(base, 'root.json');
  const dirA = path.join(base, 'a');
  fs.mkdirSync(dirA);
  writeRoot(file, dirA, 1);
  const { execution, be } = loadIsolated(t);
  process.env.DSHM_UML_EXEC = 'diagnostic';
  process.env.DSHM_UML_ROOT_FILE = file;
  const started = await execution.startUmlExecution();
  const live = started.session;
  live.umlRootId = dirA;
  writeRoot(file, dirA, 999999); // 同一路径重新选一次，时间戳变化
  assert.equal(execution.syncRootChange(), false, '同根不得触发重启');
  assert.equal(execution.getUmlSession(), live);
  assert.notEqual(live.retiring, true);
  assert.equal(be.stopped, 0);
});

test('r71-9 waitForCommandsSettled：busy 等待结算、超时强制推进', async () => {
  const { waitForCommandsSettled } = require('../lib/uml-exec.cjs');
  const sess = { state: 'busy', queue: [] };
  let settled = false;
  const waiting = waitForCommandsSettled(sess, 2000).then(() => { settled = true; });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(settled, false, 'busy 期间不得提前结束（否则会提前释放 FD）');
  sess.state = 'ready';
  await waiting;
  assert.equal(settled, true);
  const stuck = { state: 'busy', queue: [{}, {}] };
  const began = Date.now();
  await waitForCommandsSettled(stuck, 60);
  assert.ok(Date.now() - began >= 50, '超时后必须返回，不能无限等待');
});
