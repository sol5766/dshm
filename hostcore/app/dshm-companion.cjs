'use strict';
/*
 * DSHM 语音/屏幕伴随模式（方案 B 第一版）—— 宿主侧。
 *
 * 设计目标（对齐 Freefall 的高层交互，但不引入 Python sidecar）：
 *   · 屏幕观察与坐标操作复用既有 DSHM CUA：computer_get_state + read_image + computer_*；
 *   · 模型/会话复用 DSH 既有 sessionController（create / prompt / cancel），不另起模型栈；
 *   · 语音输入/播报由 ArkTS 侧 Core Speech Kit + ReadAloud 完成（本文件只管文本）；
 *   · 安全门禁放在宿主工具层：dry-run / guide 模式只允许观察类工具，
 *     任何写操作（click/type/paste/key/scroll/drag…）在进入 CUA 前就被拦截；
 *     只有用户明确切到 drive 模式才放行。close/disarm 后完全不影响普通 CUA 会话。
 *
 * 路由（仅本机回环 + host token，独立常量，不改既有接口）：
 *   GET  /dshm-companion/status   当前 armed/mode/phase/userText/reply/error
 *   POST /dshm-companion/control  { action: 'mode' | 'ask' | 'stop' | 'close', ... }
 *
 * 约束：
 *   · 仅 2in1 / PC（含双形态平板 PC 模式）的 entry 包启用；
 *   · 不落盘凭据/识别文本；状态只保存在宿主进程内存；
 *   · 15 秒收不到壳层轮询自动解除武装，避免悬浮条异常消失后长期卡住 CUA。
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
let fastPilotHelpers = null;
try { fastPilotHelpers = require('./dshm-fast-pilot.cjs'); } catch { fastPilotHelpers = null; }

const MODES = ['dry-run', 'guide', 'drive'];
const MODE_LABELS = { 'dry-run': '预览', guide: '引导', drive: '执行' };
const READONLY_TOOLS = new Set([
  'computer_request_access',
  'computer_stop',
  'computer_list_apps',
  'computer_list_windows',
  'computer_get_state',
  'computer_record_start',
  'computer_record_stop',
]);
const MAX_ASK_CHARS = 2000;
const MAX_REPLY_CHARS = 12000;
const HEARTBEAT_TIMEOUT_MS = 15000;
const FAST_REASONING_EFFORT = 'off';
/* P1-1：执行中继续收音——明确停止词取消当前任务；明确纠偏词用核心 mode:'steer' 注入。 */
const STOP_PHRASES = new Set(['停', '停下', '停一下', '停止', '暂停', '算了', '取消', '不用了', '先这样', '可以了', '停下吧']);
const STOP_RE = /^(?:请|先)?(?:停|停下|停止|暂停|取消|算了|不用了)(?:吧|一下|执行|任务|操作)?$/u;
const STEER_RE = /^(?:先别|先不要|不要(?!紧|担心)|不对|错了|改成|换成|重新|撤销|不是这个|等等|wait|actually|instead|don'?t|dont|notthis)/u;
const STEER_ACK_TIMEOUT_MS = 1200;

function normalizeUtterance(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** P1-1 执行中语音分类：stop=取消当前轮；steer=注入纠偏；其余仍按 busy 拒绝。 */
function classifyBusyUtterance(text) {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (raw.length === 0) return { action: 'ignore', text: '' };
  const normalized = normalizeUtterance(raw);
  if (STOP_PHRASES.has(normalized) || STOP_RE.test(normalized)) return { action: 'stop', text: raw };
  if (STEER_RE.test(normalized)) return { action: 'steer', text: raw };
  return { action: 'busy', text: raw };
}

function truncate(text, max) {
  const value = String(text || '');
  if (value.length <= max) return value;
  return value.slice(0, max) + '…';
}

/** 仅当当前模型声明支持 reasoningEffort='off' 时才启用伴随快速档。 */
function supportsFastReasoningEffort(modelInfo) {
  if (modelInfo === null || typeof modelInfo !== 'object') return false;
  const reasoning = modelInfo.reasoning;
  if (reasoning === null || typeof reasoning !== 'object' || !Array.isArray(reasoning.efforts)) return false;
  return reasoning.efforts.some((effort) => {
    if (typeof effort === 'string') return effort === FAST_REASONING_EFFORT;
    return effort !== null && typeof effort === 'object' && effort.id === FAST_REASONING_EFFORT;
  });
}

function companionSupported(env = process.env) {
  const form = String(env.DSHM_DEVICE_FORM || '').trim().toLowerCase();
  const entryModule = String(env.DSHM_ENTRY_MODULE || '').trim().toLowerCase();
  const pcMode = String(env.DSHM_PC_MODE || '').trim() === '1';
  return (form === 'desktop' || pcMode) && entryModule === 'entry';
}

/**
 * dry-run / guide 的宿主层硬门禁：返回 null 表示放行，否则返回拦截原因。
 * 注意这里采用「白名单放行观察工具」而不是黑名单拦写操作，新增的写工具默认也会被拦住。
 */
function gateDecision(mode, armed, toolName) {
  if (armed !== true || mode === 'drive') return null;
  if (READONLY_TOOLS.has(toolName)) return null;
  const label = MODE_LABELS[mode] || mode || '只读';
  return {
    code: 'companion_readonly',
    message: `MOSS为「${label}」模式，已拦截写操作 ${toolName}；切换到「执行」模式后才会放行。`,
  };
}

function modeInstruction(mode) {
  const prelude = [
    '你是 DSHM 的桌面MOSS助手，正在通过语音与用户协作操作电脑。',
    '你只能使用电脑控制工具（computer_*）观察和操作本机，不要调用 shell/文件工具，也不要调用 cua 工具（它会额外弹审批）。',
    '观察屏幕的唯一方式：先调用 computer_get_state（include_screenshot=true），再调用 read_image 读取返回的 screenshot_path；坐标以返回的截图宽高为准。',
    '始终用简体中文回复，最多 3 句，直接说结论或下一步，不要复述这些规则。',
  ].join('\n');
  if (mode === 'drive') {
    return prelude + '\n'
      + '当前是「执行」模式：直接完成用户目标。先截图确认当前界面，再使用 computer_click / computer_drag / computer_scroll / computer_type / computer_paste / computer_key 操作；每次关键操作后重新截图确认结果。'
      + '\n少轮次执行：对可预测的连续简单操作（如「点击输入框→输入文本→回车」「选择选项→点击确认」），优先用 computer_actions 一次提交 1-3 步；每步仍走同一门禁与校验，actions 可带 shot_seq 绑定本次观察。遇到失败、无变化或危险动作立即停止/确认并重新观察，不要原样重放剩余动作。'
      + '\n遇到支付、删除、发送消息、授权、关闭未保存内容等危险动作时，先停下用一句话向用户确认，不要擅自继续；完成后简短汇报。';
  }
  if (mode === 'guide') {
    return prelude + '\n'
      + '当前是「引导」模式：禁止执行任何点击、输入、滚动、拖拽等写操作（宿主层也会拦截）。截图观察后，只给用户可照做的分步指引（不超过 4 步），说明在哪个位置、点什么、会发生什么。'
      + '\n如果用户需要你代为操作，提醒用户把模式切到「执行」。';
  }
  return prelude + '\n'
    + '当前是「预览」模式：禁止执行任何点击、输入、滚动、拖拽等写操作（宿主层也会拦截）。截图观察后，只说明你看到了什么、建议下一步做什么以及预期结果；不要操作。';
}

function buildPrompt(text, mode) {
  const label = MODE_LABELS[mode] || mode;
  return `[DSHM MOSS · ${label}]\n${modeInstruction(mode)}\n\n用户语音指令：${text}\n\n请简短回复。`;
}

/** 从 assistant/message 会话事件里提取文本块。 */
function extractAssistantText(event) {
  try {
    const message = event && event.data && event.data.message;
    const content = message && message.content;
    if (!Array.isArray(content)) return '';
    const parts = [];
    for (const block of content) {
      if (block && block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
        parts.push(block.text);
      }
    }
    return parts.join('\n').trim();
  } catch { return ''; }
}

function sendJson(response, code, body) {
  const text = JSON.stringify(body);
  response.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

function isLoopbackRequest(request) {
  const host = String(request.headers.host || '');
  if (!/^127\.0\.0\.1:\d+$/.test(host)) return false;
  if (!['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)) return false;
  if (request.headers.origin && request.headers.origin !== `http://${host}`) return false;
  if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) return false;
  return true;
}

async function readJsonBody(request, limit) {
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString('utf8');
    if (Buffer.byteLength(body) > limit) throw new Error('body too large');
  }
  const parsed = JSON.parse(body || '{}');
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('body must be a JSON object');
  return parsed;
}

/**
 * 注册MOSS宿主服务。
 * @param ctx cordis 宿主上下文（webServer + get('sessionController') + on('session/event')）
 * @param options {{ home: string, workspace?: string, diag?: (line: string) => void }}
 */
function registerCompanion(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('MOSS：ctx.webServer 不可用，跳过注册');
    return null;
  }
  if (home.length === 0) {
    diag('MOSS：home 为空，跳过注册');
    return null;
  }
  const supported = companionSupported(process.env);
  const workspace = typeof opts.workspace === 'string' && opts.workspace.length > 0 ? opts.workspace : home;

  const state = {
    armed: false,
    mode: 'dry-run',
    sessionId: '',
    phase: 'idle',
    userText: '',
    reply: '',
    error: '',
    effort: '',
    updatedAt: Date.now(),
  };
  let lastSeenAt = 0;
  let interval = null;
  /* P0-2：宿主侧时延基线（ask→prompt accepted→turn/start→首条回复→turn/end）。 */
  let timing = { askAt: 0, promptAt: 0, turnStartAt: 0, firstReplyAt: 0, turnEndAt: 0 };
  /* 伴随会话临时快速档：绝不经 sessionController.selectModel 写全局默认，disarm 时恢复。 */
  let fastState = null;

  const readHostToken = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8'));
      return parsed && typeof parsed.token === 'string' ? parsed.token : '';
    } catch { return ''; }
  };
  const requestToken = (request) => {
    const header = request.headers && typeof request.headers['x-dshm-token'] === 'string'
      ? request.headers['x-dshm-token'] : '';
    if (header.length > 0) return header;
    try {
      return new URL(request.url || '/', 'http://localhost').searchParams.get('token') || '';
    } catch { return ''; }
  };
  const hostTokenOk = (request) => {
    const expected = readHostToken();
    const provided = requestToken(request);
    if (expected.length === 0 || provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    return diff === 0;
  };

  const serviceOf = (name) => {
    try {
      if (typeof ctx.get === 'function') {
        const found = ctx.get(name);
        if (found) return found;
      }
    } catch { /* ignore */ }
    return ctx[name] || null;
  };

  const controller = () => serviceOf('sessionController');

  const snapshot = () => ({
    ok: true,
    supported,
    armed: state.armed,
    mode: state.mode,
    modeLabel: MODE_LABELS[state.mode] || state.mode,
    sessionId: state.sessionId,
    phase: state.phase,
    userText: state.userText,
    reply: state.reply,
    error: state.error,
    effort: state.effort,
    latency: {
      prompt_ack_ms: timing.askAt > 0 && timing.promptAt >= timing.askAt ? timing.promptAt - timing.askAt : 0,
      turn_start_ms: timing.askAt > 0 && timing.turnStartAt >= timing.askAt ? timing.turnStartAt - timing.askAt : 0,
      first_reply_ms: timing.askAt > 0 && timing.firstReplyAt >= timing.askAt ? timing.firstReplyAt - timing.askAt : 0,
      turn_end_ms: timing.askAt > 0 && timing.turnEndAt >= timing.askAt ? timing.turnEndAt - timing.askAt : 0,
    },
    updatedAt: state.updatedAt,
  });

  const liveAgentOf = (sessionId) => {
    const agents = serviceOf('agents');
    if (!agents || typeof agents.get !== 'function') return null;
    try {
      const agent = agents.get(sessionId);
      return agent || null;
    } catch { return null; }
  };

  const resolveAgentOf = async (sessionId) => {
    const live = liveAgentOf(sessionId);
    if (live !== null) return live;
    const sc = controller();
    if (!sc || typeof sc.resolveAgent !== 'function') return null;
    try {
      const found = await sc.resolveAgent(sessionId);
      if (found && found.agent) return found.agent;
      if (found && found.model) return found;
      return null;
    } catch { return null; }
  };

  /** 恢复会话原模型档位；优先同步命中 live agent，已脱离则异步恢复一次。 */
  function restoreFastEffort() {
    const saved = fastState;
    fastState = null;
    state.effort = '';
    if (saved === null) return Promise.resolve();
    const restoreOn = (agent) => {
      const model = agent && agent.model;
      if (!model || typeof model.select !== 'function') return false;
      try {
        model.select(saved.original);
        return true;
      } catch (error) {
        diag(`MOSS：恢复模型档位失败：${String(error && error.message ? error.message : error)}`);
        return false;
      }
    };
    if (restoreOn(liveAgentOf(saved.sessionId))) return Promise.resolve();
    const sc = controller();
    if (!sc || typeof sc.resolveAgent !== 'function') return Promise.resolve();
    return Promise.resolve()
      .then(() => sc.resolveAgent(saved.sessionId))
      .then((found) => {
        const agent = found && found.agent ? found.agent : (found && found.model ? found : null);
        if (agent) restoreOn(agent);
      })
      .catch(() => {});
  }

  /**
   * 仅在模型明确支持 reasoningEffort='off' 时，为本伴随会话临时切快速档；
   * 只调用 agent.model.select（会话级），不调用 sessionController.selectModel（会写全局默认）。
   */
  async function applyFastEffort(sessionId) {
    if (fastState !== null && fastState.sessionId === sessionId) return true;
    const agent = await resolveAgentOf(sessionId);
    const model = agent && agent.model;
    if (!model || typeof model.current !== 'function' || typeof model.select !== 'function') return false;
    let current = null;
    try { current = model.current(); } catch { current = null; }
    if (!current || typeof current.provider !== 'string' || typeof current.model !== 'string'
      || current.provider.length === 0 || current.model.length === 0) return false;
    if (current.reasoningEffort === FAST_REASONING_EFFORT) {
      state.effort = FAST_REASONING_EFFORT;
      return true;
    }
    const llm = serviceOf('llm');
    if (!llm || typeof llm.resolveModelInfo !== 'function') return false;
    let info = null;
    try { info = await llm.resolveModelInfo(current.provider, current.model); } catch { return false; }
    if (!supportsFastReasoningEffort(info)) return false;
    const applied = { provider: current.provider, model: current.model, reasoningEffort: FAST_REASONING_EFFORT };
    try {
      if (typeof llm.resolveCallConfig === 'function') await llm.resolveCallConfig(applied);
      model.select(applied);
    } catch (error) {
      diag(`MOSS：快速档不可用，保持原档位：${String(error && error.message ? error.message : error)}`);
      return false;
    }
    const original = { provider: current.provider, model: current.model };
    if (typeof current.reasoningEffort === 'string' && current.reasoningEffort.length > 0) {
      original.reasoningEffort = current.reasoningEffort;
    }
    fastState = { sessionId, original, applied };
    state.effort = FAST_REASONING_EFFORT;
    diag('MOSS：已启用会话快速档 reasoningEffort=off');
    return true;
  }

  let fastPilotRunning = false;

  function cancelActive(reason) {
    const fp = opts.fastPilot;
    if (fp && typeof fp.cancel === 'function') {
      try { fp.cancel(); } catch { /* ignore */ }
    }
    const sessionId = state.sessionId;
    const sc = controller();
    if (sessionId.length === 0) return;
    if (sc && typeof sc.cancel === 'function') {
      try { sc.cancel({ sessionId }); } catch (error) {
        diag(`MOSS：取消会话失败（${reason || 'stop'}）：${String(error && error.message ? error.message : error)}`);
      }
    }
  }

  function disarm(reason) {
    cancelActive(reason);
    const restored = restoreFastEffort();
    state.armed = false;
    state.sessionId = '';
    state.phase = 'idle';
    state.userText = '';
    state.reply = '';
    state.error = '';
    state.updatedAt = Date.now();
    if (reason) diag(`MOSS：已退出（${reason}）`);
    return restored;
  }

  function applyMode(mode) {
    if (!MODES.includes(mode)) return false;
    state.mode = mode;
    state.armed = true;
    lastSeenAt = Date.now();
    state.updatedAt = Date.now();
    return true;
  }

  /* 会话事件是回复/结束状态的唯一事实源；只看当前伴随会话，绝不干扰其他会话。 */
  try {
    ctx.on('session/event', (session, event) => {
      if (!session || event === null || typeof event !== 'object') return;
      const sid = (session.header && typeof session.header.id === 'string' && session.header.id)
        || (typeof session.id === 'string' ? session.id : '');
      if (sid.length === 0) return;
      try {
        if (state.sessionId.length === 0 || sid !== state.sessionId) return;
        if (event.type === 'assistant/message') {
          const text = extractAssistantText(event);
          if (text.length > 0) {
            state.reply = truncate(text, MAX_REPLY_CHARS);
            if (timing.firstReplyAt === 0) timing.firstReplyAt = Date.now();
            state.updatedAt = Date.now();
          }
          return;
        }
        if (event.type === 'turn/start') {
          state.phase = 'thinking';
          state.error = '';
          if (timing.turnStartAt === 0) timing.turnStartAt = Date.now();
          state.updatedAt = Date.now();
          return;
        }
        if (event.type === 'turn/end') {
          timing.turnEndAt = Date.now();
          const reason = event.data && event.data.reason;
          const kind = reason && typeof reason.kind === 'string' ? reason.kind : 'completed';
          if (kind === 'error') {
            state.phase = 'error';
            const detail = reason && reason.error && typeof reason.error.message === 'string'
              ? reason.error.message : (reason && typeof reason.message === 'string' ? reason.message : '本轮执行失败');
            state.error = truncate(detail, 500);
          } else if (kind === 'aborted' || kind === 'interrupted') {
            state.phase = 'stopped';
          } else {
            state.phase = 'done';
          }
          state.updatedAt = Date.now();
        }
      } catch (error) {
        diag('MOSS：会话事件处理异常 ' + String(error && error.message ? error.message : error));
      }
    }, { global: true });
  } catch (error) {
    diag('MOSS：订阅会话事件失败 ' + String(error && error.message ? error.message : error));
  }

  /** P1-1：执行中把明确纠偏注入当前 turn（DSH sessionController mode:'steer'）。 */
  async function steerPrompt(text, sessionId) {
    const sc = controller();
    if (!sc || typeof sc.prompt !== 'function') return false;
    const request = {
      requestId: `companionsteer${randomUUID()}`,
      sessionId,
      mode: 'steer',
      content: [{ type: 'text', text }],
    };
    let failure = null;
    let settled = false;
    const attempt = Promise.resolve()
      .then(() => sc.prompt(request, new AbortController().signal))
      .then(() => { settled = true; }, (error) => { settled = true; failure = error; });
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, STEER_ACK_TIMEOUT_MS);
      if (timer && typeof timer.unref === 'function') timer.unref();
      attempt.then(resolve, resolve);
    });
    if (failure !== null) {
      diag(`MOSS：执行中纠偏注入失败：${truncate(String(failure && failure.message ? failure.message : failure), 160)}`);
      return false;
    }
    if (!settled) {
      diag('MOSS：执行中纠偏 ack 超时，按未注入处理');
      return false;
    }
    return true;
  }

  async function ask(text, mode) {
    if (mode !== undefined && !applyMode(mode)) {
      const error = new Error('未知的伴随模式');
      error.code = 'bad_mode';
      throw error;
    }
    if (state.phase === 'thinking') {
      const decision = classifyBusyUtterance(text);
      if (decision.action === 'stop') {
        cancelActive('stop');
        state.phase = 'stopped';
        state.userText = truncate(decision.text, MAX_ASK_CHARS);
        state.updatedAt = Date.now();
        diag('MOSS：执行中收到停止词，已取消当前任务');
        return;
      }
      if (decision.action === 'steer' && !fastPilotRunning && state.sessionId.length > 0
        && await steerPrompt(decision.text, state.sessionId)) {
        state.userText = truncate(decision.text, MAX_ASK_CHARS);
        state.updatedAt = Date.now();
        diag('MOSS：执行中已注入语音纠偏');
        return;
      }
      const error = new Error('上一轮还在执行，请说“停止”或“先别/改成…”');
      error.code = 'busy';
      throw error;
    }
    state.armed = true;
    lastSeenAt = Date.now();
    state.userText = truncate(text, MAX_ASK_CHARS);
    state.reply = '';
    state.error = '';
    state.phase = 'thinking';
    state.updatedAt = Date.now();
    timing = { askAt: Date.now(), promptAt: 0, turnStartAt: 0, firstReplyAt: 0, turnEndAt: 0 };
    /*
     * P2-1 Fast Pilot：执行模式下明确的短桌面指令先走一次截图+一次 llm.stream 快车道；
     * 复杂/歧义/危险任务由 Fast Pilot 返回 escalate，无缝回退到正常 DSH Agent 会话。
     */
    if (state.mode === 'drive' && opts.fastPilot && typeof opts.fastPilot.run === 'function'
      && fastPilotHelpers && typeof fastPilotHelpers.shouldTryFastPilot === 'function'
      && fastPilotHelpers.shouldTryFastPilot(text)) {
      fastPilotRunning = true;
      try {
        const outcome = await opts.fastPilot.run({ text, maxRounds: 2 });
        if (outcome && (outcome.status === 'done' || outcome.status === 'replied')) {
          const doneAt = Date.now();
          state.reply = truncate(typeof outcome.say === 'string' && outcome.say.length > 0 ? outcome.say : '已完成', MAX_REPLY_CHARS);
          state.error = '';
          state.phase = 'done';
          state.updatedAt = doneAt;
          timing.promptAt = doneAt;
          timing.turnStartAt = timing.askAt;
          timing.firstReplyAt = doneAt;
          timing.turnEndAt = doneAt;
          diag(`MOSS：Fast Pilot 完成 status=${outcome.status} rounds=${outcome.rounds || 1} ms=${outcome.elapsedMs || 0}`);
          return;
        }
        if (outcome && outcome.status === 'error' && outcome.actionSent === true) {
          state.phase = 'error';
          state.error = truncate(typeof outcome.message === 'string' && outcome.message.length > 0 ? outcome.message : 'Fast Pilot 执行失败', 500);
          state.updatedAt = Date.now();
          return;
        }
        if (outcome && outcome.status === 'cancelled') return;
        if (outcome && outcome.status === 'escalate') {
          diag(`MOSS：Fast Pilot 升级回 DSH Agent reason=${outcome.reason || 'unknown'}`);
        }
      } catch (error) {
        diag(`MOSS：Fast Pilot 异常，回退 DSH Agent：${truncate(String(error && error.message ? error.message : error), 160)}`);
      } finally {
        fastPilotRunning = false;
      }
    }
    const sc = controller();
    if (!sc || typeof sc.create !== 'function' || typeof sc.prompt !== 'function') {
      state.phase = 'error';
      const error = new Error('会话服务尚未就绪，请稍后重试');
      error.code = 'session_controller_unavailable';
      throw error;
    }
    if (!state.sessionId) {
      const created = await sc.create({ cwd: workspace });
      const id = created && typeof created.sessionId === 'string' ? created.sessionId : '';
      if (id.length === 0) {
        const error = new Error('创建伴随会话失败');
        error.code = 'session_create_failed';
        throw error;
      }
      state.sessionId = id;
    }
    try {
      await applyFastEffort(state.sessionId);
    } catch (error) {
      diag(`MOSS：快速档切换异常，保持原档位：${String(error && error.message ? error.message : error)}`);
    }
    const request = {
      requestId: `companion-${randomUUID()}`,
      sessionId: state.sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: buildPrompt(text, state.mode) }],
    };
    try {
      await sc.prompt(request, new AbortController().signal);
      timing.promptAt = Date.now();
    } catch (error) {
      state.phase = 'error';
      state.error = truncate(error instanceof Error ? error.message : String(error), 500);
      state.updatedAt = Date.now();
      throw error;
    }
  }

  const toolGate = (toolName) => gateDecision(state.mode, state.armed, toolName);

  if (!supported) {
    diag(`MOSS：当前形态不支持（form=${process.env.DSHM_DEVICE_FORM || ''} module=${process.env.DSHM_ENTRY_MODULE || ''} pc=${process.env.DSHM_PC_MODE || ''}），跳过路由注册`);
    return { supported, toolGate, status: snapshot, close: () => disarm('close') };
  }

  try {
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-companion/status',
      auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
        if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
        if (request.method !== 'GET') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
        lastSeenAt = Date.now();
        sendJson(response, 200, snapshot());
      },
    });
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-companion/control',
      auth: 'anonymous',
      handler: async (request, response) => {
        try {
          if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
          if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
          if (request.method !== 'POST') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
          if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
            sendJson(response, 415, { ok: false, code: 'content_type' }); return;
          }
          const body = await readJsonBody(request, 64 * 1024);
          const action = typeof body.action === 'string' ? body.action.trim() : '';
          lastSeenAt = Date.now();
          if (action === 'mode' || action === 'arm') {
            if (body.mode !== undefined && (typeof body.mode !== 'string' || !applyMode(body.mode))) {
              sendJson(response, 400, { ok: false, code: 'bad_mode', message: '未知的伴随模式' }); return;
            }
            if (action === 'mode' && typeof body.mode !== 'string') {
              sendJson(response, 400, { ok: false, code: 'bad_mode', message: '缺少 mode' }); return;
            }
            if (action === 'arm') {
              state.armed = true;
              state.updatedAt = Date.now();
            }
            sendJson(response, 200, snapshot());
            return;
          }
          if (action === 'ask') {
            const text = typeof body.text === 'string' ? body.text.trim() : '';
            if (text.length === 0) { sendJson(response, 400, { ok: false, code: 'empty_text', message: '没有识别到语音内容' }); return; }
            if (text.length > MAX_ASK_CHARS) { sendJson(response, 400, { ok: false, code: 'too_long', message: '语音文本过长' }); return; }
            if (body.mode !== undefined && (typeof body.mode !== 'string' || !MODES.includes(body.mode))) {
              sendJson(response, 400, { ok: false, code: 'bad_mode', message: '未知的伴随模式' }); return;
            }
            try {
              await ask(text, body.mode);
              sendJson(response, 200, snapshot());
            } catch (error) {
              const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'prompt_failed';
              const statusCode = code === 'busy' ? 409 : code === 'session_controller_unavailable' ? 503 : 500;
              diag(`MOSS：提问失败 code=${code}：${String(error && error.message ? error.message : error).slice(0, 200)}`);
              sendJson(response, statusCode, { ...snapshot(), ok: false, code, message: error instanceof Error ? error.message : String(error) });
            }
            return;
          }
          if (action === 'stop') {
            cancelActive('stop');
            if (state.phase === 'thinking') state.phase = 'stopped';
            state.updatedAt = Date.now();
            sendJson(response, 200, snapshot());
            return;
          }
          if (action === 'close') {
            await disarm('close');
            sendJson(response, 200, snapshot());
            return;
          }
          sendJson(response, 400, { ok: false, code: 'bad_action', message: '未知的伴随操作' });
        } catch (error) {
          sendJson(response, 500, { ok: false, code: 'internal', message: String(error?.message ?? error) });
        }
      },
    });
  } catch (error) {
    diag('MOSS：路由注册失败 ' + String(error && error.message ? error.message : error));
    return null;
  }

  /* 壳层异常消失时自动解除武装，避免 dry-run/guide 的 CUA 门禁残留。 */
  interval = setInterval(() => {
    if (state.armed && lastSeenAt > 0 && Date.now() - lastSeenAt > HEARTBEAT_TIMEOUT_MS) {
      void disarm('heartbeat-timeout');
    }
  }, 5000);
  if (interval && typeof interval.unref === 'function') interval.unref();

  diag(`MOSS：已注册 supported=${supported} workspace=${workspace}`);
  return {
    supported,
    toolGate,
    status: snapshot,
    close: () => disarm('host-close'),
    dispose: () => {
      if (interval) { clearInterval(interval); interval = null; }
      return disarm('dispose');
    },
  };
}

module.exports = {
  registerCompanion,
  companionSupported,
  gateDecision,
  classifyBusyUtterance,
  modeInstruction,
  buildPrompt,
  extractAssistantText,
  supportsFastReasoningEffort,
  MODES,
  MODE_LABELS,
  READONLY_TOOLS,
};
