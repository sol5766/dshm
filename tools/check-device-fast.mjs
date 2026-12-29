/** 无线调试快速执行回归。全程使用内存会话、布局和模型，不连接设备。 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as flush } from 'node:timers/promises';
import { createDeviceFast } from '../hostcore/app/dshm-device-fast.cjs';

const goal = '请拖动演示文档的滑块到就绪，然后点击下一页';
const plan = { when_text: '就绪', page_button: '下一页' };
const drag = { action: 'swipe', snapshotId: 's1', anchor_text: '演示文档', x1: 30, y1: 95, x2: 210, y2: 95 };
const text = (value, bounds) => ({ text: value, bounds, type: 'Text' });
function frame(i, { ready = true } = {}) {
  return {
    ok: true, snapshotId: 's' + i, capturedAt: Date.now(), page: 'Index', bundle: 'demo',
    window: { id: '5', bounds: '[0,0][300,300]' },
    nodes: [
      text('演示文档', '[0,0][120,30]'), text(i > 3 ? '第 2 页' : '第 1 页', '[0,35][100,65]'),
      { type: 'Slider', bounds: '[10,80][260,110]' }, text(i > 2 && ready ? '就绪' : '调整中', '[0,120][120,140]'),
      { ...text('下一页', '[10,160][150,200]'), clickable: true, type: 'Button' },
      { ...text('标记 0', '[10,220][150,260]'), clickable: true, type: 'Button' },
    ],
  };
}

async function scenario(options = {}, exercise) {
  let listener, seq = 0, reads = 0, ordinary = 0, requests = 0;
  const sid = 'session';
  const http = new EventEmitter();
  const actions = [], phases = [], configs = [], logs = [], queries = [], tapModes = [];
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const ctx = {
    on(type, f) { assert.equal(type, 'session/event'); listener = f; },
    llm: {
      async prepareCall(config, signal, configure) {
        requests++;
        phases.push('prepare');
        const effort = options.effort ?? 'off';
        const selected = configure(Object.freeze({ maxTokens: config.maxTokens }), {
          reasoning: { defaultEffort: 'high', efforts: [{ id: 'high' }, { id: effort }] },
        });
        return { config: { ...config, ...selected }, async *stream(args) {
          configs.push(args);
          await started.promise; // 预测被父动作放行，若串行等待模型，测试无法通过。
          if (options.late) await release.promise;
          phases.push('prediction');
          if (options.modelError) throw Error('provider failed');
          if (options.reasoning) yield { type: 'reasoning-delta', text: 'unexpected' };
          yield { type: 'text-delta', text: JSON.stringify(options.plan ?? plan) };
          yield { type: 'finish', reason: { kind: 'stop' } };
        } };
      },
    },
  };
  const io = {
    getExitRect: () => options.exitRect,
    refreshFrame: options.refreshFrame,
    diag(line) { logs.push(line); },
    createHdcSession: () => ({ close() {} }),
    async observe(_port, opts) {
      const f = frame(++reads, options);
      await options.onRead?.(reads, opts);
      options.change?.(f, reads);
      return f;
    },
    async runShell(port, command, opts) {
      if (!command.startsWith('hidumper ')) {
        actions.push({ port, command });
        opts.onDispatch?.();
        return options.shellReply;
      }
      queries.push(command);
      return options.denied ? { ok: false, error: 'Permission denied' } :
        { ok: true, output: (options.windows || '') + 'Focus window: 5' };
    },
    async swipe(_port, params, opts) {
      options.onSwipe?.(params);
      opts.onDispatch();
      actions.push('swipe');
      phases.push('swipe');
      started.resolve();
      if (options.hold) await release.promise;
      await flush();
      phases.push('swipe-return');
      return { ok: true };
    },
    async tap(port, target, opts) {
      opts.onDispatch?.();
      actions.push(target);
      // 底层 tap 若两处都拿不到双击配置，会再次读树查询无障碍状态。
      tapModes.push(target.doubleClick ?? opts.accessibilityDoubleTap);
      if (options.onTap) await options.onTap(opts);
      return { ok: !options.tapUnknown };
    },
  };
  const fast = createDeviceFast(ctx, io);
  const route = { provider: 'local', model: 'fixture' };
  const session = { header: { id: sid }, requestContext: () => options.reused ? route : undefined };
  const emit = (type, data) => listener(session, { type, data });
  const user = value => emit('user/message', { content: [{ type: 'text', text: value }] });
  function invoke(p, callId) {
    return fast.run(5010, { ...p, origin: { sessionId: sid, callId } }, {}, http, (opts, params) => {
      if (options.ordinary) return options.ordinary(opts, params);
      ordinary++;
    });
  }
  function run(p = drag) {
    const callId = 'call-' + ++seq;
    emit('tool/call', { name: 'device_' + p.action, callId });
    return invoke(p, callId);
  }
  try {
    user(options.goal ?? goal);
    if (!options.reused) emit('request/context', route);
    if (!options.noObserve) assert.equal((await run({ action: 'observe' })).snapshotId, 's1');
    const result = await (exercise ? exercise({
      run, invoke, started, release, user, http, emit, holdSpeech: () => fast.holdSpeech(sid), takeMove: fast.takeBallMove,
    }) : run());
    release.resolve();
    await flush();
    assert.equal(ordinary, 0, '快速路径失败不能重放为普通操作');
    assert.equal(http.listenerCount('close'), 0);
    assert.equal(fast.busy, false);
    return { result, requests, configs, actions, phases, logs, reads, queries, tapModes };
  } finally {
    release.resolve();
    fast.close();
  }
}

{
  const windows = 'DshFloatingBall      0     27315   200   1001 102  0    122  0     [ 38  146  128  60 ] [ 0    0 ]\n';
  const { actions, result, queries, reads } = await scenario({ windows }, async s => {
    assert.equal(s.takeMove(), false); // 悬浮球已上线。
    const r = await s.run({ action: 'tap', snapshotId: 's1', text: '下一页' });
    assert.equal(s.takeMove(), true);
    assert.equal(s.takeMove(), false);
    return r;
  });
  assert.equal(result.code, 'floating_blocked');
  assert.deepEqual(actions, []);
  assert.equal(reads, 1);
  assert.equal(queries.length, 1, '悬浮球在线时只查一次窗口表');
  assert.match(queries[0], /WindowManagerService .*'-a'/);
  const auto = await scenario({ windows });
  assert.equal(auto.result.follow_up.status, 'floating_blocked');
  assert.deepEqual(auto.actions, ['swipe']);
  const ordinary = await scenario({ windows, ordinary: opts => opts.blocked(80, 180) }, s => {
    s.takeMove();
    return s.run({ action: 'tap', x: 80, y: 180 });
  });
  assert.equal(ordinary.result.code, 'floating_blocked');
  console.log('OK  置顶球遮挡点击和自动翻页时不下发触摸，请求换边且不重放');
}

{
  const windows = 'dshmdebug0 0 7000 5 1 1 0 118 0 [ 0 78 3000 1793 ] [ 0 0 ] [ 1 1 0.5 0.5 ]\n';
  const exitRect = { left: 8, top: 813, right: 265, bottom: 851, vw: 1536, vh: 909 };
  const ordinary = opts => {
    assert.equal(opts.blocked(32, 1930), null, '下方 Dock 未被退出按钮覆盖');
    return opts.blocked(32, 1718);
  };
  const test = await scenario({ windows, exitRect, ordinary }, s => s.run({ action: 'tap', x: 32, y: 1718 }));
  assert.equal(test.result.code, 'realtime_exit');
  assert.equal(test.result.action_sent, false);
  const scoped = { left: 10, top: 160, right: 150, bottom: 200, vw: 300, vh: 300 };
  const small = windows.replace('0 78 3000 1793', '0 0 300 300');
  const byText = await scenario({ windows: small, exitRect: scoped },
    s => s.run({ action: 'tap', snapshotId: 's1', text: '下一页' }));
  assert.equal(byText.result.code, 'realtime_exit');
  assert.deepEqual(byText.actions, []);
  console.log('OK  实时退出按钮阻止普通和快照点击，系统任务栏仍可正常点击');
}

for (const effort of ['off', 'none']) {
  const { result, requests, configs, actions, phases } = await scenario({ effort });
  assert.equal(result.follow_up?.status, 'page_verified');
  assert.equal(requests, 1);
  assert.deepEqual(phases, ['prepare', 'swipe', 'prediction', 'swipe-return']);
  assert.deepEqual(actions, ['swipe', { x: 80, y: 180, doubleClick: false }]);
  const [args] = configs;
  assert.equal(args.reasoningEffort, effort);
  assert.equal(args.tools, undefined);
  assert.deepEqual(JSON.parse(args.messages[0].content[0].text), { instruction: goal, action: 'device_swipe' });
}
console.log('OK  真实配置回调关闭思考、预测与拖动并行、单次翻页并复核');

const endpoint = { action: 'swipe', snapshotId: 's1', anchor_text: '演示文档' };
const sliderGoal = edge => '请把演示文档的滑块拖到' + edge + '，看到就绪后点击下一页';
for (const [edge, input, x1, x2] of [
  ['最右边', endpoint, 25, 245],
  ['左端', endpoint, 245, 25],
  ['最右侧', drag, 25, 245],
]) {
  let gesture;
  const { result, actions, logs } = await scenario({
    goal: sliderGoal(edge), onSwipe(p) { gesture = p; },
    change(f, i) {
      // 末页的下一页按钮不能再点，页码依旧可以核对。
      if (i === 4) Object.assign(f.nodes[4], { enabled: false, clickable: false });
    },
  }, s => s.run(input));
  assert.deepEqual(gesture, { x1, x2, y1: 95, y2: 95, auto: true });
  assert.equal(actions.length, 2);
  assert.equal(JSON.parse(logs[0].slice('device-fast '.length)).auto_slider, true);
  assert.deepEqual(result.follow_up, {
    status: 'page_verified', action_sent: true, verified: true, from_page: 1, page: 2, button: '下一页',
  });
}
for (const [name, options, input = endpoint, expected = 'uncertain_target'] of [
  ['无端点', { goal }],
  ['多个端点', { goal: sliderGoal('最左端再拖到最右端') }],
  ['多个滑块', { change(f) { f.nodes.push({ type: 'Slider', bounds: '[10,260][260,290]' }); } }],
  ['隐藏滑块', { change(f) { f.nodes[2].visible = false; } }],
  ['禁用滑块', { change(f) { f.nodes[2].enabled = 'false'; } }],
  ['竖向滑块', { change(f) { f.nodes[2].bounds = '[10,80][40,250]'; } }],
  ['滑块出窗', { change(f) { f.nodes[2].bounds = '[-2,80][260,110]'; } }],
  ['翻页按钮禁用', { change(f) { f.nodes[4].enabled = false; } }],
  ['坐标残缺', {}, { ...endpoint, x1: 30 }, 'invalid_coordinates'],
  ['坐标越界', {}, { ...drag, y2: 175 }],
  ['方向相反', {}, { ...drag, x1: 210, x2: 30 }],
]) {
  const { result, actions, requests } = await scenario({ goal: sliderGoal('最右边'), ...options }, s => s.run(input));
  assert.equal(result.code, expected, name);
  assert.deepEqual(actions, [], name);
  assert.equal(requests, 0, name);
}
{
  const { result } = await scenario({ change(f, i) { if (i === 4) f.nodes[1].text = '第 3 页'; } });
  assert.equal(result.follow_up.status, 'check_page');
  assert.equal(result.follow_up.verified, false);
  assert.equal(result.follow_up.page, undefined);
}
console.log('OK  唯一水平滑块按用户端点定位，末页可核验，歧义和越界不派发，跳页不报成功');

for (const tapUnknown of [false, true]) {
  const { actions, logs } = await scenario({ tapUnknown }, async ({ run, user }) => {
    const first = await run();
    assert.equal(first.follow_up.status, tapUnknown ? 'check_page' : 'page_verified');
    const fresh = await run({ action: 'observe' });
    assert.ok(fresh.ok);
    for (const p of [{ action: 'tap', text: '下一页', snapshotId: fresh.snapshotId },
      { action: 'tap', x: 80, y: 180 }, { action: 'key', name: 'Enter' }, drag]) {
      const denied = await run(p);
      assert.equal(denied.code, 'duplicate_page');
      assert.equal(denied.action_sent, false);
    }
    user('点击下一页');
    const next = await run({ action: 'observe' });
    const again = await run({ action: 'tap', text: '下一页', snapshotId: next.snapshotId });
    assert.equal(again.action_sent, true, '收到新的明确指令后允许再次翻页');
    assert.equal(again.ok, !tapUnknown);
  });
  assert.equal(actions.length, 3);
  assert.deepEqual([actions[2].x, actions[2].y], [80, 180]);
  assert.equal(logs.filter(line => line.includes('duplicate_page')).length, 4);
}
console.log('OK  自动翻页后换帧、普通点击或回执不确定都不补点，新指令解除限制');

{
  const { result, logs } = await scenario({ reused: true }, s => {
    for (const kind of ['runtime-context', 'model-selection']) {
      s.emit('user/message', { source: { kind }, content: [{ type: 'text', text: '内部上下文' }] });
    }
    return s.run();
  });
  assert.equal(result.follow_up?.status, 'page_verified');
  assert.equal(logs.length, 1);
  assert.ok(!logs[0].includes('演示文档'));
  const log = JSON.parse(logs[0].slice('device-fast '.length));
  assert.equal(log.effort, 'off');
  assert.ok(Number.isFinite(log.overlap_ms));
  assert.ok(log.timing_ms.swipe_sent <= log.timing_ms.prediction_end);
  assert.ok(log.timing_ms.condition_read <= log.timing_ms.tap_start);
}
console.log('OK  模型配置复用、内部消息隔离和脱敏时序日志');

{
  let attempts = 0;
  const fallback = () => { attempts++; return null; };
  const { result, logs } = await scenario({ refreshFrame: fallback });
  assert.equal(result.follow_up?.status, 'page_verified');
  assert.equal(attempts, 1, '格式不匹配后，此次操作的所有复核恢复完整读取');
  assert.deepEqual(JSON.parse(logs[0].slice('device-fast '.length)).reads, { inspector: 0, full: 3 });
  const stale = await scenario({ refreshFrame: fallback, change(f, i) {
    if (i === 2) f.nodes[4].bounds = '[10,180][150,220]';
  } });
  assert.equal(stale.result.code, 'stale_frame');
  assert.deepEqual(stale.actions, []);
  const changed = await scenario({ refreshFrame: (_raw, prev) => ({
    ...prev, nodes: [{ type: 'Blank' }, ...prev.nodes],
  }) });
  assert.equal(changed.result.code, 'stale_frame');
  assert.deepEqual(changed.actions, []);
}
console.log('OK  条件拖动仍核对控件，快速读取不可用时完整复核，节点移动或插行不派发');

{
  // 几次明确的观察间网页可以重排。点击按本轮观察的目标定位，不另取一棵树做对比。
  const webTap = change => scenario({ goal: '点击下一页', refreshFrame: () => null, change(f, i) {
    f.bundle = 'com.huawei.hmos.browser';
    f.accessibilityDoubleTap = false;
    const base = BigInt(730 + 6 * i) << 40n;
    const webRootId = String(base + 1n);
    f.nodes = [
      { type: 'TextInput', id: '77', text: 'local' },
      { type: 'rootWebArea', id: webRootId, webRootId },
      { ...f.nodes[4], id: String(base + 129n), webRootId, webState: ['true', 'false'] },
    ];
    if (i === 2) change?.(f);
  } }, async s => {
    const { snapshotId } = await s.run({ action: 'observe' });
    return s.run({ action: 'tap', snapshotId, text: '下一页' });
  });
  for (const [name, change, x = 80, y = 180] of [
    ['网页根换号'],
    ['切换窗口', f => { f.window.id = '7'; }],
    ['原生节点换号', f => { f.nodes[0].id = '78'; }],
    ['网页节点换号', f => { f.nodes[2].id = String(BigInt(f.nodes[2].id) + 1n); }],
    ['网页节点重复编号', f => { f.nodes[2].id = f.nodes[1].id; }],
    ['网页状态变化', f => { f.nodes[2].webState[1] = 'true'; }],
    ['目标移动', f => { f.nodes[2].bounds = '[10,20][100,100]'; }, 55, 60],
    ['重复网页根', f => { f.nodes.unshift({ ...f.nodes[1] }); }],
  ]) {
    const { result, actions, reads, queries, tapModes } = await webTap(change);
    assert.ok(result.ok && result.action_sent, name);
    assert.deepEqual(actions.map(a => [a.x, a.y]), [[x, y]], name);
    assert.deepEqual(tapModes, [false], name);
    assert.equal(reads, 2, '仅执行两次明确的观察');
    assert.deepEqual(queries, [], '文字定位后不查窗口或控件');
  }
}
console.log('OK  网页重排、节点换号或切窗后按最近一次观察的文字中心点击，不再读树');

// 平板电脑桌面的原生地址栏右侧越出窗口，网页树只返回一个随读帧换号的空根。
function browserScenario(change, exercise) {
  return scenario({ goal: '打开浏览器', noObserve: true, change(f, i) {
    f.bundle = 'com.huawei.hmos.browser';
    f.window = { id: '5', bundle: f.bundle, focused: true, bounds: '[0,78][2415,1871]' };
    f.accessibilityDoubleTap = false;
    const native = (id, type, componentId, bounds) => ({
      id, type, componentId, bounds, visible: 'true', enabled: 'true', clickable: type === 'TextInput',
    });
    const webRootId = String((BigInt(730 + 6 * i) << 40n) + 1n);
    f.nodes = [
      native('10', 'Column', 'location_bar_demo', '[356,165][2732,233]'),
      native('11', 'Row', 'pc_search_box_in_location', '[433,169][2650,230]'),
      native('12', 'TextInput', 'demo', '[433,169][2649,230]'),
      { type: 'rootWebArea', id: webRootId, webRootId, bounds: '[0,247][2415,1871]' },
    ];
    change?.(f, i);
  } }, exercise);
}

{
  for (const [reason, change, x = 1500, y = 200] of [
    ['地址栏'],
    ['非中心点', undefined, 1000, 198],
    ['网页空白区', undefined, 1500, 350],
    ['非地址栏', f => { f.nodes[1].componentId = 'other'; }],
    ['输入框移开', f => { f.nodes[2].bounds = '[434,169][500,230]'; }],
    ['窗口失焦', f => { f.window.focused = false; }],
    ['重叠控件', f => { f.nodes.push({ type: 'Button', clickable: true, bounds: '[1400,180][1600,220]' }); }],
    ['弹窗', f => f.nodes.push({ type: 'Dialog', bounds: '[0,300][300,600]' })],
    ['无可定位节点', f => { f.nodes = []; }],
    ['过期观察', f => { f.capturedAt -= 31000; }],
    ['应用窗口外的系统栏', undefined, 1500, 32],
    ['重复网页根', f => f.nodes.push({ ...f.nodes[3] })],
    ['网页根前缀未对齐', f => { const root = f.nodes[3]; root.webRootId = root.id = String(BigInt(root.id) + 1n); }],
  ]) {
    const { actions, result, reads, queries, tapModes } = await browserScenario(change, async s => {
      const observed = await s.run({ action: 'observe' });
      if (!change) assert.equal(observed.browserAddressNode, 3);
      return s.run({ action: 'tap', snapshotId: observed.snapshotId, x, y });
    });
    assert.ok(result.ok && result.action_sent, reason);
    assert.deepEqual(actions.map(a => [a.x, a.y]), [[x, y]], reason);
    assert.deepEqual(tapModes, [false], reason);
    assert.equal(reads, 1, reason);
    assert.deepEqual(queries, [], reason);
  }
}
console.log('OK  普通坐标不受图龄、网页结构、窗口范围或控件重叠影响，保留原始落点');

for (const mode of ['single', 'wrong-id', 'multiple', 'missing', 'wrong-name']) {
  const { actions, reads, queries } = await browserScenario((f, i) => {
    f.nodes[2].text = '已变化 ' + i;
    f.window.id = String(5 + i);
  }, async s => {
    let firstId;
    for (let i = 1; i <= 4; i++) {
      if (i === 4) s.user('重新打开浏览器');
      const { snapshotId } = await s.run({ action: 'observe' });
      firstId ??= snapshotId;
      if (i > 1) assert.notEqual(snapshotId, firstId);
      const callId = 'tap-' + i;
      const content = [{ type: 'tool-call', id: mode === 'wrong-id' ? callId + '-other' : callId,
        name: mode === 'wrong-name' ? 'device_observe' : 'device_tap' }];
      if (mode === 'multiple') content.push({ type: 'tool-call', id: 'other', name: 'device_observe' });
      if (mode !== 'missing') s.emit('assistant/message', { message: { content } });
      s.emit('tool/call', { name: 'device_tap', callId });
      const op = { action: 'tap', snapshotId: firstId, x: i === 2 ? 1000 : 1500, y: 200 };
      const result = await s.invoke(op, callId);
      assert.ok(result.ok && result.action_sent, mode);
      assert.notEqual(result.conclude_turn, true, mode);
      assert.equal((await s.invoke(op, callId)).code, 'stale_call', '同一调用不能重复派发');
    }
  });
  assert.equal(reads, 4, '每次只读明确请求的画面');
  assert.deepEqual(queries, []);
  assert.deepEqual(actions.map(a => [a.x, a.y]), [[1500, 200], [1000, 200], [1500, 200], [1500, 200]], mode);
}
console.log('OK  旧快照编号不影响新坐标指令，连续调用不提前结束会话，同一调用只派发一次');

for (const doubleClick of [undefined, false]) {
  const { result, actions, reads, queries, tapModes } = await scenario({
    goal: '点击标记',
    change(f, i) { f.accessibilityDoubleTap = i === 2; },
  }, async s => {
    await s.run({ action: 'observe' });
    const point = { action: 'tap', snapshotId: 's1', x: 71, y: 239, doubleClick };
    for (const x of [undefined, -1, 1.5, '71']) {
      const invalid = await s.run({ ...point, x });
      assert.equal(invalid.code, 'invalid_coordinates');
      assert.equal(invalid.action_sent, false);
    }
    return s.run(point);
  });
  assert.ok(result.ok);
  assert.equal(reads, 2);
  assert.deepEqual(queries, []);
  assert.deepEqual(actions.map(a => [a.x, a.y]), [[71, 239]]);
  assert.deepEqual(tapModes, [doubleClick ?? true], '旧编号不覆盖最新无障碍设置，显式单击优先');
}
console.log('OK  无效坐标不派发，点击沿用最近一次观察的无障碍设置，显式单击优先');

for (const opts of [{ late: true }, { modelError: true }, { reasoning: true }, { effort: 'low' },
  { plan: { ...plan, page_button: '上一页' } }]) {
  const { actions, result } = await scenario(opts);
  assert.equal(result.follow_up?.status, 'prediction_missed');
  assert.deepEqual(actions, ['swipe']);
}
for (const [options, expected] of [
  [{ ready: false }, 'condition_missed'],
  [{ change(f, i) { if (i === 3) f.window.id = '6'; } }, 'window_changed'],
  [{ change(f, i) { if (i === 3) f.bundle = 'other.app'; } }, 'window_changed'],
  [{ change(f, i) { if (i === 3) f.capturedAt -= 1000; } }, 'expired'],
  [{ change(f, i) { if (i === 3) f.nodes.push(text('确认支付', '[0,0][90,30]')); } }, 'condition_missed'],
]) {
  const { actions, result } = await scenario(options);
  assert.equal(result.follow_up?.status, expected);
  assert.deepEqual(actions, ['swipe']);
}
console.log('OK  迟到、出错、额外思考、预测不符、条件未达、切窗、超时和弹窗不补点');

for (const [options, expected] of [
  [{ denied: true }, 'focus_changed'],
  [{ goal: '请不要翻页' }, 'invalid_plan'],
  [{ change(f, i) { if (i === 2) f.nodes[0].text = '另一份文档'; } }, 'stale_frame'],
  [{ change(f, i) { if (i === 1) f.capturedAt -= 31000; } }, 'stale_frame'],
]) {
  const { actions, requests, result } = await scenario(options);
  assert.equal(result.code, expected);
  assert.deepEqual(actions, []);
  assert.equal(requests, 0);
}
console.log('OK  调试拒绝、无明确意图、旧画面和过期快照均在发起预测前退出');

for (const stop of [s => s.user('等等，改成只看这一页'), s => s.emit('turn/end'), s => s.http.emit('close')]) {
  const { result, actions, requests } = await scenario({ hold: true }, async s => {
    const active = s.run();
    await s.started.promise;
    const others = await Promise.all([s.run(), s.run(), s.run()]);
    assert.deepEqual(others.map(r => r.code), Array(3).fill('control_busy'));
    stop(s);
    s.release.resolve();
    return active;
  });
  assert.equal(result.code, 'interaction_cancelled');
  assert.equal(result.action_sent, true);
  assert.equal(requests, 1);
  assert.deepEqual(actions, ['swipe']);
}
console.log('OK  四路冲突只运行一次，纠偏、回合结束和请求取消都拦截后续操作');

const message = (id, value, kind = 'user') => ({ id, source: { kind }, content: [{ type: 'text', text: value }] });
const steer = (s, inserted, extra = {}) => s.emit('agent/inbox/spliced', { target: 'next-step', start: 0, inserted, ...extra });
const observe = { action: 'observe' };
const tap = { action: 'tap', text: '标记 0', snapshotId: 's1', doubleClick: false };
{
  const correction = message('direct', '先返回，然后点开应用');
  const writes = [];
  const { actions, reads, queries } = await scenario({
    noObserve: true,
    change(f) { f.window = null; f.bundle = 'com.ohos.sceneboard'; },
    ordinary: async (opts, p) => {
      writes.push([p.action, p.name ?? p.direction ?? p.text ?? [p.x, p.y]]);
      opts.onDispatch();
      return { ok: true };
    },
  }, async s => {
    const back = { action: 'key', name: 'Back' };
    s.emit('tool/call', { name: 'device_key', callId: 'old' });
    steer(s, [correction]);
    assert.equal((await s.run(back)).code, 'instruction_pending');
    s.emit('user/message', correction);
    assert.equal((await s.invoke(back, 'old')).code, 'stale_call');
    for (const op of [back, { action: 'key', name: 'Home' }, { action: 'key', name: 'Enter' }, { action: 'swipe', direction: 'up' },
      { action: 'tap', x: 50, y: 100 }, { action: 'tap', text: '应用' }]) {
      assert.ok((await s.run(op)).ok);
    }
    const frame = await s.run(observe);
    assert.equal(frame.window, null);
    assert.ok((await s.run({ action: 'tap', x: 39, y: 97, snapshotId: 'old' })).ok);
  });
  assert.equal(reads, 1, '只读取显式请求的画面');
  assert.deepEqual(queries, []);
  assert.deepEqual(writes, [['key', 'Back'], ['key', 'Home'], ['key', 'Enter'], ['swipe', 'up'],
    ['tap', [50, 100]], ['tap', '应用']]);
  assert.deepEqual(actions.map(a => [a.x, a.y]), [[39, 97]]);
  console.log('OK  纠偏后导航、键盘、滑动和点击直发，桌面无独立窗口也能点击，旧调用仍失效');
}
{
  const correction = message('m1', '改成点击标记');
  const { result, actions, logs } = await scenario({
    hold: true,
    change(f) { f.nodes[1].text = '第 1 页'; }, // 拖动未触发翻页，后续两次读帧都停在原页。
  }, async s => {
    const active = s.run();
    await s.started.promise;
    s.emit('tool/call', { name: 'device_key', callId: 'before' });
    steer(s, [correction]);
    s.release.resolve();
    const interrupted = await active;
    assert.equal(interrupted.code, 'interaction_cancelled');
    assert.equal(interrupted.action_sent, true);
    assert.equal((await s.run(tap)).code, 'instruction_pending');
    // DSH 的领取事件先移除消息，真正追加到上下文前不能放行。
    steer(s, [], { removedCount: 1 });
    s.emit('tool/call', { name: 'device_key', callId: 'during' });
    assert.equal((await s.run(observe)).code, 'instruction_pending');
    s.emit('user/message', correction);
    for (const p of [tap, drag, { action: 'input' }, { action: 'key' }]) {
      assert.equal((await s.run(p)).code, 'observe_after_steer');
    }
    assert.equal((await s.run({ ...observe, snapshotId: 's1' })).code, 'stale_frame');
    const fresh = await s.run(observe);
    assert.ok(fresh.ok);
    for (const callId of ['before', 'during']) {
      assert.equal((await s.invoke({ action: 'key', name: 'Enter' }, callId)).code, 'stale_call');
    }
    return s.run({ ...tap, snapshotId: fresh.snapshotId });
  });
  assert.equal(result.ok, true);
  assert.deepEqual(actions, ['swipe', { x: 80, y: 240, doubleClick: false }]);
  const events = logs.map(line => JSON.parse(line.slice('device-fast '.length))).filter(e => e.action === 'steer');
  assert.deepEqual(events.map(e => [e.status, e.pending]), [['pending', 1], ['admitted', 0]]);
  assert.equal(events[0].in_flight, true);
  assert.ok(logs.every(line => !line.includes('标记')));
}
{
  const { result, actions, logs } = await scenario({ hold: true }, async s => {
    const active = s.run();
    await s.started.promise;
    steer(s, [message('later', '暂停')], { target: 'next-turn' });
    steer(s, [message('internal', '暂停', 'runtime-context')]);
    s.release.resolve();
    return active;
  });
  assert.equal(result.follow_up.status, 'page_verified');
  assert.equal(actions.length, 2);
  assert.equal(logs.length, 1);
}
console.log('OK  插话打断拖动后的预测点击，消息领取不解锁，作废旧调用并要求新画面，排队或内部消息不抢占');

{
  const { actions, logs, reads } = await scenario({
    ordinary: (opts, p) => { opts.onDispatch(); return { ok: true, key: p.name }; },
  }, async s => {
    const first = message('m1', '请暂停操作！');
    const second = message('m2', '继续');
    steer(s, [first, second]);
    steer(s, [], { start: 1, removedCount: 1, outcome: 'canceled' });
    assert.equal((await s.run(observe)).code, 'instruction_pending');
    steer(s, [], { removedCount: 1 });
    s.emit('user/message', first);
    s.emit('user/message', message('internal', '继续', 'runtime-context'));
    assert.equal((await s.run(tap)).code, 'instruction_pending');
    s.user('继续');
    assert.equal((await s.run({ action: 'key', name: 'Enter' })).key, 'Enter');
  });
  assert.equal(reads, 1, '没有在途输入时继续操作不要求重新观察');
  assert.deepEqual(actions, []);
  assert.deepEqual(logs.map(line => JSON.parse(line.slice('device-fast '.length))).filter(e => e.action === 'steer')
    .map(e => [e.status, e.pending]),
    [['pending', 2], ['paused', 0]]);
}
for (const start of [0, 1]) {
  const { actions, reads } = await scenario({
    ordinary: (opts, p) => { opts.onDispatch(); return { ok: true, point: [p.x, p.y] }; },
  }, async s => {
    if (start === 1) {
      // 初始用户上下文尚未建立时，内部消息也可能占据 next-step 队列下标 0。
      s.emit('turn/end');
      steer(s, [message('internal', '上下文', 'runtime-context')]);
      s.user('点击标记');
    }
    s.emit('tool/call', { name: 'device_tap', callId: 'before-cancel' });
    steer(s, [message('pending', '改用另一页')], { start });
    steer(s, [], { start, removedCount: 1, outcome: 'canceled' });
    const point = { action: 'tap', x: 70, y: 239 };
    assert.equal((await s.invoke(point, 'before-cancel')).code, 'stale_call');
    assert.deepEqual((await s.run(point)).point, [70, 239]);
  });
  assert.equal(reads, 1);
  assert.deepEqual(actions, []);
}
console.log('OK  多条插话可单独撤销，暂停后需明确继续，撤销后旧调用作废、新坐标直发');

{
  const sent = Promise.withResolvers();
  const done = Promise.withResolvers();
  let writes = 0;
  const { actions } = await scenario({
    async ordinary({ signal, onDispatch }) {
      writes++;
      onDispatch();
      sent.resolve(signal);
      await done.promise;
      return { ok: true };
    },
  }, async s => {
    const key = { action: 'key', name: 'Enter' };
    const active = s.run(key);
    const signal = await sent.promise;
    const releaseSpeech = s.holdSpeech();
    assert.ok(signal.aborted, '检测到语音时立即通知普通输入中止');
    done.resolve();
    const interrupted = await active;
    assert.equal(interrupted.code, 'interaction_cancelled');
    assert.equal(interrupted.action_sent, true);
    assert.equal((await s.run(key)).code, 'instruction_pending');
    releaseSpeech();
    assert.equal((await s.run(key)).code, 'observe_after_steer');
    assert.ok((await s.run(observe)).ok);
    assert.equal((await s.invoke(key, 'call-2')).code, 'stale_call', '已派发的调用不能因静音释放而重放');
  });
  assert.equal(writes, 1);
  assert.deepEqual(actions, []);
}
{
  const sent = Promise.withResolvers(), done = Promise.withResolvers();
  const { actions, reads } = await scenario({ goal: '点击标记', onTap: async opts => {
    sent.resolve(opts.signal);
    await done.promise;
  } }, async s => {
    const point = { action: 'tap', snapshotId: 's1', x: 50, y: 238 };
    const active = s.run(point);
    const signal = await sent.promise;
    const release = s.holdSpeech();
    assert.ok(signal.aborted);
    done.resolve();
    const interrupted = await active;
    assert.equal(interrupted.code, 'interaction_cancelled');
    assert.equal(interrupted.action_sent, true);
    release();
    assert.equal((await s.run(point)).code, 'observe_after_steer', '已发送但回执未知时不可立即补点');
    assert.ok((await s.run(observe)).ok);
    assert.equal((await s.invoke(point, 'call-2')).code, 'stale_call');
  });
  assert.equal(reads, 2);
  assert.deepEqual(actions.map(a => [a.x, a.y]), [[50, 238]], '中断后不重放坐标点击');
}
{
  const { actions, reads } = await scenario({
    ordinary: (opts, p) => { opts.onDispatch(); return { ok: true, point: [p.x, p.y] }; },
  }, async s => {
    const oldRelease = s.holdSpeech();
    const release = s.holdSpeech();
    oldRelease();
    assert.equal((await s.run(tap)).code, 'instruction_pending', '旧语音不能解除新语音门禁');
    assert.ok((await s.run(observe)).ok, '只有语音暂挂时仍可读取画面');
    const correction = message('voice', '改成点击标记');
    steer(s, [correction]);
    release();
    assert.equal((await s.run(observe)).code, 'instruction_pending', '识别结束后仍需等待指令入上下文');
    steer(s, [], { removedCount: 1 });
    s.emit('user/message', correction);
    assert.deepEqual((await s.run({ action: 'tap', x: 75, y: 240 })).point, [75, 240]);
  });
  assert.equal(reads, 2);
  assert.deepEqual(actions, []);
}
console.log('OK  语音中止在途键盘和点击，已派发且回执未知才要求新画面，迟到释放不干扰新语音');

for (const during of [false, true]) {
  const { actions, logs, reads, queries } = await scenario({ goal: '标记' }, async s => {
    const call = () => s.emit('tool/call', { name: 'device_tap', callId: 'pending-tap' });
    if (!during) call();
    const release = s.holdSpeech();
    if (during) call();
    assert.equal((await s.invoke(tap, 'pending-tap')).code, 'instruction_pending');
    release();
    assert.ok((await s.invoke(tap, 'pending-tap')).ok, '静音释放不能丢失未派发的调用');
    assert.equal((await s.invoke(tap, 'pending-tap')).code, 'stale_call');
  });
  assert.deepEqual(actions.map(a => [a.x, a.y]), [[80, 240]]);
  assert.equal(reads, 1, '静音释放不重新读树');
  assert.deepEqual(queries, []);
  const events = logs.map(line => JSON.parse(line.slice('device-fast '.length)));
  assert.deepEqual(events.filter(e => e.status !== 'ok').map(e => e.status), ['instruction_pending', 'stale_call']);
  assert.equal(events[0].reason, 'speech');
  assert.equal(events[0].action_sent, false);
}
{
  const { result, actions, reads, queries } = await scenario({
    goal: '标记', change(f, i) { if (i === 2) f.nodes[5].bounds = '[100,100][200,200]'; },
  }, async s => {
    const release = s.holdSpeech();
    const latest = await s.run(observe);
    release();
    return s.run({ ...tap, snapshotId: latest.snapshotId });
  });
  assert.ok(result.ok);
  assert.deepEqual(actions.map(a => [a.x, a.y]), [[150, 150]], '暂挂中主动观察后按新文字位置点击');
  assert.equal(reads, 2);
  assert.deepEqual(queries, []);
}
{
  const reading = Promise.withResolvers(), done = Promise.withResolvers();
  const { actions } = await scenario({
    goal: '标记', noObserve: true, ready: false,
    async onRead(n, opts) {
      if (n === 1) { reading.resolve(opts.signal); await done.promise; }
    },
  }, async s => {
    const first = s.run(observe);
    const signal = await reading.promise;
    const release = s.holdSpeech();
    assert.equal(signal.aborted, false, '仅语音暂挂不能取消正在读取的画面');
    done.resolve();
    assert.ok((await first).ok);
    for (const action of ['tap', 'swipe', 'input', 'key', 'launch', 'exec']) {
      assert.equal((await s.run({ action })).code, 'instruction_pending');
    }
    const fresh = await s.run(observe);
    assert.ok(fresh.ok);
    release();
    assert.ok((await s.run({ ...tap, snapshotId: fresh.snapshotId })).ok);
  });
  assert.equal(actions.length, 1);
}
{
  const { actions, logs } = await scenario({ hold: true }, async s => {
    const active = s.run();
    await s.started.promise;
    const release = s.holdSpeech();
    release();
    s.release.resolve();
    const stopped = await active;
    assert.equal(stopped.code, 'interaction_cancelled');
    assert.equal(stopped.action_sent, true);
    assert.equal((await s.run(tap)).code, 'observe_after_steer');
    assert.ok((await s.run(observe)).ok);
    assert.equal((await s.invoke(drag, 'call-2')).code, 'stale_call');
  });
  assert.deepEqual(actions, ['swipe'], '已发送的父动作不能重放，预测的后继点击也不能执行');
  const interrupted = logs.map(line => JSON.parse(line.slice('device-fast '.length)))
    .find(e => e.status === 'interaction_cancelled');
  assert.equal(interrupted.reason, 'speech');
  assert.equal(interrupted.action_sent, true);
}
{
  const secret = 'private-user-call-123';
  const { actions, logs } = await scenario({ noObserve: true,
    ordinary: async () => ({ ok: false, error: secret, code: secret }),
  }, async s => {
    const release = s.holdSpeech();
    s.emit('tool/call', { name: 'device_launch', callId: secret });
    await s.run({ action: secret, text: secret });
    const change = message('new', secret);
    steer(s, [change]);
    release();
    assert.equal((await s.run(observe)).code, 'instruction_pending');
    steer(s, [], { removedCount: 1 });
    s.emit('user/message', change);
    const launch = { action: 'launch', bundle: secret };
    assert.equal((await s.invoke(launch, secret)).code, 'stale_call');
    assert.equal((await s.run(launch)).ok, false);
  });
  assert.ok(logs.every(line => !line.includes(secret) && !line.includes('session')));
  assert.ok(logs.some(line => line.includes('command_failed')));
  assert.ok(logs.some(line => line.includes('"reason":"steer"')));
  assert.deepEqual(actions, []);
}
console.log('OK  语音暂挂保留读操作和未派发调用，静音后直发，正式纠偏作废，拒绝日志不含用户信息');

const repeated = '在固定面板连续点击标记 4 次';
const beats = [0, 120, 240, 360].map(at_ms => ({ node: 6, at_ms }));
const warning = 'If the command does not work as expected, check whether the specified coordinates exceed the screen boundary';
const pair = 'touch down 80 240\ntouch up 80 240\n';
async function sequence(options = {}, overrides = {}) {
  const shellReply = { ok: true, output: pair.repeat(4) + warning };
  const p = { action: 'tap', snapshotId: 's1', beats, ...overrides };
  const { result, requests, actions } = await scenario({ goal: repeated, shellReply, ...options }, s => s.run(p));
  assert.equal(requests, 0, '固定节拍不能额外调用模型');
  return { result, actions };
}

{
  const { result, actions } = await sequence();
  assert.equal(result.ok, true, result.error);
  assert.equal(actions.length, 1);
  const [{ port, command }] = actions;
  assert.equal(port, 5010);
  assert.match(command, /^uinput -T -d 80 240 -i \d+ -u 80 240(?: -i \d+ -d 80 240 -i \d+ -u 80 240){3}$/);
  const waits = [...command.matchAll(/-i (\d+)/g)].map(m => Number(m[1]));
  // -d、-i、-u、-i 各占约 20 ms；测试计划时钟，实际间隔要读真机触摸日志。
  for (let i = 0; i < 6; i += 2) assert.equal(waits[i] + waits[i + 1] + 4 * 20, 120, '计划按下间隔 120ms');
  assert.equal(result.sequence.count, 4);
  assert.ok(Number.isFinite(result.sequence.duration_ms));
  assert.equal(result.sequence.verified, false);
}

for (const [name, options, overrides] of [
  ['意图不明确', { goal: '这是一个固定面板' }],
  ['次数不同', { goal: '连点标记 3 次' }],
  ['要求停止', { goal: '请不要连续点击标记 4 次' }],
  ['焦点移动', { denied: true }],
  ['无障碍双击', { change(f) { f.accessibilityDoubleTap = true; } }],
  ['布局在动作前变化', { change(f, i) { if (i === 2) f.nodes[5].text = '标记 1'; } }],
  ['敏感按钮', { change(f) { f.nodes[5].text = '标记 0 确认支付'; } }],
  ['缺少快照编号', {}, { snapshotId: undefined }],
  ['从未观察', { noObserve: true }],
  ['时间过长', {}, { beats: beats.with(3, { node: 6, at_ms: 60000 }) }],
  ['次数过多', {}, { beats: Array.from({ length: 100 }, (_, i) => ({ node: 6, at_ms: i * 120 })) }],
  ['节拍乱序', {}, { beats: beats.with(2, { node: 6, at_ms: 110 }) }],
  ['节拍为负', {}, { beats: beats.with(0, { node: 6, at_ms: -1 }) }],
  ['节拍非整数', {}, { beats: beats.with(1, { node: 6, at_ms: 120.5 }) }],
  ['节点为零', {}, { beats: beats.with(0, { node: 0, at_ms: 0 }) }],
  ['节点非整数', {}, { beats: beats.with(0, { node: 5.5, at_ms: 0 }) }],
  ['节点越界', {}, { beats: beats.with(0, { node: 7, at_ms: 0 }) }],
  ['混入坐标', {}, { x: 80, y: 240 }],
  ['子项混入坐标', {}, { beats: beats.with(1, { ...beats[1], x: 80, y: 240 }) }],
]) {
  const { result, actions } = await sequence(options, overrides);
  assert.equal(result.ok, false, name);
  assert.deepEqual(actions, [], name);
}

for (const shellReply of [
  { ok: false, error: 'Permission denied' },
  { ok: true, output: pair.repeat(3) + 'touch down 80 240\n' + warning },
]) {
  const { result, actions } = await sequence({ shellReply });
  assert.equal(result.ok, false);
  assert.equal(actions.length, 1, '失败或回执不全时不重发');
  assert.match(actions[0].command, /^uinput -T /);
}
console.log('OK  四拍一次注入，意图、目标和节拍校验，异常回执不重发');

{
  const mark = { action: 'tap', snapshotId: 's1', beats };
  const { result, actions } = await scenario({ goal: repeated, shellReply: { ok: true, output: pair.repeat(4) } },
    async s => {
      assert.ok((await s.run(mark)).ok);
      const next = await s.run({ action: 'observe' });
      return s.run({ ...mark, snapshotId: next.snapshotId });
    });
  assert.equal(result.ok, false);
  assert.equal(actions.length, 1, '不能靠重新观察来重放同一条连续点击指令');
}
{
  const plan = [0, 100, 250].map((at_ms, i) => ({ node: 5 + i % 2, at_ms }));
  const { result, actions } = await sequence({
    goal: '打节拍',
    change(f) {
      f.nodes[4] = { type: 'Stack', componentId: 'drumPad_1', bounds: '[10,160][150,200]' };
      f.nodes[5] = { type: 'Stack', componentId: 'drumPad_2', bounds: '[10,220][150,260]' };
    },
    shellReply: { ok: true, output: [192, 252, 192].map(y => `touch down 80 ${y}\ntouch up 80 ${y}\n`).join('') },
  }, { beats: plan });
  assert.equal(result.sequence.count, 3);
  assert.equal(actions.length, 1);
}
console.log('OK  同一指令不可换快照重放，固定按键支持交替点击');
