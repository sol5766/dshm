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
const MAX_REPLY_CHARS = 4000;
const HEARTBEAT_TIMEOUT_MS = 15000;

function truncate(text, max) {
  const value = String(text || '');
  if (value.length <= max) return value;
  return value.slice(0, max) + '…';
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
    message: `语音伴随为「${label}」模式，已拦截写操作 ${toolName}；切换到「执行」模式后才会放行。`,
  };
}

function modeInstruction(mode) {
  const prelude = [
    '你是 DSHM 的桌面语音伴随助手，正在通过语音与用户协作操作电脑。',
    '你只能使用电脑控制工具（computer_*）观察和操作本机，不要调用 shell/文件工具，也不要调用 cua 工具（它会额外弹审批）。',
    '观察屏幕的唯一方式：先调用 computer_get_state（include_screenshot=true），再调用 read_image 读取返回的 screenshot_path；坐标以返回的截图宽高为准。',
    '始终用简体中文回复，最多 3 句，直接说结论或下一步，不要复述这些规则。',
  ].join('\n');
  if (mode === 'drive') {
    return prelude + '\n'
      + '当前是「执行」模式：直接完成用户目标。先截图确认当前界面，再使用 computer_click / computer_drag / computer_scroll / computer_type / computer_paste / computer_key 操作；每次关键操作后重新截图确认结果。'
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
  return `[DSHM 语音伴随 · ${label}]\n${modeInstruction(mode)}\n\n用户语音指令：${text}\n\n请简短回复。`;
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
 * 注册语音伴随宿主服务。
 * @param ctx cordis 宿主上下文（webServer + get('sessionController') + on('session/event')）
 * @param options {{ home: string, workspace?: string, diag?: (line: string) => void }}
 */
function registerCompanion(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('语音伴随：ctx.webServer 不可用，跳过注册');
    return null;
  }
  if (home.length === 0) {
    diag('语音伴随：home 为空，跳过注册');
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
    updatedAt: Date.now(),
  };
  let lastSeenAt = 0;
  let interval = null;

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

  const controller = () => {
    try {
      if (typeof ctx.get === 'function') {
        const found = ctx.get('sessionController');
        if (found) return found;
      }
    } catch { /* ignore */ }
    return ctx.sessionController || null;
  };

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
    updatedAt: state.updatedAt,
  });

  function cancelActive(reason) {
    const sessionId = state.sessionId;
    const sc = controller();
    if (sessionId.length === 0) return;
    if (sc && typeof sc.cancel === 'function') {
      try { sc.cancel({ sessionId }); } catch (error) {
        diag(`语音伴随：取消会话失败（${reason || 'stop'}）：${String(error && error.message ? error.message : error)}`);
      }
    }
  }

  function disarm(reason) {
    cancelActive(reason);
    state.armed = false;
    state.sessionId = '';
    state.phase = 'idle';
    state.userText = '';
    state.reply = '';
    state.error = '';
    state.updatedAt = Date.now();
    if (reason) diag(`语音伴随：已退出（${reason}）`);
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
            state.updatedAt = Date.now();
          }
          return;
        }
        if (event.type === 'turn/start') {
          state.phase = 'thinking';
          state.error = '';
          state.updatedAt = Date.now();
          return;
        }
        if (event.type === 'turn/end') {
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
        diag('语音伴随：会话事件处理异常 ' + String(error && error.message ? error.message : error));
      }
    }, { global: true });
  } catch (error) {
    diag('语音伴随：订阅会话事件失败 ' + String(error && error.message ? error.message : error));
  }

  async function ask(text, mode) {
    const sc = controller();
    if (!sc || typeof sc.create !== 'function' || typeof sc.prompt !== 'function') {
      const error = new Error('会话服务尚未就绪，请稍后重试');
      error.code = 'session_controller_unavailable';
      throw error;
    }
    if (state.phase === 'thinking') {
      const error = new Error('上一轮还在执行，请先点停止');
      error.code = 'busy';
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
    if (mode !== undefined && !applyMode(mode)) {
      const error = new Error('未知的伴随模式');
      error.code = 'bad_mode';
      throw error;
    }
    state.armed = true;
    lastSeenAt = Date.now();
    state.userText = truncate(text, MAX_ASK_CHARS);
    state.reply = '';
    state.error = '';
    state.phase = 'thinking';
    state.updatedAt = Date.now();
    const request = {
      requestId: `companion-${randomUUID()}`,
      sessionId: state.sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: buildPrompt(text, state.mode) }],
    };
    try {
      await sc.prompt(request, new AbortController().signal);
    } catch (error) {
      state.phase = 'error';
      state.error = truncate(error instanceof Error ? error.message : String(error), 500);
      state.updatedAt = Date.now();
      throw error;
    }
  }

  const toolGate = (toolName) => gateDecision(state.mode, state.armed, toolName);

  if (!supported) {
    diag(`语音伴随：当前形态不支持（form=${process.env.DSHM_DEVICE_FORM || ''} module=${process.env.DSHM_ENTRY_MODULE || ''} pc=${process.env.DSHM_PC_MODE || ''}），跳过路由注册`);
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
              diag(`语音伴随：提问失败 code=${code}：${String(error && error.message ? error.message : error).slice(0, 200)}`);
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
            disarm('close');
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
    diag('语音伴随：路由注册失败 ' + String(error && error.message ? error.message : error));
    return null;
  }

  /* 壳层异常消失时自动解除武装，避免 dry-run/guide 的 CUA 门禁残留。 */
  interval = setInterval(() => {
    if (state.armed && lastSeenAt > 0 && Date.now() - lastSeenAt > HEARTBEAT_TIMEOUT_MS) {
      disarm('heartbeat-timeout');
    }
  }, 5000);
  if (interval && typeof interval.unref === 'function') interval.unref();

  diag(`语音伴随：已注册 supported=${supported} workspace=${workspace}`);
  return {
    supported,
    toolGate,
    status: snapshot,
    close: () => disarm('host-close'),
    dispose: () => { if (interval) { clearInterval(interval); interval = null; } disarm('dispose'); },
  };
}

module.exports = {
  registerCompanion,
  companionSupported,
  gateDecision,
  modeInstruction,
  buildPrompt,
  extractAssistantText,
  MODES,
  MODE_LABELS,
  READONLY_TOOLS,
};
