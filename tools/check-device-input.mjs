/** 真实 HDC 动作封装，替换 session.exec，绝不连接设备。 */
import assert from 'node:assert/strict';
import { validateAction, performAction } from '../hostcore/app/dshm-device-input.cjs';
import { tap, swipe, key, inputText, runShell } from '../hostcore/app/dshm-device-control.cjs';

const point = { x: 50, y: 400 };
const click = { action: 'click', ...point };
const drag = { action: 'drag', ...point, to_x: 80, to_y: 90 };
const stroke = { action: 'stroke', points: [[50, 400], [90, 145], [120, 200]] };
const first = 'startX:50, startY:400, endX:90, endY:145\nfingerCount:1\n';
const second = 'startX:90, startY:145, endX:120, endY:200\nfingerCount:1\n';
const timing = 'keepTimeMs:0\nsmoothTimeMs:84\n';
const pathCommand = 'uinput -T -m 50 400 90 145 84 && uinput -T -m 90 145 120 200 84';
const hotkey = (...keys) => ({ action: 'hotkey', keys });
const type = text => ({ action: 'type', text });
const io = { tap, swipe, key, inputText, runShell };
const success = { ok: true, output: 'No Error\r\n' };
const position = 'start coordinate: (50, 400)\n  end coordinate: (50, 400)\n     smooth time: 10 ms\n      trace mode: true\n';
const dragged = ms => `start coordinate: (50, 400)\n  end coordinate: (80, 90)\n      total time: ${ms}ms\n`;

async function run(op, reply = success, api = io, controller = new AbortController(), hooks = {}) {
  const commands = [], budgets = [];
  let sent = 0;
  const port = 5010;
  const session = {
    async exec(target, command, opts) {
      assert.equal(target, port);
      assert.equal(opts.signal, controller.signal);
      commands.push(command);
      budgets.push(opts.commandTimeoutMs);
      opts.onDispatch();
      return typeof reply === 'function' ? reply(controller, command, commands.length) : reply;
    },
  };
  const result = await performAction(api, port, {
    ...hooks, session, signal: controller.signal, onDispatch() { sent++; },
  }, op);
  assert.equal(sent, commands.length);
  if (op?.action !== 'stroke') assert.ok(sent <= 1, '非轨迹动作只能派发一次');
  return { commands, budgets, result };
}

for (const op of [
  null, [], 'click', {}, { action: 'shell' }, { ...click, cmd: 'other' }, { ...click, doubleClick: true },
  { ...click, x: '1' }, { ...click, y: -1 }, { ...click, x: 1.2 }, { ...click, y: Infinity },
  { ...click, x: 2 ** 32 }, { ...click, get y() { throw Error('不应执行属性访问器'); } },
  { action: 'scroll', ...point, dy: 0 }, { action: 'scroll', ...point, dy: 401 },
  { action: 'scroll', ...point, dx: 0, dy: 0 }, { action: 'scroll', ...point, dx: 51, dy: 2 },
  { action: 'scroll', ...point, dx: 5, dy: '0' },
  { action: 'scroll', ...point, dy: '10' }, { ...drag, duration_ms: 0 }, { ...drag, duration_ms: 15001 },
  { ...drag, to_x: 50, to_y: 400 }, { ...drag, to_y: '5 -c 1' }, { ...drag, duration_ms: 0.5 },
  { ...stroke, cmd: 'other' }, { ...stroke, duration_ms: 0 },
  { ...stroke, duration_ms: 1.5 }, { ...stroke, duration_ms: 30001 }, { ...stroke, duration_ms: '500' },
  ...[null, [], [[0, 0]], [...Array(24).fill([1, 1]), [1, -1]], [[1, 1], , [3, 4]], [[0, 0], [1, 2, 3]],
    [[0, 1], [2, '8 && echo x']], [[0, 0], [1, 2.5]], [[0, 0], [1, 65536]], [[-1, 0], [1, 0]],
    [[0, 0], Object.defineProperty([1, 2], '0', { get() { throw Error('不得执行访问器'); } })],
  ].map(points => ({ action: 'stroke', points })),
  { action: 'key', key: 'POWER' }, { action: 'key', key: 2054 }, { action: 'key', key: 'ENTER 1' },
  hotkey('CTRL'), hotkey('CTRL', 'ALT', 'DELETE'), hotkey('ALT', 'TAB'), hotkey('CTRL', 'W'),
  hotkey('CTRL', 'SHIFT+Z'), hotkey('META', 'L'), hotkey('CTRL', 'A', 'A'),
  type(''), type('x'.repeat(65535)), type('字'.repeat(21845)), type("'".repeat(16384)),
  type('a\nb'), type('\u0000'), type('a\u202eb'), type('\ud800'), type({}),
]) {
  assert.equal(validateAction(op), false);
  const { result, commands } = await run(op);
  assert.equal(result.code, 'invalid_action');
  assert.equal(commands.length, 0);
}
console.log('OK  动作、物理坐标、位移、时间、文本及组合键白名单，拒绝未声明字段');

const ui = 'uitest uiInput ';
const cases = [
  [click, ui + 'click 50 400'],
  [{ ...point, action: 'double_click' }, ui + 'doubleClick 50 400'],
  [{ ...point, action: 'long_press' }, ui + 'longClick 50 400'],
  [{ ...point, action: 'scroll', dy: 120 }, ui + 'swipe 50 400 50 280'],
  [{ ...point, action: 'scroll', dx: 35 }, ui + 'swipe 50 400 15 400'],
  [{ ...point, action: 'scroll', dy: -20 }, ui + 'swipe 50 400 50 420'],
  [{ ...point, action: 'scroll', dx: 0, dy: 120 }, ui + 'swipe 50 400 50 280'],
  [{ ...point, action: 'scroll', dx: 35, dy: 0 }, ui + 'swipe 50 400 15 400'],
  [{ ...point, action: 'scroll', dx: -35, dy: 120 }, ui + 'swipe 50 400 85 280'],
  [{ ...point, action: 'move' }, 'uinput -M -m 50 400 50 400 10 --trace', position],
  [{ ...point, action: 'right_click' }, 'uinput -M -m 50 400 50 400 10 --trace -c 1', position + 'click 1\n'],
  [drag, 'uinput -M -g 50 400 80 90 400', dragged(400)],
  [stroke, pathCommand, first + second],
  [stroke, pathCommand, first + timing + second + timing + 'If the command does not work as expected, check coordinates\n'],
  [{ ...drag, duration_ms: 650 }, 'uinput -M -g 50 400 80 90 650', dragged(650)],
  [type('文档标题 123🙂'), ui + "text '文档标题 123🙂'"],
  [type("' ; echo test"), ui + "text ''\\'' ; echo test'"],
  [type("it' s 'ok'"), ui + "text 'it'\\'' s '\\''ok'\\'''"],
  [type('$(echo test)|a\\b; & "x" <y>'), ui + 'text \'$(echo test)|a\\b; & "x" <y>\''],
  [type('字'.repeat(21844) + 'ok'), ui + "text '" + '字'.repeat(21844) + "ok'"],
  [{ action: 'key', key: 'Enter' }, ui + 'keyEvent 2054'],
  [{ action: 'key', key: 'back' }, ui + 'keyEvent Back'],
  [hotkey('Ctrl', 'shift', 'z'), ui + 'keyEvent 2072 2047 2042'],
  [hotkey('CTRL', 'A'), ui + 'keyEvent 2072 2017'],
  [hotkey('CTRL', 'SHIFT', 'Z'), ui + 'keyEvent 2072 2047 2042'],
  [hotkey('SHIFT', 'HOME'), ui + 'keyEvent 2047 2081'],
];
for (const [key, code] of Object.entries({
  BACK: 'Back', HOME: 'Home', ENTER: 2054, TAB: 2049, ESC: 2070, BACKSPACE: 2055,
  DELETE: 2071, SPACE: 2050, LEFT: 2014, RIGHT: 2015, UP: 2012, DOWN: 2013, END: 2082,
})) cases.push([{ action: 'key', key }, ui + 'keyEvent ' + code]);
for (const [op, expected, output = success.output] of cases) {
  assert.equal(validateAction(op), true);
  for (const api of [io, { runShell }]) {
    const { result, commands, budgets } = await run(op, { ok: true, output }, api);
    assert.deepEqual(commands, [expected]);
    if (op.action === 'drag') assert.deepEqual(budgets, [3000 + (op.duration_ms ?? 400)]);
    assert.deepEqual(result, { ok: true });
  }
}
console.log('OK  混合大小写快捷键、双轴滚动、拖动预算和文本转义，长文本只传一个参数');

// 从实际下发的命令生成模拟回显，再独立核对各段首尾、时长和预算。
const path = n => Array.from({ length: n }, (_, i) => [10 + i, 100 + i % 7]);
function parseBatch(command) {
  return command.split(' && ').map(line =>
    /^uinput -T -m (\d+) (\d+) (\d+) (\d+) (\d+)$/.exec(line).slice(1).map(Number));
}
function acknowledge(_controller, command) {
  const output = parseBatch(command).map(([x, y, tx, ty, ms]) =>
    `startX:${x}, startY:${y}, endX:${tx}, endY:${ty}\r\nfingerCount:1\r\nkeepTimeMs:0\r\nsmoothTimeMs:${ms}\r\n` +
    'If the command does not work as expected, check whether the specified coordinates exceed the screen boundary\r\n');
  return { ok: true, output: output.join('') + '\0' };
}
for (const [count, duration] of [[7], [8], [21], [24, 500], [241], [5, 4000], [3, 30000], [8, 1]]) {
  const op = { action: 'stroke', points: path(count) };
  if (duration !== undefined) op.duration_ms = duration;
  const progress = [], checks = [];
  const { result, commands, budgets } = await run(op, acknowledge, io, new AbortController(), {
    beforeStrokeBatch(points) { checks.push(points); },
    onStrokeProgress(p) { progress.push({ ...p }); },
  });
  assert.deepEqual(result, { ok: true });
  const batches = commands.map(parseBatch);
  if (count > 7) assert.ok(batches.length > 1);
  const all = batches.flat();
  assert.deepEqual(all.map(s => s.slice(0, 4)), op.points.slice(1).map((p, i) => [...op.points[i], ...p]));
  assert.ok(all.every(s => s[4] >= 1 && s[4] <= 15000));
  const elapsed = segments => segments.reduce((sum, s) => sum + s[4], 0);
  assert.equal(elapsed(all), Math.max(count - 1, duration ?? 84 * (count - 1)));
  let confirmed = 0;
  for (const [i, batch] of batches.entries()) {
    assert.ok(batch.length <= 6);
    assert.deepEqual(checks[i], op.points.slice(confirmed, confirmed + batch.length + 1));
    assert.equal(budgets[i], 2000 + 500 * batch.length + elapsed(batch));
    confirmed += batch.length;
    assert.deepEqual(progress[i], { confirmed, total: count - 1 });
  }
  assert.equal(progress.length, commands.length);
}
console.log('OK  21、24 和 241 点整笔分批，无丢点或重复，按每批实际时长和段数分配超时');

for (const detail of ['timeout', 'transport', 'ack', 'cancelled', 'interrupted']) {
  const points = path(24);
  const control = new AbortController();
  const { commands, result } = await run({ action: 'stroke', points }, (controller, command, n) => {
    if (n === 1) return acknowledge(controller, command);
    if (detail === 'timeout') return { ok: false, error: '命令执行超时' };
    if (detail === 'transport') return { ok: false, error: '连接中断' };
    return { ok: true, output: 'partial' };
  }, io, control, {
    beforeStrokeBatch(batch) {
      if (detail === 'interrupted' && batch[0][0] === points[6][0]) return 'window_changed';
    },
    onStrokeProgress() { if (detail === 'cancelled') control.abort(); },
  });
  const blocked = detail === 'interrupted' || detail === 'cancelled';
  assert.equal(result.code, blocked ? (detail === 'interrupted' ? 'window_changed' : 'interaction_cancelled') : 'input_unknown');
  assert.deepEqual(result.stroke, { confirmed: 6, total: 23, detail });
  assert.equal(commands.length, blocked ? 1 : 2);
  assert.deepEqual(commands.flatMap(parseBatch).map(s => s.slice(0, 2)), points.slice(0, commands.length * 6));
}
console.log('OK  批间取消、切窗、超时或回执缺失只报告已确认段，停止余下轨迹，不重放');

for (const altered of [{ doubleClick: true }, { x: 77 }]) {
  const { result, commands } = await run(click, success, {
    async tap(...args) { return { ...await tap(...args), ...altered }; },
  });
  assert.equal(commands.length, 1);
  assert.equal(result.code, 'input_unknown');
}
for (const [op, reply] of [
  [drag, { ok: true, output: dragged(401) }],
  ...[first, second + first, first + 'parameter error\n' + second,
    first + second + 'smoothTimeMs:100\n'].map(output => [stroke, { ok: true, output }]),
  [{ ...point, action: 'right_click' }, { ok: true, output: position + 'click 0' }],
  [hotkey('CTRL', 'V'), { ok: true, output: 'No Error\nusage: unexpected' }],
  [type('private text'), { ok: false, error: 'private text' }],
  [type('private text'), () => { throw Error('private text'); }],
  [click, { ok: true }], [click, { ok: true, output: '' }],
]) {
  const { result, commands } = await run(op, reply);
  assert.equal(commands.length, 1);
  assert.equal(result.code, 'input_unknown');
  assert.ok(!JSON.stringify(result).includes('private text'));
}
const aborted = new AbortController();
aborted.abort();
const before = await run(click, success, io, aborted);
assert.equal(before.commands.length, 0);
assert.equal(before.result.code, 'interaction_cancelled');
const after = await run(click, controller => { controller.abort(); return success; });
assert.equal(after.commands.length, 1);
assert.equal(after.result.code, 'interaction_cancelled');
console.log('OK  改义、缺失或异常回执不重发，取消前后检查，错误不包含输入正文');
