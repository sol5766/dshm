'use strict';
/*
 * 远端 DSH 主机同源代理（2026-12-19）。
 *
 * 路径：
 *   HTTP  POST /__dshm_remote/<hostId>/api/<endpoint>
 *   WS    GET  /__dshm_remote/<hostId>/api/remote.mux （Upgrade）
 *
 * 职责：
 *   1. 做本机 WebView 与远端 Host 之间的协议翻译：
 *        · HTTP：上游 client-request/server-response ↔ RemoteTypertGateway.call
 *        · WS：上游 remote.mux 帧 ↔ RemoteTypertGateway.open
 *   2. 仅允许已登记 hostId（不接受任意 URL/端口），远端失败绝不回退本机。
 *   3. 使用现有本机 WebView 鉴权边界（webServer auth=required）+ loopback/Origin 检查。
 *   4. 二进制结果（Uint8Array）按上游 rpc-host 同款 multipart 形态还原。
 */
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const hostRegistry = require('./dshm-host-registry.cjs');
const ossConnect = require('./dshm-oss-connect.cjs');

const PREFIX = '/__dshm_remote';
const MAX_HTTP_BODY = 8 * 1024 * 1024;
const MAX_ACTIVE_STREAMS = 32;
const ENDPOINT_SEGMENT = /^[A-Za-z0-9_$.-]+$/;

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sendJson(response, status, body) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function gatewayError(error) {
  if (isRecord(error) && typeof error.code === 'string' && typeof error.message === 'string') {
    return {
      code: error.code,
      message: error.message,
      details: isRecord(error.details) ? error.details : {},
    };
  }
  if (error && typeof error === 'object' && typeof error.code === 'string' && typeof error.message === 'string') {
    return {
      code: error.code,
      message: error.message,
      details: isRecord(error.details) ? error.details : {},
    };
  }
  return {
    code: 'HOST_UNAVAILABLE',
    message: error && error.message ? String(error.message) : String(error),
    details: {},
  };
}

function validEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > 256) return false;
  const segments = endpoint.split('/');
  if (segments.length === 0) return false;
  return segments.every((segment) =>
    segment.length > 0 && segment !== '.' && segment !== '..' && ENDPOINT_SEGMENT.test(segment));
}

/** 解析 /__dshm_remote/<hostId>/api/<endpoint>；失败返回 null。 */
function parseRemotePath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith(PREFIX + '/')) return null;
  const rest = pathname.slice(PREFIX.length + 1);
  if (rest.length === 0 || /[\\\u0000-\u001f\u007f]/.test(rest)) return null;
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const hostId = rest.slice(0, slash);
  if (!hostRegistry.HOST_ID_PATTERN.test(hostId)) return null;
  const after = rest.slice(slash + 1);
  if (!after.startsWith('api/')) return null;
  const endpoint = after.slice(4);
  if (!validEndpoint(endpoint)) return null;
  return { hostId, endpoint };
}

function localRequestAllowed(request) {
  if (!request || !request.headers) return false;
  const host = String(request.headers.host || '');
  if (!/^127\.0\.0\.1:\d+$/.test(host)) return false;
  const remote = request.socket && request.socket.remoteAddress ? String(request.socket.remoteAddress) : '';
  if (remote && !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(remote)) return false;
  const origin = request.headers.origin;
  if (origin !== undefined) {
    const allowed = `http://${host}`;
    // ArkTS 的 WebSocket 会在 header 原有 Origin 之外追加一条按 URL 推导的 Origin（常丢端口），
    // 线上可能呈现为逗号列表。与 webServer 的 allowOriginList 同口径：任一项同源即放行。
    const origins = String(origin).split(',').map((item) => item.trim()).filter((item) => item.length > 0);
    if (origins.length === 0 || !origins.some((item) => item === allowed)) return false;
  }
  return true;
}

function readRequestBody(request, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > limit) {
        const error = new Error('请求体过大');
        error.code = 'BODY_TOO_LARGE';
        reject(error);
        request.destroy();
        return;
      }
      chunks.push(buf);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
    request.on('aborted', () => reject(new Error('请求已取消')));
  });
}

/**
 * 把结果里的 Uint8Array 字段抽成上游 multipart 附件形态。
 * 上游 dsh-client-connection/rpc-host.ts 的 fullResponse 同款结构：
 *   metadata 字段 = { ...serverResponse, attachments: [{path, codec:'bytes', part}] }
 *   每个附件单独一个 form-data 字段（bytes-N），path 处原 value 置 null。
 */
function encodeBinaryEnvelope(rpcId, result) {
  const attachments = [];
  const walk = (value, at) => {
    if (value instanceof Uint8Array) {
      const part = `bytes-${attachments.length}`;
      attachments.push({ path: at.slice(), codec: 'bytes', part, bytes: Buffer.from(value) });
      return null;
    }
    if (Array.isArray(value)) {
      let changed = false;
      const next = value.map((item, index) => {
        const converted = walk(item, at.concat(index));
        if (converted !== item) changed = true;
        return converted;
      });
      return changed ? next : value;
    }
    if (isRecord(value) && Object.getPrototypeOf(value) !== null) {
      let changed = false;
      const next = {};
      for (const key of Object.keys(value)) {
        const converted = walk(value[key], at.concat(key));
        if (converted !== value[key]) changed = true;
        next[key] = converted;
      }
      return changed ? next : value;
    }
    return value;
  };
  if (!result || result.ok !== true || result.value === undefined) return { attachments: [], envelope: { type: 'server-response', rpcId, result } };
  const value = walk(result.value, ['value']);
  const envelope = {
    type: 'server-response',
    rpcId,
    result: { ok: true, value },
  };
  if (attachments.length > 0) {
    envelope.attachments = attachments.map(({ path: at, codec, part }) => ({ path: at, codec, part }));
  }
  return { attachments, envelope };
}

function writeServerResponse(response, rpcId, result) {
  if (response.destroyed || response.writableEnded) return;
  const { attachments, envelope } = encodeBinaryEnvelope(rpcId, result);
  if (attachments.length === 0) {
    sendJson(response, 200, envelope);
    return;
  }
  const boundary = '----dshm-host-' + crypto.randomBytes(12).toString('hex');
  const chunks = [];
  const pushField = (name, content, filename) => {
    chunks.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"`
      + (filename ? `; filename="${filename}"` : '') + '\r\n'
      + (filename ? 'Content-Type: application/octet-stream\r\n' : '')
      + '\r\n', 'utf8'));
    chunks.push(Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8'));
    chunks.push(Buffer.from('\r\n', 'utf8'));
  };
  pushField('metadata', JSON.stringify(envelope));
  for (const attachment of attachments) pushField(attachment.part, attachment.bytes, attachment.part);
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  const body = Buffer.concat(chunks);
  response.writeHead(200, {
    'content-type': `multipart/form-data; boundary=${boundary}`,
    'content-length': String(body.length),
    'cache-control': 'no-store',
  });
  response.end(body);
}

function nativeProxyFailure(response, rawBody, error) {
  let rpcId = '';
  try {
    const message = JSON.parse(rawBody);
    if (isRecord(message) && typeof message.rpcId === 'string') rpcId = message.rpcId;
  } catch (e) { /* 非 JSON：给普通错误 */ }
  if (rpcId.length > 0) {
    writeServerResponse(response, rpcId, { ok: false, error: gatewayError(error) });
    return;
  }
  sendJson(response, 502, { ok: false, error: 'host_unavailable', detail: error && error.message ? String(error.message) : '' });
}

/**
 * 原生 hostkit provider：主界面请求经每个隧道自带的 loopback HTTP 转发器原样透传，
 * 不做 OSS gateway 的协议翻译。tunnel 内部 cookie/session 由宿主进程持有。
 */
async function proxyNativeHttp({ hostId, endpoint, search, request, response, rawBody, nativeBridge }) {
  if (!nativeBridge || typeof nativeBridge.ensureLocalProxy !== 'function') {
    nativeProxyFailure(response, rawBody, { code: 'HOST_UNAVAILABLE', message: '原生远端提供方未就绪', details: {} });
    return;
  }
  let proxy;
  try {
    proxy = await nativeBridge.ensureLocalProxy(hostId);
  } catch (error) {
    nativeProxyFailure(response, rawBody, error);
    return;
  }
  let target;
  try { target = new URL(proxy.origin); } catch (e) {
    nativeProxyFailure(response, rawBody, { code: 'HOST_UNAVAILABLE', message: '原生远端代理地址无效', details: {} });
    return;
  }
  const remotePath = `/api/${endpoint}${search || ''}`;
  const body = Buffer.from(rawBody, 'utf8');
  const headers = {
    host: proxy.host,
    origin: proxy.origin,
    cookie: proxy.cookie,
    'content-type': String(request.headers['content-type'] || 'application/json'),
    'content-length': String(body.length),
    accept: String(request.headers.accept || '*/*'),
  };
  const upstream = http.request({
    hostname: target.hostname,
    port: Number(target.port),
    path: remotePath,
    method: 'POST',
    headers,
  }, (upstreamRes) => {
    const outHeaders = {};
    for (const [key, value] of Object.entries(upstreamRes.headers)) {
      const lower = key.toLowerCase();
      if (['set-cookie', 'connection', 'transfer-encoding', 'keep-alive', 'content-encoding', 'x-frame-options'].includes(lower)) continue;
      if (lower.startsWith('content-security-policy')) continue;
      outHeaders[key] = value;
    }
    response.writeHead(upstreamRes.statusCode || 502, outHeaders);
    upstreamRes.on('data', (chunk) => {
      if (response.destroyed || response.writableEnded) return;
      try { response.write(chunk); } catch (e) { /* 客户端已断开 */ }
    });
    upstreamRes.on('end', () => {
      if (!response.writableEnded) { try { response.end(); } catch (e) { /* 忽略 */ } }
    });
    upstreamRes.on('error', () => {
      if (!response.writableEnded) { try { response.destroy(); } catch (e) { /* 忽略 */ } }
    });
  });
  upstream.on('error', (error) => {
    if (!response.headersSent) nativeProxyFailure(response, rawBody, error);
    else { try { response.destroy(); } catch (e) { /* 忽略 */ } }
  });
  response.once('close', () => { if (!response.writableEnded) { try { upstream.destroy(); } catch (e) { /* 忽略 */ } } });
  upstream.end(body);
}

function createHttpHandler({ registry, connector, nativeBridge }) {
  return async (request, response) => {
    if (request.method !== 'POST' && request.method !== 'GET') {
      sendJson(response, 405, { ok: false, error: 'method' });
      return;
    }
    if (!localRequestAllowed(request)) {
      sendJson(response, 403, { ok: false, error: 'forbidden' });
      return;
    }
    let url;
    try { url = new URL(request.url || '/', 'http://127.0.0.1'); } catch (e) {
      sendJson(response, 400, { ok: false, error: 'bad_request' });
      return;
    }
    const parsed = parseRemotePath(url.pathname);
    if (parsed === null) {
      sendJson(response, 404, { ok: false, error: 'not_found' });
      return;
    }
    if (!registry.has(parsed.hostId)) {
      sendJson(response, 404, { ok: false, error: 'host_not_found' });
      return;
    }
    if (request.method !== 'POST') {
      response.setHeader('allow', 'POST');
      sendJson(response, 405, { ok: false, error: 'method' });
      return;
    }
    const mediaType = String(request.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
      sendJson(response, 415, { ok: false, error: 'content-type' });
      return;
    }
    let raw;
    try {
      raw = await readRequestBody(request, MAX_HTTP_BODY);
    } catch (error) {
      const status = error && error.code === 'BODY_TOO_LARGE' ? 413 : 400;
      sendJson(response, status, { ok: false, error: error && error.message ? error.message : 'bad_request' });
      return;
    }
    const host = registry.get(parsed.hostId);
    if (host && host.provider === 'native') {
      await proxyNativeHttp({
        hostId: parsed.hostId,
        endpoint: parsed.endpoint,
        search: url.search,
        request,
        response,
        rawBody: raw,
        nativeBridge,
      });
      return;
    }
    let message;
    try { message = JSON.parse(raw); } catch (e) {
      sendJson(response, 400, { ok: false, error: 'bad_json' });
      return;
    }
    if (!isRecord(message) || message.type !== 'client-request'
      || typeof message.rpcId !== 'string' || typeof message.method !== 'string') {
      sendJson(response, 400, { ok: false, error: 'bad_request' });
      return;
    }
    if (message.method !== parsed.endpoint) {
      sendJson(response, 400, { ok: false, error: 'endpoint_mismatch' });
      return;
    }
    if (!validEndpoint(message.method)) {
      sendJson(response, 400, { ok: false, error: 'invalid_endpoint' });
      return;
    }
    const controller = new AbortController();
    const onClose = () => { if (!response.writableEnded) controller.abort('client-closed'); };
    response.once('close', onClose);
    try {
      const conn = await connector.ensureHostConnection(parsed.hostId);
      if (controller.signal.aborted) return;
      const value = await conn.gateway.call(message.method, message.payload, controller.signal);
      writeServerResponse(response, message.rpcId, { ok: true, value });
    } catch (error) {
      if (!controller.signal.aborted || !response.destroyed) {
        writeServerResponse(response, message.rpcId, { ok: false, error: gatewayError(error) });
      }
    } finally {
      response.off('close', onClose);
    }
  };
}

function sendMuxFrame(send, frame) {
  try {
    const text = JSON.stringify(frame);
    send(text);
  } catch (e) { /* socket 已关时发送失败忽略 */ }
}

/**
 * 单条 WebSocket 的逻辑流复用器（上游 dsh-api-gateway remote.mux 协议）。
 * 纯状态机，socket 由外部注入 send；便于离线门禁直接用假 send 测试。
 */
function createMuxSession({ hostId, connector, send, log }) {
  const streams = new Map();
  let closed = false;

  const emitError = (streamId, error) => {
    sendMuxFrame(send, { type: 'error', streamId, error: gatewayError(error) });
  };

  const openStream = (streamId, endpoint, payload) => {
    if (closed) return;
    if (streams.has(streamId)) {
      emitError(streamId, { code: 'REQUEST_CONFLICT', message: 'stream already open', details: {} });
      return;
    }
    if (streams.size >= MAX_ACTIVE_STREAMS) {
      emitError(streamId, { code: 'RATE_LIMITED', message: 'too many streams', details: {} });
      return;
    }
    if (!validEndpoint(endpoint)) {
      emitError(streamId, { code: 'INVALID_MESSAGE', message: 'invalid stream endpoint', details: {} });
      return;
    }
    const controller = new AbortController();
    streams.set(streamId, { controller });
    void (async () => {
      try {
        const conn = await connector.ensureHostConnection(hostId);
        if (controller.signal.aborted || closed) return;
        const source = await conn.gateway.open(endpoint, payload, controller.signal);
        for await (const value of source) {
          if (controller.signal.aborted || closed) break;
          if (value === undefined) sendMuxFrame(send, { type: 'item', streamId });
          else sendMuxFrame(send, { type: 'item', streamId, value });
        }
        if (!controller.signal.aborted && !closed) sendMuxFrame(send, { type: 'end', streamId });
      } catch (error) {
        if (!controller.signal.aborted && !closed) emitError(streamId, error);
      } finally {
        const active = streams.get(streamId);
        if (active && active.controller === controller) streams.delete(streamId);
      }
    })();
  };

  const handleText = (text) => {
    if (closed) return;
    let frame;
    try { frame = JSON.parse(String(text)); } catch (e) {
      if (typeof log === 'function') log('remote mux: invalid JSON frame');
      return;
    }
    if (!isRecord(frame) || typeof frame.streamId !== 'string' || frame.streamId.length === 0) return;
    if (frame.type === 'open') {
      if (typeof frame.endpoint !== 'string' || frame.endpoint.length === 0 || !Object.prototype.hasOwnProperty.call(frame, 'payload')) {
        emitError(frame.streamId, { code: 'INVALID_MESSAGE', message: 'invalid open frame', details: {} });
        return;
      }
      openStream(frame.streamId, frame.endpoint, frame.payload);
      return;
    }
    const active = streams.get(frame.streamId);
    if (frame.type === 'cancel') {
      if (active) {
        streams.delete(frame.streamId);
        active.controller.abort('client-cancel');
      }
      return;
    }
    if (frame.type === 'item') {
      /* 当前 OSS 受控端 openWireStream 仅支持下行流；代码级上行（如终端输入）另立后续阶段。 */
      if (active && !active.uplinkRejected) {
        active.uplinkRejected = true;
        sendMuxFrame(send, {
          type: 'error',
          streamId: frame.streamId,
          error: { code: 'FEATURE_NOT_SUPPORTED', message: '远端流暂不支持客户端上行帧', details: {} },
        });
        active.controller.abort('uplink-unsupported');
        streams.delete(frame.streamId);
      }
      return;
    }
    if (frame.type === 'end') return;
  };

  const close = () => {
    if (closed) return;
    closed = true;
    for (const active of streams.values()) {
      try { active.controller.abort('socket-closed'); } catch (e) { /* 忽略 */ }
    }
    streams.clear();
  };

  return { handleText, close, activeCount: () => streams.size };
}

let wsModulePromise = null;
function loadWsModule(coreDir) {
  if (wsModulePromise !== null) return wsModulePromise;
  const wsIndex = path.join(coreDir || '', 'node_modules', 'ws', 'index.js');
  wsModulePromise = import(pathToFileURL(wsIndex).href).then((mod) => {
    const candidate = mod && mod.default ? mod.default : mod;
    const WebSocketServer = (candidate && candidate.WebSocketServer) || (mod && mod.WebSocketServer);
    if (typeof WebSocketServer !== 'function') throw new Error('ws.WebSocketServer 不可用');
    return { WebSocketServer, WebSocket: (candidate && candidate.WebSocket) || (candidate && typeof candidate === 'function' ? candidate : null) };
  }).catch((error) => {
    wsModulePromise = null;
    throw error;
  });
  return wsModulePromise;
}

function registerHostProxy(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' ? opts.home : '';
  const coreDir = typeof opts.coreDir === 'string' ? opts.coreDir : '';
  const log = typeof opts.diag === 'function' ? opts.diag : () => {};
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return null;
  const registry = hostRegistry.getRegistry(home);
  const connector = ossConnect.getOssConnector(home, { coreDir });
  const nativeBridge = opts.nativeBridge || null;

  const disposers = [];
  const upgradeRoutes = new Map();
  const socketsByHost = new Map();
  let sharedWss = null;
  let closed = false;

  const ensureWss = async () => {
    if (sharedWss !== null) return sharedWss;
    const ws = await loadWsModule(coreDir);
    sharedWss = new ws.WebSocketServer({ noServer: true, perMessageDeflate: false });
    return sharedWss;
  };

  const forwardNativeWebSocket = async (hostId, hostWs, nativeBridgeRef) => {
    let proxy;
    let wsModule;
    try {
      if (!nativeBridgeRef || typeof nativeBridgeRef.ensureLocalProxy !== 'function') {
        throw Object.assign(new Error('原生远端提供方未就绪'), { code: 'HOST_UNAVAILABLE' });
      }
      proxy = await nativeBridgeRef.ensureLocalProxy(hostId);
      wsModule = await loadWsModule(coreDir);
    } catch (error) {
      try { hostWs.close(1011, error && error.code === 'HOST_REAUTH' ? 'HOST_REAUTH' : 'HOST_UNAVAILABLE'); } catch (e) { /* 忽略 */ }
      return;
    }
    const NativeWebSocket = wsModule.WebSocket;
    if (typeof NativeWebSocket !== 'function') {
      try { hostWs.close(1011, 'WS_UNAVAILABLE'); } catch (e) { /* 忽略 */ }
      return;
    }
    let upstream;
    try {
      upstream = new NativeWebSocket(`ws://${proxy.host}/api/remote.mux`, {
        headers: { Origin: proxy.origin, Cookie: proxy.cookie },
      });
    } catch (error) {
      try { hostWs.close(1011, 'HOST_UNAVAILABLE'); } catch (e) { /* 忽略 */ }
      return;
    }
    const pending = [];
    let closed = false;
    const closeBrowser = (code, reason) => { try { if (hostWs.readyState === 1 || hostWs.readyState === 0) hostWs.close(code, reason || ''); } catch (e) { /* 忽略 */ } };
    const closeUpstream = (code, reason) => { try { upstream.close(code, reason || ''); } catch (e) { /* 忽略 */ } };
    hostWs.on('message', (data, isBinary) => {
      if (closed) return;
      if (upstream.readyState === NativeWebSocket.OPEN) {
        try { upstream.send(data, { binary: isBinary }); } catch (e) { closed = true; closeBrowser(1011, 'HOST_UNAVAILABLE'); }
      } else if (upstream.readyState === NativeWebSocket.CONNECTING) {
        pending.push([data, isBinary]);
        if (pending.length > 512) { closed = true; closeUpstream(1000, 'overflow'); closeBrowser(1011, 'overflow'); }
      }
    });
    upstream.on('open', () => {
      for (const [data, isBinary] of pending.splice(0)) {
        try { upstream.send(data, { binary: isBinary }); } catch (e) { break; }
      }
    });
    upstream.on('message', (data, isBinary) => {
      if (closed || hostWs.readyState !== 1) return;
      try { hostWs.send(data, { binary: isBinary }); } catch (e) { /* 忽略 */ }
    });
    upstream.on('error', () => {
      if (closed) return;
      closed = true;
      closeBrowser(1011, 'HOST_UNAVAILABLE');
    });
    upstream.on('close', () => {
      if (closed) return;
      closed = true;
      closeBrowser(1000, '');
    });
    hostWs.on('close', () => {
      if (closed) return;
      closed = true;
      closeUpstream(1000, '');
    });
    hostWs.on('error', () => {
      if (closed) return;
      closed = true;
      closeUpstream(1000, '');
    });
  };

  const handleUpgrade = async (hostId, request, socket, head) => {
    if (!localRequestAllowed(request)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    if (!registry.has(hostId)) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    let wss;
    try { wss = await ensureWss(); } catch (error) {
      log('远端主机代理：ws 模块不可用 ' + String(error && error.message ? error.message : error));
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    if (closed || socket.destroyed) { try { socket.destroy(); } catch (e) { /* 忽略 */ } return; }
    wss.handleUpgrade(request, socket, head, (ws) => {
      if (closed) { try { ws.close(1001, 'proxy closed'); } catch (e) { /* 忽略 */ } return; }
      let sockets = socketsByHost.get(hostId);
      if (!sockets) { sockets = new Set(); socketsByHost.set(hostId, sockets); }
      sockets.add(ws);
      const host = registry.get(hostId);
      if (host && host.provider === 'native') {
        void forwardNativeWebSocket(hostId, ws, nativeBridge);
        ws.on('close', () => {
          const set = socketsByHost.get(hostId);
          if (set) { set.delete(ws); if (set.size === 0) socketsByHost.delete(hostId); }
        });
        return;
      }
      const mux = createMuxSession({
        hostId,
        connector,
        send: (text) => { if (ws.readyState === 1) ws.send(text); },
        log,
      });
      ws.on('message', (data) => { mux.handleText(Buffer.isBuffer(data) ? data.toString('utf8') : String(data)); });
      ws.on('close', () => {
        mux.close();
        const set = socketsByHost.get(hostId);
        if (set) { set.delete(ws); if (set.size === 0) socketsByHost.delete(hostId); }
      });
      ws.on('error', () => { mux.close(); });
    });
  };

  const syncUpgradeRoutes = () => {
    if (closed || typeof ctx.webServer.registerUpgrade !== 'function') return;
    for (const host of registry.list()) {
      if (upgradeRoutes.has(host.id)) continue;
      const routePath = `${PREFIX}/${host.id}/api/remote.mux`;
      try {
        const dispose = ctx.webServer.registerUpgrade({
          path: routePath,
          auth: 'required',
          handler: (request, socket, head) => {
            void handleUpgrade(host.id, request, socket, head).catch((error) => {
              log('远端主机 WS 代理异常：' + String(error && error.message ? error.message : error));
              try { socket.destroy(); } catch (e) { /* 忽略 */ }
            });
          },
        });
        upgradeRoutes.set(host.id, dispose);
      } catch (error) {
        log(`远端主机 WS 路由注册失败(${host.id})：${String(error && error.message ? error.message : error)}`);
      }
    }
    for (const [hostId, dispose] of [...upgradeRoutes]) {
      if (registry.has(hostId)) continue;
      try { dispose(); } catch (e) { /* 忽略 */ }
      upgradeRoutes.delete(hostId);
      const sockets = socketsByHost.get(hostId);
      if (sockets) {
        for (const ws of sockets) {
          try { ws.close(1000, 'host removed'); } catch (e) { /* 忽略 */ }
        }
        socketsByHost.delete(hostId);
      }
    }
  };

  disposers.push(ctx.webServer.register({
    kind: 'prefix',
    path: PREFIX,
    auth: 'required',
    handler: createHttpHandler({ registry, connector, nativeBridge }),
  }));
  syncUpgradeRoutes();
  const stopRegistryListener = registry.onChange(syncUpgradeRoutes);

  return {
    connector,
    close() {
      if (closed) return;
      closed = true;
      try { stopRegistryListener(); } catch (e) { /* 忽略 */ }
      for (const dispose of disposers.splice(0)) {
        try { dispose(); } catch (e) { /* 忽略 */ }
      }
      for (const dispose of upgradeRoutes.values()) {
        try { dispose(); } catch (e) { /* 忽略 */ }
      }
      upgradeRoutes.clear();
      for (const sockets of socketsByHost.values()) {
        for (const ws of sockets) {
          try { ws.close(1001, 'proxy closed'); } catch (e) { /* 忽略 */ }
        }
      }
      socketsByHost.clear();
      if (sharedWss !== null) {
        try { sharedWss.close(); } catch (e) { /* 忽略 */ }
        sharedWss = null;
      }
    },
  };
}

module.exports = {
  registerHostProxy,
  PREFIX,
  parseRemotePath,
  validEndpoint,
  gatewayError,
  createMuxSession,
  createHttpHandler,
  encodeBinaryEnvelope,
  localRequestAllowed,
};
