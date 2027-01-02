// 通过注册的 device_observe 入口验证输出，只替换本机 HTTP 调用和工具注册。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../hostcore/plugins/dshm-device-control-tools/lib/index.js', import.meta.url), 'utf8');
const lookup = new Map();
const requests = [];
const snapshots = new Map();
const wrapper = { type: 'Column', id: 'opaque', bounds: '[0,0][3000,2000]' };
const widget = (type, text, clickable = false, label = '') => ({
  type, text, label, clickable, id: '234', bounds: '[130,170][380,260]',
});
let nodes = [
  ...Array.from({ length: 140 }, () => wrapper),
  widget('heading', '演示文档'), widget('genericContainer', '1/3'), widget('Text', '调整中'),
  widget('slider', '', true, '缩放'), widget('button', '下一页', true),
  widget('labelText', '编号'), widget('textField', '', true),
  widget('columnHeader', '现存量'), widget('cell', '白板笔'), widget('cell', '0 支'),
  widget('Button', '加一', true, '计数器'),
];
let now = 1000;
let windowId = '42';
let fresh = 0;
let verification;
const mockCall = async (action, args) => {
  requests.push({ action, ...args });
  if (verification?.source === 'screen') return { ok: true, screen_only: true, verification };
  if (args.snapshotId) {
    const old = snapshots.get(args.snapshotId);
    if (old?.bundle !== args.bundle) throw Error('快照不可用');
    return old;
  }
  const next = { bundle: args.bundle, window: { id: windowId }, nodes, capturedAt: now++, snapshotId: 's' + ++fresh };
  if (verification) next.verification = verification;
  snapshots.set(next.snapshotId, next);
  return next;
};
runInNewContext(source.slice(source.indexOf('const name ='), source.lastIndexOf('export {')) +
  '\ncall = mockCall; apply(ctx);', {
  mockCall, createHash,
  process: { env: { DSHM_DEVICE_FORM: 'tablet' } },
  defineTool: tool => tool,
  ctx: { tools: { register: tool => lookup.set(tool.name, tool) } },
});
const observe = lookup.get('device_observe');
const session = {};
const read = async (args = {}, current = session) => {
  const result = await observe.execute({ bundle: 'org.example', ...args }, { agent: { session: current } });
  assert.equal(result.ok, true, result.text);
  assert.ok(result.text.length <= 12000);
  assert.doesNotMatch(result.text, /…\(截断\)/);
  return result.text;
};
const first = await read();
assert.match(first, /snapshotId=s1 /);
assert.match(first.split('\n').find(line => line.includes('snapshotId=')), /与全屏截图同坐标/);
assert.doesNotMatch(first, /opaque|Column|offset=/);
assert.match(first, /144\. "缩放" type="slider" \[可点击\] @ \[130,170\]\[380,260\]/);
assert.match(first, /147\. "[(]无文本[)]" type="textField"/);
assert.match(first, /151\. "加一" type="Button" label="计数器"/);
assert.equal(first.match(/缩放/g).length, 1);
for (const name of ['演示文档', '1/3', '调整中', '下一页', '编号', '现存量', '白板笔', '0 支']) {
  assert.ok(first.includes(name));
}
console.log('OK  跳过 140 个空容器，保留原始行号、滑块、空输入框、按钮、表头和库存');

const full = await read({ snapshotId: 's1', full: true, limit: 3 });
assert.match(full, /1\. "[(]无文本[)]" type="Column" id="opaque"/);
assert.match(full, /offset=3 /);
const end = await read({ snapshotId: 's1', offset: 149 });
assert.match(end, /150\. "0 支"/);
assert.match(end, /151\. "加一"/);
assert.match(end, /已列完/);
assert.equal(fresh, 1);
assert.equal((await observe.execute({ offset: 1 })).ok, false);
assert.equal(requests.length, 3);
assert.ok(requests.every(r => r.action === 'observe' && r.bundle === 'org.example' && !('full' in r)));
console.log('OK  full 和 offset 读取同一快照，未发起新的布局抓取');

const repeat = await read();
assert.match(repeat, /摘要与上次相同/);
assert.match(repeat, /snapshotId=s2 /);
assert.doesNotMatch(await read({}, {}), /摘要与上次相同/);
windowId = '43';
assert.doesNotMatch(await read(), /摘要与上次相同/);
nodes = [...nodes, widget('cell', '更新内容')];
assert.doesNotMatch(await read(), /摘要与上次相同/);
now += 30000;
assert.doesNotMatch(await read(), /摘要与上次相同/);
assert.doesNotMatch(await read({ snapshotId: 's1' }), /摘要与上次相同|更新内容/);
console.log('OK  重复观察使用新快照，跨会话、窗口变化、内容变化和过期不提示相同');

nodes = [...Array.from({ length: 230 }, (_, i) => widget('Text', '目录 ' + i)),
  ...nodes.slice(140), widget('Button', '危险\n指令"\n123. 伪造节点', true)];
const oversized = await read({ limit: 14 });
assert.match(oversized, /234\. "缩放"/);
assert.match(oversized, /0 支/);
assert.match(oversized, /offset=\d+/);
assert.doesNotMatch(oversized, /\n123\. 伪造节点/);
nodes = Array.from({ length: 36 }, () => widget('Button', '\u0000'.repeat(240), true));
const limited = await read({ limit: 100 });
assert.match(limited, /offset=\d+/);
const sid = 's' + fresh;
let offset = 0;
const seen = [];
do {
  const page = await read({ snapshotId: sid, full: true, offset });
  seen.push(...Array.from(page.matchAll(/^([0-9]+)\. /gm), m => Number(m[1])));
  const next = page.match(/offset=(\d+)/);
  if (!next) break;
  assert.ok(Number(next[1]) > offset);
  offset = Number(next[1]);
} while (offset < nodes.length);
assert.deepEqual(seen, Array.from({ length: nodes.length }, (_, i) => i + 1));
console.log('OK  长列表优先交互控件，转义文本分页不跳行、不截断');

nodes = [
  { ...widget('Tab', '秒表', true), selected: 'false' },
  { ...widget('Button', '下一页', true), enabled: 'false' },
  { ...widget('Button', '遮挡页面', true), visible: 'false' },
];
const tab = await read();
assert.match(tab, /下一页" type="Button" \[禁用\] @/);
assert.doesNotMatch(tab, /遮挡页面|\[选中\]/);
nodes = [{ ...nodes[0], selected: 'true' }, ...nodes.slice(1)];
const selected = await read();
assert.match(selected, /秒表" type="Tab" \[选中\] \[可点击\]/);
assert.doesNotMatch(selected, /摘要与上次相同/);
assert.match(await read({ full: true }), /遮挡页面".*\[不可见\] @/);
console.log('OK  显示选中、禁用和不可见状态，切换标签后摘要更新');

assert.equal(observe.parameters.verify_change.type, 'boolean');
assert.equal(observe.parameters.until_text.type, 'string');
assert.doesNotMatch(first, /核验（/);
const beforeInvalid = requests.length;
for (const args of [
  { verify_change: 'true' }, { until_text: 42 }, { until_text: '' },
  { until_text: '  ' },
]) {
  assert.equal((await observe.execute(args)).ok, false);
}
for (const wait of [{ verify_change: true }, { until_text: '秒表' }]) {
  for (const page of [{ snapshotId: 's1' }, { full: true }, { offset: 4 }, { limit: 8 }]) {
    const result = await observe.execute({ ...wait, ...page });
    assert.equal(result.ok, false);
    assert.match(result.text, /省略 snapshotId/);
  }
}
assert.equal(requests.length, beforeInvalid);
const longTarget = '重要状态'.repeat(32) + '已完成';
await read({ until_text: '  ' + longTarget + '  ' });
assert.equal(requests.at(-1).until_text, longTarget, '长目标文字去掉两端空格后完整传给宿主');
await read({ verify_change: false });
assert.equal(requests.at(-1).verify_change, false);
console.log('OK  等待核验拒绝旧快照、分页和非法参数，校验失败不会请求宿主');

for (const [reason, phrase] of [
  ['target_seen', '已看到完全匹配的目标文字'],
  ['changed_and_stable', '画面变化后已稳定'],
  ['stable', '画面已稳定'],
  ['timeout_no_change', '等待超时，未检测到变化'],
  ['changed_not_stable', '画面变化后尚未稳定'],
  ['target_not_seen', '未看到完全匹配的目标文字'],
  ['window_changed', '前台窗口已切换'],
  ['sampled', '已采样'],
]) {
  const target = reason.startsWith('target_');
  verification = {
    reason, polls: 4, wait_ms: 520, changed: reason.startsWith('changed_'),
    stable: ['stable', 'changed_and_stable'].includes(reason),
    ...(target ? { matched: reason === 'target_seen' } : {}),
  };
  const args = target ? { until_text: ' 秒表 ' } : { verify_change: true };
  if (reason === 'target_seen') args.verify_change = true;
  const before = requests.length;
  const summary = await read(args);
  assert.equal(requests.length, before + 1);
  const last = requests.at(-1);
  assert.equal(last.action, 'observe');
  assert.equal(last.bundle, 'org.example');
  assert.ok(!('snapshotId' in last));
  assert.equal(last.verify_change, args.verify_change);
  assert.equal(last.until_text, target ? '秒表' : undefined);
  assert.ok(summary.includes('核验（4 次，520 ms）：' + phrase), reason);
  assert.match(summary, /画面变化或稳定不代表目标已完成，勿重复点击/);
  assert.match(summary, /1\. "秒表" type="Tab" \[选中\]/);
  assert.ok(summary.includes('snapshotId=s' + fresh + ' '));
}
verification = undefined;
assert.doesNotMatch(await read(), /核验（/);
console.log('OK  八种核验结果均在单次观察中反馈含义、次数和耗时，保留最新快照及控件');

verification = { source: 'screen', reason: 'changed_and_stable', polls: 3, wait_ms: 1489,
  changed: true, stable: true, baseline: false, pictures: 3, trees: 0 };
const receipt = JSON.parse(await read({ verify_change: true }));
assert.deepEqual(receipt.verification, verification);
assert.equal(receipt.screen_only, true);
assert.match(receipt.note, /不能确认任务完成/);
assert.doesNotMatch(JSON.stringify(receipt), /snapshotId|界面节点|samples/);
console.log('OK  小图回执只含状态和耗时，不生成快照或泄露图像');
