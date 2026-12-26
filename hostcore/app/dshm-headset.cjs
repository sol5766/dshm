'use strict';
/*
 * DSHM 耳机语音助手 —— 宿主侧（2026-12-23）。
 *
 * 与「语音伴随」解耦：这里不创建专用会话、不操作电脑，只把用户按耳机键听写出的
 * 文本发送到**当前选中的 DSH 会话**，并在该会话本轮 turn 完成后把最终回复交回壳层播报。
 *
 * 路由（仅本机回环 + host token）：
 *   GET  /dshm-headset/status   当前开关/阶段/会话/识别文本/回复/错误
 *   POST /dshm-headset/control  { action: 'enable'|'disable'|'heartbeat'|'phase'|'ask'|'stop', ... }
 *
 * 状态阶段：
 *   idle / listening / transcribing / speaking 由壳层上报；
 *   thinking 由 ask 设置；turn/end 后设为 done / stopped / error。
 *   壳层轮询 status，看到 done 且 replySeq 变化即播报 speechText，再上报 speaking/idle。
 *
 * 约束：不落盘识别文本/凭据；状态只保存在宿主进程内存。
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_TEXT_CHARS = 4000;
const MAX_REPLY_CHARS = 6000;
/* steer 的 ack 观察窗口：核心接受后可能整轮才返回，超时按"已注入"处理，不重复发送。 */
const STEER_ACK_TIMEOUT_MS = 1200;

/* 与语音伴随解耦：耳机侧只需要判断“这句话是不是明确纠偏”，自带最小分类器。 */
const STOP_PHRASES = new Set(['停', '停下', '停一下', '停止', '暂停', '算了', '取消', '不用了', '先这样', '可以了', '停下吧']);
const STOP_RE = /^(?:请|先)?(?:停|停下|停止|暂停|取消|算了|不用了)(?:吧|一下|执行|任务|操作)?$/u;
const INTERJECT_RE = /^(?:先别|先不要|不要(?!紧|担心)|不对|错了|改成|换成|重新|撤销|不是这个|等等|wait|actually|instead|don'?t|dont|notthis)/u;

function normalizeUtterance(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function classifyUtterance(text, options = {}) {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (raw.length === 0) return { action: 'ignore', text: '' };
  const normalized = normalizeUtterance(raw);
  if (STOP_PHRASES.has(normalized) || STOP_RE.test(normalized)) return { action: 'stop', text: raw };
  if (options.busy === true && INTERJECT_RE.test(normalized)) return { action: 'interject', text: raw };
  return { action: 'ask', text: raw };
}

const PHASES = new Set(['idle', 'listening', 'transcribing', 'thinking', 'speaking', 'done', 'stopped', 'error']);

function truncate(text, max) {
  const value = String(text || '');
  if (value.length <= max) return value;
  return value.slice(0, max) + '…';
}

/** 把助手 Markdown 变成适合 TTS 朗读的纯文本（保留中文/英文/数字与基本标点）。 */
function speechTextOf(markdown) {
  let text = String(markdown || '');
  text = text.replace(/```[\s\S]*?```/g, '\n');
  text = text.replace(/~~~[\s\S]*?~~~/g, '\n');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  text = text.replace(/^[ \t]{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '');
  text = text.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, '');
  text = text.replace(/\|/g, '，');
  text = text.replace(/(\*\*|__|~~|\*|_|`)/g, '');
  text = text.replace(/[ \t]+\n/g, '\n');
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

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
  } catch {
    return '';
  }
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
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('body must be a JSON object');
  }
  return parsed;
}

function sessionIdOf(session) {
  return (session && session.header && typeof session.header.id === 'string' && session.header.id)
    || (session && typeof session.id === 'string' ? session.id : '');
}

/**
 * 注册耳机语音宿主服务。
 * @param ctx cordis 宿主上下文（webServer + get('sessionController') + on('session/event')）
 * @param options {{ home: string, diag?: (line: string) => void }}
 */
function registerHeadset(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('耳机语音：ctx.webServer 不可用，跳过注册');
    return null;
  }
  if (home.length === 0) {
    diag('耳机语音：home 为空，跳过注册');
    return null;
  }

  const state = {
    enabled: false,
    phase: 'idle',
    sessionId: '',
    sessionTitle: '',
    userText: '',
    reply: '',
    speechText: '',
    replySeq: 0,
    error: '',
    updatedAt: Date.now(),
    lastSeenAt: 0,
  };
  let turnSessionId = '';
  let waitingTurnStart = false;
  let activeTurn = false;

  const readHostToken = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(home, 'host-ready.json'), 'utf8'));
      return parsed && typeof parsed.token === 'string' ? parsed.token : '';
    } catch {
      return '';
    }
  };
  const requestToken = (request) => {
    const header = request.headers && typeof request.headers['x-dshm-token'] === 'string'
      ? request.headers['x-dshm-token'] : '';
    if (header.length > 0) return header;
    try {
      return new URL(request.url || '/', 'http://localhost').searchParams.get('token') || '';
    } catch {
      return '';
    }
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
    supported: true,
    enabled: state.enabled,
    phase: state.phase,
    sessionId: state.sessionId,
    sessionTitle: state.sessionTitle,
    userText: state.userText,
    reply: state.reply,
    speechText: state.speechText,
    replySeq: state.replySeq,
    error: state.error,
    updatedAt: state.updatedAt,
  });

  const touch = () => {
    state.updatedAt = Date.now();
  };

  const cancelActiveTurn = (reason) => {
    if (!activeTurn && !waitingTurnStart) return;
    const sid = turnSessionId || state.sessionId;
    activeTurn = false;
    waitingTurnStart = false;
    if (sid.length === 0) return;
    const sc = controller();
    if (sc && typeof sc.cancel === 'function') {
      try {
        sc.cancel({ sessionId: sid });
        diag(`耳机语音：取消当前语音轮次（${reason || 'cancel'}）`);
      } catch (error) {
        diag(`耳机语音：取消当前语音轮次失败：${String(error && error.message ? error.message : error)}`);
      }
    }
  };

  const disarm = (reason) => {
    cancelActiveTurn(reason || 'disable');
    state.enabled = false;
    state.phase = 'idle';
    state.userText = '';
    state.reply = '';
    state.speechText = '';
    state.error = '';
    turnSessionId = '';
    waitingTurnStart = false;
    activeTurn = false;
    touch();
  };

  try {
    ctx.on('session/event', (session, event) => {
      if (!state.enabled || !event || typeof event !== 'object') return;
      const sid = sessionIdOf(session);
      if (sid.length === 0 || sid !== turnSessionId) return;
      try {
        if (event.type === 'turn/start') {
          if (state.phase !== 'thinking' || !waitingTurnStart) return;
          waitingTurnStart = false;
          activeTurn = true;
          state.reply = '';
          state.speechText = '';
          state.error = '';
          touch();
          return;
        }
        if (event.type === 'assistant/message') {
          if (!activeTurn) return;
          const text = extractAssistantText(event);
          if (text.length > 0) {
            state.reply = truncate(text, MAX_REPLY_CHARS);
            state.speechText = truncate(speechTextOf(text), MAX_REPLY_CHARS);
            touch();
          }
          return;
        }
        if (event.type === 'turn/end') {
          if (!activeTurn) return;
          activeTurn = false;
          const reason = event.data && event.data.reason;
          const kind = reason && typeof reason.kind === 'string' ? reason.kind : 'completed';
          if (kind === 'error') {
            state.phase = 'error';
            state.error = truncate(
              reason && reason.error && typeof reason.error.message === 'string'
                ? reason.error.message
                : (reason && typeof reason.message === 'string' ? reason.message : '本轮执行失败'),
              500,
            );
          } else if (kind === 'aborted' || kind === 'interrupted') {
            state.phase = 'stopped';
            state.reply = '';
            state.speechText = '';
          } else {
            state.phase = 'done';
            state.replySeq += 1;
          }
          touch();
        }
      } catch (error) {
        diag('耳机语音：会话事件处理异常 ' + String(error && error.message ? error.message : error));
      }
    }, { global: true });
  } catch (error) {
    diag('耳机语音：订阅会话事件失败：' + String(error && error.message ? error.message : error));
  }

  /**
   * P0-1：turn 执行中用核心 steer 注入纠偏，避免取消重发丢掉当前步骤。
   * 返回 true 表示核心在窗口内明确 ack；超时按失败处理（调用方回 busy，不静默丢指令）。
   */
  async function steerPrompt(text, sessionId) {
    const sc = controller();
    if (!sc || typeof sc.prompt !== 'function') return false;
    const request = {
      requestId: `headset-steer-${randomUUID()}`,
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
      diag(`耳机语音：steer 注入失败：${String(failure && failure.message ? failure.message : failure).slice(0, 160)}`);
      return false;
    }
    if (!settled) {
      diag('耳机语音：steer ack 超时，按失败处理');
      return false;
    }
    return true;
  }

  async function ask(text, sessionId, sessionTitle) {
    const sc = controller();
    if (!sc || typeof sc.prompt !== 'function') {
      const error = new Error('会话服务尚未就绪，请稍后重试');
      error.code = 'session_controller_unavailable';
      throw error;
    }
    if (state.phase === 'thinking') {
      const decision = classifyUtterance(text, { busy: true });
      const currentSid = typeof state.sessionId === 'string' ? state.sessionId : '';
      if (decision.action === 'interject' && currentSid.length > 0 && await steerPrompt(decision.text, currentSid)) {
        state.userText = truncate(decision.text, MAX_TEXT_CHARS);
        touch();
        return;
      }
      const error = new Error('上一轮语音请求还在执行');
      error.code = 'busy';
      throw error;
    }
    const cleanSid = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (cleanSid.length === 0) {
      const error = new Error('当前没有选中的会话');
      error.code = 'no_session';
      throw error;
    }
    if (!state.enabled) {
      const error = new Error('耳机语音未开启');
      error.code = 'disabled';
      throw error;
    }
    state.sessionId = cleanSid;
    state.sessionTitle = typeof sessionTitle === 'string' ? sessionTitle.trim() : state.sessionTitle;
    state.userText = truncate(text, MAX_TEXT_CHARS);
    state.reply = '';
    state.speechText = '';
    state.error = '';
    state.phase = 'thinking';
    touch();
    turnSessionId = cleanSid;
    waitingTurnStart = true;
    activeTurn = false;
    const request = {
      requestId: `headset-${randomUUID()}`,
      sessionId: cleanSid,
      mode: 'queue',
      content: [{ type: 'text', text: state.userText }],
    };
    try {
      await sc.prompt(request, new AbortController().signal);
    } catch (error) {
      waitingTurnStart = false;
      activeTurn = false;
      state.phase = 'error';
      state.error = truncate(error instanceof Error ? error.message : String(error), 500);
      touch();
      throw error;
    }
  }

  try {
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-headset/status',
      auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false, code: 'forbidden' }); return; }
        if (!hostTokenOk(request)) { sendJson(response, 401, { ok: false, code: 'unauthorized' }); return; }
        if (request.method !== 'GET') { sendJson(response, 405, { ok: false, code: 'method' }); return; }
        sendJson(response, 200, snapshot());
      },
    });
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-headset/control',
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
          state.lastSeenAt = Date.now();
          if (action === 'enable') {
            state.enabled = true;
            state.phase = 'idle';
            state.error = '';
            state.userText = '';
            state.reply = '';
            state.speechText = '';
            state.replySeq = 0;
            turnSessionId = '';
            waitingTurnStart = false;
            activeTurn = false;
            if (typeof body.sessionId === 'string' && body.sessionId.trim().length > 0) {
              state.sessionId = body.sessionId.trim();
            }
            if (typeof body.sessionTitle === 'string') {
              state.sessionTitle = body.sessionTitle.trim();
            }
            touch();
            sendJson(response, 200, snapshot());
            return;
          }
          if (action === 'disable') {
            disarm('disable');
            sendJson(response, 200, snapshot());
            return;
          }
          if (action === 'heartbeat') {
            if (typeof body.sessionId === 'string' && body.sessionId.trim().length > 0) {
              state.sessionId = body.sessionId.trim();
            }
            if (typeof body.sessionTitle === 'string') {
              state.sessionTitle = body.sessionTitle.trim();
            }
            touch();
            sendJson(response, 200, snapshot());
            return;
          }
          if (action === 'phase') {
            const phase = typeof body.phase === 'string' ? body.phase.trim() : '';
            if (phase.length === 0 || !PHASES.has(phase)) {
              sendJson(response, 400, { ok: false, code: 'bad_phase', message: '未知阶段' }); return;
            }
            if (state.enabled || phase === 'idle') {
              /* 壳层的阶段上报可能晚于 ask 到达；thinking/done/speaking 期间不能用
               * 迟到的 listening/transcribing 把进行中的轮次状态覆盖掉。 */
              const staleEarly = (phase === 'listening' || phase === 'transcribing')
                && (state.phase === 'thinking' || state.phase === 'done' || state.phase === 'speaking');
              if (!staleEarly) {
                state.phase = phase;
                if (phase === 'idle') {
                  state.error = '';
                }
                touch();
              }
            }
            sendJson(response, 200, snapshot());
            return;
          }
          if (action === 'ask') {
            const text = typeof body.text === 'string' ? body.text.trim() : '';
            const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
            if (text.length === 0) { sendJson(response, 400, { ok: false, code: 'empty_text', message: '没有识别到语音内容' }); return; }
            if (text.length > MAX_TEXT_CHARS) { sendJson(response, 400, { ok: false, code: 'too_long', message: '语音文本过长' }); return; }
            try {
              await ask(text, sessionId, typeof body.sessionTitle === 'string' ? body.sessionTitle : '');
              sendJson(response, 200, snapshot());
            } catch (error) {
              const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'prompt_failed';
              const statusCode = code === 'busy' ? 409 : code === 'session_controller_unavailable' ? 503 : code === 'disabled' ? 409 : 400;
              sendJson(response, statusCode, {
                ...snapshot(),
                ok: false,
                code,
                message: error instanceof Error ? error.message : String(error),
              });
            }
            return;
          }
          if (action === 'stop') {
            cancelActiveTurn('stop');
            state.phase = 'idle';
            state.error = '';
            state.reply = '';
            state.speechText = '';
            turnSessionId = '';
            touch();
            sendJson(response, 200, snapshot());
            return;
          }
          sendJson(response, 400, { ok: false, code: 'bad_action', message: '未知的耳机语音操作' });
        } catch (error) {
          sendJson(response, 500, { ok: false, code: 'internal', message: String(error?.message ?? error) });
        }
      },
    });
  } catch (error) {
    diag('耳机语音：路由注册失败：' + String(error && error.message ? error.message : error));
    return null;
  }

  diag('耳机语音：已注册 /dshm-headset/status|control');
  return {
    status: snapshot,
    disable: () => disarm('host-close'),
    dispose: () => disarm('dispose'),
  };
}

module.exports = {
  registerHeadset,
  speechTextOf,
  extractAssistantText,
  MAX_TEXT_CHARS,
  MAX_REPLY_CHARS,
};
