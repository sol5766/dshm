'use strict';
/*
 * 悬浮球（闪控球）状态服务 —— 宿主侧。
 *
 * 职责只有两件：
 *   1. 订阅会话事件，算出「有几个会话在执行 / 有几个待授权 / 最近是否刚完成」；
 *   2. 给本机回环页面（侧栏「悬浮球」面板）与壳层轮询提供：
 *        GET  /dshm-floating/api/status    当前状态 + 球的标题/内容
 *        POST /dshm-floating/api/settings  { enabled: boolean } 开关（持久化）
 *
 * 数据源（core 的 SessionEventMap）：
 *   · turn/start  { turn }                 → 该会话进入执行中
 *   · turn/end    { turn, reason }         → 执行结束（记录“刚完成”，供球面闪一下）
 *   · approval/asked  { id, toolName }     → 有操作等待授权
 *   · approval/decided { id, outcome }     → 授权请求已裁定
 *
 * 约束：只连本机回环页面（与 /dshm-device-control 同口径）；不落任何凭据。
 */
const fs = require('node:fs');
const path = require('node:path');

const DONE_WINDOW_MS = 8000;
const MAX_TEXT_BYTES = 64;

function shortText(value, maxChars) {
  const text = String(value || '');
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + '…';
}

function clampText(value) {
  let text = String(value || '');
  while (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
    text = text.slice(0, -1);
  }
  return text;
}

function compactText(value, maxChars = 120) {
  return shortText(String(value || '').replace(/\s+/g, ' ').trim(), maxChars);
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

/**
 * 汇总当前状态。
 * @param {{
 *   running: Map<string, number>,
 *   startedAt: Map<string, number>,
 *   approvals: Map<string, {sessionId: string, toolName?: string, reason?: string, at?: number}>,
 *   titles: Map<string, string>,
 *   todos: Map<string, Array<{content: string, status: string}>>,
 *   tools: Map<string, {name?: string, callId?: string, at?: number}>,
 *   steps: Map<string, {turn?: number, step?: number}>,
 *   lastDone: {sessionId: string, at: number, failed: boolean, startedAt?: number, durationMs?: number, title?: string}
 * }} state
 * @param {boolean} enabled 面板开关
 */
function snapshot(state, enabled, now = Date.now()) {
  const running = state.running.size;
  /* 实况窗计时胶囊用：最早运行中任务的起点；没有运行任务时为 0。 */
  let runningSince = 0;
  if (state.startedAt) {
    for (const id of state.running.keys()) {
      const at = state.startedAt.get(id);
      if (typeof at === 'number' && at > 0 && (runningSince === 0 || at < runningSince)) runningSince = at;
    }
  }
  const waitingSessions = new Set();
  for (const item of state.approvals.values()) waitingSessions.add(item.sessionId);
  const waiting = waitingSessions.size;
  const doneFresh = state.lastDone.at > 0 && now - state.lastDone.at <= DONE_WINDOW_MS;
  let phase = 'idle';
  if (waiting > 0) phase = 'waiting';
  else if (running > 0) phase = 'running';
  else if (doneFresh) phase = 'done';
  /* 活动会话：待授权优先，其次执行中，再次最近完成。 */
  let activeSessionId = '';
  if (phase === 'waiting') {
    for (const id of waitingSessions) { activeSessionId = id; break; }
  } else if (phase === 'running') {
    for (const id of state.running.keys()) { activeSessionId = id; break; }
  } else if (phase === 'done') {
    activeSessionId = state.lastDone.sessionId || '';
  }
  const titleOf = (id) => {
    const title = state.titles.get(id);
    if (typeof title === 'string' && title.length > 0) return title;
    if (id && state.lastDone.sessionId === id && typeof state.lastDone.title === 'string') return state.lastDone.title;
    return '';
  };
  const activeTitle = activeSessionId ? titleOf(activeSessionId) : '';
  /* 待授权详情（同一个会话可能有多条审批，取最早的一条）。 */
  let approval = null;
  if (activeSessionId) {
    for (const item of state.approvals.values()) {
      if (item && item.sessionId === activeSessionId) { approval = item; break; }
    }
  }
  const approvalTool = approval && typeof approval.toolName === 'string' ? approval.toolName : '';
  const approvalReason = approval && typeof approval.reason === 'string' ? approval.reason : '';
  const approvalSince = approval && typeof approval.at === 'number' && approval.at > 0 ? approval.at : 0;
  /* 任务清单：todo/write 的 array<{content,status}> 是真实任务进度来源。 */
  const todos = activeSessionId ? state.todos.get(activeSessionId) : null;
  let todoTotal = 0;
  let todoDone = 0;
  let todoTitle = '';
  if (Array.isArray(todos) && todos.length > 0) {
    let inProgress = '';
    let pending = '';
    let last = '';
    for (const item of todos) {
      if (!item || typeof item.content !== 'string') continue;
      todoTotal += 1;
      if (item.status === 'completed') todoDone += 1;
      else if (item.status === 'in_progress') { if (inProgress.length === 0) inProgress = item.content; }
      else if (pending.length === 0) pending = item.content;
      last = item.content;
    }
    todoTitle = inProgress || pending || last || '';
  }
  const activeTool = activeSessionId ? state.tools.get(activeSessionId) : null;
  const toolName = activeTool && typeof activeTool.name === 'string' && activeTool.name.length > 0
    ? activeTool.name : (phase === 'waiting' ? approvalTool : '');
  const activeStepInfo = activeSessionId ? state.steps.get(activeSessionId) : null;
  const activeStep = activeStepInfo && typeof activeStepInfo.step === 'number' ? activeStepInfo.step : 0;
  let taskStartedAt = 0;
  if (phase === 'done') {
    taskStartedAt = typeof state.lastDone.startedAt === 'number' ? state.lastDone.startedAt : 0;
  } else if (activeSessionId) {
    taskStartedAt = state.startedAt.get(activeSessionId) || 0;
    if (taskStartedAt === 0 && phase === 'waiting') taskStartedAt = approvalSince;
  }
  const durationMs = phase === 'done' && typeof state.lastDone.durationMs === 'number'
    ? state.lastDone.durationMs : 0;
  /* 进度：有任务清单时用完成项占比；否则退回阶段进度（仅视觉阶段，不冒充精确百分比）。 */
  let progress = 0;
  if (phase === 'done') progress = 100;
  else if (todoTotal > 0) progress = Math.min(99, Math.round((todoDone * 100) / todoTotal));
  else if (phase === 'waiting') progress = 50;
  else if (phase === 'running') {
    if (toolName.length > 0) progress = 55;
    else if (activeStep > 0) progress = Math.min(85, 20 + activeStep * 15);
    else progress = 15;
  }
  /*
   * 2026-12-07 用户口径：**上面（标题）= 会话标题**，**下面（内容）= 任务状态**；
   * 没有任务时标题显示「空闲」、内容显示当前时间（HH:mm，随分钟更新）。
   */
  const clock = new Date(now);
  const hh = String(clock.getHours()).padStart(2, '0');
  const mm = String(clock.getMinutes()).padStart(2, '0');
  let title = '空闲';
  let content = `${hh}:${mm}`;
  if (phase === 'waiting') {
    title = shortText(activeTitle || '待授权', 12);
    content = running > 0 ? `待授权 · ${running} 个运行中` : '待授权';
  } else if (phase === 'running') {
    title = shortText(activeTitle || '任务进行中', 12);
    content = running > 1 ? `任务进行中 · ${running} 个会话` : '任务进行中';
  } else if (phase === 'done') {
    title = shortText(activeTitle || '任务完成', 12);
    content = state.lastDone.failed ? '任务失败' : '任务完成';
  }
  return {
    ok: true,
    enabled: enabled === true,
    state: phase,
    running,
    waiting,
    sessionId: state.lastDone.sessionId || '',
    activeSessionId,
    sessionTitle: clampText(activeTitle),
    title: clampText(title),
    content: clampText(content),
    runningSince,
    /* 实况窗富信息：任务清单 / 当前工具 / 待授权 / 步骤 / 进度 / 用时。 */
    taskStartedAt,
    step: activeStep,
    toolName: compactText(toolName, 80),
    todoTitle: compactText(todoTitle, 120),
    todoDone,
    todoTotal,
    approvalPending: waiting > 0,
    approvalTool: compactText(approvalTool, 80),
    approvalReason: compactText(approvalReason, 160),
    approvalSince,
    progress,
    durationMs,
    /* 完成帧是否失败（供壳层文案判定，避免用字符串“失败”猜）。 */
    failed: phase === 'done' ? state.lastDone.failed === true : false,
    updatedAt: now,
  };
}

/**
 * 注册 /dshm-floating/*。
 * @param ctx cordis 宿主上下文（需要 webServer 与 on('session/event')）
 * @param options { home: string, diag?: (line: string) => void }
 */
function registerFloatingBall(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const diag = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') {
    diag('悬浮球：ctx.webServer 不可用，跳过注册');
    return null;
  }

  const settingsFile = path.join(home || '.', 'floating-ball', 'settings.json');
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  const DEFAULT_COLORS = { bgColor: '#1769df', fgColor: '#ffffff' };
  const clampOpacity = (value) => (Number.isFinite(value) ? Math.min(100, Math.max(10, Math.round(value))) : 100);
  let settings = { enabled: false, ...DEFAULT_COLORS, opacity: 100, privacy: false, liveViewEnabled: false };
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    settings = {
      enabled: saved.enabled === true,
      bgColor: HEX_RE.test(saved.bgColor) ? saved.bgColor : DEFAULT_COLORS.bgColor,
      fgColor: HEX_RE.test(saved.fgColor) ? saved.fgColor : DEFAULT_COLORS.fgColor,
      opacity: clampOpacity(Number(saved.opacity)),
      privacy: saved.privacy === true,
      liveViewEnabled: saved.liveViewEnabled === true,
    };
  } catch { /* 首次运行：默认关闭、默认配色 */ }
  const saveSettings = () => {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile + '.tmp', JSON.stringify(settings), { mode: 0o600 });
    fs.renameSync(settingsFile + '.tmp', settingsFile);
  };

  const voice = typeof opts.holdSpeech === 'function' ? require('./dshm-device-voice.cjs').createDeviceVoice(ctx, opts) : null;
  // 普通悬浮球仍由 settings.enabled 控制。实时操控只在用户启动的本次进程内有效。
  let realtime = false;
  let nativeDeadline;
  function refreshRealtime() {
    // 置顶窗未成功显示或已消失时，不允许下次进入应用自动恢复常听。
    if (nativeDeadline) nativeDeadline.refresh();
    else {
      nativeDeadline = setTimeout(() => {
        exitRealtime();
        diag('实时操控：置顶窗未连接，已退出');
      }, 12000);
      nativeDeadline.unref?.();
    }
  }
  function exitRealtime() {
    realtime = false;
    opts.setExitRect?.(undefined);
    clearTimeout(nativeDeadline);
    nativeDeadline = undefined;
    voice?.reset();
  }
  let lastSnapshot = '', lastWrite = 0, nativeLinked = false;
  const state = {
    running: new Map(),
    startedAt: new Map(),
    approvals: new Map(),
    titles: new Map(),
    todos: new Map(),
    tools: new Map(),
    steps: new Map(),
    lastDone: { sessionId: '', at: 0, failed: false, startedAt: 0, durationMs: 0, title: '' },
  };

  /* 会话事件是唯一事实源：只做内存统计，不落盘、不涉及消息内容。 */
  try {
    ctx.on('session/event', (session, event) => {
      const sid = session?.header?.id || session?.id;
      if (!sid || !event) return;
      if (realtime) voice.event(sid, event.type, event.data || {});
      if (typeof session.id !== 'string') return;
      try {
        /* 标题可能只存在于会话日志（老会话在上一进程生成标题，Host 重启后不重放事件）。 */
        if (!state.titles.has(session.id)) {
          const direct = typeof session.title === 'string' && session.title.length > 0
            ? session.title
            : (session.header && typeof session.header.title === 'string' && session.header.title.length > 0
              ? session.header.title : '');
          if (direct.length > 0) state.titles.set(session.id, direct);
          else {
            const log = Array.isArray(session.log) ? session.log : [];
            for (let i = log.length - 1; i >= 0; i -= 1) {
              const e = log[i];
              if (e && e.type === 'session/title' && e.data && typeof e.data.title === 'string'
                && e.data.title.length > 0) {
                state.titles.set(session.id, e.data.title);
                break;
              }
            }
          }
        }
        if (event.type === 'session/title') {
          const title = event.data && event.data.title;
          if (typeof title === 'string' && title.length > 0) state.titles.set(session.id, title);
          return;
        }
        if (event.type === 'turn/start') {
          const turn = Number(event.data && event.data.turn) || 0;
          state.running.set(session.id, turn);
          if (!state.startedAt.has(session.id)) state.startedAt.set(session.id, Date.now());
          state.steps.set(session.id, { turn, step: 0 });
          state.tools.delete(session.id);
          state.todos.delete(session.id);
          return;
        }
        if (event.type === 'step/start' || event.type === 'step/end') {
          const turn = Number(event.data && event.data.turn) || 0;
          const step = Number(event.data && event.data.step) || 0;
          state.steps.set(session.id, { turn, step });
          return;
        }
        if (event.type === 'tool/call') {
          const data = event.data || {};
          const name = typeof data.name === 'string' && data.name.length > 0
            ? data.name : (typeof data.toolName === 'string' ? data.toolName : '');
          if (name.length > 0) {
            state.tools.set(session.id, {
              name,
              callId: typeof data.callId === 'string' ? data.callId : '',
              at: Date.now(),
            });
          }
          return;
        }
        if (event.type === 'tool/result') {
          const data = event.data || {};
          const callId = data.message && data.message.source && typeof data.message.source.callId === 'string'
            ? data.message.source.callId : (typeof data.callId === 'string' ? data.callId : '');
          const active = state.tools.get(session.id);
          if (!active) return;
          if (callId.length === 0 || !active.callId || active.callId === callId) state.tools.delete(session.id);
          return;
        }
        if (event.type === 'todo/write') {
          const raw = event.data && Array.isArray(event.data.todos) ? event.data.todos : [];
          const list = [];
          for (const item of raw.slice(0, 64)) {
            if (!item || typeof item.content !== 'string') continue;
            const content = compactText(item.content, 200);
            const status = typeof item.status === 'string' ? item.status : '';
            if (content.length > 0) list.push({ content, status });
          }
          state.todos.set(session.id, list);
          return;
        }
        if (event.type === 'turn/end') {
          const startedAt = state.startedAt.get(session.id) || 0;
          const endedAt = Date.now();
          const reason = event.data && event.data.reason;
          state.running.delete(session.id);
          state.startedAt.delete(session.id);
          state.steps.delete(session.id);
          state.tools.delete(session.id);
          state.todos.delete(session.id);
          for (const [approvalId, item] of [...state.approvals.entries()]) {
            if (item && item.sessionId === session.id) state.approvals.delete(approvalId);
          }
          state.lastDone = {
            sessionId: session.id,
            at: endedAt,
            failed: !!(reason && reason.kind === 'error'),
            startedAt,
            durationMs: startedAt > 0 ? Math.max(0, endedAt - startedAt) : 0,
            title: state.titles.get(session.id) || '',
          };
          return;
        }
        if (event.type === 'approval/asked') {
          const data = event.data || {};
          const id = data.id;
          if (id !== undefined && id !== null) {
            state.approvals.set(String(id), {
              sessionId: session.id,
              toolName: typeof data.toolName === 'string' ? data.toolName : '',
              reason: typeof data.reason === 'string' ? data.reason : '',
              at: Date.now(),
            });
          }
          return;
        }
        if (event.type === 'approval/decided') {
          const id = event.data && event.data.id;
          if (id !== undefined && id !== null) state.approvals.delete(String(id));
        }
      } catch (error) {
        diag('悬浮球：会话事件处理异常 ' + String(error && error.message ? error.message : error));
      }
    });
  } catch (error) {
    diag('悬浮球：订阅会话事件失败 ' + String(error && error.message ? error.message : error));
  }

  try {
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-floating/api/status',
      auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false }); return; }
        if (request.method !== 'GET') { sendJson(response, 405, { ok: false }); return; }
        const current = { ...snapshot(state, settings.enabled), bgColor: settings.bgColor, fgColor: settings.fgColor, opacity: settings.opacity, privacy: settings.privacy, liveViewEnabled: settings.liveViewEnabled };
        /* 供意图框架（小艺查任务状态）读取：宿主状态落一份到 HOME。 */
        try {
          const snapshotText = JSON.stringify(current);
          const signature = JSON.stringify({ ...current, updatedAt: 0 });
          if (signature !== lastSnapshot || current.updatedAt - lastWrite >= 3000) {
            fs.writeFileSync(path.join(home, 'task-status.json'), snapshotText);
            lastSnapshot = signature;
            lastWrite = current.updatedAt;
          }
        } catch { /* 落盘失败不影响接口 */ }
        // 录音会话标识仅回传给本机壳层，不能进入小艺状态文件或普通页面。
        if (voice) current.realtime = realtime;
        if (realtime && voice.authorized(request)) {
          refreshRealtime();
          if (!nativeLinked) diag('悬浮球：平板常听入口已接入');
          nativeLinked = true;
          Object.assign(current, voice.status());
          if (opts.takeBallMove?.()) current.moveAside = true;
        }
        sendJson(response, 200, current);
      },
    });
    if (voice) ctx.webServer.register({
      kind: 'exact', path: '/dshm-floating/api/realtime', auth: 'required',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request)) return sendJson(response, 403, { ok: false });
        if (request.method === 'POST') {
          if (request.headers.origin !== 'http://' + request.headers.host) return sendJson(response, 403, { ok: false });
          if (!String(request.headers['content-type']).startsWith('application/json')) return sendJson(response, 415, { ok: false });
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 512) return sendJson(response, 413, { ok: false });
          }
          let data;
          try { data = JSON.parse(body); } catch { return sendJson(response, 400, { ok: false }); }
          const box = data?.exitRect;
          if (box !== undefined && (!['left', 'top', 'right', 'bottom', 'vw', 'vh'].every(k => Number.isSafeInteger(box?.[k])) ||
              box.left < 0 || box.top < 0 || box.right <= box.left || box.bottom <= box.top ||
              box.right > box.vw || box.bottom > box.vh)) return sendJson(response, 400, { ok: false });
          if (box && data.enabled === undefined) {
            // 页面布局同步不能重新开启已经关闭的录音，也不能改绑聊天。
            if (realtime) opts.setExitRect?.(box);
            return sendJson(response, 200, { ok: true, available: true, enabled: realtime });
          }
          if (typeof data?.enabled !== 'boolean') return sendJson(response, 400, { ok: false });
          if (data.enabled) {
            if (typeof data.sessionId !== 'string' || !/^[\w-]{1,128}$/.test(data.sessionId)) {
              return sendJson(response, 400, { ok: false, error: '请先选中一个聊天' });
            }
            if (!voice.bind(data.sessionId, state.running.has(data.sessionId))) {
              return sendJson(response, 409, { ok: false, error: '请先退出其他聊天的MOSS伴随' });
            }
            if (box) opts.setExitRect?.(box);
            realtime = true;
            refreshRealtime();
          }
          else exitRealtime();
          diag('实时操控：' + (realtime ? '用户开启' : '用户退出'));
        } else if (request.method !== 'GET') return sendJson(response, 405, { ok: false });
        sendJson(response, 200, { ok: true, available: true, enabled: realtime });
      },
    });
    if (voice) ctx.webServer.register({
      kind: 'exact', path: '/dshm-floating/api/voice', auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request) || !voice.authorized(request) || !realtime) return sendJson(response, 403, { ok: false });
        if (request.method !== 'POST') return sendJson(response, 405, { ok: false });
        if (!String(request.headers['content-type']).startsWith('application/json')) return sendJson(response, 415, { ok: false });
        let body = '';
        request.setEncoding('utf8');
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 2048) return sendJson(response, 413, { ok: false });
        }
        let data;
        try { data = JSON.parse(body); } catch { return sendJson(response, 400, { ok: false }); }
        if (data?.action === 'exit') {
          exitRealtime();
          return sendJson(response, 200, { ok: true });
        }
        const ok = realtime && await voice.command(data);
        sendJson(response, ok ? 200 : 409, { ok });
      },
    });
    ctx.webServer.register({
      kind: 'exact',
      path: '/dshm-floating/api/settings',
      auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request)) { sendJson(response, 403, { ok: false }); return; }
        if (request.method === 'POST') {
          if (!String(request.headers['content-type'] || '').startsWith('application/json')) {
            sendJson(response, 415, { ok: false, error: 'content-type' }); return;
          }
          let body = '';
          for await (const chunk of request) {
            body += chunk.toString('utf8');
            if (Buffer.byteLength(body) > 1024) { sendJson(response, 413, { ok: false }); return; }
          }
          let parsed = null;
          try { parsed = JSON.parse(body || '{}'); } catch { parsed = null; }
          if (!parsed || typeof parsed !== 'object') {
            sendJson(response, 400, { ok: false, error: 'bad body' }); return;
          }
          const next = { ...settings };
          if (typeof parsed.enabled === 'boolean') next.enabled = parsed.enabled;
          if (typeof parsed.bgColor === 'string') {
            if (!HEX_RE.test(parsed.bgColor)) { sendJson(response, 400, { ok: false, error: 'bad bgColor' }); return; }
            next.bgColor = parsed.bgColor;
          }
          if (typeof parsed.fgColor === 'string') {
            if (!HEX_RE.test(parsed.fgColor)) { sendJson(response, 400, { ok: false, error: 'bad fgColor' }); return; }
            next.fgColor = parsed.fgColor;
          }
          if (typeof parsed.privacy === 'boolean') next.privacy = parsed.privacy;
          if (typeof parsed.liveViewEnabled === 'boolean') next.liveViewEnabled = parsed.liveViewEnabled;
          if (parsed.opacity !== undefined) {
            const opacity = Number(parsed.opacity);
            if (!Number.isFinite(opacity) || opacity < 0 || opacity > 100) { sendJson(response, 400, { ok: false, error: 'bad opacity' }); return; }
            next.opacity = clampOpacity(opacity);
          }
          const prior = settings;
          settings = next;
          try { saveSettings(); } catch (error) {
            settings = prior;
            sendJson(response, 500, { ok: false, error: String(error && error.message ? error.message : error) });
            return;
          }
          diag(`悬浮球：开关 ${settings.enabled ? 'on' : 'off'} 配色 ${settings.bgColor}/${settings.fgColor} 透明度 ${settings.opacity}%`);
        } else if (request.method !== 'GET') {
          sendJson(response, 405, { ok: false }); return;
        }
        sendJson(response, 200, { ok: true, enabled: settings.enabled, bgColor: settings.bgColor, fgColor: settings.fgColor, opacity: settings.opacity, privacy: settings.privacy, liveViewEnabled: settings.liveViewEnabled });
      },
    });
  } catch (error) {
    diag('悬浮球：路由注册失败 ' + String(error && error.message ? error.message : error));
    return null;
  }
  diag('悬浮球：状态服务已注册');
  return { settingsFile };
}

module.exports = { registerFloatingBall, snapshot };
