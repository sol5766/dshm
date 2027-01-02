'use strict';

// 一张图只授权一次计划。模型使用图片坐标，设备使用物理坐标。
const { randomBytes } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { validateAction, performAction } = require('./dshm-device-input.cjs');

function regionOf(frame, r) {
  if (!r || ![r.left, r.right, r.top, r.bottom].every(Number.isSafeInteger) ||
      r.left < 0 || r.top < 0 || r.right > frame.width || r.bottom > frame.height ||
      r.right <= r.left || r.bottom <= r.top) return null;
  return {
    left: frame.left + Math.floor(r.left * frame.spanX / frame.width),
    top: frame.top + Math.floor(r.top * frame.spanY / frame.height),
    right: frame.left + Math.ceil(r.right * frame.spanX / frame.width),
    bottom: frame.top + Math.ceil(r.bottom * frame.spanY / frame.height),
  };
}

function physical(frame, op) {
  const px = v => frame.left + Math.floor((v + 0.5) * frame.spanX / frame.width);
  const py = v => frame.top + Math.floor((v + 0.5) * frame.spanY / frame.height);
  const inside = (x, y) => Number.isSafeInteger(x) && x >= 0 && x < frame.width &&
    Number.isSafeInteger(y) && y >= 0 && y < frame.height;
  if (!op || typeof op !== 'object' || Array.isArray(op)) return null;
  const result = { ...op };
  if (op.action === 'stroke') {
    if (!Array.isArray(op.points) || op.points.length < 2 ||
        !op.points.every(p => Array.isArray(p) && p.length === 2 && inside(p[0], p[1]))) return null;
    result.points = op.points.map(([x, y]) => [px(x), py(y)]);
  }
  if ('x' in op || 'y' in op) {
    if (!inside(op.x, op.y)) return null;
    result.x = px(op.x);
    result.y = py(op.y);
  }
  if (op.action === 'drag') {
    if (!inside(op.to_x, op.to_y)) return null;
    result.to_x = px(op.to_x);
    result.to_y = py(op.to_y);
  } else if (op.action === 'scroll') {
    if ('dx' in op) {
      if (!Number.isSafeInteger(op.dx) || !inside(op.x - op.dx, op.y)) return null;
      result.dx = px(op.x) - px(op.x - op.dx);
    }
    if ('dy' in op) {
      if (!Number.isSafeInteger(op.dy) || !inside(op.x, op.y - op.dy)) return null;
      result.dy = py(op.y) - py(op.y - op.dy);
    }
  }
  if (!validateAction(result)) return null;
  if (op.action === 'key') result.key = op.key.toUpperCase();
  if (op.action === 'hotkey') result.keys = op.keys.map(key => key.toUpperCase());
  return result;
}

function covered(op, rects) {
  if (!rects?.length) return false;
  if (op.action === 'stroke') {
    return op.points.some(([x, y], i) => i && covered({
      x, y, to_x: op.points[i - 1][0], to_y: op.points[i - 1][1],
    }, rects));
  }
  if (!('x' in op)) return false;
  const x2 = op.to_x ?? (op.x - (op.dx || 0)), y2 = op.to_y ?? (op.y - (op.dy || 0));
  return rects.some(r => Math.max(op.x, x2) >= r.left && Math.min(op.x, x2) < r.right &&
    Math.max(op.y, y2) >= r.top && Math.min(op.y, y2) < r.bottom);
}

function failure(code, error) {
  return { ok: false, code, error, action_sent: false };
}

function createVision(io) {
  let active;
  function clear(sid) {
    if (!active || (sid && active.sid !== sid)) return;
    active = undefined;
  }
  // 控件和截图共用最新一次观察的换算参数；不保留节点、图片或采样像素。
  function registerLayout(layout, id, state, sid, port, opts) {
    clear();
    if (!layout || typeof id !== 'string' || !id) return;
    const { left, top, spanX, spanY, width, height, w, h } = layout;
    const view = state.viewport = { left, top, spanX, spanY, width, height, w, h };
    active = { id, sid, state, port, host: opts.host, view };
  }
  function stage(frame, state, sid, port, opts) {
    const id = 'img_' + randomBytes(10).toString('hex');
    const { width, height, image, window, ballRects, exitRects } = frame;
    registerLayout(frame, id, state, sid, port, opts);
    Object.assign(active, { window, ballRects, exitRects });
    return { ok: true, frameId: id, width, height,
      image: { mediaType: 'image/jpeg', data: image.toString('base64'), width, height } };
  }

  async function run(port, opts, p, state, lease, blocked) {
    const { sid } = lease;
    const signal = lease.controller.signal;
    const started = Date.now();
    const timing = lease.times = {};
    const job = active;
    const current = job && job.state === state && job.sid === sid && job.port === port && job.host === opts.host;
    const scoped = current && job.id === p.frameId;
    const stale = () => failure('stale_frame', '请使用最新截图或控件观察的编号和坐标。');
    const options = { ...opts, signal };
    async function capture(region) {
      signal.throwIfAborted();
      const begin = Date.now();
      // 放大按物理区域取当前内容，不把旧焦点窗口当作裁剪条件。
      const hint = current && !region ? job.window : undefined;
      const frame = await io.captureScreen(port, { ...options, region, window: hint });
      signal.throwIfAborted();
      timing.capture_ms = Date.now() - begin;
      if (!frame?.ok) return failure(frame?.code || 'screen_unavailable', '当前窗口无法安全截图，请使用 device_observe。');
      state.lastCaptureStart = begin;
      lease.screenSample = frame;
      state.needsObservation = false;
      return stage(frame, state, sid, port, opts);
    }
    if (p.action === 'screen') {
      if (p.wait_ms !== undefined) {
        if (!Number.isSafeInteger(p.wait_ms) || p.wait_ms < 0 || p.wait_ms > 3000) {
          return failure('invalid_wait', '等待范围为 0–3000 毫秒。');
        }
        // wait_ms 是两次取图的最小间隔，模型决策和上一张图的采集耗时也算在内。
        const elapsed = state.lastCaptureStart === undefined ? 0 : Math.max(0, Date.now() - state.lastCaptureStart);
        const remaining = Math.max(0, p.wait_ms - elapsed);
        if (remaining) await wait(remaining, undefined, { signal });
        timing.wait_ms = remaining;
      }
      if (p.region !== undefined || p.frameId !== undefined) {
        if (!scoped) return stale();
        const region = regionOf(job.view, p.region);
        if (!region) return failure('invalid_region', '放大区域超出图片范围。');
        clear();
        return capture(region);
      }
      clear();
      return capture();
    }
    if (!scoped) return stale();
    const frame = job.view;
    if (!Array.isArray(p.actions) || !p.actions.length) return failure('invalid_plan', '动作列表为空。');
    const plan = [];
    for (const action of p.actions) {
      const op = physical(frame, action);
      if (!op) return { ...failure('invalid_plan', '请核对动作参数和当前图片坐标。'),
        step: plan.length + 1, issue: action?.action === 'stroke' ? 'stroke_format' : 'action_format' };
      plan.push(op);
    }
    clear();
    let executed = 0, reason;
    const dispatch = () => { lease.sent = true; };
    // 全屏坐标不随焦点切换而改变。整组只查一次自有控件，纯键盘输入不读窗口表。
    signal.throwIfAborted();
    const overlays = plan.some(op => op.action === 'stroke' || 'x' in op)
      ? await io.focusScreen(port, { ...options, overlaysOnly: true }) : undefined;
    signal.throwIfAborted();
    const exitRects = overlays?.exitRects ?? job.exitRects;
    const ballRects = overlays?.ballRects ?? job.ballRects;
    function checkOverlay(op) {
      if (covered(op, exitRects)) return 'realtime_exit';
      const r = ballRects?.find(rect => covered(op, [rect]));
      if (r) {
        blocked({ contains: () => true }, r.left, r.top);
        return 'floating_blocked';
      }
    }
    const input = { ...options, onDispatch: dispatch,
      beforeStrokeBatch: points => checkOverlay({ action: 'stroke', points }),
      onStrokeProgress: progress => { lease.stroke = progress; },
    };
    for (const op of plan) {
      signal.throwIfAborted();
      lease.stroke = undefined;
      if (op.action !== 'stroke') {
        reason = checkOverlay(op);
        if (reason) break;
      }
      const result = await performAction(io, port, input, op);
      if (result?.stroke) lease.stroke = result.stroke;
      signal.throwIfAborted();
      if (!result?.ok) { reason = result?.code || 'input_unknown'; break; }
      dispatch();
      executed++;
      lease.executed = executed;
      timing[executed <= 6 ? 'step_' + executed : 'last_step'] = Date.now() - started;
    }
    const receipt = { ok: true, executed, total: plan.length, action_sent: lease.sent, reason };
    if (reason && lease.stroke) receipt.stroke = lease.stroke;
    if (reason || !executed) return receipt;
    await wait(120, undefined, { signal });
    // 单步可能正常切换前台。返回最新窗口，旧坐标已消费，不能继续用于新图。
    const after = await capture();
    if (!after.ok) return { ...receipt, reason: after.code };
    return { ...after, ...receipt };
  }
  return { run, clear, registerLayout };
}

module.exports = { createVision, physical };
