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
 * 实况窗（2026-12-11，issue #32）复用同一数据链：settings 多一个 liveViewEnabled
 * 开关（默认关），status 多一个 runningSince（最早运行任务的起点毫秒时间戳，
 * 供壳层 LiveViewService 的系统计时胶囊起算）。不新增路由、不新增数据通道。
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
 * @param {{running: Map<string, number>, approvals: Map<string, {sessionId: string}>, lastDone: {sessionId: string, at: number, failed: boolean}}} state
 * @param {boolean} enabled 面板开关
 */
function snapshot(state, enabled, now = Date.now()) {
  const running = state.running.size;
  /* 最早运行任务的起点（实况窗计时胶囊用）；没有运行任务时为 0。
   * startedAt 与 running 同生命周期：turn/start 记、turn/end 删。 */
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
  /* 活动会话标题：待授权优先，其次执行中，再次最近完成。 */
  const pick = (ids) => {
    for (const id of ids) {
      const title = state.titles.get(id);
      if (typeof title === 'string' && title.length > 0) return title;
    }
    return '';
  };
  let activeTitle = '';
  if (phase === 'waiting') activeTitle = pick([...waitingSessions]);
  else if (phase === 'running') activeTitle = pick([...state.running.keys()]);
  else if (phase === 'done') activeTitle = pick([state.lastDone.sessionId]);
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
    sessionTitle: clampText(activeTitle),
    title: clampText(title),
    content: clampText(content),
    runningSince,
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

  const state = {
    running: new Map(),
    startedAt: new Map(),
    approvals: new Map(),
    titles: new Map(),
    lastDone: { sessionId: '', at: 0, failed: false },
  };

  /* 会话事件是唯一事实源：只做内存统计，不落盘、不涉及消息内容。 */
  try {
    ctx.on('session/event', (session, event) => {
      if (!session || typeof session.id !== 'string' || event === null || typeof event !== 'object') return;
      try {
        if (typeof session.title === 'string' && session.title.length > 0) {
          state.titles.set(session.id, session.title);
        }
        if (event.type === 'session/title') {
          const title = event.data && event.data.title;
          if (typeof title === 'string' && title.length > 0) state.titles.set(session.id, title);
          return;
        }
        if (event.type === 'turn/start') {
          state.running.set(session.id, Number(event.data && event.data.turn) || 0);
          if (!state.startedAt.has(session.id)) state.startedAt.set(session.id, Date.now());
          return;
        }
        if (event.type === 'turn/end') {
          state.running.delete(session.id);
          state.startedAt.delete(session.id);
          const reason = event.data && event.data.reason;
          state.lastDone = {
            sessionId: session.id,
            at: Date.now(),
            failed: !!(reason && reason.kind === 'error'),
          };
          return;
        }
        if (event.type === 'approval/asked') {
          const id = event.data && event.data.id;
          if (id !== undefined && id !== null) {
            state.approvals.set(String(id), { sessionId: session.id });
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
        try { fs.writeFileSync(path.join(home, 'task-status.json'), JSON.stringify(current)); } catch { /* 落盘失败不影响接口 */ }
        sendJson(response, 200, current);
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
