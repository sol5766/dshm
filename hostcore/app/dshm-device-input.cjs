'use strict';

// 调用方负责帧、焦点窗口和遮挡检查。本层只接受物理像素和有限的输入语义。
// 键码来自 HarmonyOS SDK @ohos.multimodalInput.keyCode。HOME 返回桌面，MOVE_HOME 为行首。
const KEYS = new Map(Object.entries({
  ENTER: 2054, TAB: 2049, BACK: 'Back', ESC: 2070, HOME: 'Home', BACKSPACE: 2055,
  DELETE: 2071, SPACE: 2050, LEFT: 2014, RIGHT: 2015, UP: 2012, DOWN: 2013,
  MOVE_HOME: 2081, END: 2082, PAGE_UP: 2068, PAGE_DOWN: 2069,
}));
const CHORDS = new Map([
  ['CTRL+A', '2072 2017'], ['CTRL+C', '2072 2019'], ['CTRL+X', '2072 2040'],
  ['CTRL+V', '2072 2038'], ['CTRL+Z', '2072 2042'], ['CTRL+Y', '2072 2041'],
  ['CTRL+SHIFT+Z', '2072 2047 2042'], ['CTRL+F', '2072 2022'],
]);
for (const name of ['LEFT', 'RIGHT', 'UP', 'DOWN', 'HOME', 'END']) {
  const key = KEYS.get(name === 'HOME' ? 'MOVE_HOME' : name);
  CHORDS.set('CTRL+' + name, '2072 ' + key);
  CHORDS.set('SHIFT+' + name, '2047 ' + key);
  CHORDS.set('CTRL+SHIFT+' + name, '2072 2047 ' + key);
}
const pixel = n => Number.isSafeInteger(n) && n >= 0 && n <= 65535;
const denied = (code, error) => ({ ok: false, code, error });

const SEGMENT_MS = 84;
// 限制的是单次 HDC 占用时间，整笔可以跨任意多批。批间可以停下或切换指令。
const BATCH_SEGMENTS = 6;
function validPath(points) {
  if (!Array.isArray(points) || points.length < 2) return false;
  for (let i = 0; i < points.length; i++) {
    const p = Object.getOwnPropertyDescriptor(points, i)?.value;
    if (!Array.isArray(p) || p.length !== 2 ||
        !pixel(Object.getOwnPropertyDescriptor(p, 0)?.value) ||
        !pixel(Object.getOwnPropertyDescriptor(p, 1)?.value)) return false;
  }
  return true;
}

// 作为一个 shell 参数逐字传给 uitest，单引号通过结束引用、转义、重新引用表示。
function textArgument(text) {
  if (typeof text !== 'string' || !text.length || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text)) return null;
  const quoted = "'" + text.replaceAll("'", "'\\''") + "'";
  return Buffer.byteLength(quoted) <= 65536 ? quoted : null;
}

function validateAction(op) {
  if (!op || typeof op !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(op))) return false;
  const fields = Reflect.ownKeys(op);
  if (!fields.includes('action') || fields.some(k => !Object.hasOwn(Object.getOwnPropertyDescriptor(op, k), 'value'))) return false;
  const exact = (...keys) => fields.length === keys.length + 1 && keys.every(k => fields.includes(k));
  const point = pixel(op.x) && pixel(op.y);
  switch (op.action) {
    case 'click': case 'double_click': case 'right_click': case 'move': case 'long_press':
      return exact('x', 'y') && point;
    case 'stroke':
      return validPath(op.points) && (exact('points') || (exact('points', 'duration_ms') &&
        Number.isSafeInteger(op.duration_ms) && op.duration_ms > 0 && op.duration_ms <= 15000 * (op.points.length - 1)));
    case 'scroll':
      return point && (exact('x', 'y', 'dy') || exact('x', 'y', 'dx') || exact('x', 'y', 'dx', 'dy')) &&
        (!('dx' in op) || (Number.isSafeInteger(op.dx) && pixel(op.x - op.dx))) &&
        (!('dy' in op) || (Number.isSafeInteger(op.dy) && pixel(op.y - op.dy))) && !!(op.dx || op.dy);
    case 'drag':
      return point && pixel(op.to_x) && pixel(op.to_y) && (op.x !== op.to_x || op.y !== op.to_y) &&
        (exact('x', 'y', 'to_x', 'to_y') || (exact('x', 'y', 'to_x', 'to_y', 'duration_ms') &&
          Number.isSafeInteger(op.duration_ms) && op.duration_ms >= 1 && op.duration_ms <= 15000));
    case 'key':
      return exact('key') && typeof op.key === 'string' && KEYS.has(op.key.toUpperCase());
    case 'hotkey':
      return exact('keys') && Array.isArray(op.keys) && [2, 3].includes(op.keys.length) &&
        op.keys.every(k => typeof k === 'string' && /^[a-z]+$/i.test(k)) && CHORDS.has(op.keys.join('+').toUpperCase());
    case 'type':
      return exact('text') && textArgument(op.text) !== null;
    default: return false;
  }
}

async function drawStroke(io, port, opts, op) {
  const total = op.points.length - 1;
  const duration = Math.max(total, op.duration_ms ?? total * SEGMENT_MS);
  const at = i => Math.round(i * duration / total);
  const batchSize = Math.max(1, Math.min(BATCH_SEGMENTS, Math.floor(1500 * total / duration)));
  const progress = { confirmed: 0, total };
  const stop = (code, detail) => ({ ok: false, code, stroke: { ...progress, detail } });
  // -T -m 的多个坐标对会变成多指触控。每段独立划动，批次边界沿用上一段的终点。
  for (let start = 0; start < total; start += batchSize) {
    const end = Math.min(total, start + batchSize);
    if (opts.signal?.aborted) return stop('interaction_cancelled', 'cancelled');
    if (opts.beforeStrokeBatch) {
      const reason = await opts.beforeStrokeBatch(op.points.slice(start, end + 1));
      if (reason) return stop(reason, 'interrupted');
    }
    if (opts.signal?.aborted) return stop('interaction_cancelled', 'cancelled');
    const commands = [], expected = [], times = [];
    for (let i = start; i < end; i++) {
      const [x, y] = op.points[i], [tx, ty] = op.points[i + 1];
      const ms = at(i + 1) - at(i);
      commands.push(`uinput -T -m ${x} ${y} ${tx} ${ty} ${ms}`);
      expected.push(`startX:${x}, startY:${y}, endX:${tx}, endY:${ty}`, 'fingerCount:1');
      times.push('smoothTimeMs:' + ms);
    }
    // 触摸时间之外，还要给每个 uinput 进程的启动和本次 HDC 往返留时间。
    const commandTimeoutMs = 2000 + 500 * commands.length + at(end) - at(start);
    let result;
    try {
      result = await io.runShell(port, commands.join(' && '), { ...opts, commandTimeoutMs });
    } catch {
      return opts.signal?.aborted ? stop('interaction_cancelled', 'cancelled') : stop('input_unknown', 'transport');
    }
    if (!result?.ok || result.error || typeof result.output !== 'string') {
      return stop('input_unknown', result?.error === '命令执行超时' ? 'timeout' : 'transport');
    }
    const lines = result.output.replace(/\0+$/, '').split(/\r?\n/).map(s => s.trim()).filter(s =>
      s && s !== 'keepTimeMs:0' && !s.startsWith('If the command does not work as expected,'));
    const actual = lines.filter(s => !s.startsWith('smoothTimeMs:'));
    const timing = lines.filter(s => s.startsWith('smoothTimeMs:'));
    if (actual.length !== expected.length || actual.some((s, i) => s !== expected[i]) ||
        (timing.length && (timing.length !== times.length || timing.some((s, i) => s !== times[i])))) {
      return stop('input_unknown', 'ack');
    }
    progress.confirmed = end;
    opts.onStrokeProgress?.(progress);
    if (opts.signal?.aborted) return stop('interaction_cancelled', 'cancelled');
  }
  return { ok: true };
}

// 仅接受与这一次指针动作完全相符的回显。uinput 成功及失败都可能正常关闭 HDC 通道。
function mouse(op) {
  const { x, y } = op;
  const lines = ['start coordinate: (' + x + ', ' + y + ')'];
  if (op.action === 'drag') {
    const ms = op.duration_ms ?? 400;
    lines.push(`end coordinate: (${op.to_x}, ${op.to_y})`, `total time: ${ms}ms`);
    return { command: `uinput -M -g ${x} ${y} ${op.to_x} ${op.to_y} ${ms}`, lines };
  }
  // --trace 明确以屏幕为坐标系。定位与按钮按下、抬起必须属于同一条命令。
  let command = `uinput -M -m ${x} ${y} ${x} ${y} 10 --trace`;
  lines.push(`end coordinate: (${x}, ${y})`, 'smooth time: 10 ms', 'trace mode: true');
  if (op.action === 'right_click') {
    command += ' -c 1';
    lines.push('click 1');
  }
  return { command, lines };
}

async function performAction(io, port, opts, op) {
  if (!validateAction(op)) return denied('invalid_action', '动作名称或参数不受支持，未执行');
  const cancelled = () => denied('interaction_cancelled', '输入已中断，请重新观察后再决定');
  const unknown = () => denied('input_unknown', '输入回执未确认，请重新观察，不要重复操作');
  if (opts.signal?.aborted) return cancelled();
  const { action, x, y } = op;
  const send = args => io.runShell(port, 'uitest uiInput ' + args, opts);
  let result, lines;
  try {
    switch (action) {
      case 'stroke':
        return await drawStroke(io, port, opts, op);
      case 'move': case 'right_click': case 'drag': {
        const spec = mouse(op);
        lines = spec.lines;
        result = await io.runShell(port, spec.command, action === 'drag'
          ? { ...opts, commandTimeoutMs: 3000 + (op.duration_ms ?? 400) } : opts);
        break;
      }
      case 'click': case 'double_click': {
        const doubleClick = action === 'double_click';
        // 显式传入单双击，禁止根据辅助模式更改动作。保留原始回执以供校验。
        result = io.tap ? await io.tap(port, { x, y, doubleClick }, { ...opts, fastInput: false })
          : await send(`${doubleClick ? 'doubleClick' : 'click'} ${x} ${y}`);
        if ((result?.doubleClick !== undefined && result.doubleClick !== doubleClick) ||
            (result?.x !== undefined && result.x !== x) || (result?.y !== undefined && result.y !== y)) return unknown();
        break;
      }
      case 'long_press':
        result = await send(`longClick ${x} ${y}`);
        break;
      case 'scroll': {
        const x2 = x - (op.dx || 0), y2 = y - (op.dy || 0);
        result = io.swipe ? await io.swipe(port, { x1: x, y1: y, x2, y2 }, { ...opts, fastInput: false })
          : await send(`swipe ${x} ${y} ${x2} ${y2}`);
        break;
      }
      case 'key': {
        const code = KEYS.get(op.key.toUpperCase());
        result = io.key && typeof code === 'string' ? await io.key(port, code, opts) : await send('keyEvent ' + code);
        break;
      }
      case 'hotkey':
        // 单次组合键事件交给 uitest 成对释放，禁止拆成可被中断的多次 keyDown/keyUp。
        result = await send('keyEvent ' + CHORDS.get(op.keys.join('+').toUpperCase()));
        break;
      case 'type':
        result = io.inputText ? await io.inputText(port, op.text, opts) : await send('text ' + textArgument(op.text));
        break;
    }
    if (opts.signal?.aborted) return cancelled();
    if (result?.ok !== true || result.error || typeof result.output !== 'string') return unknown();
    const output = result.output.replace(/\0+$/, '').trim();
    if (lines) {
      const actual = output.split(/\r?\n/).map(line => line.trim());
      if (actual.length !== lines.length || actual.some((line, i) => line !== lines[i])) return unknown();
    } else if (!/^No Error[.!]?$/i.test(output)) return unknown();
    return { ok: true };
  } catch {
    // 可能已经派发，不能重试或向上层回传包含输入正文的 HDC 异常。
    return opts.signal?.aborted ? cancelled() : unknown();
  }
}

module.exports = { validateAction, performAction, textArgument };
