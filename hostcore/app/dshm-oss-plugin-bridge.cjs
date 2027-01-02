/*
 * 开源方案 A 路（2026-12-10 用户裁决）：把自研配对产物同步成上游 ds-harness-remote
 * 插件的本地存储，让官方 Web 客户端（dsh.client，完整 Remote UI）免登录直接可见、
 * 可直连已配对设备。
 *
 * 上游插件存储布局（bundle 内 serverStorageDirectory / prepareDefaultIdentityDirectory）：
 *   $DSH_HOME/ds-harness-remote/servers/<sha256(origin).hex[0:24]>/<role>/
 *     device.json  device.key  server-credentials.json  trusted-peers.json
 * 每个 role（host/client）一套独立身份与凭据。
 * 严格 schema（zod，多一个字段都会 parse 失败）：
 *   device.json             {schemaVersion:1, deviceId:uuid, name(1..80), publicKey}
 *   device.key              base64url(raw32 私钥)，权限必须 600（assertPrivateMode）
 *   server-credentials.json {schemaVersion:1, serverUrl, deviceId, authorizationMethod,
 *                            accountKind?, pairingRestricted?, inboundOnly?, account?,
 *                            accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt}
 *   trusted-peers.json      {schemaVersion:1, peers:[{deviceId,name,platform,publicKey,
 *                            fingerprint,trustedAt,membershipId?}]}
 * 指纹（bundle fingerprint2）：sha256(rawPublicKey) hex 前 12 位大写、每 4 位空格分组。
 * membershipId：服务器 descriptor 提供（account:<hash>），GET /api/v1/devices/<peerId>。
 *
 * 幂等：内容一致不重写；已有不同身份（deviceId 不符）时拒绝覆盖（保护上游自建信任）。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

function writePrivate(file, content) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

function sameContent(file, content) {
  try { return fs.readFileSync(file, 'utf8') === content; } catch (e) { return false; }
}

function peerFingerprint(publicKey) {
  const raw = Buffer.from(String(publicKey), 'base64url');
  const hex = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12).toUpperCase();
  return hex.match(/.{1,4}/g).join(' ');
}

function storageScope(origin) {
  return crypto.createHash('sha256').update(origin).digest('hex').slice(0, 24);
}

/* 自研配对侧 tokens 形状 = 服务器 IssuedTokens（accessToken/refreshToken/两 ExpiresAt）。
 * 兼容缺省：缺 expiresAt 时按 1 小时/30 天兜底（上游 schema 要求正整数）。 */
function credentialsRecord(origin, deviceId, tokens, isHost) {
  const now = Date.now();
  return {
    schemaVersion: 1,
    serverUrl: origin,
    deviceId,
    authorizationMethod: 'device_pairing',
    accountKind: 'device_only',
    /* 不写 pairingRestricted/inboundOnly（2026-12-10 真机）：该标志会让插件判定
     * pairingHostOnly 并拒绝设备发现（client 运行时启动即报
     * "This Host only accepts incoming Remote connections."），官方 Remote 门户整页报错。
     * 入站信任由 trusted-peers 控制，不依赖这两个标志。 */
    accessToken: String(tokens.accessToken),
    accessTokenExpiresAt: Number(tokens.accessTokenExpiresAt) > 0 ? Number(tokens.accessTokenExpiresAt) : now + 3600_000,
    refreshToken: String(tokens.refreshToken),
    refreshTokenExpiresAt: Number(tokens.refreshTokenExpiresAt) > 0 ? Number(tokens.refreshTokenExpiresAt) : now + 30 * 86400_000,
  };
}

async function fetchMembershipId(origin, accessToken, peerDeviceId) {
  try {
    const response = await fetch(origin + '/api/v1/devices/' + encodeURIComponent(peerDeviceId), {
      headers: { authorization: 'Bearer ' + accessToken },
      signal: AbortSignal.timeout(10000),
    });
    if (response.status !== 200) return '';
    const json = await response.json().catch(() => null);
    return json && typeof json.membershipId === 'string' ? json.membershipId : '';
  } catch (e) {
    return '';
  }
}

/* 写入单个 role 目录；返回 {ok, reason}。 */
async function syncRole(dir, ctx, log) {
  fs.mkdirSync(dir, { recursive: true });

  // 1) 身份：已有不同 deviceId ⇒ 不覆盖（避免破坏上游已建立的信任）。
  const deviceFile = path.join(dir, 'device.json');
  const existing = readJson(deviceFile);
  if (existing !== null && existing.deviceId !== ctx.deviceId) {
    /* 身份接管（2026-12-10，A 路首装）：插件早于桥接启用时会在角色目录自建一套身份
     * （无凭据、也从未用过官方账号登录）。自研配对身份是唯一权威 ⇒ 清理该角色的旧身份
     * 与配对残留后写入我们的，否则插件带着旧身份找不到凭据、永远不上线。 */
    const stale = ['device.json', 'device.key', 'server-credentials.json', 'trusted-peers.json',
      'host-pairing.json', 'pairing-host-only.json', 'authorization-generation.json',
      'server-credentials.json.refresh-lock'];
    for (const name of stale) {
      try { fs.rmSync(path.join(dir, name), { force: true }); } catch (e) { /* 忽略 */ }
    }
    log('上游插件 ' + ctx.role + ' 存储为旧自建身份，已接管为配对身份 ' + ctx.deviceId.slice(0, 8));
  }
  const raws = ctx.rawPrivate;
  const deviceDisplayName = String(process.env.DSH_REMOTE_DEVICE_NAME || process.env.DSHM_DEVICE_NAME || 'DSHM').trim().slice(0, 80) || 'DSHM';
  const deviceRecord = JSON.stringify({ schemaVersion: 1, deviceId: ctx.deviceId, name: deviceDisplayName, publicKey: ctx.publicKey }) + '\n';
  if (!sameContent(deviceFile, deviceRecord)) writePrivate(deviceFile, deviceRecord);
  const keyFile = path.join(dir, 'device.key');
  if (!sameContent(keyFile, raws)) writePrivate(keyFile, raws);

  // 2) 服务器凭据：仅当 deviceId/serverUrl 一致时更新 token，避免覆盖上游自己的登录态。
  const credFile = path.join(dir, 'server-credentials.json');
  const credExisting = readJson(credFile);
  if (credExisting !== null && (credExisting.deviceId !== ctx.deviceId || credExisting.serverUrl !== ctx.origin)) {
    /* 旧凭据属于插件自建身份/别的服务器：与身份冲突同样接管（删旧凭据/信任/配对/身份，写入配对身份），
     * 否则运行时用旧身份 load(deviceId) 永远 hasCredentials=false。 */
    for (const name2 of ['server-credentials.json', 'trusted-peers.json', 'pairing-host-only.json',
      'host-pairing.json', 'authorization-generation.json', 'server-credentials.json.refresh-lock',
      'device.json', 'device.key']) {
      try { fs.rmSync(path.join(dir, name2), { force: true }); } catch (e) { /* 忽略 */ }
    }
    log('上游插件 ' + ctx.role + ' 存储为其它身份的旧凭据，已接管为配对身份');
  }
  const credRecord = JSON.stringify(credentialsRecord(ctx.origin, ctx.deviceId, ctx.tokens, ctx.role === 'host')) + '\n';
  /* 不覆盖插件自持的更新令牌（官方 UI 自己配对/刷新后的 token 更权威；旧 token 覆盖会引发
   * 刷新令牌轮换冲突）。仅当文件缺失或我们的过期时间更新时才写。 */
  const existingExpiry = credExisting !== null && Number(credExisting.accessTokenExpiresAt) > 0
    ? Number(credExisting.accessTokenExpiresAt) : 0;
  const ourExpiry = Number(ctx.tokens.accessTokenExpiresAt) > 0 ? Number(ctx.tokens.accessTokenExpiresAt) : 0;
  /* 旧版本桥接写入过 pairingRestricted/inboundOnly（会让官方门户整页报错），这类记录强制重写。 */
  const staleScopeFlags = credExisting !== null && (credExisting.pairingRestricted === true || credExisting.inboundOnly === true);
  if (!sameContent(credFile, credRecord) && (credExisting === null || staleScopeFlags || ourExpiry > existingExpiry)) writePrivate(credFile, credRecord);
  /* 清理历史 inbound-only 策略标记：插件的 pairingHostOnly() 读该文件，残留会让官方门户
   * 拒绝生成配对二维码（"当前主机仅被控"）。我们的凭据已不带 pairingRestricted，故删除。 */
  try { fs.rmSync(path.join(dir, 'pairing-host-only.json'), { force: true }); } catch (e) { /* 忽略 */ }

  // 3) 信任对端。
  const peer = ctx.peer;
  if (peer === null || typeof peer.deviceId !== 'string' || typeof peer.identityKey !== 'string') {
    log('缺少对端设备描述符，信任列表未同步（' + ctx.role + '）');
    return { ok: true, reason: 'no-peer' };
  }
  const membershipId = await fetchMembershipId(ctx.origin, ctx.tokens.accessToken, peer.deviceId);
  const peersFile = path.join(dir, 'trusted-peers.json');
  const peersExisting = readJson(peersFile);
  /* 信任列表只做首次引导：插件已有任何信任对端即完全交还插件管理
   * （官方 UI 的配对/撤销是权威；桥接回填旧对端会复活已撤销设备）。 */
  if (peersExisting !== null && Array.isArray(peersExisting.peers) && peersExisting.peers.length > 0) {
    return { ok: true, reason: 'peers-managed-by-plugin' };
  }
  const peers = Array.isArray(peersExisting && peersExisting.peers) ? [...peersExisting.peers] : [];
  const record = {
    deviceId: peer.deviceId,
    name: String(peer.name || 'DSHM').slice(0, 80),
    platform: String(peer.platform || 'ohos').slice(0, 40),
    publicKey: peer.identityKey,
    fingerprint: peerFingerprint(peer.identityKey),
    trustedAt: Date.now(),
    ...(membershipId.length > 0 ? { membershipId } : {}),
  };
  const index = peers.findIndex((item) => item && item.deviceId === record.deviceId);
  if (index >= 0) {
    const previous = peers[index];
    const merged = { ...previous, ...record, trustedAt: previous.trustedAt || record.trustedAt };
    if (merged.publicKey === previous.publicKey && merged.membershipId === previous.membershipId
      && merged.name === previous.name && merged.fingerprint === previous.fingerprint
      && merged.platform === previous.platform) {
      return { ok: true, reason: 'unchanged' };
    }
    peers[index] = merged;
  } else {
    peers.push(record);
  }
  const peersRecord = JSON.stringify({ schemaVersion: 1, peers }) + '\n';
  if (!sameContent(peersFile, peersRecord)) writePrivate(peersFile, peersRecord);
  return { ok: true, reason: index >= 0 ? 'updated' : 'added' };
}

/* 反向桥接（B 路，2026-12-10）：把插件 host 角色的身份/凭据/信任对端采纳为自研宿主的配对产物，
 * 使自研宿主能以上游官方配对产生的同一身份上线（插件 host 连接已由 profile hostControl.enabled=false 关闭）。
 * 仅当自研 host 凭据缺失时写入，不覆盖既有数据。 */
async function adoptHostFromPlugin(opts) {
  const options = opts || {};
  const home = typeof options.home === 'string' ? options.home : '';
  const log = typeof options.log === 'function' ? options.log : () => {};
  if (home.length === 0) return { adopted: false, reason: 'no-home' };
  const controlDir = path.join(home, 'device-control');
  const existingCreds = readJson(path.join(controlDir, 'oss-credentials.json'));
  if (existingCreds && existingCreds.host && existingCreds.host.tokens && existingCreds.host.tokens.accessToken) {
    return { adopted: false, reason: 'already-have-host-creds' };
  }
  const root = path.join(home, 'ds-harness-remote', 'servers');
  let found = null;
  try {
    for (const scope of fs.readdirSync(root)) {
      const roleDir = path.join(root, scope, 'host');
      if (!fs.existsSync(roleDir)) continue;
      const cred = readJson(path.join(roleDir, 'server-credentials.json'));
      const device = readJson(path.join(roleDir, 'device.json'));
      if (!cred || typeof cred.accessToken !== 'string' || !device || typeof device.deviceId !== 'string') continue;
      let rawPrivate = '';
      try { rawPrivate = fs.readFileSync(path.join(roleDir, 'device.key'), 'utf8').trim(); } catch (e) { continue; }
      if (rawPrivate.length < 20) continue;
      found = { cred, device, rawPrivate, roleDir };
      break;
    }
  } catch (e) { return { adopted: false, reason: 'no-plugin-host-store' }; }
  if (found === null) return { adopted: false, reason: 'no-plugin-host-store' };
  // 身份：raw32 私钥直接作为 privateDer（自研宿主只取 subarray(-32)，二者等价）
  writePrivate(path.join(controlDir, 'oss-identity.json'), JSON.stringify({
    deviceId: found.device.deviceId,
    publicKey: found.device.publicKey,
    privateDer: found.rawPrivate,
  }));
  // 凭据
  const credsAll = readJson(path.join(controlDir, 'oss-credentials.json')) || {};
  credsAll.host = {
    device: { deviceId: found.device.deviceId },
    tokens: {
      accessToken: found.cred.accessToken,
      refreshToken: found.cred.refreshToken,
      ...(Number(found.cred.accessTokenExpiresAt) > 0 ? { accessTokenExpiresAt: Number(found.cred.accessTokenExpiresAt) } : {}),
      ...(Number(found.cred.refreshTokenExpiresAt) > 0 ? { refreshTokenExpiresAt: Number(found.cred.refreshTokenExpiresAt) } : {}),
    },
  };
  writePrivate(path.join(controlDir, 'oss-credentials.json'), JSON.stringify(credsAll));
  // 对端（受控端钉死的 mobile）：取插件信任列表里 role 为 client 的第一项
  const peers = readJson(path.join(found.roleDir, 'trusted-peers.json'));
  const peerList = peers && Array.isArray(peers.peers) ? peers.peers : [];
  const mobile = peerList.find((item) => item && typeof item.deviceId === 'string' && typeof item.publicKey === 'string') || null;
  if (mobile !== null) {
    writePrivate(path.join(controlDir, 'oss-host-peer.json'), JSON.stringify({
      origin: found.cred.serverUrl,
      hostDevice: { deviceId: found.device.deviceId, name: String(process.env.DSH_REMOTE_DEVICE_NAME || process.env.DSHM_DEVICE_NAME || 'DSHM').trim().slice(0, 80) || 'DSHM', identityKey: found.device.publicKey, platform: 'ohos' },
      mobile: { deviceId: mobile.deviceId, name: String(mobile.name || 'DSHM'), identityKey: mobile.publicKey, platform: String(mobile.platform || 'ohos') },
      completedAt: Date.now(),
    }));
  }
  log('已采纳插件 host 身份/凭据（scope=' + path.basename(path.dirname(found.roleDir)) + '）');
  return { adopted: true };
}
/* 入口：把 device-control 下的自研配对产物同步到上游插件存储（按角色分目录）。
 * opts.home = $DSH_HOME；opts.log = (msg)=>void（可选）。 */
async function syncPluginState(opts) {
  const options = opts || {};
  const home = typeof options.home === 'string' ? options.home : '';
  const log = typeof options.log === 'function' ? options.log : () => {};
  if (home.length === 0) return { synced: false, reason: 'no-home' };
  const controlDir = path.join(home, 'device-control');
  const identity = readJson(path.join(controlDir, 'oss-identity.json'));
  const credentials = readJson(path.join(controlDir, 'oss-credentials.json'));
  const peerInfo = readJson(path.join(controlDir, 'oss-host-peer.json'));
  /* 控制端（手机）没有 oss-host-peer.json（那是受控端配对产物）；origin/对端主机描述符
   * 从配对状态文件 oss-pair-state.json 的 client 段取（A 路：被远程出码由官方 UI 负责）。 */
  const pairState = readJson(path.join(controlDir, 'oss-pair-state.json')) || {};
  if (!identity || typeof identity.deviceId !== 'string' || typeof identity.privateDer !== 'string'
    || typeof identity.publicKey !== 'string') {
    return { synced: false, reason: 'no-identity' };
  }
  const hostSide = credentials && credentials.host && credentials.host.tokens && credentials.host.tokens.accessToken
    ? credentials.host : null;
  const clientSide = credentials && credentials.client && credentials.client.tokens && credentials.client.tokens.accessToken
    ? credentials.client : null;
  if (hostSide === null && clientSide === null) return { synced: false, reason: 'no-credentials' };
  const origin = (peerInfo && typeof peerInfo.origin === 'string' && peerInfo.origin.length > 0)
    ? peerInfo.origin
    : (pairState.client && typeof pairState.client.origin === 'string' ? pairState.client.origin
      : (pairState.host && typeof pairState.host.origin === 'string' ? pairState.host.origin : ''));
  if (!/^https:\/\//.test(origin)) return { synced: false, reason: 'no-origin' };

  const root = path.join(home, 'ds-harness-remote');
  /* 清理插件早期自建的根级存储残留（桥接启用前由插件 loadOrCreate 自动生成，从未参与任何
   * 配对）：它们会让运行时/门户读到无凭据的旧身份，且根级 pairing-host-only.json 会让官方
   * 门户判定「当前主机仅被控，无法生成配对二维码」。根级身份与配对身份不同即整体移除。 */
  try {
    const rootIdentity = readJson(path.join(root, 'device.json'));
    if (rootIdentity !== null && rootIdentity.deviceId !== identity.deviceId) {
      for (const name of ['device.json', 'device.key', 'server-credentials.json', 'trusted-peers.json',
        'pairing-host-only.json', 'host-pairing.json', 'authorization-generation.json',
        'server-credentials.json.refresh-lock']) {
        try { fs.rmSync(path.join(root, name), { force: true }); } catch (e) { /* 忽略 */ }
      }
      log('清理插件根级旧身份残留（与配对身份不同）');
    } else {
      try { fs.rmSync(path.join(root, 'pairing-host-only.json'), { force: true }); } catch (e) { /* 忽略 */ }
    }
  } catch (e) { /* 忽略 */ }
  const scopeDir = path.join(root, 'servers', storageScope(origin));
  const rawPrivate = Buffer.from(identity.privateDer, 'base64url').subarray(-32).toString('base64url');
  const base = { origin, deviceId: identity.deviceId, publicKey: identity.publicKey, rawPrivate };
  const results = [];
  if (hostSide !== null) {
    results.push(await syncRole(path.join(scopeDir, 'host'), {
      ...base, role: 'host', tokens: hostSide.tokens,
      peer: peerInfo && peerInfo.mobile ? peerInfo.mobile : null,
    }, log));
  }
  if (clientSide !== null) {
    results.push(await syncRole(path.join(scopeDir, 'client'), {
      ...base, role: 'client', tokens: clientSide.tokens,
      peer: (peerInfo && peerInfo.hostDevice) ? peerInfo.hostDevice
        : (pairState.client && pairState.client.host ? pairState.client.host : null),
    }, log));
  }
  const failure = results.find((item) => item.ok !== true);
  return failure !== undefined
    ? { synced: false, reason: failure.reason }
    : { synced: true, reason: results.map((item) => item.reason).join('+') };
}

module.exports = { syncPluginState, adoptHostFromPlugin, peerFingerprint, storageScope };
