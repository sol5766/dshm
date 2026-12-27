// 使用真实会话门禁、视觉帧管理及动作编码，替换设备传输。
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { createDeviceFast } from '../hostcore/app/dshm-device-fast.cjs';

const click = { action: 'click', x: 140, y: 110 };
const all = { action: 'hotkey', keys: ['CTRL', 'A'] };
const type = { action: 'type', text: 'visual-test' };
const enter = { action: 'key', key: 'ENTER' };
const pixels = () => new Uint8Array(60000).fill(122);

async function scenario(test) {
  let listener, seq = 0;
  const sid = 'demo', log = [], writes = [], requests = [];
  const scene = { window: '24', geometry: '0,3000,2000,200,100,2200,1500', samples: pixels(), ballRects: [] };
  const view = () => ({ ok: true, ...scene, w: 3000, h: 2000 });
  const io = {
    createHdcSession: () => ({ close() {} }),
    diag: line => log.push(line),
    async captureScreen(_port, opts) {
      requests.push(opts.region);
      return { ...view(), image: Buffer.from('image-demo'), left: 200, top: 100,
        spanX: 2000, spanY: 1400, width: 1000, height: 700, ...scene.viewport };
    },
    async sampleScreen() { return scene.next ? scene.next() : view(); },
    async focusScreen() { return view(); },
    async runShell(_port, cmd, opts) {
      opts.signal.throwIfAborted();
      opts.onDispatch();
      writes.push(cmd);
      await scene.during?.(cmd, opts);
      if (scene.reply) return scene.reply(cmd, opts);
      return { ok: true, output: scene.ack ?? 'No Error\n' };
    },
  };
  const fast = createDeviceFast({ on(_, fn) { listener = fn; } }, io);
  const emit = (type, data) => listener({ id: sid }, { type, data });
  const user = () => emit('user/message', { source: { kind: 'user', rpcId: 'ball-1' }, content: [] });
  const run = (action, p = {}) => {
    const callId = String(++seq);
    emit('tool/call', { callId, name: 'device_' + action });
    return fast.run(1200, { ...p, action, origin: { sessionId: sid, callId } }, {}, null,
      () => assert.fail('不得绕过视觉门禁'));
  };
  const screen = () => run('screen');
  const act = (frameId, ...actions) => run('actions', { frameId, actions });
  user();
  try {
    assert.equal((await fast.run(1200, { action: 'screen' }, {})).code, 'stale_call');
    await test({ screen, act, run, user, scene, fast, writes, requests, sid, log });
    assert.equal(fast.busy, false);
    assert.doesNotMatch(log.join('\n'), /visual-test|image-demo|aW1hZ2UtZGVtbw==/);
  } finally { fast.close(); }
}

await scenario(async ({ screen, act, scene, writes }) => {
  scene.viewport = { left: 0, top: 0, spanX: 3000, spanY: 2000, width: 1280, height: 856 };
  const start = await screen();
  scene.exitRects = [{ left: 15, top: 1683, right: 517, bottom: 1756 }];
  const blocked = await act(start.frameId, { action: 'click', x: 13, y: 735 });
  assert.equal(blocked.reason, 'realtime_exit');
  assert.equal(blocked.action_sent, false);
  assert.equal(writes.length, 0);
  const next = await screen();
  const dock = await act(next.frameId, { action: 'click', x: 13, y: 828 });
  assert.equal(dock.executed, 1);
  assert.deepEqual(writes, ['uitest uiInput click 31 1935']);
  console.log('OK  全屏图片坐标可点到底部 Dock，派发前复核最新退出按钮位置');
});

await scenario(async ({ screen, act, run, requests, writes }) => {
  const first = await screen();
  assert.equal(first.image.data, Buffer.from('image-demo').toString('base64'));
  assert.equal(first.samples, undefined);
  const region = { left: 300, top: 130, right: 800, bottom: 340 };
  const zoom = await run('screen', { frameId: first.frameId, region });
  assert.deepEqual(requests[1], { left: 800, top: 360, right: 1800, bottom: 780 });
  assert.equal((await act(first.frameId, click)).code, 'stale_frame');
  const result = await act(zoom.frameId, click, all, type, enter);
  assert.equal(result.executed, 4);
  assert.ok(result.frameId && result.frameId !== first.frameId && result.frameId !== zoom.frameId);
  assert.deepEqual(writes, ['uitest uiInput click 481 321', 'uitest uiInput keyEvent 2072 2017',
    "uitest uiInput text 'visual-test'", 'uitest uiInput keyEvent 2054']);
  assert.equal((await act(zoom.frameId, click)).code, 'stale_frame');
  assert.equal((await act(result.frameId, click, all, type, enter)).code, 'repeat_blocked');
  assert.equal(writes.length, 4);
});
console.log('OK  真实会话归属、局部放大、物理坐标、四步顺序、动作后新图与重复提交拦截');

await scenario(async ({ screen, act, scene, writes }) => {
  const { frameId } = await screen();
  for (const plan of [[], [click, { ...type, text: 'a\nb' }], [click, { action: 'stroke', points: [[1, 2], null] }],
    [{ ...click, x: 1000 }], [{ action: 'stroke', points: [[50, 40], [1000, 700]] }],
    [{ action: 'scroll', x: 20, y: 80, dy: 99 }]]) {
    assert.equal((await act(frameId, ...plan)).code, 'invalid_plan');
  }
  scene.samples = pixels();
  for (let j = 24; j <= 40; j++) scene.samples.fill(240, j * 300 + 40, j * 300 + 56);
  assert.equal((await act(frameId, click, click)).executed, 2, '无需预采样或独占首步定位');
  const fresh = await screen();
  scene.samples = pixels().fill(240);
  assert.equal((await act(fresh.frameId, click, { ...all, keys: ['CTRL', 'F'] }, type)).executed, 3);
  const before = await screen();
  scene.ballRects = [{ left: 476, top: 310, right: 510, bottom: 350 }];
  assert.equal((await act(before.frameId, click)).reason, 'floating_blocked');
  assert.equal(writes.length, 5);
});
console.log('OK  格式错误整组拒绝，同屏连点和组合编辑不受像素变化影响，保留悬浮球避让');

await scenario(async ({ screen, act, scene, writes, requests }) => {
  const { frameId } = await screen();
  scene.ack = 'startX:201, startY:101, endX:221, endY:141\nfingerCount:1\n' +
    'startX:221, startY:141, endX:261, endY:181\nfingerCount:1\n';
  const stroke = { action: 'stroke', points: [[0, 0], [10, 20], [30, 40]] };
  assert.equal((await act(frameId, stroke, stroke)).executed, 2);
  assert.equal(writes.length, 2);
  assert.equal(writes[0], 'uinput -T -m 201 101 221 141 84 && uinput -T -m 221 141 261 181 84');
  assert.equal(requests.length, 2, '两笔共用一张定位图和一次回图');
});
console.log('OK  多笔短折线从图片坐标映射到物理坐标，整组只回图一次');

// 画猫时被拒的三个原始轨迹，含一次模型给出的总用时。模拟传输，不接触设备。
const outline = [[452,330],[440,295],[446,255],[468,285],[495,302],[520,295],[545,268],[568,300],
  [592,300],[612,278],[612,315],[606,345],[600,380],[588,412],[560,440],[520,450],[488,440],
  [462,412],[450,375],[446,345],[452,330]];
const face = [[450,330],[440,300],[442,260],[455,280],[470,292],[490,300],[510,298],[535,285],
  [550,265],[565,288],[580,300],[600,300],[615,280],[620,310],[612,340],[605,375],[590,405],
  [560,430],[525,442],[490,432],[465,410],[450,375],[444,345],[450,330]];
const path = { action: 'stroke', points: face };
const decoded = cmd => cmd.split(' && ').map(part => part.split(' ').slice(3).map(Number));
function echoStroke(cmd) {
  if (!cmd.startsWith('uinput -T')) return { ok: true, output: 'No Error\n' };
  const output = decoded(cmd).map(([x, y, tx, ty, ms]) =>
    'startX:' + x + ', startY:' + y + ', endX:' + tx + ', endY:' + ty +
    '\nfingerCount:1\nkeepTimeMs:0\nsmoothTimeMs:' + ms + '\n').join('');
  return { ok: true, output };
}
await scenario(async ({ screen, act, scene, writes, requests, log }) => {
  const { frameId } = await screen();
  const invalid = await act(frameId, click, { ...path, points: [...face, [1200, 40]] });
  assert.equal(invalid.step, 2);
  assert.equal(invalid.issue, 'stroke_format');
  assert.equal(writes.length, 0, '后半程坐标越界不得提前发送任何动作');
  const paths = [{ ...path, points: outline }, { ...path, duration_ms: 500 }, path];
  const now = Date.now;
  let clock = now();
  try {
    Date.now = () => clock;
    scene.reply = cmd => { clock += 1800; return echoStroke(cmd); };
    const response = await act(frameId, ...paths, { action: 'scroll', x: 150, y: 310, dx: 0, dy: 100 },
      { action: 'hotkey', keys: ['Ctrl', 'a'] }, type, { action: 'key', key: 'Enter' });
    assert.equal(response.executed, 7);
    assert.ok(response.frameId && response.image);
    assert.ok(clock - now() > 10000, '已开始的长操作不被旧的十秒截止截断');
  } finally { Date.now = now; }
  const segments = writes.filter(cmd => cmd.startsWith('uinput -T')).flatMap(decoded);
  for (const { points, duration_ms } of paths) {
    const part = segments.splice(0, points.length - 1);
    assert.deepEqual(part.map(s => s.slice(0, 4)), points.slice(1).map(([x, y], i) =>
      [201 + points[i][0] * 2, 101 + points[i][1] * 2, 201 + x * 2, 101 + y * 2]));
    assert.equal(part.reduce((sum, s) => sum + s[4], 0), duration_ms ?? part.length * 84);
  }
  assert.deepEqual(segments, []);
  assert.equal(requests.length, 2);
  assert.equal(writes.at(-4), 'uitest uiInput swipe 501 721 501 521');
  assert.ok(log.some(line => line.includes('"executed":7')));
});
console.log('OK  回放 21、24、24 点及 500ms 画猫轨迹，跨批无漏段，超过 10 秒仍完成 7 步且只回图一次');

for (const mode of ['steer', 'window', 'timeout', 'ack']) {
  await scenario(async ({ screen, act, scene, writes, requests, user, log }) => {
    const { frameId } = await screen();
    scene.reply = cmd => {
      if (mode === 'steer') user();
      if (mode === 'window') scene.window = '25';
      if (writes.length === 2) return mode === 'timeout'
        ? { ok: false, error: '命令执行超时' } : { ok: true, output: 'bad ack' };
      return echoStroke(cmd);
    };
    const result = await act(frameId, path, click);
    assert.equal(result.action_sent, true);
    assert.equal(result.reason ?? result.code, mode === 'window' ? 'window_changed' :
      mode === 'steer' ? 'interaction_cancelled' : 'input_unknown');
    assert.equal(writes.length, mode === 'window' || mode === 'steer' ? 1 : 2);
    assert.equal(result.stroke.total, face.length - 1);
    assert.equal(result.stroke.confirmed, decoded(writes[0]).length);
    if (mode === 'timeout' || mode === 'ack') assert.equal(result.stroke.detail, mode);
    assert.equal(requests.length, 1);
    assert.ok(log.some(line => line.includes('"confirmed":' + result.stroke.confirmed)));
    assert.equal((await act(frameId, path)).ok, false);
  });
}
console.log('OK  长笔画中途切窗、改口、超时和异常回执均停止后续派发，报告已确认段数');

for (const mode of ['speech', 'steer', 'window', 'unknown']) {
  await scenario(async ({ screen, act, scene, user, fast, sid, writes, run }) => {
    const { frameId } = await screen();
    scene.during = () => {
      if (mode === 'speech') fast.holdSpeech(sid)();
      if (mode === 'steer') user();
      if (mode === 'window') scene.window = '25';
      if (mode === 'unknown') scene.ack = 'missing ack';
    };
    const result = await act(frameId, click, all, type, enter);
    assert.equal(result.action_sent, true);
    if (mode === 'window') assert.equal(result.reason, 'window_changed');
    else if (mode === 'unknown') assert.equal(result.reason, 'input_unknown');
    else assert.equal(result.code, 'interaction_cancelled');
    assert.equal(writes.length, 1);
    assert.equal((await act(frameId, click)).ok, false);
    assert.equal((await run('tap', { x: 140, y: 110 })).code, 'observe_after_steer');
    assert.equal((await run('swipe', { direction: 'up' })).code, 'observe_after_steer');
    assert.equal(writes.length, 1);
  });
}
await scenario(async ({ screen, act, scene, writes, run, log }) => {
  let samples = 0;
  scene.next = () => { samples++; return { ok: true, ...scene }; };
  const result = await screen();
  await wait(175);
  assert.equal(samples, 0);
  const updated = await act(result.frameId, click);
  assert.equal(updated.executed, 1);
  assert.equal(samples, 0, '图片动作执行前不再额外截屏');
  assert.equal(writes.length, 1);
  await wait(155);
  assert.ok((await run('screen', { wait_ms: 120 })).ok);
  const latest = log.filter(line => line.includes('"action":"screen"')).at(-1);
  assert.equal(JSON.parse(latest.slice('device-fast '.length)).timing_ms.wait_ms, 0);
  assert.equal(samples, 0);
});
console.log('OK  插话、语音、切窗及异常回执均中止后续，决策耗时计入取图间隔');
