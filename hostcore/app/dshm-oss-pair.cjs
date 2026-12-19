'use strict';
/*
 * 开源方案（ds-harness-remote）· 自研配对链路（2026-12-09 用户裁决：自研完整客户端，开源/原生双档并存）。
 *
 * 本模块只负责 **device-pairing-v1** 的配对（免登录）：
 *   · 受控端：POST /dshm-oss/api/host/create  → 在服务器创建配对会话，返回配对二维码；
 *             POST /dshm-oss/api/host/confirm → 用户输入扫码设备上显示的 8 位验证码完成绑定。
 *   · 控制端：POST /dshm-oss/api/pair        → resolve + claim（手机 proof），返回 8 位验证码；
 *             GET  /dshm-oss/api/pair/status  → 轮询绑定状态，completed 后保存设备凭据。
 * 全部凭据只落应用沙箱（0600），不写日志、不出现在 URL。
 *
 * 加密：Node 内置 node:crypto（X25519 ECDH + HKDF-SHA256 + HMAC-SHA256），不依赖第三方库（jitless 可用）。
 * 远程会话的数据通道（Noise IK / Relay / RPC）属于自研客户端后续阶段；本模块只做配对。
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const qrcode = require('./vendor-qrcode.cjs');
const { syncPluginState } = require('./dshm-oss-plugin-bridge.cjs');
const hostStore = require('./dshm-oss-host-store.cjs');
const { getRegistry } = require('./dshm-host-registry.cjs');

const DEFAULT_SERVER = 'https://dsh.r2049.cn';
const TIMEOUT_MS = 20000;

function b64u(buf) { return Buffer.from(buf).toString('base64url'); }
function sha256hex(text) { return crypto.createHash('sha256').update(text, 'utf8').digest('hex'); }

function qrSvg(text, size) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const scale = Math.max(1, Math.floor(size / (n + 8)));
  const dim = (n + 8) * scale;
  let rects = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (q.isDark(r, c)) rects += `<rect x="${(c + 4) * scale}" y="${(r + 4) * scale}" width="${scale}" height="${scale}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}"><rect width="100%" height="100%" fill="#ffffff"/><g fill="#111111">${rects}</g></svg>`;
}

/** 规范化服务器地址：仅接受 https 源（无路径/查询）。 */
function normalizeOrigin(value) {
  try {
    const url = new URL(String(value || DEFAULT_SERVER));
    if (url.protocol !== 'https:') return null;
    return url.origin;
  } catch (e) { return null; }
}

/** X25519 SPKI DER 头（12 字节）：302a300506032b656e032100。 */
const X25519_SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');
function publicKeyFromRaw(raw) {
  return crypto.createPublicKey({ key: Buffer.concat([X25519_SPKI_PREFIX, Buffer.from(raw, 'base64url')]), format: 'der', type: 'spki' });
}
function loadIdentity(dir) {
  const file = path.join(dir, 'oss-identity.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof saved.deviceId === 'string' && typeof saved.privateDer === 'string' && typeof saved.publicKey === 'string') return saved;
  } catch (e) { /* 首次运行：生成 */ }
  /* 该端 Node 不提供 createECDH('x25519')，统一用 generateKeyPairSync + diffieHellman。 */
  const pair = crypto.generateKeyPairSync('x25519', {
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  const identity = {
    deviceId: crypto.randomUUID(),
    privateDer: b64u(pair.privateKey),
    publicKey: b64u(pair.publicKey.subarray(-32)),
  };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(identity), { mode: 0o600 });
  return identity;
}

/** 配对 proof（device-pairing-v1 §私钥持有证明）：HMAC(HKDF(X25519), "POST\npath\nsha256(body)")。 */
function pairingProof(identity, serverPublicKey, sessionId, side, exactPath, bodyText) {
  const shared = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey({ key: Buffer.from(identity.privateDer, 'base64url'), format: 'der', type: 'pkcs8' }),
    publicKey: publicKeyFromRaw(serverPublicKey),
  });
  const proofKey = Buffer.from(crypto.hkdfSync('sha256', shared,
    Buffer.from(sessionId, 'utf8'), Buffer.from('dsh-pairing-v1/' + side, 'utf8'), 32));
  const message = 'POST\n' + exactPath + '\n' + sha256hex(bodyText);
  return crypto.createHmac('sha256', proofKey).update(message, 'utf8').digest('base64url');
}

async function postJson(url, bodyText, headers) {
  const response = await fetch(url, {
    method: 'POST',
    headers: Object.assign({ 'content-type': 'application/json', 'cache-control': 'no-store' }, headers || {}),
    body: bodyText,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let json = null;
  try { json = await response.json(); } catch (e) { json = null; }
  return { status: response.status, json };
}

function registerOssPair(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' && opts.home.length > 0 ? opts.home : '';
  const dir = path.join(home, 'device-control');
  const identity = loadIdentity(dir);
  const stateFile = path.join(dir, 'oss-pair-state.json');
  const credentialFile = path.join(dir, 'oss-credentials.json');
  let state = { host: null, client: null };
  try {
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (saved && typeof saved === 'object') state = { host: saved.host || null, client: saved.client || null };
  } catch (e) { /* 无状态 */ }
  const save = () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(stateFile + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(stateFile + '.tmp', stateFile);
  };
  const saveCredentials = (side, credentials) => {
    let all = {};
    try { all = JSON.parse(fs.readFileSync(credentialFile, 'utf8')) || {}; } catch (e) { all = {}; }
    all[side] = credentials;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(credentialFile + '.tmp', JSON.stringify(all), { mode: 0o600 });
    fs.renameSync(credentialFile + '.tmp', credentialFile);
  };
  /* 受控端绑定成功后保存对端（控制端）设备描述符 + 服务器地址：
   * host 侧 Noise responder 需要 mobile.identityKey（remotePublicKey），
   * connect.incoming 校验需要对端 deviceId/identityKey 钉死。 */
  const hostPeerFile = path.join(dir, 'oss-host-peer.json');
  const saveHostPeer = (origin, mobile, hostDevice) => {
    const peer = {
      origin,
      hostDevice: hostDevice || null,
      mobile: mobile && typeof mobile === 'object' ? {
        deviceId: String(mobile.deviceId || ''),
        name: String(mobile.name || ''),
        identityKey: String(mobile.identityKey || ''),
        platform: String(mobile.platform || ''),
      } : null,
      completedAt: Date.now(),
    };
    if (peer.mobile === null || peer.mobile.deviceId.length === 0 || peer.mobile.identityKey.length === 0) return null;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(hostPeerFile + '.tmp', JSON.stringify(peer), { mode: 0o600 });
    fs.renameSync(hostPeerFile + '.tmp', hostPeerFile);
    return peer;
  };
  /* A 路（2026-12-10 裁决）：配对产物落盘后立即同步到上游插件存储，
   * 官方 Remote UI（dsh.client）免登录即可见/可连已配对设备。 */
  /* 2026-12-10：只有控制端（扫码）配对需要把凭据同步给官方 Remote；受控端出码由官方 UI 负责。 */
  const syncPlugin = () => { void syncPluginState({ home: path.dirname(dir) }).catch(() => undefined); };
  /* 2026-12-19：控制端配对完成后，把主机登记到多主机注册表（凭据按主机单独落 0600 文件）。
   * 旧单主机文件仍保留给旧面板/旧 API 兼容；任何一步失败都不阻断配对本身。 */
  const recordCompletedClient = (pending, credentials) => {
    try {
      if (!pending || !pending.host || !pending.origin || !credentials) return;
      const binding = hostStore.saveHostBinding(home, {
        origin: pending.origin,
        host: pending.host,
        credentials,
      });
      getRegistry(home).upsert({
        id: binding.hostId,
        provider: 'oss',
        remoteDeviceId: binding.host.deviceId,
        defaultName: hostStore.defaultNameOf(binding.host),
        lastKnownStatus: 'unknown',
      });
    } catch (e) { /* 注册表写入失败不影响旧链路配对 */ }
  };
  /* 客户端配对完成改为 node 后台轮询（2026-12-10）：面板关闭后 UI 轮询会停，
   * 手机端永远收不到 completed（DSH Go 同样是 App 内后台完成）。 */
  let clientPollTimer = null;
  const stopClientPoll = () => { if (clientPollTimer !== null) { clearInterval(clientPollTimer); clientPollTimer = null; } };
  const pollClientOnce = async () => {
    const pending = state.client;
    if (pending === null) { stopClientPoll(); return; }
    try {
      const pathName = `/api/v1/device-pairing/sessions/${pending.sessionId}/mobile/status`;
      const bodyText = "{}";
      const proof = pairingProof(identity, pending.serverPublicKey, pending.sessionId, "mobile", pathName, bodyText);
      const { status, json } = await postJson(pending.origin + pathName, bodyText, { "x-dsh-pairing-proof": proof });
      if (status === 404) { state.client = null; save(); stopClientPoll(); return; }
      if (status !== 200 || !json) return;
      if (json.state === "completed" && json.credentials) {
        saveCredentials("client", json.credentials);
        /* 必须先 sync：桥接需要 state.client.origin 与 host 描述符；清空后再同步会 no-origin 跳过
         * （真机 2026-12-10：手机 client/ 目录没有 server-credentials.json 的根因）。 */
        syncPlugin();
        /* 只清会话态、保留 host 描述符：连接阶段 ensureConnection 依赖 state.client.host
         * （真机 2026-12-10：清空后再点连接报“缺少对方 Host 信息”）。 */
        state.client = { ...pending, verificationCode: null, completedAt: Date.now() };
        save();
        recordCompletedClient(pending, json.credentials);
        stopClientPoll();
        return;
      }
      if (["failed", "cancelled", "expired"].includes(json.state)) {
        state.client = null;
        save();
        stopClientPoll();
      }
    } catch (_) { /* 网络失败：下轮再试 */ }
  };
  const startClientPoll = () => {
    stopClientPoll();
    clientPollTimer = setInterval(() => { void pollClientOnce(); }, 2500);
    clientPollTimer.unref?.();
  };
  const hasCredentials = (side) => {
    try {
      const all = JSON.parse(fs.readFileSync(credentialFile, 'utf8')) || {};
      return all[side] !== undefined;
    } catch (e) { return false; }
  };

  const sendJson = (response, status, body) => {
    if (response.destroyed) return;
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  const readBody = async (request) => {
    let text = '';
    for await (const chunk of request) {
      text += chunk.toString('utf8');
      if (Buffer.byteLength(text) > 8192) throw new Error('body too large');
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

  const register = (pathName, auth, handler) => {
    ctx.webServer.register({
      kind: 'exact', path: pathName, auth,
      handler: async (request, response) => {
        if (!loopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
        try {
          if (request.method === 'POST' && !String(request.headers['content-type'] || '').startsWith('application/json')) {
            sendJson(response, 415, { ok: false, error: 'content-type' }); return;
          }
          const bodyText = request.method === 'POST' ? await readBody(request) : '';
          let body = {};
          if (bodyText.length > 0) body = JSON.parse(bodyText);
          const result = await handler(request, body, bodyText);
          sendJson(response, 200, Object.assign({ ok: true }, result));
        } catch (e) {
          sendJson(response, 200, { ok: false, error: String(e && e.message ? e.message : e), code: e && e.code ? e.code : undefined });
        }
      },
    });
  };

  // ── 受控端：创建配对会话 → 出二维码 ──
  register('/dshm-oss/api/host/create', 'required', async (_request, body) => {
    const origin = normalizeOrigin(body.serverUrl || DEFAULT_SERVER);
    if (origin === null) throw new Error('服务器地址必须是 https:// 开头');
    const payload = {
      v: 1,
      device: { deviceId: identity.deviceId, name: 'DSHM', role: 'host', platform: 'ohos', identityKey: identity.publicKey },
    };
    const bodyText = JSON.stringify(payload);
    const { status, json } = await postJson(origin + '/api/v1/device-pairing/sessions', bodyText);
    if (status !== 200 || !json || typeof json.sessionId !== 'string') {
      throw new Error(`创建配对会话失败（HTTP ${status}${json && json.error ? '：' + json.error.code : ''}）`);
    }
    state.host = {
      origin,
      sessionId: json.sessionId,
      serverPublicKey: json.serverPublicKey,
      scanSecret: json.scanSecret,
      expiresAt: json.expiresAt,
      hostDevice: json.host || null,
    };
    save();
    const qrText = `${origin}/pair#v1.${json.scanSecret}`;
    return { sessionId: json.sessionId, expiresAt: json.expiresAt, qrText, qrSvg: qrSvg(qrText, 260), host: json.host || null };
  });

  register('/dshm-oss/api/host/confirm', 'required', async (_request, body) => {
    const pending = state.host;
    if (pending === null) throw new Error('请先生成配对二维码');
    const code = String(body.verificationCode || '').trim();
    if (!/^\d{8}$/.test(code)) throw new Error('请输入对方设备上显示的 8 位验证码');
    const pathName = `/api/v1/device-pairing/sessions/${pending.sessionId}/host/confirm`;
    const payload = { submissionId: crypto.randomUUID(), verificationCode: code };
    const bodyText = JSON.stringify(payload);
    const proof = pairingProof(identity, pending.serverPublicKey, pending.sessionId, 'host', pathName, bodyText);
    const { status, json } = await postJson(pending.origin + pathName, bodyText, { 'x-dsh-pairing-proof': proof });
    if (status !== 200 || !json) throw new Error(`确认失败（HTTP ${status}${json && json.error ? '：' + json.error.code : ''}）`);
    if (json.state === 'completed' && json.credentials) {
      saveCredentials('host', json.credentials);
      saveHostPeer(pending.origin, json.mobile, pending.hostDevice);
    }
    if (json.state === 'failed') state.host = null;
    save();
    return { state: json.state, failureReason: json.failureReason || null, mobile: json.mobile || null };
  });

  register('/dshm-oss/api/host/status', 'required', async () => {
    const pending = state.host;
    if (pending === null) return { state: 'none' };
    const pathName = `/api/v1/device-pairing/sessions/${pending.sessionId}/host/status`;
    const bodyText = '{}';
    const proof = pairingProof(identity, pending.serverPublicKey, pending.sessionId, 'host', pathName, bodyText);
    const { status, json } = await postJson(pending.origin + pathName, bodyText, { 'x-dsh-pairing-proof': proof });
    if (status === 404) { state.host = null; save(); return { state: 'expired' }; }
    if (status !== 200 || !json) throw new Error(`查询失败（HTTP ${status}）`);
    if (json.state === 'completed' && json.credentials) {
      saveCredentials('host', json.credentials);
      saveHostPeer(pending.origin, json.mobile, pending.hostDevice);
    }
    if (['completed', 'failed', 'cancelled', 'expired'].includes(json.state)) {
      if (json.state !== 'completed') state.host = null;
      save();
    }
    return { state: json.state, failureReason: json.failureReason || null, expiresAt: json.expiresAt || null, mobile: json.mobile || null };
  });

  // ── 控制端：解析扫码 → resolve → claim → 返回 8 位验证码 ──
  register('/dshm-oss/api/pair', 'required', async (_request, body) => {
    const text = String(body.qrText || '').trim();
    const match = /^(https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?)\/pair#v1\.([A-Za-z0-9_-]{43})$/.exec(text);
    if (match === null) throw new Error('不是有效的配对二维码（需 https://<服务器>/pair#v1.<43 字符>）');
    const origin = match[1];
    const ticket = match[2];
    const resolveBody = JSON.stringify({ ticket });
    const resolved = await postJson(origin + '/api/v1/device-pairing/resolve', resolveBody);
    if (resolved.status !== 200 || !resolved.json || typeof resolved.json.sessionId !== 'string') {
      throw new Error(`配对码无效或已过期（HTTP ${resolved.status}）`);
    }
    const info = resolved.json;
    if (info.v !== 1 || info.scanSecret !== ticket) throw new Error('服务器返回的配对信息不一致');
    const sessionId = info.sessionId;
    const claimPath = `/api/v1/device-pairing/sessions/${sessionId}/claim`;
    const claimPayload = {
      scanSecret: info.scanSecret,
      device: { deviceId: identity.deviceId, name: 'DSHM', role: 'client', platform: 'ohos', identityKey: identity.publicKey },
    };
    const claimBody = JSON.stringify(claimPayload);
    const proof = pairingProof(identity, info.serverPublicKey, sessionId, 'mobile', claimPath, claimBody);
    const claimed = await postJson(origin + claimPath, claimBody, { 'x-dsh-pairing-proof': proof });
    if (claimed.status !== 200 || !claimed.json) throw new Error(`领取验证码失败（HTTP ${claimed.status}）`);
    state.client = {
      origin,
      sessionId,
      serverPublicKey: info.serverPublicKey,
      expiresAt: claimed.json.expiresAt || info.expiresAt,
      verificationCode: claimed.json.verificationCode || null,
      host: info.host || null,
    };
    save();
    startClientPoll();
    return {
      sessionId,
      verificationCode: claimed.json.verificationCode || null,
      expiresAt: state.client.expiresAt,
      host: info.host || null,
      origin,
    };
  });

  register('/dshm-oss/api/pair/status', 'required', async () => {
    const pending = state.client;
    if (pending === null) return { state: 'none' };
    const pathName = `/api/v1/device-pairing/sessions/${pending.sessionId}/mobile/status`;
    const bodyText = '{}';
    const proof = pairingProof(identity, pending.serverPublicKey, pending.sessionId, 'mobile', pathName, bodyText);
    const { status, json } = await postJson(pending.origin + pathName, bodyText, { 'x-dsh-pairing-proof': proof });
    if (status === 404) { state.client = null; save(); return { state: 'expired' }; }
    if (status !== 200 || !json) throw new Error(`查询失败（HTTP ${status}）`);
    if (json.state === 'completed' && json.credentials) {
      saveCredentials('client', json.credentials);
      syncPlugin();
      recordCompletedClient(pending, json.credentials);
    }
    if (['completed', 'failed', 'cancelled', 'expired'].includes(json.state)) {
      if (json.state !== 'completed') state.client = null;
      save();
    }
    return { state: json.state, failureReason: json.failureReason || null };
  });

  register('/dshm-oss/api/state', 'required', async () => {
    let stack = null;
    try { stack = JSON.parse(fs.readFileSync(path.join(dir, 'oss-stack.json'), 'utf8')); } catch (e) { stack = null; }
    let hostPeer = null;
    try { hostPeer = JSON.parse(fs.readFileSync(hostPeerFile, 'utf8')); } catch (e) { hostPeer = null; }
    return ({
    identity: { deviceId: identity.deviceId, publicKey: identity.publicKey },
    host: state.host === null ? null : { sessionId: state.host.sessionId, expiresAt: state.host.expiresAt },
    client: state.client === null ? null : { sessionId: state.client.sessionId, expiresAt: state.client.expiresAt },
    credentials: { host: hasCredentials('host'), client: hasCredentials('client') },
    hostPeer: hostPeer === null ? null : {
      origin: hostPeer.origin,
      mobile: hostPeer.mobile,
      completedAt: hostPeer.completedAt,
    },
    stack,
    });
  });

  /* 启动时若存在未完成的客户端配对，恢复后台轮询（App 重启后也能完成）。 */
  if (state.client !== null) startClientPoll();

  return { close() { stopClientPoll(); } };
}

module.exports = { registerOssPair, pairingProof, normalizeOrigin, qrSvg, DEFAULT_SERVER };
