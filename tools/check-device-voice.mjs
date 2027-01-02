/** 平板实时操控语音回归。真实回环 HTTP、临时宿主目录，模拟会话事件和模型收件箱。 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { createDeviceVoice } from '../hostcore/app/dshm-device-voice.cjs';
import { registerFloatingBall } from '../hostcore/app/dshm-floating.cjs';
import { hmsApply } from '../hostcore/speech-provider/index.js';

// 读取真实壳层事件处理代码。引擎用受控中间结果驱动，不打开测试机麦克风。
{
  const mainJs = readFileSync(new URL('../hostcore/app/main.js', import.meta.url), 'utf8');
  assert.ok(mainJs.includes("process.env.DSHM_ENTRY_MODULE === 'phone'")
    && mainJs.includes('holdSpeech: (process.env.DSHM_ENTRY_MODULE'), '手机/平板 Host 都需启用实时收音');
}
{
  const src = readFileSync(new URL('../platform/src/main/ets/voice/FloatingVoice.ets', import.meta.url), 'utf8');
  const roundCode = src.slice(src.indexOf('class VoiceRound '), src.indexOf('export class FloatingVoice'));
  const Round = new Function('SystemSpeechRecognizer', stripTypeScriptTypes(roundCode) + '\nreturn VoiceRound;')(class {});
  const previews = [];
  let starts = 0;
  const round = new Round(() => starts++, text => previews.push(text), () => {});
  round.onState('onEvent', 'code=1 start');
  round.onTranscript('打开', '打开');
  round.onTranscript('打开计时', '打开计时');
  round.onTranscript('打开计算器', '打开计算器');
  assert.equal(round.finalText, '');
  round.onTranscript('', '打开计算器。');
  round.close();
  assert.deepEqual(previews, ['打开', '打开计时', '打开计算器', '打开计算器。']);
  assert.equal(starts, 1);
  assert.equal(round.finalText, '打开计算器。');
  console.log('OK  悬浮字幕跟随中间结果修正，单句只触发一次打断，草稿不提交');
}

const home = mkdtempSync(join(tmpdir(), 'dshm-voice-'));
const token = randomUUID();
const session = randomUUID(), other = randomUUID();
const typed = '不应展示的输入正文', spoken = '改为查看下一页';
const native = '原生桥返回的临时测试定稿';
const routes = new Map(), logs = [], holds = [], releases = [], prompts = [], cancels = [];
const submitted = Promise.withResolvers(), reply = Promise.withResolvers();
const providerId = 'sensevoice-local', transcriptions = [];
let provider, unload;
const speechToText = {
  register(value) {
    assert.equal(value.info.id, providerId);
    assert.equal(typeof value.openNativeInput, 'function');
    provider = value;
    return () => { provider = undefined; };
  },
  resolve(spec) {
    if (spec.providerId !== providerId || !provider) throw Error('provider unavailable');
    return { provider, language: 'zh-CN' };
  },
  async transcribe(spec, signal) {
    const entry = { signal, language: spec.language };
    transcriptions.push(entry);
    const result = await provider.transcribe({ audio: spec.audio, language: spec.language }, signal);
    entry.text = result.text;
    // 给唯一测试句加一道可观察的替换，确认收件箱消费插件的输出。
    return result.text === native ? { ...result, text: spoken } : result;
  },
};
function loadProvider() {
  hmsApply({
    speechToText, effect(fn) { unload = fn(); },
    logger: { info: (...args) => logs.push(args), warn: (...args) => logs.push(args) },
  }, { providerId, dataRoot: join(home, 'speech-to-text', 'sensevoice') });
}
let listener;
const ctx = {
  webServer: {
    register(spec) {
      if (spec.path === '/dshm-floating/api/realtime') assert.equal(spec.auth, 'required');
      routes.set(spec.path, spec.handler);
    },
  },
  on(type, handler) {
    if (type === 'agent/inbox/claimed') return;
    assert.equal(type, 'session/event');
    listener = handler;
  },
  get(name) {
    if (name === 'speechToText') return speechToText;
    if (name === 'sessionController') return {
      async cancel(data) {
        cancels.push(data);
        return { accepted: true };
      },
      async prompt(data, signal) {
        prompts.push({ data, signal });
        submitted.resolve();
        if (data.requestId === 'ball-error') throw Error(spoken);
        return reply.promise;
      },
    };
  },
};
const emit = (type, data = {}, sid = session) => listener({ id: sid, header: { id: sid } }, { type, data });
const call = (name, args = {}, sid = session) =>
  emit('tool/call', { name, arguments: args, callId: 'call-' + name }, sid);
const server = createServer((req, res) => routes.get(req.url)(req, res));
const auth = { 'x-dshm-token': token };
function checkPrivate(value, target) {
  const body = JSON.stringify(value);
  for (const text of [token, typed, spoken, native, target].filter(Boolean)) {
    assert.ok(!body.includes(text), '凭据、用户内容或语音绑定标识泄露');
  }
}
async function api(route, body, expected = 200, headers = auth) {
  const req = request({
    hostname: '127.0.0.1', port: server.address().port, path: '/dshm-floating/api/' + route,
    method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...headers },
  });
  const response = once(req, 'response');
  req.end(body === undefined ? undefined : JSON.stringify(body));
  const [res] = await response;
  let text = '';
  res.setEncoding('utf8');
  for await (const chunk of res) text += chunk;
  assert.equal(res.statusCode, expected, route);
  assert.equal(res.headers['cache-control'], 'no-store');
  checkPrivate(text);
  return JSON.parse(text);
}
const status = headers => api('status', undefined, 200, headers);
const enable = enabled => api('settings', { enabled }, 200, {});
const voice = (action, target, id, extra = {}, expected = 200) =>
  api('voice', { action, target, id, ...extra }, expected);

async function checkFirstCommand() {
  const created = [], sent = [], cancelled = [];
  const denied = [], sections = [];
  const sid = randomUUID();
  const agent = { id: sid, ctx: {
    tools: {
      getAll(active) {
        assert.equal(active, agent);
        return ['browser_tree', 'browser_navigate', 'device_swipe', 'device_observe', 'ask_user_question'].map(name => ({ name }));
      },
      restrict({ deny }) { denied.push(...deny); return () => { denied.length = 0; }; },
    },
    systemPrompt: { section(def) { sections.push(def); return () => sections.splice(sections.indexOf(def), 1); } },
  } };
  let claim;
  const sc = {
    async create(data) { created.push(data); throw Error('禁止另建聊天'); },
    async prompt(data) { sent.push(data); return { accepted: true }; },
    async cancel(data) { cancelled.push(data); },
  };
  const agents = { get: id => id === sid ? agent : undefined };
  const gate = createDeviceVoice({
    get: name => name === 'sessionController' ? sc : name === 'agents' ? agents : ctx.get(name),
    on(type, fn) { assert.equal(type, 'agent/inbox/claimed'); claim = fn; },
  }, { home, holdSpeech: () => () => {} });
  function consume(turn) {
    gate.event(sid, 'turn/start', { turn });
    claim({ agent, turn, message: { source: { kind: 'user', rpcId: sent.at(-1).requestId } } });
    assert.ok(denied.includes('ask_user_question') && denied.includes('browser_tree') && denied.includes('browser_navigate'));
    assert.ok(!denied.includes('device_swipe'));
    for (const tool of ['web_search', 'web_fetch']) {
      assert.ok(denied.includes(tool));
      assert.equal(sections.find(s => s.name === 'tool:' + tool).text(), '');
    }
    const visible = sections.map(s => s.text()).filter(Boolean);
    assert.equal(visible.length, 1);
    assert.match(visible[0], /com\.huawei\.hmos\.browser/);
  }
  assert.equal(gate.status().voiceTarget, undefined);
  assert.ok(gate.bind(sid));
  const idle = gate.status().voiceTarget;
  assert.ok(idle && idle !== sid);
  const command = (action, id, text) => gate.command({ action, id, text, target: gate.status().voiceTarget });
  assert.ok(await command('begin', 'quiet'));
  assert.ok(await command('quiet', 'quiet'));
  assert.ok(await command('begin', 'blank'));
  assert.equal(await command('final', 'blank', '   '), false);
  assert.ok(await command('begin', 'first'));
  assert.equal(created.length, 0, '等待语音、噪声和空转写均不创建会话');
  assert.equal(sent.length, 0);
  assert.ok(await command('final', 'first', '请打开设置'));
  assert.deepEqual(created, [], '第一句复用主聊天');
  assert.equal(denied.length + sections.length, 0, '排队不会干扰当前工具');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].sessionId, sid);
  assert.equal(sent[0].mode, 'queue');
  assert.deepEqual(sent[0].content, [{ type: 'text', text: '请打开设置' }]);
  consume(1);
  assert.equal(gate.status().deviceRunning, true);
  assert.ok(gate.status().voiceTarget === idle);
  gate.event(sid, 'tool/call', { name: 'device_observe', callId: 'read' });
  const bound = gate.status().voiceTarget;
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  try {
    gate.event(sid, 'assistant/message', { message: { content: [{ type: 'text', text: '想滑动哪个视频？' }] } });
    gate.event(sid, 'turn/end', { reason: { kind: 'completed' } });
    assert.equal(gate.status().deviceIntent, '想滑动哪个视频？');
    gate.event(sid, 'turn/start', { turn: 2 });
    gate.event(sid, 'tool/call', { name: 'device_tap', callId: 'tap' });
    gate.event(sid, 'tool/result', { message: { source: { callId: 'tap' },
      content: [{ type: 'text', text: '[stale_target_exhausted] 目标连续校验失败' }] } });
    gate.event(sid, 'turn/end', { reason: { kind: 'completed' } });
    assert.equal(gate.status().deviceIntent, '目标不稳定，未点击');
    mock.timers.tick(24 * 60 * 60 * 1000);
    assert.equal(gate.status().deviceRunning, false);
    assert.ok(gate.status().voiceTarget === bound, '完成一天后仍可补充原会话');
    assert.ok(await command('begin', 'second'));
    assert.ok(await command('final', 'second', spoken));
    assert.equal(created.length, 0);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].sessionId, sid);
    assert.equal(sent[1].mode, 'queue');
    assert.deepEqual(sent[1].content, [{ type: 'text', text: spoken }]);
    consume(3);
    assert.ok(await command('begin', 'third'));
    assert.ok(await command('final', 'third', '往下滑几下。'));
    assert.equal(sent.at(-1).mode, 'steer');
    assert.ok(await command('begin', 'fourth'));
    assert.ok(await command('final', 'fourth', '然后打开浏览器'));
    assert.equal(sent.at(-1).mode, 'queue');
    gate.reset();
    assert.equal(denied.length + sections.length, 0);
    assert.deepEqual(cancelled, [{ sessionId: sid }], '退出时停止由本次语音发起的任务');
    assert.ok(gate.bind(sid, true));
    assert.ok(await command('begin', 'resume'));
    assert.ok(await command('final', 'resume', '改一下'));
    assert.equal(sent.at(-1).mode, 'steer');
    assert.equal(sent.at(-1).sessionId, sid);
    claim({ agent, turn: 4, message: { source: { kind: 'user', rpcId: sent.at(-1).requestId } } });
    assert.ok(denied.length);
    gate.reset();
    assert.equal(cancelled.length, 1, '插话后退出不取消原本正在进行的普通任务');
    assert.equal(denied.length + sections.length, 0);
    assert.equal(created.length, 0);
  } finally {
    gate.reset();
    mock.timers.reset();
  }
  console.log('OK  首句、追问和重开都复用当前聊天，退出仅停止本次语音发起的轮次');
}

try {
  let guard;
  const ball = registerFloatingBall(ctx, {
    setExitRect: value => { guard = value; },
    home, diag: line => logs.push(line),
    holdSpeech(sid) { holds.push(sid); return () => releases.push(sid); },
  });
  assert.ok(ball);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  writeFileSync(join(home, 'host-ready.json'), JSON.stringify({ baseUrl, token }), { mode: 0o600 });
  const local = { ...auth, origin: baseUrl, 'sec-fetch-site': 'same-origin' };
  const realtime = async (enabled, sessionId = session) => {
    const result = await api('realtime', { enabled, sessionId: enabled ? sessionId : undefined }, 200, local);
    assert.deepEqual(result, { ok: true, available: true, enabled });
    assert.deepEqual(await api('realtime'), result);
    assert.equal((await status()).realtime, enabled);
  };

  emit('turn/start', { turn: 1 });
  call('device_input', { text: typed });
  assert.equal((await status()).enabled, false);
  assert.deepEqual(await api('realtime'), { ok: true, available: true, enabled: false });
  await voice('begin', session, 'closed', {}, 403);
  await enable(true);
  loadProvider();
  const ordinary = await status();
  assert.equal(ordinary.enabled, true);
  assert.equal(ordinary.realtime, false);
  assert.equal(ordinary.voiceTarget, undefined, '普通悬浮球即使已加载语音插件也不能启用常听');
  await voice('begin', session, 'ordinary', {}, 403);
  for (const headers of [auth, { ...local, origin: 'https://example.invalid' },
    { ...local, 'sec-fetch-site': 'cross-site' }, { ...local, 'sec-fetch-site': 'same-site' }]) {
    await api('realtime', { enabled: true }, 403, headers);
  }
  await api('realtime', { enabled: true }, 415, { ...local, 'content-type': 'text/plain' });
  await api('realtime', { enabled: 'true' }, 400, local);
  for (const sessionId of [undefined, null, 42, '', '../other']) {
    await api('realtime', { enabled: true, sessionId }, 400, local);
  }
  assert.equal((await api('realtime')).enabled, false);
  assert.equal(transcriptions.length, 0);
  unload();
  const exitRect = { left: 8, top: 805, right: 250, bottom: 843, vw: 1536, vh: 910 };
  await api('realtime', { exitRect }, 200, local);
  assert.equal(guard, undefined, '迟到的布局变化不能激活实时操控');
  await api('realtime', { enabled: true, sessionId: session, exitRect }, 200, local);
  assert.deepEqual(guard, exitRect);
  await api('realtime', { exitRect: { ...exitRect, right: 9000 } }, 400, local);
  await api('realtime', { exitRect: { ...exitRect, right: 48 } }, 200, local);
  assert.equal(guard.right, 48);
  await api('realtime', { enabled: true, sessionId: other }, 409, local);
  assert.equal((await status()).enabled, true);
  assert.equal((await status()).voiceTarget, undefined, '插件未载入时不开放语音入口');
  loadProvider();
  const idle = (await status()).voiceTarget;
  assert.ok(idle && idle !== session);
  assert.equal((await status()).deviceRunning, true, '识别开启之前正在运行的轮次');
  await realtime(true);
  assert.equal((await status()).voiceTarget, idle, '同一聊天重复开启不会刷新绑定');
  emit('turn/end', { reason: { kind: 'completed' } });
  unload();
  assert.equal((await status()).voiceTarget, undefined);
  await voice('begin', idle, 'missing', {}, 409);
  await voice('final', idle, 'missing', { text: native }, 409);
  assert.equal(prompts.length, 0);
  loadProvider();
  call('non_device_tool');
  const waiting = await status();
  assert.ok(waiting.voiceTarget === idle);
  assert.equal(waiting.deviceRunning, false);
  await api('voice', { action: 'stop', target: idle }, 409);
  assert.notEqual(waiting.deviceIntent, '在当前输入框输入文字', '开关关闭期间的旧工具不应恢复绑定');
  call('device_input', { text: typed });
  const active = await status();
  const target = active.voiceTarget;
  assert.ok(target && target !== session);
  assert.equal(active.deviceRunning, true);
  assert.equal(active.deviceIntent, '在当前输入框输入文字');
  const savedStatus = () => readFileSync(join(home, 'task-status.json'), 'utf8');
  checkPrivate(savedStatus(), target);
  assert.ok(!savedStatus().includes('deviceIntent'), '小艺状态文件不保存实时操作信息');
  const begin = { action: 'begin', target, id: 'a' };
  for (const headers of [{}, { 'x-dshm-token': randomUUID() }, { ...auth, origin: baseUrl }]) {
    const publicView = await status(headers);
    checkPrivate(publicView, target);
    assert.equal(publicView.deviceIntent, undefined);
    await api('voice', begin, 403, headers);
  }
  for (const headers of [{ host: 'localhost' }, { origin: 'https://example.invalid' }, { 'sec-fetch-site': 'cross-site' }]) {
    await api('voice', begin, 403, { ...auth, ...headers });
  }
  await api('voice', undefined, 405);
  await api('voice', begin, 415, { ...auth, 'content-type': 'text/plain' });
  await api('voice', { ...begin, text: 'x'.repeat(2048) }, 413);
  await voice('begin', session, 'a', {}, 409);
  await voice('begin', target, 'invalid id', {}, 409);
  assert.equal(holds.length, 0);
  console.log('OK  普通悬浮球不授权语音，实时操控需同源显式开启，匿名网页看不到语音绑定，异常请求均拒绝');

  call('device_tap', { text: typed });
  assert.equal((await status()).deviceIntent, '点击目标控件');
  call('device_tap', { text: '下一页' });
  assert.equal((await status()).deviceIntent, '点击「下一页」');
  emit('tool/result', { message: { source: { callId: 'call-device_tap' } } });
  assert.equal((await status()).deviceHint, '正在核对结果');
  await voice('final', target, 'a', { text: spoken }, 409);
  assert.equal(transcriptions.length, 0);
  await api('voice', begin);
  assert.equal(transcriptions.length, 1);
  assert.equal(transcriptions[0].language, 'zh-CN');
  assert.deepEqual(holds, [session]);
  assert.match((await status()).deviceHint, /正在听/);
  await api('voice', begin, 409);
  await voice('partial', target, 'a', { text: spoken }, 409);
  await voice('final', target, 'wrong', { text: spoken }, 409);
  assert.equal(prompts.length, 0);
  const final = { action: 'final', target, id: 'a', text: '  ' + native + '  ', sessionId: other, mode: 'queue' };
  const first = api('voice', final);
  await Promise.race([submitted.promise, first.then(() => assert.fail('定稿未送入收件箱'))]);
  await api('voice', final, 409);
  assert.equal(releases.length, 0, '收件箱接管前不能解除暂停');
  assert.equal(prompts.length, 1);
  assert.deepEqual(prompts[0].data, {
    sessionId: session, requestId: 'ball-a', mode: 'steer', content: [{ type: 'text', text: spoken }],
  });
  assert.equal(prompts[0].signal.aborted, false);
  const user = { id: 'u1', source: { kind: 'user' }, content: prompts[0].data.content };
  emit('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [user] });
  reply.resolve({ accepted: true });
  assert.equal((await first).ok, true);
  assert.equal((await status()).deviceIntent, '已收到补充指令');
  emit('user/message', user);
  assert.equal((await status()).deviceIntent, '按新指令重新判断');
  checkPrivate(savedStatus(), target);
  await api('voice', final, 409);
  assert.equal(prompts.length, 1);
  assert.equal(transcriptions.length, 1);
  assert.equal(transcriptions[0].text, native);
  assert.deepEqual(releases, [session]);
  console.log('OK  未载入插件时拒绝直传，定稿仅转写一次，会话采用插件返回的文本，重复回调不重放');

  await voice('begin', target, 'noise');
  await voice('quiet', target, 'noise');
  assert.equal(transcriptions.length, 2);
  assert.ok(transcriptions.at(-1).signal.aborted);
  await voice('final', target, 'noise', { text: spoken }, 409);
  await voice('begin', target, 'unload');
  unload();
  assert.equal((await status()).voiceTarget, undefined);
  assert.ok(transcriptions.at(-1).signal.aborted);
  await voice('final', target, 'unload', { text: native }, 409);
  await voice('begin', target, 'no-provider', {}, 409);
  assert.equal(prompts.length, 1, '已绑定任务也不能在插件卸载后直传原生文本');
  loadProvider();
  for (const text of ['   ', '字'.repeat(501)]) {
    const id = randomUUID();
    await voice('begin', target, id);
    await voice('final', target, id, { text }, 409);
  }
  assert.equal(prompts.length, 1);
  await voice('begin', target, 'error');
  await voice('final', target, 'error', { text: spoken }, 409);
  assert.deepEqual(releases, holds);
  assert.equal(prompts.length, 2);
  await voice('begin', target, 'overlap');
  call('device_observe', {}, other);
  assert.ok(transcriptions.at(-1).signal.aborted);
  assert.deepEqual(releases, holds);
  assert.equal((await status()).voiceTarget, undefined);
  await voice('final', target, 'overlap', { text: spoken }, 409);
  await api('voice', { action: 'stop', target }, 409);
  emit('turn/end');
  assert.equal((await status()).voiceTarget, undefined, '其他聊天不能接走语音');
  emit('turn/end', { reason: { kind: 'aborted' } }, other);
  const next = (await status()).voiceTarget;
  assert.equal(next, target, '冲突解除后恢复开启时选中的会话');
  await voice('begin', other, 'stale', {}, 409);
  await api('voice', { action: 'stop', target }, 409);
  assert.equal(cancels.length, 0);
  emit('turn/start', { turn: 2 });
  await voice('begin', next, 'bound');
  assert.equal(holds.at(-1), session);
  await api('voice', { action: 'stop', target: next, sessionId: other });
  assert.ok(transcriptions.at(-1).signal.aborted);
  assert.deepEqual(cancels, [{ sessionId: session }]);
  assert.deepEqual(releases, holds);
  await voice('final', next, 'bound', { text: spoken }, 409);
  emit('turn/end', { reason: { kind: 'aborted' } });
  assert.ok((await status()).voiceTarget === next);
  assert.equal((await status()).deviceRunning, false);
  await voice('begin', next, 'after-stop');
  await voice('quiet', next, 'after-stop');
  console.log('OK  噪声与失败释放门禁，多会话拒绝操作，停止仅取消绑定任务且保留常听');

  call('device_observe');
  const current = (await status()).voiceTarget;
  await voice('begin', current, 'close');
  await enable(false);
  const independent = await status();
  assert.equal(independent.enabled, false);
  assert.equal(independent.realtime, true);
  assert.equal(independent.voiceTarget, current);
  assert.equal(transcriptions.at(-1).signal.aborted, false, '关闭普通悬浮球不应中断实时操控');
  await enable(true);
  assert.equal((await status()).voiceTarget, current);
  assert.equal(JSON.parse(readFileSync(ball.settingsFile, 'utf8')).realtime, undefined, '实时操控不持久化');
  await realtime(false);
  assert.equal(guard, undefined);
  assert.deepEqual(cancels, [{ sessionId: session }], '退出不取消其他入口发起的任务');
  assert.equal((await status()).enabled, true, '退出实时操控应保留普通悬浮球');
  assert.equal((await status()).voiceTarget, undefined);
  assert.ok(transcriptions.at(-1).signal.aborted);
  assert.deepEqual(releases, holds);
  await voice('final', current, 'close', { text: spoken }, 403);
  await enable(false);
  await realtime(true, other);
  assert.equal((await status()).enabled, false, '开启实时操控不能打开普通悬浮球');
  const reopened = (await status()).voiceTarget;
  assert.ok(reopened && reopened !== current && reopened !== idle, '关闭重开必须更换常听绑定');
  await voice('begin', current, 'reuse', {}, 409);
  await voice('begin', reopened, 'exit');
  assert.equal(holds.at(-1), other, '在另一个聊天重开才切换语音目标');
  await api('voice', { action: 'exit' }, 403, {});
  assert.equal(transcriptions.at(-1).signal.aborted, false);
  assert.deepEqual(await api('voice', { action: 'exit' }), { ok: true });
  assert.ok(transcriptions.at(-1).signal.aborted);
  assert.deepEqual(releases, holds);
  assert.equal((await api('realtime')).enabled, false);
  call('device_observe');
  const exited = await status();
  assert.equal(exited.enabled, false);
  assert.equal(exited.realtime, false);
  assert.equal(exited.voiceTarget, undefined, '退出后新的工具事件不能恢复常听');
  await voice('begin', reopened, 'after-exit', {}, 403);
  await voice('final', reopened, 'exit', { text: spoken }, 403);
  assert.equal(prompts.length, 2);
  for (const key of [idle, target, next, current, reopened]) {
    checkPrivate(readFileSync(ball.settingsFile, 'utf8'), key);
    checkPrivate(savedStatus(), key);
    checkPrivate(logs, key);
  }
  console.log('OK  两个开关互不影响，面板关闭和壳层退出均结束常听，旧请求作废，状态和日志不含语音正文');
  await checkFirstCommand();
  await checkTimeout();
  assert.deepEqual(readdirSync(join(home, 'speech-to-text', 'hms-bridge')), [], '实时语音不能写音频或转写文件');
  checkPrivate(logs);
} finally {
  unload?.();
  reply.resolve({ accepted: false });
  server.closeAllConnections();
  server.close();
  rmSync(home, { recursive: true, force: true });
}

// 壳层消失、没有 quiet/final 回调时，不能让模型永久失去写入权。
async function checkTimeout() {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let released = 0;
    const gate = createDeviceVoice(ctx, { holdSpeech: () => () => { released++; } });
    gate.bind(session);
    gate.event(session, 'tool/call', { name: 'device_observe', callId: 'read' });
    const target = gate.status().voiceTarget;
    assert.ok(await gate.command({ action: 'begin', target, id: 'lost' }));
    mock.timers.tick(24999);
    assert.equal(released, 0);
    mock.timers.tick(1);
    assert.ok(transcriptions.at(-1).signal.aborted);
    assert.equal(released, 1);
    assert.equal(await gate.command({ action: 'final', target, id: 'lost', text: spoken }), false);
    assert.ok(await gate.command({ action: 'begin', target, id: 'new' }));
    gate.reset();
    mock.timers.tick(25000);
    assert.equal(released, 2);
    console.log('OK  录音失联 25 秒后自动解除暂停，迟到定稿作废，关闭后不重复释放');
  } finally {
    mock.timers.reset();
  }
}
