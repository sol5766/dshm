import vm from 'node:vm';

const SCRIPT_TAG = '[DEFER-SCRIPT]';
const HOST_TAG = '[DEFER-HOST]';
const SURFACE_TAG = '[DEFER-SURFACE]';

function encodeJson(value) {
  return JSON.stringify(JSON.stringify(value));
}

function runActionScript(script, origin, api) {
  const sandbox = { window: { location: { origin } } };
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__ = api;
  return vm.runInNewContext(script, sandbox);
}

function captureActionScript(script, origin) {
  const calls = [];
  const api = {
    mode: 'settings',
    compatAction: function (action, ticket) {
      calls.push({ action, ticket, argc: arguments.length });
      return { ok: true, accepted: true, seq: action && typeof action === 'object' ? action.seq : 0,
        reason: '', deferred: true };
    }
  };
  const out = runActionScript(script, origin, api);
  return { calls, out };
}

function checkActionScript({ core, ORIGIN, push }) {
  const fail = (msg) => push(SCRIPT_TAG, msg);
  const wire = '{"nodeId":"inp1","type":"input","value":"x","commit":true,"seq":71}';
  const withTicket = captureActionScript(core.coord.desktopCompatActionScript(ORIGIN, wire, 7), ORIGIN);
  const call = withTicket.calls[0];
  if (!call || call.argc !== 2 || call.ticket !== 7 || !call.action ||
    call.action.nodeId !== 'inp1' || call.action.seq !== 71) {
    fail(`第三实参 editTicket 未作为第二实参传给 compatAction：${JSON.stringify(call)}`);
  }
  let parsed = null;
  try { parsed = JSON.parse(withTicket.out); } catch (err) { fail(`新脚本回执不是 JSON: ${withTicket.out}`); }
  if (!parsed || parsed.ok !== true || parsed.accepted !== true || parsed.seq !== 71 ||
    parsed.deferred !== true) {
    fail(`deferred 回执未透传: ${withTicket.out}`);
  }
  const oldHost = captureActionScript(core.coord.desktopCompatActionScript(ORIGIN, wire), ORIGIN);
  if (!oldHost.calls[0] || oldHost.calls[0].argc !== 1) {
    fail('旧宿主（无第三实参）不得向 compatAction 传 editTicket');
  }
  try { parsed = JSON.parse(oldHost.out); } catch (err) { parsed = null; }
  if (!parsed || Object.prototype.hasOwnProperty.call(parsed, 'deferred')) {
    fail(`旧宿主回执不得带 deferred: ${oldHost.out}`);
  }
  for (const badTicket of [0, -1, 1.5, '7', Number.NaN]) {
    const invalid = captureActionScript(core.coord.desktopCompatActionScript(ORIGIN, wire, badTicket), ORIGIN);
    if (!invalid.calls[0] || invalid.calls[0].argc !== 1) {
      fail(`非正整数 editTicket(${String(badTicket)}) 不应传给 compatAction`);
    }
  }
}

async function checkHostcore(ctx) {
  const { src, SURFACE_ID, push, createFakeEnv, loadCompatModule, flushEnv, tick, latestTreeNodes } = ctx;
  const fail = (msg) => push(HOST_TAG, msg);
  const api = loadCompatModule(src.compatUi);
  const env = createFakeEnv();
  const el = env.el;
  const text = el('input', { type: 'text', 'aria-label': 'Name' }, []);
  text.value = 'base';
  const secret = el('input', { type: 'password', 'aria-label': 'Password' }, []);
  secret.value = 'secret-base';
  const range = el('input', { type: 'range', min: '0', max: '1', step: '0.25', 'aria-label': 'Volume' }, []);
  range.value = '0.25';
  const locked = el('input', { type: 'text', 'aria-label': 'Locked', readonly: '' }, []);
  locked.value = 'locked';
  env.setRoot(el('div', {}, [text, secret, range, locked]));
  const ui = env.makeUi(api, { checkboxAsSwitch: true });
  const meta = ui.subscribe({ surfaceId: SURFACE_ID, generation: 1 });
  if (!meta || meta.status !== 'ready') {
    fail(`fixture subscribe not ready: ${meta && meta.status}/${meta && meta.reason}`);
    return;
  }
  await flushEnv(env);
  const nodes = latestTreeNodes(env.pushed);
  const findNode = (pred) => {
    for (const node of nodes.values()) { if (pred(node)) { return node; } }
    return null;
  };
  const textNode = findNode((n) => n.kind === 'text-input' && n.label === 'Name');
  const secretNode = findNode((n) => n.kind === 'text-input' && n.label === 'Password');
  const rangeNode = findNode((n) => n.kind === 'slider');
  const lockedNode = findNode((n) => n.kind === 'text-input' && n.label === 'Locked');
  if (!textNode || !secretNode || !rangeNode || !lockedNode) {
    fail(`fixture nodes missing text=${!!textNode} secret=${!!secretNode} slider=${!!rangeNode} locked=${!!lockedNode}`);
    return;
  }
  const acks = (seq) => env.pushed.filter((m) => m && m.type === 'ack' && m.seq === seq);

  const success = ui.dispatch({ nodeId: textNode.id, type: 'input', value: 'deferred-ok', commit: true, seq: 101 }, 11);
  if (!success || success.ok !== true || success.accepted !== true || success.seq !== 101 ||
    success.deferred !== true) {
    fail(`opt-in text 提交未返回 deferred: ${JSON.stringify(success)}`);
  }
  if (acks(101).length !== 0) { fail('opt-in 提交不应在直接回执前同步 ack'); }
  await tick();
  let list = acks(101);
  if (list.length !== 1 || list[0].accepted !== true || typeof list[0].accepted !== 'boolean' ||
    list[0].editTicket !== 11 || list[0].error !== undefined) {
    fail(`opt-in text 唯一 ack 异常: ${JSON.stringify(list)}`);
  }

  const restore = () => {
    Promise.resolve().then(() => { text.value = 'base'; });
  };
  text.addEventListener('change', restore);
  const restored = ui.dispatch({ nodeId: textNode.id, type: 'input', value: 'will-restore', commit: true, seq: 102 }, 12);
  text.removeEventListener('change', restore);
  if (!restored || restored.accepted !== true || restored.deferred !== true) {
    fail(`微任务还原前直接回执应为 deferred: ${JSON.stringify(restored)}`);
  }
  await tick();
  list = acks(102);
  if (list.length !== 1 || list[0].accepted !== false || list[0].error !== 'value-replaced' ||
    list[0].editTicket !== 12) {
    fail(`微任务还原应 ack value-replaced: ${JSON.stringify(list)}`);
  }

  const first = ui.dispatch({ nodeId: textNode.id, type: 'input', value: 'first', commit: true, seq: 103 }, 13);
  const second = ui.dispatch({ nodeId: textNode.id, type: 'input', value: 'second', commit: true, seq: 104 }, 14);
  if (!first || first.deferred !== true || !second || second.deferred !== true) {
    fail(`连续 opt-in 提交应均 deferred: ${JSON.stringify([first, second])}`);
  }
  await tick();
  if (acks(103).length !== 0 || acks(104).length !== 1 || acks(104)[0].accepted !== true ||
    acks(104)[0].editTicket !== 14) {
    fail(`连续提交应只结算最新 ack: 103=${JSON.stringify(acks(103))} 104=${JSON.stringify(acks(104))}`);
  }

  const secretResult = ui.dispatch({ nodeId: secretNode.id, type: 'input', value: 'new-secret', commit: true, seq: 105 }, 15);
  if (!secretResult || secretResult.accepted !== true || secretResult.ok !== true || secretResult.deferred === true) {
    fail(`secret 提交不得延后: ${JSON.stringify(secretResult)}`);
  }
  list = acks(105);
  if (list.length !== 1 || list[0].accepted !== true || list[0].editTicket !== undefined) {
    fail(`secret 应立即同步 ack 且不带 editTicket: ${JSON.stringify(list)}`);
  }
  await tick();
  if (acks(105).length !== 1) { fail('secret 提交不得在微任务后再发 ack'); }

  const lockedResult = ui.dispatch({ nodeId: lockedNode.id, type: 'input', value: 'nope', commit: true, seq: 106 }, 16);
  if (!lockedResult || lockedResult.ok !== false || lockedResult.accepted !== false ||
    lockedResult.reason !== 'read-only' || lockedResult.deferred === true) {
    fail(`同步业务拒绝应保持原样: ${JSON.stringify(lockedResult)}`);
  }
  list = acks(106);
  if (list.length !== 1 || list[0].accepted !== false || list[0].error !== 'read-only' ||
    list[0].editTicket !== undefined) {
    fail(`同步拒绝应立即 ack: ${JSON.stringify(list)}`);
  }
  await tick();
  if (acks(106).length !== 1) { fail('同步拒绝不得在微任务后再发 ack'); }

  const plain = ui.dispatch({ nodeId: textNode.id, type: 'input', value: 'plain', commit: true, seq: 111 });
  if (!plain || plain.ok !== true || plain.accepted !== true || plain.deferred === true) {
    fail(`旧宿主无 editTicket 不得 deferred: ${JSON.stringify(plain)}`);
  }
  list = acks(111);
  if (list.length !== 1 || list[0].accepted !== true || list[0].editTicket !== undefined) {
    fail(`旧宿主应立即同步 ack: ${JSON.stringify(list)}`);
  }

  let slider = ui.dispatch({ nodeId: rangeNode.id, type: 'input', value: 0.5, commit: true, seq: 108 }, 18);
  if (!slider || slider.ok !== true || slider.accepted !== true || slider.deferred !== true) {
    fail(`opt-in slider 提交未返回 deferred: ${JSON.stringify(slider)}`);
  }
  if (acks(108).length !== 0) { fail('slider 提交不应同步 ack'); }
  await tick();
  list = acks(108);
  if (list.length !== 1 || list[0].accepted !== true || list[0].editTicket !== 18) {
    fail(`opt-in slider 唯一 ack 异常: ${JSON.stringify(list)}`);
  }
  const sliderRestore = () => {
    Promise.resolve().then(() => { range.value = '0.5'; });
  };
  range.addEventListener('change', sliderRestore);
  slider = ui.dispatch({ nodeId: rangeNode.id, type: 'input', value: 0.75, commit: true, seq: 109 }, 19);
  range.removeEventListener('change', sliderRestore);
  if (!slider || slider.deferred !== true) {
    fail(`slider 微任务还原前直接回执应 deferred: ${JSON.stringify(slider)}`);
  }
  await tick();
  list = acks(109);
  if (list.length !== 1 || list[0].accepted !== false || list[0].error !== 'value-replaced' ||
    list[0].editTicket !== 19) {
    fail(`slider 微任务还原应 ack value-replaced: ${JSON.stringify(list)}`);
  }
  const syncRestore = () => { range.value = '0.5'; };
  range.addEventListener('change', syncRestore);
  slider = ui.dispatch({ nodeId: rangeNode.id, type: 'input', value: 0.75, commit: true, seq: 110 }, 20);
  range.removeEventListener('change', syncRestore);
  if (!slider || slider.ok !== false || slider.accepted !== false || slider.reason !== 'value-replaced' ||
    slider.deferred === true) {
    fail(`slider 同步还原应同步拒绝: ${JSON.stringify(slider)}`);
  }
  list = acks(110);
  if (list.length !== 1 || list[0].accepted !== false || list[0].error !== 'value-replaced' ||
    list[0].editTicket !== undefined) {
    fail(`slider 同步拒绝应立即 ack: ${JSON.stringify(list)}`);
  }
  await tick();
  if (acks(110).length !== 1) { fail('slider 同步拒绝不得再发延后 ack'); }
}

async function checkSurface(ctx) {
  const { src, core, ORIGIN, SURFACE_ID, push, loadSurfaceHarness, tick } = ctx;
  const fail = (msg) => push(SURFACE_TAG, msg);
  const SurfaceHarness = loadSurfaceHarness(src.surface, core);
  const editAction = (seq, value = 'v', nodeId = 'inp1') => ({
    v: 1, surfaceId: SURFACE_ID, seq, nodeId, type: 'edit', value, commit: true
  });
  const ackJson = (seq, ticket, accepted, extra, gen = 2) => JSON.stringify(Object.assign({
    v: 1, type: 'ack', surfaceId: SURFACE_ID, generation: gen, rev: 1,
    seq, editTicket: ticket, accepted
  }, extra || {}));
  const deferredReceipt = (seq) => encodeJson({ ok: true, accepted: true, seq, reason: '', deferred: true });

  const probeTicket = (script, seq) => {
    const calls = [];
    const api = {
      mode: 'settings',
      compatAction: function (action, ticket) {
        calls.push({ action, ticket, argc: arguments.length });
        return { ok: true, accepted: true, seq: action && typeof action === 'object' ? action.seq : seq, reason: '' };
      }
    };
    runActionScript(script, ORIGIN, api);
    const call = calls[0];
    return call && call.argc === 2 && Number.isSafeInteger(call.ticket) && call.ticket > 0 ? call.ticket : 0;
  };
  const startEdit = (harness, action, onReject) => {
    const before = harness.jsCalls.length;
    harness.compatMirrorAction(action, onReject);
    const script = harness.jsCalls[before];
    const ticket = script === undefined ? 0 : probeTicket(script, action.seq);
    if (ticket <= 0) {
      fail(`seq=${action.seq} 的 edit 提交未生成正整数 editTicket`);
    }
    return ticket;
  };
  const startDeferred = async (seq, value) => {
    const harness = new SurfaceHarness();
    harness.jsResults.push(deferredReceipt(seq));
    const state = { harness, rejects: 0, ticket: 0 };
    state.ticket = startEdit(harness, editAction(seq, value), () => { state.rejects += 1; });
    await tick();
    return state;
  };

  const normal = await startDeferred(21, 'normal');
  if (normal.ticket > 0) {
    if (normal.rejects !== 0 || normal.harness.fallbacks.length !== 0) {
      fail('deferred 直接回执不应提前 reject/回退');
    }
    normal.harness.compatPushFromProxy(ackJson(21, normal.ticket, true));
    await tick();
    normal.harness.compatPushFromProxy(ackJson(21, normal.ticket, false, { error: 'value-replaced' }));
    await tick();
    if (normal.rejects !== 0 || normal.harness.fallbacks.length !== 0) {
      fail(`成功 ack 应清空等待且忽略重复晚到 ack（rejects=${normal.rejects}）`);
    }
  }

  const failed = await startDeferred(22, 'fail');
  if (failed.ticket > 0) {
    failed.harness.compatPushFromProxy(ackJson(22, failed.ticket, false, { error: 'value-replaced' }));
    failed.harness.compatPushFromProxy(ackJson(22, failed.ticket, false, { error: 'value-replaced' }));
    await tick();
    if (failed.rejects !== 1 || failed.harness.fallbacks.length !== 0) {
      fail(`value-replaced ack 应只 reject 一次且不回退（rejects=${failed.rejects}）`);
    }
  }

  const earlyFail = new SurfaceHarness();
  earlyFail.manualJs = true;
  let earlyFailRejects = 0;
  const earlyFailTicket = startEdit(earlyFail, editAction(23), () => { earlyFailRejects += 1; });
  if (earlyFailTicket > 0 && earlyFail.pendingRuns.length === 1) {
    earlyFail.compatPushFromProxy(ackJson(23, earlyFailTicket, false, { error: 'value-replaced' }));
    earlyFail.pendingRuns[0].resolve(deferredReceipt(23));
    await tick();
    if (earlyFailRejects !== 1 || earlyFail.fallbacks.length !== 0) {
      fail(`先于直接回执到达的失败 push 应结算一次（rejects=${earlyFailRejects}）`);
    }
  } else if (earlyFailTicket > 0) {
    fail(`手动 JS 通道未挂起: ${earlyFail.pendingRuns.length}`);
  }

  const earlyOk = new SurfaceHarness();
  earlyOk.manualJs = true;
  let earlyOkRejects = 0;
  const earlyOkTicket = startEdit(earlyOk, editAction(24), () => { earlyOkRejects += 1; });
  if (earlyOkTicket > 0 && earlyOk.pendingRuns.length === 1) {
    earlyOk.compatPushFromProxy(ackJson(24, earlyOkTicket, true));
    earlyOk.pendingRuns[0].resolve(deferredReceipt(24));
    await tick();
    earlyOk.compatPushFromProxy(ackJson(24, earlyOkTicket, false, { error: 'value-replaced' }));
    await tick();
    if (earlyOkRejects !== 0 || earlyOk.fallbacks.length !== 0) {
      fail(`先到成功 push 后再来重复失败 ack 不得 reject（rejects=${earlyOkRejects}）`);
    }
  } else if (earlyOkTicket > 0) {
    fail(`手动 JS 成功通道未挂起: ${earlyOk.pendingRuns.length}`);
  }

  const wrongAck = async (label, seq, makeBadAck) => {
    const state = await startDeferred(seq, label);
    if (state.ticket <= 0) { return; }
    state.harness.compatPushFromProxy(makeBadAck(state.ticket));
    await tick();
    if (state.rejects !== 0 || state.harness.fallbacks.length !== 0) {
      fail(`${label} ack 不应结算或回退（rejects=${state.rejects}）`);
    }
    state.harness.compatPushFromProxy(ackJson(seq, state.ticket, false, { error: 'value-replaced' }));
    await tick();
    if (state.rejects !== 1 || state.harness.fallbacks.length !== 0) {
      fail(`${label} 后正确 ack 应结算一次（rejects=${state.rejects}）`);
    }
  };
  await wrongAck('错误 ticket', 25, (ticket) => ackJson(25, ticket + 1, true));
  await wrongAck('错误 seq', 26, (ticket) => ackJson(27, ticket, true));
  await wrongAck('错误世代', 27, (ticket) => ackJson(27, ticket, true, undefined, 3));

  const retired = await startDeferred(28, 'retired');
  if (retired.ticket > 0) {
    retired.harness.compatSubscribeGeneration = 3;
    retired.harness.compatShadowGeneration = 3;
    retired.harness.compatPushFromProxy(ackJson(28, retired.ticket, false, { error: 'value-replaced' }, 2));
    await tick();
    if (retired.rejects !== 0 || retired.harness.fallbacks.length !== 0) {
      fail(`换世代后的晚到 ack 应丢弃且不回退（rejects=${retired.rejects}）`);
    }
  }

  const sync = new SurfaceHarness();
  sync.jsResults.push(encodeJson({ ok: true, accepted: true, seq: 29, reason: '' }));
  let syncRejects = 0;
  const syncTicket = startEdit(sync, editAction(29, 'sync'), () => { syncRejects += 1; });
  if (syncTicket > 0) {
    await tick();
    if (syncRejects !== 0 || sync.fallbacks.length !== 0) {
      fail(`非延后直接回执应照旧立即结算（rejects=${syncRejects}）`);
    }
    sync.compatPushFromProxy(ackJson(29, syncTicket, false, { error: 'value-replaced' }));
    await tick();
    if (syncRejects !== 0 || sync.fallbacks.length !== 0) {
      fail(`非延后结算后的晚到 ack 不得再 reject（rejects=${syncRejects}）`);
    }
  }

  const pair = new SurfaceHarness();
  pair.jsResults.push(deferredReceipt(30));
  pair.jsResults.push(deferredReceipt(31));
  let rejectA = 0;
  let rejectB = 0;
  const ticketA = startEdit(pair, editAction(30, 'text'), () => { rejectA += 1; });
  const ticketB = startEdit(pair, editAction(31, 0.75, 'slider1'), () => { rejectB += 1; });
  if (ticketA > 0 && ticketB > 0) {
    if (ticketA === ticketB) { fail(`并发 editTicket 必须唯一（${ticketA}）`); }
    await tick();
    pair.compatPushFromProxy(ackJson(31, ticketB, false, { error: 'value-replaced' }));
    await tick();
    if (rejectB !== 1 || rejectA !== 0) {
      fail(`并发 ack 只能结算对应 ticket（A=${rejectA} B=${rejectB}）`);
    }
    pair.compatPushFromProxy(ackJson(30, ticketA, true));
    await tick();
    if (rejectA !== 0 || rejectB !== 1 || pair.fallbacks.length !== 0) {
      fail(`并发成功 ack 不得误伤其他提交（A=${rejectA} B=${rejectB}）`);
    }
  }

  const burst = new SurfaceHarness();
  const burstBase = 40;
  const burstCount = 40;
  const burstTickets = [];
  const burstRejects = [];
  for (let i = 0; i < burstCount; i += 1) {
    const seq = burstBase + i;
    burst.jsResults.push(deferredReceipt(seq));
    burstTickets.push(startEdit(burst, editAction(seq, `burst-${i}`), () => { burstRejects.push(seq); }));
  }
  await tick();
  const uniqueTickets = new Set(burstTickets.filter((ticket) => ticket > 0)).size;
  const finalIndex = burstCount - 1;
  const finalSeq = burstBase + finalIndex;
  const finalTicket = burstTickets[finalIndex];
  if (burstTickets.length !== burstCount || burstTickets.some((ticket) => ticket <= 0) ||
    uniqueTickets !== burstCount) {
    fail(`同节点连续40次提交必须均生成唯一 ticket: ${JSON.stringify(burstTickets)}`);
  } else if (burstRejects.length !== 0 || burst.fallbacks.length !== 0) {
    fail(`同节点连续提交的直接回执不得触发回调（rejects=${JSON.stringify(burstRejects)}）`);
  } else {
    for (let i = 0; i < finalIndex; i += 1) {
      burst.compatPushFromProxy(ackJson(burstBase + i, burstTickets[i], false, { error: 'value-replaced' }));
    }
    await tick();
    if (burstRejects.length !== 0 || burst.fallbacks.length !== 0) {
      fail(`旧票 value-replaced 不得触发回调（rejects=${JSON.stringify(burstRejects)}）`);
    }
    const badAccepted = ['true', 1, 0, null];
    for (let i = 0; i < badAccepted.length; i += 1) {
      burst.compatPushFromProxy(ackJson(finalSeq, finalTicket, badAccepted[i]));
    }
    await tick();
    if (burstRejects.length !== 0 || burst.fallbacks.length !== 0) {
      fail(`畸形 accepted 不得触发或消耗合法回执（rejects=${JSON.stringify(burstRejects)}）`);
    }
    burst.compatPushFromProxy(ackJson(finalSeq, finalTicket, false, { error: 'value-replaced' }));
    await tick();
    if (burstRejects.length !== 1 || burstRejects[0] !== finalSeq || burst.fallbacks.length !== 0) {
      fail(`最后一张票据的 value-replaced 应只结算一次（rejects=${JSON.stringify(burstRejects)}）`);
    }
    burst.compatPushFromProxy(ackJson(finalSeq, finalTicket, false, { error: 'value-replaced' }));
    await tick();
    if (burstRejects.length !== 1 || burst.fallbacks.length !== 0) {
      fail(`重复的最后票据回执不得再次触发回调（rejects=${JSON.stringify(burstRejects)}）`);
    }
  }
}

export async function checkCompatDeferred(ctx) {
  try {
    checkActionScript(ctx);
  } catch (err) {
    ctx.push(SCRIPT_TAG, `action 脚本延迟夹具异常: ${err && err.message ? err.message : String(err)}`);
  }
  try {
    await checkHostcore(ctx);
  } catch (err) {
    ctx.push(HOST_TAG, `宿主延迟结算夹具异常: ${err && err.message ? err.message : String(err)}`);
  }
  try {
    await checkSurface(ctx);
  } catch (err) {
    ctx.push(SURFACE_TAG, `surface 延迟结算夹具异常: ${err && err.message ? err.message : String(err)}`);
  }
}
