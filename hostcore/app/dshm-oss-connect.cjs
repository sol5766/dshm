'use strict';
/*
 * 开源方案 S3 · 远程会话连接（自研客户端装配 + 多主机连接池）。
 *
 * 装配链（全部使用上游 MIT 包 @dsh-remote/*，端侧 forceRelay，无 WebRTC）：
 *   AdaptiveTransport(control WS) → NoiseSecureTransport(Noise IK) → RemoteClientCore
 *   → RemoteTypertGateway（主界面代理：白名单内 RPC/stream）
 *   → HarnessAlphaClient（旧面板最小会话 API）
 *
 * 凭据来源：
 *   · 旧版单主机文件：oss-credentials.json(client) + oss-pair-state.json(client.host)
 *   · 多主机文件（2026-12-19）：device-control/oss-hosts/<hostId>.json（见 dshm-oss-host-store.cjs）
 * 凭据只在本机沙箱，接口只对本机回环开放。
 */
const fs = require('node:fs');
const path = require('node:path');
const { syncPluginState } = require('./dshm-oss-plugin-bridge.cjs');
const hostStore = require('./dshm-oss-host-store.cjs');
const { getRegistry } = require('./dshm-host-registry.cjs');

function loadModules(dir) {
  const base = path.join(CORE_MODULES, '@dsh-remote');
  const imp = (name) => import('file://' + path.join(base, name, 'dist', 'index.js'));
  return Promise.all([imp('webrtc'), imp('client-core'), import('file://' + path.join(__dirname, 'oss-secure-transport.mjs'))])
    .then(([webrtc, clientCore, secureMod]) => ({ webrtc, clientCore, NoiseSecureTransport: secureMod.NoiseSecureTransport }));
}

let CORE_MODULES = path.join(__dirname, '..', '..', 'node_modules');
function setCoreModules(dir) {
  if (typeof dir === 'string' && dir.length > 0) {
    CORE_MODULES = path.join(dir, 'node_modules');
    process.env.DSHM_CORE_DIR = dir;
  }
}
/* 端侧 JIT 模式（PC/平板）下 Node 24 暴露内建 undici 的全局 WebSocket，但该实现真机
 * 疑似不达（host 侧「hello 应答超时」排障，2026-12-10）；手机端（jitless，无全局
 * WebSocket）走核心树 ws 实测可用。统一优先 ws 包，全局实现仅作回落。 */
let wsSourceCache = null;
async function ensureWebSocket() {
  if (wsSourceCache !== null) return wsSourceCache;
  try {
    const wsMod = await import('file://' + path.join(CORE_MODULES, 'ws', 'index.js'));
    const WS = (wsMod && (wsMod.WebSocket || wsMod.default)) || undefined;
    if (typeof WS === 'function') {
      globalThis.WebSocket = WS;
      wsSourceCache = 'ws';
      return 'ws';
    }
  } catch (e) { /* 回落全局实现 */ }
  if (typeof globalThis.WebSocket === 'function') {
    wsSourceCache = 'global';
    return 'global';
  }
  wsSourceCache = 'missing';
  return 'missing';
}

function websocketUrl(origin) {
  return origin.replace(/^http/, 'ws') + '/ws/v1/connect';
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

function normalizeSession(entry) {
  if (entry === null || typeof entry !== 'object') return { id: '', title: '' };
  const id = String(entry.sessionId || entry.id || '');
  const title = String(entry.title || entry.name || id);
  return {
    id,
    title,
    updatedAt: Number(entry.updatedAt || entry.updated_at || 0) || 0,
    working: entry.working === true,
  };
}

function codedError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/** 低频诊断：只写主机 ID / 事件，不写令牌或凭据。 */
function hostDiag(line) {
  try {
    if (typeof globalThis.__DSHM_HOST_DIAG__ === 'function') globalThis.__DSHM_HOST_DIAG__(line);
  } catch (e) { /* 忽略 */ }
}

function normalizeConnectionError(error) {
  if (error && typeof error.code === 'string' && error.code.length > 0) return error;
  const message = error && error.message ? String(error.message) : String(error);
  if (/尚未完成扫码配对|远端主机不存在|缺少远端主机凭据|缺少对方 Host 信息|设备身份缺失|缺少远端设备凭据|凭据已过期|重新扫码配对|重新配对/.test(message)) {
    const next = codedError(message, message.includes('不存在') ? 'HOST_NOT_FOUND' : 'HOST_REAUTH');
    next.cause = error;
    return next;
  }
  return error;
}

/** 判断连接失败是否属于访问令牌失效（需要先刷新设备凭据再重试）。 */
function isTokenAuthFailure(error) {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (['AUTH_INVALID', 'TOKEN_EXPIRED', 'TOKEN_REVOKED', 'DEVICE_REVOKED'].includes(code)) return true;
  const message = error.message ? String(error.message) : String(error);
  return /invalid access token|token (?:expired|invalid|revoked)|AUTH_INVALID|TOKEN_EXPIRED|WebSocket\s*4002/i.test(message);
}

/** 建一个独立 OSS 连接管理器（每 home 单例，见 getOssConnector）。 */
function createOssConnector(home, options) {
  const opts = options || {};
  if (typeof opts.coreDir === 'string' && opts.coreDir.length > 0) setCoreModules(opts.coreDir);
  const controlDir = path.join(home, 'device-control');
  const identityFile = path.join(controlDir, 'oss-identity.json');
  const registry = getRegistry(home);
  /* 首次启动把旧单主机文件迁进多主机注册表（幂等，失败不阻塞旧链路）。 */
  try { hostStore.migrateLegacy(home, registry); } catch (e) { /* 旧文件不可读时忽略 */ }

  /** hostId → 已建立连接 */
  const connections = new Map();
  /** hostId → 正在建立连接的 Promise（并发去重） */
  const connecting = new Map();

  const resolveBinding = (hostId) => {
    if (typeof hostId === 'string' && hostId.length > 0) {
      if (!registry.has(hostId)) throw codedError('远端主机不存在或已移除', 'HOST_NOT_FOUND');
      const binding = hostStore.refreshHostBindingFromSources(home, hostId);
      if (binding === null) throw codedError('远端主机凭据缺失，请重新配对', 'HOST_REAUTH');
      return binding;
    }
    const legacy = hostStore.legacyBinding(home);
    if (legacy !== null) {
      const stored = hostStore.refreshHostBindingFromSources(home, legacy.hostId);
      if (stored !== null) return stored;
      return legacy;
    }
    for (const host of registry.list()) {
      const binding = hostStore.refreshHostBindingFromSources(home, host.id);
      if (binding !== null) return binding;
    }
    throw codedError('尚未完成扫码配对，请先在「远程其他设备」扫码配对', 'HOST_REAUTH');
  };

  const legacyHostId = () => {
    try { hostStore.migrateLegacy(home, registry); } catch (e) { /* 忽略 */ }
    const legacy = hostStore.legacyBinding(home);
    if (legacy !== null) return legacy.hostId;
    for (const host of registry.list()) {
      if (hostStore.readHostBinding(home, host.id) !== null) return host.id;
    }
    return '';
  };

  const buildConnection = async (binding) => {
    /* 每主机绑定可能携带自己的客户端身份（从官方 Remote 插件存储迁移时），
     * 否则使用共享 oss-identity.json。 */
    const bindingIdentity = binding && binding.identity
      && typeof binding.identity.privateDer === 'string' && typeof binding.identity.publicKey === 'string'
      ? binding.identity : null;
    const identity = bindingIdentity !== null ? bindingIdentity : readJson(identityFile);
    if (!identity || typeof identity.privateDer !== 'string' || typeof identity.publicKey !== 'string') {
      throw codedError('设备身份缺失，请重新配对', 'HOST_REAUTH');
    }
    const credentials = binding.credentials;
    if (!credentials || !credentials.tokens || typeof credentials.tokens.accessToken !== 'string') {
      throw codedError('缺少远端设备凭据，请重新扫码配对', 'HOST_REAUTH');
    }
    if (!binding.host || !binding.host.deviceId || !binding.host.identityKey) {
      throw codedError('缺少对方 Host 信息，请重新扫码配对', 'HOST_REAUTH');
    }
    const origin = binding.origin;
    const rawPrivate = Buffer.from(identity.privateDer, 'base64url').subarray(-32).toString('base64url');
    await ensureWebSocket();
    const { webrtc, clientCore, NoiseSecureTransport } = await loadModules(__dirname);

    let tokens = credentials.tokens;
    let accessToken = tokens.accessToken;
    const refreshAccessToken = async () => {
      if (!tokens || !tokens.refreshToken) throw codedError('设备凭据已过期，请重新扫码配对', 'HOST_REAUTH');
      const deviceId = credentials.device && typeof credentials.device.deviceId === 'string'
        ? credentials.device.deviceId : (identity.deviceId || '');
      hostDiag(`OSS 主机 ${binding.hostId}：尝试刷新设备凭据`);
      const response = await fetch(origin + '/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId, refreshToken: tokens.refreshToken }),
        signal: AbortSignal.timeout(20000),
      });
      const json = await response.json().catch(() => null);
      if (response.status !== 200 || !json || typeof json.accessToken !== 'string') {
        hostDiag(`OSS 主机 ${binding.hostId}：刷新设备凭据失败（HTTP ${response.status}）`);
        throw codedError('刷新设备凭据失败，请重新扫码配对', 'HOST_REAUTH');
      }
      hostDiag(`OSS 主机 ${binding.hostId}：设备凭据已刷新`);
      accessToken = json.accessToken;
      tokens = json;
      credentials.tokens = json;
      /* 刷新后的 token 写回该主机自己的凭据文件；旧单主机视图若也是这台才同步。 */
      try {
        const stored = hostStore.readHostBinding(home, binding.hostId);
        if (stored !== null) {
          stored.credentials = credentials;
          hostStore.writeHostBinding(home, stored);
        } else {
          hostStore.writeHostBinding(home, binding);
        }
      } catch (e) { /* 写回失败时内存仍可用 */ }
      try { hostStore.syncLegacyCredentialsIfMatch(home, binding); } catch (e) { /* 忽略 */ }
      try { hostStore.syncOfficialPluginCredentials(home, binding); } catch (e) { /* 忽略 */ }
      return accessToken;
    };

    const clientDeviceId = credentials.device && typeof credentials.device.deviceId === 'string'
      ? credentials.device.deviceId : (identity.deviceId || '');
    const tokenExpiringSoon = () => {
      const expiresAt = Number(tokens && tokens.accessTokenExpiresAt);
      return Number.isFinite(expiresAt) && expiresAt > 0 && expiresAt <= Date.now() + 60000;
    };
    let transport = null;
    let secure = null;
    let core = null;
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt === 0 && tokenExpiringSoon() && tokens && tokens.refreshToken) {
        hostDiag(`OSS 主机 ${binding.hostId}：accessToken 已过期，连接前刷新`);
        await refreshAccessToken();
      }
      transport = new webrtc.AdaptiveTransport(websocketUrl(origin), {
        role: 'client',
        deviceId: clientDeviceId,
        accessToken,
        refreshAccessToken,
        targetDeviceId: binding.host.deviceId,
        forceRelay: true,
        preferredTransports: ['relay'],
        handshakeTimeoutMs: 20000,
      });
      secure = new NoiseSecureTransport(transport, {
        deviceId: clientDeviceId,
        privateKey: rawPrivate,
        publicKey: identity.publicKey,
      }, {
        deviceId: binding.host.deviceId,
        identityKey: binding.host.identityKey,
      });
      core = new clientCore.RemoteClientCore(secure, 35000);
      try {
        await core.connect();
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        try { Promise.resolve(core?.close?.()).catch(() => undefined); } catch (e) { /* 忽略 */ }
        try { Promise.resolve(transport?.close?.()).catch(() => undefined); } catch (e) { /* 忽略 */ }
        try { Promise.resolve(secure?.close?.()).catch(() => undefined); } catch (e) { /* 忽略 */ }
        if (attempt === 0 && isTokenAuthFailure(error) && tokens && tokens.refreshToken) {
          const reason = error && error.message ? String(error.message).slice(0, 160) : 'token rejected';
          hostDiag(`OSS 主机 ${binding.hostId}：连接被拒（${reason}），刷新凭据后重试`);
          try {
            await refreshAccessToken();
          } catch (refreshError) {
            throw normalizeConnectionError(refreshError);
          }
          continue;
        }
        hostDiag(`OSS 主机 ${binding.hostId}：连接失败（${error && error.message ? String(error.message).slice(0, 160) : 'unknown'}）`);
        throw normalizeConnectionError(error);
      }
    }
    if (lastError !== null || core === null) throw normalizeConnectionError(lastError || new Error('远端连接建立失败'));
    hostDiag(`OSS 主机 ${binding.hostId}：连接成功（${binding.host && binding.host.name ? String(binding.host.name).slice(0, 40) : 'remote'}）`);
    const gateway = new clientCore.RemoteTypertGateway(core);
    const conn = {
      hostId: binding.hostId,
      binding,
      origin,
      host: binding.host,
      core,
      gateway,
      clientCore,
      harness: null,
      transport,
      secure,
      closed: false,
    };
    const clear = () => {
      conn.closed = true;
      if (connections.get(binding.hostId) === conn) connections.delete(binding.hostId);
      try { registry.touch(binding.hostId, { lastKnownStatus: 'offline' }); } catch (e) { /* 忽略 */ }
    };
    core.onClose?.(clear);
    return conn;
  };

  const ensureHostConnection = async (hostId) => {
    const binding = resolveBinding(hostId);
    const key = binding.hostId;
    const existing = connections.get(key);
    if (existing && existing.closed === false) return existing;
    if (connecting.has(key)) return connecting.get(key);
    const promise = buildConnection(binding).then((conn) => {
      connections.set(conn.hostId, conn);
      try {
        registry.touch(conn.hostId, {
          lastKnownStatus: 'online',
          lastConnectedAt: Date.now(),
          defaultName: hostStore.defaultNameOf(conn.host),
        });
      } catch (e) { /* 忽略 */ }
      return conn;
    }).catch((error) => {
      const normalized = normalizeConnectionError(error);
      try {
        const status = normalized && normalized.code === 'HOST_REAUTH' ? 'reauth' : 'offline';
        registry.touch(key, { lastKnownStatus: status });
      } catch (e) { /* 忽略 */ }
      throw normalized;
    }).finally(() => { connecting.delete(key); });
    connecting.set(key, promise);
    return promise;
  };

  const ensureHarness = (conn) => {
    if (conn.harness !== null) return conn.harness;
    const harness = new conn.clientCore.HarnessAlphaClient(conn.core, {});
    harness.start();
    conn.harness = harness;
    return harness;
  };

  const probeHost = async (hostId) => {
    const conn = await ensureHostConnection(hostId);
    let info = null;
    try {
      /* 远端 Gateway 的 endpointSchema 只接受 `$events` 或 `namespace/method`，
       * 旧写法 `dshmHostInfo` 没有斜杠会在客户端本地被 Zod 判为 INVALID_MESSAGE，
       * 表现为“RPC 参数不可用”。这里改用符合 schema 的 `dshm/hostInfo`；
       * 旧受控端不认识该端点时按 METHOD_NOT_ALLOWED 走兼容降级。 */
      const value = await conn.gateway.call('dshm/hostInfo', { args: {} }, AbortSignal.timeout(10000));
      if (value && typeof value === 'object') info = value;
    } catch (error) {
      const code = error && typeof error.code === 'string' ? error.code : '';
      if (code !== 'METHOD_NOT_FOUND' && code !== 'METHOD_NOT_ALLOWED') throw error;
      /* 旧版受控端没有 dshm/hostInfo：连接已成功，按兼容版本处理。 */
      info = { protocolVersion: 1, name: conn.host.name || '', coreVersion: '', capabilities: [] };
    }
    const hostName = info && typeof info.name === 'string' && info.name.trim().length > 0
      ? info.name.trim() : (conn.host.name || '');
    const protocolVersion = info && Number(info.protocolVersion) > 0 ? Number(info.protocolVersion) : 1;
    const coreVersion = info && typeof info.coreVersion === 'string' ? info.coreVersion : '';
    const updated = registry.touch(hostId, {
      lastConnectedAt: Date.now(),
      lastKnownStatus: 'online',
      defaultName: hostName.length > 0 ? hostName : undefined,
      remoteCoreVersion: coreVersion,
      protocolVersion,
    });
    return {
      host: updated,
      info: {
        protocolVersion,
        name: hostName,
        coreVersion,
        capabilities: info && Array.isArray(info.capabilities)
          ? info.capabilities.filter((x) => typeof x === 'string') : [],
      },
    };
  };

  const connectionStatus = (hostId) => {
    const host = registry.get(hostId);
    if (host === null) return 'unknown';
    if (hostStore.readHostBinding(home, hostId) === null) return 'reauth';
    const live = connections.get(hostId);
    if (live && live.closed === false) return 'online';
    return host.lastKnownStatus || 'unknown';
  };

  const closeConnection = async (conn) => {
    if (!conn) return;
    if (conn.closed === false) {
      try { await conn.harness?.close?.(false).catch(() => undefined); } catch (e) { /* 忽略 */ }
      try { await conn.core?.close?.().catch(() => undefined); } catch (e) { /* 忽略 */ }
      try { await conn.secure?.close?.().catch(() => undefined); } catch (e) { /* 忽略 */ }
      try { await conn.transport?.close?.().catch(() => undefined); } catch (e) { /* 忽略 */ }
      conn.closed = true;
    }
    if (connections.get(conn.hostId) === conn) connections.delete(conn.hostId);
  };

  const disconnectHost = async (hostId) => {
    const live = connections.get(hostId);
    connections.delete(hostId);
    if (live) await closeConnection(live);
    const host = registry.get(hostId);
    if (host !== null) {
      try { registry.touch(hostId, { lastKnownStatus: 'offline' }); } catch (e) { /* 忽略 */ }
    }
    return true;
  };

  const closeAll = async () => {
    const all = [...connections.values()];
    connections.clear();
    await Promise.all(all.map(closeConnection));
  };

  return {
    home,
    registry,
    ensureHostConnection,
    ensureHarness,
    probeHost,
    connectionStatus,
    legacyHostId,
    disconnectHost,
    close: closeAll,
    connectionIds: () => [...connections.keys()],
  };
}

const connectorInstances = new Map();

function getOssConnector(home, options) {
  const key = path.resolve(typeof home === 'string' && home.length > 0 ? home : '.');
  if (!connectorInstances.has(key)) {
    connectorInstances.set(key, createOssConnector(home, options));
  } else if (options && typeof options.coreDir === 'string' && options.coreDir.length > 0) {
    setCoreModules(options.coreDir);
  }
  return connectorInstances.get(key);
}

function registerOssConnect(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' ? opts.home : '';
  const dir = path.join(home, 'device-control');
  setCoreModules(opts.coreDir);

  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return null;

  const connector = getOssConnector(home, { coreDir: opts.coreDir });

  const sendJson = (response, status, body) => {
    if (response.destroyed) return;
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  const readBody = async (request) => {
    let text = '';
    for await (const chunk of request) {
      text += chunk.toString('utf8');
      if (Buffer.byteLength(text) > 1024 * 1024) throw new Error('body too large');
    }
    return text;
  };
  const loopback = (request) => {
    const host = String(request.headers.host || '');
    return /^127\.0\.0\.1:\d+$/.test(host)
      && ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)
      && (!request.headers.origin || request.headers.origin === `http://${host}`);
  };

  const register = (pathName, handler) => {
    ctx.webServer.register({
      kind: 'exact', path: pathName, auth: 'required',
      handler: async (request, response) => {
        if (!loopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
        try {
          if (request.method === 'POST' && !String(request.headers['content-type'] || '').startsWith('application/json')) {
            sendJson(response, 415, { ok: false, error: 'content-type' }); return;
          }
          const bodyText = request.method === 'POST' ? await readBody(request) : '';
          let body = {};
          if (bodyText.length > 0) body = JSON.parse(bodyText);
          const url = new URL(request.url, 'http://127.0.0.1');
          const result = await handler(request, body, url);
          sendJson(response, 200, Object.assign({ ok: true }, result));
        } catch (e) {
          sendJson(response, 200, { ok: false, error: String(e && e.message ? e.message : e), code: e && e.code ? e.code : undefined });
        }
      },
    });
  };

  const legacyConnection = async () => {
    const hostId = connector.legacyHostId();
    if (hostId.length === 0) throw codedError('尚未完成扫码配对，请先在「远程其他设备」扫码配对', 'HOST_REAUTH');
    return connector.ensureHostConnection(hostId);
  };

  register('/dshm-oss/api/stack', async () => {
    const m = await loadModules(__dirname);
    return {
      loaded: true,
      adaptive: typeof m.webrtc.AdaptiveTransport,
      core: typeof m.clientCore.RemoteClientCore,
      harness: typeof m.clientCore.HarnessAlphaClient,
      websocket: typeof globalThis.WebSocket,
      node: process.version,
    };
  });

  register('/dshm-oss/api/connect', async () => {
    const conn = await legacyConnection();
    const harness = connector.ensureHarness(conn);
    const sessions = await harness.sessionList();
    return {
      sessions: sessions.map(normalizeSession),
      host: { deviceId: conn.host.deviceId, name: String(conn.host.name || conn.host.deviceId) },
    };
  });

  register('/dshm-oss/api/sessions', async () => {
    const conn = await legacyConnection();
    const harness = connector.ensureHarness(conn);
    const sessions = await harness.sessionList();
    return { sessions: sessions.map(normalizeSession) };
  });

  register('/dshm-oss/api/session/history', async (_request, _body, url) => {
    const sessionId = String(url.searchParams.get('sessionId') || '');
    if (sessionId.length === 0) throw new Error('缺少 sessionId');
    const conn = await legacyConnection();
    const harness = connector.ensureHarness(conn);
    const page = await harness.sessionHistory(sessionId, undefined, 40);
    return { history: page };
  });

  register('/dshm-oss/api/session/send', async (_request, body) => {
    const sessionId = String(body.sessionId || '');
    const text = String(body.text || '');
    if (sessionId.length === 0 || text.length === 0) throw new Error('缺少 sessionId 或内容');
    const conn = await legacyConnection();
    const harness = connector.ensureHarness(conn);
    await harness.sessionPrompt(sessionId, text);
    return { sent: true };
  });

  register('/dshm-oss/api/close', async () => {
    await connector.close();
    return { closed: true };
  });

  /* 启动自检（2026-12-09）：落盘客户端栈加载结果，便于离线核验（不依赖 UI）。 */
  const stackFile = path.join(dir, 'oss-stack.json');
  void ensureWebSocket().then((wsSource) => loadModules(__dirname).then((m) => {
    writeJson(stackFile, {
      at: Date.now(),
      loaded: true,
      adaptive: typeof m.webrtc.AdaptiveTransport,
      core: typeof m.clientCore.RemoteClientCore,
      harness: typeof m.clientCore.HarnessAlphaClient,
      websocket: typeof globalThis.WebSocket,
      wsSource,
      node: process.version,
    });
  })).catch((error) => {
    writeJson(stackFile, { at: Date.now(), loaded: false, error: String(error && error.message ? error.message : error) });
  });

  /* 兼容旧调用：main 只调用 close()；新模块通过 getOssConnector(home) 复用同一连接器。 */
  return {
    ensureHostConnection: connector.ensureHostConnection,
    ensureHarness: connector.ensureHarness,
    probeHost: connector.probeHost,
    connectionStatus: connector.connectionStatus,
    legacyHostId: connector.legacyHostId,
    disconnectHost: connector.disconnectHost,
    close() { return connector.close(); },
  };
}

module.exports = {
  registerOssConnect,
  getOssConnector,
  createOssConnector,
  setCoreModules,
  websocketUrl,
  normalizeSession,
};
