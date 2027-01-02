'use strict';
/*
 * 远端主机工作区 / 会话概览（主界面映射数据源）。
 *
 * 把「本机 + 所有已配对远端主机」的工作区与会话整理成只读摘要，供主界面
 * 侧边栏把其它主机的工作区 / 会话映射到当前工作区列表里。这里只返回展示字段，
 * 不返回凭据、完整消息内容或投影值。
 */
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DEFAULT_TIMEOUT_MS = 6000;
const MAX_WORKSPACES = 40;
const MAX_SESSIONS = 120;
const MAX_TITLE = 160;
const MAX_PATH = 400;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(CONTROL_CHARS, '').trim();
  if (cleaned.length === 0) return '';
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

function messageOf(error) {
  if (error && typeof error.message === 'string' && error.message.length > 0) return cleanText(error.message, 200);
  return cleanText(String(error), 200);
}

function withTimeout(promise, ms, message) {
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message || '操作超时')), ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

function sessionTitleOf(summary) {
  if (!summary || typeof summary !== 'object') return '';
  const direct = cleanText(summary.title, MAX_TITLE);
  if (direct.length > 0) return direct;
  const containers = [
    summary.projectionValues,
    summary.projections && summary.projections.values,
    summary.projections,
  ];
  for (const container of containers) {
    if (!container || typeof container !== 'object') continue;
    const value = cleanText(container.title, MAX_TITLE);
    if (value.length > 0) return value;
  }
  return '';
}

function normalizeSession(summary) {
  if (!summary || typeof summary !== 'object') return null;
  const sessionId = typeof summary.sessionId === 'string'
    ? summary.sessionId
    : (typeof summary.id === 'string' ? summary.id : '');
  if (sessionId.length === 0 || sessionId.length > 256) return null;
  return {
    sessionId,
    title: sessionTitleOf(summary),
    updatedAt: Number.isFinite(Number(summary.updatedAt)) ? Number(summary.updatedAt) : 0,
    running: summary.running === true,
    blank: summary.blank === true,
  };
}

/**
 * 把工作区列表与会话摘要整理成侧边栏可渲染的结构。
 * 归档会话不进入映射列表；工作区未归组的会话单独放入 ungroupedSessions。
 */
function buildOverview(input) {
  const source = input && typeof input === 'object' ? input : {};
  const sessionMap = new Map();
  for (const raw of Array.isArray(source.sessions) ? source.sessions : []) {
    const session = normalizeSession(raw);
    if (session !== null && !sessionMap.has(session.sessionId)) sessionMap.set(session.sessionId, session);
  }
  const archived = new Set((Array.isArray(source.archivedSessionIds) ? source.archivedSessionIds : [])
    .map((id) => String(id)));
  const assigned = new Set();
  const workspaces = [];
  for (const raw of Array.isArray(source.workspaces) ? source.workspaces : []) {
    if (workspaces.length >= MAX_WORKSPACES) break;
    if (!raw || typeof raw !== 'object') continue;
    const workspaceId = cleanText(String(raw.workspaceId || raw.id || ''), 120);
    if (workspaceId.length === 0) continue;
    const pathText = cleanText(String(raw.path || ''), MAX_PATH);
    const rawIds = Array.isArray(raw.sessionIds) ? raw.sessionIds : [];
    const sessions = [];
    for (const value of rawIds) {
      const sessionId = String(value);
      if (archived.has(sessionId)) continue;
      assigned.add(sessionId);
      const session = sessionMap.get(sessionId);
      if (session !== undefined && sessions.length < MAX_SESSIONS) sessions.push(session);
    }
    const fallbackTitle = pathText.length > 0 ? path.basename(pathText) : '工作区';
    const title = cleanText(String(raw.title || ''), MAX_TITLE) || fallbackTitle || '工作区';
    workspaces.push({ workspaceId, title, path: pathText, sessions });
  }
  const ungroupedSessions = [];
  for (const session of sessionMap.values()) {
    if (assigned.has(session.sessionId) || archived.has(session.sessionId)) continue;
    if (ungroupedSessions.length >= MAX_SESSIONS) break;
    ungroupedSessions.push(session);
  }
  ungroupedSessions.sort((left, right) => right.updatedAt - left.updatedAt);
  return { workspaces, ungroupedSessions };
}

async function localOverview(ctx, timeoutMs) {
  let workspaces = [];
  let archivedSessionIds = [];
  try {
    const registry = ctx && typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : null;
    if (registry && typeof registry.list === 'function') {
      workspaces = registry.list().map((item) => {
        let pathText = typeof item.path === 'string' ? item.path : '';
        if (pathText.length === 0 && typeof item.defaultEnvironmentId === 'string' && item.defaultEnvironmentId.length > 0) {
          try {
            const environments = registry.environments;
            if (environments && typeof environments.mainDirectory === 'function') {
              const resolved = environments.mainDirectory(item.defaultEnvironmentId);
              if (typeof resolved === 'string') pathText = resolved;
            }
          } catch (_) { /* environment 不可用时保持空路径 */ }
        }
        return {
          workspaceId: item.id !== undefined ? item.id : item.workspaceId,
          path: pathText,
          title: item.title,
          sessionIds: item.sessionIds,
        };
      });
      if (Array.isArray(registry.archivedSessionIds)) archivedSessionIds = registry.archivedSessionIds;
    }
  } catch (error) { /* 本地工作区读取失败按空列表处理 */ }

  let sessions = [];
  try {
    const controller = ctx && typeof ctx.get === 'function' ? ctx.get('sessionController') : null;
    if (controller && typeof controller.list === 'function') {
      const limit = Math.max(1000, Math.min(timeoutMs || DEFAULT_TIMEOUT_MS, 4500));
      const result = await withTimeout(controller.list({}, AbortSignal.timeout(limit)), limit + 250, '本地会话列表超时');
      if (Array.isArray(result)) sessions = result;
      else if (result && Array.isArray(result.items)) sessions = result.items;
    }
  } catch (error) { /* 本地会话列表失败按空列表处理 */ }

  return buildOverview({ workspaces, sessions, archivedSessionIds });
}

async function readFirstStreamValue(openSource, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('stream timeout')), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  try {
    const source = await openSource(controller.signal);
    for await (const value of source) return value;
    throw new Error('远端流提前结束');
  } finally {
    clearTimeout(timer);
    try { controller.abort(); } catch (error) { /* 忽略 */ }
  }
}

function baselineOf(value) {
  if (value && typeof value === 'object' && value.type === 'baseline' && value.value && typeof value.value === 'object') {
    return value.value;
  }
  if (value && typeof value === 'object' && Array.isArray(value.items)) return value;
  return null;
}

async function remoteOverviewOss(connector, hostId, timeoutMs) {
  const limit = timeoutMs || DEFAULT_TIMEOUT_MS;
  const conn = await withTimeout(connector.ensureHostConnection(hostId), limit, '连接远端主机超时');
  const signal = AbortSignal.timeout(limit);
  const [sessionValue, baselineFrame] = await Promise.all([
    conn.gateway.call('session/list', { args: { _request: {} } }, signal),
    readFirstStreamValue((streamSignal) => conn.gateway.open('workspace/follow', { args: {} }, streamSignal), limit),
  ]);
  const sessions = Array.isArray(sessionValue && sessionValue.items) ? sessionValue.items : [];
  const baseline = baselineOf(baselineFrame) || {};
  return buildOverview({
    workspaces: Array.isArray(baseline.items) ? baseline.items : [],
    sessions,
    archivedSessionIds: baseline.archivedSessionIds,
  });
}

function normalizeWorkspaceBaseline(value) {
  const baseline = baselineOf(value) || {};
  return buildOverview({
    workspaces: Array.isArray(baseline.items) ? baseline.items : [],
    sessions: [],
    archivedSessionIds: baseline.archivedSessionIds,
  });
}

async function loadWsModule(coreDir, override) {
  if (typeof override === 'function') return override(coreDir);
  const wsIndex = path.join(coreDir || '', 'node_modules', 'ws', 'index.js');
  const mod = await import(pathToFileURL(wsIndex).href);
  const candidate = mod && mod.default ? mod.default : mod;
  const WS = (mod && mod.WebSocket) || (candidate && candidate.WebSocket) || (typeof candidate === 'function' ? candidate : null);
  if (typeof WS !== 'function') throw new Error('ws.WebSocket 不可用');
  return { WebSocket: WS };
}

function nativeHttpRpc(proxy, method, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    let target;
    try { target = new URL(proxy.origin); } catch (error) { reject(new Error('原生远端代理地址无效')); return; }
    const rpcId = 'overview-' + crypto.randomBytes(8).toString('hex');
    const body = Buffer.from(JSON.stringify({ type: 'client-request', rpcId, method, payload }), 'utf8');
    const request = http.request({
      hostname: target.hostname,
      port: Number(target.port),
      path: `/api/${method}`,
      method: 'POST',
      headers: {
        host: proxy.host,
        origin: proxy.origin,
        cookie: proxy.cookie,
        'content-type': 'application/json',
        'content-length': String(body.length),
        accept: 'application/json',
      },
    }, (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) {
          try { request.destroy(new Error('远端响应过大')); } catch (error) { /* 忽略 */ }
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const envelope = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!envelope || envelope.type !== 'server-response' || envelope.rpcId !== rpcId) {
            throw new Error('远端响应无效');
          }
          if (!envelope.result || envelope.result.ok !== true) {
            const remote = envelope.result && envelope.result.error;
            throw new Error(remote && remote.message ? remote.message : '远端请求失败');
          }
          resolve(envelope.result.value);
        } catch (error) { reject(error); }
      });
    });
    request.setTimeout(timeoutMs, () => {
      try { request.destroy(new Error('远端请求超时')); } catch (error) { /* 忽略 */ }
    });
    request.on('error', reject);
    request.end(body);
  });
}

function nativeWorkspaceBaseline(proxy, timeoutMs, coreDir, loadWs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let socket = null;
    let timer = null;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      try { if (socket !== null) socket.close(); } catch (closeError) { /* 忽略 */ }
      if (error) reject(error);
      else resolve(value);
    };
    Promise.resolve().then(async () => {
      const ws = await loadWsModule(coreDir, loadWs);
      if (settled) return;
      try {
        socket = new ws.WebSocket(`ws://${proxy.host}/api/remote.mux`, {
          headers: { Origin: proxy.origin, Cookie: proxy.cookie },
        });
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      timer = setTimeout(() => finish(new Error('远端工作区超时')), timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      socket.on('open', () => {
        try {
          socket.send(JSON.stringify({ type: 'open', streamId: 'overview-ws', endpoint: 'workspace/follow', payload: { args: {} } }));
        } catch (error) { finish(error); }
      });
      socket.on('message', (data) => {
        let frame;
        try {
          frame = JSON.parse(Buffer.isBuffer(data) ? data.toString('utf8') : String(data));
        } catch (error) { return; }
        if (!frame || frame.streamId !== 'overview-ws') return;
        if (frame.type === 'item') {
          const baseline = baselineOf(frame.value);
          if (baseline !== null) finish(null, baseline);
          return;
        }
        if (frame.type === 'error') {
          const remote = frame.error && typeof frame.error === 'object' ? frame.error : {};
          finish(new Error(remote.message ? String(remote.message) : '远端流错误'));
        } else if (frame.type === 'end') {
          finish(new Error('远端工作区流提前结束'));
        }
      });
      socket.on('error', (error) => finish(error instanceof Error ? error : new Error(String(error))));
      socket.on('close', () => {
        if (!settled) finish(new Error('远端连接已关闭'));
      });
    }).catch((error) => finish(error instanceof Error ? error : new Error(String(error))));
  });
}

async function remoteOverviewNative(nativeBridge, hostId, options) {
  const opts = options || {};
  const limit = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const proxy = await withTimeout(nativeBridge.ensureLocalProxy(hostId), limit, '连接原生远端超时');
  const [sessionValue, baseline] = await Promise.all([
    nativeHttpRpc(proxy, 'session/list', { args: { _request: {} } }, limit),
    nativeWorkspaceBaseline(proxy, limit, opts.coreDir || '', opts.loadWs),
  ]);
  const sessions = Array.isArray(sessionValue && sessionValue.items) ? sessionValue.items : [];
  return buildOverview({
    workspaces: Array.isArray(baseline.items) ? baseline.items : [],
    sessions,
    archivedSessionIds: baseline.archivedSessionIds,
  });
}

function createOverviewService(options) {
  const opts = options || {};
  const ctx = opts.ctx || null;
  const connector = opts.connector || null;
  const nativeBridge = opts.nativeBridge || null;
  const coreDir = typeof opts.coreDir === 'string' ? opts.coreDir : '';
  const loadWs = typeof opts.loadWs === 'function' ? opts.loadWs : undefined;
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const ttlMs = Number(opts.ttlMs) > 0 ? Number(opts.ttlMs) : 7000;
  const errorTtlMs = Number(opts.errorTtlMs) > 0 ? Number(opts.errorTtlMs) : 15000;
  const listHosts = typeof opts.listHosts === 'function' ? opts.listHosts : () => [];
  const hostStatus = typeof opts.hostStatus === 'function' ? opts.hostStatus : (host) => host.lastKnownStatus || 'unknown';
  const cache = new Map();
  const inflight = new Map();

  const cached = (key, loader, ttl) => {
    const entry = cache.get(key);
    const now = Date.now();
    if (entry && now - entry.at < (entry.ok ? ttl : errorTtlMs)) {
      return Promise.resolve(entry.data);
    }
    if (inflight.has(key)) return inflight.get(key);
    const promise = Promise.resolve().then(loader).then((data) => {
      cache.set(key, { at: Date.now(), ok: true, data });
      return data;
    }, (error) => {
      const data = { workspaces: [], ungroupedSessions: [], error: messageOf(error) };
      cache.set(key, { at: Date.now(), ok: false, data });
      return data;
    }).finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  };

  async function collect() {
    const localData = await cached('local', () => localOverview(ctx, Math.min(timeoutMs, 4500)), Math.min(ttlMs, 2500));
    const local = Object.assign({ id: 'local', provider: 'local', name: '本机', status: 'online' }, localData);
    const hosts = await Promise.all(listHosts().map(async (host) => {
      const status = host.status || (typeof opts.hostStatus === 'function' ? hostStatus(host) : hostStatus(host));
      const base = {
        id: host.id,
        provider: host.provider,
        name: host.name,
        status,
        workspaces: [],
        ungroupedSessions: [],
      };
      if (host.provider === 'oss') {
        if (status === 'reauth') return Object.assign(base, { error: '需要重新配对' });
        if (!connector) return Object.assign(base, { error: '远端连接未就绪' });
        const data = await cached('oss:' + host.id, () => remoteOverviewOss(connector, host.id, timeoutMs), ttlMs);
        const liveStatus = host.status || (typeof opts.hostStatus === 'function' ? opts.hostStatus(host) : status);
        return Object.assign(base, { status: liveStatus }, data);
      }
      if (host.provider === 'native') {
        if (status === 'reauth') return Object.assign(base, { error: '需要重新配对' });
        if (!nativeBridge) return Object.assign(base, { error: '原生远端提供方未就绪' });
        const data = await cached('native:' + host.id, () => remoteOverviewNative(nativeBridge, host.id, {
          timeoutMs, coreDir, loadWs,
        }), ttlMs);
        const liveStatus = host.status || (typeof opts.hostStatus === 'function' ? opts.hostStatus(host) : status);
        return Object.assign(base, { status: liveStatus }, data);
      }
      return Object.assign(base, { error: '不支持的远端主机类型' });
    }));
    return { local, hosts };
  }

  return {
    collect,
    invalidate() { cache.clear(); inflight.clear(); },
  };
}

module.exports = {
  buildOverview,
  localOverview,
  remoteOverviewOss,
  remoteOverviewNative,
  nativeHttpRpc,
  nativeWorkspaceBaseline,
  createOverviewService,
  sessionTitleOf,
  normalizeSession,
  normalizeWorkspaceBaseline,
};
