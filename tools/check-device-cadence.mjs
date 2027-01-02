/** 无线调试动作后采样回归。只替换设备 I/O，使用真实会话事件和快速执行入口。 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as flush, setTimeout as wait } from 'node:timers/promises';
import { createDeviceFast } from '../hostcore/app/dshm-device-fast.cjs';
import { sampleDelay } from '../hostcore/app/dshm-interaction.cjs';

const picture = (level, window = '5') => ({
  ok: true, window, geometry: 'a', samples: new Uint8Array(60000).fill(level * 80),
});

async function scenario(exercise, ball = false, screen = false) {
  const sid = 'session', bundle = 'demo', http = new EventEmitter();
  const reads = [], writes = [], pictures = [];
  let listener, seq = 0, reading = false;
  const scene = { text: '待处理', age: 0, captures: 0, focusChecks: 0 };
  const fast = createDeviceFast({
    on(type, callback) { assert.equal(type, 'session/event'); listener = callback; },
  }, {
    createHdcSession: () => ({ close() {} }),
    async captureScreen() {
      scene.captures++;
      return { ...picture(writes.length + 1), image: Buffer.from('mock'), width: 300, height: 200,
        left: 0, top: 0, spanX: 300, spanY: 200, w: 300, h: 200 };
    },
    async focusScreen(_port, opts) {
      if (opts.overlaysOnly) return { ok: true, ballRects: [], exitRects: [] };
      scene.focusChecks++;
      return { ok: true, window: '5', geometry: 'a' };
    },
    ...(screen ? {
      async sampleScreen(port, opts) {
        const n = pictures.push({ port, signal: opts.signal, writes: writes.length });
        return scene.onPicture?.(n) ?? picture(1);
      },
    } : {}),
    async observe(_port, opts) {
      assert.equal(reading, false, '读帧不能堆积');
      reading = true;
      const n = reads.length + 1;
      const snapshotId = 's' + n;
      reads.push({ snapshotId, bundle: opts.bundle, at: Date.now() });
      const text = scene.text;
      await flush();
      await scene.onRead?.(n);
      reading = false;
      return {
        ok: true, bundle, page: 'Index', snapshotId, capturedAt: Date.now() - scene.age, accessibilityDoubleTap: false,
        ...(opts.modelCoordinates ? { viewport: { left: 0, top: 0, width: 300, height: 300,
          spanX: 300, spanY: 300, w: 300, h: 300 } } : {}),
        window: { id: '5', bundle, focused: true, bounds: '[0,0][300,300]' },
        nodes: [
          { type: 'Button', id: '1', text: '下一项', clickable: true, visible: 'true', bounds: '[20,20][120,70]' },
          { type: 'Text', id: '2', text, visible: 'true', bounds: '[20,80][120,110]' },
          { type: 'Text', id: '3', text: '完成', visible: 'false', bounds: '[20,120][120,150]' },
        ],
      };
    },
    async runShell(_port, cmd, opts) {
      if (cmd === 'uitest uiInput keyEvent 2054') {
        opts.onDispatch();
        writes.push('Enter');
        return { ok: true, output: 'No Error\n' };
      }
      assert.match(cmd, /^hidumper /);
      return { ok: true, output: [
        'SCBDesktop0 0 123 1 2116 1 0 0 0 [ 0 0 300 300 ] [ 0 0 ] [ 1 1 0.5 0.5 ]',
        'demo0 0 234 5 1 1 0 1 0 [ 0 0 300 300 ] [ 0 0 ] [ 1 1 0.5 0.5 ]',
        'Focus window: 5',
      ].join('\n') };
    },
    async tap(_port, target, opts) {
      assert.equal(typeof (target.doubleClick ?? opts.accessibilityDoubleTap), 'boolean',
        '坐标点击必须带上双击策略，防止底层为此再读一次树');
      opts.onDispatch?.();
      writes.push({ target, at: Date.now() });
      await scene.onTap?.(opts.signal);
      return { ok: true };
    },
  });
  const emit = (type, data) => listener({ header: { id: sid } }, { type, data });
  const user = text => emit('user/message', {
    source: { kind: 'user', ...(ball ? { rpcId: 'ball-test' } : {}) },
    content: [{ type: 'text', text }],
  });
  function run(action, args, ordinary = () => assert.fail('带快照的点击应由 io.tap 派发')) {
    const callId = 'call-' + ++seq;
    emit('tool/call', { name: 'device_' + action, callId });
    return fast.run(5010, { action, ...args, origin: { sessionId: sid, callId } }, {}, http, ordinary);
  }
  const observe = args => run('observe', { bundle, ...args });
  const tap = snapshotId => run('tap', { snapshotId, x: 60, y: 40 });
  async function begin() {
    const frame = await observe();
    assert.equal(frame.snapshotId, 's1');
    assert.equal(reads.length, 1);
    assert.equal((await tap(frame.snapshotId)).ok, true);
    assert.equal(writes.length, 1);
    assert.equal(reads.length, 1, '点击前不额外读取控件树');
    assert.equal(scene.captures + scene.focusChecks + pictures.length, 0, '点击不需要先取图或复核焦点');
  }
  try {
    user('打开演示页');
    await exercise({ begin, observe, tap, run, scene, reads, writes, pictures, user, stop: () => fast.stop(sid) });
    assert.equal(fast.busy, false);
    assert.equal(http.listenerCount('close'), 0);
  } finally {
    fast.close();
  }
}

await scenario(async ({ run, reads, pictures }) => {
  const calls = [];
  for (const [action, args] of [['launch', { bundle: '绘图' }], ['key', { name: 'Back' }],
    ['tap', { x: 100, y: 120 }], ['swipe', { direction: 'up' }]]) {
    await run(action, args, opts => {
      calls.push(action);
      opts.onDispatch();
      return { ok: true, bundle: 'test.drawing' };
    });
    await wait(115);
  }
  assert.deepEqual(calls, ['launch', 'key', 'tap', 'swipe']);
  assert.equal(reads.length, 0);
  assert.equal(pictures.length, 0, '直达动作不应触发后台采样');
}, true, true);
console.log('OK  实时语音直达动作不附带预读图或控件树');

await scenario(async ({ observe, reads, writes }) => {
  const frame = await observe();
  assert.equal(frame.ok, true);
  assert.equal(reads.length, 1);
  for (const verify of [{ verify_change: true }, { until_text: '完成' }]) {
    const result = await observe({ ...verify, snapshotId: frame.snapshotId });
    assert.equal(result.ok, false);
  }
  assert.equal(reads.length, 1);
  assert.equal(writes.length, 0);
});
console.log('OK  普通观察只读一次，等待核验拒绝历史快照');

await scenario(async ({ observe, scene, reads, tap, writes, pictures }) => {
  scene.age = 31_000;
  const old = await observe();
  assert.ok(Date.now() - old.capturedAt > 30_000);
  assert.ok((await tap(old.snapshotId)).ok, '超过分页期限的快照不能阻止明确坐标点击');
  scene.age = 0;
  scene.text = '已切换';
  const current = await observe();
  assert.notEqual(current.snapshotId, old.snapshotId);
  assert.ok((await tap(old.snapshotId)).ok, '旧编号不能阻止本轮新的点击调用');
  assert.equal(reads.length, 2, '只读取两次主动请求的控件树');
  assert.equal(scene.captures + scene.focusChecks + pictures.length, 0);
  assert.deepEqual(writes.map(({ target }) => [target.x, target.y]), [[60, 40], [60, 40]]);
}, false, true);
console.log('OK  普通快照点击直达 io.tap，过期或换帧不增加校验和读树');

await scenario(async ({ begin, scene, observe, reads, writes }) => {
  await begin();
  scene.text = '加载中';
  scene.onRead = n => { if (n === 2) scene.text = '已打开'; };
  const result = await observe({ verify_change: true });
  assert.equal(result.verification?.reason, 'changed_and_stable');
  assert.equal(result.verification.changed, true);
  assert.equal(result.verification.stable, true);
  assert.equal(result.verification.polls, reads.length - 1);
  assert.equal(reads.length, 4, '只读一次原始树、一个过渡帧和两个相邻稳定帧');
  assert.equal(result.nodes[1].text, '已打开');
  assert.equal(result.snapshotId, reads.at(-1).snapshotId);
  assert.equal(writes.length, 1);
});
console.log('OK  相对动作前基线检测变化，过渡帧不算稳定，返回最后一帧');

for (const match of [true, false]) {
  await scenario(async ({ observe, scene, reads, writes }) => {
    scene.text = '未完成';
    if (match) scene.onRead = () => { scene.text = '完成'; };
    const result = await observe({ until_text: '完成' });
    assert.equal(result.verification?.reason, match ? 'target_seen' : 'target_not_seen');
    assert.equal(result.verification.matched, match);
    assert.equal(result.verification.polls, reads.length);
    assert.ok(reads.length >= 2, '隐藏文字和部分匹配不能命中');
    assert.equal(result.nodes[1].text, match ? '完成' : '未完成');
    assert.equal(result.snapshotId, reads.at(-1).snapshotId);
    assert.equal(writes.length, 0);
  });
}
console.log('OK  只接受完全匹配的可见文字，超时返回未命中');

assert.equal(sampleDelay(0, false), 80);
await scenario(async ({ begin, scene, observe, tap, reads, writes }) => {
  await begin();
  scene.text = '已打开';
  await untilSample(() => reads.length >= 2);
  assert.equal(reads.length, 2, '悬浮球动作成功后自动预读一次');
  assert.ok(reads[1].at - writes[0].at >= 70, '首次预读应等待约 80ms');
  const frame = await observe();
  assert.equal(frame.snapshotId, 's2');
  assert.equal(frame.verification?.reused, true);
  assert.equal(frame.nodes[1].text, '已打开');
  assert.equal(reads.length, 2, '同一应用观察复用动作后预读');
  scene.text = '画面再次变化';
  const result = await tap(frame.snapshotId);
  assert.equal(result.ok, true);
  assert.equal(reads.length, 2, '画面变化不会触发点击前复核');
  assert.equal(writes.length, 2);
}, true);
console.log('OK  悬浮球动作后按节奏预读，复用后再次点击不附加校验');

for (const cancel of [s => s.stop(), s => s.user('改为查看别的页面')]) {
  await scenario(async s => {
    const frame = await s.observe();
    const ack = Promise.withResolvers();
    let sent;
    s.scene.onTap = signal => { sent = signal; return ack.promise; };
    const active = s.tap(frame.snapshotId);
    await untilSample(() => s.writes.length > 0);
    try {
      const second = await s.tap(frame.snapshotId);
      assert.equal(second.code, 'control_busy', '并发点击应退让，不进入写入队列');
      assert.equal(second.action_sent, false);
      cancel(s);
      assert.equal(sent.aborted, true);
    } finally {
      ack.resolve();
    }
    const result = await active;
    assert.equal(result.code, 'interaction_cancelled');
    assert.equal(result.action_sent, true, '取消不能抹掉已派发的输入');
    await wait(110);
    assert.equal(s.writes.length, 1, '让出的点击不能在取消后重放');
    assert.equal(s.reads.length, 1, '取消后迟到的回执不能触发预读');
  }, true);
  await scenario(async s => {
    await s.begin();
    cancel(s);
    await wait(110);
    assert.equal(s.reads.length, 1);
    assert.equal(s.writes.length, 1);
  }, true);
  await scenario(async s => {
    const pending = Promise.withResolvers();
    s.scene.onRead = n => n === 2 ? pending.promise : undefined;
    await s.begin();
    s.scene.text = '旧结果';
    await untilSample(() => s.reads.length >= 2);
    assert.equal(s.reads.length, 2);
    cancel(s);
    s.scene.text = '新结果';
    pending.resolve();
    await flush();
    const next = await s.observe();
    assert.equal(next.snapshotId, 's3', '已取消的在途采样不能污染新观察');
    assert.equal(next.nodes[1].text, '新结果');
    assert.equal(s.writes.length, 1);
  }, true);
}
console.log('OK  并发点击退让，停止和改口取消预读，迟到回执与采样都不重放');

// 小图只提供画面验证结果，不能冒充可授权点击的控件树快照。
function screenReceipt(result) {
  assert.equal(result.ok, true);
  assert.equal(result.screen_only, true);
  assert.equal(result.snapshotId, undefined);
  assert.equal(result.nodes, undefined);
  assert.equal(result.verification.source, 'screen');
  assert.equal(result.verification.trees, 0);
  return result.verification;
}
const withScreen = (exercise, ball = false) => scenario(exercise, ball, true);
for (const [levels, reason] of [[[1, 1], 'stable'], [[1, 2, 2], 'changed_and_stable']]) {
  await withScreen(async ({ scene, observe, pictures, reads, writes }) => {
    scene.onPicture = n => picture(levels[n - 1]);
    const receipt = screenReceipt(await observe({ verify_change: true }));
    assert.equal(receipt.reason, reason);
    assert.equal(receipt.baseline, false);
    assert.equal(receipt.changed, reason === 'changed_and_stable');
    assert.equal(receipt.stable, true);
    assert.equal(receipt.pictures, levels.length);
    assert.equal(pictures.length, levels.length);
    assert.ok(pictures.every(p => p.port === 5010));
    assert.equal(reads.length + writes.length, 0);
  });
}
await withScreen(async ({ scene, observe, reads }) => {
  scene.onPicture = n => picture(1, n === 1 ? '5' : '6');
  const receipt = screenReceipt(await observe({ verify_change: true }));
  assert.equal(receipt.reason, 'window_changed');
  assert.equal(receipt.stable, false);
  assert.equal(reads.length, 0);
});
console.log('OK  无基线时按小图判断稳定和变化，窗口切换终止验证，不返回控件快照');

await withScreen(async s => {
  let level = 1;
  s.scene.onPicture = () => picture(level);
  const verify = async () => screenReceipt(await s.observe({ bundle: undefined, verify_change: true }));
  assert.equal((await verify()).pictures, 2);
  for (let i = 0; i < 3; i++) {
    const again = await verify();
    assert.equal(again.pictures, 1, '无写入时将上次结尾和本次实拍相比较');
    assert.equal(again.reason, 'stable');
    assert.equal(again.changed, false);
  }
  level++;
  const updated = await verify();
  assert.equal(updated.reason, 'changed_and_stable');
  assert.equal(updated.pictures, 2, '异步加载后仍能发现新画面并核验稳定性');
  assert.equal(s.reads.length, 0);
});
await withScreen(async s => {
  s.scene.onPicture = n => picture(1 + n % 2);
  const result = screenReceipt(await s.observe({ verify_change: true }));
  assert.ok(result.pictures <= 3, '持续变化时不反复读取六张图');
  assert.equal(result.stable, false);
});
await scenario(async s => {
  await s.observe({ verify_change: true });
  const repeat = await s.observe({ verify_change: true });
  assert.equal(repeat.verification.trees, 1);
  assert.equal(repeat.verification.reason, 'stable');
  assert.equal(repeat.snapshotId, 's3');
});
console.log('OK  连续核验只补一帧，异步变化仍可识别，动画和控件树回退限制读取次数');

await withScreen(async s => {
  s.scene.onPicture = () => picture(s.writes.length + 1);
  const image = await s.run('screen', {});
  assert.ok(image.frameId);
  const reply = await s.run('actions', { frameId: image.frameId, actions: [{ action: 'key', key: 'ENTER' }] });
  assert.ok(reply.frameId);
  assert.deepEqual(s.writes, ['Enter']);
  const receipt = screenReceipt(await s.observe({ verify_change: true }));
  assert.equal(receipt.baseline, true, '沿用已返回模型的动作后缩图，不额外采集基线');
  assert.equal(receipt.changed, false);
  assert.equal(receipt.pictures, 1);
  assert.equal(s.pictures.length, 1);
  assert.equal(s.reads.length, 0);
});
await scenario(async s => {
  assert.ok((await s.run('screen', {})).frameId, '视觉截图不依赖独立的小图接口');
});
console.log('OK  视觉截图可作为核验基线，不要求另有独立采样接口');

await withScreen(async s => {
  await s.observe({ verify_change: true });
  await s.run('tap', { x: 60, y: 40 }, opts => {
    opts.onDispatch();
    return { ok: true };
  });
  let count = 0;
  s.scene.onPicture = () => picture(++count === 1 ? 1 : 2);
  const result = screenReceipt(await s.observe({ verify_change: true }));
  assert.equal(result.reason, 'changed_and_stable');
  assert.equal(result.pictures, 3, '写入后不把尚未变化的首帧误判成已稳定');
});
console.log('OK  写入后重新等待变化，不复用动作前的稳定结论');

await withScreen(async ({ scene, observe, pictures, reads }) => {
  scene.onPicture = () => ({ ok: false, code: 'screen_unavailable' });
  const result = await observe({ verify_change: true });
  assert.ok(pictures.length > 0 && reads.length > 0);
  assert.ok(result.ok && !result.screen_only);
  assert.equal(result.nodes[1].text, scene.text);
  assert.equal(result.snapshotId, reads.at(-1).snapshotId);
});
await withScreen(async ({ scene, observe, pictures, reads }) => {
  scene.text = '已打开';
  const result = await observe({ verify_change: true, until_text: scene.text });
  assert.equal(result.verification?.reason, 'target_seen');
  assert.equal(result.verification.matched, true);
  assert.equal(reads.length, 1);
  assert.equal(pictures.length, 0);
});
console.log('OK  小图不可用时回退控件树，指定文字首次命中只读一次树');

async function untilSample(ready) {
  const deadline = Date.now() + 2500;
  while (!ready() && Date.now() < deadline) await wait(10);
  assert.ok(ready(), '未收到预期的采样');
  await flush();
}

for (const cancel of [s => s.stop(), s => s.user('改为查看别的页面')]) {
  await withScreen(async s => {
    const late = Promise.withResolvers();
    s.scene.onPicture = n => n === 1 ? late.promise : picture(2);
    const pending = s.observe({ verify_change: true });
    await untilSample(() => s.pictures.length > 0);
    cancel(s);
    late.resolve(picture(1, '旧窗口'));
    assert.equal((await pending).code, 'interaction_cancelled');
    const fresh = screenReceipt(await s.observe({ verify_change: true }));
    assert.equal(fresh.baseline, false);
    assert.equal(fresh.reason, 'stable');
    assert.equal(s.pictures.length, 3);
    assert.equal(s.reads.length, 0);
  });
}
console.log('OK  停止和改口后迟到的小图不成为下一次验证的基线');

await withScreen(async s => {
  // 先让普通观察的异步基线完成，再执行写入，避免依赖写入和后台采样的先后顺序。
  s.scene.onPicture = n => picture(n <= 2 ? 1 : 2);
  const frame = await s.observe();
  await untilSample(() => s.pictures.length > 0);
  assert.equal(s.pictures.length, 1);
  assert.equal((await s.tap(frame.snapshotId)).ok, true);
  const afterWrite = () => s.pictures.filter(p => p.writes === 1).length;
  await untilSample(() => afterWrite() > 0);
  assert.equal(afterWrite(), 1);
  assert.equal(s.reads.length, 1, '只有普通观察需要控件树');
  const receipt = screenReceipt(await s.observe({ verify_change: true }));
  assert.equal(receipt.baseline, true);
  assert.equal(receipt.reused, true);
  assert.equal(receipt.pictures, 3, '点击后第一帧未变，须继续等到变化且稳定');
  assert.equal(receipt.reason, 'changed_and_stable');
  assert.equal(s.reads.length, 1);
}, true);
console.log('OK  语音观察保留画面基线，动作后预读一张小图，不额外读取控件树');

await withScreen(async s => {
  s.scene.onPicture = () => picture(s.writes.length + 1);
  await s.observe();
  await untilSample(() => s.pictures.length > 0);
  await s.run('tap', { x: 60, y: 40 }, opts => {
    opts.onDispatch();
    s.writes.push('tap');
    return { ok: true };
  });
  s.scene.text = '已完成';
  const result = await s.observe({ until_text: '已完成' });
  assert.equal(result.verification.reason, 'target_seen');
  assert.equal(result.verification.pictures, 1);
  assert.equal(result.verification.trees, 1);
  assert.equal(result.snapshotId, 's2');
}, true);
console.log('OK  直接点击不丢动作前基线，显式等文字时仍先用小图判断变化');

await withScreen(async s => {
  s.scene.onPicture = () => picture(s.writes.length + 1);
  const frame = await s.observe();
  await untilSample(() => s.pictures.length > 0);
  assert.ok((await s.tap(frame.snapshotId)).ok);
  s.scene.text = '已完成';
  await untilSample(() => s.pictures.length > 1);
  const result = await s.observe({ until_text: '已完成' });
  assert.equal(result.verification.reason, 'target_seen');
  assert.equal(result.verification.reused, true);
  assert.equal(result.verification.pictures, 1);
  assert.equal(result.verification.trees, 1);
  assert.equal(result.snapshotId, 's2');
  assert.equal(s.reads.length, 2, '一次初始观察和一次明确目标定位');
  assert.equal(s.writes.length, 1);
}, true);
await withScreen(async s => {
  s.scene.onPicture = n => {
    const f = picture(1);
    f.masked = true;
    if (n === 1) f.samples.fill(0, 10, 1000);
    else f.samples.fill(200, 10, 1000);
    f.samples[1000] = n === 1 ? 25 : 190;
    return f;
  };
  const frame = await s.observe();
  assert.equal(screenReceipt(await s.observe({ verify_change: true })).reason, 'stable');
  const before = s.pictures.length;
  assert.ok((await s.tap(frame.snapshotId)).ok);
  assert.equal(s.pictures.length, before, '小图验证后可直接点击，不额外采样');
  assert.equal(s.reads.length, 1);
  assert.equal(s.writes.length, 1);
});
console.log('OK  有基线的文字等待先看变化，遮罩和单像素噪声不触发变化，小图不阻止后续点击');
