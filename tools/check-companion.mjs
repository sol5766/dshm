#!/usr/bin/env node
/**
 * 门禁：DSHM 语音/屏幕伴随模式（方案 B 第一版，2026-12-22）。
 *
 * 覆盖两类会静默回归的问题：
 *   ① 宿主门禁/会话协议：HTTP 鉴权、模式切换、dry-run/guide 拦截写工具、
 *      ask 走 sessionController + prompt 请求格式、assistant/turn 事件回写、stop/close；
 *   ② 接线：main.js 把 companionGate 交给 CUA、CUA 在 executeTool 前拦截、
 *      entry 模块声明 CompanionAbility、WebView 桥/账号菜单入口、语音识别与播报依赖。
 *
 * 用法：node tools/check-companion.mjs [--self-test]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');
const require = createRequire(import.meta.url);
const SRC = join(ROOT, 'hostcore/app');
const companion = require(join(SRC, 'dshm-companion.cjs'));
const computerControl = require(join(SRC, 'dshm-computer-control.cjs'));
const fastPilot = require(join(SRC, 'dshm-fast-pilot.cjs'));

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function fakeReq({ method = 'GET', url = '/', headers = {}, body = '' }) {
  return {
    method,
    url,
    headers: { host: '127.0.0.1:3120', ...headers },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (body.length > 0) yield Buffer.from(body, 'utf8');
    },
  };
}

function fakeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(code, headers) { this.statusCode = code; this.headers = headers; },
    end(text) { this.body = text; },
  };
}

async function invoke(route, request) {
  const res = fakeRes();
  await route.handler(request, res);
  let json = null;
  try { json = JSON.parse(res.body || 'null'); } catch { json = null; }
  return { status: res.statusCode, json, raw: res.body };
}

function writeHostReady(home, token) {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'host-ready.json'), JSON.stringify({ baseUrl: 'http://127.0.0.1:3120', token }));
}

async function runtimeTests() {
  /* —— 纯函数 —— */
  assert.equal(companion.gateDecision('dry-run', false, 'computer_click'), null, '未武装不得影响普通 CUA');
  assert.equal(companion.gateDecision('dry-run', true, 'computer_get_state'), null, '预览模式允许截图观察');
  assert.equal(companion.gateDecision('dry-run', true, 'computer_click')?.code, 'companion_readonly');
  assert.equal(companion.gateDecision('guide', true, 'computer_type')?.code, 'companion_readonly');
  assert.equal(companion.gateDecision('guide', true, 'computer_future_write')?.code, 'companion_readonly', '新增写工具默认拦截');
  assert.equal(companion.gateDecision('drive', true, 'computer_click'), null, '执行模式放行写操作');
  assert.ok(companion.buildPrompt('打开设置', 'dry-run').includes('[MOSS·预览]'));
  assert.ok(companion.buildPrompt('打开设置', 'guide').includes('[MOSS·引导]'));
  assert.equal(companion.buildPrompt('打开设置', 'drive'), '打开设置', '执行模式用户消息保持原话，不再塞长提示');
  const driveScope = companion.companionScopeText('drive');
  assert.ok(driveScope.includes('computer_get_state({app_ref})') && driveScope.includes('不截屏')
    && driveScope.includes('computer_find_text'),
  'PC MOSS 系统提示精简且基础打开应用不截屏');
  assert.ok(!driveScope.includes('用户语音指令') && driveScope.length < 300, 'PC MOSS 提示不得退回长段落');
  let scopeCleanupCd = false;
  let scopeDeny = null;
  let scopeText = null;
  const fakeScopeAgent = {
    ctx: {
      tools: {
        getAll: () => [{ name: 'computer_click' }, { name: 'read_image' }, { name: 'bash' }, { name: 'run_code' }],
        restrict: (opts) => { scopeDeny = opts; return () => { scopeCleanupCd = true; }; },
      },
      systemPrompt: {
        section: (spec) => { scopeText = spec.text(); return () => {}; },
      },
    },
  };
  const disposeScope = companion.bindCompanionScope(fakeScopeAgent, 'drive', () => {});
  assert.ok(disposeScope && scopeDeny && scopeDeny.deny.includes('bash')
    && !scopeDeny.deny.includes('computer_click') && !scopeDeny.deny.includes('read_image')
    && !scopeDeny.deny.includes('run_code'),
  'PC MOSS 本轮只保留 computer_* 与 read_image 工具，且不为保留 PTC 入口 run_code');
  assert.ok(scopeText && scopeText.includes('computer_get_state({app_ref})'));
  disposeScope();
  assert.equal(scopeCleanupCd, true, '本轮结束必须恢复工具范围');
  assert.equal(companion.extractAssistantText({
    data: { message: { content: [{ type: 'text', text: '第一步' }, { type: 'tool-call' }, { type: 'text', text: '第二步' }] } },
  }), '第一步\n第二步');

  /* —— 方案A：最早 Freefall 基线，不注入后续 Skydive 路由/图片/额外工具提示 —— */
  assert.equal(companion.gateDecision('dry-run', true, 'computer_zoom')?.code, 'companion_readonly',
    '方案A 只读白名单保持第一版');
  assert.ok(companion.companionScopeText('drive').includes('computer_find_text')
    && companion.companionScopeText('drive').includes('非必要不截图'),
    'PC MOSS 基础操作应直通，不强制先截屏识别');
  assert.ok(!companion.companionScopeText('drive').includes('verify_change'),
    '方案A prompt 不注入 verify_change 提示');

  /* P2-1 Fast Pilot：短明确动作才进入快车道；复杂任务直接回退 DSH Agent。 */
  assert.equal(fastPilot.shouldTryFastPilot('点击左上角设置'), true);
  assert.equal(fastPilot.shouldTryFastPilot('在输入框输入 hello 然后回车'), true);
  assert.equal(fastPilot.parseDirectOpenApp('打开浏览器'), '浏览器');
  assert.equal(fastPilot.parseDirectOpenApp('打开设置'), '设置');
  assert.equal(fastPilot.parseDirectOpenApp('打开浏览器搜索资料并总结'), '');
  assert.equal(fastPilot.parseDirectBasicAction('按回车')?.kind, 'enter');
  assert.deepEqual(fastPilot.parseDirectBasicAction('输入你好然后回车'), { kind: 'type_enter', text: '你好' });
  assert.deepEqual(fastPilot.parseDirectBasicAction('在输入框输入 hello'), { kind: 'type', text: 'hello' });
  assert.equal(fastPilot.parseDirectBasicAction('输入密码'), null);
  assert.equal(fastPilot.parseDirectBasicAction('打开设置'), null);
  assert.equal(fastPilot.shouldTryFastPilot('帮我写一个脚本分析代码仓库'), false);
  assert.equal(fastPilot.shouldTryFastPilot('打开浏览器搜索资料并总结'), false);
  const planActions = fastPilot.parseFastPlan('```json\n{"type":"actions","actions":[{"kind":"click","target":{"x":10,"y":20}},{"kind":"type","text":"hello"}],"done":true,"say":"已完成"}\n```');
  assert.equal(planActions.type, 'actions');
  assert.equal(planActions.actions.length, 2);
  assert.equal(planActions.done, true);
  assert.equal(fastPilot.parseFastPlan('{"type":"reply","say":"收到"}').type, 'reply');
  assert.equal(fastPilot.parseFastPlan('{"type":"escalate","reason":"复杂任务"}').type, 'escalate');
  assert.equal(fastPilot.parseFastPlan('{"type":"actions","actions":[{"kind":"shell","text":"rm -rf"}]}').type, 'escalate');
  assert.equal(fastPilot.parseFastPlan('not json').type, 'escalate');
  assert.equal(companion.supportsFastReasoningEffort({ reasoning: { efforts: [{ id: 'off' }] } }), true,
    '模型声明 off 档时允许伴随快速档');
  assert.equal(companion.supportsFastReasoningEffort({ reasoning: { efforts: [{ id: 'low' }] } }), false,
    '模型未声明 off 档时不得启用快速档');
  assert.equal(companion.supportsFastReasoningEffort(null), false, '模型信息缺失时安全回退');
  assert.equal(companion.classifyBusyUtterance('停止').action, 'stop', '执行中明确停止词应取消');
  assert.equal(companion.classifyBusyUtterance('先别点了').action, 'steer', '执行中明确纠偏应 steer');
  assert.equal(companion.classifyBusyUtterance('再问一句').action, 'busy', '非停止/纠偏仍应 busy');
  assert.equal(companion.companionSupported({ DSHM_DEVICE_FORM: 'phone', DSHM_ENTRY_MODULE: 'phone' }), false, '手机不注册PC伴随路由（移动使用MOSS伴随实时操控）');
  assert.equal(companion.companionSupported({ DSHM_DEVICE_FORM: 'tablet', DSHM_ENTRY_MODULE: 'tablet' }), false, '平板不注册PC伴随路由');

  /* —— 宿主路由 + CUA 门禁联动（真实 register 函数，假 ctx/webServer/sessionController） —— */
  const home = join(ROOT, 'dist', 'localtest', `companion-gate-${process.pid}`);
  const workspace = join(home, 'workspace');
  mkdirSync(workspace, { recursive: true });
  writeHostReady(home, 'companion-token');
  const routes = new Map();
  const events = [];
  const claimedHandlers = [];
  const created = [];
  const prompts = [];
  const cancels = [];
  const selections = [];
  let selection = { provider: 'mock-provider', model: 'mock-model', reasoningEffort: 'high' };
  const fastAgent = {
    model: {
      current() { return { ...selection }; },
      select(next) {
        selections.push({ ...next });
        selection = { ...next };
      },
    },
  };
  const sc = {
    async create(request) {
      created.push(request);
      return { sessionId: 'companion-session-1' };
    },
    async resolveAgent() { return { agent: fastAgent }; },
    async prompt(request, signal) {
      prompts.push({ request, aborted: signal && signal.aborted === true, selection: { ...selection } });
      return { accepted: true };
    },
    cancel(request) {
      cancels.push(request);
      return { accepted: true };
    },
  };
  const llm = {
    async resolveModelInfo() { return { reasoning: { efforts: [{ id: 'off' }, { id: 'high' }] } }; },
    async resolveCallConfig() {},
  };
  const ctx = {
    webServer: { register(spec) { routes.set(spec.path, spec); } },
    on(name, handler) {
      if (name === 'session/event') events.push(handler);
      if (name === 'agent/inbox/claimed') claimedHandlers.push(handler);
    },
    get(name) {
      if (name === 'sessionController') return sc;
      if (name === 'llm') return llm;
      return undefined;
    },
  };
  const oldEnv = {
    form: process.env.DSHM_DEVICE_FORM,
    module: process.env.DSHM_ENTRY_MODULE,
    pc: process.env.DSHM_PC_MODE,
  };
  process.env.DSHM_DEVICE_FORM = 'desktop';
  process.env.DSHM_ENTRY_MODULE = 'entry';
  delete process.env.DSHM_PC_MODE;
  try {
    const bridge = companion.registerCompanion(ctx, { home, workspace, diag: () => {} });
    assert.equal(bridge?.supported, true);
    const cua = computerControl.registerComputerControl(ctx, {
      home, diag: () => {}, companionGate: bridge.toolGate,
    });
    assert.equal(cua?.supported, true);
    const statusRoute = routes.get('/dshm-companion/status');
    const controlRoute = routes.get('/dshm-companion/control');
    const toolRoute = routes.get('/dshm-computer-control/tool');
    assert.ok(statusRoute && controlRoute && toolRoute, '注册路由齐全');
    const directCalls = [];
    const fastBridge = fastPilot.registerFastPilot(ctx, {
      home, diag: () => {}, callTool: async (tool, args) => { directCalls.push({ tool, args }); return { shot_seq: 7 }; },
    });
    const openOutcome = await fastBridge.run({ text: '打开设置' });
    assert.equal(openOutcome.status, 'done');
    assert.equal(openOutcome.direct, true, '打开应用必须直通免模型识别');
    assert.equal(directCalls.length, 1);
    assert.equal(directCalls[0].tool, 'computer_get_state');
    assert.deepEqual(directCalls[0].args, { app_ref: { name: '设置' }, skip_window_layout: true });
    assert.equal('include_screenshot' in directCalls[0].args, false, '基础打开应用不得截屏');
    directCalls.length = 0;
    const typeOutcome = await fastBridge.run({ text: '输入你好然后回车' });
    assert.equal(typeOutcome.status, 'done');
    assert.equal(directCalls.length, 2);
    assert.equal(directCalls[0].tool, 'computer_get_state');
    assert.equal(directCalls[0].args.include_screenshot, true, '输入动作只需新鲜帧，不送视觉模型');
    assert.equal(directCalls[1].tool, 'computer_actions');
    assert.equal(directCalls[1].args.shot_seq, 7);
    assert.deepEqual(directCalls[1].args.actions, [
      { kind: 'type', text: '你好' },
      { kind: 'key', text: 'Enter' },
    ]);
    fastBridge.dispose();
    const auth = { 'x-dshm-token': 'companion-token' };

    assert.equal((await invoke(statusRoute, fakeReq({}))).status, 401, '无 token 必须 401');
    const initial = await invoke(statusRoute, fakeReq({ headers: auth }));
    assert.equal(initial.status, 200);
    assert.equal(initial.json.armed, false);
    assert.equal(initial.json.mode, 'drive', 'PC MOSS 默认直接执行（吸收移动端MOSS伴随操作逻辑）');

    const guide = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'mode', mode: 'guide' }),
    }));
    assert.equal(guide.status, 200);
    assert.equal(guide.json.mode, 'guide');
    assert.equal(guide.json.armed, true);
    assert.equal(bridge.toolGate('computer_click')?.code, 'companion_readonly');
    assert.equal(bridge.toolGate('computer_get_state'), null);

    /* CUA HTTP 工具端到端：引导模式下 click 在进入桥前被拦截。 */
    const blocked = await invoke(toolRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'computer_click', args: { target: { x: 10, y: 10 } } }),
    }));
    assert.equal(blocked.status, 200);
    assert.equal(blocked.json.ok, false);
    assert.equal(blocked.json.code, 'companion_readonly');
    assert.equal(blocked.json.action_sent, false);

    const asked = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ask', text: '帮我打开设置' }),
    }));
    assert.equal(asked.status, 200);
    assert.equal(asked.json.ok, true);
    assert.equal(asked.json.phase, 'thinking');
    assert.equal(asked.json.effort, 'off', '模型支持 off 档时伴随会话启用快速档');
    assert.ok(asked.json.latency && typeof asked.json.latency.prompt_ack_ms === 'number'
      && typeof asked.json.latency.first_reply_ms === 'number'
      && typeof asked.json.latency.turn_end_ms === 'number', 'P0-2 伴随状态暴露时延基线');
    assert.equal(prompts[0].selection.reasoningEffort, 'off', '快速档必须在 prompt 进入前生效');
    assert.ok(selections.some((item) => item.provider === 'mock-provider' && item.model === 'mock-model'
      && item.reasoningEffort === 'off'), '快速档只改会话级模型选择');
    assert.equal(created.length, 1);
    assert.equal(created[0].cwd, workspace);
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].aborted, false);
    assert.equal(prompts[0].request.sessionId, 'companion-session-1');
    assert.equal(prompts[0].request.mode, 'queue');
    assert.ok(prompts[0].request.requestId.startsWith('companion-'));
      assert.ok(prompts[0].request.content[0].text.includes('[MOSS·引导] 帮我打开设置'));
    assert.equal(claimedHandlers.length, 1, 'MOSS 应订阅 Agent 领取事件注入短系统提示');
    let claimScopeText = '';
    let claimScopeRestored = false;
    for (const handler of claimedHandlers) {
      handler({
        agent: { id: 'companion-session-1', ctx: {
          tools: { getAll: () => [{ name: 'computer_click' }, { name: 'bash' }], restrict: () => () => { claimScopeRestored = true; } },
          systemPrompt: { section: (spec) => { claimScopeText = spec.text(); return () => {}; } },
        } },
        message: { source: { rpcId: prompts[0].request.requestId } },
      });
    }
    assert.ok(claimScopeText.includes('只观察不操作') && !claimScopeRestored,
      '本轮领取时应注入短系统提示且保持工具范围');

    for (const handler of events) {
      /* 其他会话事件不得污染当前伴随状态。 */
      handler({ id: 'other-session' }, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '别人的回复' }] } } });
    }
    let snap = (await invoke(statusRoute, fakeReq({ headers: auth }))).json;
    assert.equal(snap.reply, '');

    /* 方案A：单轮简单状态机，执行中不排队/不纠偏，直接返回 busy。 */
    const busyAsk = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ask', text: '再问一句' }),
    }));
    assert.equal(busyAsk.status, 409);
    assert.equal(busyAsk.json.code, 'busy');
    assert.equal(prompts.length, 1, '非停止/纠偏指令执行中仍不得并发提交');

    /* P1-1：执行中收音——明确纠偏走核心 mode:'steer'；明确停止词取消当前任务。 */
    const steerAsk = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ask', text: '先别点了' }),
    }));
    assert.equal(steerAsk.status, 200);
    assert.equal(steerAsk.json.phase, 'thinking');
    assert.equal(prompts.length, 2, '纠偏通过 steer 注入当前 turn');
    assert.equal(prompts[1].request.mode, 'steer');
    assert.equal(prompts[1].request.sessionId, 'companion-session-1');
    const stopAsk = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ask', text: '停止' }),
    }));
    assert.equal(stopAsk.status, 200);
    assert.equal(stopAsk.json.phase, 'stopped');
    assert.equal(cancels.length, 1, '执行中停止词取消当前 turn');

    for (const handler of events) {
      handler({ id: 'companion-session-1' }, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '请点击左上角设置' }] } } });
      handler({ id: 'companion-session-1' }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
    }
    assert.equal(claimScopeRestored, true, 'turn/end 必须恢复本轮工具范围');
    snap = (await invoke(statusRoute, fakeReq({ headers: auth }))).json;
    assert.equal(snap.reply, '请点击左上角设置');
    assert.equal(snap.phase, 'done');
    assert.ok(snap.latency.first_reply_ms >= 0 && snap.latency.turn_end_ms >= 0,
      'P0-2 首条回复与回合结束时延已记录');

    const drive = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'mode', mode: 'drive' }),
    }));
    assert.equal(drive.json.mode, 'drive');
    assert.equal(bridge.toolGate('computer_click'), null, '执行模式放行');

    const stopped = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'stop' }),
    }));
    assert.equal(stopped.json.ok, true);
    assert.equal(cancels.length, 2);
    assert.equal(cancels[1].sessionId, 'companion-session-1');

    const closed = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'close' }),
    }));
    assert.equal(closed.json.armed, false);
    assert.equal(closed.json.sessionId, '');
    assert.equal(closed.json.phase, 'idle');
    assert.equal(bridge.toolGate('computer_click'), null, '关闭伴随不得残留门禁');
    assert.equal(closed.json.effort, '', '关闭伴随后快速档状态清零');
    assert.equal(selection.reasoningEffort, 'high', '关闭伴随必须恢复会话原模型档位');

    /* 再次 ask 必须新建会话（close 已清空 sessionId），且只发送纯文本 block。 */
    const again = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ask', text: '看看当前屏幕' }),
    }));
    assert.equal(again.status, 200);
    assert.equal(created.length, 2);
    const lastPrompt = prompts[prompts.length - 1].request;
    assert.equal(lastPrompt.content.length, 1);
    assert.equal(lastPrompt.content[0].type, 'text');
    assert.equal(lastPrompt.content[0].text, '看看当前屏幕');
    assert.equal(selection.reasoningEffort, 'off', '新会话再次启用快速档');
    await bridge.dispose();
    assert.equal(selection.reasoningEffort, 'high', 'dispose 也必须恢复会话原模型档位');
  } finally {
    if (oldEnv.form === undefined) delete process.env.DSHM_DEVICE_FORM; else process.env.DSHM_DEVICE_FORM = oldEnv.form;
    if (oldEnv.module === undefined) delete process.env.DSHM_ENTRY_MODULE; else process.env.DSHM_ENTRY_MODULE = oldEnv.module;
    if (oldEnv.pc === undefined) delete process.env.DSHM_PC_MODE; else process.env.DSHM_PC_MODE = oldEnv.pc;
    rmSync(home, { recursive: true, force: true });
  }
}

function facts() {
  return {
    main: read('hostcore/app/main.js'),
    cua: read('hostcore/app/dshm-computer-control.cjs'),
    host: read('hostcore/app/dshm-companion.cjs'),
    place: read('tools/place-host-app.mjs'),
    sync: read('tools/assert-resfile-sync.mjs'),
    moduleEntry: read('entry/src/main/module.json5'),
    overlay: read('platform/src/main/ets/companion/CompanionOverlay.ets'),
    ability: read('entry/src/main/ets/entryability/CompanionAbility.ets'),
    windowHolder: read('platform/src/main/ets/companion/CompanionWindowHolder.ets'),
    entryOverlayPage: read('entry/src/main/ets/pages/CompanionOverlay.ets'),
    platformIndex: read('platform/src/main/ets/Index.ets'),
    deviceControl: read('hostcore/app/dshm-device-control.cjs'),
    sidebarClient: read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js'),
    entryShortcuts: read('entry/src/main/resources/base/profile/shortcuts_config.json'),
    tabletShortcuts: read('tablet/src/main/resources/base/profile/shortcuts_config.json'),
    phoneShortcuts: read('phone/src/main/resources/base/profile/shortcuts_config.json'),
    tabletModule: read('tablet/src/main/module.json5'),
    phoneModule: read('phone/src/main/module.json5'),
    entryStrings: read('entry/src/main/resources/base/element/string.json'),
    tabletStrings: read('tablet/src/main/resources/base/element/string.json'),
    phoneStrings: read('phone/src/main/resources/base/element/string.json'),
    webApp: read('entry/src/main/ets/pages/WebApp.ets'),
    readAloud: read('platform/src/main/ets/system/ReadAloud.ets'),
    speechRecognizer: read('platform/src/main/ets/voice/SystemSpeechRecognizer.ets'),
    localPrefs: read('platform/src/main/ets/system/LocalPrefs.ets'),
    phoneWebApp: read('phone/src/main/ets/pages/WebApp.ets'),
    tabletWebApp: read('tablet/src/main/ets/pages/WebApp.ets'),
    phoneShell: read('phone/src/main/ets/mobile/MobileShell.ets'),
    accountMenu: read('dshcompat/src/main/ets/WebAccountMenu.ets'),
    resfileApp: read('hostruntime/src/main/resources/resfile/resources/app/dshm-companion.cjs'),
    fastPilot: read('hostcore/app/dshm-fast-pilot.cjs'),
    resfileFastPilot: read('hostruntime/src/main/resources/resfile/resources/app/dshm-fast-pilot.cjs'),
  };
}

function evaluate(f) {
  const fails = [];
  const need = (cond, label) => { if (!cond) fails.push(label); };
  need(f.main.includes("const companion = require('./dshm-companion.cjs');"), 'A1 main.js 未 require dshm-companion.cjs');
  need(/companion\.registerCompanion\(ctx,\s*\{[\s\S]{0,200}?workspace:\s*WORKSPACE_DIR/.test(f.main), 'A2 main.js 未注册伴随服务/未传工作区');
  need(/companionGate:\s*companionBridge/.test(f.main), 'A3 main.js 未把 companionGate 交给 CUA');
  need(f.cua.includes('opts.companionGate') && f.cua.indexOf('companionGate(toolName)') < f.cua.indexOf('const result = await executeTool(toolName, args);'),
    'A4 CUA 门禁必须位于 executeTool 之前');
  need(f.host.includes("path: '/dshm-companion/status'") && f.host.includes("path: '/dshm-companion/control'"), 'A5 伴随路由缺失');
  need(f.host.includes("code: 'companion_readonly'"), 'A6 只读拦截错误码缺失');
  need(f.host.includes('HEARTBEAT_TIMEOUT_MS') && f.host.includes("disarm('heartbeat-timeout')"), 'A7 心跳超时自动解除武装缺失');
  need(!f.host.includes('function classifyUtterance') && !f.host.includes('MAX_QUEUE_ITEMS')
    && !f.host.includes('pendingInterject') && !f.host.includes("setRoute('queue_submitted'")
    && !f.host.includes("setRoute('interject_submitted'")
    && !f.host.includes('function normalizeImagePart') && !f.host.includes("type: 'image'"),
  'A10 方案A 语音伴随仍残留后续新增的语音路由/软队列/纠偏续发/图片附件');
  need(!f.host.includes("'computer_find_text'") && !f.host.includes("'computer_zoom'")
    && !f.host.includes("'computer_wait'") && !f.host.includes('verify_change:true')
    && !f.host.includes('computer_memory') && !f.host.includes('sourceNote')
    && !f.host.includes('这是对当前任务的纠偏/插话'), 'A11 方案A 语音伴随仍残留后续 Skydive 工具/纠偏提示词');
  need(f.place.includes("FILES.push('dshm-companion.cjs')") && f.sync.includes("'dshm-companion.cjs'"), 'A8 resfile 同步清单缺伴随模块');
  need(f.resfileApp.includes('registerCompanion') && f.resfileApp.includes("path: '/dshm-companion/control'"), 'A9 resfile 快照未同步伴随模块');
  need(f.main.includes('dshm-fast-pilot.cjs') && f.main.includes('fastPilot: fastPilotBridge')
    && f.host.includes('opts.fastPilot.run') && f.host.includes('shouldTryFastPilot')
    && f.fastPilot.includes("path: '/dshm-fast-pilot/run'") && f.fastPilot.includes('computer_actions')
    && f.place.includes("FILES.push('dshm-fast-pilot.cjs')") && f.sync.includes("'dshm-fast-pilot.cjs'")
    && f.resfileFastPilot.includes('registerFastPilot'),
  'A16 P2-1 Fast Pilot 接线/快车道/回退/resfile 同步缺失');
  need(f.moduleEntry.includes('"name": "CompanionAbility"') && f.moduleEntry.includes('CompanionAbility.ets'), 'B1 entry 未声明 CompanionAbility');
  need(f.ability.includes("loadContent('pages/CompanionOverlay'") && f.ability.includes('CompanionWindowHolder.attach(host, host')
    && f.ability.includes("setWindowTitle('DSHM MOSS')")
    && f.ability.includes('setWindowPrivacyMode(true)'),
  'B2 CompanionAbility 未用单窗口承载悬浮条或未启用防截屏隐私模式');
  need(f.overlay.includes('/dshm-companion/status') && f.overlay.includes('/dshm-companion/control'), 'B3 悬浮条未接伴随路由');
  need(f.overlay.includes('SystemSpeechRecognizer') && f.overlay.includes('AudioCapturer')
    && f.overlay.includes("from '../system/ReadAloud'") && f.platformIndex.includes("export { CompanionOverlay } from './companion/CompanionOverlay'"), 'B4 悬浮条未接系统语音/播报');
  need(f.overlay.includes("postControl('close')") && f.overlay.includes("postControl('stop')"), 'B5 悬浮条缺 stop/close 调用');
  need(f.overlay.includes("detail.indexOf('code=3') === 0") && f.overlay.includes('scheduleAutoFinish')
    && f.overlay.includes('SILENCE_HOLD_MS'), 'B6 悬浮条缺说完自动发送（VAD/静音兜底）');
  need(f.readAloud.includes('static sharedInstance()') && f.readAloud.includes('already initialized'),
    'B7 ReadAloud 未做进程单例/已初始化复用（会退回机械离线音）');
  need(f.readAloud.includes('async setVoice(') && f.readAloud.includes('downloadVoicePack')
    && f.readAloud.includes('readerParams') && f.readAloud.includes('const READER_TONE: number = 0')
    && f.readAloud.includes('tone: READER_TONE') && f.readAloud.includes('online: 1')
    && f.readAloud.includes("'isBackStage': true")
    && f.readAloud.includes('if (this.isMaleVoice())'),
  'B7b ReadAloud 音色参数不合官方限制（TextReader 仅 tone=0/interaction-broadcast/online=1，MOSS 男声走 Core TTS isBackStage）');
  need(f.overlay.includes("const VOICE_KEYS: string[] = ['female', 'moss', 'online']")
    && f.overlay.includes('changeVoice') && f.overlay.includes('loadCompanionVoice')
    && f.localPrefs.includes('PREF_KEY_COMPANION_VOICE') && f.localPrefs.includes('saveCompanionVoice'),
  'B7c 伴随界面缺音色选择/持久化');
  need(f.overlay.includes('tintedMaterial(') && f.overlay.includes('.systemMaterial(this.capsuleMaterial)')
    && f.overlay.includes('.systemMaterial(this.bubbleMaterial)')
    && f.overlay.includes('.systemMaterial(this.panelMaterial)')
    && f.overlay.includes('HarmonyColor') && f.overlay.includes('HarmonyAppColor')
    && f.overlay.includes('WithTheme(') && f.overlay.includes('SymbolGlyph')
    && f.overlay.includes('this.desktopView()') && f.overlay.includes('this.replyBubble()')
    && f.overlay.includes('this.liveWave()') && f.overlay.includes('this.capsuleBar()')
    && f.overlay.includes('this.settingsPage()') && !f.overlay.includes('MossColor'),
  'B7d 伴随界面未接入鸿蒙语义色/沉浸光感材质/主题统一的桌面胶囊/气泡/设置页');
  need(f.overlay.includes('this.settingsBar()') && !f.overlay.includes('this.modeSelector()')
    && !f.overlay.includes('this.voiceSelector()'), 'B7e 模式/音色设置未合并为紧凑单栏');
  need(!f.overlay.includes('queueCount') && !f.overlay.includes('routeMessage')
    && !f.overlay.includes('正在执行，点击插话')
    && f.overlay.includes('forceReleaseSystemSpeech();')
    && f.overlay.includes("this.phase !== 'done' && this.phase !== 'thinking'")
    && f.overlay.includes("this.phase === 'thinking' && !this.busy")
    && f.overlay.includes('EARLY_PARTIAL_STABLE_MS') && f.overlay.includes('onPartialTranscript')
    && f.overlay.includes('fireEarlyCommand(rawCmd, false)') && f.overlay.includes('fireEarlyCommand(shown, true)')
    && f.overlay.includes('EARLY_STOP_PHRASES')
    && f.host.includes('classifyBusyUtterance') && f.host.includes("decision.action === 'stop'")
    && f.host.includes("cancelActive('stop')") && f.host.includes("mode: 'steer'")
    && f.host.includes('fastPilotRunning'),
  'B7j P1-1 执行中继续收音/partial 高置信短命令/steer 注入接线缺失');
  need(f.overlay.includes('fullDuplex') && f.overlay.includes('toggleFullDuplex')
    && f.overlay.includes('SOURCE_TYPE_VOICE_COMMUNICATION')
    && f.overlay.includes('speechText') && f.overlay.includes('isLikelyEcho')
    && f.overlay.includes('const keepSpeaking: boolean = this.fullDuplex && (this.speaking || this.waitingSpeechEnd)')
    && f.overlay.includes('hit / total >= 0.6')
    && f.readAloud.includes('setFullDuplex') && f.readAloud.includes('? audio.StreamUsage.STREAM_USAGE_VOICE_COMMUNICATION')
    && f.readAloud.includes('audio.StreamUsage.STREAM_USAGE_VOICE_ASSISTANT')
    && f.readAloud.includes("'playType': 0") && f.readAloud.includes("'soundType'") === false
    && f.readAloud.includes("'audioType': 'pcm'") && f.readAloud.includes('writeDuplexData')
    && f.localPrefs.includes('PREF_KEY_COMPANION_FULL_DUPLEX'),
  'B16 P2-2 全双工 3A 链路（VOICE_COMMUNICATION 采集 + PCM AudioRenderer）接线缺失');
  need(f.readAloud.includes('duplexPlayedBytes') && f.readAloud.includes('duplexReceivedBytes')
    && f.readAloud.includes('maybeFinishDuplex') && f.readAloud.includes('startPcmTts')
    && f.readAloud.includes('startLegacyFallback')
    && f.readAloud.includes('duplexTtsComplete') && f.readAloud.includes('setTimeout'),
  'B14b Core TTS 播报结束不得直接信任 onComplete（仅合成完成），需按 PCM 已播放字节判断真正播完');
  need(f.overlay.includes('setFinishHook(') && f.overlay.includes('onSpeechFinished')
    && f.overlay.includes('this.scheduleAutoListen(') && f.overlay.includes('POLL_MS: number = 300'),
  'B7g 连续对话/自动收音/响应提速未接入');
  need(f.readAloud.includes('hideMinibar: boolean = false') && f.readAloud.includes('isMinibarHidden: hideMinibar')
    && f.readAloud.includes('TextReader.hideMinibar()') && f.readAloud.includes('isMinibarNeeded: false')
    && f.overlay.includes('this.readAloud.start(ctx, clean, true)'),
  'B7l 语音伴随播报未关闭系统 TextReader 播放控制条（Minibar）');
  need(f.overlay.includes('this.readAloud.start(ctx, clean, true)')
    && f.overlay.includes('this.cancelRecording();')
    && f.overlay.includes('forceReleaseSystemSpeech();')
    && f.speechRecognizer.includes('export function forceReleaseSystemSpeech')
    && !f.overlay.includes('this.scheduleAutoListen(0);'),
  'B7m 方案A 语音伴随缺播报静默拾音/独占音频，或仍保留推送后立即续听');
  need(f.overlay.includes('source: this.fullDuplex ? audio.SourceType.SOURCE_TYPE_VOICE_COMMUNICATION')
    && f.overlay.includes(': audio.SourceType.SOURCE_TYPE_MIC')
    && !f.overlay.includes('SOURCE_TYPE_PLAYBACK_CAPTURE')
    && !f.overlay.includes('SOURCE_TYPE_VOICE_RECOGNITION'),
  'B7o 语音伴随默认只采话筒；仅全双工实验开关切 VOICE_COMMUNICATION 启用 3A，不得采本机播放音频');
  need(f.overlay.includes('const heard: boolean = this.speechHeard;')
    && f.overlay.includes('if (!heard)')
    && f.overlay.includes('recognizer.cancel();'),
  'B7p 语音伴随未丢弃静音/底噪误识别，空输入会继续推送给 Agent');
  need(f.readAloud.includes('readerStopPromise') && f.readAloud.includes('pendingStop.then(launch)')
    && f.readAloud.includes('const stopTask: Promise<void> = TextReader.stop()'),
  'B15 TextReader stop/start 未串行化（旧 stop 可能晚于新 start 掐断播报）');
  need(f.readAloud.includes('state.id !== this.currentRequestId')
    && f.readAloud.includes('readerPlayingId === state.id')
    && f.readAloud.includes("this.currentRequestId = '';")
    && f.readAloud.includes('if (requestId !== this.currentRequestId)'),
  'B7n 语音伴随播报未按当前请求过滤 TextReader 状态（停止/旧轮事件会提前续听并自采）');
  need(f.windowHolder.includes('beginMove') && f.windowHolder.includes('updateMove')
    && f.windowHolder.includes('static applyCompactMode(') && f.windowHolder.includes('static openSettingsPanel(')
    && f.windowHolder.includes('static closeSettingsPanel(')
    && f.windowHolder.includes('togglePinned') && f.ability.includes('setWindowTopmost(false)')
    && f.overlay.includes('CompanionWindowHolder.beginMove')
    && f.overlay.includes('CompanionWindowHolder.applyCompactMode')
    && f.overlay.includes('CompanionWindowHolder.openSettingsPanel')
    && f.overlay.includes('togglePin'), 'B7h 桌面胶囊拖动/气泡高度布局/设置页展开/手动置顶未接入');
  need(!f.windowHolder.includes('enterLasso') && !f.windowHolder.includes('shrinkForCapture')
    && !f.windowHolder.includes('restoreLasso') && !f.overlay.includes('startLasso')
    && !f.overlay.includes('finishLasso') && !f.overlay.includes('selectionLayer')
    && !f.overlay.includes('screenshot.capture') && !f.overlay.includes('lassoReady')
    && !f.overlay.includes('pendingImageData'), 'B7k 方案A 应移除圈选截图/图片附件链路');
  need(f.host.includes('supportsFastReasoningEffort') && f.host.includes("FAST_REASONING_EFFORT = 'off'")
    && f.host.includes('resolveModelInfo') && f.host.includes('model.select(applied)')
    && f.host.includes('const restored = restoreFastEffort();') && !f.host.includes('.selectModel('),
  'A12 语音伴随快速档（会话级 Thinking OFF + 关闭恢复 + 不写全局默认）接线缺失');
  need(f.overlay.includes('MAX_PREROLL_BYTES') && f.overlay.includes('speechReady')
    && f.overlay.includes('drainingPcm') && f.overlay.includes('const speechWork: Promise<void> = recognizer.start()')
    && f.overlay.includes('audio.createAudioCapturer(options)')
    && f.overlay.includes('Math.ceil(this.pending.length / CHUNK_BYTES) * CHUNK_BYTES')
    && f.overlay.includes('kickPcmDrain'),
  'B12 语音伴随听写启动预录缓冲/尾包补齐缺失（开头字会被吞）');
  need(f.overlay.includes('readableSpeech') && f.overlay.includes('（敏感信息已省略）')
    && f.overlay.includes('（数字已省略）') && f.overlay.includes('const clean: string = this.readableSpeech(text)'),
  'B13 P1-4 播报前隐私过滤缺失（密码/验证码/长数字/链接不应进 TTS）');
  need(f.overlay.includes('SPEECH_MAX_CHARS: number = 9000') && !f.overlay.includes('clean.slice(0, 800)')
    && f.overlay.includes('this.armSpeechWaitdog(clean.length)')
    && f.overlay.includes('SPEECH_WAITDOG_PER_CHAR_MS') && f.overlay.includes('SPEECH_WAITDOG_MAX_MS'),
  'B14 播报被截断修复缺失（不得 800 字截断，watchdog 需按文本长度放宽）');
  need(f.overlay.includes('opacityPercent') && f.overlay.includes('this.setOpacity(value)')
    && f.overlay.includes('Slider(') && f.localPrefs.includes('PREF_KEY_COMPANION_OPACITY')
    && f.localPrefs.includes('saveCompanionOpacity'), 'B7f 伴随界面缺背景透明度调节/持久化');
  need(f.overlay.includes('speakEnabled') && f.overlay.includes('this.toggleSpeak()')
    && f.overlay.includes('speaker_slash') && f.overlay.includes('this.closed || !this.speakEnabled')
    && f.localPrefs.includes('PREF_KEY_COMPANION_SPEAK') && f.localPrefs.includes('saveCompanionSpeak'),
  'B7i 伴随界面缺回复播报开关/持久化');
  need(f.overlay.includes('ReadAloud.sharedInstance()') && f.webApp.includes('ReadAloud.sharedInstance()')
    && f.phoneWebApp.includes('ReadAloud.sharedInstance()') && f.tabletWebApp.includes('ReadAloud.sharedInstance()')
    && f.phoneShell.includes('ReadAloud.sharedInstance()'), 'B8 仍有页面 new ReadAloud() 会重复初始化 TextReader');
  need(f.webApp.includes("'openCompanion': (): string => this.openCompanionFromBridge()")
    && f.webApp.includes('CompanionAbility') && /methodList: \[[\s\S]{0,1200}?'openCompanion'/.test(f.webApp),
  'C1 WebApp 桥/拉起入口或 methodList 缺失');
  need(!f.webApp.includes("label: 'MOSS伴随'") && !f.webApp.includes('dsh_account_moss_'),
    'C2 PC 设置/账号菜单不得保留 MOSS伴随入口');
  need(!f.accountMenu.includes('function addCompanion') && !f.accountMenu.includes("label.textContent = 'MOSS伴随'")
    && !f.accountMenu.includes('b.openCompanion()'), 'C3 PC Web 账号菜单不得保留 MOSS伴随兜底入口');
  need(f.host.includes('preferredSessionId') && f.host.includes('state.external = true;')
    && f.host.includes('if (!state.external || state.ownsTurn) cancelActive(reason);')
    && f.overlay.includes("AppStorage.get<string>('dshActiveSessionId')")
    && f.overlay.includes('body.sessionId = activeSession'),
  'C4 PC MOSS未吸收移动端实时操控做法（当前会话绑定/退出不误停）');
  need(f.entryOverlayPage.includes('SharedCompanionOverlay') && f.platformIndex.includes("export { CompanionOverlay } from './companion/CompanionOverlay'")
    && f.ability.includes("loadContent('pages/CompanionOverlay'"),
  'C5 PC MOSS共享界面/悬浮窗路由缺失');
  for (const [mod, web, shortcuts, strings, modJson] of [
    ['phone', f.phoneWebApp, f.phoneShortcuts, f.phoneStrings, f.phoneModule],
    ['tablet', f.tabletWebApp, f.tabletShortcuts, f.tabletStrings, f.tabletModule],
  ]) {
    need(!web.includes('CompanionOverlay') && !web.includes("'openCompanion'")
      && !web.includes('dshCompanionInline') && web.includes('runRealtimeCompanionAction')
      && web.includes("id === 'companion'"), mod + ' 应只保留改名为MOSS伴随的实时操控，不得出现PC MOSS伴随入口');
    need(shortcuts.includes('"id_companion"') && shortcuts.includes('"dshAction": "companion"')
      && shortcuts.includes('$media:ic_moss_companion') && strings.includes('"shortcut_companion"'),
    mod + ' 桌面快捷方式缺 MOSS伴随/实时操控图标');
    need(!modJson.includes('"name": "CompanionAbility"'), mod + ' 不应使用仅2in1的独立悬浮Ability');
  }
  need(f.entryShortcuts.includes('"id_companion"') && f.entryShortcuts.includes('"dshAction": "companion"')
    && f.entryShortcuts.includes('$media:ic_moss_companion') && f.entryStrings.includes('"shortcut_companion"')
    && f.webApp.includes("id === 'companion'"),
  'C6 PC 桌面快捷方式/启动动作/图标缺 MOSS伴随');
  need(f.host.includes('systemPrompt.section') && f.host.includes("name: 'dshm:moss'") && f.host.includes("name === 'run_code'")
    && f.host.includes("ctx.on('agent/inbox/claimed'") && f.host.includes('tools.restrict({ deny })')
    && f.host.includes('不截屏') && f.host.includes('computer_get_state({app_ref})')
    && !f.host.includes('观察屏幕的唯一方式'), 'C8 PC MOSS 改为移动端式短系统提示且基础打开不截屏');
  need(f.fastPilot.includes('const directApp = parseDirectOpenApp(text);')
    && f.fastPilot.includes('parseDirectBasicAction(text)')
    && f.fastPilot.includes("invokeTool('computer_get_state', { app_ref: { name: directApp }, skip_window_layout: true }")
    && f.fastPilot.includes('direct: true'), 'C9 Fast Pilot 基础打开/输入直通缺失');
  need(f.main.includes('warmComputer:') && f.cua.includes('warm: () =>') && f.cua.includes("['华为浏览器', 'com.huawei.hmos.browser']"),
    'C11 PC MOSS 预热 CUA/华为浏览器别名缺失');
  need(f.host.includes("mode: 'drive',") && f.overlay.includes("@State private mode: string = 'drive';"),
    'C10 PC MOSS 默认模式应为直接执行（与移动端MOSS伴随一致）');
  need(f.sidebarClient.includes('function CompanionFooter') && f.sidebarClient.includes("id: 'dshm-companion'")
    && f.sidebarClient.includes('bridge.openCompanion') && f.sidebarClient.includes('__DSHM_REALTIME_START__') && f.sidebarClient.includes("if (readForm() === 'desktop')")
    && f.sidebarClient.includes("className: 'dshm-moss'")
    && f.sidebarClient.includes("退出MOSS伴随") && f.sidebarClient.includes("开启MOSS伴随")
    && f.sidebarClient.split("M2 10v4m5-9v14M12 2v20M17 7v10m5-8v6").length - 1 >= 2,
  'C7 左侧边栏缺 MOSS伴随直达入口/统一实时操控图标/改名');
  return fails;
}

if (SELF_TEST) {
  const base = facts();
  const clean = evaluate(base);
  if (clean.length > 0) {
    console.error('FAIL：未变异事实没过判据：' + clean.join('；'));
    process.exit(1);
  }
  const mutations = [
    ['M1 CUA 丢掉 companionGate 接线', (f) => ({ ...f, main: f.main.replace('companionGate: companionBridge', 'companionGate: undefined') })],
    ['M2 CUA 门禁挪到 executeTool 之后', (f) => ({ ...f, cua: f.cua.replace(
      "const companionGate = typeof opts.companionGate === 'function' ? opts.companionGate(toolName) : null;",
      "const companionGate = null;") })],
    ['M3 resfile 清单漏伴随模块', (f) => ({ ...f, place: f.place.replace("FILES.push('dshm-companion.cjs');", '') })],
    ['M4 模块漏声明 CompanionAbility', (f) => ({ ...f, moduleEntry: f.moduleEntry.replace('"name": "CompanionAbility"', '"name": "RemovedAbility"') })],
    ['M5 悬浮条漏 close 通知', (f) => ({ ...f, overlay: f.overlay.replaceAll("postControl('close')", "postControl('noop')") })],
    ['M6 WebApp 漏桥方法', (f) => ({ ...f, webApp: f.webApp.replace("'openCompanion': (): string => this.openCompanionFromBridge()", "'xo': () => ''") })],
    ['M7 Web 菜单重新出现 MOSS伴随兜底入口', (f) => ({ ...f, accountMenu: f.accountMenu.replace('function addAbout', 'function addCompanion() {}\\n  function addAbout') })],
    ['M8 去掉说完自动发送', (f) => ({ ...f, overlay: f.overlay.replace("detail.indexOf('code=3') === 0", "detail.indexOf('code=9') === 0") })],
    ['M9 ReadAloud 退回多实例', (f) => ({ ...f, readAloud: f.readAloud.replace('static sharedInstance(): ReadAloud', 'static otherInstance(): ReadAloud') })],
    ['M10 去掉音色选择', (f) => ({ ...f, overlay: f.overlay.replace("const VOICE_KEYS: string[] = ['female', 'moss', 'online']", "const VOICE_KEYS: string[] = []") })],
    ['M11 去掉沉浸光感材质', (f) => ({ ...f, overlay: f.overlay.replace('.systemMaterial(this.capsuleMaterial)', '') })],
    ['M12 去掉透明度调节', (f) => ({ ...f, overlay: f.overlay.replace('this.setOpacity(value);', '') })],
    ['M13 设置拆回两栏', (f) => ({ ...f, overlay: f.overlay.replace('this.settingsBar()', 'this.contentPanel()') })],
    ['M14 去掉连续自动收音', (f) => ({ ...f, overlay: f.overlay.replaceAll('this.scheduleAutoListen(', 'this.noopAutoListen(') })],
    ['M15 去掉窗口气泡高度布局', (f) => ({ ...f, windowHolder: f.windowHolder.replace('static applyCompactMode(mode: number): void', 'static noopResize(mode: number): void') })],
    ['M16 恢复默认置顶', (f) => ({ ...f, ability: f.ability.replace('await host.setWindowTopmost(false);', 'await host.setWindowTopmost(true);') })],
    ['M17 播报关闭失效', (f) => ({ ...f, overlay: f.overlay.replace('this.closed || !this.speakEnabled', 'this.closed') })],
    ['M18 去掉播报开关入口', (f) => ({ ...f, overlay: f.overlay.replaceAll('this.toggleSpeak()', 'this.togglePin()') })],
    ['M19 方案A 重新引入语音路由队列',
      (f) => ({ ...f, host: f.host.replace('const MODES =', 'const MAX_QUEUE_ITEMS = 8;\nconst MODES =') })],
    ['M19b 方案A 重新引入强制截图长提示',
      (f) => ({ ...f, host: f.host.replace('用 computer_* 操作电脑。', '观察屏幕的唯一方式：先调用 computer_get_state（include_screenshot=true）。') })],
    ['M20 播报时仍弹出播放控制条', (f) => ({ ...f, overlay: f.overlay.replaceAll('this.readAloud.start(ctx, clean, true)', 'this.readAloud.start(ctx, clean)') })],
    ['M21 方案A 重新引入圈选截图',
      (f) => ({ ...f, overlay: f.overlay.replace('private speak(text: string): boolean {', 'private startLasso(): void {}\n  private speak(text: string): boolean {') })],
    ['M22 方案A 重新引入排队状态展示',
      (f) => ({ ...f, overlay: f.overlay.replace('@State private speakEnabled: boolean = true;', '@State private speakEnabled: boolean = true;\n  @State private queueCount: number = 0;') })],
    ['M25 语音伴随不再独占识别引擎', (f) => ({ ...f, overlay: f.overlay.replace('forceReleaseSystemSpeech();', '') })],
    ['M26 TextReader 状态不再按当前请求过滤', (f) => ({ ...f, readAloud: f.readAloud.replace('if (state.id.length === 0 || state.id !== this.currentRequestId)', 'if (false)') })],
    ['M27 播报仍启用 TextReader Minibar', (f) => ({ ...f, readAloud: f.readAloud.replace('isMinibarNeeded: false', 'isMinibarNeeded: true') })],
    ['M28 静音误识别仍推送', (f) => ({ ...f, overlay: f.overlay.replace('if (!heard)', 'if (false)') })],
    ['M29 关闭伴随不恢复模型档位', (f) => ({ ...f, host: f.host.replace('const restored = restoreFastEffort();', 'const restored = Promise.resolve();') })],
    ['M30 伴随听写不缓冲预录音频', (f) => ({ ...f, overlay: f.overlay.replaceAll('MAX_PREROLL_BYTES', 'MAX_PREROLL') })],
    ['M31 播报不再过滤敏感信息', (f) => ({ ...f, overlay: f.overlay.replaceAll('this.readableSpeech(text)', 'this.plainText(text)') })],
    ['M32 播报恢复 800 字截断', (f) => ({ ...f, overlay: f.overlay.replace('SPEECH_MAX_CHARS: number = 9000', 'SPEECH_MAX_CHARS: number = 800') })],
    ['M33 TextReader stop/start 不再串行', (f) => ({ ...f, readAloud: f.readAloud.replace('pendingStop.then(launch).catch(launch)', 'launch()') })],
    ['M34 TextReader 重新传非法男声 tone', (f) => ({ ...f, readAloud: f.readAloud.replace('tone: READER_TONE', 'tone: 21') })],
    ['M35 MOSS 男声重新走 TextReader', (f) => ({ ...f, readAloud: f.readAloud.replace('if (this.isMaleVoice()) {', 'if (false) {') })],
    ['M36 Core TTS 不再后台播报', (f) => ({ ...f, readAloud: f.readAloud.replaceAll("'isBackStage': true", "'isBackStage': false") })],
    ['M37 执行中不再继续收音', (f) => ({ ...f, overlay: f.overlay.replace("this.phase !== 'done' && this.phase !== 'thinking'", "this.phase !== 'done'") })],
    ['M38 执行中停止词不再取消', (f) => ({ ...f, host: f.host.replace("if (decision.action === 'stop') {", "if (false) {") })],
    ['M39 执行中纠偏不再 steer', (f) => ({ ...f, host: f.host.replace("mode: 'steer'", "mode: 'queue'") })],
    ['M40 partial 短命令不再提前提交', (f) => ({ ...f, overlay: f.overlay.replace('this.fireEarlyCommand(rawCmd, false);', '') })],
    ['M41 全双工采集退回普通 MIC（失去 3A）', (f) => ({ ...f, overlay: f.overlay.replace('SOURCE_TYPE_VOICE_COMMUNICATION', 'SOURCE_TYPE_MIC') })],
    ['M42 全双工播放流退回普通媒体流（失去 3A）', (f) => ({ ...f, readAloud: f.readAloud.replaceAll('STREAM_USAGE_VOICE_COMMUNICATION', 'STREAM_USAGE_MUSIC') })],
    ['M43 全双工收音轮换时仍 stop 正在播的 TTS', (f) => ({ ...f, overlay: f.overlay.replace('const keepSpeaking: boolean = this.fullDuplex && (this.speaking || this.waitingSpeechEnd)', 'const keepSpeaking: boolean = false') })],
    ['M44 PC MOSS不绑定当前会话', (f) => ({ ...f, host: f.host.replace('state.external = true;', 'state.external = false;') })],
    ['M45 手机快捷方式漏接MOSS伴随', (f) => ({ ...f, phoneWebApp: f.phoneWebApp.replaceAll("id === 'companion'", "id === 'other'") })],
    ['M46 左侧边栏漏MOSS入口', (f) => ({ ...f, sidebarClient: f.sidebarClient.replace("id: 'dshm-companion'", "id: 'dshm-removed'") })],
    ['M47 平板快捷方式漏MOSS', (f) => ({ ...f, tabletShortcuts: f.tabletShortcuts.replace('"dshAction": "companion"', '"dshAction": "other"') })],
    ['M48 基础打开应用重新走截图识别', (f) => ({ ...f, fastPilot: f.fastPilot.replace('const directApp = parseDirectOpenApp(text);', "const directApp = '';") })],
    ['M49 PC MOSS默认退回只读预览', (f) => ({ ...f, host: f.host.replace("mode: 'drive',", "mode: 'dry-run',") })],
    ['M50 设置菜单重新加入MOSS伴随', (f) => ({ ...f, webApp: f.webApp.replace('private launchCompanion()', "private menuMoss(): void { const x = label: 'MOSS伴随'; }\n  private launchCompanion()") })],
    ['M51 PC MOSS 短系统提示未注入', (f) => ({ ...f, host: f.host.replace("name: 'dshm:moss'", "name: 'dshm:removed'") })],
    ['M52 预热 CUA 接线丢失', (f) => ({ ...f, main: f.main.replace('warmComputer:', 'warmOther:') })],
  ];
  for (const [label, mutate] of mutations) {
    const mutated = mutate(base);
    if (mutated === base || evaluate(mutated).length === 0) {
      console.error('FAIL：' + label + ' 未判红');
      process.exit(1);
    }
  }
  await runtimeTests();
  console.log(`OK：check-companion --self-test（${mutations.length} 个变异体判红 + 运行时门禁/会话全链路）`);
  process.exit(0);
}

const fails = evaluate(facts());
if (fails.length > 0) {
  console.error('FAIL：' + fails.join('；'));
  process.exit(1);
}
await runtimeTests();
console.log('OK：语音/屏幕伴随门禁通过（只读拦截、会话协议、三端入口/语音接线、resfile 同步）');
