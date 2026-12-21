'use strict';
/*
 * 原生 hostkit 远端主机绑定（0600，每主机一份）。
 *
 * 位置：$DSH_HOME/device-control/native-hosts/<hostId>.json
 * 保存重新握手所需的设备身份与 hostkit 地址；DSH token 仅在本机私有文件里用于无感重连，
 * 不进入历史列表、日志或接口响应。PC 重启导致 DSH token 失效时状态转为 reauth，需重新配对。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { HOST_ID_PATTERN } = require('./dshm-host-registry.cjs');

const NAME_MAX = 40;

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch (e) { /* 忽略 */ }
  fs.renameSync(tmp, file);
}

function controlDir(home) {
  return path.join(home, 'device-control');
}

function hostsDir(home) {
  return path.join(controlDir(home), 'native-hosts');
}

function hostIdForHostkitPub(hostkitPub) {
  if (typeof hostkitPub !== 'string' || hostkitPub.length < 20) throw new Error('hostkit 主机公钥无效');
  return 'native-' + crypto.createHash('sha256').update(hostkitPub).digest('hex').slice(0, 16);
}

function credentialFile(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) throw new Error('主机 ID 无效');
  return path.join(hostsDir(home), hostId + '.json');
}

function defaultNativeName(name, hostkitPub) {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (clean.length > 0 && clean !== 'DSHM 本机' && clean !== 'DSHM 电脑' && clean !== 'DSHM') {
    return Array.from(clean).slice(0, NAME_MAX).join('');
  }
  let suffix = '';
  try { suffix = hostIdForHostkitPub(hostkitPub).slice(-4); } catch (e) { suffix = ''; }
  return suffix ? `鸿蒙电脑 ${suffix}` : '鸿蒙电脑';
}

function sanitizeName(value, fallback) {
  const base = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
  const chars = Array.from(base);
  const clean = chars.length > NAME_MAX ? chars.slice(0, NAME_MAX).join('') : base;
  return clean.length > 0 ? clean : fallback;
}

function validateNativeBinding(value, expectedHostId) {
  if (!value || typeof value !== 'object') return null;
  if (value.version !== 1 || value.provider !== 'native') return null;
  if (typeof value.hostId !== 'string' || !HOST_ID_PATTERN.test(value.hostId)) return null;
  if (expectedHostId !== undefined && value.hostId !== expectedHostId) return null;
  const host = typeof value.host === 'string' ? value.host.replace(/^\[|\]$/g, '') : '';
  if (!/^[a-zA-Z0-9.:_-]+$/.test(host) || host.length > 255) return null;
  const port = Number(value.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const hostkitPub = typeof value.hostkitPub === 'string' ? value.hostkitPub : '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(hostkitPub)) return null;
  let expected;
  try { expected = hostIdForHostkitPub(hostkitPub); } catch (e) { return null; }
  if (value.hostId !== expected) return null;
  const deviceId = typeof value.deviceId === 'string' ? value.deviceId : '';
  const devicePrivate = typeof value.devicePrivate === 'string' ? value.devicePrivate : '';
  const devicePublic = typeof value.devicePublic === 'string' ? value.devicePublic : '';
  if (deviceId.length === 0 || devicePrivate.length < 20 || devicePublic.length < 20) return null;
  const tls = value.tls === true;
  const certFp = typeof value.certFp === 'string' && /^[a-fA-F0-9]{32}$/.test(value.certFp)
    ? value.certFp.toLowerCase() : '';
  const dshToken = typeof value.dshToken === 'string' ? value.dshToken : '';
  const friendly = defaultNativeName(value.name, hostkitPub);
  const name = sanitizeName(friendly, friendly);
  return {
    version: 1,
    provider: 'native',
    hostId: value.hostId,
    name,
    host,
    port,
    tls,
    certFp,
    hostkitPub,
    deviceId,
    devicePrivate,
    devicePublic,
    dshToken,
    savedAt: Number(value.savedAt) > 0 ? Number(value.savedAt) : Date.now(),
  };
}

function saveNativeBinding(home, input) {
  if (!input || typeof input !== 'object') throw new Error('原生主机绑定数据无效');
  const hostkitPub = typeof input.hostkitPub === 'string' ? input.hostkitPub : '';
  const hostId = hostIdForHostkitPub(hostkitPub);
  const binding = validateNativeBinding({
    version: 1,
    provider: 'native',
    hostId,
    name: input.name,
    host: input.host,
    port: input.port,
    tls: input.tls,
    certFp: input.certFp,
    hostkitPub,
    deviceId: input.deviceId,
    devicePrivate: input.devicePrivate,
    devicePublic: input.devicePublic,
    dshToken: input.dshToken,
    savedAt: Date.now(),
  }, hostId);
  if (binding === null) throw new Error('原生主机绑定数据无效');
  writeJsonAtomic(credentialFile(home, hostId), binding);
  return binding;
}

function readNativeBinding(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) return null;
  return validateNativeBinding(readJson(credentialFile(home, hostId)), hostId);
}

function writeNativeBinding(home, binding) {
  const normalized = validateNativeBinding(binding);
  if (normalized === null) throw new Error('原生主机绑定数据无效');
  writeJsonAtomic(credentialFile(home, normalized.hostId), normalized);
  return normalized;
}

function listNativeBindings(home) {
  let names = [];
  try { names = fs.readdirSync(hostsDir(home)); } catch (e) { return []; }
  const bindings = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const binding = readNativeBinding(home, name.slice(0, -5));
    if (binding !== null) bindings.push(binding);
  }
  return bindings;
}

function deleteNativeBinding(home, hostId) {
  if (!HOST_ID_PATTERN.test(hostId)) return false;
  try {
    fs.rmSync(credentialFile(home, hostId), { force: true });
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = {
  hostIdForHostkitPub,
  defaultNativeName,
  saveNativeBinding,
  readNativeBinding,
  writeNativeBinding,
  listNativeBindings,
  deleteNativeBinding,
  credentialFile,
};
