/** 执行平板实际 ArkTS 的断句与发送队列，替换系统语音引擎和回环 HTTP，不启用麦克风。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setImmediate as flush } from 'node:timers/promises';

function source(name) {
  return readFileSync(new URL('../tablet/src/main/ets/' + name + '.ets', import.meta.url), 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
}
function platformSource(name) {
  return readFileSync(new URL('../platform/src/main/ets/' + name + '.ets', import.meta.url), 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
}

let listener, timeout = false, now = 0;
const speechRecognizer = {
  async createEngine() {
    return {
      setListener(value) { listener = value; },
      startListening() { listener.onStart('', ''); },
      finish() { if (!timeout) listener.onComplete('', ''); },
      cancel() {}, shutdown() {},
    };
  },
};
// 显式推进每次断句。引擎超时场景只推进虚拟时钟，避免真实等待。
const speech = platformSource('voice/SystemSpeechRecognizer') + '\n' + platformSource('voice/FloatingVoice');
const audio = {
  SourceType: { SOURCE_TYPE_LIVE: 'live', SOURCE_TYPE_VOICE_COMMUNICATION: 'comm', SOURCE_TYPE_MIC: 'mic' },
  AudioSamplingRate: { SAMPLE_RATE_16000: 16000 }, AudioChannel: { CHANNEL_1: 1 },
  AudioSampleFormat: { SAMPLE_FORMAT_S16LE: 1 }, AudioEncodingType: { ENCODING_TYPE_RAW: 0 },
  getAudioManager: () => ({ getStreamManager: () => audio }),
};
const FloatingVoice = new Function('speechRecognizer', 'HeadsetVoiceController', 'Date', 'HMS_CHUNK_BYTES',
  'audio', 'ReadAloud', 'abilityAccessCtrl', 'hilog',
  stripTypeScriptTypes(speech) + '\nreturn FloatingVoice;')(
  speechRecognizer, { sharedInstance: () => ({ isEnabled: () => false }) },
  { now: () => timeout ? (now += 3000) : now++ }, 640,
  audio, { sharedInstance: () => ({ stop() {} }) },
  { createAtManager: () => ({ requestPermissionsFromUser: async () => ({ authResults: [0] }) }) },
  { info() {}, warn() {} });

const openMic = mic => mic.start({}, assert.fail, assert.fail, assert.fail, assert.fail, assert.fail, assert.fail);

// 真正执行 start()，只模拟麦克风及系统能力。每条路径必须先释放旧录音流再开新流。
for (const [mode, expected] of [
  ['supported', ['live']], ['unsupported', ['mic']], ['query-error', ['mic']],
  ['comm-only', ['comm']], ['live-query-error', ['comm']],
  ['create-error', ['live', 'comm']], ['start-error', ['live', 'release-live', 'comm']],
  ['comm-start-error', ['comm', 'release-comm', 'mic']],
  ['aec-fail', ['live', 'release-live', 'comm', 'release-comm', 'mic']],
  ['cancel-comm', ['live', 'release-live', 'comm', 'release-comm']],
  ['cancel', ['live', 'release-live']], ['all-fail', ['live', 'release-live', 'comm', 'release-comm', 'mic', 'release-mic']],
]) {
  const mic = new FloatingVoice(), calls = [], errors = [], queried = [];
  const inputs = new Map();
  audio.isAcousticEchoCancelerSupported = source => {
    queried.push(source);
    if (mode === 'query-error' || (source === 'live' && mode === 'live-query-error')) throw Error('query');
    if (['comm-only', 'comm-start-error'].includes(mode)) return source === 'comm';
    return mode !== 'unsupported';
  };
  audio.createAudioCapturer = async ({ capturerInfo: { source } }) => {
    calls.push(source);
    if (source === 'live' && mode === 'create-error') throw Error('create');
    return {
      on(event, callback) { if (event === 'readData') inputs.set(source, callback); },
      off() {}, async stop() {},
      async start() {
        if (mode === 'all-fail' || (source !== 'mic' && ['aec-fail', 'cancel-comm'].includes(mode)) ||
            (source === 'comm' && mode === 'comm-start-error') ||
            (source === 'live' && ['start-error', 'cancel'].includes(mode))) throw Error('start');
      },
      async release() {
        calls.push('release-' + source);
        if (mode === 'cancel' || (source === 'comm' && mode === 'cancel-comm')) mic.stop();
      },
    };
  };
  const ok = await mic.start({}, assert.fail, assert.fail, assert.fail, e => errors.push(e), assert.fail, assert.fail);
  await FloatingVoice.micWork;
  assert.equal(ok, !['cancel', 'cancel-comm', 'all-fail'].includes(mode), mode);
  assert.deepEqual(queried, ['supported', 'cancel'].includes(mode) ? ['live'] : ['live', 'comm'], mode);
  assert.deepEqual(calls, expected, mode);
  assert.deepEqual(errors, mode === 'all-fail' ? ['麦克风不可用'] : [], mode);
  if (ok) {
    const received = [];
    mic.feed = (_, data) => received.push(data);
    for (const [source, read] of inputs) read(source);
    assert.deepEqual(received, [expected.at(-1)], '仅当前麦克风的数据可以进入识别器');
  }
  await mic.stop();
}
console.log('OK  按直播、通话、普通麦克风顺序选择音源，释放旧流后再重试，关闭后不重开麦克风');

{
  const first = new FloatingVoice(), next = new FloatingVoice(), trace = [];
  const start = Promise.withResolvers(), release = Promise.withResolvers();
  let input;
  audio.isAcousticEchoCancelerSupported = () => true;
  audio.createAudioCapturer = async () => {
    trace.push('create');
    return {
      on(_, callback) { input = callback; },
      off() { trace.push('off'); throw Error('off'); },
      async start() { trace.push('start'); await start.promise; },
      async stop() { trace.push('stop'); throw Error('stop'); },
      async release() { trace.push('release'); await release.promise; },
    };
  };
  const opening = openMic(first);
  await flush();
  const closing = first.stop();
  assert.equal(first.stop(), closing, '重复关闭复用同一释放任务');
  first.feed = assert.fail;
  input(new ArrayBuffer(640));
  const reopening = openMic(next);
  await flush();
  assert.deepEqual(trace, ['create', 'start', 'off'], '退出立即切断数据，等待在途启动完成');
  start.resolve();
  assert.equal(await opening, false);
  await flush();
  assert.deepEqual(trace, ['create', 'start', 'off', 'stop', 'release'], '停止失败仍释放，新录音不能抢占');
  release.resolve();
  await closing;
  assert.equal(await reopening, true);
  await next.stop();
  assert.deepEqual(trace, [...Array(2)].flatMap(() => ['create', 'start', 'off', 'stop', 'release']));

  const creation = Promise.withResolvers();
  audio.createAudioCapturer = () => creation.promise;
  const late = openMic(first);
  await flush();
  const stopped = first.stop();
  let releases = 0;
  creation.resolve({ start: assert.fail, async release() { releases++; } });
  await stopped;
  assert.equal(await late, false);
  assert.equal(releases, 1, '关闭后才创建完成的录音流直接释放');
  console.log('OK  在途启动、旧回调、重复关闭、释放未完成时重开、迟到创建均按顺序回收');
}

const voice = new FloatingVoice();
const events = [], warnings = [];
const cb = voice.active = {
  speech: () => events.push('begin'), transcript() {}, quiet: () => events.push('quiet'),
  finalText: text => events.push(text), warning: reason => warnings.push(reason), error: assert.fail,
};
const frame = (result, isFinal = false) => listener.onResult('', { result, isFinal });
async function finish(...expected) {
  await voice.next(cb, voice.round);
  assert.deepEqual(events.splice(0), expected);
  assert.equal(voice.active, cb, '一句结束不重启麦克风');
}

await voice.arm(cb);
listener.onEvent('', 1, 'start');
frame('  ');
listener.onEvent('', 3, 'end');
await finish();
frame('打开');
assert.deepEqual(events, ['begin']);
frame('打开计算器');
frame('', true);
assert.equal(voice.round.finalText, '打开计算器');
await finish('begin', '打开计算器');
frame('下一页', true);
await finish('begin', '下一页');
console.log('OK  纯 VAD 和空白不打断任务，第一帧有效文字只通知一次，直接定稿也有句首');

frame('上一页', true);
frame('下一页');
listener.onComplete('', '');
await finish('begin', '上一页\n下一页');
frame('打开设置');
await finish('begin', '打开设置');
timeout = true;
frame('未确认的草稿');
await finish('begin', 'quiet');
timeout = false;
frame('中途失败的草稿');
listener.onError('', 1, 'error');
await finish('begin', 'quiet');
assert.equal(warnings.length, 2);
frame('继续', true);
await finish('begin', '继续');
frame('取消的草稿');
voice.stop();
frame('迟到的结果', true);
listener.onComplete('', '');
assert.deepEqual(events, ['begin', 'quiet']);
console.log('OK  正常完成收口累计文本，超时、识别失败和取消不提交草稿，下一句仍可处理');

const page = platformSource('view/RealtimeBall').split('  build()')[0]
  .replace(/@StorageProp\('[^']+'\) @Watch\('[^']+'\) /g, '')
  .replace(/@Component\s+struct/, 'class').replaceAll('@State ', '') + '}';
const calls = [];
const http = {
  RequestMethod: { POST: 'POST' },
  createHttp: () => ({
    async request(_, { extraData }) {
      const { id, action } = JSON.parse(extraData);
      calls.push(action + '-' + id);
      return { responseCode: id === 'a' && action === 'final' ? 409 : 200 };
    },
    destroy() {},
  }),
};
const storage = {
  get: key => key === 'dshLastHostUrl' ? 'http://127.0.0.1:3000/' : 'test',
  setOrCreate(key, value) {
    assert.equal(key, 'dshRealtimeMicBlocked');
    overlay.micBlocked = value;
    overlay.onMicBlocked();
  },
};
const overlay = new Function('FloatingVoice', 'http', 'AppStorage',
  stripTypeScriptTypes(page) + '\nreturn new RealtimeBall();')(
  FloatingVoice, http, storage);
overlay.target = 'session';
overlay.listening = true;
for (const id of ['a', 'b']) {
  overlay.utteranceId = id;
  overlay.send('begin');
  overlay.send('final', id);
}
await overlay.pending;
assert.deepEqual(calls, ['begin-a', 'final-a', 'begin-b', 'final-b']);
assert.equal(overlay.listening, true);
assert.match(overlay.deliveryWarning, /未确认/);
console.log('OK  前一句提交失败不会清掉后一句或重启收音，后一句成功后仍能看到失败提示');

let stops = 0, listens = 0;
overlay.mic.stop = () => { stops++; };
overlay.listen = () => { listens++; };
storage.setOrCreate('dshRealtimeMicBlocked', true);
assert.equal(stops, 1, '从主窗退出立即停麦，无需等待轮询');
overlay.bind('stale');
assert.equal(listens, 0);
storage.setOrCreate('dshRealtimeMicBlocked', false);
assert.equal(listens, 0, '解除禁止本身不启动麦克风');
overlay.bind('next');
assert.equal(listens, 1);
overlay.exitMode();
assert.equal(stops, 3, '切换和悬浮球退出分别清理一次');
overlay.bind('late');
assert.equal(listens, 1);
overlay.aboutToDisappear();
storage.setOrCreate('dshRealtimeMicBlocked', false);
overlay.bind('gone');
assert.equal(listens, 1);
console.log('OK  主窗和悬浮球退出立即停麦，迟到状态和销毁后的回调不能恢复收音');

// WebApp 可能同时挂在主窗和多个会话窗，只有主窗拥有卡片及其轮询。
{
  const web = source('pages/WebApp');
  const start = web.match(/  private startFloatingBallService\(\): void \{[\s\S]*?\n  \}/)[0];
  const stop = 'if (this.startupMainWindow) { FloatingBallService.stopPolling(); LiveViewService.stopPolling(); }';
  const mounts = web.match(/if \(([^\n]+)\) \{\s+RealtimeBall\(\{ embedded: true \}\)/)[1];
  const calls = [];
  const liveCalls = [];
  const Page = new Function('FloatingBallService', 'LiveViewService', 'return ' + stripTypeScriptTypes(
    'class Page { ' + start + '\n dispose() { ' + stop + ' }\n mounts() { return ' + mounts + '; } }',
  ))({ startPolling(ctx) { calls.push(ctx.id); }, stopPolling() { calls.push('stop'); } },
    { startPolling(ctx) { liveCalls.push(ctx.id); }, stopPolling() { liveCalls.push('stop'); } });
  const pages = ['main', 'session1', 'session2'].map(id => Object.assign(new Page(), {
    startupMainWindow: id === 'main', launchUrl: 'http://127.0.0.1:3100/', realtimeInline: true,
    getUIContext: () => ({ getHostContext: () => ({ id }) }),
  }));
  for (const page of pages) page.startFloatingBallService();
  assert.deepEqual(pages.map(page => page.mounts()), [true, false, false]);
  pages[2].dispose();
  pages[1].dispose();
  assert.deepEqual(calls, ['main']);
  pages[0].dispose();
  assert.deepEqual(calls, ['main', 'stop']);
  console.log('OK  多个会话窗只由主窗挂载卡片和启停轮询');
  const phoneWeb = readFileSync(new URL('../phone/src/main/ets/pages/WebApp.ets', import.meta.url), 'utf8');
  const phoneStart = phoneWeb.match(/  private startFloatingBallService\(\): void \{[\s\S]*?\n  \}/)[0];
  assert.ok(phoneWeb.includes('RealtimeBall({ embedded: true })'), '手机主壳挂载实时操控卡片');
  assert.ok(phoneStart.includes("startPolling(ctx, this.launchUrl, '', true)"), '手机本机接入悬浮球实时状态');
  assert.ok(phoneWeb.includes("'blockRealtimeMic'"), '手机桥接入收音门禁');
  assert.ok(/methodList: \[[^\]]*'blockRealtimeMic'/.test(phoneWeb), '手机桥方法已登记');
  console.log('OK  手机端接入共享实时操控卡片与悬浮球');
}

// 执行实际轮询和语音卡片代码，模拟全屏、电脑模式和平台事件。没有真实定时器或设备。
{
  const platform = file => readFileSync(new URL('../platform/src/main/ets/' + file + '.ets', import.meta.url), 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const service = platform('system/FloatingBall');
  const view = platform('view/FloatingBallOverlay').split('  @Builder')[0]
    .replace(/@Component\s+struct/, 'class').replace(/@StorageProp\([^)]*\) @Watch\('[^']+'\)/g, '')
    .replaceAll('@Prop ', '').replaceAll('@State ', '') + '}';
  const state = new Map([['dshLastHostToken', 'mock-voice'], ['dshPcMode', false]]);
  const auth = [], cards = [], events = {}, targets = [], errors = [], posts = [];
  let desktop = false, launch = 0, closed = 0, enabled = true, realtime = false, active = true;
  let systemBall = false, refuseStop = false;
  const overlap = [];
  const checkVisible = () => {
    const visible = [systemBall, state.get('dshRealtimeCardVisible'), state.get('dshFloatingCustomAlive')];
    if (visible.filter(Boolean).length > 1) overlap.push(visible);
  };
  const controller = {
    async startFloatingBall(p) { systemBall = true; checkVisible(); cards.push(p); },
    async updateFloatingBall(p) { cards.push(p); },
    async stopFloatingBall() {
      if (refuseStop) throw Error('stop failed');
      systemBall = false;
      events.stateChange(2);
    },
    async setFloatingBallVisibilityInApp() { throw Error('unsupported'); },
    on(name, fn) { events[name] = fn; },
  };
  const win = { isInFreeWindowMode: () => desktop, on() {}, off() {} };
  const ctx = { abilityInfo: {}, windowStage: { getMainWindowSync: () => win }, async startAbility() { launch++; } };
  const stubHttp = {
    HttpDataType: { STRING: 0 }, RequestMethod: { GET: 'GET', POST: 'POST' },
    createHttp: () => ({
      async request(url, { header, method }) {
        if (method === 'POST') posts.push(url);
        auth.push(header['x-dshm-token']);
        const status = { enabled, realtime, title: '普通任务', content: '普通状态' };
        if (realtime && auth.at(-1)) Object.assign(status, {
          voiceTarget: 'target', deviceIntent: '打开应用', deviceHint: '执行中', deviceRunning: true,
        });
        return { responseCode: active ? 200 : 503, result: JSON.stringify(status) };
      },
      destroy() {},
    }),
  };
  const [Service, Card] = new Function('http', 'AppStorage', 'floatingBall', 'deviceInfo', 'hilog',
    'setInterval', 'clearInterval', stripTypeScriptTypes(service) + '\n{\n' + stripTypeScriptTypes(view) +
      '\nreturn [FloatingBallService, FloatingBallOverlay]; }')(stubHttp,
    { get: key => state.get(key), setOrCreate: (key, value) => { state.set(key, value); checkVisible(); } },
    { isFloatingBallEnabled: () => true, create: async () => controller,
      FloatingBallTemplate: { NORMAL: 0 }, FloatingBallState: { STOPPED: 2 } },
    { sdkApiVersion: 26 }, { warn: (...args) => errors.push(args) }, () => 1, () => {});
  Service.startPolling(ctx, 'http://127.0.0.1:3100/', 'FloatingBallAbility');
  await flush();
  assert.equal(cards.at(-1).title, '普通任务');
  realtime = true;
  await Service.tick();
  assert.equal(launch, 0);
  assert.equal(systemBall, false);
  assert.equal(state.get('dshRealtimeCardVisible'), true);
  assert.equal(state.get('dshRealtimeInline'), true);
  assert.deepEqual(auth, [undefined, undefined]);
  const card = Object.assign(new Card(), {
    embedded: true, voiceControl: true, onVoiceTarget: key => targets.push(key), onExitMode: () => closed++,
  });
  card.aboutToAppear();
  await Service.tick();
  assert.equal(targets.at(-1), 'target');
  assert.equal(card.title, '打开应用');
  assert.equal(cards.length, 1, '前台卡片显示时不再拉起系统球');
  card.caption = '帮我打开天生会画';
  Service.noteMainBackground();
  await flush();
  assert.equal(state.get('dshRealtimeCardVisible'), false);
  assert.equal(state.get('dshRealtimeInline'), true);
  for (let n = 0; n < 20; n++) await Service.tick();
  assert.ok(auth.slice(2).every(v => v === 'mock-voice'), '全屏子窗缺席时主界面仍持续认证');
  assert.equal(cards.length, 2, '内容不变不重发模板');
  assert.equal(cards.at(-1).content, card.caption);
  Service.noteMainForeground();
  await flush();
  assert.equal(systemBall, false);
  assert.equal(state.get('dshRealtimeCardVisible'), true);
  assert.equal(targets.at(-1), 'target');
  Service.noteMainBackground();
  await flush();
  assert.equal(systemBall, true);
  assert.equal(launch + closed, 0);
  active = false;
  await Service.tick();
  assert.equal(targets.at(-1), '', '状态请求失败立即停麦');
  active = true;
  await Service.tick();
  systemBall = false;
  events.stateChange(2);
  assert.equal(closed, 1);
  assert.equal(posts.length, 0, '用户关闭实时卡片不改普通悬浮球开关');
  enabled = true;
  realtime = false;
  await Service.tick();
  assert.equal(targets.at(-1), '');
  assert.equal(state.get('dshRealtimeInline'), false);
  assert.equal(cards.at(-1).title, '普通任务');
  card.aboutToDisappear();
  desktop = true;
  realtime = true;
  state.set('dshFloatingMainForeground', true);
  refuseStop = true;
  await Service.tick();
  assert.equal(launch, 0, '系统球收起失败不能叠加子窗');
  refuseStop = false;
  await Service.tick();
  await Service.tick();
  assert.equal(launch, 1, '电脑模式最大化时仍只启动一次子窗');
  assert.equal(Service.claimCustomBall(), true);
  assert.equal(auth.at(-1), undefined, '电脑模式只有子窗负责认证');
  assert.equal(state.get('dshRealtimeInline'), false);
  desktop = false;
  await Service.tick();
  assert.equal(state.get('dshRealtimeCardVisible'), false, '切回平板时等待旧子窗销毁');
  assert.equal(state.get('dshRealtimeInline'), true);
  state.set('dshFloatingCustomAlive', false);
  await Service.tick();
  assert.equal(state.get('dshRealtimeCardVisible'), true);
  desktop = true;
  await Service.tick();
  assert.equal(Service.claimCustomBall(), true);
  realtime = false;
  await Service.tick();
  assert.equal(systemBall, false, '退出后子窗尚未销毁，不能提前恢复系统球');
  state.set('dshFloatingCustomAlive', false);
  await Service.tick();
  assert.equal(systemBall, true);
  assert.equal(cards.at(-1).title, '普通任务');
  assert.equal(Service.claimCustomBall(), false, '已退出的异步启动不能再显示子窗');
  enabled = false;
  realtime = true;
  await Service.tick();
  realtime = false;
  await Service.tick();
  assert.equal(systemBall, false, '普通球原先关闭，退出后不主动开启');
  assert.equal(Service.claimCustomBall(), false);
  assert.deepEqual(overlap, [], '所有显示和收起事件中最多一个球可见');
  assert.deepEqual(posts, [], '切换显示不回写普通悬浮球的偏好');
  Service.stopPolling();

  // 手机端没有自绘 Ability：前台内嵌卡片、后台系统闪控球，普通开关仍互不影响。
  desktop = false;
  enabled = false;
  realtime = true;
  active = true;
  launch = 0;
  systemBall = false;
  cards.length = 0;
  targets.length = 0;
  state.set('dshFloatingMainForeground', true);
  state.set('dshFloatingCustomAlive', false);
  state.set('dshRealtimeInline', false);
  state.set('dshRealtimeCardVisible', false);
  Service.startPolling(ctx, 'http://127.0.0.1:3100/', '', true);
  await flush();
  assert.equal(state.get('dshRealtimeInline'), true);
  assert.equal(state.get('dshRealtimeCardVisible'), true);
  assert.equal(systemBall, false);
  const phoneCard = Object.assign(new Card(), {
    embedded: true, voiceControl: true, onVoiceTarget: key => targets.push(key), onExitMode: () => closed++,
  });
  phoneCard.aboutToAppear();
  await Service.tick();
  assert.equal(targets.at(-1), 'target');
  Service.noteMainBackground();
  await flush();
  assert.equal(state.get('dshRealtimeCardVisible'), false);
  assert.equal(systemBall, true);
  assert.equal(cards.at(-1).title, '打开应用');
  Service.noteMainForeground();
  await flush();
  assert.equal(state.get('dshRealtimeCardVisible'), true);
  assert.equal(systemBall, false);
  realtime = false;
  await Service.tick();
  assert.equal(state.get('dshRealtimeInline'), false);
  assert.equal(systemBall, false, '手机普通球原先关闭，退出后不主动开启');
  Service.stopPolling();
  assert.deepEqual(errors, []);
  assert.deepEqual(overlap, [], '手机与平板显示切换都不出现双球');
  console.log('OK  平板前后台、电脑子窗和普通悬浮球始终互斥，切换保持心跳和原偏好；手机内嵌卡片+系统闪控球');
}

// 系统支持“应用内隐藏”时：手机前台预启动隐藏闪控球，切后台只更新文案不再新建（避免后台 start 被拒）。
{
  const platform = file => readFileSync(new URL('../platform/src/main/ets/' + file + '.ets', import.meta.url), 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const service = platform('system/FloatingBall');
  const view = platform('view/FloatingBallOverlay').split('  @Builder')[0]
    .replace(/@Component\s+struct/, 'class').replace(/@StorageProp\([^)]*\) @Watch\('[^']+'\)/g, '')
    .replaceAll('@Prop ', '').replaceAll('@State ', '') + '}';
  const state = new Map([['dshLastHostToken', 'mock-voice'], ['dshFloatingMainForeground', true],
    ['dshFloatingCustomAlive', false], ['dshRealtimeInline', false], ['dshRealtimeCardVisible', false]]);
  let systemBall = false, hiddenInApp = false, starts = 0, updates = 0, foreground = true, realtime = true;
  const cards = [], errors = [], targets = [];
  const controller = {
    async setFloatingBallVisibilityInApp(visible) { if (visible !== false) throw Error('unexpected visible'); hiddenInApp = true; },
    async startFloatingBall(p) { starts++; if (!foreground) throw Error('background start must not happen'); systemBall = true; cards.push(p); },
    async updateFloatingBall(p) { updates++; cards.push(p); },
    async stopFloatingBall() { systemBall = false; },
    on() {},
  };
  const win = { isInFreeWindowMode: () => false, on() {}, off() {} };
  const ctx = { abilityInfo: {}, windowStage: { getMainWindowSync: () => win }, async startAbility() {} };
  const stubHttp = {
    HttpDataType: { STRING: 0 }, RequestMethod: { GET: 'GET', POST: 'POST' },
    createHttp: () => ({
      async request() {
        return { responseCode: 200, result: JSON.stringify({ enabled: false, realtime, title: '空闲', content: '--:--',
          deviceIntent: '打开应用', deviceHint: '执行中', deviceRunning: true, voiceTarget: 'target' }) };
      },
      destroy() {},
    }),
  };
  const [Service, Card] = new Function('http', 'AppStorage', 'floatingBall', 'deviceInfo', 'hilog',
    'setInterval', 'clearInterval', stripTypeScriptTypes(service) + '\n{\n' + stripTypeScriptTypes(view) +
      '\nreturn [FloatingBallService, FloatingBallOverlay]; }')(stubHttp,
    { get: key => state.get(key), setOrCreate: (key, value) => { state.set(key, value); } },
    { isFloatingBallEnabled: () => true, create: async () => controller,
      FloatingBallTemplate: { NORMAL: 0 }, FloatingBallState: { STOPPED: 2 } },
    { sdkApiVersion: 26 }, { warn: (...args) => errors.push(args) }, () => 1, () => {});
  Service.startPolling(ctx, 'http://127.0.0.1:3100/', '', true);
  await flush();
  assert.equal(state.get('dshRealtimeCardVisible'), true);
  const card = Object.assign(new Card(), {
    embedded: true, voiceControl: true, onVoiceTarget: key => targets.push(key), onExitMode: () => {},
  });
  card.aboutToAppear();
  await Service.tick();
  assert.equal(starts, 1, '前台应预启动系统闪控球');
  assert.equal(systemBall, true);
  assert.equal(hiddenInApp, true, '系统球必须在应用内隐藏');
  assert.equal(targets.at(-1), 'target');
  state.set('dshFloatingMainForeground', false);
  Service.noteMainBackground();
  await flush();
  await flush();
  assert.equal(state.get('dshRealtimeCardVisible'), false);
  assert.equal(starts, 1, '切后台只更新，不能再次 start');
  assert.equal(updates, 0, '内容未变不重发模板');
  assert.equal(cards.at(-1).title, '打开应用');
  card.caption = '帮我打开天生会画';
  await Service.tick();
  await Service.tick();
  assert.equal(starts, 1, '后台更新文案不新建系统球');
  assert.ok(updates >= 1, '切后台内容变化应更新闪控球文案');
  assert.equal(cards.at(-1).content, '帮我打开天生会画');
  state.set('dshFloatingMainForeground', true);
  Service.noteMainForeground();
  await flush();
  await flush();
  assert.equal(state.get('dshRealtimeCardVisible'), true);
  assert.equal(starts, 1);
  assert.equal(systemBall, true);
  realtime = false;
  await Service.tick();
  assert.equal(systemBall, false, '退出实时操控应停止系统球');
  assert.equal(state.get('dshRealtimeInline'), false);
  Service.stopPolling();
  assert.deepEqual(errors, []);
  console.log('OK  手机前台预启动隐藏系统球，切后台只更新文案，退出后停止');
}

{
  const releases = [];
  let task;
  const ctx = { abilityInfo: {} };
  const client = new Function('FloatingVoice', 'backgroundTaskManager', 'wantAgent',
    stripTypeScriptTypes(page) + '\nreturn new RealtimeBall();')(FloatingVoice, {
    ContinuousTaskRequest: class {}, BackgroundTaskMode: { MODE_AUDIO_RECORDING: 3 },
    BackgroundTaskSubmode: { SUBMODE_NORMAL_NOTIFICATION: 1 },
    startBackgroundRunning: async () => task.promise, stopBackgroundRunning: async (_, id) => { releases.push(id); },
  }, { getWantAgent: async () => ({}), OperationType: { START_ABILITY: 1 } });
  for (const id of [12, 13]) {
    task = Promise.withResolvers();
    const start = client.keepRecording(ctx, client.generation);
    await flush();
    if (id === 13) client.stopVoice();
    task.resolve({ continuousTaskId: id });
    await start;
    client.stopVoice();
    client.stopVoice();
  }
  assert.deepEqual(releases, [12, 13]);
  console.log('OK  全屏后台录音按任务 ID 释放，关闭后迟到的申请也只回收一次');
}
