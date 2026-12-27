/** 真实 DSH 工具管线、tool/result、DeepSeek 和 pi-ai 请求序列化。用内存附件和模拟宿主，不连接设备或模型。 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { mock } from 'node:test';

const { coreVersion } = JSON.parse(readFileSync(new URL('../hostcore/core-recipe.json', import.meta.url)));
const base = new URL(`../dist/core/work/dsh-core-${coreVersion}/node_modules/@deepseek-ai/`, import.meta.url);
const entry = new URL('../hostcore/plugins/dshm-device-control-tools/lib/index.js', import.meta.url);
const url = name => new URL(name + '/lib/index.js', base);
const load = name => import(url(name));
const { Context } = await load('cordis');
const { SessionDataService } = await load('dsh-session-data');
const { AttachmentStore } = await load('dsh-attachment');
const { createAssistantMessage } = await load('dsh-llm');
const ctx = new Context();
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === entry.href) {
      if (specifier === '@deepseek-ai/dsh-tools') return { shortCircuit: true, url: url('dsh-tools').href };
      if (specifier === 'node:fs/promises') {
        const stub = 'export async function readFile() { return JSON.stringify({ baseUrl: "http://localhost" }); }';
        return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stub) };
      }
    }
    return next(specifier, context);
  },
  // 仅在此测试进程导出适配器内部转换函数，不改动打包产物。
  load(path, context, next) {
    const extra = path === url('dsh-llm-deepseek').href ? 'prepareImages, serialize'
      : path === url('dsh-llm-pi-ai').href ? 'toPiContext' : '';
    if (!extra) return next(path, context);
    return { format: 'module', shortCircuit: true,
      source: readFileSync(new URL(path), 'utf8') + '\nexport { ' + extra + ' };' };
  },
});

// 32×16 黑色 PNG。测试主机无法加载平板原生图像库，内存后端只接收这一张图。
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAFUlEQVR4nGNgGAWjYBSMglEwChgYAAYQAAG962cpAAAAAElFTkSuQmCC', 'base64');
const id = createHash('sha256').update(png).digest('hex');
const image = { mediaType: 'image/png', width: 32, height: 16, data: png.toString('base64') };
const screenshot = { ok: true, image, width: 64, height: 32, frameId: 'frame1' };
class TestStore extends AttachmentStore {
  imageLimits = { mediaTypes: ['image/png'], maxImageBytes: 4096, maxMessageImageBytes: 4096 };
  async saveImage({ data, mediaType, name }) {
    assert.deepEqual(data, png);
    return { attachmentId: id, name, mediaType, bytes: data.length, width: 32, height: 16,
      originalDimensions: { width: 64, height: 32 } };
  }
  async readImageRequest(attachment) {
    assert.equal(attachment.attachmentId, id);
    return { ...attachment, attachment, variantId: id, data: png, depth: 'uchar', space: 'srgb', hasAlpha: false };
  }
}

let request, reply, deadlineMs, vision = true;
const timers = mock.method(globalThis, 'setTimeout');
mock.method(http, 'request', (_options, respond) => {
  // postJson 在发请求前设置截止时间。记录实际传给计时器的值，无需真实等待。
  deadlineMs = timers.mock.calls.at(-1)?.arguments[1];
  const req = new EventEmitter();
  req.end = payload => {
    request = JSON.parse(payload);
    const res = new EventEmitter();
    res.statusCode = reply.ok ? 200 : 502;
    respond(res);
    res.emit('data', Buffer.from(JSON.stringify(reply)));
    res.emit('end');
  };
  return req;
});
const route = { provider: 'test', model: 'vision' };
const signal = new AbortController().signal;
async function run(name, args, response) {
  const events = [];
  const session = { id: 'vision-test', requestHeader: () => ({ config: route }),
    append(type, data) { return { seq: events.push({ type, data }) }; } };
  const call = { type: 'tool-call', id: 'call-1', name, arguments: JSON.stringify(args) };
  request = null;
  reply = response;
  const batch = await ctx.tools.execute({ calls: [call], agent: { session }, signal, log: { turn: 1, step: 1 } });
  assert.equal(batch.results[0].result.isError, false);
  const message = events.find(e => e.type === 'tool/result').data.message;
  assert.ok(!JSON.stringify(message).includes(image.data), 'tool/result 不能写入图片正文');
  assert.ok(!JSON.stringify(message).includes('PRIVATE_INPUT'), '不得回显输入或宿主异常');
  return { message, call, text: message.content[0].text };
}

process.env.DSHM_HOME = 'mock';
process.env.DSHM_DEVICE_FORM = 'tablet';
process.env.DSHM_ENTRY_MODULE = 'tablet';
try {
  await ctx.plugin(SessionDataService).await();
  for (const name of ['dsh-session-projection', 'dsh-system-prompt', 'dsh-tools', 'dsh-tool-registry-native']) {
    const plugin = await load(name);
    await ctx.plugin(plugin.default ?? plugin).await();
  }
  await ctx.plugin(await import(entry)).await();
  const store = await ctx.plugin(TestStore).await();
  ctx.provide('llm', { async resolveModelInfo(provider, model) {
    assert.deepEqual({ provider, model }, route);
    return { inputModalities: vision ? ['image', 'text'] : ['text'] };
  } });
  const { call, message, text } = await run('device_screen', {}, screenshot);
  assert.equal(request.action, 'screen');
  assert.deepEqual(request.origin, { sessionId: 'vision-test', callId: call.id });
  assert.deepEqual(message.content.map(b => b.type), ['text', 'image']);
  assert.equal(message.content[1].attachment.attachmentId, id);
  assert.equal(JSON.parse(text).frameId, 'frame1');
  assert.match(text, /64\/32.*32\/16/);
  const messages = [createAssistantMessage({ source: route, content: [call] }), message];
  const config = { models: [{ id: route.model, inputModalities: ['image'] }], defaults: { thinking: 'disabled' } };
  const access = () => undefined;
  const { prepareImages, serialize } = await load('dsh-llm-deepseek');
  const prepared = await prepareImages(messages, config, route.model, ctx.attachments, access, signal);
  const wire = serialize(route, config, prepared.messages, prepared.versions, access);
  const block = wire.messages.at(-1).content[0];
  assert.equal(block.type, 'tool_result');
  assert.deepEqual(block.content.find(b => b.type === 'image').source,
    { type: 'base64', media_type: image.mediaType, data: image.data });
  const { toPiContext } = await load('dsh-llm-pi-ai');
  const pi = await toPiContext({ ...route, messages, signal }, { attachments: ctx.attachments, resolveImageAccess: access });
  const toolResult = pi.messages.at(-1);
  assert.equal(toolResult.role, 'toolResult');
  assert.deepEqual(toolResult.content.find(b => b.type === 'image'),
    { type: 'image', mimeType: image.mediaType, data: image.data });
  for (const b of [...block.content, ...toolResult.content]) {
    if (b.type === 'text') assert.ok(!b.text.includes(image.data));
  }
  console.log('OK  工具附带可还原的图片，DeepSeek 与 pi-ai 均接收图片块，文本保留坐标映射');

  const region = { left: 0, top: 0, right: 40, bottom: 20 };
  // 控件树与截图的坐标相同，最新编号由宿主按会话匹配。
  const tree = 'tree_' + 'b'.repeat(32);
  const point = { action: 'click', x: 30, y: 10 };
  await run('device_actions', { frameId: tree, actions: [point] }, screenshot);
  assert.equal(request.frameId, tree);
  assert.deepEqual(request.actions, [point]);
  await run('device_tap', { x: 30, y: 10, snapshotId: 'img_' + 'a'.repeat(20) }, { ok: true });
  assert.equal(request.x, 30);
  assert.equal(request.y, 10);
  const wrongPage = await run('device_observe', { snapshotId: 'img_' + 'a'.repeat(20), offset: 60 }, {});
  assert.equal(request, null);
  assert.match(wrongPage.text, /frameId.*device_actions/);
  console.log('OK  控件与图像坐标统一交给宿主处理，图片编号不用于控件翻页');
  for (const frameId of ['', '  ']) {
    const ordinary = await run('device_screen', { frameId, wait_ms: 100 }, screenshot);
    assert.equal(ordinary.message.content[1]?.type, 'image');
    assert.equal(request.wait_ms, 100);
    assert.ok(!('frameId' in request));
  }
  for (const input of [{ region }, { frameId: ' ', region }, { frameId: 'frame1' },
    { frameId: 'frame1', region: { ...region, right: 0 } }]) {
    assert.match((await run('device_screen', input, screenshot)).text, /frameId.*region/);
    assert.equal(request, null);
  }
  await run('device_screen', { frameId: 'frame1', region }, screenshot);
  assert.deepEqual(request.region, region);
  const strokes = [{ action: 'stroke', points: [[1, 1], [12, 4], [20, 9]] },
    { action: 'stroke', points: [[22, 10], [17, 1]] }];
  const drawn = await run('device_actions', { frameId: 'frame1', actions: strokes }, {
    ...screenshot, frameId: 'frame-drawn', executed: 2, total: 2, action_sent: true,
  });
  assert.deepEqual(request.actions, strokes);
  assert.equal(JSON.parse(drawn.text).executed, 2);
  assert.equal(drawn.message.content[1]?.type, 'image');
  const batch = Array.from({ length: 8 }, (_, i) => ({ action: 'stroke', points: [[1, i], [5, i + 1]] }));
  const done = { ...screenshot, executed: batch.length, total: batch.length, action_sent: true };
  await run('device_actions', { frameId: 'frame1', actions: batch }, done);
  const shortMs = deadlineMs;
  batch[0].points = Array.from({ length: 256 }, (_, i) => [i % 64, i % 32]);
  await run('device_actions', { frameId: 'frame1', actions: batch }, done);
  const longMs = deadlineMs;
  assert.ok(longMs > 60000 && longMs > shortMs, '长轨迹自动延长 HTTP 截止时间');
  batch[0].duration_ms = 12500;
  const complete = await run('device_actions', { frameId: ' frame1 ', actions: batch }, done);
  assert.ok(deadlineMs > longMs, '客户端预算也应计入指定的笔画时长');
  assert.equal(request.frameId, 'frame1');
  assert.deepEqual(request.actions, batch);
  assert.equal(JSON.parse(complete.text).executed, 8);
  assert.equal(complete.message.content[1].type, 'image');
  console.log('OK  多笔长轨迹和总时长完整传给宿主，客户端超时随点数和指定时长延长');

  const badStroke = await run('device_actions', { frameId: 'frame1', actions: [
    batch[0], { action: 'stroke', points: [[2, 3]] },
  ] }, {
    ok: false, code: 'invalid_plan', step: 2, issue: 'stroke_format', error: 'PRIVATE_INPUT', action_sent: false,
  });
  const badReceipt = JSON.parse(badStroke.text);
  assert.match(badReceipt.screen, /第2步.*至少两个.*duration_ms.*frameId/);
  assert.equal(badReceipt.action_sent, false);
  const interrupted = await run('device_actions', { frameId: 'frame1', actions: batch }, {
    ok: true, reason: 'input_unknown', executed: 0, action_sent: true,
    stroke: { confirmed: 7, total: 255, detail: 'timeout', raw: 'PRIVATE_INPUT' },
  });
  const interruptedReceipt = JSON.parse(interrupted.text);
  assert.deepEqual(interruptedReceipt.stroke, { confirmed: 7, total: 255, detail: 'timeout' });
  assert.equal(interruptedReceipt.executed, 0, '部分线段已确认不等于整笔完成');
  assert.equal(interruptedReceipt.action_sent, true);
  assert.match(interruptedReceipt.note, /勿重复/);
  const untrusted = await run('device_actions', { frameId: 'frame1', actions: batch }, {
    ok: false, code: 'interaction_cancelled', action_sent: true,
    stroke: { confirmed: 0, total: 255, detail: 'PRIVATE_INPUT' },
  });
  assert.deepEqual(JSON.parse(untrusted.text).stroke, { confirmed: 0, total: 255 });
  const oversized = await run('device_actions', { frameId: 'frame1', actions: batch }, {
    ok: false, code: 'request_too_large', action_sent: false, error: 'PRIVATE_INPUT',
  });
  assert.match(JSON.parse(oversized.text).screen, /1 MiB/);
  console.log('OK  拒绝时定位具体步骤，部分笔画仅返回确认进度和已知原因，不泄漏输入或原始回执');
  const actions = [{ action: 'click', x: 4, y: 5 }, { action: 'hotkey', keys: ['CTRL', 'A'] },
    { action: 'type', text: 'PRIVATE_INPUT' }, { action: 'key', key: 'ENTER' }];
  const args = { frameId: 'frame1', actions };
  const partial = await run('device_actions', args, {
    ...screenshot, frameId: 'frame2', action_sent: true, executed: 2, total: 4, reason: 'window_changed',
  });
  assert.equal(request.action, 'actions');
  assert.deepEqual(request.actions, actions);
  assert.equal(partial.message.content[1].type, 'image');
  assert.equal(JSON.parse(partial.text).executed, 2);
  assert.equal(JSON.parse(partial.text).reason, 'window_changed');
  const rejected = await run('device_actions', args, {
    ok: false, action_sent: false, executed: 0, code: 'stale_frame', error: 'PRIVATE_INPUT',
  });
  assert.equal(JSON.parse(rejected.text).reason, 'stale_frame');
  assert.equal(JSON.parse(rejected.text).action_sent, false);
  assert.equal(rejected.message.content.length, 1);
  const desktop = await run('device_screen', {}, { ok: false, code: 'screen_window' });
  assert.match(JSON.parse(desktop.text).screen, /device_launch.*device_key.*device_observe.*device_tap/);
  const launched = await run('device_launch', { bundle: '绘图' }, { ok: true, bundle: 'test.drawing' });
  assert.equal(request.action, 'launch');
  assert.equal(request.bundle, '绘图');
  assert.match(launched.text, /test\.drawing/);
  const choices = await run('device_apps', { query: '连文件' }, { ok: true, output: '"联文件"（demo.linkfiles）' });
  assert.equal(request.action, 'apps');
  assert.equal(request.query, '连文件');
  assert.match(choices.text, /联文件/);
  const protectedClick = await run('device_actions', args, {
    ok: true, reason: 'realtime_exit', executed: 0, total: 1, action_sent: false,
  });
  assert.match(JSON.parse(protectedClick.text).screen, /退出按钮.*系统任务栏/);
  const noPicture = await run('device_actions', args, {
    ok: true, action_sent: true, executed: 1, total: 4, reason: 'input_unknown',
  });
  const receipt = JSON.parse(noPicture.text);
  assert.equal(receipt.action_sent, true);
  assert.equal(receipt.executed, 1);
  assert.equal(receipt.reason, 'input_unknown');
  assert.ok(!('frameId' in receipt));
  assert.equal(noPicture.message.content.length, 1);
  const broken = await run('device_screen', {}, { ...screenshot, image: { ...image, data: 'PRIVATE_INPUT' } });
  assert.equal(broken.message.content.length, 1);
  assert.match(broken.text, /device_observe/);
  await run('device_actions', { ...args, actions: [] }, screenshot);
  assert.equal(request, null);
  vision = false;
  for (const [name, input] of [['device_screen', {}], ['device_actions', args]]) {
    assert.match((await run(name, input, screenshot)).text, /device_observe/);
    assert.equal(request, null);
  }
  vision = true;
  await store.dispose();
  assert.match((await run('device_actions', args, screenshot)).text, /device_observe/);
  assert.equal(request, null);
  console.log('OK  局部截图、批量动作、部分执行和无图失败按实际回执返回，非视觉路由不派发');
} finally {
  hooks.deregister();
  mock.restoreAll();
  await ctx.fiber.dispose();
}
