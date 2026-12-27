'use strict';

// 无线调试的实时路径。模型只读用户的翻页条件，所有输入由 HDC 串行提交。
const { createHash } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { pageIntent, pageNumber, accepts, predict, sampleDelay } = require('./dshm-interaction.cjs');
const { localTap, browserAddress, addressHit } = require('./dshm-device-local.cjs');
const { createVision } = require('./dshm-device-vision.cjs');
const { ALL_WINDOWS, exitButtonRects } = require('./dshm-device-screen.cjs');

function rect(bounds) {
  const match = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(bounds);
  if (!match) return null;
  const [, l, t, r, b] = match.map(Number);
  if (r <= l || b <= t) return null;
  return { x: Math.floor((l + r) / 2), y: Math.floor((t + b) / 2),
    contains: (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= l && y >= t && x < r && y < b };
}

function exact(frame, text) {
  const matches = frame.nodes.filter(n => (n.text || n.label || '').trim() === text);
  return matches.length === 1 ? matches[0] : null;
}

// GEM-W00 的 ArkWeb 在连续完整读帧时会整体更换网页节点编号的高位。
// 仅对单一、无重复 ID、整棵树共享同一前缀的普通页面比较树内编号。原始 ID 仍用于定位。
function webIdBase(frame, addressOnly = false) {
  if (frame.bundle !== 'com.huawei.hmos.browser' || unsafePanel(frame)) return null;
  const roots = frame.nodes.filter(n => n.type === 'rootWebArea');
  if (roots.length !== 1 || !/^\d{13,19}$/.test(roots[0].id)) return null;
  const root = roots[0].id;
  const span = 1n << 40n;
  const base = BigInt(root) - 1n;
  if (base <= 0n || base % span !== 0n) return null;
  const seen = new Set();
  for (const n of frame.nodes) {
    if (!n.webRootId) continue;
    if (n.webRootId !== root || !/^\d{13,19}$/.test(n.id) || seen.has(n.id) ||
        BigInt(n.id) <= base || BigInt(n.id) >= base + span) return null;
    seen.add(n.id);
  }
  return (seen.size > 1 || addressOnly) && seen.has(root) ? base : null;
}

function digest(frame, addressOnly = false) {
  // 序列引用原始行号。包括空白节点，防止空白行插入后行号错位。
  const base = webIdBase(frame, addressOnly);
  const nodes = frame.nodes.map(n => [
    base !== null && n.webRootId ? 'web:' + (BigInt(n.id) - base) : n.id,
    n.type, n.text, n.label, n.bounds, n.clickable, n.componentId, n.webState, n.enabled, n.visible, n.selected,
  ]);
  return createHash('sha256').update(JSON.stringify([frame.bundle, frame.window, frame.page, frame.accessibilityDoubleTap, nodes])).digest('hex');
}

function sameWindow(a, b) {
  return b.ok && b.window && a.bundle === b.bundle && a.window.id === b.window.id &&
    a.window.bounds === b.window.bounds && a.page === b.page && b.window.focused !== false;
}

function sameAddress(a, b, p) {
  return sameWindow(a, b) && addressHit(a, p) && addressHit(b, p) &&
    webIdBase(a, true) !== null && webIdBase(b, true) !== null && digest(a, true) === digest(b, true);
}

// 只用来合并失败，不作为任何点击的授权。地址栏内换坐标不算换目标。
function tapKey(frame, p) {
  const hit = p.text ? exact(frame, p.text.trim()) :
    frame.nodes.findLast(n => n.clickable && rect(n.bounds)?.contains(p.x, p.y));
  return JSON.stringify([frame.bundle, frame.window.id, frame.page,
    hit ? [hit.type, hit.componentId, hit.bounds] : [p.x, p.y, p.text]]);
}

function unstableTarget(state, callId) {
  return { ...error('stale_target_exhausted', '同一目标连续校验失败，未点击，停止重试。'),
    conclude_turn: !!callId && state.onlyTap === callId };
}

function unsafePanel(frame) {
  return frame.accessibilityDoubleTap || frame.nodes.some(n =>
    /密码|授权|转账|提交|付款|支付|购买|删除|发送|确认|登录|允许访问|验证码|取消|卸载|清空|转出|\b(pay|delete|submit|send|confirm|allow|purchase)\b/i.test(n.text + ' ' + n.label)
    || /dialog|popup|menuitem|password/i.test(n.type));
}

function documentState(frame, anchor, intent, afterClick = false) {
  if (unsafePanel(frame)) return null;
  const title = exact(frame, anchor);
  const button = exact(frame, intent.page_button);
  const page = pageNumber({ lines: frame.nodes });
  const target = rect(button?.bounds);
  if (!title || !button || (!afterClick && (!button.clickable || String(button.enabled) === 'false')) ||
      !page || !target || !rect(frame.window.bounds)?.contains(target.x, target.y)) return null;
  return { page, title: title.bounds, button: button.bounds, target, ready: !!exact(frame, intent.when_text) };
}

// 方向由用户原话决定。仅在一根可见水平滑块和明确端点同时成立时自动定位。
function sliderMove(frame, p, goal) {
  const isSlider = n => /^(slider|seekbar|range)$/i.test(n.type);
  const sliders = frame.nodes.filter(isSlider);
  const points = [p.x1, p.y1, p.x2, p.y2];
  const supplied = points.some(v => v !== undefined);
  if (supplied && !points.every(Number.isSafeInteger)) return null;
  const edges = goal.match(/(?:最[左右](?:端|边|侧)?|[左右]端|[左右]侧尽头)/g) || [];
  if (sliders.length === 1 && edges.length === 1 && /拖|滑动|拉到/.test(goal) && /滑块|滑杆|滑条/.test(goal)) {
    const slider = sliders[0];
    if (String(slider.enabled) === 'false' || String(slider.visible) === 'false') return null;
    const area = rect(slider.bounds);
    if (!area) return null;
    const [l, t, r, b] = slider.bounds.match(/-?\d+/g).map(Number);
    const window = rect(frame.window.bounds);
    if (!window?.contains(l, t) || !window.contains(r - 1, b - 1) || r - l < Math.max(100, (b - t) * 2) || b - t < 8) return null;
    const inset = Math.min(40, Math.max(4, Math.floor((b - t) / 2)), Math.floor((r - l) / 8));
    const right = edges[0].includes('右');
    // 带坐标的兼容路径只校正同一滑块内的端点和边界误差，不把别处的滑动改成拖动。
    if (supplied && (Math.min(p.x1, p.x2) < l || Math.max(p.x1, p.x2) > r ||
        Math.min(p.y1, p.y2) < t || Math.max(p.y1, p.y2) > b ||
        (right ? p.x1 >= p.x2 : p.x1 <= p.x2))) return null;
    return { x1: right ? l + inset : r - inset, y1: area.y, x2: right ? r - inset : l + inset, y2: area.y, auto: true };
  }
  if (!supplied) return null;
  const hits = sliders.filter(n => rect(n.bounds)?.contains(p.x1, p.y1) && rect(n.bounds)?.contains(p.x2, p.y2));
  return hits.length === 1 && String(hits[0].enabled) !== 'false' && String(hits[0].visible) !== 'false' ? p : null;
}

function error(code, message, sent = false) {
  return { ok: false, code, action_sent: sent, error: message + (sent ? '。操作可能已发出，请先重新观察，不要重复执行' : '') };
}

// 同一次焦点校验也能读出置顶球在物理屏幕上的实际位置。它不在目标应用的布局树内。
function ballBounds(output) {
  const m = /^\s*DshFloatingBall\s+[^\r\n[]*\[\s*(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s*\]/m.exec(output);
  if (!m) return null;
  const [, left, top, w, h] = m.map(Number);
  return rect(`[${left},${top}][${left + w},${top + h}]`);
}

// 只从用户的本轮消息开启连续触摸，模型不能自行把普通按钮升级为连击。
function repeatIntent(text) {
  if (!text || text.length > 500 || /[?？]|不|别|勿|禁止|暂停|等一下|取消|停止|如果|怎么|是否|假设|代码|示例|解释|改成|先等|能否/.test(text)) return null;
  const match = text.normalize('NFKC').replace(/[\s“”「」"'，,。！!]/g, '')
    .match(/^(?:请|帮我|请帮我)?(?:在固定面板)?(?:连续点击|连续点按|连点|连击|连续敲击)(标记|计数|打点|加一|节拍|击打|鼓垫)(?:按钮)?([2-6二三四五六两])(?:次|下)$/);
  if (match) return { label: match[1], count: Number(match[2]) || '零一二三四五六'.indexOf(match[2].replace('两', '二')) };
  if (/^(?:请|帮我|请帮我)?(?:在.{1,24})?(?:弹奏|弹一段|打节拍|敲击鼓垫|打鼓)/.test(text.trim())) return { instrument: true };
  return null;
}

function touchPlan(frame, p, intent) {
  const { beats } = p;
  if (!intent || !Array.isArray(beats) || beats.length < 2 || beats.length > 6 ||
      (intent.count && beats.length !== intent.count) || unsafePanel(frame) ||
      ['x', 'y', 'text', 'doubleClick', 'double_click', 'anchor_text'].some(k => p[k] !== undefined)) return null;
  const bounds = rect(frame.window.bounds);
  const points = [];
  for (const [i, beat] of beats.entries()) {
    if (!Number.isSafeInteger(beat?.node) || beat.node < 1 || !Number.isSafeInteger(beat.at_ms) ||
        beat.at_ms > 500 || Object.keys(beat).some(k => k !== 'node' && k !== 'at_ms')) return null;
    const gap = i ? beat.at_ms - beats[i - 1].at_ms : 0;
    if (i === 0 ? beat.at_ms !== 0 : gap < 85 || gap > 250) return null;
    const node = frame.nodes[beat.node - 1];
    const pos = rect(node?.bounds);
    if (!pos || !bounds?.contains(pos.x, pos.y)) return null;
    if (intent.instrument) {
      // 只接受明确的乐器按键组件。白键按在黑键下方，避开交叠区域。
      if (!/^(?:grandPiano_keyBoard|pianoKey|drumPad)_\d{1,3}$/i.test(node.componentId) ||
          frame.nodes.filter(n => n.componentId === node.componentId).length !== 1) return null;
      const [l, t, r, b] = node.bounds.match(/-?\d+/g).map(Number);
      if (r - l < 28 || b - t < 28) return null;
      pos.y = Math.floor(t + (b - t) * 0.82);
    } else {
      const label = String(node.text || node.label || '').trim().replace(/\s*\d+$/, '');
      if (node.type !== 'Button' || !node.clickable || label !== intent.label || beat.node !== beats[0].node) return null;
    }
    if (!bounds.contains(pos.x, pos.y) || pos.x < 0 || pos.y < 0 || pos.x > 32767 || pos.y > 32767) return null;
    points.push({ x: pos.x, y: pos.y, at: beat.at_ms });
  }
  return points;
}

// uinput 每个选项执行后有约 20ms 的间隔。一次按下/等待/松开/等待共四个选项。
// 不把模型参数拼成命令。坐标取自已重新核对的布局，间隔为本地计算的整数。
async function playTouches(io, port, opts, points, lease) {
  const commands = ['uinput -T'];
  for (const [i, { x, y, at }] of points.entries()) {
    const gap = points[i + 1] ? points[i + 1].at - at : 120;
    const hold = Math.round((gap - 80) * 0.6);
    commands.push(`-d ${x} ${y} -i ${hold} -u ${x} ${y}`);
    if (i + 1 < points.length) commands.push(`-i ${gap - 80 - hold}`);
  }
  const start = Date.now();
  opts.signal.throwIfAborted();
  const result = await io.runShell(port, commands.join(' '), {
    ...opts, commandTimeoutMs: 2500, onDispatch: () => { lease.sent = true; },
  });
  opts.signal.throwIfAborted();
  const lines = (result.output || '').split(/\r?\n/).map(line => line.trim()).filter(line =>
    line && !line.startsWith('If the command does not work as expected,'));
  let count = 0;
  for (const { x, y } of points) {
    if (lines[count * 2] !== `touch down ${x} ${y}` || lines[count * 2 + 1] !== `touch up ${x} ${y}`) break;
    count++;
  }
  const sequence = { count, duration_ms: Date.now() - start, verified: false };
  lease.sequence = sequence;
  if (!result.ok || count !== points.length || lines.length !== 2 * count) {
    return { ...error('input_unknown', '短序列回执不完整', true), sequence };
  }
  return { ok: true, action_sent: true, sequence };
}

// 只比较观察效果，不作为点击授权，实际输入前仍要独立复核。
function observationMark(frame) {
  if (!frame?.ok || frame.window?.focused === false || !frame.window?.id) return null;
  const focus = frame.nodes.filter(n => n.focused === true || n.focused === 'true').map(n => n.id);
  return { hash: digest(frame, true) + ':' + focus.join(','), bundle: frame.bundle, window: frame.window.id };
}

function hasTarget(frame, target) {
  const window = rect(frame.window.bounds);
  return !!window && frame.nodes.some(n => {
    if (String(n.visible) === 'false' || ![n.text, n.label].some(v => v?.trim() === target)) return false;
    const pos = rect(n.bounds);
    return pos && window.contains(pos.x, pos.y);
  });
}

// 只在同一窗口的有效区域比较。避开单像素噪声、悬浮球和系统栏，不生成可操作的快照。
function screenDifference(a, b) {
  if (a.window !== b.window || a.geometry !== b.geometry || a.samples.length !== b.samples.length) return null;
  let valid = 0, different = 0;
  for (let i = 0; i < a.samples.length; i++) {
    const x = a.samples[i], y = b.samples[i];
    if ((a.masked && !x) || (b.masked && !y)) continue;
    valid++;
    if (Math.abs(x - y) >= 20) different++;
  }
  return valid ? different >= Math.max(6, Math.ceil(valid / 5000)) : null;
}

// 一个动作只安排一次预读。只有显式验证才继续轮询，画面采样不提供定位和写入凭据。
function frameSampler(io) {
  let pending, reference;
  function clearReference(sid) {
    if (!reference || (sid && reference.sid !== sid)) return;
    clearTimeout(reference.timer);
    reference = undefined;
  }
  function saveReference(sid, state, port, opts, frame) {
    clearReference();
    if (!sid || !state || !frame?.ok || !frame.samples) return;
    const timer = setTimeout(() => clearReference(sid), 30000);
    timer.unref?.();
    // 直接沿用视觉回图已有的小图，无需重新采样，也不额外保留 JPEG。
    const { window, geometry, samples, masked } = frame;
    const bundle = opts.bundle ?? state.observed?.bundle;
    reference = { sid, state, port, host: opts.host, bundle, timer, sample: { window, geometry, samples, masked } };
  }
  // 已发出的 HDC 读取不能靠关闭共用连接来取消。只解除等待，迟到帧不得入缓存或授权输入。
  function collect(request, signal, deadline) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      let timer;
      function done(value, failure) {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        if (failure) reject(failure);
        else resolve(value);
      }
      function abort() { done(null, signal.reason); }
      signal.addEventListener('abort', abort, { once: true });
      if (deadline) timer = setTimeout(() => done(error('verification_timeout',
        '本次读取超过验证时限，结果未确认，请勿重复操作')), Math.max(0, deadline - Date.now()));
      Promise.resolve(request).then(frame => done(frame), failure => done(null, failure));
    });
  }
  function cancel(sid) {
    if (!pending || (sid && pending.sid !== sid)) return;
    clearTimeout(pending.timer);
    pending.controller.abort();
    pending = undefined;
  }
  function markAction(state) {
    if (reference && reference.state === state) reference.afterAction = true;
    if (state?.observed) state.observed.afterAction = true;
  }
  function prime(port, opts, sid, state, bundle, seed = false) {
    cancel();
    if (!bundle) return;
    const controller = new AbortController();
    const job = pending = { sid, state, port, host: opts.host, bundle, controller, seed };
    job.timer = setTimeout(() => {
      if (job !== pending) return;
      job.read = Promise.resolve().then(() => (io.sampleScreen || io.observe)(port, {
        ...opts, bundle, transient: true, signal: controller.signal,
      })).catch(() => null);
      job.read.then(frame => {
        if (pending !== job) return;
        if (seed) {
          pending = undefined;
          if (frame?.ok && frame.window === state.observed?.window) saveReference(sid, state, port, opts, frame);
          return;
        }
        job.timer = setTimeout(() => { if (pending === job) cancel(); }, 220);
        job.timer.unref?.();
      });
    }, seed ? 0 : sampleDelay(0, false));
    job.timer.unref?.();
  }
  async function read(port, opts, sid, state, p) {
    const signal = opts.signal;
    const target = p.until_text?.trim();
    const verify = p.verify_change === true || !!target;
    const started = Date.now();
    const deadline = verify ? started + 4000 : 0;
    const baseline = state?.observed;
    const filter = { ...opts, bundle: p.bundle, transient: true };
    const prior = reference && reference.state === state && reference.port === port && reference.host === opts.host &&
      (!p.bundle || !reference.bundle || p.bundle === reference.bundle) ? reference : undefined;
    clearReference();
    const visual = verify && io.sampleScreen;
    let initial, pictures = 0, trees = 0;
    const screenMs = [];
    let last, previous, reason, stable = false, changed = false, matched = false;
    let polls = 0, readMs = 0, reused = false;
    const job = pending;
    if (job && job.read && !job.seed && (!io.sampleScreen || visual) && job.sid === sid && job.state === state && job.port === port &&
        job.host === opts.host && (!p.bundle || job.bundle === p.bundle)) {
      clearTimeout(job.timer);
      pending = undefined;
      const sampled = await collect(job.read, signal, deadline);
      if (sampled?.code === 'verification_timeout') return sampled;
      signal.throwIfAborted();
      if (io.sampleScreen && sampled?.ok) {
        initial = sampled;
        reused = true;
      } else if (sampled?.ok && sampled.bundle === job.bundle && sampled.window?.focused === true &&
          Date.now() - sampled.capturedAt <= 220) {
        last = sampled;
        reused = true;
      }
    } else cancel();
    function report(fields) {
      const verification = { ...fields, polls: pictures + trees, pictures, trees, screen_ms: screenMs,
        wait_ms: Date.now() - started, reused };
      io.diag?.('device-fast ' + JSON.stringify({ action: 'verify', ...verification }));
      return verification;
    }
    // 明确文字可直接定位。刚执行过动作且有动作前小图时，先等变化，再读一次文字。
    let focus = !p.bundle || p.bundle === baseline?.bundle ? baseline?.window : undefined;
    const base = prior && (!focus || focus === prior.sample.window) ? prior.sample : undefined;
    const waitBeforeText = target && base && focus && prior.afterAction;
    if (visual && target && !waitBeforeText) {
      const before = Date.now();
      last = await collect(io.observe(port, filter), signal, deadline);
      signal.throwIfAborted();
      if (!last?.ok) return last;
      trees++;
      readMs = Date.now() - before;
      const mark = observationMark(last);
      const switched = !mark || (focus && mark.window !== focus);
      matched = !switched && hasTarget(last, target);
      if (switched || matched) {
        io.rememberFrame?.(port, filter, last);
        return { ...last, verification: report({ reason: switched ? 'window_changed' : 'target_seen',
          changed: !!baseline && !switched && mark.hash !== baseline.hash, stable: false, matched }) };
      }
      focus = mark.window;
      previous = mark;
    }
    if (visual) {
      // 连续查变化时上一张实拍已是相邻帧。写入后要重新等反馈，不能用动作前的画面判断已稳定。
      const adjacent = base && !prior.afterAction && !target;
      let first = base, prev = adjacent ? base : undefined, failed = false, sampleMs = 0;
      const limit = target ? 5 : adjacent ? 2 : 3;
      // 留出最后一次真实定位的时间，防止微小文字变化被降采样漏掉。
      const reserve = target ? Math.max(p.bundle ? 1350 : 1800, readMs + 120) : 0;
      while (pictures + trees < limit) {
        const delay = pictures ? sampleDelay(pictures, changed, sampleMs) : 0;
        if (!initial && Date.now() + delay + (sampleMs || 500) + reserve >= deadline) break;
        if (delay) await wait(delay, undefined, { signal });
        signal.throwIfAborted();
        const before = Date.now();
        const current = initial || await collect(io.sampleScreen(port, filter), signal, deadline);
        if (!initial) {
          sampleMs = Date.now() - before;
          screenMs.push(sampleMs);
        }
        initial = undefined;
        signal.throwIfAborted();
        pictures++;
        if (!current?.ok) {
          if (current?.code === 'verification_timeout') return current;
          const why = /^screen_[a-z_]{1,24}$/.test(current?.code) ? current.code : 'screen_unavailable';
          io.diag?.('device-fast ' + JSON.stringify({ action: 'screen_fallback', reason: why }));
          failed = true;
          break;
        }
        first ??= current;
        const delta = screenDifference(first, current);
        const motion = prev === first ? delta : prev && screenDifference(prev, current);
        if ((focus && current.window !== focus) || delta === null || motion === null) {
          reason = 'window_changed';
          stable = false;
          break;
        }
        changed = delta;
        stable = motion === false;
        prev = current;
        if (target && changed) break;
        if (!target && stable && (!base || adjacent || changed)) {
          reason = changed ? 'changed_and_stable' : 'stable';
          break;
        }
      }
      if (!failed && !target) {
        reason ??= changed ? 'changed_not_stable' : prev ? 'timeout_no_change' : 'timeout';
        if (reason !== 'window_changed') saveReference(sid, state, port, opts, prev);
        return { ok: true, screen_only: true, verification: report({
          source: 'screen', reason, baseline: !!base, changed, stable,
        }) };
      }
      if (target && !failed) {
        if (!reason && Date.now() < deadline) {
          last = await collect(io.observe(port, filter), signal, deadline);
          signal.throwIfAborted();
          if (!last?.ok) return last;
          trees++;
          const mark = observationMark(last);
          if (!mark || mark.window !== focus || (previous || baseline)?.bundle !== mark.bundle) reason = 'window_changed';
          else matched = hasTarget(last, target);
        }
        if (reason === 'window_changed') return error('window_changed', '验证期间前台窗口已变化，请重新定位');
        if (!last) return error('verification_timeout', '等待文字超时，目标未确认');
        io.rememberFrame?.(port, filter, last);
        return { ...last, verification: report({ reason: matched ? 'target_seen' : 'target_not_seen',
          changed, stable, matched }) };
      }
      // 设备不支持截图或解码失败，沿用原来的树校验，共用同一截止时间和读取次数上限。
      changed = stable = reused = false;
      polls = trees;
    }
    if (verify && !target && !baseline?.afterAction) previous = baseline;
    for (;;) {
      if (polls) {
        const delay = sampleDelay(polls, changed, readMs);
        if (trees + pictures >= (target ? 6 : 3) || Date.now() + delay + readMs >= deadline) break;
        await wait(delay, undefined, { signal });
        if (Date.now() >= deadline) break;
      }
      signal.throwIfAborted();
      const before = Date.now();
      if (polls || !last) last = await collect(io.observe(port, filter), signal, deadline);
      readMs = Date.now() - before;
      signal.throwIfAborted();
      if (!last?.ok) return last || error('observe_failed', '读取画面失败');
      trees++;
      polls++;
      if (!verify) { reason = 'sampled'; break; }
      const mark = observationMark(last);
      if (!mark || (baseline && (mark.window !== baseline.window || mark.bundle !== baseline.bundle)) ||
          (previous && (mark.window !== previous.window || mark.bundle !== previous.bundle))) {
        reason = 'window_changed';
        break;
      }
      changed = !!baseline && mark.hash !== baseline.hash;
      stable = previous?.hash === mark.hash;
      if (target) {
        matched = hasTarget(last, target);
        if (matched) { reason = 'target_seen'; break; }
      } else if (stable && (!baseline?.afterAction || changed)) {
        reason = changed ? 'changed_and_stable' : 'stable';
        break;
      }
      previous = mark;
    }
    signal.throwIfAborted();
    io.rememberFrame?.(port, filter, last);
    if (!verify && !reused) return last;
    reason ??= target ? 'target_not_seen' : changed ? 'changed_not_stable' : 'timeout_no_change';
    const verification = report({ reason, changed, stable, ...(target ? { matched } : {}) });
    return { ...last, verification };
  }
  return { cancel, prime, read, clearReference, saveReference, markAction };
}

function createDeviceFast(ctx, io) {
  const sampler = frameSampler(io);
  const vision = createVision(io);
  const sessions = new Map();
  const speech = new Map();
  let owner, source, connection, endpoint;
  let moveBefore = 0, ballAliveUntil = 0;
  function obstacles(table) {
    const ball = ballBounds(table);
    const exits = exitButtonRects(table, io.getExitRect?.());
    return { contains: (x, y) => ball?.contains(x, y), exits };
  }
  function blocked(ball, x, y) {
    if (ball?.exits?.some(r => x >= r.left && x < r.right && y >= r.top && y < r.bottom)) {
      return error('realtime_exit', '这里是实时操控退出按钮，未点击。请重新看全屏定位。');
    }
    if (!ball?.contains(x, y)) return null;
    moveBefore = Date.now() + 2500;
    return error('floating_blocked', '悬浮球遮挡目标，已请求换边。请等待让开后重新观察，不要重试旧坐标。');
  }
  function takeBallMove() {
    ballAliveUntil = Date.now() + 5000;
    const move = Date.now() < moveBefore;
    moveBefore = 0;
    return move;
  }
  function discard() {
    clearTimeout(source?.timer);
    source = null;
  }
  function interrupt(lease, reason) {
    if (!lease || lease.controller.signal.aborted) return;
    lease.interruption = reason;
    lease.controller.abort();
  }
  function stop(sid, steering = false) {
    vision.clear(sid);
    sampler.cancel(sid);
    sampler.clearReference(sid);
    if (!sid || source?.sid === sid) discard();
    if (!sid || owner?.sid === sid) interrupt(owner, steering ? 'steer' : 'stop');
  }
  function close() {
    stop();
    speech.clear();
    connection?.close();
    connection = null;
    sessions.clear();
  }
  // 语音有了初步文字才暂停输入。只有真正进入收件箱的新指令才能淘汰已登记的调用。
  // 空轮释放后仍须走原有的画面复核；中断过写操作时，须先读新画面，不能重放。
  function holdSpeech(sid) {
    vision.clear(sid);
    sampler.cancel(sid);
    sampler.clearReference(sid);
    const ticket = Symbol();
    speech.set(sid, ticket);
    if (owner && owner.sid === sid && !['observe', 'screen', 'apps'].includes(owner.action)) {
      const state = sessions.get(sid);
      if (state && owner.sent) state.needsObservation = 'sent';
      interrupt(owner, 'speech');
    }
    return () => { if (speech.get(sid) === ticket) speech.delete(sid); };
  }
  function setSession(sid, state) {
    sessions.set(sid, state);
    if (sessions.size > 32) {
      const oldest = sessions.keys().next().value;
      stop(oldest);
      sessions.delete(oldest);
    }
  }

  // steer 先写入持久化收件箱，旧模型步骤可能还在流式返回工具。领取消息并不等于
  // 已将消息送入下一轮模型上下文，因此在实际 user/message 前保持门禁。
  function spliceInput(sid, d) {
    if (d.target !== 'next-step' || !Array.isArray(d.inserted)) return;
    let state = sessions.get(sid);
    const ids = d.inserted.map(m => m?.source?.kind === 'user' ? m.id : null);
    if (!state && !ids.some(Boolean)) return;
    if (!state) {
      state = { calls: new Map(), revision: 0 };
      setSession(sid, state);
    }
    const box = state.steering ??= { queue: [], pending: new Set() };
    // 订阅前已经存在的内部消息也占据 inbox 下标。
    if (d.start > box.queue.length) box.queue.length = d.start;
    const removed = box.queue.splice(d.start, d.removedCount || 0, ...ids);
    if (d.outcome === 'canceled') for (const id of removed) box.pending.delete(id);
    if (!ids.some(Boolean)) return; // 内部上下文、队列删除、领取消息不触发纠偏
    for (const id of ids) if (id) box.pending.add(id);
    const inFlight = owner?.sid === sid;
    stop(sid, true);
    state.calls.clear();
    if (inFlight && owner.sent) state.needsObservation = 'sent';
    else state.needsObservation ||= 'steer';
    io.diag?.('device-fast ' + JSON.stringify({ action: 'steer', status: 'pending',
      pending: box.pending.size, in_flight: inFlight, revision: state.revision }));
  }

  // 从宿主事件中取用户原话、模型和调用归属，不信任由模型填写的同名参数。
  ctx.on?.('session/event', (session, event) => {
    const sid = session?.header?.id || session?.id;
    if (!sid || !event) return;
    const d = event.data || {};
    if (event.type === 'agent/inbox/spliced') {
      spliceInput(sid, d);
      return;
    }
    if (event.type === 'turn/end') {
      stop(sid);
      sessions.delete(sid);
      return;
    }
    if (event.type === 'user/message') {
      // DSH 也将环境上下文和模型切换作为 user/message 追加，不能把它们当成用户改口。
      if (d.source?.kind && d.source.kind !== 'user') return;
      const previous = sessions.get(sid);
      const steering = previous?.steering;
      const steered = steering?.pending.delete(d.id) === true;
      stop(sid);
      const text = (Array.isArray(d.content) ? d.content : []).filter(p => p.type === 'text').map(p => p.text).join('\n');
      const paused = /^(?:请|先|请先)?(?:停止|暂停|停下|停一下|等等|等一下|别动|不要动|取消)(?:执行|操作|任务|一下)?[。！!\s]*$/.test(text.trim());
      const goal = text.length <= 500 && pageIntent(text) ? text : '';
      const repeat = repeatIntent(text);
      const prefetch = !!goal || !!repeat || (text.length < 200 && /点击|点按|轻点|点一下/.test(text));
      const revision = (previous?.revision || 0) + 1;
      setSession(sid, { goal, repeat, prefetch, calls: new Map(), revision, paused,
        voice: d.source?.rpcId?.startsWith('ball-') === true,
        steering, needsObservation: previous?.needsObservation, route: previous?.route });
      if (steered) io.diag?.('device-fast ' + JSON.stringify({ action: 'steer',
        status: paused ? 'paused' : 'admitted', pending: steering.pending.size, revision }));
    }
    const state = sessions.get(sid);
    if (!state) return;
    if (event.type === 'assistant/message') {
      const calls = d.message?.content?.filter?.(part => part.type === 'tool-call') || [];
      state.onlyTap = calls.length === 1 && calls[0].name === 'device_tap' ? calls[0].id : undefined;
    }
    if (event.type === 'request/context' || event.type === 'tool/call') {
      // 同型号多轮对话中，只有配置改变时才会再次产生 request/context。
      const route = event.type === 'request/context' ? d : session.requestContext?.();
      if (typeof route?.provider === 'string' && typeof route?.model === 'string') {
        state.route = { provider: route.provider, model: route.model };
      }
    }
    if (event.type === 'tool/call' && d.callId && /^device_/.test(d.name) && !state.steering?.pending.size) {
      state.calls.set(d.callId, d.name);
    } else if (event.type === 'tool/result') {
      state.calls.delete(d.message?.source?.callId);
    }
  });

  function options(port, base) {
    if (endpoint !== undefined && endpoint !== port) close();
    endpoint = port;
    connection ??= io.createHdcSession();
    return { ...base, session: connection, includeWindow: true };
  }

  // 首次观察使用原始布局；同一窗口的复核优先按窗口编号读实时控件。
  // 这不是分页缓存。解析失败时，本次动作余下的读取均恢复到原路径。
  async function refresh(track, opts, post = false) {
    const { frame, port } = track;
    if (io.refreshFrame && !track.fullOnly && /^\d{1,10}$/.test(frame.window.id)) {
      const result = await io.runShell(port, `hidumper -s WindowManagerService -a '-w ${frame.window.id} -inspector'`, opts);
      opts.signal?.throwIfAborted();
      if (/^isPrivacyMode:\s*true\s*$/m.test(result.output)) return { ok: false, error: '隐私窗口已停止快速操作' };
      const fresh = result.ok && io.refreshFrame(result.output, frame, post);
      if (fresh) {
        track.reads.inspector++;
        return fresh;
      }
      track.fullOnly = true;
    }
    track.reads.full++;
    return io.observe(port, { ...opts, transient: true });
  }
  // 每轮只留一个生产者。决策期间短暂采样，动作后必须重新读取，不用历史分页快照。
  function track(sid, frame, port, opts, state) {
    discard();
    if (!sid || !frame?.ok) return;
    // 桌面等系统界面可能只有节点而没有唯一应用窗口。记住这一次观察，不能用于连击或条件拖动。
    if (!frame.window) {
      if (frame.snapshotId && frame.nodes?.length) source = { sid, frame, port };
      return;
    }
    const track = source = { sid, frame, hash: digest(frame), port, opts: { ...opts, bundle: frame.bundle },
      reads: { inspector: 0, full: 0 } };
    if (io.sampleScreen) {
      // 模型决策期间异步取得动作前基线。写入时仍走 guarded 的独立控件复核。
      if (state?.voice || state?.prefetch) sampler.prime(port, opts, sid, state, frame.bundle, true);
      return;
    }
    if (!state?.prefetch || unsafePanel(frame)) return;
    const deadline = Date.now() + 4000;
    const tick = async () => {
      if (source !== track || Date.now() > deadline) return;
      try {
        track.pending = refresh(track, track.opts);
        const next = await track.pending;
        if (source !== track) return;
        if (!sameWindow(frame, next)) { discard(); return; }
        if (digest(next) !== track.hash) {
          if (state.goal || state.repeat || unsafePanel(next)) { discard(); return; }
          // 预读阶段还不知道点击位置。保留差异供派发前核对，不能因随后画面复原便跳过它。
          track.changed = track.latest = next;
          return;
        }
        track.latest = next;
        if (!state.goal && !state.repeat) return; // 普通点击最多预读一次。
        track.timer = setTimeout(tick, 120);
        track.timer.unref?.();
      } catch { if (source === track) discard(); }
      finally { track.pending = null; }
    };
    track.timer = setTimeout(tick, 30);
    track.timer.unref?.();
  }

  async function active(port, opts, frame) {
    const current = await io.runShell(port, ALL_WINDOWS, opts);
    opts.ball = current.ok ? obstacles(current.output) : null;
    return current.ok && current.output.match(/^Focus window:\s*(\d+)/m)?.[1] === frame.window.id;
  }

  async function guarded(port, p, state, lease) {
    const started = Date.now();
    const { signal } = lease.controller;
    const saved = source;
    if (!saved?.frame.window || saved.sid !== lease.sid || saved.port !== port || saved.frame.snapshotId !== p.snapshotId ||
        started - saved.frame.capturedAt > 30000) return error('stale_frame', '快照已失效，请重新观察');
    discard(); // 单次消费，包括验证失败的尝试。
    const series = p.action === 'tap' && p.beats !== undefined;
    const key = p.action === 'tap' && !series ? tapKey(saved.frame, p) : null;
    if (state.misses?.key !== key) state.misses = undefined;
    if (series && !touchPlan(saved.frame, p, state.repeat)) return error('invalid_plan', '只允许用户明确要求的固定低风险面板短序列');
    const opts = { ...saved.opts, signal };
    lease.reads = saved.reads;
    const frame = await (saved.pending || (saved.latest && Date.now() - saved.latest.capturedAt < 150 ?
      saved.latest : refresh(saved, opts)));
    if (!frame.ok || !frame.window) return error('stale_frame', '画面已变化，请重新观察');
    const canCheckLocal = p.action === 'tap' && !series && !p.doubleClick &&
      !unsafePanel(saved.frame) && !unsafePanel(frame);
    let local;
    if (saved.changed || digest(frame) !== saved.hash) {
      if (canCheckLocal && (!saved.changed || sameAddress(saved.frame, saved.changed, p)) &&
          sameAddress(saved.frame, frame, p)) {
        local = { x: p.x, y: p.y };
        lease.address = true;
      } else if (canCheckLocal && (!saved.changed || localTap(saved.frame, saved.changed, p))) {
        local = localTap(saved.frame, frame, p);
      }
      if (!local) {
        signal.throwIfAborted();
        if (key) {
          const miss = state.misses ??= { key, count: 0 };
          if (miss.snapshot !== p.snapshotId) {
            miss.snapshot = p.snapshotId;
            miss.count++;
          }
          if (miss.count >= 3) return unstableTarget(state, p.origin?.callId);
        }
        return error('stale_frame', '画面已变化，请重新观察');
      }
      lease.local = true;
    }
    signal.throwIfAborted();
    lease.times = { frame_read: Date.now() - started };
    if (!await active(port, opts, frame)) return error('focus_changed', '前台窗口已变化');
    signal.throwIfAborted();
    lease.times.focus_checked = Date.now() - started;
    if (Date.now() - frame.capturedAt > 600) return error('stale_frame', '校验超时，请重新观察');
    const bounds = rect(frame.window.bounds);
    if (p.action === 'tap') {
      if (series) {
        const points = touchPlan(frame, p, state.repeat);
        if (!points) return error('invalid_plan', '面板或目标发生变化');
        for (const point of points) {
          const hit = blocked(opts.ball, point.x, point.y);
          if (hit) return hit;
        }
        state.repeat = null; // 明确的连击次数只消费一次，重新观察也不允许重放。
        return playTouches(io, port, opts, points, lease);
      }
      const node = p.text?.trim() ? exact(frame, p.text.trim()) : null;
      const pos = local || (p.text ? rect(node?.bounds) || (canCheckLocal && localTap(saved.frame, frame, p)) : p);
      if (!pos || !bounds?.contains(pos.x, pos.y)) return error('uncertain_target', '点击目标不唯一或不在窗口内');
      const hit = blocked(opts.ball, pos.x, pos.y);
      if (hit) return hit;
      lease.sent = true;
      const result = await io.tap(port, { x: pos.x, y: pos.y, doubleClick: p.doubleClick ?? frame.accessibilityDoubleTap },
        { ...opts, fastInput: !saved.fullOnly && !unsafePanel(frame) });
      signal.throwIfAborted();
      lease.times.tap_end = Date.now() - started;
      return { ...result, action_sent: true, hit: node?.text || p.text || '', x: pos.x, y: pos.y };
    }

    const anchor = typeof p.anchor_text === 'string' ? p.anchor_text.trim() : '';
    const intent = pageIntent(state.goal);
    if (!intent || anchor.length < 2 || anchor.length > 80 || !state.goal.includes(anchor) ||
        [intent.when_text, intent.page_button].includes(anchor) || !state.route) {
      return error('invalid_plan', '缺少原始指令、明确文档标题、翻页条件或有效拖动坐标');
    }
    const gesture = sliderMove(frame, p, state.goal);
    const prior = documentState(frame, anchor, intent);
    if (!gesture || !bounds?.contains(gesture.x1, gesture.y1) || !bounds.contains(gesture.x2, gesture.y2) ||
        !prior || prior.ready) return error('uncertain_target', '未能核对文档、滑块、页码或按钮，未拖动。请重新观察，明确端点的单滑块可省略坐标。');
    const hit = blocked(opts.ball, gesture.x1, gesture.y1) || blocked(opts.ball, gesture.x2, gesture.y2);
    if (hit) return hit;
    lease.autoSlider = gesture.auto === true;
    const times = lease.times;
    let candidate = null;
    const mark = key => { times[key] = Date.now() - started; };
    const predictor = new AbortController();
    const abort = () => predictor.abort();
    signal.addEventListener('abort', abort, { once: true });
    const deadline = setTimeout(abort, 3000);
    // 不等待模型，执行已确认的父动作。超时或迟到的预测绝不触发补点。
    mark('prediction_start');
    void predict(ctx, lease.sid, state.goal, state.route, 'device_swipe', predictor.signal, effort => {
      lease.effort = effort || 'unspecified';
      mark('stream_start');
    })
      .then(value => { if (!predictor.signal.aborted) { candidate = value; mark('prediction_end'); } })
      .catch(() => {});
    let clicked = false;
    const receipt = status => ({
      ok: true, action_sent: true, elapsed_ms: Date.now() - started, timing_ms: times,
      follow_up: { status, action_sent: clicked, verified: status === 'page_verified',
        from_page: prior.page, page: state.pageCommit?.page, button: intent.page_button },
    });
    try {
      signal.throwIfAborted();
      lease.sent = true;
      mark('swipe_start');
      const move = await io.swipe(port, gesture, { ...opts, fastInput: !saved.fullOnly, onDispatch: () => mark('swipe_sent') });
      mark('swipe_end');
      signal.throwIfAborted();
      if (!move.ok) return error('input_unknown', '滑动未确认', true);
      const after = await refresh(saved, opts, true);
      mark('condition_read');
      signal.throwIfAborted();
      if (!sameWindow(frame, after)) return receipt('window_changed');
      const now = documentState(after, anchor, intent);
      if (!now || !now.ready || now.page !== prior.page || now.title !== prior.title || now.button !== prior.button) {
        return receipt('condition_missed');
      }
      if (!accepts(intent, candidate)) return receipt('prediction_missed');
      if (!await active(port, opts, after)) return receipt('window_changed');
      signal.throwIfAborted();
      const hit = blocked(opts.ball, now.target.x, now.target.y);
      if (hit) return receipt(hit.code);
      if (Date.now() - started > 8000 || Date.now() - after.capturedAt > 600) return receipt('expired');
      clicked = true;
      // 单页指令以翻页结束。先记录派发，断连或读取新快照均不能再消费这条指令。
      const pageCommit = state.pageCommit = { verified: false };
      mark('tap_start');
      const click = await io.tap(port, { x: now.target.x, y: now.target.y, doubleClick: false }, { ...opts, fastInput: !saved.fullOnly });
      mark('tap_end');
      signal.throwIfAborted();
      if (!click.ok) return receipt('check_page');
      const last = await refresh(saved, opts, true);
      signal.throwIfAborted();
      mark('page_read');
      if (!saved.fullOnly && io.refreshFrame && !await active(port, opts, frame)) return receipt('check_page');
      signal.throwIfAborted();
      const final = sameWindow(frame, last) && documentState(last, anchor, intent, true);
      const expected = prior.page + (intent.page_button === '下一页' ? 1 : -1);
      pageCommit.verified = !!final && final.title === prior.title && final.page === expected;
      if (pageCommit.verified) pageCommit.page = expected;
      return receipt(pageCommit.verified ? 'page_verified' : 'check_page');
    } finally {
      clearTimeout(deadline);
      abort();
      signal.removeEventListener('abort', abort);
    }
  }

  async function run(port, p, base, response, ordinary) {
    // 诊断只记已知动作和固定原因。不能把工具参数、会话标识或设备原始错误写入日志。
    const action = ['observe', 'tap', 'swipe', 'key', 'input', 'launch', 'apps', 'exec', 'screen', 'actions'].includes(p.action) ? p.action : 'unknown';
    const visual = action === 'screen' || action === 'actions';
    const deny = (code, message, extra) => {
      io.diag?.('device-fast ' + JSON.stringify({ action, status: code, action_sent: false, ...extra }));
      return error(code, message);
    };
    if (owner) return deny('control_busy', '设备正在执行另一项操作，旧动作不会排队');
    if (action === 'observe' && ((p.verify_change !== undefined && typeof p.verify_change !== 'boolean') ||
        (p.until_text !== undefined && (typeof p.until_text !== 'string' || !p.until_text.trim())) ||
        ((p.verify_change !== undefined || p.until_text !== undefined) &&
          [p.snapshotId, p.full, p.limit, p.offset].some(v => v !== undefined)))) {
      return deny('invalid_verification', '等待验证不能使用旧快照或分页，目标文字不能为空');
    }
    const opts = options(port, base);
    const sid = p.origin?.sessionId;
    const state = sessions.get(sid);
    const id = p.origin?.callId;
    const matched = state && id && state.calls.get(id) === 'device_' + p.action;
    if (state?.steering?.pending.size || state?.paused) {
      return deny('instruction_pending', '已暂停设备操作，等待用户的新指令生效。请勿重试旧动作。',
        { reason: state.steering?.pending.size ? 'steer' : 'paused' });
    }
    if (speech.has(sid) && !['observe', 'screen', 'apps'].includes(action)) {
      return deny('instruction_pending', '正在接收语音，暂不执行输入。可读取当前窗口，勿重复已派发的操作。', { reason: 'speech' });
    }
    if (matched) state.calls.delete(id);
    if (((sid && id) || visual) && !matched) return deny('stale_call', '旧指令的工具调用已失效，请根据最新消息重新判断。');
    // 新指令已生效，普通 HDC 操作不依赖应用窗口。旧调用、旧快照与批量操作仍按各自的规则处理。
    const pointer = action === 'tap' || action === 'swipe';
    if (action === 'tap' && io.getExitRect?.() && typeof p.text === 'string' && p.text.trim() === '退出实时操控') {
      return deny('realtime_exit', '实时操控退出按钮由用户操作，未点击。');
    }
    const latest = matched && source?.sid === sid && source.port === port &&
      Date.now() - source.frame.capturedAt <= 30000 ? source.frame : null;
    const directPointer = pointer && p.beats === undefined && p.anchor_text === undefined &&
      (p.snapshotId === undefined || (action === 'tap' && latest && !latest.window && latest.snapshotId === p.snapshotId));
    const navigation = action === 'key' && (p.name === 'Home' || p.name === 'Back');
    if (state?.needsObservation && !navigation && (pointer || ['input', 'key', 'actions'].includes(action))) {
      if (state.needsObservation === 'sent') return deny('observe_after_steer', '上次输入已派发但结果未知，请先观察，勿重复操作。');
      if (!directPointer) return deny('observe_after_steer', '请先观察新窗口。返回、回桌面和普通点击滑动可直接操作。');
    }
    if (state?.pageCommit && ['tap', 'swipe', 'key', 'actions'].includes(p.action)) {
      const { verified } = state.pageCommit;
      return deny('duplicate_page', verified
        ? '本轮已自动翻页并核对页码，任务已完成。此次重复操作未执行，请直接回复结果。'
        : '本轮已派发翻页，结果待核对。此次操作未执行，只能观察当前页面，不可补点。', { verified });
    }
    if (p.beats !== undefined && p.action !== 'tap') return deny('invalid_plan', '仅点击支持短序列');
    const guardedWrite = pointer && !directPointer;
    if (guardedWrite && !matched) return deny('stale_call', '当前会话的调用已过期，请重新观察');
    const lease = owner = { sid, action, controller: new AbortController(), sent: false };
    if (!visual && action !== 'apps') vision.clear();
    if (action !== 'observe' && action !== 'apps') sampler.cancel();
    const cancel = () => interrupt(lease, 'request_closed');
    response?.once('close', cancel);
    try {
      if (response?.destroyed) cancel();
      lease.controller.signal.throwIfAborted();
      if (action === 'apps') return await ordinary({ ...opts, signal: lease.controller.signal });
      if (visual) {
        if (!io.captureScreen || !io.focusScreen) {
          return deny('screen_unavailable', '视觉工具不可用，请改用 device_observe。');
        }
        discard();
        sampler.clearReference();
        state.observed = null;
        const result = await vision.run(port, opts, p, state, lease, blocked);
        lease.controller.signal.throwIfAborted();
        if (result.frameId) sampler.saveReference(sid, state, port, opts, lease.screenSample);
        lease.status = result.reason || result.code || 'ok';
        lease.executed = result.executed;
        if (lease.sent) {
          state.misses = undefined;
          state.needsObservation = result.frameId ? false : 'sent';
        }
        return result;
      }
      if (p.action === 'observe') {
        if (state?.needsObservation && p.snapshotId) return deny('stale_frame', '插话后需读取新画面，不能翻阅旧快照');
        if (!p.snapshotId) discard();
        const observationOpts = { ...opts, signal: lease.controller.signal, bundle: p.bundle };
        const result = p.snapshotId ? await io.observe(port, { ...observationOpts, snapshotId: p.snapshotId }) :
          await sampler.read(port, observationOpts, sid, state, p);
        lease.controller.signal.throwIfAborted();
        if (!result.ok) lease.status = 'observe_failed';
        if (result.screen_only) return result;
        if (matched && !p.snapshotId && result.ok && (result.window || result.nodes?.length)) {
          state.needsObservation = false;
          state.observed = observationMark(result);
        }
        if (!p.snapshotId) track(matched ? sid : '', result, port, opts, state);
        const field = browserAddress(result);
        if (field) return { ...result, browserAddressNode: result.nodes.indexOf(field) + 1 };
        return result;
      }
      if (guardedWrite) {
        const result = await guarded(port, p, state, lease);
        if (lease.sent) {
          state.misses = undefined;
          sampler.markAction(state);
        }
        lease.status = result.follow_up?.status || result.code || (result.ok ? 'ok' : 'error');
        // 只有显式快照操作预读反馈。直接 HDC 操作按需验证。
        if (state.voice && result.ok && !result.follow_up && !result.sequence &&
            !lease.controller.signal.aborted && sessions.get(sid) === state) {
          sampler.prime(port, opts, sid, state, state.observed?.bundle);
        }
        return result;
      }
      if (p.action === 'tap' && state?.misses) {
        // 失败的快照已被消费，不能在下一次调用省略快照直接落到普通点击。
        const same = source?.sid === sid && source.frame.window && tapKey(source.frame, p) === state.misses.key;
        if (same && state.misses.count >= 3) return unstableTarget(state, id);
        if (source?.sid !== sid || same) {
          return deny('stale_frame', '目标曾发生变化，请附最新快照校验，不能省略 snapshotId');
        }
      }
      discard();
      const ordinaryOpts = { ...base, session: opts.session, signal: lease.controller.signal };
      if (matched && action === 'tap') ordinaryOpts.accessibilityDoubleTap = latest?.accessibilityDoubleTap === true;
      if ((Date.now() < ballAliveUntil || io.getExitRect?.()) && ['tap', 'swipe'].includes(p.action)) {
        const current = await io.runShell(port, ALL_WINDOWS, ordinaryOpts);
        lease.controller.signal.throwIfAborted();
        if (!current.ok) return deny('window_unknown', '无法核实悬浮窗位置，未操作');
        const ball = obstacles(current.output);
        ordinaryOpts.windowTable = current.output;
        ordinaryOpts.blocked = (x, y) => blocked(ball, x, y);
      }
      const result = await ordinary({ ...ordinaryOpts,
        onDispatch: () => { if (p.action !== 'observe') lease.sent = true; } });
      lease.controller.signal.throwIfAborted();
      if (state && result?.ok) {
        state.misses = undefined;
        if (navigation || action === 'launch') {
          state.observed = null;
          sampler.clearReference(sid);
        } else sampler.markAction(state);
      }
      if (!result?.ok) lease.status = ['floating_blocked', 'realtime_exit'].includes(result?.code) ? result.code : 'command_failed';
      return result;
    } catch {
      if (visual) vision.clear(sid);
      if (lease.sent && sessions.has(sid)) sessions.get(sid).needsObservation = 'sent';
      lease.status = lease.controller.signal.aborted ? 'interaction_cancelled' : 'interaction_failed';
      const failed = error(lease.status,
        lease.controller.signal.aborted ? '新指令或取消已中止后续操作' : '实时操作未完成', lease.sent);
      if (lease.stroke) failed.stroke = lease.stroke;
      if (lease.executed !== undefined) failed.executed = lease.executed;
      return failed;
    } finally {
      response?.off('close', cancel);
      owner = null;
      if (lease.status) {
        const t = lease.times;
        const overlap = t?.swipe_sent != null && t.stream_start != null && t.prediction_end != null && t.swipe_end != null
          ? Math.max(0, Math.min(t.prediction_end, t.swipe_end) - Math.max(t.stream_start, t.swipe_sent)) : null;
        io.diag?.('device-fast ' + JSON.stringify({
          action, status: lease.status, action_sent: lease.sent, reason: lease.interruption,
          local_check: lease.local, address_check: lease.address, auto_slider: lease.autoSlider,
          effort: lease.effort, overlap_ms: overlap, timing_ms: t, reads: lease.reads, sequence: lease.sequence,
          executed: lease.executed, stroke: lease.stroke,
        }));
      }
    }
  }
  return { run, close, stop, holdSpeech, takeBallMove, get busy() { return !!owner; } };
}
module.exports = { createDeviceFast };
