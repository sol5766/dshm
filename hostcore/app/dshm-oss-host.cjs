'use strict';
/*
 * 开源方案 S3 · 受控端 Host 侧（自研最小实现，2026-12-10）。
 *
 * 适配自上游 MIT `ds-harness-remote` 插件的 HostServerConnection / ServerNoiseChannel /
 * ConnectionController / RpcRouter（HarnessRemoteBridge）链路，端侧只保留 relay 单腿：
 *
 *   控制 WS（role=host）→ hello/hello.ack/心跳（ping→pong）
 *   → connect.incoming（对端 deviceId/identityKey 与配对 mobile 钉死）→ connect.accepted
 *   → secure.handshake step1 → Noise IK responder（@dsh-remote/crypto）→ step2
 *   → transport.selected{relay} →（relayEndpoint 分配时）relay.attach/relay.ready 数据腿
 *   → relay 密文帧（Noise + SecureMessageCodec 分片，@dsh-remote/protocol）
 *   → RPC 分派：harness.remote.call / stream.open / stream.close
 *     → 本地 typertGateway（dsh-api-gateway 原生服务：dispatchRpc / openWireStream）
 *     → 事件回推 harness.remote.frame / harness.remote.stream.closed
 *
 * 凭据来源：配对链路（dshm-oss-pair.cjs）落盘的 oss-credentials.json(host) +
 * oss-host-peer.json（对端 mobile 描述符）+ oss-identity.json。绑定成功即自动上线，
 * 不提供任何连接 UI；接口只对本机回环开放。
 */
const fs = require('node:fs');
const path = require('node:path');
const { syncPluginState, adoptHostFromPlugin } = require('./dshm-oss-plugin-bridge.cjs');
const os = require('node:os');
const crypto = require('node:crypto');

/* 与上游插件 HARNESS_REMOTE_ALLOWLIST（MIT）保持一致的调用端点面。
 * 受控端与控制端经配对钉死身份，此处不再收窄（流端点另有 STREAM_ALLOWLIST）。 */
const CALL_ALLOWLIST = new Set([
  '$events', '$events/result',
  'agentPresets/list', 'agentPresets/read', 'agentPresets/select', 'agentPresets/composed', 'agentTeams/setEnabled',
  'commands/execute', 'commands/list',
  'cotTranslation/limits', 'cotTranslation/translate',
  'credentials/describe', 'credentials/set', 'credentials/unset',
  'directoryPicker/list', 'directoryPicker/createDirectory',
  'dsBot/call', 'dsBot/feed',
  'fileReferences/list',
  'goals/clear', 'goals/complete', 'goals/create', 'goals/edit', 'goals/get', 'goals/pause', 'goals/resume',
  'job/list', 'job/follow', 'job/kill',
  'llm/discoverModels', 'llm/listConfigurableProviders', 'llm/listProviders',
  'models/catalog', 'models/initializeDefaultModel',
  'execHostOption/clearSelection', 'execHostOption/listDirectories', 'execHostOption/setSelection', 'execHostOption/state',
  'messageFeedback/delete', 'messageFeedback/list', 'messageFeedback/put',
  'pluginInventory/list',
  'pluginManager/listBundles', 'pluginManager/listPlugins', 'pluginManager/listVersions',
  'pluginManager/readBundleDetail', 'pluginManager/setBundleEnabled', 'pluginManager/setPluginEnabled', 'pluginManager/updateBundle',
  'permissionPresets/catalog', 'permissionPresets/set',
  'schedule/list', 'schedule/catalog', 'schedule/history', 'schedule/create', 'schedule/update',
  'schedule/delete', 'schedule/deleteInactive', 'schedule/deliveryLimits', 'schedule/edit', 'schedule/run',
  'fileUploads/upload',
  'session/attachment', 'session/cancel', 'session/canOpenWorkspacePath', 'session/control',
  'session/create', 'session/follow', 'session/fork', 'session/list', 'session/events',
  'session/modelCatalog', 'session/page', 'session/prompt', 'session/projections',
  'session/initializeDefaultModel', 'session/workspacePathApplications', 'session/rename',
  'session/search', 'session/selectModel', 'session/state', 'session/wait', 'session/updateQueue',
  'remoteAccess/follow',
  'sessionReferenceResolver/candidates',
  'settings/describe', 'settings/mutate', 'settings/replace', 'settings/update', 'settings/openSettingsDocument',
  'skills/list',
  'subagents/interruptByParent', 'subagents/list', 'subagents/prompt',
  'userQuestions/answer', 'userQuestions/attachWait', 'userQuestions/holdTimeout', 'userQuestions/watchTimeout',
  'speech/catalog', 'speech/transcribe', 'speech/follow', 'speech/prepare', 'speech/configure', 'speech/cancelPreparation',
  'workspaceFiles/list', 'workspaceFiles/stat', 'workspaceFiles/read', 'workspaceFiles/readBytes',
  'workspaceFiles/readAll', 'workspaceFiles/readRelated', 'workspaceFiles/search', 'workspaceFiles/changes',
  'officeKit/render', 'officeKit/generation', 'officeToPdf/render', 'officeToPdf/generation',
  'toolResults/watch',
  'workspace/archiveAllSessions', 'workspace/archiveSession', 'workspace/create', 'workspace/delete', 'workspace/follow',
  'workspace/insertBefore', 'workspace/insertSessionBefore', 'workspace/rename',
  'workspace/unarchiveSession', 'workspace/initializeDefault', 'workspace/pinSession', 'workspace/unpinSession',
]);
/* 流端点（openWireStream）：客户端实际打开的流集合。 */
const STREAM_ALLOWLIST = new Set([
  '$events', 'session/control', 'session/follow', 'session/observeEvent', 'session/observeProjections',
  'session/observeState', 'job/follow', 'remoteAccess/follow',
  'workspace/follow', 'workspaceFiles/changes', 'speech/follow', 'toolResults/watch',
]);
const MAX_PENDING_RPC = 128;
const MAX_ACTIVE_STREAMS = 16;
const MAX_SECURE_MESSAGE_BYTES = 4 * 1024 * 1024;
const MAX_RELAY_BUFFERED_BYTES = 512 * 1024;
const TERMINAL_CLOSE_CODES = new Set([4004, 4011]); // DEVICE_REVOKED / UNSUPPORTED_VERSION

let CORE_MODULES = path.join(__dirname, '..', '..', 'node_modules');
function setCoreModules(dir) {
  if (typeof dir === 'string' && dir.length > 0) {
    CORE_MODULES = path.join(dir, 'node_modules');
    process.env.DSHM_CORE_DIR = dir;
  }
}

/* 端侧 JIT 模式（PC/平板，见 main.js「PC/平板在 ACL 授予时 Host 不带 --jitless」）下
 * Node 24 会暴露内建 undici 的全局 WebSocket；真机实测该实现控制连接能完成 101 升级、
 * 但 hello 帧疑似不达/应答不达（2026-12-10「hello 应答超时」排障，服务器侧已核对：
 * 收到 hello 必回 hello.ack 或 error 帧，不会静默）。手机端（jitless，无全局 WebSocket）
 * 走核心树 ws 包与同一服务器实测可用——因此这里统一优先 ws 包，全局实现仅作回落。 */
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

function loadModules() {
  const imp = (name) => import('file://' + path.join(CORE_MODULES, '@dsh-remote', name, 'dist', 'index.js'));
  return Promise.all([imp('protocol'), imp('crypto')])
    .then(([protocol, cryptoMod]) => ({ protocol, cryptoMod }));
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 本地网关失败 → 客户端可见的 {code,message,details}。 */
function failureOf(error, gateway) {
  if (typeof gateway?.failure === 'function') {
    try {
      const failure = gateway.failure(error);
      if (isRecord(failure) && typeof failure.code === 'string' && typeof failure.message === 'string') {
        return { code: failure.code, message: failure.message, details: isRecord(failure.details) ? failure.details : {} };
      }
    } catch (e) { /* 走兜底 */ }
  }
  if (isRecord(error) && typeof error.code === 'string' && typeof error.message === 'string') {
    return { code: error.code, message: error.message, details: isRecord(error.details) ? error.details : {} };
  }
  return { code: 'internal', message: error instanceof Error ? error.message : String(error), details: {} };
}

/** 上游 RpcError 的最小镜像（协议错误码走 rpc.error，而非业务信封）。 */
class RpcError extends Error {
  constructor(code, message, details, retryable = false) {
    super(message);
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }
}

function endedUplink() {
  return {
    [Symbol.asyncIterator]() {
      return { next: () => Promise.resolve({ done: true, value: undefined }) };
    },
  };
}

function linkControl(signal) {
  const control = new AbortController();
  if (signal.aborted) control.abort(signal.reason);
  else signal.addEventListener('abort', () => control.abort(signal.reason), { once: true });
  return control;
}

async function waitForRelayCapacity(socket) {
  const startedAt = Date.now();
  while ((socket.bufferedAmount ?? 0) > MAX_RELAY_BUFFERED_BYTES) {
    if (socket.readyState !== 1 || Date.now() - startedAt > 10000) {
      throw new Error('Relay consumer is too slow or disconnected');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (socket.readyState !== 1) throw new Error('Relay transport closed');
}

/* ── 受控端控制连接（角色 host）── */
class OssHostControl {
  constructor(options) {
    this.origin = options.origin;
    this.identity = options.identity; // {deviceId, publicKey, rawPrivate}
    this.credentials = options.credentials; // {device:{deviceId}, tokens:{...}}（可变，随刷新更新）
    this.peerInfo = options.peerInfo; // 钉死的对端 mobile {deviceId, name, identityKey, platform}
    this.gateway = options.gateway; // typertGateway 原生服务
    this.hostInfo = typeof options.hostInfo === 'function' ? options.hostInfo : null;
    this.refreshAccessToken = typeof options.refreshAccessToken === 'function' ? options.refreshAccessToken : null;
    this.needsTokenRefresh = false;
    this.onState = options.onState || (() => {});
    this.log = options.log || (() => {});
    this.modules = null; // {protocol, cryptoMod}
    this.socket = null;
    this.wsSource = null;
    this.online = false;
    this.stopped = false;
    this.terminalError = null;
    this.lastError = null;
    this.recentErrors = []; // 最近若干次连接错误（新→旧），面板/状态接口可见，避免只看到被覆盖后的末条
    this.lastOnlineAt = null;
    this.heartbeatIntervalMs = 25000;
    this.controlFrameLimits = {};
    this.negotiatedCapabilities = [];
    this.tunnels = new Map(); // connectionId → tunnel
    this.backoffMs = 5000;
    this.runPromise = null;
  }

  state() {
    return {
      online: this.online,
      lastError: this.lastError,
      lastOnlineAt: this.lastOnlineAt,
      terminalError: this.terminalError,
      recentErrors: this.recentErrors.slice(0, 6),
      tunnels: [...this.tunnels.values()].map((tunnel) => ({
        connectionId: tunnel.connectionId,
        peerDeviceId: tunnel.peer.deviceId,
        connectedAt: tunnel.connectedAt || null,
        transport: tunnel.transport,
        dataReady: tunnel.dataReady === true,
        pendingHandshake: tunnel.pendingHandshake !== undefined,
        secure: tunnel.channel !== undefined,
      })),
    };
  }

  start() {
    if (this.runPromise !== null) return this.runPromise;
    this.runPromise = this.run().catch((error) => {
      this.log('host 控制连接异常退出：' + String(error && error.message ? error.message : error));
    });
    return this.runPromise;
  }

  async stop() {
    this.stopped = true;
    await this.dropTunnels();
    try { this.socket?.close(1000, 'host stopped'); } catch (e) { /* 忽略 */ }
  }

  async run() {
    while (!this.stopped) {
      try {
        await this.connectOnce();
        this.lastError = null;
      } catch (error) {
        this.lastError = String(error && error.message ? error.message : error);
        this.recentErrors.unshift({ at: Date.now(), message: this.lastError });
        if (this.recentErrors.length > 20) this.recentErrors.length = 20;
        this.log('host 控制连接失败：' + this.lastError);
        if (this.terminalError !== null) {
          this.onState();
          return;
        }
      }
      if (this.stopped) break;
      await new Promise((resolve) => setTimeout(resolve, this.backoffMs));
      this.backoffMs = Math.min(this.backoffMs * 2, 60000);
    }
  }

  async connectOnce() {
    this.wsSource = await ensureWebSocket();
    if (this.wsSource !== 'ws') this.log('控制连接 WebSocket 实现为 ' + this.wsSource + '（ws 包注入失败，回落全局实现）');
    if (this.modules === null) this.modules = await loadModules();
    // 令牌过期（error 帧 AUTH_INVALID/TOKEN_EXPIRED，或握手前被服务器 4001/4002 关闭）：
    // 重连前先刷新设备凭据，避免用过期令牌死循环。
    if (this.needsTokenRefresh) {
      this.needsTokenRefresh = false;
      if (this.refreshAccessToken !== null) {
        this.log('访问令牌过期，刷新设备凭据后重连');
        this.credentials.tokens.accessToken = await this.refreshAccessToken();
      }
    }
    const { protocol } = this.modules;
    const url = this.origin.replace(/^http/, 'ws') + '/ws/v1/connect';
    const socket = new globalThis.WebSocket(url);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('控制连接超时')), 20000);
      socket.onopen = () => finish();
      socket.onerror = () => finish(new Error('控制连接失败（网络不可达或服务器离线）'));
      socket.onclose = () => finish(new Error('控制连接未建立即关闭'));
      const finish = (error) => {
        clearTimeout(timer);
        socket.onopen = null;
        socket.onerror = null;
        socket.onclose = null;
        if (error !== undefined) reject(error); else resolve();
      };
    });
    try {
      await this.pumpControl(socket);
    } finally {
      if (this.socket === socket) this.socket = null;
      this.setOnline(false);
      await this.dropTunnels();
    }
  }

  setOnline(value) {
    if (this.online === value) return;
    this.online = value;
    if (value) this.lastOnlineAt = Date.now();
    this.onState();
  }

  async pumpControl(socket) {
    const { protocol } = this.modules;
    let acknowledged = false;
    let livenessTimer = null;
    let lastActiveAt = Date.now();
    const closed = new Promise((resolve, reject) => {
      let settled = false;
      let helloTimer = null;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        if (helloTimer !== null) clearTimeout(helloTimer);
        if (livenessTimer !== null) clearTimeout(livenessTimer);
        socket.onmessage = null;
        socket.onerror = () => undefined;
        socket.onclose = null;
        if (error === undefined) resolve(); else reject(error);
      };
      const armLiveness = () => {
        if (livenessTimer !== null) clearTimeout(livenessTimer);
        livenessTimer = setTimeout(() => {
          if (Date.now() - lastActiveAt >= Math.max(15000, this.heartbeatIntervalMs * 3)) {
            this.log('host 心跳超时，重连控制连接');
            try { socket.close(4009, 'heartbeat timeout'); } catch (e) { /* 忽略 */ }
            finish(new Error('控制连接心跳超时'));
          } else {
            armLiveness();
          }
        }, Math.max(15000, this.heartbeatIntervalMs * 3));
      };
      socket.onmessage = (event) => { void this.handleControlFrame(event.data, socket, { get acknowledged() { return acknowledged; }, set acknowledged(v) { acknowledged = v; }, get lastActiveAt() { return lastActiveAt; }, set lastActiveAt(v) { lastActiveAt = v; }, armLiveness, finish }).catch((error) => {
        this.lastError = String(error && error.message ? error.message : error);
        finish(error instanceof Error ? error : new Error(String(error)));
      }); };
      socket.onerror = () => { /* onclose 会跟到 */ };
      socket.onclose = (event) => {
        const code = event.code;
        if (code === 4004 || event.reason === 'DEVICE_REVOKED') {
          this.terminalError = 'DEVICE_REVOKED';
          finish(new Error('服务器已吊销本设备'));
          return;
        }
        if (code === 4011 || event.reason === 'UNSUPPORTED_VERSION') {
          this.terminalError = 'UNSUPPORTED_VERSION';
          finish(new Error('服务器不支持当前协议版本'));
          return;
        }
        if (acknowledged) {
          finish(new Error(`控制连接关闭（${code}${event.reason ? '：' + event.reason : ''}）`));
          return;
        }
        // 未完成 hello 前关闭：可能是凭据被拒（4001/4002）——标记刷新后重试
        if (!acknowledged && (code === 4001 || code === 4002)) this.needsTokenRefresh = true;
        finish(new Error(`控制连接在握手前关闭（${code}${event.reason ? '：' + event.reason : ''}）`));
      };
      helloTimer = setTimeout(() => {
        /* 已收到 hello.ack 就不能再报超时：本定时器不随 ack 清除（2026-12-10 真机排障
         * 实测——漏掉这个守卫导致健康连接每 10s 被自己拆掉、每 15s 重连一次，
         * 控制端连接恰好落在掉线窗口内 ⇒「connection no longer available」）。 */
        if (!acknowledged) finish(new Error('hello 应答超时（WebSocket: ' + (this.wsSource || '?') + '）'));
      }, 10000);
      // hello（角色 host）
      socket.send(protocol.encodeControlFrame(protocol.createControlFrame('hello', {
        role: 'host',
        deviceId: this.identity.deviceId,
        accessToken: this.credentials.tokens.accessToken,
        protocols: [protocol.PROTOCOL_VERSION],
        capabilities: ['transport.relay', 'transport.relay.attach'],
        clientVersion: 'dshm-oss-host/1.1.8',
      }), this.controlFrameLimits));
    });
    await closed;
  }

  async handleControlFrame(raw, socket, session) {
    const { protocol } = this.modules;
    const frame = protocol.decodeControlFrame(raw, this.controlFrameLimits);
    session.lastActiveAt = Date.now();
    if (session.acknowledged) session.armLiveness();
    if (frame.type === 'hello.ack') {
      const payload = frame.payload;
      if (payload.protocol !== protocol.PROTOCOL_VERSION) throw new Error('服务器选择了不支持的协议版本');
      this.heartbeatIntervalMs = payload.heartbeatIntervalMs;
      this.controlFrameLimits = {
        maxControlFrameBytes: payload.maxControlFrameBytes,
        maxRelayFrameBytes: payload.maxRelayFrameBytes,
      };
      const offered = new Set(['transport.relay', 'transport.relay.attach']);
      this.negotiatedCapabilities = (payload.capabilities ?? []).filter((capability) => offered.has(capability));
      if (!this.negotiatedCapabilities.includes('transport.relay')) throw new Error('服务器未协商 relay 传输能力');
      session.acknowledged = true;
      this.backoffMs = 5000;
      session.armLiveness();
      this.setOnline(true);
      this.lastError = null;
      this.log('host 控制连接已上线（serverVersion=' + payload.serverVersion + '）');
      return;
    }
    if (!session.acknowledged) {
      /* 服务器拒绝握手时先回 error 帧（如 AUTH_INVALID/TOKEN_EXPIRED，见上游
       * apps/server/src/gateway.ts hello 处理的 catch 分支）再关闭；把错误码透出
       * 到面板，凭据类错误标记刷新——避免一律显示「发送了帧」掩盖根因。 */
      if (frame.type === 'error') {
        const code = isRecord(frame.payload) && typeof frame.payload.code === 'string' ? frame.payload.code : '';
        if (code === 'AUTH_INVALID' || code === 'TOKEN_EXPIRED' || code === 'AUTH_REQUIRED') this.needsTokenRefresh = true;
        throw new Error('服务器拒绝连接' + (code !== '' ? '（' + code + '）' : ''));
      }
      throw new Error('服务器在 hello.ack 之前发送了帧');
    }
    switch (frame.type) {
      case 'ping': {
        const nonce = isRecord(frame.payload) && typeof frame.payload.nonce === 'string' ? frame.payload.nonce : '';
        if (nonce.length === 0) throw new Error('控制 ping 缺少 nonce');
        this.sendControl('pong', { nonce });
        return;
      }
      case 'pong':
        return;
      case 'connect.incoming':
        await this.handleConnectIncoming(frame.payload);
        return;
      case 'secure.handshake':
        await this.handleHandshake(frame.payload);
        return;
      case 'relay': {
        const tunnel = this.tunnels.get(frame.payload.connectionId);
        if (tunnel?.dataSocket !== undefined) return; // 数据腿已建立：控制腿 relay 帧忽略
        await this.handleRelay(frame.payload);
        return;
      }
      case 'transport.selected':
        await this.handleTransportSelected(frame.payload);
        return;
      case 'connection.lease.ack':
        return; // 本实现不使用控制租约
      case 'error': {
        const payload = frame.payload;
        if (payload.code === 'DEVICE_REVOKED') {
          this.terminalError = 'DEVICE_REVOKED';
          throw new Error('服务器已吊销本设备');
        }
        if (payload.connectionId !== undefined) {
          await this.dropTunnel(payload.connectionId, 'SERVER_ERROR');
          return;
        }
        if (payload.code === 'AUTH_INVALID' || payload.code === 'TOKEN_EXPIRED') {
          this.needsTokenRefresh = true;
          throw new Error('AUTH_TOKEN_EXPIRED');
        }
        this.log('控制 error 帧：' + payload.code + ' ' + payload.message);
        return;
      }
      default:
        return; // signal.* 等 WebRTC 帧：端侧 forceRelay，忽略
    }
  }

  sendControl(type, payload) {
    const { protocol } = this.modules;
    const socket = this.socket;
    if (socket === null || socket.readyState !== 1) throw new Error('控制连接未就绪');
    socket.send(protocol.encodeControlFrame(protocol.createControlFrame(type, payload), this.controlFrameLimits));
  }

  /* connect.incoming：校验对端身份（配对 mobile 钉死）→ 建隧道 → connect.accepted */
  async handleConnectIncoming(payload) {
    const { cryptoMod } = this.modules;
    if (!isRecord(payload) || typeof payload.connectionId !== 'string' || payload.connectionId.length === 0) {
      throw new Error('connect.incoming 缺少 connectionId');
    }
    const pinned = this.peerInfo;
    if (payload.clientDeviceId !== pinned.deviceId || payload.clientIdentityKey !== pinned.identityKey) {
      this.sendControl('connect.rejected', { connectionId: payload.connectionId });
      this.log('拒绝未配对设备的连接：clientDeviceId=' + String(payload.clientDeviceId));
      return;
    }
    // 同一控制端的旧连接让位（重连场景）
    for (const existing of [...this.tunnels.values()]) {
      if (existing.peer.deviceId === payload.clientDeviceId && existing.connectionId !== payload.connectionId) {
        await this.dropTunnel(existing.connectionId, 'CONNECTION_REPLACED');
      }
    }
    if (this.tunnels.has(payload.connectionId)) await this.dropTunnel(payload.connectionId, 'CONNECTION_REPLACED');
    const noise = new cryptoMod.NoiseIkSession({
      role: 'responder',
      localPrivateKey: this.identity.rawPrivate,
      localPublicKey: this.identity.publicKey,
      remotePublicKey: payload.clientIdentityKey,
      prologue: cryptoMod.createNoisePrologue(payload.connectionId, this.identity.deviceId, payload.clientDeviceId),
    });
    const peerAbort = new AbortController();
    const tunnel = {
      connectionId: payload.connectionId,
      peer: { deviceId: payload.clientDeviceId, identityKey: payload.clientIdentityKey },
      noise,
      transport: 'negotiating',
      peerAbort,
      // 每连接一个 stand-in owner Peer（上游 createStandInOwnerPeer 形状）
      peerObj: {
        id: 'oss-host-peer-' + payload.connectionId,
        principal: { kind: 'owner' },
        interactions: 'answer',
        signal: peerAbort.signal,
        dispose() { peerAbort.abort(new Error('owner peer disposed')); },
      },
      streams: new Map(),
      channel: undefined,
      pendingHandshake: undefined,
      dataSocket: undefined,
      dataReady: false,
      opening: false,
      connectedAt: undefined,
      relayAssignment: typeof payload.relayEndpoint === 'string' && typeof payload.relayTicket === 'string' ? payload : undefined,
    };
    this.tunnels.set(payload.connectionId, tunnel);
    this.sendControl('connect.accepted', { connectionId: payload.connectionId });
    /* 立即主动 attach relay 数据腿（2026-12-10 真机排障）：服务器对
     * clientVersion 不是标准 semver 的 host 判定为旧版并静默丢弃
     * transport.selected（gateway forwardTransportSelected），若等它再开腿
     * 会与「握手挂起等数据腿」死锁 ⇒ 客户端 15s「secure handshake timed out」。
     * 分配已随 connect.incoming 下发，无需再等 selected。 */
    if (tunnel.relayAssignment !== undefined) void this.ensureDataLeg(tunnel);
    this.onState();
    this.log('接受控制端连接：connectionId=' + payload.connectionId);
  }

  /** 幂等地打开 relay 数据腿；就绪后补完挂起的 Noise 握手。 */
  async ensureDataLeg(tunnel) {
    if (tunnel.relayAssignment === undefined || tunnel.dataReady || tunnel.opening === true) return;
    tunnel.opening = true;
    try {
      await this.openDataSocket(tunnel);
      if (tunnel.channel === undefined && tunnel.pendingHandshake !== undefined) {
        const pending = tunnel.pendingHandshake;
        tunnel.pendingHandshake = undefined;
        await this.completeHandshake(tunnel, pending);
      }
    } catch (error) {
      this.log('relay 数据腿 attach 失败：' + String(error && error.message ? error.message : error));
      await this.dropTunnel(tunnel.connectionId, 'RELAY_ATTACH_FAILED');
    } finally {
      tunnel.opening = false;
    }
  }

  async handleHandshake(payload) {
    if (!isRecord(payload) || typeof payload.connectionId !== 'string' || payload.targetDeviceId !== this.identity.deviceId || payload.step !== 1) {
      throw new Error('secure.handshake 不是发给本机的 step1');
    }
    const tunnel = this.tunnels.get(payload.connectionId);
    if (tunnel === undefined) {
      this.log('忽略未知连接的 secure.handshake：' + payload.connectionId);
      return;
    }
    if (tunnel.channel !== undefined) return; // 重复握手
    if (tunnel.transport === 'negotiating' && tunnel.relayAssignment !== undefined && !tunnel.dataReady) {
      tunnel.pendingHandshake = payload; // 等 relay 数据腿 attach 后再完成握手
      return;
    }
    await this.completeHandshake(tunnel, payload);
  }

  async completeHandshake(tunnel, payload) {
    const { protocol, cryptoMod } = this.modules;
    tunnel.noise.readHandshake(cryptoMod.fromBase64Url(payload.data));
    const reply = tunnel.noise.writeHandshake();
    if (!tunnel.noise.complete) throw new Error('Noise IK 握手未完成');
    if (tunnel.transport === 'negotiating') tunnel.transport = 'relay';
    const channel = new SecureChannel(tunnel, (ciphertext) => this.sendRelay(tunnel, ciphertext), protocol, cryptoMod);
    tunnel.channel = channel;
    channel.onMessage((message) => { void this.dispatchWireMessage(tunnel, message).catch((error) => {
      this.log('RPC 分派失败，断开隧道：' + String(error && error.message ? error.message : error));
      void this.dropTunnel(tunnel.connectionId, 'RPC_FAILED');
    }); });
    tunnel.connectedAt = Date.now();
    this.sendControl('secure.handshake', {
      connectionId: tunnel.connectionId,
      targetDeviceId: tunnel.peer.deviceId,
      step: 2,
      data: cryptoMod.toBase64Url(reply),
    });
    this.onState();
    this.log('安全通道就绪：connectionId=' + tunnel.connectionId);
  }

  async handleTransportSelected(payload) {
    if (!isRecord(payload) || typeof payload.connectionId !== 'string') return;
    const tunnel = this.tunnels.get(payload.connectionId);
    if (tunnel === undefined || payload.targetDeviceId !== this.identity.deviceId) return;
    if (payload.transport !== 'relay') {
      await this.dropTunnel(payload.connectionId, 'UNSUPPORTED_TRANSPORT');
      return;
    }
    tunnel.transport = 'relay';
    await this.ensureDataLeg(tunnel);
    if (tunnel.channel === undefined && tunnel.pendingHandshake !== undefined) {
      const pending = tunnel.pendingHandshake;
      tunnel.pendingHandshake = undefined;
      await this.completeHandshake(tunnel, pending);
    }
  }

  /** relay 数据腿（服务器分配 relay node 时）：relay.attach → relay.ready。 */
  async openDataSocket(tunnel) {
    const { protocol } = this.modules;
    const assignment = tunnel.relayAssignment;
    if (assignment === undefined) return;
    const socket = new globalThis.WebSocket(assignment.relayEndpoint);
    socket.binaryType = 'arraybuffer';
    tunnel.dataSocket = socket;
    await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => finish(new Error('relay 数据腿 attach 超时')), 15000);
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error !== undefined) {
          this.retireDataSocket(tunnel, socket);
          reject(error);
        } else resolve();
      };
      socket.onopen = () => {
        if (tunnel.dataSocket !== socket) return;
        try {
          socket.send(protocol.encodeRelayDataFrame(protocol.createRelayDataFrame('relay.attach', {
            connectionId: tunnel.connectionId,
            deviceId: this.identity.deviceId,
            peerDeviceId: tunnel.peer.deviceId,
            ticket: assignment.relayTicket,
          }), this.controlFrameLimits));
        } catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
      };
      socket.onmessage = (event) => {
        if (tunnel.dataSocket !== socket) return;
        let frame = null;
        try {
          frame = protocol.decodeRelayDataFrame(event.data, this.controlFrameLimits);
        } catch (error) { finish(error instanceof Error ? error : new Error(String(error))); return; }
        if (frame.type === 'relay.ready') {
          if (frame.payload.connectionId !== tunnel.connectionId
            || (assignment.relayEpoch !== undefined && frame.payload.epoch !== assignment.relayEpoch)) {
            finish(new Error('relay 数据腿分配不匹配'));
            return;
          }
          tunnel.dataReady = true;
          finish();
          return;
        }
        void this.handleDataSocketFrame(tunnel, socket, frame.type, frame.payload).catch((error) => {
          this.log('relay 数据帧处理失败：' + String(error && error.message ? error.message : error));
          void this.dropTunnel(tunnel.connectionId, 'CONNECTION_FAILED');
        });
      };
      socket.onerror = () => finish(new Error('relay 数据腿连接失败'));
      socket.onclose = () => {
        if (!tunnel.dataReady) finish(new Error('relay 数据腿 attach 前关闭'));
        else if (tunnel.dataSocket === socket) void this.dropTunnel(tunnel.connectionId, 'RELAY_DATA_CLOSED');
      };
    });
  }

  async handleDataSocketFrame(tunnel, socket, type, payload) {
    const { protocol } = this.modules;
    if (tunnel.dataSocket !== socket) return;
    if (type === 'relay.detach') {
      await this.dropTunnel(tunnel.connectionId, 'RELAY_DETACHED');
      return;
    }
    if (type === 'ping') {
      if (socket.readyState === 1) {
        socket.send(protocol.encodeRelayDataFrame(protocol.createRelayDataFrame('pong', payload), this.controlFrameLimits));
      }
      return;
    }
    if (type !== 'relay') throw new Error('意外的 relay 数据帧：' + type);
    await this.handleRelay(payload);
  }

  retireDataSocket(tunnel, socket) {
    if (tunnel.dataSocket === socket) {
      tunnel.dataSocket = undefined;
      tunnel.dataReady = false;
    }
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try { socket.close(); } catch (e) { /* 已关闭 */ }
  }

  async handleRelay(payload) {
    if (!isRecord(payload) || payload.targetDeviceId !== this.identity.deviceId) throw new Error('relay 帧目标不是本机');
    const tunnel = this.tunnels.get(payload.connectionId);
    if (tunnel?.channel === undefined) {
      this.log('忽略过期 relay 帧：' + String(payload.connectionId));
      return;
    }
    try {
      tunnel.channel.receive(payload.counter, this.modules.cryptoMod.fromBase64Url(payload.ciphertext));
    } catch (error) {
      await this.dropTunnel(tunnel.connectionId, 'SECURE_CHANNEL_FAILED');
      throw error;
    }
  }

  async sendRelay(tunnel, ciphertext) {
    const { protocol, cryptoMod } = this.modules;
    const counter = Number(tunnel.noise.sendingCounter() - 1n);
    if (!Number.isSafeInteger(counter) || counter < 0) throw new Error('Noise 发送计数溢出');
    const socket = tunnel.dataSocket ?? this.socket;
    if (socket === null || socket === undefined || socket.readyState !== 1) throw new Error('relay 传输已关闭');
    await waitForRelayCapacity(socket);
    const frame = {
      connectionId: tunnel.connectionId,
      targetDeviceId: tunnel.peer.deviceId,
      counter,
      ciphertext: cryptoMod.toBase64Url(ciphertext),
    };
    if (tunnel.dataSocket !== undefined && tunnel.dataSocket === socket) {
      if (!tunnel.dataReady) throw new Error('relay 数据腿未就绪');
      tunnel.dataSocket.send(protocol.encodeRelayDataFrame(protocol.createRelayDataFrame('relay', frame), this.controlFrameLimits));
      return;
    }
    this.sendControl('relay', frame);
  }

  async dropTunnel(connectionId, reason) {
    const tunnel = this.tunnels.get(connectionId);
    if (tunnel === undefined) return;
    this.tunnels.delete(connectionId);
    tunnel.peerAbort.abort(new Error('tunnel closed: ' + reason));
    for (const stream of tunnel.streams.values()) stream.controller.abort('tunnel-closed');
    tunnel.streams.clear();
    if (tunnel.channel !== undefined) await tunnel.channel.close();
    tunnel.noise.destroy?.();
    if (tunnel.dataSocket !== undefined) this.retireDataSocket(tunnel, tunnel.dataSocket);
    this.onState();
    this.log('隧道关闭：connectionId=' + connectionId + ' reason=' + reason);
  }

  async dropTunnels() {
    await Promise.all([...this.tunnels.keys()].map((connectionId) => this.dropTunnel(connectionId, 'CONTROL_CLOSED')));
  }

  /* ── RPC 分派（每隧道一个逻辑路由）── */
  async dispatchWireMessage(tunnel, message) {
    const { protocol } = this.modules;
    if (!isRecord(message) || message.type !== 'rpc.request') return; // 客户端只发 rpc.request
    if (tunnel.channel === undefined) return;
    let active = (tunnel.activeRpc | 0) + 1;
    tunnel.activeRpc = active;
    try {
      const payload = message.payload;
      const method = isRecord(payload) && typeof payload.method === 'string' ? payload.method : '';
      const params = isRecord(payload) ? payload.params : undefined;
      if (active > MAX_PENDING_RPC) {
        await tunnel.channel.send(protocol.createRpcError(message.id, 'RATE_LIMITED', 'Too many Host requests are already pending.', undefined, true));
        return;
      }
      let response;
      try {
        response = protocol.createRpcResponse(message.id, await this.invokeRpc(tunnel, method, params));
      } catch (error) {
        response = this.rpcErrorResponse(message.id, error);
      }
      const responseBytes = protocol.encodeMessage(response).byteLength;
      if (responseBytes > MAX_SECURE_MESSAGE_BYTES) {
        response = protocol.createRpcError(message.id, 'RESPONSE_TOO_LARGE',
          'The Host response is too large for the secure Remote channel. Request a smaller page.',
          { maxBytes: MAX_SECURE_MESSAGE_BYTES }, true);
      }
      await tunnel.channel.send(response);
    } finally {
      tunnel.activeRpc = Math.max(0, (tunnel.activeRpc | 0) - 1);
    }
  }

  rpcErrorResponse(requestId, error) {
    const { protocol } = this.modules;
    if (error instanceof RpcError) {
      return protocol.createRpcError(requestId, error.code, error.message, error.details, error.retryable);
    }
    this.log('RPC 内部错误：' + String(error && error.stack ? error.stack : error));
    return protocol.createRpcError(requestId, 'INTERNAL_ERROR', 'The Host could not complete the request.');
  }

  async invokeRpc(tunnel, method, params) {
    const { protocol } = this.modules;
    switch (method) {
      case 'harness.remote.call': {
        const endpoint = isRecord(params) ? params.endpoint : undefined;
        const payload = isRecord(params) ? params.payload : undefined;
        if (typeof endpoint !== 'string' || endpoint.length === 0) throw new RpcError('INVALID_MESSAGE', 'The RPC endpoint is invalid.');
        if (!isRecord(payload) || !isRecord(payload.args)) throw new RpcError('INVALID_MESSAGE', 'The RPC payload is invalid.');
        /* DSHM 扩展只读端点：给主界面主机切换做兼容性/显示名握手（不暴露路径/密钥）。
         * 新客户端使用符合 Gateway endpointSchema 的 `dshm/hostInfo`；保留旧名兼容旧客户端。 */
        if (endpoint === 'dshm/hostInfo' || endpoint === 'dshmHostInfo') {
          const info = this.hostInfo !== null ? this.hostInfo() : null;
          return {
            ok: true,
            value: isRecord(info) ? info : {
              protocolVersion: 1,
              name: String(this.peerInfo && this.peerInfo.name ? '' : ''),
              coreVersion: '',
              capabilities: ['session', 'workspace', 'stream'],
            },
          };
        }
        if (!CALL_ALLOWLIST.has(endpoint)) throw new RpcError('METHOD_NOT_ALLOWED', 'The requested Harness Remote endpoint is not allowed.');
        const controller = new AbortController();
        const onPeerAbort = () => controller.abort(tunnel.peerAbort.signal.reason);
        if (tunnel.peerAbort.signal.aborted) controller.abort(tunnel.peerAbort.signal.reason);
        else tunnel.peerAbort.signal.addEventListener('abort', onPeerAbort, { once: true });
        try {
          return await this.gateway.dispatchRpc(endpoint, payload, controller.signal, tunnel.peerObj);
        } finally {
          tunnel.peerAbort.signal.removeEventListener('abort', onPeerAbort);
        }
      }
      case 'harness.remote.stream.open': {
        const streamId = isRecord(params) ? params.streamId : undefined;
        const endpoint = isRecord(params) ? params.endpoint : undefined;
        const payload = isRecord(params) ? params.payload : undefined;
        if (typeof streamId !== 'string' || streamId.length === 0) throw new RpcError('INVALID_MESSAGE', 'The stream id is invalid.');
        if (typeof endpoint !== 'string' || !STREAM_ALLOWLIST.has(endpoint)) {
          throw new RpcError('METHOD_NOT_ALLOWED', 'The requested Harness Remote stream is not allowed.');
        }
        if (!isRecord(payload) || !isRecord(payload.args)) throw new RpcError('INVALID_MESSAGE', 'The stream payload is invalid.');
        if (tunnel.streams.has(streamId)) throw new RpcError('REQUEST_CONFLICT', 'The Harness Remote stream is already open.');
        if (tunnel.streams.size >= MAX_ACTIVE_STREAMS) throw new RpcError('RATE_LIMITED', 'Too many Harness Remote streams are open.', undefined, true);
        const controller = new AbortController();
        tunnel.streams.set(streamId, { controller });
        let source;
        try {
          source = await this.gateway.openWireStream(endpoint, payload, endedUplink(), tunnel.peerObj, controller.signal, linkControl(controller.signal));
        } catch (error) {
          tunnel.streams.delete(streamId);
          controller.abort('open-failed');
          throw error;
        }
        if (endpoint === '$events') source = withEventsFallback(source, controller.signal, this.gateway, this.log);
        void this.pumpStream(tunnel, streamId, source, controller.signal);
        return { opened: true, streamId };
      }
      case 'harness.remote.stream.close': {
        const streamId = isRecord(params) ? params.streamId : undefined;
        if (typeof streamId !== 'string' || streamId.length === 0) throw new RpcError('INVALID_MESSAGE', 'The stream id is invalid.');
        const activeStream = tunnel.streams.get(streamId);
        if (activeStream !== undefined) {
          tunnel.streams.delete(streamId);
          activeStream.controller.abort('client-closed');
        }
        return { closed: activeStream !== undefined, streamId };
      }
      default:
        throw new RpcError('METHOD_NOT_FOUND', 'The requested method does not exist.');
    }
  }

  async pumpStream(tunnel, streamId, source, signal) {
    const { protocol } = this.modules;
    let reason = 'completed';
    let failure;
    try {
      for await (const value of source) {
        if (signal.aborted) break;
        const frame = { streamId, hasValue: true, ...(value === undefined ? {} : { value }) };
        if (protocol.encodeMessage(protocol.createEvent('harness.remote.frame', frame)).byteLength > MAX_SECURE_MESSAGE_BYTES) {
          reason = 'failed';
          failure = { code: 'RESPONSE_TOO_LARGE', message: 'Oversized Harness Remote frame without transfer support.', details: {} };
          break;
        }
        await this.publish(tunnel, 'harness.remote.frame', frame);
      }
      if (signal.aborted && failure === undefined) reason = 'cancelled';
    } catch (error) {
      if (signal.aborted) {
        reason = 'cancelled';
      } else {
        reason = 'failed';
        failure = failureOf(error, this.gateway);
      }
    } finally {
      tunnel.streams.delete(streamId);
      await this.publish(tunnel, 'harness.remote.stream.closed', {
        streamId,
        reason,
        ...(failure === undefined ? {} : { failure }),
      }).catch(() => undefined);
    }
  }

  async publish(tunnel, event, data) {
    const { protocol } = this.modules;
    if (tunnel.channel === undefined) throw new Error('secure channel closed');
    await tunnel.channel.send(protocol.createEvent(event, data));
  }
}

/* ── 安全通道（每隧道一条）：Noise + SecureMessageCodec ── */
class SecureChannel {
  constructor(tunnel, transmit, protocol, cryptoMod) {
    this.tunnel = tunnel;
    this.transmit = transmit;
    this.protocol = protocol;
    this.cryptoMod = cryptoMod;
    this.incoming = new protocol.SecureMessageCodec();
    this.outgoing = new protocol.SecureMessageCodec();
    this.handlers = new Set();
    this.sendTail = Promise.resolve();
    this.closed = false;
  }

  onMessage(handler) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  async send(message) {
    const run = this.sendTail.then(() => this.sendNow(message));
    this.sendTail = run.catch(() => undefined);
    return run;
  }

  async sendNow(message) {
    if (this.closed) throw new Error('secure channel is closed');
    const encoded = this.protocol.encodeMessage(message);
    for (const plaintext of this.outgoing.encode(encoded)) {
      if (this.closed) throw new Error('secure channel is closed');
      const ciphertext = this.tunnel.noise.encrypt(plaintext);
      await this.transmit(ciphertext);
    }
  }

  /** 控制腿/数据腿帧：顺序到达（可靠 WS），counter 必须与 Noise 接收计数一致。 */
  receive(counter, ciphertext) {
    if (this.closed) return;
    const expected = Number(this.tunnel.noise.receivingCounter());
    if (Number.isSafeInteger(counter) && Number.isSafeInteger(expected) && counter !== expected) {
      throw new Error(`Relay counter out of order (expected ${expected}, got ${counter})`);
    }
    const plaintext = this.tunnel.noise.decrypt(ciphertext);
    const message = this.protocol.decodeMessage(this.incoming.decode(plaintext));
    for (const handler of this.handlers) handler(message);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.incoming.reset();
    this.outgoing.reset();
  }
}

/* $events 兜底（上游 remoteEventsWithFallback）：远端事件源不可用时合成 ready 帧，
 * 保证客户端 $events 流可用（会话列表仍可轮询）。 */
async function* withEventsFallback(source, signal, gateway, log) {
  const iterator = source[Symbol.asyncIterator]();
  let first;
  try {
    first = await iterator.next();
  } catch (error) {
    const failure = failureOf(error, gateway);
    if (failure.code !== 'gateway/service-unavailable') throw error;
    log('$events 远端事件源不可用，使用合成 ready 帧（会话事件将不可用）');
    yield { type: 'ready', clientId: crypto.randomUUID(), host: { home: os.homedir() } };
    await new Promise((resolve) => {
      if (signal.aborted) { resolve(); return; }
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
    return;
  }
  try {
    for (let item = first; !item.done; item = await iterator.next()) yield item.value;
  } finally {
    await iterator.return?.();
  }
}

/* ── 注册：轮询凭据就绪 → 自动上线 ── */
function registerOssHost(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' ? opts.home : '';
  const dir = path.join(home, 'device-control');
  setCoreModules(opts.coreDir);
  const credentialFile = path.join(dir, 'oss-credentials.json');
  const identityFile = path.join(dir, 'oss-identity.json');
  const hostPeerFile = path.join(dir, 'oss-host-peer.json');
  const stateFile = path.join(dir, 'oss-host-state.json');

  /* 日志环：sandbox 内的 oss-host.log 外壳读不到，这里保留最近 30 行经
     /dshm-oss/api/host/state 暴露（面板轮询→ARKWEB-CONSOLE→hilog 可取证）。 */
  const logRing = [];
  const log = (message) => {
    try {
      logRing.push(String(message));
      if (logRing.length > 30) logRing.shift();
      const line = `[${new Date().toISOString()}] ${message}\n`;
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, 'oss-host.log'), line);
    } catch (e) { /* 日志失败不影响主流程 */ }
  };

  let control = null;
  let pollTimer = null;

  const persistState = () => {
    if (control === null) return;
    try { writeJson(stateFile, { at: Date.now(), ...control.state() }); } catch (e) { /* 忽略 */ }
  };

  const resolveGateway = () => {
    try {
      const gateway = typeof ctx.get === 'function' ? ctx.get('typertGateway') : undefined;
      if (gateway !== undefined && gateway !== null
        && typeof gateway.dispatchRpc === 'function' && typeof gateway.openWireStream === 'function') {
        return gateway;
      }
    } catch (e) { /* 服务未就绪 */ }
    return null;
  };

  const startControl = async () => {
    /* B 路：自研宿主凭据缺失时，先采纳插件 host 存储里的官方配对身份/凭据。 */
    try { await adoptHostFromPlugin({ home, log }); } catch (e) { /* 忽略 */ }
    const credentials = readJson(credentialFile);
    const identity = readJson(identityFile);
    const peerInfo = readJson(hostPeerFile);
    const hostCredentials = credentials && credentials.host;
    const mobile = peerInfo && peerInfo.mobile;
    if (!hostCredentials || !hostCredentials.tokens || !hostCredentials.tokens.accessToken) return;
    if (!identity || typeof identity.privateDer !== 'string' || typeof identity.publicKey !== 'string') return;
    if (!mobile || typeof mobile.deviceId !== 'string' || typeof mobile.identityKey !== 'string') return;
    if (!peerInfo.origin || !/^https:\/\//.test(peerInfo.origin)) return;
    const gateway = resolveGateway();
    if (gateway === null) {
      log('typertGateway 服务未就绪，等待重试');
      return;
    }
    const rawPrivate = Buffer.from(identity.privateDer, 'base64url').subarray(-32).toString('base64url');
    // 令牌刷新（与 dshm-oss-connect 客户端侧同款端点）：成功后同步落盘与内存副本。
    const tokensRef = hostCredentials.tokens;
    const refreshAccessToken = async () => {
      const fileCredentials = readJson(credentialFile);
      const fileHost = fileCredentials && fileCredentials.host;
      if (!fileHost || !fileHost.tokens || !fileHost.tokens.refreshToken) {
        throw new Error('设备凭据已过期，请重新扫码配对');
      }
      const response = await fetch(peerInfo.origin + '/api/v1/auth/refresh', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId: hostCredentials.device.deviceId, refreshToken: fileHost.tokens.refreshToken }),
        signal: AbortSignal.timeout(20000),
      });
      const json = await response.json().catch(() => null);
      if (response.status !== 200 || !json || typeof json.accessToken !== 'string') {
        throw new Error('刷新设备凭据失败，请重新扫码配对');
      }
      /* 写回前重读并只合并 tokens：刷新期间若被 reset/unbind 删除，绝不能把旧快照写回。 */
      const freshAll = readJson(credentialFile);
      const freshHost = freshAll && freshAll.host;
      if (!freshHost || !freshHost.tokens) {
        throw new Error('刷新期间设备凭据已被解除绑定，放弃写回');
      }
      freshHost.tokens = json;
      writeJson(credentialFile, freshAll);
      Object.assign(tokensRef, json); // OssHostControl 持有同一 tokens 对象
      return json.accessToken;
    };
    let deviceName = String(opts.deviceName || process.env.DSHM_DEVICE_NAME || '').trim();
    if (deviceName.length === 0) {
      try {
        deviceName = os.hostname && os.hostname() !== 'localhost' ? os.hostname() : '';
      } catch (e) { deviceName = ''; }
    }
    if (deviceName.length === 0) deviceName = 'DSHM';
    let coreVersion = '';
    try {
      const coreMeta = readJson(path.join(path.dirname(CORE_MODULES), 'dshm-core.json'));
      if (coreMeta && typeof coreMeta.coreVersion === 'string') coreVersion = coreMeta.coreVersion;
    } catch (e) { coreVersion = ''; }
    if (coreVersion.length === 0) coreVersion = String(process.env.DSHM_CORE_VERSION || '');
    const hostInfo = () => ({
      protocolVersion: 1,
      name: deviceName,
      coreVersion,
      capabilities: ['session', 'workspace', 'stream'],
      deviceId: identity.deviceId,
    });
    control = new OssHostControl({
      origin: peerInfo.origin,
      identity: { deviceId: identity.deviceId, publicKey: identity.publicKey, rawPrivate },
      credentials: { device: hostCredentials.device, tokens: hostCredentials.tokens },
      peerInfo: { deviceId: mobile.deviceId, identityKey: mobile.identityKey, name: mobile.name || '' },
      gateway,
      hostInfo,
      refreshAccessToken,
      onState: persistState,
      log,
    });
    /* A 路（2026-12-10 裁决）：宿主控制连接由上游插件接管（同一 deviceId 双宿主会互踢
     * CONNECTION_REPLACED）。仅保留状态查询；需要回退自研宿主时置 DSHM_OSS_LEGACY_HOST=1。 */
    if (process.env.DSHM_OSS_LEGACY_HOST !== '0') {
      void control.start();
      log('受控端自动上线（自研宿主回退模式）：开始连接控制服务器 ' + peerInfo.origin);
    } else {
      log('受控端自动上线由官方插件接管（A 路），自研宿主不发起控制连接');
    }
  };

  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return null;

  /* 插件存储诊断（脱敏、紧凑≤240字符，受 host/state 响应体 400 字符截断约束）：
   * root=…/servers/<scope6>/<role>=files+凭据关键标志，定位「门户误判仅被控」读到了哪份存储。 */
  const summarizePluginStorage = () => {
    const parts = [];
    const root = path.join(home, 'ds-harness-remote');
    try { parts.push('root=' + fs.readdirSync(root).join(',')); } catch (e) { return 'root=missing'; }
    try {
      for (const scope of fs.readdirSync(path.join(root, 'servers'))) {
        for (const role of fs.readdirSync(path.join(root, 'servers', scope))) {
          const dir = path.join(root, 'servers', scope, role);
          const items = [];
          for (const name of fs.readdirSync(dir)) {
            if (name === 'server-credentials.json') {
              const j = readJson(path.join(dir, name)) || {};
              items.push('cred{m:' + String(j.authorizationMethod || '?') + ',r:' + String(j.pairingRestricted === true) + ',i:' + String(j.inboundOnly === true) + '}');
            } else if (name === 'pairing-host-only.json') {
              items.push('MARK');
            } else if (name === 'trusted-peers.json') {
              const j = readJson(path.join(dir, name)) || {};
              items.push('peers:' + String(Array.isArray(j.peers) ? j.peers.length : -1));
            } else {
              items.push(name);
            }
          }
          parts.push(scope.slice(0, 6) + '/' + role + '=' + items.join('|'));
        }
      }
    } catch (e) { parts.push('servers=missing'); }
    return parts.join(' ').slice(0, 240);
  };
  const sendJson = (response, status, body) => {
    if (response.destroyed) return;
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  const loopback = (request) => {
    const host = String(request.headers.host || '');
    return /^127\.0\.0\.1:\d+$/.test(host)
      && ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)
      && (!request.headers.origin || request.headers.origin === `http://${host}`);
  };

  ctx.webServer.register({
    kind: 'exact', path: '/dshm-oss/api/host/state', auth: 'required',
    handler: async (request, response) => {
      if (!loopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      try {
        const peerInfo = readJson(hostPeerFile);
        const mobile = peerInfo && peerInfo.mobile ? peerInfo.mobile : null;
        const body = {
          ok: true,
          running: control !== null,
          ...(control === null ? {} : control.state()),
          credentialsReady: (() => { const c = readJson(credentialFile); return !!(c && c.host && c.host.tokens && c.host.tokens.accessToken); })(),
          peer: mobile === null ? null : { deviceId: mobile.deviceId, name: mobile.name || mobile.deviceId },
          origin: peerInfo && peerInfo.origin ? peerInfo.origin : null,
          logTail: logRing.slice(-12),
          pluginStorage: summarizePluginStorage(),
        };
        sendJson(response, 200, body);
      } catch (e) {
        sendJson(response, 200, { ok: false, error: String(e && e.message ? e.message : e) });
      }
    },
  });

  /* 被远程端「复制配对链接」：读取官方插件 host 配对状态（host-pairing.json）里的
   * scanSecret，生成 qrFormat=fragment-ticket-v1 的链接文本，供无摄像头设备（PC）粘贴。 */
  ctx.webServer.register({
    kind: 'exact', path: '/dshm-oss/api/pair-link', auth: 'required',
    handler: async (request, response) => {
      if (!loopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      const links = [];
      try {
        const root = path.join(home, 'ds-harness-remote', 'servers');
        for (const scope of fs.readdirSync(root)) {
          const saved = readJson(path.join(root, scope, 'host', 'host-pairing.json'));
          if (!saved || typeof saved.serverUrl !== 'string' || !saved.session) continue;
          if (typeof saved.session.scanSecret !== 'string') continue;
          if (typeof saved.session.expiresAt === 'number' && saved.session.expiresAt <= Date.now()) continue;
          links.push({ link: saved.serverUrl + '/pair#v1.' + saved.session.scanSecret, expiresAt: saved.session.expiresAt, state: saved.state });
        }
      } catch (e) { /* 无配对状态 */ }
      links.sort((a, b) => (b.expiresAt || 0) - (a.expiresAt || 0));
      sendJson(response, 200, { ok: true, link: links.length > 0 ? links[0].link : '', expiresAt: links.length > 0 ? links[0].expiresAt : null });
    },
  });
  /* 重置 Remote 状态（2026-12-10 用户裁决：配对逻辑完全交还官方 UI）：
   * 删除插件存储（含身份/凭据/配对状态）与自研 device-control 的 oss-* 文件；
   * 删除前尽力用发现的旧凭据在服务器撤销本设备（清服务器侧绑定）。需重启应用生效。 */
  ctx.webServer.register({
    kind: 'exact', path: '/dshm-oss/api/reset', auth: 'required',
    handler: async (request, response) => {
      if (!loopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      try {
        if (control !== null) { try { void control.stop(); } catch (e) { /* 忽略 */ } control = null; }
        const revoked = [];
        const root = path.join(home, 'ds-harness-remote');
        try {
          const serversDir = path.join(root, 'servers');
          for (const scope of fs.readdirSync(serversDir)) {
            for (const role of fs.readdirSync(path.join(serversDir, scope))) {
              const roleDir = path.join(serversDir, scope, role);
              const cred = readJson(path.join(roleDir, 'server-credentials.json'));
              if (cred && typeof cred.accessToken === 'string' && typeof cred.serverUrl === 'string' && /^https:\/\//.test(cred.serverUrl)) {
                try {
                  const res = await fetch(cred.serverUrl + '/api/v1/devices/self', {
                    method: 'DELETE', headers: { authorization: 'Bearer ' + cred.accessToken },
                    signal: AbortSignal.timeout(15000),
                  });
                  revoked.push(role + ':' + res.status);
                } catch (e) { revoked.push(role + ':network-error'); }
              }
            }
          }
        } catch (e) { /* 无插件存储 */ }
        try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
        for (const name of ['oss-identity.json', 'oss-credentials.json', 'oss-host-peer.json',
          'oss-pair-state.json', 'oss-host-state.json', 'oss-stack.json']) {
          try { fs.rmSync(path.join(dir, name), { force: true }); } catch (e) { /* 忽略 */ }
        }
        log('已重置 Remote 状态（服务器撤销：' + revoked.join(',') + '），请重启应用');
        sendJson(response, 200, { ok: true, revoked });
      } catch (e) {
        sendJson(response, 200, { ok: false, error: String(e && e.message ? e.message : e) });
      }
    },
  });

  /* 解除绑定（2026-12-10 用户要求）：清自研配对状态 + 上游插件该角色的凭据/信任/配对残留，
   * 使官方 Remote 可重新生成配对二维码（同一身份保留，device.json/key 不动）。 */
  ctx.webServer.register({
    kind: 'exact', path: '/dshm-oss/api/unbind', auth: 'required',
    handler: async (request, response) => {
      if (!loopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      try {
        if (control !== null) { try { void control.stop(); } catch (e) { /* 忽略 */ } control = null; }
        let bodyText = '';
        for await (const chunk of request) { bodyText += chunk; if (bodyText.length > 4096) throw new Error('body too large'); }
        const body = bodyText.length > 0 ? JSON.parse(bodyText) : {};
        const side = body.side === 'client' ? 'client' : 'host';
        const statePath = path.join(dir, 'oss-pair-state.json');
        const peerInfoBefore = readJson(hostPeerFile) || {};
        const pairStateBefore = readJson(statePath) || {};
        const origin = (typeof peerInfoBefore.origin === 'string' && peerInfoBefore.origin)
          || (pairStateBefore[side] && typeof pairStateBefore[side].origin === 'string' ? pairStateBefore[side].origin : '');
        // 0) 服务器侧解绑：用本机该侧设备令牌撤销自身注册（服务器返回 PAIRING_DEVICE_CONFLICT
        //    时，仅删本地存储不够——必须先让服务器删掉本设备记录/绑定）。
        let revoked = null;
        const credentials = readJson(credentialFile) || {};
        const sideCred = credentials[side];
        const sideToken = sideCred && sideCred.tokens && typeof sideCred.tokens.accessToken === 'string'
          ? sideCred.tokens.accessToken : '';
        if (sideToken.length > 0 && /^https:\/\//.test(origin)) {
          try {
            const response = await fetch(origin + '/api/v1/devices/self', {
              method: 'DELETE',
              headers: { authorization: 'Bearer ' + sideToken },
              signal: AbortSignal.timeout(15000),
            });
            revoked = response.status;
          } catch (e) { revoked = 'network-error'; }
        }
        // 1) 自研配对状态
        delete credentials[side];
        writeJson(credentialFile, credentials);
        if (side === 'host') { try { fs.rmSync(hostPeerFile, { force: true }); } catch (e) { /* 忽略 */ } }
        pairStateBefore[side] = null;
        writeJson(statePath, pairStateBefore);
        // 2) 插件该角色存储：直接扫描 servers/<scope>/<role>（不依赖我们的配对状态 origin——
        //    第一次解绑删掉 oss-host-peer.json 后 origin 为空，旧实现因此从未清理插件存储，
        //    旧身份/凭据仍在服务器与本地，导致官方配对一直 PAIRING_DEVICE_CONFLICT）。
        const root = path.join(home, 'ds-harness-remote');
        try {
          const serversDir = path.join(root, 'servers');
          for (const scope of fs.readdirSync(serversDir)) {
            const roleDir = path.join(serversDir, scope, side);
            if (!fs.existsSync(roleDir)) continue;
            // 用插件存储里的旧凭据在服务器撤销本设备（DELETE /devices/self）
            const pluginCred = readJson(path.join(roleDir, 'server-credentials.json'));
            const pluginToken = pluginCred && typeof pluginCred.accessToken === 'string' ? pluginCred.accessToken : '';
            const pluginOrigin = pluginCred && typeof pluginCred.serverUrl === 'string' ? pluginCred.serverUrl : '';
            if (pluginToken.length > 0 && /^https:\/\//.test(pluginOrigin)) {
              try {
                const response = await fetch(pluginOrigin + '/api/v1/devices/self', {
                  method: 'DELETE',
                  headers: { authorization: 'Bearer ' + pluginToken },
                  signal: AbortSignal.timeout(15000),
                });
                revoked = revoked !== null ? revoked : response.status;
              } catch (e) { /* 网络失败：继续本地清理 */ }
            }
            const names = side === 'host'
              ? ['server-credentials.json', 'trusted-peers.json', 'pairing-host-only.json',
                'host-pairing.json', 'authorization-generation.json', 'server-credentials.json.refresh-lock',
                'device.json', 'device.key']
              : ['server-credentials.json', 'trusted-peers.json', 'pairing-host-only.json',
                'host-pairing.json', 'authorization-generation.json', 'server-credentials.json.refresh-lock'];
            for (const name of names) {
              try { fs.rmSync(path.join(roleDir, name), { force: true }); } catch (e) { /* 忽略 */ }
            }
            log('已清理插件 ' + side + ' 存储：' + scope + '（服务器撤销：' + String(revoked) + '）');
          }
        } catch (e) { /* servers 目录不存在 */ }
        log('已解除绑定（' + side + '），等待重新配对');
        sendJson(response, 200, { ok: true, side, origin, revoked });
      } catch (e) {
        sendJson(response, 200, { ok: false, error: String(e && e.message ? e.message : e) });
      }
    },
  });

  // 凭据就绪轮询：绑定成功（host 凭据落盘）即自动上线，不提供任何连接 UI。
  pollTimer = setInterval(() => {
    if (control !== null) return;
    try { startControl(); } catch (e) { log('自动上线异常：' + String(e && e.message ? e.message : e)); }
  }, 5000);
  pollTimer.unref?.();
  try { startControl(); } catch (e) { log('自动上线异常：' + String(e && e.message ? e.message : e)); }

  return {
    close() {
      if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
      if (control !== null) void control.stop();
    },
  };
}

module.exports = { registerOssHost };
