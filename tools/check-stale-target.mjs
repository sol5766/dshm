/** 用打包版 DSH 工具管线执行当前插件。宿主文件和 HTTP 回执均在内存中模拟。 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { mock } from 'node:test';

const { coreVersion } = JSON.parse(readFileSync(new URL('../hostcore/core-recipe.json', import.meta.url)));
const base = new URL(`../dist/core/work/dsh-core-${coreVersion}/node_modules/@deepseek-ai/`, import.meta.url);
const load = name => import(new URL(name + '/lib/index.js', base));
const { Context } = await load('cordis');
const { SessionDataService } = await load('dsh-session-data');
const ctx = new Context();
const entry = new URL('../hostcore/plugins/dshm-device-control-tools/lib/index.js', import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === entry.href) {
      if (specifier === '@deepseek-ai/dsh-tools') {
        return { shortCircuit: true, url: new URL('dsh-tools/lib/index.js', base).href };
      }
      if (specifier === 'node:fs/promises') {
        const stub = 'export async function readFile() { return JSON.stringify({ baseUrl: "http://localhost" }); }';
        return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stub) };
      }
    }
    return next(specifier, context);
  },
});

let reply, received;
mock.method(http, 'request', (_options, respond) => {
  const req = new EventEmitter();
  req.end = payload => {
    received = JSON.parse(payload);
    const body = typeof reply === 'function' ? reply(received) : reply;
    const res = new EventEmitter();
    res.statusCode = body.ok ? 200 : 502;
    respond(res);
    res.emit('data', Buffer.from(JSON.stringify(body)));
    res.emit('end');
  };
  return req;
});
async function run(name, args, response, concluded = false) {
  reply = response;
  received = undefined;
  const batch = await ctx.tools.execute({
    calls: [{ type: 'tool-call', name, id: 'test', arguments: JSON.stringify(args) }],
    signal: new AbortController().signal,
  });
  const { result } = batch.results[0];
  assert.equal(result.isError, false, JSON.stringify(result.content));
  assert.equal(received?.action, name.slice('device_'.length));
  assert.equal(batch.concluded, concluded);
  assert.equal(result.value.ok, reply.ok);
  assert.equal(result.content[0].text, result.value.text);
  return result.value.text;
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
  const tap = { snapshotId: 's1', x: 120, y: 40 };
  const stopped = { ok: false, code: 'stale_target_exhausted', action_sent: false, conclude_turn: true, error: '校验未通过' };
  const message = await run('device_tap', tap, stopped, true);
  assert.match(message, /^\[stale_target_exhausted\].*未点击/);
  for (const change of [
    { code: 'stale_frame' }, { action_sent: true }, { action_sent: undefined },
    { conclude_turn: false }, { conclude_turn: undefined }, { conclude_turn: 'true' },
  ]) {
    const text = await run('device_tap', tap, { ...stopped, ...change });
    assert.match(text, /^设备操控失败：校验未通过/);
    assert.doesNotMatch(text, /stale_target_exhausted/);
    if (change.action_sent) assert.match(text, /动作已发出/);
  }
  assert.doesNotMatch(await run('device_observe', {}, stopped), /stale_target_exhausted/);
  reply = request => request.x === tap.x ? { ...stopped, conclude_turn: false } : { ok: true };
  const mixed = await ctx.tools.execute({
    calls: [tap, { ...tap, x: 300 }].map((args, i) => ({
      type: 'tool-call', name: 'device_tap', id: 'mixed-' + i, arguments: JSON.stringify(args),
    })),
    signal: new AbortController().signal,
  });
  assert.equal(mixed.concluded, false);
  assert.deepEqual(mixed.results.map(r => r.result.value.ok), [false, true]);
  assert.match(await run('device_tap', tap, { ok: true }), /已点击/);
  console.log('OK  仅明确未派发且宿主要求停止的重复点击结束本轮，普通过期、多目标和后续点击不受影响');

  const browser = {
    ok: true, bundle: 'com.huawei.hmos.browser', snapshotId: 's2', browserAddressNode: 2,
    nodes: [
      { type: 'TextInput', text: '网页搜索', webRootId: '23', bounds: '[0,100][200,200]' },
      { type: 'TextInput', label: '搜索或输入网址', bounds: '[20,20][220,60]' },
    ],
  };
  const summary = await run('device_observe', { limit: 1 }, browser);
  assert.match(summary, /2\. .*\[原生地址栏，.*snapshotId\].*@ \[20,20\]\[220,60\]/);
  assert.doesNotMatch(summary, /网页搜索/);
  const detail = await run('device_observe', { full: true }, browser);
  assert.match(detail, /1\. "网页搜索"[^\n]*\n2\. [^\n]*原生地址栏/);
  for (const change of [{ browserAddressNode: undefined }, { browserAddressNode: 3 }, { bundle: 'example.app' }]) {
    assert.doesNotMatch(await run('device_observe', {}, { ...browser, ...change }), /原生地址栏/);
  }
  console.log('OK  地址栏优先进入精简摘要，保留原始行号和坐标，仅标注宿主确认的华为浏览器控件');
} finally {
  hooks.deregister();
  mock.restoreAll();
  await ctx.fiber.dispose();
}
