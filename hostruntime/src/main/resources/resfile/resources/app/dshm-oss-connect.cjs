'use strict';
/*
 * 开源方案 S3 · 远程会话连接（自研客户端装配 + 最小会话 API）。
 *
 * 装配链（全部使用上游 MIT 包 @dsh-remote/*，端侧 forceRelay，无 WebRTC）：
 *   AdaptiveTransport(control WS) → NoiseSecureTransport(Noise IK) → RemoteClientCore
 *   → HarnessAlphaClient（sessionList / sessionHistory / sessionPrompt）
 *
 * 凭据来源：配对链路（dshm-oss-pair.cjs）保存的 oss-credentials.json(client) +
 * oss-pair-state.json(client.host)。凭据只在本机沙箱，接口只对本机回环开放。
 */
const fs = require('node:fs');
const path = require('node:path');
const { syncPluginState } = require('./dshm-oss-plugin-bridge.cjs');

function loadModules(dir) {
  const base = path.join(CORE_MODULES, '@dsh-remote');
  const imp = (name) => import('file://' + path.join(base, name, 'dist', 'index.js'));
  return Promise.all([imp('webrtc'), imp('client-core'), import('file://' + path.join(__dirname, 'oss-secure-transport.mjs'))])
    .then(([webrtc, clientCore, secureMod]) => ({ webrtc, clientCore, NoiseSecureTransport: secureMod.NoiseSecureTransport }));
}

let CORE_MODULES = path.join(__dirname, '..', '..', 'node_modules');
function setCoreModules(dir) { if (typeof dir === 'string' && dir.length > 0) { CORE_MODULES = path.join(dir, 'node_modules'); process.env.DSHM_CORE_DIR = dir; } }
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

function registerOssConnect(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' ? opts.home : '';
  const dir = path.join(home, 'device-control');
  setCoreModules(opts.coreDir);
  const credentialFile = path.join(dir, 'oss-credentials.json');
  const stateFile = path.join(dir, 'oss-pair-state.json');
  const identityFile = path.join(dir, 'oss-identity.json');
  let live = null; // { harness, core, secure, transport, host, origin }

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

  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return null;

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
          sendJson(response, 200, { ok: false, error: String(e && e.message ? e.message : e) });
        }
      },
    });
  };

  const ensureConnection = async () => {
    if (live !== null) return live;
    const credentials = readJson(credentialFile);
    const state = readJson(stateFile);
    const identity = readJson(identityFile);
    const client = credentials && credentials.client;
    const pending = state && state.client;
    if (!client || !client.tokens || !client.tokens.accessToken) throw new Error('尚未完成扫码配对，请先在「远程其他设备」扫码配对');
    if (!pending || !pending.host || !pending.host.deviceId || !pending.host.identityKey) throw new Error('缺少对方 Host 信息，请重新扫码配对');
    if (!identity || typeof identity.privateDer !== 'string') throw new Error('设备身份缺失，请重新配对');
    const origin = pending.origin;
    const rawPrivate = Buffer.from(identity.privateDer, 'base64url').subarray(-32).toString('base64url');
    await ensureWebSocket();
    const { webrtc, clientCore, NoiseSecureTransport } = await loadModules(__dirname);
    let accessToken = client.tokens.accessToken;
    const refreshAccessToken = async () => {
      if (!client.tokens.refreshToken) throw new Error('设备凭据已过期，请重新扫码配对');
      const response = await fetch(origin + '/api/v1/auth/refresh', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId: client.device.deviceId, refreshToken: client.tokens.refreshToken }),
        signal: AbortSignal.timeout(20000),
      });
      const json = await response.json().catch(() => null);
      if (response.status !== 200 || !json || typeof json.accessToken !== 'string') throw new Error('刷新设备凭据失败，请重新扫码配对');
      accessToken = json.accessToken;
      client.tokens = json;
      writeJson(credentialFile, credentials);
      return accessToken;
    };
    const transport = new webrtc.AdaptiveTransport(websocketUrl(origin), {
      role: 'client',
      deviceId: client.device.deviceId,
      accessToken,
      refreshAccessToken,
      targetDeviceId: pending.host.deviceId,
      forceRelay: true,
      preferredTransports: ['relay'],
      handshakeTimeoutMs: 20000,
    });
    const secure = new NoiseSecureTransport(transport, {
      deviceId: client.device.deviceId,
      privateKey: rawPrivate,
      publicKey: identity.publicKey,
    }, {
      deviceId: pending.host.deviceId,
      identityKey: pending.host.identityKey,
    });
    const core = new clientCore.RemoteClientCore(secure, 35000);
    await core.connect();
    const harness = new clientCore.HarnessAlphaClient(core, {});
    harness.start();
    live = { harness, core, secure, transport, host: pending.host, origin };
    const clear = () => { if (live !== null && live.core === core) live = null; };
    core.onClose?.(clear);
    return live;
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
    const conn = await ensureConnection();
    const sessions = await conn.harness.sessionList();
    return { sessions: sessions.map(normalizeSession), host: { deviceId: conn.host.deviceId, name: String(conn.host.name || conn.host.deviceId) } };
  });

  register('/dshm-oss/api/sessions', async () => {
    const conn = await ensureConnection();
    const sessions = await conn.harness.sessionList();
    return { sessions: sessions.map(normalizeSession) };
  });

  register('/dshm-oss/api/session/history', async (_request, _body, url) => {
    const sessionId = String(url.searchParams.get('sessionId') || '');
    if (sessionId.length === 0) throw new Error('缺少 sessionId');
    const conn = await ensureConnection();
    const page = await conn.harness.sessionHistory(sessionId, undefined, 40);
    return { history: page };
  });

  register('/dshm-oss/api/session/send', async (_request, body) => {
    const sessionId = String(body.sessionId || '');
    const text = String(body.text || '');
    if (sessionId.length === 0 || text.length === 0) throw new Error('缺少 sessionId 或内容');
    const conn = await ensureConnection();
    await conn.harness.sessionPrompt(sessionId, text);
    return { sent: true };
  });

  register('/dshm-oss/api/close', async () => {
    if (live !== null) {
      const current = live;
      live = null;
      await current.harness.close?.(false).catch(() => undefined);
      await current.core.close?.().catch(() => undefined);
      await current.secure.close?.().catch(() => undefined);
      await current.transport.close?.().catch(() => undefined);
    }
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

  return { close() { void live?.core?.close?.().catch(() => undefined); } };
}

module.exports = { registerOssConnect, websocketUrl, normalizeSession };
