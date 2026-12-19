'use strict';
/*
 * OSS 远端主机凭据存储（每主机一份，0600）与旧单主机文件迁移。
 *
 * 文件：
 *   $DSH_HOME/device-control/oss-hosts/<hostId>.json
 *     { version:1, hostId, provider:'oss', origin, host:{deviceId,name,platform,identityKey},
 *       credentials:{device,tokens}, savedAt }
 *
 * 兼容旧版单主机文件：
 *   oss-credentials.json  { client: { device, tokens }, host: ... }
 *   oss-pair-state.json   { client: { origin, host, ... } }
 * 旧文件仍由配对/旧面板维护（作为“最近配对主机”的兼容视图）；多主机真源是每主机文件 + hosts.json。
 */
const fs = require('node:fs');
const path = require('node:path');
const { hostIdForOss, HOST_ID_PATTERN } = require('./dshm-host-registry.cjs');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch (e) { /* 部分文件系统不支持 chmod */ }
  fs.renameSync(tmp, file);
}

function controlDir(home) {
  return path.join(home, 'device-control');
}

function hostsDir(home) {
  return path.join(controlDir(home), 'oss-hosts');
}

function credentialFile(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) throw new Error('主机 ID 无效');
  return path.join(hostsDir(home), hostId + '.json');
}

function removedFile(home) {
  return path.join(controlDir(home), 'oss-removed-hosts.json');
}

function readRemovedSet(home) {
  const saved = readJson(removedFile(home));
  const ids = saved && Array.isArray(saved.hostIds) ? saved.hostIds : [];
  return new Set(ids.filter((id) => typeof id === 'string' && HOST_ID_PATTERN.test(id)));
}

function writeRemovedSet(home, set) {
  writeJsonAtomic(removedFile(home), { version: 1, hostIds: [...set].slice(-100) });
}

/** 用户明确移除的 OSS 主机：避免官方插件存储/旧文件在下次扫描时把它复活。 */
function markHostRemoved(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) return;
  const set = readRemovedSet(home);
  set.add(hostId);
  writeRemovedSet(home, set);
}

function unmarkHostRemoved(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) return;
  const set = readRemovedSet(home);
  if (!set.has(hostId)) return;
  set.delete(hostId);
  writeRemovedSet(home, set);
}

function isHostRemoved(home, hostId) {
  return readRemovedSet(home).has(hostId);
}

function normalizeHostDescriptor(host) {
  if (!host || typeof host !== 'object') return null;
  const deviceId = typeof host.deviceId === 'string' ? host.deviceId : '';
  const identityKey = typeof host.identityKey === 'string' ? host.identityKey : '';
  if (deviceId.length === 0 || identityKey.length === 0) return null;
  return {
    deviceId,
    name: typeof host.name === 'string' ? host.name.slice(0, 120) : '',
    platform: typeof host.platform === 'string' ? host.platform.slice(0, 40) : '',
    identityKey,
  };
}

function defaultNameOf(host) {
  const name = host && typeof host.name === 'string' ? host.name.trim() : '';
  const deviceId = host && typeof host.deviceId === 'string' ? host.deviceId : '';
  if (name.length > 0 && name !== 'DSHM' && !/^DSHM[\s_-]*(手机|电脑)?$/i.test(name)) return name;
  if (deviceId.length > 0) return '远端 DSH ' + deviceId.slice(0, 6);
  return '远端 DSH';
}

/** 保存/更新一台 OSS 主机绑定；返回规范化后的绑定对象。 */
function saveHostBinding(home, input) {
  if (!input || typeof input !== 'object') throw new Error('主机绑定数据无效');
  const origin = typeof input.origin === 'string' ? input.origin : '';
  if (!/^https:\/\//i.test(origin)) throw new Error('远端服务器地址无效');
  const host = normalizeHostDescriptor(input.host);
  if (host === null) throw new Error('缺少远端主机描述符');
  const credentials = input.credentials;
  if (!credentials || typeof credentials !== 'object'
    || !credentials.tokens || typeof credentials.tokens.accessToken !== 'string'
    || credentials.tokens.accessToken.length === 0) {
    throw new Error('缺少远端设备凭据');
  }
  const hostId = hostIdForOss(host.deviceId);
  const binding = {
    version: 1,
    hostId,
    provider: 'oss',
    origin,
    host,
    credentials,
    ...(input.identity && typeof input.identity === 'object' && typeof input.identity.privateDer === 'string'
      ? { identity: input.identity } : {}),
    savedAt: Date.now(),
  };
  const normalized = validateBinding(binding, hostId);
  if (normalized === null) throw new Error('主机绑定数据无效');
  writeJsonAtomic(credentialFile(home, hostId), normalized);
  unmarkHostRemoved(home, hostId);
  return normalized;
}

function normalizeBindingIdentity(identity) {
  if (!identity || typeof identity !== 'object') return null;
  if (typeof identity.deviceId !== 'string' || identity.deviceId.length === 0) return null;
  if (typeof identity.publicKey !== 'string' || identity.publicKey.length === 0) return null;
  if (typeof identity.privateDer !== 'string' || identity.privateDer.length === 0) return null;
  return {
    deviceId: identity.deviceId,
    publicKey: identity.publicKey,
    privateDer: identity.privateDer,
  };
}

function validateBinding(value, expectedHostId) {
  if (!value || typeof value !== 'object') return null;
  if (value.version !== 1 || value.provider !== 'oss') return null;
  if (typeof value.hostId !== 'string' || !HOST_ID_PATTERN.test(value.hostId)) return null;
  if (expectedHostId !== undefined && value.hostId !== expectedHostId) return null;
  if (typeof value.origin !== 'string' || !/^https:\/\//i.test(value.origin)) return null;
  const host = normalizeHostDescriptor(value.host);
  if (host === null) return null;
  if (!value.credentials || !value.credentials.tokens || typeof value.credentials.tokens.accessToken !== 'string') return null;
  const identity = value.identity === undefined ? null : normalizeBindingIdentity(value.identity);
  if (value.identity !== undefined && identity === null) return null;
  return {
    version: 1,
    hostId: value.hostId,
    provider: 'oss',
    origin: value.origin,
    host,
    credentials: value.credentials,
    ...(identity === null ? {} : { identity }),
    savedAt: Number(value.savedAt) > 0 ? Number(value.savedAt) : 0,
  };
}

function readHostBinding(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) return null;
  return validateBinding(readJson(credentialFile(home, hostId)), hostId);
}

function listHostBindings(home) {
  let names = [];
  try { names = fs.readdirSync(hostsDir(home)); } catch (e) { return []; }
  const bindings = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const hostId = name.slice(0, -5);
    const binding = readHostBinding(home, hostId);
    if (binding !== null) bindings.push(binding);
  }
  return bindings;
}

function deleteHostBinding(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) return false;
  try {
    fs.rmSync(credentialFile(home, hostId), { force: true });
    return true;
  } catch (e) {
    return false;
  }
}

function writeHostBinding(home, binding) {
  const normalized = validateBinding(binding);
  if (normalized === null) throw new Error('主机绑定数据无效');
  writeJsonAtomic(credentialFile(home, normalized.hostId), normalized);
  return normalized;
}

/**
 * 读取旧版单主机文件形成的绑定（不落盘）。
 * 用于兼容升级前已经配对的用户，以及旧面板/旧 API 的最近主机视图。
 */
function legacyBinding(home) {
  const creds = readJson(path.join(controlDir(home), 'oss-credentials.json'));
  const state = readJson(path.join(controlDir(home), 'oss-pair-state.json'));
  const client = creds && creds.client;
  const pending = state && state.client;
  if (!client || !client.tokens || typeof client.tokens.accessToken !== 'string') return null;
  if (!pending || typeof pending.origin !== 'string' || !/^https:\/\//i.test(pending.origin)) return null;
  const host = normalizeHostDescriptor(pending.host);
  if (host === null) return null;
  return {
    version: 1,
    hostId: hostIdForOss(host.deviceId),
    provider: 'oss',
    origin: pending.origin,
    host,
    credentials: client,
    savedAt: Number(pending.completedAt) > 0 ? Number(pending.completedAt) : 0,
  };
}

/**
 * 从官方 Remote 插件存储（$DSH_HOME/ds-harness-remote/servers/<scope>/client）读取配对产物。
 * 用户在官方 Remote UI 里完成配对时，凭据/身份只在插件存储里；这里将其转成每主机绑定，
 * 并保留该角色自己的客户端身份（可能与共享 oss-identity.json 不同）。
 */
function officialPluginBindings(home) {
  const root = path.join(home, 'ds-harness-remote', 'servers');
  let scopes = [];
  try { scopes = fs.readdirSync(root); } catch (e) { return []; }
  const bindings = [];
  const seen = new Set();
  for (const scope of scopes) {
    const roleDir = path.join(root, scope, 'client');
    const device = readJson(path.join(roleDir, 'device.json'));
    const creds = readJson(path.join(roleDir, 'server-credentials.json'));
    const peers = readJson(path.join(roleDir, 'trusted-peers.json'));
    if (!device || !creds || !peers) continue;
    if (typeof device.deviceId !== 'string' || typeof device.publicKey !== 'string') continue;
    if (typeof creds.serverUrl !== 'string' || !/^https:\/\//i.test(creds.serverUrl)) continue;
    if (typeof creds.accessToken !== 'string' || creds.accessToken.length === 0) continue;
    let rawKey = '';
    try { rawKey = fs.readFileSync(path.join(roleDir, 'device.key'), 'utf8').trim(); } catch (e) { rawKey = ''; }
    if (rawKey.length < 20) continue;
    const peerList = Array.isArray(peers.peers) ? peers.peers : [];
    for (const peer of peerList) {
      if (!peer || typeof peer !== 'object') continue;
      const host = normalizeHostDescriptor({
        deviceId: peer.deviceId,
        name: peer.name,
        platform: peer.platform,
        identityKey: peer.publicKey,
      });
      if (host === null) continue;
      const hostId = hostIdForOss(host.deviceId);
      if (seen.has(hostId)) continue;
      seen.add(hostId);
      const tokens = {
        accessToken: creds.accessToken,
        ...(typeof creds.refreshToken === 'string' && creds.refreshToken.length > 0 ? { refreshToken: creds.refreshToken } : {}),
        ...(Number(creds.accessTokenExpiresAt) > 0 ? { accessTokenExpiresAt: Number(creds.accessTokenExpiresAt) } : {}),
        ...(Number(creds.refreshTokenExpiresAt) > 0 ? { refreshTokenExpiresAt: Number(creds.refreshTokenExpiresAt) } : {}),
      };
      const binding = validateBinding({
        version: 1,
        hostId,
        provider: 'oss',
        origin: creds.serverUrl,
        host,
        credentials: {
          device: { deviceId: typeof creds.deviceId === 'string' && creds.deviceId.length > 0 ? creds.deviceId : device.deviceId },
          tokens,
        },
        identity: {
          deviceId: device.deviceId,
          publicKey: device.publicKey,
          privateDer: rawKey,
        },
        savedAt: Date.now(),
      }, hostId);
      if (binding !== null) bindings.push(binding);
    }
  }
  return bindings;
}

/** 取绑定里访问令牌的过期时间（毫秒）；缺失按 0，用于比较哪份凭据更新。 */
function credentialExpiry(binding) {
  const value = binding && binding.credentials && binding.credentials.tokens
    ? Number(binding.credentials.tokens.accessTokenExpiresAt) : 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 合并候选绑定：同 hostId 下取过期时间更新的凭据；候选缺身份时保留已有身份。 */
function fresherBinding(current, candidate) {
  if (!candidate || typeof candidate !== 'object' || candidate.hostId !== current.hostId) return current;
  if (credentialExpiry(candidate) <= credentialExpiry(current)) return current;
  return candidate.identity ? candidate : { ...candidate, ...(current.identity ? { identity: current.identity } : {}) };
}

/**
 * 连接前取最新宿主绑定：官方 Remote 插件可能在我们迁移之后刷新/轮换令牌，
 * 旧单主机视图也可能更新；优先使用过期时间更新的凭据并回写每主机文件。
 */
function refreshHostBindingFromSources(home, hostId) {
  const stored = readHostBinding(home, hostId);
  if (stored === null) return null;
  let best = stored;
  try { best = fresherBinding(best, legacyBinding(home)); } catch (e) { /* 忽略 */ }
  try {
    for (const candidate of officialPluginBindings(home)) {
      best = fresherBinding(best, candidate);
    }
  } catch (e) { /* 忽略 */ }
  if (best !== stored) {
    try { writeHostBinding(home, best); } catch (e) { /* 忽略写回失败 */ }
  }
  return best;
}

/** 把刷新后的令牌同步回官方 Remote 插件的 server-credentials.json（若匹配同一设备/服务器）。 */
function syncOfficialPluginCredentials(home, binding) {
  if (!binding || !binding.credentials || !binding.credentials.tokens) return false;
  const tokens = binding.credentials.tokens;
  if (typeof tokens.accessToken !== 'string' || tokens.accessToken.length === 0) return false;
  const deviceId = binding.credentials.device && typeof binding.credentials.device.deviceId === 'string'
    ? binding.credentials.device.deviceId
    : (binding.identity && typeof binding.identity.deviceId === 'string' ? binding.identity.deviceId : '');
  if (deviceId.length === 0) return false;
  const root = path.join(home, 'ds-harness-remote', 'servers');
  let scopes = [];
  try { scopes = fs.readdirSync(root); } catch (e) { return false; }
  for (const scope of scopes) {
    const file = path.join(root, scope, 'client', 'server-credentials.json');
    const existing = readJson(file);
    if (!existing || typeof existing !== 'object') continue;
    if (existing.serverUrl !== binding.origin || existing.deviceId !== deviceId) continue;
    const next = {
      ...existing,
      accessToken: tokens.accessToken,
      ...(Number(tokens.accessTokenExpiresAt) > 0 ? { accessTokenExpiresAt: Number(tokens.accessTokenExpiresAt) } : {}),
      ...(typeof tokens.refreshToken === 'string' && tokens.refreshToken.length > 0 ? { refreshToken: tokens.refreshToken } : {}),
      ...(Number(tokens.refreshTokenExpiresAt) > 0 ? { refreshTokenExpiresAt: Number(tokens.refreshTokenExpiresAt) } : {}),
    };
    if (JSON.stringify(next) === JSON.stringify(existing)) return true;
    try { writeJsonAtomic(file, next); } catch (e) { return false; }
    return true;
  }
  return false;
}

/** 把旧单主机文件 / 官方 Remote 插件存储迁移成注册表条目 + 每主机凭据；重复调用幂等。 */
function migrateLegacy(home, registry) {
  let firstId = null;
  const legacy = legacyBinding(home);
  if (legacy !== null && !isHostRemoved(home, legacy.hostId)) {
    const existing = readHostBinding(home, legacy.hostId);
    if (existing === null) {
      try { writeHostBinding(home, legacy); } catch (e) { /* 忽略并继续 */ }
    } else if (existing.origin !== legacy.origin) {
      // 同一 host 的 origin 发生变化（换服务器/重新配对）：以旧视图的最新数据更新。
      try { writeHostBinding(home, legacy); } catch (e) { /* 保留已有 */ }
    } else if (credentialExpiry(legacy) > credentialExpiry(existing)) {
      // 旧单主机视图被重新配对/刷新过：令牌更新的那份覆盖每主机文件。
      try { writeHostBinding(home, fresherBinding(existing, legacy)); } catch (e) { /* 保留已有 */ }
    }
    if (registry && typeof registry.upsert === 'function' && !registry.has(legacy.hostId)) {
      registry.upsert({
        id: legacy.hostId,
        provider: 'oss',
        defaultName: defaultNameOf(legacy.host),
        remoteDeviceId: legacy.host.deviceId,
        lastKnownStatus: 'unknown',
      });
    }
    firstId = legacy.hostId;
  }
  for (const candidate of officialPluginBindings(home)) {
    if (isHostRemoved(home, candidate.hostId)) continue;
    const existing = readHostBinding(home, candidate.hostId);
    if (existing === null) {
      try { writeHostBinding(home, candidate); } catch (e) { continue; }
    } else if (credentialExpiry(candidate) > credentialExpiry(existing)) {
      // 官方 Remote 插件刷新/轮换了令牌：同步到每主机绑定，避免继续使用旧 accessToken。
      try { writeHostBinding(home, fresherBinding(existing, candidate)); } catch (e) { /* 保留已有 */ }
    }
    if (registry && typeof registry.upsert === 'function' && !registry.has(candidate.hostId)) {
      registry.upsert({
        id: candidate.hostId,
        provider: 'oss',
        defaultName: defaultNameOf(candidate.host),
        remoteDeviceId: candidate.host.deviceId,
        lastKnownStatus: 'unknown',
      });
    }
    if (firstId === null) firstId = candidate.hostId;
  }
  return firstId;
}

/** 把凭据刷新/主机更新同步回旧文件（仅当旧文件的 host 与 binding 是同一台时）。 */
function syncLegacyCredentialsIfMatch(home, binding) {
  if (!binding || typeof binding !== 'object') return;
  const stateFile = path.join(controlDir(home), 'oss-pair-state.json');
  const credFile = path.join(controlDir(home), 'oss-credentials.json');
  const state = readJson(stateFile);
  const pending = state && state.client;
  if (!pending || !pending.host || pending.host.deviceId !== binding.host.deviceId) return;
  const creds = readJson(credFile) || {};
  creds.client = binding.credentials;
  writeJsonAtomic(credFile, creds);
}

/** 删除主机时，如果旧单主机视图指向它，则同步清掉，避免旧面板复活幽灵主机。 */
function clearLegacyIfMatch(home, remoteDeviceId) {
  const stateFile = path.join(controlDir(home), 'oss-pair-state.json');
  const credFile = path.join(controlDir(home), 'oss-credentials.json');
  const state = readJson(stateFile);
  const pending = state && state.client;
  if (!pending || !pending.host || pending.host.deviceId !== remoteDeviceId) return;
  state.client = null;
  writeJsonAtomic(stateFile, state);
  const creds = readJson(credFile) || {};
  delete creds.client;
  writeJsonAtomic(credFile, creds);
}

module.exports = {
  saveHostBinding,
  readHostBinding,
  listHostBindings,
  deleteHostBinding,
  writeHostBinding,
  legacyBinding,
  officialPluginBindings,
  markHostRemoved,
  unmarkHostRemoved,
  isHostRemoved,
  migrateLegacy,
  syncLegacyCredentialsIfMatch,
  clearLegacyIfMatch,
  refreshHostBindingFromSources,
  syncOfficialPluginCredentials,
  defaultNameOf,
  credentialFile,
};
