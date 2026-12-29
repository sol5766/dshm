/** 在打包版 DSH 的两个内存会话上检查实时操控的工具及提示词，不执行工具或请求模型。 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bindVoiceScope, createDeviceVoice } from '../hostcore/app/dshm-device-voice.cjs';

const work = fileURLToPath(new URL('../dist/core/work', import.meta.url));
const stages = readdirSync(work).filter(name => name.startsWith('dsh-core-'));
assert.equal(stages.length, 1, '需要一个已解包的 dist/core/work/dsh-core-*');
const base = join(work, stages[0], 'node_modules', '@deepseek-ai');
const load = (name, file = 'index.js') => import(pathToFileURL(join(base, name, 'lib', file)).href);
const { Context } = await load('cordis');
const { SessionDataService, ArraySessionData } = await load('dsh-session-data');
const { buildSessionHeader, checkSessionLog } = await load('dsh-session');
const { assembleContextFor } = await load('dsh-agent');
const { ToolStep } = await load('dsh-tools', 'pipeline.js');
const { createUserMessage, createAssistantMessage, createToolResultMessage } = await load('dsh-llm');

const ctx = new Context();
function createAgent(id) {
  const log = checkSessionLog(id, buildSessionHeader(id), [], 0, 'create');
  return ctx.agents.createFromData(new ArraySessionData(log, ctx.sessionData), { mode: 'create' });
}

// 与 AgentLoop.preStep 一样，先冻结该步的工具声明，再组装模型实际看到的系统提示。
const names = tools => tools.map(t => t.name).sort();
async function inspect(agent) {
  const toolStep = ToolStep.capture(ctx.tools, agent);
  const { tools, sections } = await ctx.systemPrompt.assemble({ ...assembleContextFor(agent), toolStep });
  assert.deepEqual(names(tools), names(ctx.tools.getAll(agent)));
  return { tools: names(tools), sections: sections.map(({ name, text }) => ({ name, text })) };
}

// 故意让用户图、文件工具和设备截图共用一个附件，验证按工具来源而非附件名或 ID 过滤。
const route = { provider: 'test', model: 'vision' };
const image = { type: 'image', attachment: {
  attachmentId: 'a'.repeat(64), name: 'screen.jpg', width: 640, height: 360, bytes: 2500, mediaType: 'image/jpeg',
} };
function addHistory(session) {
  for (const [rpcId, text] of [['ball-1', '打开浏览器查询新模型'], ['ball-2', '谷歌那个'],
    ['remote-1', '只看官网'], ['ball-3', '继续查它的价格']]) {
    const source = { kind: 'user', rpcId };
    session.append('user/message', createUserMessage({ source, content: [{ type: 'text', text }] }), { surfaceOp: 'append' });
  }
  session.append('user/message', createUserMessage({ source: { kind: 'user' }, content: [image] }), { surfaceOp: 'append' });
  const tools = ['device_screen', 'read_image', 'device_actions', 'device_screen', 'device_actions'];
  for (const [index, name] of tools.entries()) {
    const step = index + 1, callId = 'call-' + step, position = { turn: 1, step };
    const call = { type: 'tool-call', name, id: callId, arguments: '{}' };
    session.append('assistant/message', { ...position,
      message: createAssistantMessage({ source: route, content: [call] }) }, { surfaceOp: 'append' });
    const { seq } = session.append('tool/call', { ...position, callId, name, arguments: '{}' });
    const receipt = { ok: true, frameId: 'frame-' + step, width: 640, height: 360, coordinates: 'pixels',
      ...(step === 3 ? { executed: 1, total: 2, action_sent: true, reason: 'window_changed', wait_ms: 450 } : {}) };
    const content = step === 5 ? [{ type: 'text', text: JSON.stringify({ ok: false, reason: 'invalid_plan' }) }] : [
      { type: 'text', text: JSON.stringify(receipt) }, { type: 'text', text: '列表第 2 页' }, image,
    ];
    session.append('tool/result', { ...position, message: createToolResultMessage({ callId, content, isError: false }) },
      { surfaceOp: 'append', sourceEventSeqs: [seq] });
  }
}
const descriptor = session => Object.getOwnPropertyDescriptor(session, 'deriveMessages');
const requestMessages = agent => agent.buildRequest(route, undefined, [], { turn: 1, step: 6 }, false,
  new AbortController().signal).messages;
const imageOwners = messages => messages.filter(m => m.content.some(b => b.type === 'image'))
  .map(m => m.toolCallId ?? m.role);

const handheld = process.argv.includes('--phone') ? 'phone' : 'tablet';
process.env.DSHM_DEVICE_FORM = handheld;
process.env.DSHM_ENTRY_MODULE = handheld;
process.env.DSHM_BROWSER_TOOLS = 'on';
try {
  await ctx.plugin(SessionDataService).await();
  for (const name of [
    'dsh-session-store', 'dsh-session-projection', 'dsh-agent', 'dsh-llm', 'dsh-system-prompt',
    'dsh-tools', 'dsh-tool-registry-native', 'dsh-user-questions', 'dsh-tool-ask-user',
    'dshm-device-control-tools', 'dshm-tool-browser', 'dsh-agent-loop',
  ]) {
    const plugin = await load(name);
    await ctx.plugin(plugin.default ?? plugin).await();
  }
  // 实际联网工具有自己的系统提示。只模拟服务已就绪，不调用模型或访问网络。
  ctx.provide('web', { async searchReady() { return true; }, async fetchReady() { return true; } });
  const web = await load('dsh-tool-web');
  await ctx.plugin(web.default ?? web).await();
  // 此版 DSH 只注册 ask_user_question，用同一工具的别名覆盖兼容名称。
  const ask = ctx.tools.get('ask_user_question');
  assert.ok(ask);
  if (!ctx.tools.get('request_user_input')) ctx.tools.register({ ...ask, name: 'request_user_input' });

  const voice = await createAgent('voice');
  const normal = await createAgent('normal');
  const before = await inspect(voice.agent);
  assert.deepEqual(await inspect(normal.agent), before);
  const webNames = ['web_search', 'web_fetch'];
  for (const name of [...webNames, 'browser_click', 'browser_navigate', 'request_user_input', 'device_observe',
    'device_tap', 'device_swipe', 'device_key', 'device_input', 'device_launch']) {
    assert.ok(before.tools.includes(name), name);
  }
  assert.equal(bindVoiceScope(ctx, 'missing'), null);
  const hidden = before.tools.filter(name => name.startsWith('browser_') || webNames.includes(name) ||
    name === 'ask_user_question' || name === 'request_user_input');
  const session = voice.agent.session;
  addHistory(session);
  addHistory(normal.agent.session);
  const original = session.deriveMessages;
  const originalDescriptor = descriptor(session);
  const originalMessages = session.deriveMessages();
  const saved = structuredClone(originalMessages);
  const release = bindVoiceScope(ctx, voice.agent.id);
  assert.equal(typeof release, 'function');
  const active = await inspect(voice.agent);
  assert.deepEqual(active.tools, before.tools.filter(name => !hidden.includes(name)));
  for (const tool of webNames) {
    assert.ok(before.sections.some(s => s.name === 'tool:' + tool && s.text.includes(tool)));
    assert.ok(!active.sections.some(s => s.text.includes(tool)), '隐藏工具时同时移除其提示');
  }
  for (const name of hidden) {
    assert.equal(ctx.tools.get(name, voice.agent), undefined);
    assert.equal(ctx.tools.get(name, normal.agent), ctx.tools.get(name));
  }
  const section = active.sections.find(s => s.name === 'dshm:device-realtime');
  assert.match(section.text, /device_observe/);
  assert.match(section.text, /【语音】.*前文.*纠正/);
  assert.doesNotMatch(section.text, /以最新语音为准/);
  assert.ok(section.text.length <= 250, '实时操控提示保持简短');
  assert.deepEqual(await inspect(normal.agent), before);

  const messages = requestMessages(voice.agent);
  assert.ok(Object.isFrozen(messages));
  const utterances = ms => ms.filter(m => m.role === 'user' && m.source?.rpcId).map(m => m.content[0].text);
  assert.deepEqual(utterances(messages), ['【语音】打开浏览器查询新模型', '【语音】谷歌那个', '只看官网', '【语音】继续查它的价格']);
  assert.deepEqual(utterances(requestMessages(normal.agent)), ['打开浏览器查询新模型', '谷歌那个', '只看官网', '继续查它的价格']);
  assert.deepEqual(utterances(requestMessages(voice.agent)), utterances(messages), '语音标识不重复，手输原话不改变');
  console.log('OK  语音转写只在请求中标注，保留连续纠正和远程补充，网页工具及其提示同步退出');
  assert.deepEqual(imageOwners(messages), ['user', 'call-2', 'call-4']);
  assert.deepEqual(imageOwners(requestMessages(normal.agent)), ['user', 'call-1', 'call-2', 'call-3', 'call-4']);
  assert.deepEqual(messages.map(m => m.id), saved.map(m => m.id));
  const prior = messages.find(m => m.toolCallId === 'call-3');
  assert.deepEqual(JSON.parse(prior.content[0].text), { ok: true, executed: 1, total: 2,
    action_sent: true, reason: 'window_changed', wait_ms: 450 });
  assert.equal(prior.content[1].text, '列表第 2 页');
  assert.equal(JSON.parse(messages.at(-1).content[0].text).reason, 'invalid_plan');
  assert.equal(JSON.parse(messages.find(m => m.toolCallId === 'call-4').content[0].text).frameId, 'frame-4');
  assert.deepEqual(original.call(session), saved);
  const again = session.deriveMessages();
  assert.ok(messages.every((m, i) => m === again[i]), 'DSH 时间线比较同一消息的对象身份');
  release();
  assert.deepEqual(descriptor(session), originalDescriptor);
  assert.equal(session.deriveMessages, original);
  assert.deepEqual(requestMessages(voice.agent), saved);
  console.log('OK  AgentLoop 请求仅保留最新设备图，用户图、文件图、历史事实及原始会话完整');
  assert.deepEqual(await inspect(voice.agent), before);
  assert.deepEqual(await inspect(normal.agent), before);

  const bind = session => bindVoiceScope({ agents: new Map([['test', { ctx: voice.agent.ctx, session }]]) }, 'test');
  for (const name of ['device_observe', 'device_launch', 'device_key', 'device_tap', 'device_screen', 'device_actions', 'user']) {
    const extra = name === 'user' ? [{ role: 'user', source: { kind: 'user' }, content: [] }] : [
      { role: 'assistant', content: [{ type: 'tool-call', id: 'new', name }] },
      { role: 'tool', toolCallId: 'new', content: [{ type: 'text', text: '{"ok":false,"reason":"window_changed"}' }] },
    ];
    const session = { deriveMessages: () => [...originalMessages, ...extra] };
    const restore = bind(session);
    const projected = session.deriveMessages();
    assert.deepEqual(imageOwners(projected), ['user', 'call-2'], name);
    assert.equal(JSON.parse(projected.find(m => m.toolCallId === 'call-4').content[0].text).frameId, undefined);
    assert.deepEqual(originalMessages, saved);
    restore();
  }
  console.log('OK  直接操作、控件观察、视觉失效或用户纠偏后，不再携带旧图和无效 frameId');
  const custom = Object.defineProperty({}, 'deriveMessages', {
    value: () => originalMessages, writable: false, configurable: true, enumerable: true,
  });
  const own = descriptor(custom);
  const reset = bind(custom);
  assert.deepEqual(imageOwners(custom.deriveMessages()), ['user', 'call-2', 'call-4']);
  reset();
  assert.deepEqual(descriptor(custom), own);
  const frozen = Object.freeze({ deriveMessages: () => originalMessages });
  const resetFrozen = bind(frozen);
  assert.equal(frozen.deriveMessages(), originalMessages);
  resetFrozen();
  const changed = { deriveMessages: () => originalMessages };
  const resetChanged = bind(changed);
  const next = () => [];
  changed.deriveMessages = next;
  resetChanged();
  assert.equal(changed.deriveMessages, next);
  assert.deepEqual(await inspect(voice.agent), before);
  console.log('OK  退出恢复自有方法描述符，冻结会话可退化，其他插件后续更改不被覆盖');

  // 复用已有普通聊天。替换语音源与 prompt 的唤醒动作，消息入箱、认领及提示组装仍走 DSH。
  const current = normal.agent;
  const history = current.session.deriveMessages();
  const oldDescriptor = descriptor(current.session);
  const provider = {
    openNativeInput() {
      const { promise, resolve } = Promise.withResolvers();
      return { promise, finish: text => resolve({ text }) };
    },
  };
  ctx.provide('speechToText', {
    resolve: () => ({ provider }),
    transcribe: ({ audio }) => audio.promise,
  });
  const cancelled = [];
  ctx.provide('sessionController', {
    async cancel({ sessionId }) { cancelled.push(sessionId); },
    async prompt({ sessionId, requestId, content, mode }) {
      const message = createUserMessage({ source: { kind: 'user', rpcId: requestId }, content });
      ctx.agents.get(sessionId).inbox.splice(mode === 'steer' ? 'next-step' : 'next-turn', Infinity, 0, [message]);
      return { accepted: true };
    },
  });
  const gate = createDeviceVoice(ctx, { holdSpeech: () => () => {} });
  const speak = async (id, text) => {
    const target = gate.status().voiceTarget;
    assert.ok(target);
    assert.ok(await gate.command({ action: 'begin', target, id }));
    assert.ok(await gate.command({ action: 'final', target, id, text }));
  };
  gate.bind(current.id);
  const followup = '继续看前面提到的产品';
  await speak('resume-1', followup);
  assert.equal(current.inbox.nextTurn.length, 1);
  assert.equal(voice.agent.inbox.nextTurn.length, 0);
  assert.deepEqual(await inspect(current), before, '仅排队时不能修改当前步骤已声明的工具');
  assert.deepEqual(descriptor(current.session), oldDescriptor);
  const unrelated = createUserMessage({ source: { kind: 'user', rpcId: 'ball-resume-1' },
    content: [{ type: 'text', text: '另一个聊天' }] });
  voice.agent.inbox.splice('next-turn', Infinity, 0, [unrelated]);
  voice.agent.inbox.claim('next-turn', 2);
  assert.deepEqual(await inspect(voice.agent), before, '其他会话的同名请求不能抢走当前聊天的绑定');
  gate.event(current.id, 'turn/start', { turn: 2 });
  const [claimed] = current.inbox.claim('next-turn', 2);
  assert.equal(claimed.source.rpcId, 'ball-resume-1');
  assert.deepEqual(await inspect(current), active, '认领语音的当步就需要切换到实时工具和提示');
  current.session.append('user/message', claimed, { surfaceOp: 'append' });
  assert.equal(utterances(current.session.deriveMessages()).at(-1), '【语音】' + followup);
  assert.deepEqual(await inspect(voice.agent), before);
  assert.deepEqual(voice.agent.session.deriveMessages(), saved, '其他会话的历史保持原样');
  gate.event(current.id, 'turn/end', { turn: 2, reason: { kind: 'completed' } });
  assert.deepEqual(await inspect(current), before, '实时开关仍开启时，语音回合结束也要归还普通工具和提示');
  assert.deepEqual(descriptor(current.session), oldDescriptor);
  assert.deepEqual(current.session.deriveMessages(), [...history, claimed], '不改写旧记录或定稿原文');

  const typed = createUserMessage({ source: { kind: 'user', rpcId: 'manual' }, content: [{ type: 'text', text: '手动提问' }] });
  current.inbox.splice('next-turn', Infinity, 0, [typed]);
  gate.event(current.id, 'turn/start', { turn: 3 });
  current.inbox.claim('next-turn', 3);
  assert.deepEqual(await inspect(current), before, '同一聊天后续手输不继承实时限制');
  await speak('resume-2', '改查平板上的价格');
  assert.deepEqual(await inspect(current), before, '语音补充待认领时不干扰正在执行的普通步骤');
  assert.equal(current.inbox.claim('next-step', 3)[0].source.rpcId, 'ball-resume-2');
  assert.deepEqual(await inspect(current), active);
  gate.reset();
  assert.deepEqual(cancelled, [], '语音补充不能获得原有手输任务的所有权');
  assert.deepEqual(await inspect(current), before);
  gate.bind(current.id);
  await speak('resume-3', '再看看');
  gate.reset();
  current.inbox.claim('next-turn', 4);
  assert.deepEqual(await inspect(current), before, '退出后迟到的认领不能重新绑定实时工具');
  assert.deepEqual(descriptor(current.session), oldDescriptor);
  console.log('OK  复用已有聊天，消息认领才切换实时工具，回合结束恢复，手输和其他会话不受影响');

  await voice.dispose();
  await normal.dispose();
  console.log('OK  实时语音会话隐藏阻塞提问和内嵌浏览器，保留本机工具，普通会话隔离，退出后恢复工具和系统提示');
} finally {
  await ctx.fiber.dispose();
}
