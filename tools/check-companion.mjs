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
  assert.ok(companion.buildPrompt('打开设置', 'dry-run').includes('预览'));
  assert.ok(companion.buildPrompt('打开设置', 'guide').includes('禁止执行任何点击'));
  assert.ok(companion.buildPrompt('打开设置', 'drive').includes('「执行」模式'));
  assert.equal(companion.extractAssistantText({
    data: { message: { content: [{ type: 'text', text: '第一步' }, { type: 'tool-call' }, { type: 'text', text: '第二步' }] } },
  }), '第一步\n第二步');

  /* —— 方案A：最早 Freefall 基线，不注入后续 Skydive 路由/图片/额外工具提示 —— */
  assert.equal(companion.gateDecision('dry-run', true, 'computer_zoom')?.code, 'companion_readonly',
    '方案A 只读白名单保持第一版');
  assert.ok(!companion.buildPrompt('打开设置', 'drive').includes('computer_find_text'),
    '方案A prompt 不注入后续 Skydive 工具提示');
  assert.ok(!companion.buildPrompt('打开设置', 'drive').includes('verify_change'),
    '方案A prompt 不注入 verify_change 提示');

  /* —— 宿主路由 + CUA 门禁联动（真实 register 函数，假 ctx/webServer/sessionController） —— */
  const home = join(ROOT, 'dist', 'localtest', `companion-gate-${process.pid}`);
  const workspace = join(home, 'workspace');
  mkdirSync(workspace, { recursive: true });
  writeHostReady(home, 'companion-token');
  const routes = new Map();
  const events = [];
  const created = [];
  const prompts = [];
  const cancels = [];
  const sc = {
    async create(request) {
      created.push(request);
      return { sessionId: 'companion-session-1' };
    },
    async prompt(request, signal) {
      prompts.push({ request, aborted: signal && signal.aborted === true });
      return { accepted: true };
    },
    cancel(request) {
      cancels.push(request);
      return { accepted: true };
    },
  };
  const ctx = {
    webServer: { register(spec) { routes.set(spec.path, spec); } },
    on(name, handler) {
      if (name === 'session/event') events.push(handler);
    },
    get(name) {
      return name === 'sessionController' ? sc : undefined;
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
    const auth = { 'x-dshm-token': 'companion-token' };

    assert.equal((await invoke(statusRoute, fakeReq({}))).status, 401, '无 token 必须 401');
    const initial = await invoke(statusRoute, fakeReq({ headers: auth }));
    assert.equal(initial.status, 200);
    assert.equal(initial.json.armed, false);
    assert.equal(initial.json.mode, 'dry-run');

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
    assert.equal(created.length, 1);
    assert.equal(created[0].cwd, workspace);
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].aborted, false);
    assert.equal(prompts[0].request.sessionId, 'companion-session-1');
    assert.equal(prompts[0].request.mode, 'queue');
    assert.ok(prompts[0].request.requestId.startsWith('companion-'));
    assert.ok(prompts[0].request.content[0].text.includes('[DSHM 语音伴随 · 引导]'));
    assert.ok(prompts[0].request.content[0].text.includes('用户语音指令：帮我打开设置'));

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
    assert.equal(prompts.length, 1, '执行中不得排队或并发提交');

    for (const handler of events) {
      handler({ id: 'companion-session-1' }, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '请点击左上角设置' }] } } });
      handler({ id: 'companion-session-1' }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
    }
    snap = (await invoke(statusRoute, fakeReq({ headers: auth }))).json;
    assert.equal(snap.reply, '请点击左上角设置');
    assert.equal(snap.phase, 'done');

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
    assert.equal(cancels.length, 1);
    assert.equal(cancels[0].sessionId, 'companion-session-1');

    const closed = await invoke(controlRoute, fakeReq({
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'close' }),
    }));
    assert.equal(closed.json.armed, false);
    assert.equal(closed.json.sessionId, '');
    assert.equal(closed.json.phase, 'idle');
    assert.equal(bridge.toolGate('computer_click'), null, '关闭伴随不得残留门禁');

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
    assert.ok(lastPrompt.content[0].text.includes('用户语音指令：看看当前屏幕'));
    bridge.dispose();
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
    overlay: read('entry/src/main/ets/pages/CompanionOverlay.ets'),
    ability: read('entry/src/main/ets/entryability/CompanionAbility.ets'),
    windowHolder: read('entry/src/main/ets/pages/CompanionWindowHolder.ets'),
    webApp: read('entry/src/main/ets/pages/WebApp.ets'),
    readAloud: read('platform/src/main/ets/system/ReadAloud.ets'),
    speechRecognizer: read('entry/src/main/ets/speech/SystemSpeechRecognizer.ets'),
    localPrefs: read('platform/src/main/ets/system/LocalPrefs.ets'),
    phoneWebApp: read('phone/src/main/ets/pages/WebApp.ets'),
    tabletWebApp: read('tablet/src/main/ets/pages/WebApp.ets'),
    phoneShell: read('phone/src/main/ets/mobile/MobileShell.ets'),
    accountMenu: read('dshcompat/src/main/ets/WebAccountMenu.ets'),
    resfileApp: read('hostruntime/src/main/resources/resfile/resources/app/dshm-companion.cjs'),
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
  need(f.moduleEntry.includes('"name": "CompanionAbility"') && f.moduleEntry.includes('CompanionAbility.ets'), 'B1 entry 未声明 CompanionAbility');
  need(f.ability.includes("loadContent('pages/CompanionOverlay'") && f.ability.includes('CompanionWindowHolder.attach(host, host')
    && f.ability.includes("setWindowTitle('DSHM 语音伴随')"),
  'B2 CompanionAbility 未用单窗口承载悬浮条（不应再有锚点窗+子窗）');
  need(f.overlay.includes('/dshm-companion/status') && f.overlay.includes('/dshm-companion/control'), 'B3 悬浮条未接伴随路由');
  need(f.overlay.includes('SystemSpeechRecognizer') && f.overlay.includes('AudioCapturer') && f.overlay.includes("from 'platform'"), 'B4 悬浮条未接系统语音/播报');
  need(f.overlay.includes("postControl('close')") && f.overlay.includes("postControl('stop')"), 'B5 悬浮条缺 stop/close 调用');
  need(f.overlay.includes("detail.indexOf('code=3') === 0") && f.overlay.includes('scheduleAutoFinish')
    && f.overlay.includes('SILENCE_HOLD_MS'), 'B6 悬浮条缺说完自动发送（VAD/静音兜底）');
  need(f.readAloud.includes('static sharedInstance()') && f.readAloud.includes('already initialized'),
    'B7 ReadAloud 未做进程单例/已初始化复用（会退回机械离线音）');
  need(f.readAloud.includes('async setVoice(') && f.readAloud.includes('downloadVoicePack')
    && f.readAloud.includes('readerParams') && f.readAloud.includes('online: offline ? 1 : 0'),
  'B7b ReadAloud 缺音色选择/在线回退/男声下载');
  need(f.overlay.includes("const VOICE_KEYS: string[] = ['female', 'male', 'online']")
    && f.overlay.includes('changeVoice') && f.overlay.includes('loadCompanionVoice')
    && f.localPrefs.includes('PREF_KEY_COMPANION_VOICE') && f.localPrefs.includes('saveCompanionVoice'),
  'B7c 伴随界面缺音色选择/持久化');
  need(f.overlay.includes('tintedMaterial(') && f.overlay.includes('.systemMaterial(this.panelMaterial)')
    && f.overlay.includes('HarmonyColor') && f.overlay.includes('SymbolGlyph'),
  'B7d 伴随界面未完整接入沉浸光感/鸿蒙原生视觉');
  need(f.overlay.includes('this.settingsBar()') && !f.overlay.includes('this.modeSelector()')
    && !f.overlay.includes('this.voiceSelector()'), 'B7e 模式/音色设置未合并为紧凑单栏');
  need(!f.overlay.includes('queueCount') && !f.overlay.includes('routeMessage')
    && !f.overlay.includes('正在执行，点击插话')
    && f.overlay.includes('上一轮还在执行，请先点停止')
    && f.overlay.includes("if (this.phase !== 'done')")
    && f.overlay.includes('forceReleaseSystemSpeech();'),
  'B7j 方案A 悬浮条应移除执行中排队/插话提示并恢复简单单轮状态机');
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
  need(f.overlay.includes('source: audio.SourceType.SOURCE_TYPE_MIC')
    && !f.overlay.includes('SOURCE_TYPE_PLAYBACK_CAPTURE')
    && !f.overlay.includes('SOURCE_TYPE_VOICE_RECOGNITION'),
  'B7o 语音伴随即时收音必须只采话筒，不得采本机播放音频');
  need(f.overlay.includes('const heard: boolean = this.speechHeard;')
    && f.overlay.includes('if (!heard)')
    && f.overlay.includes('recognizer.cancel();'),
  'B7p 语音伴随未丢弃静音/底噪误识别，空输入会继续推送给 Agent');
  need(f.readAloud.includes('state.id !== this.currentRequestId')
    && f.readAloud.includes('readerPlayingId === state.id')
    && f.readAloud.includes("this.currentRequestId = '';")
    && f.readAloud.includes('if (requestId !== this.currentRequestId)'),
  'B7n 语音伴随播报未按当前请求过滤 TextReader 状态（停止/旧轮事件会提前续听并自采）');
  need(f.windowHolder.includes('beginMove') && f.windowHolder.includes('updateMove')
    && f.windowHolder.includes('beginResize') && f.windowHolder.includes('updateResize')
    && f.windowHolder.includes('togglePinned') && f.ability.includes('setWindowTopmost(false)')
    && f.overlay.includes('CompanionWindowHolder.beginMove') && f.overlay.includes('CompanionWindowHolder.beginResize')
    && f.overlay.includes('togglePin'), 'B7h 拖动/缩放/手动置顶未接入');
  need(!f.windowHolder.includes('enterLasso') && !f.windowHolder.includes('shrinkForCapture')
    && !f.windowHolder.includes('restoreLasso') && !f.overlay.includes('startLasso')
    && !f.overlay.includes('finishLasso') && !f.overlay.includes('selectionLayer')
    && !f.overlay.includes('screenshot.capture') && !f.overlay.includes('lassoReady')
    && !f.overlay.includes('pendingImageData'), 'B7k 方案A 应移除圈选截图/图片附件链路');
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
  need(f.webApp.includes("label: '语音伴随'"), 'C2 原生账号菜单缺语音伴随入口');
  need(f.accountMenu.includes('function addCompanion') && f.accountMenu.includes('b.openCompanion()'), 'C3 Web 账号菜单兜底缺语音伴随入口');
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
    ['M7 Web 菜单漏兜底入口', (f) => ({ ...f, accountMenu: f.accountMenu.replace('b.openCompanion();', '') })],
    ['M8 去掉说完自动发送', (f) => ({ ...f, overlay: f.overlay.replace("detail.indexOf('code=3') === 0", "detail.indexOf('code=9') === 0") })],
    ['M9 ReadAloud 退回多实例', (f) => ({ ...f, readAloud: f.readAloud.replace('static sharedInstance(): ReadAloud', 'static otherInstance(): ReadAloud') })],
    ['M10 去掉音色选择', (f) => ({ ...f, overlay: f.overlay.replace("const VOICE_KEYS: string[] = ['female', 'male', 'online']", "const VOICE_KEYS: string[] = []") })],
    ['M11 去掉沉浸光感', (f) => ({ ...f, overlay: f.overlay.replace('.systemMaterial(this.panelMaterial)', '') })],
    ['M12 去掉透明度调节', (f) => ({ ...f, overlay: f.overlay.replace('this.setOpacity(value);', '') })],
    ['M13 设置拆回两栏', (f) => ({ ...f, overlay: f.overlay.replace('this.settingsBar()', 'this.contentPanel()') })],
    ['M14 去掉连续自动收音', (f) => ({ ...f, overlay: f.overlay.replaceAll('this.scheduleAutoListen(', 'this.noopAutoListen(') })],
    ['M15 去掉窗口拖动缩放', (f) => ({ ...f, windowHolder: f.windowHolder.replace('updateResize(dwVp: number, dhVp: number)', 'noopResize()') })],
    ['M16 恢复默认置顶', (f) => ({ ...f, ability: f.ability.replace('await host.setWindowTopmost(false);', 'await host.setWindowTopmost(true);') })],
    ['M17 播报关闭失效', (f) => ({ ...f, overlay: f.overlay.replace('this.closed || !this.speakEnabled', 'this.closed') })],
    ['M18 去掉播报开关入口', (f) => ({ ...f, overlay: f.overlay.replaceAll('this.toggleSpeak()', 'this.togglePin()') })],
    ['M19 方案A 重新引入语音路由队列',
      (f) => ({ ...f, host: f.host.replace('const MODES =', 'const MAX_QUEUE_ITEMS = 8;\nconst MODES =') })],
    ['M19b 方案A 重新引入 find_text 提示',
      (f) => ({ ...f, host: f.host.replace('观察屏幕的唯一方式', 'computer_find_text / verify_change:true / 观察屏幕的唯一方式') })],
    ['M20 播报时仍弹出播放控制条', (f) => ({ ...f, overlay: f.overlay.replace('this.readAloud.start(ctx, clean, true)', 'this.readAloud.start(ctx, clean)') })],
    ['M21 方案A 重新引入圈选截图',
      (f) => ({ ...f, overlay: f.overlay.replace('private speak(text: string): boolean {', 'private startLasso(): void {}\n  private speak(text: string): boolean {') })],
    ['M22 方案A 重新引入排队状态展示',
      (f) => ({ ...f, overlay: f.overlay.replace('@State private speakEnabled: boolean = true;', '@State private speakEnabled: boolean = true;\n  @State private queueCount: number = 0;') })],
    ['M25 语音伴随不再独占识别引擎', (f) => ({ ...f, overlay: f.overlay.replace('forceReleaseSystemSpeech();', '') })],
    ['M26 TextReader 状态不再按当前请求过滤', (f) => ({ ...f, readAloud: f.readAloud.replace('if (state.id.length === 0 || state.id !== this.currentRequestId)', 'if (false)') })],
    ['M27 播报仍启用 TextReader Minibar', (f) => ({ ...f, readAloud: f.readAloud.replace('isMinibarNeeded: false', 'isMinibarNeeded: true') })],
    ['M28 静音误识别仍推送', (f) => ({ ...f, overlay: f.overlay.replace('if (!heard)', 'if (false)') })],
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
