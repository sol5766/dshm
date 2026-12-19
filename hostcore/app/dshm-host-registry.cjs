'use strict';
/*
 * 远端 DSH 主机注册表（本机元数据，不存凭据）。
 *
 * 位置：$DSH_HOME/device-control/hosts.json（0600，原子写）。
 * 凭据按 provider 分离存储：
 *   · OSS：device-control/oss-hosts/<hostId>.json（见 dshm-oss-host-store.cjs）
 *   · Native：后续 provider 自己的私有文件
 * 这里只保存可渲染的主机元数据与最近状态；插件/渲染层不会拿到任何密钥。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HOST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const MAX_NAME_CHARS = 40;
const PROVIDERS = new Set(['oss', 'native']);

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

function charLength(text) {
  return Array.from(text).length;
}

/** 清洗远端提供的默认名称（不能让脏数据污染界面或落盘结构）。 */
function sanitizeDefaultName(value, fallback) {
  const base = typeof value === 'string' ? value.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim() : '';
  const chars = Array.from(base);
  const clean = chars.length > MAX_NAME_CHARS ? chars.slice(0, MAX_NAME_CHARS).join('') : base;
  if (clean.length > 0) return clean;
  return typeof fallback === 'string' && fallback.length > 0 ? fallback : '远端 DSH';
}

/** 校验用户输入的自定义名称；失败抛出可直接展示的错误。 */
function normalizeHostName(value) {
  if (typeof value !== 'string') throw new Error('主机名称不能为空');
  if (CONTROL_CHARS.test(value)) throw new Error('主机名称包含非法字符');
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error('主机名称不能为空');
  if (charLength(trimmed) > MAX_NAME_CHARS) throw new Error(`主机名称最长 ${MAX_NAME_CHARS} 个字符`);
  return trimmed;
}

function hostIdForOss(remoteDeviceId) {
  if (typeof remoteDeviceId !== 'string' || remoteDeviceId.length === 0 || remoteDeviceId.length > 256) {
    throw new Error('远端主机设备标识无效');
  }
  return 'oss-' + crypto.createHash('sha256').update(remoteDeviceId).digest('hex').slice(0, 16);
}

function cloneHost(host) {
  return {
    id: host.id,
    provider: host.provider,
    name: host.name,
    defaultName: host.defaultName,
    remoteDeviceId: host.remoteDeviceId,
    createdAt: host.createdAt,
    updatedAt: host.updatedAt,
    lastConnectedAt: host.lastConnectedAt || 0,
    lastKnownStatus: host.lastKnownStatus || 'unknown',
    remoteCoreVersion: host.remoteCoreVersion || '',
    protocolVersion: host.protocolVersion || 0,
  };
}

class HostRegistry {
  constructor(home) {
    this.home = typeof home === 'string' ? home : '';
    this.file = path.join(this.home, 'device-control', 'hosts.json');
    this.hosts = new Map();
    this.listeners = new Set();
    this.load();
  }

  load() {
    this.hosts.clear();
    const saved = readJson(this.file);
    const rawList = saved && Array.isArray(saved.hosts) ? saved.hosts : [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' ? item.id : '';
      const provider = typeof item.provider === 'string' ? item.provider : '';
      const remoteDeviceId = typeof item.remoteDeviceId === 'string' ? item.remoteDeviceId : '';
      if (!HOST_ID_PATTERN.test(id) || !PROVIDERS.has(provider) || remoteDeviceId.length === 0) continue;
      const defaultName = sanitizeDefaultName(item.defaultName, provider === 'oss' ? '远端 DSH' : '远端 DSH');
      let name;
      try { name = normalizeHostName(item.name); } catch (e) { name = defaultName; }
      this.hosts.set(id, {
        id,
        provider,
        name,
        defaultName,
        remoteDeviceId,
        createdAt: Number(item.createdAt) > 0 ? Number(item.createdAt) : Date.now(),
        updatedAt: Number(item.updatedAt) > 0 ? Number(item.updatedAt) : Date.now(),
        lastConnectedAt: Number(item.lastConnectedAt) > 0 ? Number(item.lastConnectedAt) : 0,
        lastKnownStatus: typeof item.lastKnownStatus === 'string' ? item.lastKnownStatus : 'unknown',
        remoteCoreVersion: typeof item.remoteCoreVersion === 'string' ? item.remoteCoreVersion : '',
        protocolVersion: Number(item.protocolVersion) > 0 ? Number(item.protocolVersion) : 0,
      });
    }
  }

  save() {
    writeJsonAtomic(this.file, { version: 1, hosts: this.list() });
  }

  emit() {
    const list = this.list();
    for (const listener of [...this.listeners]) {
      try { listener(list); } catch (e) { /* 监听者失败不影响注册表 */ }
    }
  }

  list() {
    return [...this.hosts.values()]
      .map(cloneHost)
      .sort((a, b) => (b.lastConnectedAt - a.lastConnectedAt) || (a.createdAt - b.createdAt) || a.id.localeCompare(b.id));
  }

  get(id) {
    const host = typeof id === 'string' ? this.hosts.get(id) : undefined;
    return host ? cloneHost(host) : null;
  }

  has(id) {
    return typeof id === 'string' && this.hosts.has(id);
  }

  /**
   * 新增或更新主机元数据。
   * 重新配对已存在主机时保留用户自定义名称（仅当旧名称等于旧默认名才跟随新默认名）。
   */
  upsert(input) {
    if (!input || typeof input !== 'object') throw new Error('主机记录无效');
    const id = typeof input.id === 'string' ? input.id : '';
    if (!HOST_ID_PATTERN.test(id)) throw new Error('主机 ID 无效');
    const provider = typeof input.provider === 'string' ? input.provider : '';
    if (!PROVIDERS.has(provider)) throw new Error('不支持的主机类型');
    const remoteDeviceId = typeof input.remoteDeviceId === 'string' ? input.remoteDeviceId : '';
    if (remoteDeviceId.length === 0) throw new Error('缺少远端设备标识');
    const existing = this.hosts.get(id);
    const now = Date.now();
    const defaultName = sanitizeDefaultName(input.defaultName, existing ? existing.defaultName : '远端 DSH');
    let requestedName;
    if (typeof input.name === 'string') {
      try { requestedName = normalizeHostName(input.name); } catch (e) { requestedName = undefined; }
    }
    let name;
    if (existing) {
      const wasCustom = existing.name !== existing.defaultName;
      name = wasCustom ? existing.name : (requestedName !== undefined ? requestedName : defaultName);
    } else {
      name = requestedName !== undefined ? requestedName : defaultName;
    }
    const next = {
      id,
      provider,
      name,
      defaultName,
      remoteDeviceId,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      lastConnectedAt: Number(input.lastConnectedAt) > 0 ? Number(input.lastConnectedAt) : (existing ? existing.lastConnectedAt : 0),
      lastKnownStatus: typeof input.lastKnownStatus === 'string' ? input.lastKnownStatus : (existing ? existing.lastKnownStatus : 'unknown'),
      remoteCoreVersion: typeof input.remoteCoreVersion === 'string' && input.remoteCoreVersion.length > 0
        ? input.remoteCoreVersion : (existing ? existing.remoteCoreVersion : ''),
      protocolVersion: Number(input.protocolVersion) > 0 ? Number(input.protocolVersion) : (existing ? existing.protocolVersion : 0),
    };
    this.hosts.set(id, next);
    this.save();
    this.emit();
    return cloneHost(next);
  }

  rename(id, name) {
    const host = this.hosts.get(id);
    if (!host) throw new Error('远端主机不存在');
    const clean = normalizeHostName(name);
    host.name = clean;
    host.updatedAt = Date.now();
    this.save();
    this.emit();
    return cloneHost(host);
  }

  remove(id) {
    if (!this.hosts.has(id)) return false;
    this.hosts.delete(id);
    this.save();
    this.emit();
    return true;
  }

  /** 更新连接态/版本等运行元数据；不改自定义名称，除非默认名变化且当前名仍是旧默认名。 */
  touch(id, patch) {
    const host = this.hosts.get(id);
    if (!host) return null;
    const data = patch && typeof patch === 'object' ? patch : {};
    const oldDefault = host.defaultName;
    if (typeof data.defaultName === 'string' && data.defaultName.trim().length > 0) {
      host.defaultName = sanitizeDefaultName(data.defaultName, oldDefault);
      if (host.name === oldDefault) host.name = host.defaultName;
    }
    if (Number(data.lastConnectedAt) > 0) host.lastConnectedAt = Number(data.lastConnectedAt);
    if (typeof data.lastKnownStatus === 'string') host.lastKnownStatus = data.lastKnownStatus;
    if (typeof data.remoteCoreVersion === 'string') host.remoteCoreVersion = data.remoteCoreVersion;
    if (Number(data.protocolVersion) > 0) host.protocolVersion = Number(data.protocolVersion);
    host.updatedAt = Date.now();
    this.save();
    this.emit();
    return cloneHost(host);
  }

  onChange(listener) {
    if (typeof listener !== 'function') return () => {};
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}

const instances = new Map();

function getRegistry(home) {
  const key = path.resolve(typeof home === 'string' && home.length > 0 ? home : '.');
  if (!instances.has(key)) instances.set(key, new HostRegistry(home));
  return instances.get(key);
}

/** 测试用：丢弃按 home 缓存的实例。 */
function resetRegistries() {
  instances.clear();
}

module.exports = {
  HostRegistry,
  getRegistry,
  resetRegistries,
  hostIdForOss,
  normalizeHostName,
  sanitizeDefaultName,
  HOST_ID_PATTERN,
  MAX_NAME_CHARS,
};
