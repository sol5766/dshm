// 内存对端。只替换套接字和密钥读取，测试真实的 HDC 分帧、调度与布局解析。
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { createDeviceFast } from '../hostcore/app/dshm-device-fast.cjs';

const source = readFileSync(new URL('../hostcore/app/dshm-device-control.cjs', import.meta.url), 'utf8');
const require = createRequire(new URL('../hostcore/app/dshm-device-control.cjs', import.meta.url));
const sandbox = {
  module: { exports: {} }, AbortController, Buffer, clearTimeout, setTimeout,
  require(name) {
    if (name === 'node:net') return { connect: (_, ready) => new Peer(ready) };
    if (name === 'node:fs') return {
      readFileSync: file => 'BEGIN ' + (file.endsWith('public.pem') ? 'PUBLIC' : 'PRIVATE') + ' KEY',
    };
    return require(name);
  },
};
const wire = runInNewContext(source + '\n;({ makeFrame, decodeProtect, encodeHandshake, tlv, createDeviceScreen })', sandbox);
const hdc = sandbox.module.exports;
const commands = [];
{
  // 只替换已保存的本地配置和设备执行端，覆盖真实 HTTP 入口的认证与请求体解析。
  const calls = [], handlers = new Map();
  const local = { ...sandbox, module: { exports: {} }, require(name) {
    if (name === 'node:fs') return {
      readFileSync: file => file.endsWith('host-ready.json') ? '{"token":"mock-local"}' : '5010',
    };
    if (name === './dshm-device-fast.cjs') return { createDeviceFast: () => ({
      async run(port, body, _opts, _response, ordinary) {
        calls.push({ port, body });
        if (body.action === 'apps') return ordinary({ session: { async exec(_, command) {
          assert.equal(command, 'bm dump -a -l');
          return { ok: true, output: JSON.stringify([{ label: '联文件', bundleName: 'test.files' }]) };
        } } });
        return { ok: true };
      },
    }) };
    return sandbox.require(name);
  } };
  runInNewContext(source, local);
  local.module.exports.registerDeviceControl({
    webServer: { register(route) { handlers.set(route.path, route.handler); } },
  }, { home: 'mock' });
  async function post(parts, token = 'mock-local') {
    const req = Object.assign(Readable.from(parts), {
      method: 'POST', socket: { remoteAddress: '127.0.0.1' },
      headers: { host: '127.0.0.1:3100', 'content-type': 'application/json', 'x-dshm-token': token },
    });
    const reply = {};
    await handlers.get('/dshm-device-control/tool')(req, {
      writeHead(code) { reply.status = code; }, end(text) { reply.body = JSON.parse(text); },
    });
    return reply;
  }
  const points = Array.from({ length: 3200 }, (_, i) => [i % 800, i % 600]);
  const plan = { action: 'actions', frameId: 'frame', origin: { sessionId: 'test', callId: '1' },
    actions: [{ action: 'stroke', points }, { action: 'type', text: '样本🙂' }] };
  const bytes = Buffer.from(JSON.stringify(plan));
  assert.ok(bytes.length > 16384);
  const split = bytes.indexOf('样') + 1;
  const parts = [bytes.subarray(0, split), bytes.subarray(split)];
  assert.equal((await post(parts, 'wrong')).status, 401);
  assert.equal((await post(parts)).status, 200);
  assert.equal(calls[0].port, 5010);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body)), plan);
  const padding = Buffer.alloc(1024 * 1024 - bytes.length, 32);
  assert.equal((await post([...parts, padding])).status, 200);
  const over = await post([...parts, padding, Buffer.from(' ')]);
  assert.equal(over.status, 413);
  assert.equal(over.body.code, 'request_too_large');
  assert.equal(over.body.action_sent, false);
  assert.equal(calls.length, 2, '认证失败或超限不派发');
  const list = await post([JSON.stringify({ action: 'apps' })]);
  assert.equal(list.status, 200);
  assert.equal(list.body.output, '"联文件"');
  const search = await post([JSON.stringify({ action: 'apps', query: '连文件' })]);
  assert.equal(search.status, 200);
  assert.equal(search.body.output, '"联文件"（test.files）');
  console.log('OK  工具入口完整接收长轨迹与跨块中文，超过 1 MiB 不派发');
}
{
  const raw = Buffer.alloc(60000, 56);
  const sharp = () => ({
    greyscale() { return this; }, raw() { return this; },
    toBuffer() { return { info: { width: 300, height: 200, channels: 1 }, data: raw }; },
  });
  let pid = '315', count = 0;
  const session = { async exec(_port, cmd) {
    count++;
    assert.match(cmd, /toybox pidof 'demo.ui'/);
    assert.match(cmd, /umask 077; trap .*dshm_screen_[0-9a-f]{32}\.jpeg/);
    const output = ['process: display 0, file type: jpeg, width: 3000, height: 2000',
      'DSHM_SAMPLE', '/9j/2Q==', 'DSHM_WINDOWS',
      'demo0 0 315 21 1 102 0 120 0 [ 300 300 2000 1400 ] [ 0 0 ] [ 1 1 0.5 0.5 ]',
      'DshFloatingBall 0 112 30 1 102 0 122 0 [ 1600 1200 300 160 ] [ 0 0 ] [ 1 1 0.5 0.5 ]',
      'Focus window: 21', 'DSHM_PID', pid].join('\r\n');
    return { ok: true, output };
  } };
  const screen = wire.createDeviceScreen({ runShell: hdc.runShell, loadSharp: () => sharp });
  const sample = bundle => screen.sampleScreen(5010, { session, bundle });
  assert.equal((await sample('demo.ui;exit')).ok, false);
  assert.equal(count, 0);
  const result = await sample('demo.ui');
  assert.equal(result.window, '21');
  assert.equal(result.samples[300 * 45 + 48], 56);
  assert.equal(result.samples[300 * 125 + 165], 0);
  assert.equal(result.samples[300 * 10 + 80], 0);
  for (pid of ['112', '112 314', '']) assert.equal((await sample('demo.ui')).ok, false);
  pid = '112 315';
  assert.equal((await sample('demo.ui')).window, '21', '多进程应用的焦点 PID 在列表中即可');
}
let opens = 0, closes = 0, acks = 0;
let layout, failure;

class Peer extends EventEmitter {
  channels = new Set();
  destroyed = false;
  constructor(ready) {
    super();
    opens++;
    queueMicrotask(() => { if (!this.destroyed) ready(); });
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    closes++;
    this.emit('close');
  }
  write(frame) {
    assert(!this.destroyed);
    const start = 11 + frame.readUInt16BE(5);
    const { channelId: id, commandFlag: flag } = wire.decodeProtect(frame.subarray(11, start));
    const send = (type, payload) => wire.makeFrame(id, type, payload);
    if (flag === 1) {
      this.emit('data', send(1, wire.encodeHandshake({
        authType: 4, sessionId: 1, buf: wire.tlv('daemonauthstatus', 'SUCCESS'),
      })));
      return;
    }
    if (flag === 2) {
      assert.equal(frame[start], 0);
      acks++;
      return;
    }
    assert.equal(flag, 1001);
    assert(!this.channels.has(id), '同一连接不能复用旧通道');
    this.channels.add(id);
    const command = frame.subarray(start).toString();
    commands.push(command);
    if (failure === 'timeout') return;
    if (failure === 'disconnect') return this.destroy();
    const text = command.startsWith('uitest dumpLayout') ? JSON.stringify(layout) +
      (command.includes('DSHM_VIEWPORT') ?
        '\r\nDSHM_VIEWPORT\r\nSCBWallpaper0 0 123 1 2116 1 0 0 0 [ 0 0 3000 2000 ] [ 0 0 ] [ 1 1 0.5 0.5 ]\r\n' : '')
      : command.startsWith('uinput -T -c') ? (failure || 'click coordinate: (5, 10)\nclick interval time: 55ms\n')
      : command.startsWith('uinput -T -m') ? (failure || 'startX:5, startY:10, endX:75, endY:10\nfingerCount:1\n')
      : command.startsWith('uitest uiInput') ? (failure || 'No Error\n') : command;
    const bytes = Buffer.from(text);
    const cut = bytes.indexOf('样') + 1;
    // 在“样”字的第一个字节后拆出两帧，再切开 TCP 帧头。先响应后发出的命令。
    this.emit('data', send(10, bytes.subarray(0, cut)));
    const reply = Buffer.concat([send(10, bytes.subarray(cut)), send(2, Buffer.from([1]))]);
    const complete = () => {
      this.emit('data', reply.subarray(0, 5));
      this.emit('data', reply.subarray(5));
    };
    if (id === 2) setImmediate(complete);
    else queueMicrotask(complete);
  }
}

const session = hdc.createHdcSession();
const opts = { keyDir: 'mock', session, timeoutMs: 1000, commandTimeoutMs: 1000 };
const port = 10001;
const shell = command => hdc.runShell(port, command, opts);
const parallel = await Promise.all(['样本甲', '样本乙'].map(shell));
assert.deepEqual(parallel.map(r => r.output), ['样本甲', '样本乙']);
assert.equal(opens, 1);
assert.equal(acks, 2);
assert.equal((await hdc.runShell(port + 1, 'wrong port', opts)).ok, false);

const bundle = 'com.example.test';
const active = {
  attributes: { type: 'root', bundleName: bundle, focused: 'true', hostWindowId: '144', bounds: '[0,78][3000,1871]' },
  children: [
    { attributes: { type: 'Text', text: '样本', id: 'target', accessibilityId: '9' } },
    { attributes: { type: 'Text', text: '异窗', hostWindowId: '145' } },
    { attributes: { type: 'Text', text: '异包', bundleName: 'other.app' } },
  ],
};
layout = { children: [{ attributes: { type: 'root', text: '其他窗口' } }, active] };
const observe = extra => hdc.observe(port, { ...opts, bundle, includeWindow: true, ...extra });
const snap = await observe({ modelCoordinates: true });
assert.equal(snap.viewport.width, 1280);
assert.equal(snap.viewport.height, 856);
assert.match(commands.at(-1), /DSHM_VIEWPORT; hidumper -s WindowManagerService/);
assert.match(snap.snapshotId, /^tree_[a-f0-9]{32}$/);
assert.equal(snap.window.id, '144');
assert.equal(snap.window.bundle, bundle);
assert.equal(snap.window.focused, true);
assert.equal(snap.window.bounds, active.attributes.bounds);
assert.deepEqual(Array.from(snap.nodes, n => n.text), ['', '样本']);
assert.equal(snap.nodes[1].componentId, 'target');
assert.equal(snap.nodes[1].id, '9');
assert.match(commands.at(-1), /^uitest dumpLayout -b com\.example\.test -p /);
const count = commands.length;
assert.equal((await observe({ snapshotId: snap.snapshotId })).snapshotId, snap.snapshotId);
assert.equal((await observe({ bundle: 'other.app', snapshotId: snap.snapshotId })).ok, false);
assert.equal((await observe({ bundle: 'app; invalid' })).ok, false);
assert.equal(commands.length, count);
layout.children.push(active);
assert.equal((await observe()).ok, false);
assert.equal((await observe({ bundle: undefined })).window, null);
layout = active;
active.attributes.focused = 'false';
assert.equal((await observe()).ok, false);
active.attributes.focused = 'true';
assert.equal((await observe()).window.id, '144');
assert.equal(opens, 1);

const tap = () => hdc.tap(port, { x: 5, y: 10, doubleClick: false }, opts);
assert.ok((await tap()).ok);
assert.equal(commands.at(-1), 'uitest uiInput click 5 10');
for (const doubleClick of [false, true]) {
  const before = commands.length;
  assert.ok((await hdc.tap(port, { x: 5, y: 10 }, { ...opts, accessibilityDoubleTap: doubleClick })).ok);
  assert.deepEqual(commands.slice(before), ['uitest uiInput ' + (doubleClick ? 'doubleClick' : 'click') + ' 5 10']);
}
{
  const button = (bounds, extra) => ({ attributes: { text: '打开', clickable: true, bounds, ...extra } });
  layout = { children: [
    { attributes: { type: 'root' }, children: [button('[0,0][50,50]')] },
    { ...active, children: [button('[10,100][60,130]', { text: '重新打开' }),
      button('[40,100][60,130]', { visible: 'false' }), button('[50,100][60,130]', { enabled: false }),
      button('[0,0][0,0]'), button('[80,200][120,240]')] },
  ] };
  const before = commands.length;
  assert.ok((await hdc.tap(port, { text: '打开' }, opts)).ok);
  assert.equal(commands.length - before, 2, '文字点击只读一次树');
  assert.match(commands[before], /^uitest dumpLayout/);
  assert.equal(commands.at(-1), 'uitest uiInput click 100 220');
  layout = active;
}
const hot = { ...opts, fastInput: true };
const click = () => hdc.tap(port, { x: 5, y: 10, doubleClick: false }, hot);
assert.ok((await click()).ok);
assert.equal(commands.at(-1), 'uinput -T -c 5 10 55');
assert.ok((await hdc.swipe(port, { x1: 5, y1: 10, x2: 75, y2: 10 }, hot)).ok);
assert.equal(commands.at(-1), 'uinput -T -m 5 10 75 10 250');
assert.ok((await hdc.tap(port, { x: 5, y: 10, doubleClick: true }, hot)).ok);
assert.equal(commands.at(-1), 'uitest uiInput doubleClick 5 10');
for (failure of ['parameter error, unable to run', 'click coordinate: (6, 10)', 'Permission denied']) {
  const before = commands.length;
  assert.equal((await click()).ok, false);
  assert.equal(commands.length, before + 1, '没有有效快速点击回执时不能再点击一次');
}
for (failure of ['Error: input failed', 'disconnect', 'timeout']) {
  const before = commands.length;
  if (failure === 'timeout') opts.commandTimeoutMs = 20;
  assert.equal((await tap()).ok, false);
  assert.equal(commands.length, before + 1, '执行结果不明时不允许重放输入');
}
session.close();
failure = undefined;
assert.equal((await tap()).ok, false);
assert.equal(opens, closes);
const idle = hdc.createHdcSession({ idleMs: 10 });
assert.ok((await hdc.runShell(port, 'idle', { keyDir: 'mock', session: idle })).ok);
await sleep(40);
assert.equal(opens, closes);
idle.close();

// 复用会话接口，检查查询和启动实参，不要将包详情返回给模型。
const start = 'aa start -b ' + bundle;
const query = 'bm dump -n ' + bundle;
const metadata = (name, main, abilities) => bundle + ':\n' + JSON.stringify({
  name, entryModuleName: 'phone',
  hapModuleInfos: [{ moduleName: 'phone', mainElementName: main, abilityInfos: abilities }],
});
const visible = name => ({ name, visible: true });
const main = bundle + '.TestAbility';
const launchWith = async (data, ability, result, expected) => {
  const calls = [];
  const session = { async exec(_, command) {
    calls.push(command);
    return command === query ? { ok: true, output: data } : result;
  } };
  const reply = await hdc.launch(port, bundle, ability, { session });
  assert.deepEqual(calls, expected);
  return reply;
};
const success = { ok: true, output: 'start ability successfully.' };
// 走会话事件、调度器、真实命令编码。只替换最后的 HDC 传输，统计完整调用链的读写。
{
  const commands = [], sid = 'voice-test';
  const windows = "hidumper -s WindowManagerService -a '-a'";
  const desktop = 'SCBDesktop 0 1 2 1 1 0 2 0 [ 0 0 3000 2000 ] [ 0 0 ] [ 1 1 0.5 0.5 ]';
  let table = [desktop, 'demo0 0 315 21 1 102 0 120 0 [ 300 300 2000 1400 ] [ 0 0 ] [ 1 1 0.5 0.5 ]',
    'Focus window: 21'].join('\n');
  const session = { close() {}, async exec(_, command, opts) {
    commands.push(command);
    opts.onDispatch?.();
    if (command === windows) return { ok: true, output: table };
    if (command === 'bm dump -a -l') return { ok: true, output: JSON.stringify([{ label: '绘图', bundleName: bundle }]) };
    if (command === query) return { ok: true, output: metadata(bundle, main, [visible(main)]) };
    return success;
  } };
  let emit, seq = 0;
  const fast = createDeviceFast({ on(_, fn) { emit = (type, data) => fn({ id: sid }, { type, data }); } },
    { createHdcSession: () => session, runShell: hdc.runShell });
  const user = { id: 'latest', source: { kind: 'user', rpcId: 'ball-1' }, content: [] };
  emit('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [user] });
  emit('user/message', user);
  async function check(action, args, expected) {
    const callId = String(++seq);
    emit('tool/call', { name: 'device_' + action, callId });
    const result = await fast.run(port, { action, ...args, origin: { sessionId: sid, callId } }, {}, null,
      opts => action === 'launch' ? hdc.launch(port, args.bundle, undefined, opts) :
        hdc[action](port, action === 'key' ? args.name : action === 'apps' ? args.query : args, opts));
    assert.equal(result.ok, true, action);
    assert.deepEqual(commands.splice(0), expected);
  }
  await check('apps', { query: '绘' }, ['bm dump -a -l']);
  await check('launch', { bundle: '绘图' }, ['bm dump -a -l', query, start + ' -a ' + main]);
  for (const name of ['Back', 'Home']) await check('key', { name }, ['uitest uiInput keyEvent ' + name]);
  await check('tap', { x: 90, y: 160 }, ['uitest uiInput click 90 160']);
  await check('swipe', { x1: 20, y1: 50, x2: 80, y2: 50 }, ['uitest uiInput swipe 20 50 80 50']);
  await check('swipe', { direction: 'up' }, [windows, 'uitest uiInput swipe 1300 1280 1300 720']);
  fast.takeBallMove();
  await check('swipe', { direction: 'up' }, [windows, 'uitest uiInput swipe 1300 1280 1300 720']);
  table = desktop;
  await check('swipe', { direction: 'left' }, [windows, 'uitest uiInput swipe 2250 1000 750 1000']);
  fast.close();
  console.log('OK  改口后按名启动 2 读 1 写，返回/桌面/坐标手势直接派发，横屏和分窗方向滑动仅查询一次窗口');
}
// 清单只读、按需查询。模型只得到名称和必要的包名，不能把近似命中当作启动授权。
{
  const file = { label: '联文件', bundleName: 'demo.linkfiles', private: 'hidden-metadata' };
  const rows = [file, file, { label: '同名', bundleName: 'demo.one' },
    { label: '同 名', bundleName: 'demo.two' }, { label: '失效', bundleName: 'bad.example;cmd' },
    { label: '  ', bundleName: 'test.empty' }, { label: '含"号\n新行', bundleName: 'test.newline' },
    { label: 'Browser Pro', bundleName: 'org.product.webclient' },
    ...Array.from({ length: 9 }, (_, i) => ({ label: '文件助手' + i, bundleName: 'test.tools' + i }))];
  const commands = [], writes = [];
  const session = { async exec(_, command, opts) {
    commands.push(command);
    opts.onDispatch?.();
    if (command === 'bm dump -n demo.linkfile') return { ok: true, output: 'error: failed to get information' };
    assert.equal(command, 'bm dump -a -l');
    return { ok: true, output: JSON.stringify(rows) + '\0' };
  } };
  const options = { session, onDispatch: () => writes.push(commands.at(-1)) };
  async function find(query) {
    const count = commands.length;
    const reply = await hdc.apps(port, query, options);
    assert.equal(reply.ok, true);
    assert.equal(commands.length, count + 1);
    return reply.output;
  }
  const all = await find();
  assert.equal(all.match(/联文件/g).length, 1);
  assert.match(all, /"同名"（demo.one、demo.two）/);
  assert.match(all, /文件助手8/);
  assert.ok(all.includes('"含\\"号 新行"'));
  assert.doesNotMatch(all, /失效|demo.linkfiles|hidden-metadata|test\.|org\.|\n/);
  rows.push({ label: '刚安装', bundleName: 'test.newapp' });
  assert.match(await find('   '), /刚安装/);
  for (const word of ['连文件', '联件', '联件文', 'LINKfi', 'demo.linkfiles']) {
    assert.match(await find(word), /^"联文件"（demo\.linkfiles）/);
  }
  assert.match(await find('ＢＲＯＷＳＥＲ pro'), /^"Browser Pro"（org.product.webclient）/);
  assert.equal((await find('文件')).match(/（/g).length, 6);
  assert.match(await find('$(echo 假包);exit'), /未找到/);
  assert.equal((await hdc.apps(port, {}, options)).ok, false);
  for (const word of ['连文件', 'demo.linkfile', '同名', 'linkfiles']) {
    const reply = await hdc.launch(port, word, undefined, options);
    assert.equal(reply.ok, false);
    assert.match(reply.error, /未启动.*确认/);
    assert.match(reply.error, word === '同名' ? /demo\.one.*demo\.two/ : /联文件.*demo\.linkfiles/);
  }
  assert.deepEqual(writes, []);
  rows.length = 0;
  assert.match(await find(''), /未返回/);
  console.log('OK  本机应用清单按需读取，显示名去重、重名消歧、包名片段和错字仅提示候选');
}
// 显示名来自用户，包名来自设备。只允许把已核实的包名传给 shell。
for (const [label, apps, expected] of [
  ['示例 应用', [{ label: '示例应用', bundleName: bundle }], true],
  ['APP', [{ label: 'App', bundleName: bundle }, { label: 'Other App', bundleName: 'demo.other' }], true],
  ['华为浏览器', [{ label: '浏览器', bundleName: 'com.other.browser' }], false],
  ['华为浏览器', [{ label: '浏览器', bundleName: 'com.huawei.first' },
    { label: '浏览器', bundleName: 'com.huawei.second' }], false],
  ['华为浏览器', [{ label: '浏览器', bundleName: 'com.huawei.hmos.browser' },
    { label: '华为浏览器', bundleName: bundle }], true],
  ['示例', [{ label: '示例应用', bundleName: bundle }], false],
  ['同名', [{ label: '同名', bundleName: bundle }, { label: '同名', bundleName: 'demo.other' }], false],
  ['失效', [{ label: '失效', bundleName: 'bad.bundle;cmd' }], false],
  ['未知;命令', [], false],
]) {
  const calls = [], writes = [];
  const session = { async exec(_, command, opts) {
    calls.push(command);
    opts.onDispatch?.();
    if (command === 'bm dump -a -l') return { ok: true, output: JSON.stringify(apps) };
    if (command === query) return { ok: true, output: metadata(bundle, main, [visible(main)]) };
    return success;
  } };
  const reply = await hdc.launch(port, label, undefined, { session, onDispatch: () => writes.push(calls.at(-1)) });
  assert.equal(reply.ok, expected);
  assert.equal(reply.bundle, expected ? bundle : undefined);
  assert.deepEqual(calls, expected ? ['bm dump -a -l', query, start + ' -a ' + main] : ['bm dump -a -l']);
  assert.deepEqual(writes, expected ? [start + ' -a ' + main] : []);
}
{
  const browser = 'com.huawei.hmos.browser';
  const calls = [];
  const session = { async exec(_, command) {
    calls.push(command);
    if (command === 'bm dump -a -l') return { ok: true, output: JSON.stringify([{ label: '浏览器', bundleName: browser }]) };
    if (command === 'bm dump -n ' + browser) return { ok: true, output: metadata(browser, 'Browser', [visible('Browser')]) };
    return success;
  } };
  const result = await hdc.launch(port, '华为浏览器', undefined, { session });
  assert.equal(result.bundle, browser);
  assert.deepEqual(calls, ['bm dump -a -l', 'bm dump -n ' + browser, 'aa start -b ' + browser + ' -a Browser']);
}
for (const actual of ['TestAbility', main]) {
  const data = metadata(bundle, main, [visible('OtherAbility'), visible(actual)]);
  assert.ok((await launchWith(data, undefined, success, [query, start + ' -a ' + actual])).ok);
}
for (const data of ['malformed', metadata('other', main, [visible(main)]),
  metadata(bundle, main, [{ name: main, visible: false }]),
  metadata(bundle, main, [visible(main), visible('TestAbility')]),
  metadata(bundle, 'Bad;cmd', [visible('Bad;cmd')])]) {
  assert.ok((await launchWith(data, undefined, success, [query, start])).ok);
}
assert.ok((await launchWith('', 'Explicit', success, [start + ' -a Explicit'])).ok);
assert.equal((await launchWith('', undefined, { ok: false, error: 'timeout' }, [query, start])).ok, false);
assert.equal((await launchWith('', undefined, { ok: true, output: 'Error Code:10103101' },
  [query, start, start + ' -a EntryAbility', start + ' -a MainAbility'])).ok, false);
for (const system of [false, true]) {
  const calls = [];
  const candidate = 'com.huawei.hmos.test';
  const session = { async exec(_, cmd) {
    calls.push(cmd);
    if (cmd === 'bm dump -n com.ohos.test') return { ok: true, output: 'error: failed to get information and the parameters may be wrong.' };
    if (cmd === 'bm dump -n ' + candidate) return { ok: true, output: JSON.stringify({
      name: candidate, applicationInfo: { isSystemApp: system }, isPreInstallApp: true, entryModuleName: 'phone',
      hapModuleInfos: [{ moduleName: 'phone', mainAbility: 'App', abilityInfos: [visible('App')] }],
    }) };
    return { ok: false, error: 'no such application' };
  } };
  const result = await hdc.launch(port, 'com.ohos.test', undefined, { session });
  assert.equal(result.ok, false);
  assert.equal(result.error.includes(candidate), system);
  assert.ok(!calls.some(c => c.startsWith('aa start -b ' + candidate)));
  if (system) assert.equal(calls.length, 2);
}
console.log('OK  HDC 并发复用、跨包中文、窗口隔离、输入失败不重试、空闲断开、应用入口解析');
