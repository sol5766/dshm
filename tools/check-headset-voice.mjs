#!/usr/bin/env node
/**
 * 门禁：DSHM 耳机语音助手（2026-12-23）。
 *
 * 覆盖：
 *   ① 宿主 /dshm-headset/{status,control}：鉴权、开关、心跳、ask 发到指定会话、
 *      turn/start 后才接受 assistant/message、turn/end 生成 replySeq/speechText、disable 取消；
 *   ② 接线：main.js 注册、place-host-app/assert-resfile-sync 清单、三端 WebApp 桥、
 *      设备与连接卡片、三端 manifest 的 audioRecording/audioPlayback、手机原生入口。
 *
 * 用法：node tools/check-headset-voice.mjs [--self-test]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');
const require = createRequire(import.meta.url);
const headset = require(join(ROOT, 'hostcore/app/dshm-headset.cjs'));

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function fakeReq({ method = 'GET', url = '/', headers = {}, body = '' } = {}) {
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
  return { status: res.statusCode, json };
}

async function runtimeTests() {
  assert.equal(headset.speechTextOf('**你好**\n```js\nconst a = 1\n```\n世界'), '你好 世界');
  assert.equal(headset.extractAssistantText({
    data: { message: { content: [{ type: 'text', text: '第一段' }, { type: 'tool_call' }, { type: 'text', text: '第二段' }] } },
  }), '第一段\n第二段');

  const home = join(ROOT, 'dist', 'localtest', `headset-${process.pid}`);
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'host-ready.json'), JSON.stringify({ token: 'headset-token' }));
  const routes = new Map();
  const events = [];
  const prompts = [];
  const cancels = [];
  const sc = {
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
    on(name, handler) { if (name === 'session/event') events.push(handler); },
    get(name) { return name === 'sessionController' ? sc : undefined; },
  };
  const bridge = headset.registerHeadset(ctx, { home, diag: () => {} });
  assert.ok(bridge, 'registerHeadset 返回 bridge');
  const auth = { 'x-dshm-token': 'headset-token' };
  const post = (body) => fakeReq({
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  try {
    const statusRoute = routes.get('/dshm-headset/status');
    const controlRoute = routes.get('/dshm-headset/control');
    assert.ok(statusRoute && controlRoute, '注册 status/control 路由');

    assert.equal((await invoke(statusRoute, fakeReq())).status, 401, '无 token 必须 401');
    const initial = await invoke(statusRoute, fakeReq({ headers: auth }));
    assert.equal(initial.status, 200);
    assert.equal(initial.json.enabled, false);
    assert.equal(initial.json.phase, 'idle');

    const askDisabled = await invoke(controlRoute, post({
      action: 'ask', text: '你好', sessionId: 'session-a',
    }));
    assert.equal(askDisabled.status, 409);
    assert.equal(askDisabled.json.code, 'disabled');

    const enabled = await invoke(controlRoute, post({ action: 'enable' }));
    assert.equal(enabled.status, 200);
    assert.equal(enabled.json.enabled, true);

    const noSession = await invoke(controlRoute, post({ action: 'ask', text: '你好' }));
    assert.equal(noSession.status, 400);
    assert.equal(noSession.json.code, 'no_session');

    const asked = await invoke(controlRoute, post({
      action: 'ask', text: '帮我运行测试', sessionId: 'session-a', sessionTitle: '会话 A',
    }));
    assert.equal(asked.status, 200);
    assert.equal(asked.json.ok, true);
    assert.equal(asked.json.phase, 'thinking');
    assert.equal(asked.json.sessionId, 'session-a');
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].request.sessionId, 'session-a');
    assert.equal(prompts[0].request.mode, 'queue');
    assert.equal(prompts[0].request.content[0].text, '帮我运行测试');

    const busy = await invoke(controlRoute, post({
      action: 'ask', text: '再问一句', sessionId: 'session-a',
    }));
    assert.equal(busy.status, 409);
    assert.equal(busy.json.code, 'busy');

    /* 其他会话与 turn/start 之前的 assistant/message 不得污染当前状态。 */
    for (const handler of events) {
      handler({ header: { id: 'session-b' } }, { type: 'turn/start', data: { turn: 1 } });
      handler({ header: { id: 'session-b' } }, {
        type: 'assistant/message',
        data: { message: { content: [{ type: 'text', text: '别人的回复' }] } },
      });
      handler({ header: { id: 'session-a' } }, {
        type: 'assistant/message',
        data: { message: { content: [{ type: 'text', text: '旧轮次回复' }] } },
      });
    }
    let snap = (await invoke(statusRoute, fakeReq({ headers: auth }))).json;
    assert.equal(snap.phase, 'thinking');
    assert.equal(snap.reply, '');

    for (const handler of events) {
      handler({ header: { id: 'session-a' } }, { type: 'turn/start', data: { turn: 7 } });
      handler({ header: { id: 'session-a' } }, {
        type: 'assistant/message',
        data: { message: { content: [{ type: 'text', text: '**完成**，请查看结果。' }] } },
      });
      handler({ header: { id: 'session-a' } }, { type: 'turn/end', data: { reason: { kind: 'completed' } } });
    }
    snap = (await invoke(statusRoute, fakeReq({ headers: auth }))).json;
    assert.equal(snap.phase, 'done');
    assert.equal(snap.replySeq, 1);
    assert.equal(snap.speechText, '完成，请查看结果。');
    assert.equal(snap.reply.includes('**完成**'), true);

    const phaseSpeak = await invoke(controlRoute, post({ action: 'phase', phase: 'speaking' }));
    assert.equal(phaseSpeak.status, 200);
    assert.equal(phaseSpeak.json.phase, 'speaking');
    const phaseIdle = await invoke(controlRoute, post({ action: 'phase', phase: 'idle' }));
    assert.equal(phaseIdle.status, 200);
    assert.equal(phaseIdle.json.phase, 'idle');

    const asked2 = await invoke(controlRoute, post({
      action: 'ask', text: '第二轮', sessionId: 'session-a',
    }));
    assert.equal(asked2.status, 200);
    const disabled = await invoke(controlRoute, post({ action: 'disable' }));
    assert.equal(disabled.status, 200);
    assert.equal(disabled.json.enabled, false);
    assert.equal(cancels.length, 1, 'disable 应取消在途语音轮次');
    assert.equal(cancels[0].sessionId, 'session-a');
    assert.equal(bridge.status().enabled, false);
  } finally {
    bridge.dispose();
    rmSync(home, { recursive: true, force: true });
  }
}

function facts() {
  const manifests = ['entry', 'tablet', 'phone'].map((m) => read(`${m}/src/main/module.json5`));
  return {
    main: read('hostcore/app/main.js'),
    host: read('hostcore/app/dshm-headset.cjs'),
    place: read('tools/place-host-app.mjs'),
    sync: read('tools/assert-resfile-sync.mjs'),
    resfile: read('hostruntime/src/main/resources/resfile/resources/app/dshm-headset.cjs'),
    controller: read('platform/src/main/ets/voice/HeadsetVoiceController.ets'),
    speech: read('platform/src/main/ets/voice/HeadsetSpeechRecognizer.ets'),
    readAloud: read('platform/src/main/ets/system/ReadAloud.ets'),
    index: read('platform/src/main/ets/Index.ets'),
    entryWeb: read('entry/src/main/ets/pages/WebApp.ets'),
    tabletWeb: read('tablet/src/main/ets/pages/WebApp.ets'),
    phoneWeb: read('phone/src/main/ets/pages/WebApp.ets'),
    phoneShell: read('phone/src/main/ets/mobile/MobileShell.ets'),
    panel: read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js'),
    manifests,
  };
}

function evaluate(f) {
  const fails = [];
  const need = (cond, label) => { if (!cond) fails.push(label); };
  need(f.main.includes("const headset = require('./dshm-headset.cjs');"), 'A1 main.js 未 require dshm-headset.cjs');
  need(f.main.includes('headset.registerHeadset(ctx'), 'A2 main.js 未注册 headset 服务');
  need(f.host.includes("path: '/dshm-headset/status'") && f.host.includes("path: '/dshm-headset/control'"), 'A3 耳机语音路由缺失');
  need(f.place.includes("FILES.push('dshm-headset.cjs')"), 'A4 place-host-app 清单缺 dshm-headset.cjs');
  need(f.sync.includes("'dshm-headset.cjs'"), 'A5 assert-resfile-sync 清单缺 dshm-headset.cjs');
  need(f.resfile.includes('registerHeadset'), 'A6 resfile 快照未同步耳机语音模块');
  need(f.controller.includes("on('play'") && f.controller.includes("on('pause'"), 'B1 控制器未注册 AVSession play/pause');
  need(f.controller.includes("avSession") && f.controller.includes('setAVMetadata'), 'B2 控制器未按 AVSession 规范设置元数据');
  need(f.controller.includes('releaseForVoice()') && f.readAloud.includes('releaseForVoice()') && f.readAloud.includes('await TextReader.release()'), 'B3 未在进入耳机模式前释放 TextReader AVSession');
  need(f.controller.includes('textToSpeech.createEngine') && !f.controller.includes('TextReader.init'), 'B4 耳机模式播报必须走 Core TTS，不能 init TextReader');
  need(f.controller.includes('MODE_AUDIO_RECORDING') && f.controller.includes('MODE_AUDIO_PLAYBACK'), 'B5 未按阶段申请录音/播放长时任务');
  need(f.controller.includes('REASON_OLD_DEVICE_UNAVAILABLE') && f.controller.includes("routing.on('deviceChange'"), 'B6 缺音频路由/佩戴保护');
  need(f.controller.includes("postControl('ask'") && f.controller.includes('dshActiveSessionId'), 'B7 未发送当前选中会话');
  need(f.speech.includes('speechRecognizer.createEngine') && f.speech.includes('writeAudio'), 'B8 耳机听写识别层缺失');
  need(f.controller.includes('MAX_PREROLL_BYTES') && f.controller.includes('speechReady') && f.controller.includes('kickPcmDrain')
    && f.controller.includes('listening ready capture='), 'B10 耳机听写未先启动录音并做引擎预录缓冲（开头 2-4 字会丢）');
  need(f.controller.includes('Math.ceil(this.pendingPcm.length / CHUNK_BYTES) * CHUNK_BYTES') && f.controller.includes('padded.set(this.pendingPcm, 0)'),
    'B11 耳机听写收尾未补齐不足 640B 的 PCM 尾包');
  need(f.index.includes('HeadsetVoiceController'), 'B9 platform 未导出耳机语音控制器');
  for (const [i, manifest] of f.manifests.entries()) {
    const name = ['entry', 'tablet', 'phone'][i];
    need(/"backgroundModes":\s*\[[^\]]*"audioPlayback"/s.test(manifest), `${name} backgroundModes 缺 audioPlayback`);
    need(/"backgroundModes":\s*\[[^\]]*"audioRecording"/s.test(manifest), `${name} backgroundModes 缺 audioRecording`);
  }
  for (const [name, text] of [['entry', f.entryWeb], ['tablet', f.tabletWeb], ['phone', f.phoneWeb]]) {
    need(text.includes("'headsetVoiceState'") && text.includes("'headsetVoiceToggle'"), `${name} WebApp 缺耳机语音桥`);
    need(/methodList:\s*\[[^\]]*'headsetVoiceState'[^\]]*'headsetVoiceToggle'/s.test(text), `${name} WebApp methodList 缺桥方法`);
  }
  need(f.phoneShell.includes('HeadsetVoiceController') && f.phoneShell.includes("dshActiveSessionId") && f.phoneShell.includes('headsetVoiceText'), 'C1 手机原生 DSH UI 缺耳机语音入口/活动会话同步');
  need(f.panel.includes('function HeadsetVoiceCard') && f.panel.includes("'耳机语音'") && f.panel.includes('headsetVoiceToggle'), 'C2 设备与连接面板缺耳机语音卡片');
  need(f.panel.includes('jsx(HeadsetVoiceCard, null)'), 'C3 设备与连接 controlPane 未挂耳机语音卡片');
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
    ['M1 main.js 漏注册', (f) => ({ ...f, main: f.main.replace("headset.registerHeadset(ctx", 'noop(ctx') })],
    ['M2 漏 Web 桥', (f) => ({ ...f, phoneWeb: f.phoneWeb.replaceAll('headsetVoiceState', 'removedVoiceState') })],
    ['M3 漏卡片', (f) => ({ ...f, panel: f.panel.replace('jsx(HeadsetVoiceCard, null)', 'null') })],
    ['M4 phone 缺 audioRecording', (f) => ({ ...f, manifests: [f.manifests[0], f.manifests[1], f.manifests[2].replace('"audioRecording",', '')] })],
    ['M5 删掉预录缓冲', (f) => ({ ...f, controller: f.controller.replaceAll('kickPcmDrain', 'drainRemoved') })],
    ['M6 删掉尾包补齐', (f) => ({ ...f, controller: f.controller.replace('Math.ceil(this.pendingPcm.length / CHUNK_BYTES) * CHUNK_BYTES', 'this.pendingPcm.length') })],
  ];
  for (const [label, mutate] of mutations) {
    const mutated = mutate(base);
    if (mutated === base || evaluate(mutated).length === 0) {
      console.error('FAIL：' + label + ' 未判红');
      process.exit(1);
    }
  }
  await runtimeTests();
  console.log(`OK：check-headset-voice --self-test（${mutations.length} 个变异体判红 + 运行时路由/会话全链路）`);
  process.exit(0);
}

const fails = evaluate(facts());
if (fails.length > 0) {
  console.error('FAIL：' + fails.join('；'));
  process.exit(1);
}
await runtimeTests();
console.log('OK：耳机语音门禁通过（宿主路由/会话/三端桥/设备与连接卡片/后台模式）');
