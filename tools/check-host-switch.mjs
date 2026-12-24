#!/usr/bin/env node
/*
 * check-host-switch.mjs —— 远端 DSH 主机选择器 / 同源代理 / 传输垫片门禁
 *
 * 覆盖：
 *   · hosts.json 注册表：增删改查、改名清洗、重配对保留自定义名、0600 与原子写；
 *   · OSS 每主机凭据存储与旧单主机文件迁移；
 *   · HTTP 代理协议翻译（client-request/server-response、错误信封、二进制 multipart）；
 *   · WS mux 翻译（open/item/end/error/cancel、上行帧拒绝、socket 关闭清理）；
 *   · registerHostProxy 路由注册/回收（含 host 移除后 upgrade 路由拆除）；
 *   · /dshm-hosts/api/* 列表/重命名/连接/移除；
 *   · WebView HOST_TRANSPORT_SHIM_JS：三壳一致、本机不覆盖、远端前缀正确、不误伤本地接口；
 *   · host-switch 插件：两个 slot 注册 + 选择/重命名/移除交互骨架。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const CORE_VERSION = JSON.parse(read('hostcore/core-recipe.json')).coreVersion;
const coreDirCandidates = [
  `dist/core/work/dsh-core-${CORE_VERSION}`,
  'dist/core/work/dsh-core-0.3.0-rc.1+dshm.39',
];
const coreDir = coreDirCandidates.map((rel) => path.join(ROOT, rel)).find((p) => fs.existsSync(path.join(p, 'node_modules', 'ws', 'index.js'))) || '';

const registryMod = require('../hostcore/app/dshm-host-registry.cjs');
const store = require('../hostcore/app/dshm-oss-host-store.cjs');
const nativeStore = require('../hostcore/app/dshm-native-host-store.cjs');
const proxyMod = require('../hostcore/app/dshm-host-proxy.cjs');
const hostsApiMod = require('../hostcore/app/dshm-hosts-api.cjs');
const overviewMod = require('../hostcore/app/dshm-hosts-overview.cjs');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`  FAIL ${name}: ${error && error.stack ? error.stack : error}`);
    process.exitCode = 1;
  }
}

function tempHome(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `dshm-host-switch-${tag}-`));
}
function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
}

function fakeRequest({ method = 'POST', url = '/', headers = {}, body = '' }) {
  const stream = Readable.from(body.length > 0 ? [Buffer.from(body, 'utf8')] : []);
  stream.method = method;
  stream.url = url;
  stream.headers = { host: '127.0.0.1:3120', ...headers };
  stream.socket = { remoteAddress: '127.0.0.1' };
  return stream;
}
class FakeResponse {
  constructor() {
    this.status = 0;
    this.headers = {};
    this.headersSent = false;
    this.writableEnded = false;
    this.destroyed = false;
    this.chunks = [];
    this.listeners = new Map();
  }
  writeHead(status, headers) {
    this.status = status;
    this.headers = headers || {};
    this.headersSent = true;
    return this;
  }
  setHeader(name, value) {
    this.headers[String(name).toLowerCase()] = value;
  }
  on() { return this; }
  once() { return this; }
  off() { return this; }
  write(chunk) {
    if (chunk !== undefined) this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    return true;
  }
  end(chunk) {
    if (chunk !== undefined) this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    this.writableEnded = true;
  }
  pipe(source) {
    source.on('data', (chunk) => { this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
    source.on('end', () => { this.writableEnded = true; });
    return this;
  }
  bodyBuffer() { return Buffer.concat(this.chunks); }
  json() { return JSON.parse(this.bodyBuffer().toString('utf8')); }
}

async function invokeHttp(handler, req) {
  const res = new FakeResponse();
  await handler(req, res);
  return res;
}

function makeHost(home, registry, deviceId, origin = 'https://relay.example.test') {
  const binding = store.saveHostBinding(home, {
    origin,
    host: { deviceId, name: 'DSHM', platform: 'ohos', identityKey: 'identity-' + deviceId },
    credentials: { device: { deviceId: 'client-1' }, tokens: { accessToken: 'token-' + deviceId, refreshToken: 'r-' + deviceId } },
  });
  registry.upsert({
    id: binding.hostId,
    provider: 'oss',
    remoteDeviceId: deviceId,
    defaultName: store.defaultNameOf(binding.host),
  });
  return binding;
}

const pluginSource = read('hostcore/plugins/dshm-host-switch/lib/client.js');
const pluginPkg = JSON.parse(read('hostcore/plugins/dshm-host-switch/package.json'));

// ── 1. 注册表 / 凭据存储 ──────────────────────────────────────────────
await test('注册表 CRUD：自定义名称、清洗、排序、0600 落盘', () => {
  const home = tempHome('registry');
  try {
    const registry = new registryMod.HostRegistry(home);
    const a = makeHost(home, registry, 'dev-a');
    const b = makeHost(home, registry, 'dev-b');
    assert.notEqual(a.hostId, b.hostId);
    const list = registry.list();
    assert.equal(list.length, 2);
    for (const host of list) assert.equal(JSON.stringify(host).includes('token-'), false, '元数据不得包含凭据');
    assert.throws(() => registry.rename(a.hostId, '   '), /不能为空/);
    assert.throws(() => registry.rename(a.hostId, 'x'.repeat(41)), /最长/);
    assert.throws(() => registry.rename(a.hostId, 'a\u0000b'), /非法字符/);
    const renamed = registry.rename(a.hostId, '办公室 PC');
    assert.equal(renamed.name, '办公室 PC');
    // 重新配对只更新默认名，不覆盖用户自定义名
    registry.upsert({ id: a.hostId, provider: 'oss', remoteDeviceId: 'dev-a', defaultName: '新主机名' });
    assert.equal(registry.get(a.hostId).name, '办公室 PC');
    assert.equal(registry.get(a.hostId).defaultName, '新主机名');
    const mode = fs.statSync(path.join(home, 'device-control', 'hosts.json')).mode & 0o777;
    assert.equal(mode, 0o600, 'hosts.json 必须是 0600');
    assert.equal(registry.remove(b.hostId), true);
    assert.equal(registry.list().length, 1);
    assert.equal(new registryMod.HostRegistry(home).list()[0].name, '办公室 PC');
  } finally { cleanup(home); }
});

await test('官方 Remote 插件存储迁移（保留角色自身客户端身份与 host 公钥）', () => {
  const home = tempHome('plugin-store');
  try {
    const roleDir = path.join(home, 'ds-harness-remote', 'servers', 'scope-1', 'client');
    fs.mkdirSync(roleDir, { recursive: true });
    const rawKey = Buffer.alloc(32, 7).toString('base64url');
    fs.writeFileSync(path.join(roleDir, 'device.json'), JSON.stringify({ schemaVersion: 1, deviceId: 'plugin-client', name: 'DSHM', publicKey: 'pk-client' }));
    fs.writeFileSync(path.join(roleDir, 'device.key'), rawKey, { mode: 0o600 });
    fs.writeFileSync(path.join(roleDir, 'server-credentials.json'), JSON.stringify({
      schemaVersion: 1, serverUrl: 'https://plugin.example.test', deviceId: 'plugin-client',
      accessToken: 'plugin-token', refreshToken: 'plugin-refresh',
    }));
    fs.writeFileSync(path.join(roleDir, 'trusted-peers.json'), JSON.stringify({
      schemaVersion: 1,
      peers: [{ deviceId: 'host-official', name: '官方配对主机', platform: 'linux', publicKey: 'pk-host' }],
    }));
    const registry = new registryMod.HostRegistry(home);
    const id = store.migrateLegacy(home, registry);
    assert.ok(id && registry.has(id));
    assert.equal(registry.list().length, 1);
    const binding = store.readHostBinding(home, id);
    assert.equal(binding.host.deviceId, 'host-official');
    assert.equal(binding.host.identityKey, 'pk-host');
    assert.equal(binding.identity.deviceId, 'plugin-client');
    assert.equal(binding.identity.privateDer, rawKey);
    assert.equal(binding.credentials.tokens.accessToken, 'plugin-token');
    const before = fs.readFileSync(store.credentialFile(home, id), 'utf8');
    store.migrateLegacy(home, registry);
    assert.equal(registry.list().length, 1);
    assert.equal(fs.readFileSync(store.credentialFile(home, id), 'utf8'), before, '幂等迁移不得重写绑定');
    // 官方插件刷新/轮换令牌后，连接前取新凭据并同步回每主机文件（避免旧 accessToken 触发 4002）
    const credPath = path.join(roleDir, 'server-credentials.json');
    const now = Date.now();
    fs.writeFileSync(credPath, JSON.stringify({
      schemaVersion: 1, serverUrl: 'https://plugin.example.test', deviceId: 'plugin-client',
      accessToken: 'fresh-token', refreshToken: 'fresh-refresh',
      accessTokenExpiresAt: now + 3600_000, refreshTokenExpiresAt: now + 30 * 86400_000,
    }));
    const fresh = store.refreshHostBindingFromSources(home, id);
    assert.equal(fresh.credentials.tokens.accessToken, 'fresh-token');
    assert.equal(fresh.credentials.tokens.refreshToken, 'fresh-refresh');
    assert.equal(store.readHostBinding(home, id).credentials.tokens.accessToken, 'fresh-token');
    // 我们自己刷新令牌时也要写回官方插件凭据文件，保持同一设备/服务器的轮换一致
    store.syncOfficialPluginCredentials(home, {
      ...fresh,
      credentials: { device: fresh.credentials.device, tokens: { accessToken: 'rotated-token', refreshToken: 'rotated-refresh', accessTokenExpiresAt: now + 7200_000, refreshTokenExpiresAt: now + 60 * 86400_000 } },
    });
    const synced = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    assert.equal(synced.accessToken, 'rotated-token');
    assert.equal(synced.refreshToken, 'rotated-refresh');
    assert.equal(synced.schemaVersion, 1);
    assert.equal(synced.serverUrl, 'https://plugin.example.test');
    // 用户明确移除后，迁移扫描不得把官方插件存储里的配对复活
    store.deleteHostBinding(home, id);
    store.markHostRemoved(home, id);
    registry.remove(id);
    assert.equal(store.migrateLegacy(home, registry), null);
    assert.equal(registry.list().length, 0);
    // 重新配对（saveHostBinding）会清除移除标记
    store.saveHostBinding(home, {
      origin: 'https://plugin.example.test',
      host: { deviceId: 'host-official', name: '官方配对主机', platform: 'linux', identityKey: 'pk-host' },
      credentials: { device: { deviceId: 'plugin-client' }, tokens: { accessToken: 'new-token' } },
    });
    assert.equal(store.isHostRemoved(home, id), false);
  } finally { cleanup(home); }
});

await test('原生主机绑定：按 hostkitPub 稳定 ID、0600 落盘、默认名清洗、删除', () => {
  const home = tempHome('native-store');
  try {
    const hostkitPub = Buffer.alloc(32, 5).toString('base64url');
    const binding = nativeStore.saveNativeBinding(home, {
      name: 'DSHM 本机',
      host: '192.168.1.20',
      port: 8798,
      tls: false,
      hostkitPub,
      deviceId: 'device-1',
      devicePrivate: Buffer.alloc(32, 6).toString('base64url'),
      devicePublic: Buffer.alloc(32, 7).toString('base64url'),
      dshToken: 'secret-token',
    });
    assert.match(binding.hostId, /^native-[a-f0-9]{16}$/);
    assert.ok(binding.name.startsWith('鸿蒙电脑 '));
    const file = nativeStore.credentialFile(home, binding.hostId);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(nativeStore.readNativeBinding(home, binding.hostId).dshToken, 'secret-token');
    assert.equal(nativeStore.listNativeBindings(home).length, 1);
    assert.throws(() => nativeStore.saveNativeBinding(home, {
      host: '192.168.1.20', port: 8798, hostkitPub, deviceId: 'd', devicePrivate: 'x', devicePublic: 'y', dshToken: 't',
    }), /无效/);
    assert.equal(nativeStore.deleteNativeBinding(home, binding.hostId), true);
    assert.equal(nativeStore.listNativeBindings(home).length, 0);
  } finally { cleanup(home); }
});

await test('原生 host proxy：loopback 透传 HTTP、错误信封、hosts API 探活/移除', async () => {
  const home = tempHome('native-proxy');
  const httpMod = require('node:http');
  const upstream = httpMod.createServer((req, res) => {
    if (req.headers.cookie !== 'dshm_remote=native-session' || req.headers.origin !== `http://127.0.0.1:${upstream.address().port}`) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad tunnel auth' }));
      return;
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const message = JSON.parse(raw);
      res.writeHead(200, { 'content-type': 'application/json', 'x-frame-options': 'DENY', 'set-cookie': 'remote=should-not-leak' });
      res.end(JSON.stringify({
        type: 'server-response', rpcId: message.rpcId,
        result: { ok: true, value: { path: req.url, cookie: req.headers.cookie } },
      }));
    });
  });
  upstream.listen(0, '127.0.0.1');
  await new Promise((resolve) => upstream.once('listening', resolve));
  try {
    registryMod.resetRegistries();
    const reg = registryMod.getRegistry(home);
    const hostkitPub = Buffer.alloc(32, 9).toString('base64url');
    const binding = nativeStore.saveNativeBinding(home, {
      name: '书房鸿蒙 PC', host: '192.168.1.30', port: 8798, tls: false, hostkitPub,
      deviceId: 'd-1', devicePrivate: Buffer.alloc(32, 1).toString('base64url'),
      devicePublic: Buffer.alloc(32, 2).toString('base64url'), dshToken: 'tok',
    });
    reg.upsert({ id: binding.hostId, provider: 'native', remoteDeviceId: binding.hostId, defaultName: binding.name });
    const upstreamOrigin = `http://127.0.0.1:${upstream.address().port}`;
    let failReauth = false;
    const nativeBridge = {
      async ensureLocalProxy() {
        if (failReauth) throw Object.assign(new Error('DSH授权失败'), { code: 'HOST_REAUTH' });
        return { origin: upstreamOrigin, host: `127.0.0.1:${upstream.address().port}`, cookie: 'dshm_remote=native-session' };
      },
      connectionStatus() { return failReauth ? 'reauth' : 'online'; },
      async probeHost(hostId) {
        return { host: reg.touch(hostId, { lastKnownStatus: 'online', lastConnectedAt: Date.now() }), info: { name: binding.name } };
      },
      async disconnectHost(hostId) { return true; },
    };
    const handler = proxyMod.createHttpHandler({ registry: reg, connector: {}, nativeBridge });
    const body = JSON.stringify({ type: 'client-request', rpcId: 'nat-1', method: 'echo', payload: { args: {} } });
    let res = await invokeHttp(handler, fakeRequest({ url: `/__dshm_remote/${binding.hostId}/api/echo`, headers: { 'content-type': 'application/json' }, body }));
    for (let i = 0; i < 50 && !res.writableEnded; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-frame-options'], undefined, '不得透传远端 frame 限制/CSP');
    assert.equal(res.headers['set-cookie'], undefined, '不得把远端 cookie 透传给 WebView');
    const out = res.json();
    assert.equal(out.result.ok, true);
    assert.equal(out.result.value.path, '/api/echo');
    assert.equal(out.result.value.cookie, 'dshm_remote=native-session');
    // 原生连接授权失败：返回上游可识别的 server-response 错误，不假成功
    failReauth = true;
    res = await invokeHttp(handler, fakeRequest({ url: `/__dshm_remote/${binding.hostId}/api/echo`, headers: { 'content-type': 'application/json' }, body }));
    for (let i = 0; i < 50 && !res.writableEnded; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(res.json().result.ok, false);
    assert.equal(res.json().result.error.code, 'HOST_REAUTH');
    failReauth = false;

    // hosts API 原生分支
    let route = null;
    hostsApiMod.registerHostsApi({ webServer: { register(r) { route = r; return () => {}; } } }, {
      home, coreDir, nativeBridge,
    });
    const callApi = async (method, action, payload) => {
      const req = fakeRequest({ method, url: `/dshm-hosts/api/${action}`, headers: method === 'POST' ? { 'content-type': 'application/json' } : {}, body: payload === undefined ? '' : JSON.stringify(payload) });
      const res2 = new FakeResponse();
      await route.handler(req, res2);
      return res2.json();
    };
    let listOut = await callApi('GET', 'list');
    assert.equal(listOut.hosts.length, 1);
    assert.equal(listOut.hosts[0].provider, 'native');
    assert.equal(listOut.hosts[0].status, 'online');
    let connectOut = await callApi('POST', 'connect', { hostId: binding.hostId });
    assert.equal(connectOut.ok, true);
    assert.equal(connectOut.host.status, 'online');
    let removeOut = await callApi('POST', 'remove', { hostId: binding.hostId });
    assert.equal(removeOut.ok, true);
    assert.equal(reg.list().length, 0);
    assert.equal(fs.existsSync(nativeStore.credentialFile(home, binding.hostId)), false);
  } finally {
    await new Promise((resolve) => upstream.close(resolve));
    registryMod.resetRegistries();
    cleanup(home);
  }
});

await test('旧单主机 OSS 文件迁移生成注册表条目（幂等）', () => {
  const home = tempHome('legacy');
  try {
    fs.mkdirSync(path.join(home, 'device-control'), { recursive: true });
    fs.writeFileSync(path.join(home, 'device-control', 'oss-credentials.json'), JSON.stringify({
      client: { device: { deviceId: 'client-1' }, tokens: { accessToken: 'legacy-a', refreshToken: 'legacy-r' } },
    }));
    fs.writeFileSync(path.join(home, 'device-control', 'oss-pair-state.json'), JSON.stringify({
      client: { origin: 'https://legacy.example.test', host: { deviceId: 'host-legacy', name: 'DSHM', identityKey: 'ik-legacy' } },
    }));
    const registry = new registryMod.HostRegistry(home);
    const id = store.migrateLegacy(home, registry);
    assert.ok(id && registry.has(id));
    assert.equal(registry.list().length, 1);
    assert.equal(store.readHostBinding(home, id).host.deviceId, 'host-legacy');
    // 幂等：再调用不会新增条目
    store.migrateLegacy(home, registry);
    assert.equal(registry.list().length, 1);
    // 旧单主机视图同步/清理
    const binding = store.readHostBinding(home, id);
    binding.credentials.tokens = { accessToken: 'refreshed', refreshToken: 'refreshed-r' };
    store.writeHostBinding(home, binding);
    store.syncLegacyCredentialsIfMatch(home, binding);
    assert.equal(JSON.parse(fs.readFileSync(path.join(home, 'device-control', 'oss-credentials.json'), 'utf8')).client.tokens.accessToken, 'refreshed');
    store.clearLegacyIfMatch(home, 'host-legacy');
    assert.equal(JSON.parse(fs.readFileSync(path.join(home, 'device-control', 'oss-pair-state.json'), 'utf8')).client, null);
  } finally { cleanup(home); }
});

// ── 2. HTTP 代理翻译 ─────────────────────────────────────────────────
await test('HTTP 代理：unary RPC 翻译、错误信封、离线不回退、输入校验', async () => {
  const home = tempHome('http');
  try {
    const registry = registryMod.getRegistry(home);
    registryMod.resetRegistries();
    const reg = registryMod.getRegistry(home);
    const binding = makeHost(home, reg, 'dev-http');
    let lastCall = null;
    const connector = {
      ensureHostConnection: async (hostId) => {
        assert.equal(hostId, binding.hostId);
        return {
          gateway: {
            call: async (endpoint, payload, signal) => {
              lastCall = { endpoint, payload, aborted: signal instanceof AbortSignal };
              if (endpoint === 'session/list') return { items: [{ sessionId: 's1' }] };
              if (endpoint === 'workspaceFiles/readBytes') return { data: new Uint8Array([1, 2, 3, 255]) };
              const error = new Error('remote denied');
              error.code = 'PERMISSION_DENIED';
              error.details = { why: 'policy' };
              throw error;
            },
          },
        };
      },
    };
    const handle = proxyMod.createHttpHandler({ registry: reg, connector });
    const pathName = `/__dshm_remote/${binding.hostId}/api/session/list`;
    const body = JSON.stringify({ type: 'client-request', rpcId: 'rpc-1', method: 'session/list', payload: { args: {} } });
    let res = await invokeHttp(handle, fakeRequest({ url: pathName, headers: { 'content-type': 'application/json' }, body }));
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), { type: 'server-response', rpcId: 'rpc-1', result: { ok: true, value: { items: [{ sessionId: 's1' }] } } });
    assert.equal(lastCall.endpoint, 'session/list');
    assert.deepEqual(lastCall.payload, { args: {} });

    // 远端业务错误 → 合法 server-response result.ok=false
    const errBody = JSON.stringify({ type: 'client-request', rpcId: 'rpc-2', method: 'session/prompt', payload: { args: {} } });
    res = await invokeHttp(handle, fakeRequest({ url: `/__dshm_remote/${binding.hostId}/api/session/prompt`, headers: { 'content-type': 'application/json' }, body: errBody }));
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), {
      type: 'server-response', rpcId: 'rpc-2',
      result: { ok: false, error: { code: 'PERMISSION_DENIED', message: 'remote denied', details: { why: 'policy' } } },
    });

    // 连接层离线 → HOST_UNAVAILABLE，而不是 200 假成功
    const offlineHandle = proxyMod.createHttpHandler({
      registry: reg,
      connector: { ensureHostConnection: async () => { throw new Error('link down'); } },
    });
    res = await invokeHttp(offlineHandle, fakeRequest({ url: pathName, headers: { 'content-type': 'application/json' }, body }));
    const offline = res.json();
    assert.equal(offline.type, 'server-response');
    assert.equal(offline.result.ok, false);
    assert.equal(offline.result.error.code, 'HOST_UNAVAILABLE');

    // 二进制结果 → multipart，按上游 parser 结构还原
    const binBody = JSON.stringify({ type: 'client-request', rpcId: 'rpc-bin', method: 'workspaceFiles/readBytes', payload: { args: {} } });
    res = await invokeHttp(handle, fakeRequest({ url: `/__dshm_remote/${binding.hostId}/api/workspaceFiles/readBytes`, headers: { 'content-type': 'application/json' }, body: binBody }));
    assert.equal(res.status, 200);
    assert.match(String(res.headers['content-type']), /^multipart\/form-data; boundary=/);
    const form = await new Response(res.bodyBuffer(), { headers: { 'content-type': res.headers['content-type'] } }).formData();
    const metadata = JSON.parse(String(form.get('metadata')));
    assert.equal(metadata.type, 'server-response');
    assert.equal(metadata.rpcId, 'rpc-bin');
    assert.equal(metadata.result.ok, true);
    assert.equal(metadata.result.value.data, null);
    assert.deepEqual(metadata.attachments, [{ path: ['value', 'data'], codec: 'bytes', part: 'bytes-0' }]);
    assert.deepEqual([...new Uint8Array(await form.get('bytes-0').arrayBuffer())], [1, 2, 3, 255]);

    // 校验
    res = await invokeHttp(handle, fakeRequest({ url: `/__dshm_remote/${binding.hostId}/api/session/list`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'client-request', rpcId: 'x', method: 'workspace/list', payload: { args: {} } }) }));
    assert.equal(res.status, 400);
    res = await invokeHttp(handle, fakeRequest({ url: `/__dshm_remote/${binding.hostId}/api/session/list`, headers: { 'content-type': 'application/json', origin: 'http://evil.test' }, body }));
    assert.equal(res.status, 403);
    res = await invokeHttp(handle, fakeRequest({ method: 'GET', url: `/__dshm_remote/${binding.hostId}/api/session/list` }));
    assert.equal(res.status, 405);
    res = await invokeHttp(handle, fakeRequest({ url: '/__dshm_remote/oss-missing/api/session/list', headers: { 'content-type': 'application/json' }, body }));
    assert.equal(res.status, 404);
    res = await invokeHttp(handle, fakeRequest({ url: '/__dshm_remote/..%2Fetc/api/session/list', headers: { 'content-type': 'application/json' }, body }));
    assert.equal(res.status, 404);
    assert.equal(proxyMod.parseRemotePath('/__dshm_remote/oss-abc/api/session/list').endpoint, 'session/list');
    assert.equal(proxyMod.validEndpoint('session/list'), true);
    assert.equal(proxyMod.validEndpoint('../x'), false);
    assert.equal(proxyMod.validEndpoint('a//b'), false);
  } finally { registryMod.resetRegistries(); cleanup(home); }
});

// ── 3. WS mux 翻译 ───────────────────────────────────────────────────
await test('WS mux：item/end/error/cancel、上行拒绝、socket 关闭清理', async () => {
  const frames = [];
  let closedAbort = false;
  const connector = {
    ensureHostConnection: async () => ({
      gateway: {
        open: async (endpoint, payload, signal) => {
          if (endpoint === 'session/follow') {
            return (async function* () {
              yield { seq: 1 };
              await new Promise((resolve) => setTimeout(resolve, 5));
              if (!signal.aborted) yield { seq: 2 };
            })();
          }
          if (endpoint === '$events') {
            return (async function* () {
              await new Promise((resolve, reject) => {
                signal.addEventListener('abort', () => { closedAbort = true; reject(new Error('aborted')); }, { once: true });
              });
            })();
          }
          throw Object.assign(new Error('nope'), { code: 'NOT_FOUND', details: { endpoint } });
        },
      },
    }),
  };
  const mux = proxyMod.createMuxSession({ hostId: 'oss-abc', connector, send: (text) => frames.push(JSON.parse(text)) });
  mux.handleText(JSON.stringify({ type: 'open', streamId: 's1', endpoint: 'session/follow', payload: { args: { sessionId: 's1' } } }));
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.deepEqual(frames, [
    { type: 'item', streamId: 's1', value: { seq: 1 } },
    { type: 'item', streamId: 's1', value: { seq: 2 } },
    { type: 'end', streamId: 's1' },
  ]);
  frames.length = 0;
  mux.handleText(JSON.stringify({ type: 'open', streamId: 's2', endpoint: 'missing/x', payload: { args: {} } }));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(frames[0].type, 'error');
  assert.equal(frames[0].streamId, 's2');
  assert.equal(frames[0].error.code, 'NOT_FOUND');
  frames.length = 0;
  mux.handleText(JSON.stringify({ type: 'open', streamId: 's3', endpoint: '$events', payload: { args: {} } }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  mux.handleText(JSON.stringify({ type: 'cancel', streamId: 's3' }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(closedAbort, true);
  assert.equal(frames.filter((frame) => frame.streamId === 's3' && (frame.type === 'end' || frame.type === 'error')).length, 0);
  // 上行帧明确报不支持，不静默吞掉
  const mux2 = proxyMod.createMuxSession({
    hostId: 'oss-abc',
    connector: { ensureHostConnection: async () => ({ gateway: { open: async (endpoint, payload, signal) => (async function* () { await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })); })() } }) },
    send: (text) => frames.push(JSON.parse(text)),
  });
  frames.length = 0;
  mux2.handleText(JSON.stringify({ type: 'open', streamId: 's4', endpoint: 'terminal/attach', payload: { args: {} } }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  mux2.handleText(JSON.stringify({ type: 'item', streamId: 's4', value: { input: 'x' } }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(frames[0].type, 'error');
  assert.equal(frames[0].error.code, 'FEATURE_NOT_SUPPORTED');

  let abandoned = false;
  const mux3 = proxyMod.createMuxSession({
    hostId: 'oss-abc',
    connector: { ensureHostConnection: async () => ({ gateway: { open: async (endpoint, payload, signal) => (async function* () { await new Promise((resolve) => signal.addEventListener('abort', () => { abandoned = true; resolve(); }, { once: true })); })() } }) },
    send: () => {},
  });
  mux3.handleText(JSON.stringify({ type: 'open', streamId: 's5', endpoint: '$events', payload: { args: {} } }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  mux3.close();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(abandoned, true);
});

// ── 4. 路由注册 / 管理接口 ───────────────────────────────────────────
await test('registerHostProxy：HTTP prefix 与每主机 upgrade 路由注册/回收', () => {
  const home = tempHome('routes');
  try {
    registryMod.resetRegistries();
    const reg = registryMod.getRegistry(home);
    const bindingA = makeHost(home, reg, 'route-a');
    const bindingB = makeHost(home, reg, 'route-b');
    const routes = [];
    const upgrades = new Map();
    const ctx = {
      webServer: {
        register(route) { routes.push(route); return () => { routes.splice(routes.indexOf(route), 1); }; },
        registerUpgrade(route) { upgrades.set(route.path, route); return () => { upgrades.delete(route.path); }; },
      },
    };
    const bridge = proxyMod.registerHostProxy(ctx, { home, coreDir });
    assert.ok(bridge);
    assert.equal(routes.length, 1);
    assert.equal(routes[0].kind, 'prefix');
    assert.equal(routes[0].path, '/__dshm_remote');
    assert.equal(routes[0].auth, 'required');
    assert.ok(upgrades.has(`/__dshm_remote/${bindingA.hostId}/api/remote.mux`));
    assert.ok(upgrades.has(`/__dshm_remote/${bindingB.hostId}/api/remote.mux`));
    assert.equal(upgrades.get(`/__dshm_remote/${bindingA.hostId}/api/remote.mux`).auth, 'required');
    reg.remove(bindingA.hostId);
    assert.equal(upgrades.has(`/__dshm_remote/${bindingA.hostId}/api/remote.mux`), false, '移除主机后 upgrade 路由必须回收');
    bridge.close();
    assert.equal(routes.length, 0);
    assert.equal(upgrades.size, 0);
  } finally { cleanup(home); }
});

await test('/dshm-hosts/api/*：list / rename / connect / remove 且不泄漏凭据', async () => {
  const home = tempHome('api');
  try {
    registryMod.resetRegistries();
    const reg = registryMod.getRegistry(home);
    const binding = makeHost(home, reg, 'api-host');
    let route = null;
    const ctx = { webServer: { register(r) { route = r; return () => {}; } } };
    hostsApiMod.registerHostsApi(ctx, { home, coreDir });
    assert.ok(route && route.kind === 'prefix' && route.path === '/dshm-hosts/api' && route.auth === 'required');
    const call = async (method, action, body) => {
      const req = fakeRequest({
        method,
        url: `/dshm-hosts/api/${action}`,
        headers: method === 'POST' ? { 'content-type': 'application/json' } : {},
        body: body === undefined ? '' : JSON.stringify(body),
      });
      const res = new FakeResponse();
      await route.handler(req, res);
      return res.json();
    };
    let out = await call('GET', 'list');
    assert.equal(out.ok, true);
    assert.equal(out.localName, '本机');
    assert.equal(out.hosts.length, 1);
    assert.equal(out.hosts[0].id, binding.hostId);
    assert.equal(JSON.stringify(out).includes('token-'), false);
    out = await call('POST', 'rename', { hostId: binding.hostId, name: '书房主机' });
    assert.equal(out.ok, true);
    assert.equal(out.host.name, '书房主机');
    out = await call('POST', 'rename', { hostId: binding.hostId, name: '' });
    assert.equal(out.ok, false);
    // 覆盖 connector.probeHost 以避免网络
    const connector = require('../hostcore/app/dshm-oss-connect.cjs').getOssConnector(home);
    connector.probeHost = async (hostId) => ({ host: reg.touch(hostId, { lastKnownStatus: 'online', lastConnectedAt: Date.now() }), info: { protocolVersion: 1, name: '书房主机', coreVersion: 'test' } });
    out = await call('POST', 'connect', { hostId: binding.hostId });
    assert.equal(out.ok, true);
    assert.equal(out.host.status, 'online');
    out = await call('POST', 'remove', { hostId: binding.hostId });
    assert.equal(out.ok, true);
    assert.equal(out.hosts.length, 0);
    assert.equal(fs.existsSync(store.credentialFile(home, binding.hostId)), false);
  } finally { registryMod.resetRegistries(); cleanup(home); }
});

await test('主机映射概览：本地/远端工作区与会话分组、标题提取、归档过滤', async () => {
  const grouped = overviewMod.buildOverview({
    workspaces: [
      { workspaceId: 'w1', title: '项目 A', path: '/tmp/a', sessionIds: ['s1', 's2', 's3'] },
      { id: 'w2', title: '项目 B', path: '/tmp/b', sessionIds: [] },
    ],
    sessions: [
      { sessionId: 's1', updatedAt: 5, title: '直接标题', running: true },
      { sessionId: 's2', updatedAt: 4, projections: { values: { title: '投影标题' } } },
      { sessionId: 's3', updatedAt: 3, title: '归档会话' },
      { sessionId: 's4', updatedAt: 6, projectionValues: { title: '未分组会话' } },
    ],
    archivedSessionIds: ['s3'],
  });
  assert.equal(grouped.workspaces.length, 2);
  assert.deepEqual(grouped.workspaces[0].sessions.map((s) => s.sessionId), ['s1', 's2']);
  assert.equal(grouped.workspaces[0].sessions[0].title, '直接标题');
  assert.equal(grouped.workspaces[0].sessions[1].title, '投影标题');
  assert.equal(grouped.workspaces[1].title, '项目 B');
  assert.deepEqual(grouped.ungroupedSessions.map((s) => s.sessionId), ['s4']);
  assert.equal(JSON.stringify(grouped).includes('projectionValues'), false, '不得把完整投影暴露给渲染层');

  const calls = [];
  const fakeConnector = {
    ensureHostConnection: async () => ({
      gateway: {
        call: async (endpoint, payload) => {
          calls.push([endpoint, payload]);
          if (endpoint === 'session/list') {
            return { items: [{ sessionId: 'rs1', updatedAt: 10, projections: { values: { title: '远端会话' } } }] };
          }
          throw new Error('unexpected call ' + endpoint);
        },
        open: async (endpoint, payload) => {
          calls.push([endpoint, payload]);
          return (async function* () {
            yield {
              type: 'baseline',
              value: {
                items: [{ workspaceId: 'rw1', title: '远端项目', path: '/remote', sessionIds: ['rs1'] }],
                archivedSessionIds: [],
                pinnedSessionIds: [],
              },
            };
          })();
        },
      },
    }),
  };
  const service = overviewMod.createOverviewService({
    ctx: {
      get(name) {
        if (name === 'workspaceRegistry') {
          return { list: () => [{ id: 'lw1', title: '本地项目', path: '/local', sessionIds: ['ls1'] }], archivedSessionIds: [] };
        }
        if (name === 'sessionController') {
          return { list: async () => ({ items: [{ sessionId: 'ls1', updatedAt: 30, title: '本地会话' }] }) };
        }
        return null;
      },
    },
    connector: fakeConnector,
    listHosts: () => [{ id: 'oss-h1', provider: 'oss', name: '办公室 PC', lastKnownStatus: 'online' }],
    hostStatus: () => 'online',
    ttlMs: 1,
  });
  const data = await service.collect();
  assert.equal(data.local.workspaces[0].title, '本地项目');
  assert.equal(data.local.workspaces[0].sessions[0].title, '本地会话');
  assert.equal(data.hosts.length, 1);
  assert.equal(data.hosts[0].status, 'online');
  assert.equal(data.hosts[0].workspaces[0].title, '远端项目');
  assert.equal(data.hosts[0].workspaces[0].sessions[0].title, '远端会话');
  const listCall = calls.find(([endpoint]) => endpoint === 'session/list');
  assert.ok(listCall && listCall[1] && listCall[1].args && listCall[1].args._request, 'session/list 需带 _request 参数');
  const followCall = calls.find(([endpoint]) => endpoint === 'workspace/follow');
  assert.ok(followCall && followCall[1] && typeof followCall[1].args === 'object', 'workspace/follow 需通过流读取 baseline');
});

await test('/dshm-hosts/api/overview：本地工作区/会话摘要（不泄漏投影与凭据）', async () => {
  const home = tempHome('overview-api');
  try {
    registryMod.resetRegistries();
    let route = null;
    const ctx = {
      webServer: { register(r) { route = r; return () => {}; } },
      get(name) {
        if (name === 'workspaceRegistry') {
          return { list: () => [{ id: 'lw1', title: '本地项目', path: '/local', sessionIds: ['ls1'] }], archivedSessionIds: [] };
        }
        if (name === 'sessionController') {
          return { list: async () => ({ items: [{ sessionId: 'ls1', updatedAt: 30, title: '本地会话', projections: { values: { secret: 'must-not-leak' } } }] }) };
        }
        return null;
      },
    };
    hostsApiMod.registerHostsApi(ctx, { home, coreDir });
    assert.ok(route);
    const req = fakeRequest({ method: 'GET', url: '/dshm-hosts/api/overview' });
    const res = new FakeResponse();
    await route.handler(req, res);
    const out = res.json();
    assert.equal(out.ok, true);
    assert.equal(out.local.name, '本机');
    assert.equal(out.local.workspaces[0].title, '本地项目');
    assert.equal(out.local.workspaces[0].sessions[0].title, '本地会话');
    assert.equal(JSON.stringify(out).includes('must-not-leak'), false);
    assert.deepEqual(out.hosts, []);
  } finally { registryMod.resetRegistries(); cleanup(home); }
});

// ── 5. WebView 传输垫片 ─────────────────────────────────────────────
function extractShim(file) {
  const source = read(file);
  const match = /const HOST_TRANSPORT_SHIM_JS: string = `([\s\S]*?)`;/.exec(source);
  assert.ok(match, `${file} 缺少 HOST_TRANSPORT_SHIM_JS`);
  return Function('return `' + match[1] + '`')();
}
await test('HOST_TRANSPORT_SHIM_JS：三壳一致、本机不覆盖、远端前缀正确且不误伤本地接口', () => {
  const shells = ['entry/src/main/ets/pages/WebApp.ets', 'phone/src/main/ets/pages/WebApp.ets', 'tablet/src/main/ets/pages/WebApp.ets'];
  const shims = shells.map(extractShim);
  assert.equal(new Set(shims).size, 1, '三壳垫片必须一致');
  for (const file of shells) {
    const src = read(file);
    assert.ok(src.includes("{ script: HOST_TRANSPORT_SHIM_JS, scriptRules: ['*'] }"), `${file} 未登记注入清单`);
    const bridgeAt = src.indexOf('{ script: BRIDGE_CONTRACT_JS');
    const hostAt = src.indexOf('{ script: HOST_TRANSPORT_SHIM_JS');
    assert.ok(hostAt > bridgeAt, `${file}: 传输垫片必须晚于桥接契约、早于 DSH bundle`);
  }
  const run = (activeId) => {
    const calls = [];
    const storage = new Map();
    if (activeId) storage.set('dshm.activeHostId', activeId);
    const env = {
      fetch: (input, init) => { calls.push([String(input), init && init.method]); return Promise.resolve({ ok: true }); },
      Request: undefined,
      sessionStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null },
      location: { origin: 'http://127.0.0.1:3120', reload() {} },
      encodeURIComponent,
    };
    env.globalThis = env;
    vm.runInNewContext(shims[0], env);
    return { env, calls };
  };
  const local = run('');
  assert.equal(local.env.__DSH_TRANSPORT__, undefined);
  assert.equal(local.env.__DSHM_HOST_TRANSPORT__, undefined);
  const remote = run('oss-abc123');
  assert.ok(remote.env.__DSH_TRANSPORT__);
  assert.ok(remote.env.__DSH_TRANSPORT__.fetch);
  assert.equal(remote.env.__DSH_TRANSPORT__.streamBaseUrl, 'http://127.0.0.1:3120/__dshm_remote/oss-abc123/');
  assert.equal(new URL('api/remote.mux', remote.env.__DSH_TRANSPORT__.streamBaseUrl).href, 'http://127.0.0.1:3120/__dshm_remote/oss-abc123/api/remote.mux');
  remote.env.__DSH_TRANSPORT__.fetch('api/session/list', { method: 'POST' });
  remote.env.__DSH_TRANSPORT__.fetch('/api/workspace/list', { method: 'POST' });
  remote.env.__DSH_TRANSPORT__.fetch('/dshm-hosts/api/list', { method: 'GET' });
  remote.env.__DSH_TRANSPORT__.fetch('/__dshm_remote/oss-abc123/api/session/list', { method: 'POST' });
  assert.deepEqual(remote.calls.map(([url]) => url), [
    'http://127.0.0.1:3120/__dshm_remote/oss-abc123/api/session/list',
    'http://127.0.0.1:3120/__dshm_remote/oss-abc123/api/workspace/list',
    '/dshm-hosts/api/list',
    '/__dshm_remote/oss-abc123/api/session/list',
  ]);
  // 非法 hostId 不安装覆盖
  const invalid = run('../evil');
  assert.equal(invalid.env.__DSH_TRANSPORT__, undefined);
});

// ── 6. 客户端插件 ────────────────────────────────────────────────────
await test('dshm-host-switch 插件：包清单/槽位注册、快速切换与管理入口；设备面板两分区', async () => {
  assert.equal(pluginPkg.name, '@deepseek-ai/dshm-host-switch');
  assert.equal(pluginPkg.type, 'module');
  assert.ok(pluginPkg.dsh && pluginPkg.dsh.client && pluginPkg.dsh.client.platform === 'web');
  assert.ok(read('hostcore/plugins/dshm-host-switch/lib/index.js').includes('dshm-host-switch'));
  assert.ok(read('hostcore/profile/ondevice/cordis.patch.yml').includes("name: '@deepseek-ai/dshm-host-switch'"));
  assert.ok(read('tools/pack-core.mjs').includes("{ name: '@deepseek-ai/dshm-host-switch', dir: 'dshm-host-switch' }"));
  const panelSrc = read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
  assert.ok(panelSrc.includes("['control', '控制设备']") && panelSrc.includes("['remote', '远程主机']"), '设备与连接缺少控制设备/远程主机分区');
  assert.ok(panelSrc.includes("deviceSection === 'remote' ? remoteHostsPane : controlPane"), '设备与连接分区切换缺失');
  assert.ok(panelSrc.includes("'/dshm-hosts/api/' + action") && panelSrc.includes('已配对远端主机'), '远端主机列表/管理未并入设备与连接');
  assert.ok(panelSrc.includes("writePref('dshm-device-section', deviceSection)"), '分区选择未持久化');
  assert.ok(panelSrc.includes('这里只显示已配对的远端主机') && panelSrc.includes("addHostOpen ? jsx('div'"), '远程主机区默认只显示已配对主机，添加面板应收起');
  assert.ok(!panelSrc.includes('连接过的设备（再次连接请使用新配对码）'), '远程主机区不得展示未配对的历史设备');
  const pluginSrc = read('hostcore/plugins/dshm-host-switch/lib/client.js');
  assert.ok(pluginSrc.includes("sidebar.workspaces.remoteHosts"), '插件未注册侧栏映射槽位');
  assert.ok(pluginSrc.includes("'/dshm-hosts/api/overview'"), '插件未拉取主机映射概览');
  assert.ok(pluginSrc.includes("STORAGE_PENDING_SESSION") && pluginSrc.includes('openPendingSession'), '映射会话点击后缺少跳转待打开会话机制');
  assert.ok(read('tools/pack-core.mjs').includes('patchWorkspaceRemoteSlot(STAGE)'), 'pack-core 未接入侧栏映射槽位补丁');
  const slotHelper = read('tools/lib/workspace-remote-slot.mjs');
  assert.ok(slotHelper.includes('sidebar.workspaces.remoteHosts') && slotHelper.includes('DSHM_REMOTE_HOSTS_SLOT'), '侧栏槽位补丁缺少标记');
  const stageWorkspace = coreDir ? path.join(coreDir, 'node_modules/@deepseek-ai/dsh-client-ui-workspace/lib/client.js') : '';
  if (stageWorkspace && fs.existsSync(stageWorkspace)) {
    const { workspaceRemoteSlotSource } = await import('../tools/lib/workspace-remote-slot.mjs');
    const stageSource = fs.readFileSync(stageWorkspace, 'utf8');
    const patched = workspaceRemoteSlotSource(stageSource);
    assert.ok(patched.includes('DSHM_REMOTE_HOSTS_SLOT') && patched.includes('renderSlot(`sidebar.workspaces.remoteHosts`'));
    assert.equal(workspaceRemoteSlotSource(patched), patched, '槽位补丁必须幂等');
  }

  const requests = [];
  const storage = new Map();
  const prefs = new Map();
  const events = [];
  let reloads = 0;
  let panelSelections = [];
  const hostList = [
    { id: 'oss-aaaa', provider: 'oss', name: '办公室 PC', status: 'online' },
    { id: 'oss-bbbb', provider: 'oss', name: '家里 PC', status: 'offline' },
  ];
  const fetchMock = async (url, options) => {
    const method = options && options.method ? options.method : 'GET';
    const body = options && options.body ? JSON.parse(options.body) : null;
    requests.push([method, url, body]);
    let json;
    if (url === '/dshm-hosts/api/list') json = { ok: true, hosts: hostList.slice(), localName: '本机' };
    else if (url === '/dshm-hosts/api/overview') {
      json = {
        ok: true,
        local: {
          id: 'local', name: '本机', provider: 'local', status: 'online',
          workspaces: [{ workspaceId: 'lw1', title: '本地项目', path: '/local', sessions: [{ sessionId: 'ls-1', title: '本地会话' }] }],
          ungroupedSessions: [],
        },
        hosts: [
          {
            id: 'oss-aaaa', provider: 'oss', name: '办公室 PC', status: 'online',
            workspaces: [{ workspaceId: 'rw1', title: '远端项目', path: '/remote', sessions: [{ sessionId: 'rs-1', title: '远端会话' }] }],
            ungroupedSessions: [],
          },
          {
            id: 'oss-bbbb', provider: 'oss', name: '家里 PC', status: 'offline',
            workspaces: [], ungroupedSessions: [], error: '连接超时',
          },
        ],
      };
    }
    else if (url === '/dshm-hosts/api/connect') json = { ok: true, host: { id: body.hostId, status: 'online' }, info: { name: '办公室 PC' } };
    else if (url === '/dshm-hosts/api/rename') {
      const host = hostList.find((item) => item.id === body.hostId);
      if (host) host.name = body.name;
      json = { ok: true, host, hosts: hostList.slice() };
    } else if (url === '/dshm-hosts/api/remove') {
      const at = hostList.findIndex((item) => item.id === body.hostId);
      if (at >= 0) hostList.splice(at, 1);
      json = { ok: true, hosts: hostList.slice() };
    } else json = { ok: true };
    return { ok: true, status: 200, json: async () => json };
  };
  const intervals = [];
  const reactState = { hookIndex: 0, hooks: [] };
  const React = {
    createElement(type, props, ...children) { return { type, props: props || {}, children }; },
    useState(initial) {
      const i = reactState.hookIndex++;
      if (!(i in reactState.hooks)) reactState.hooks[i] = typeof initial === 'function' ? initial() : initial;
      return [reactState.hooks[i], (value) => {
        reactState.hooks[i] = typeof value === 'function' ? value(reactState.hooks[i]) : value;
      }];
    },
    useRef(initial) {
      const i = reactState.hookIndex++;
      if (!(i in reactState.hooks)) reactState.hooks[i] = { current: initial };
      return reactState.hooks[i];
    },
    useEffect(effect) {
      const i = reactState.hookIndex++;
      if (!(i in reactState.hooks)) reactState.hooks[i] = { dispose: effect() };
    },
  };
  const registrations = [];
  const ctx = {
    layout: { selectPanel(id) { panelSelections.push(id); } },
    slots: {
      inject(_name, fn) { return fn(); },
      register(slot, component) { registrations.push({ slot, component }); return () => {}; },
    },
    effect(fn) { const dispose = fn(); return dispose; },
  };
  const env = {
    window: null,
    React,
    fetch: fetchMock,
    setInterval() { return intervals.length; },
    clearInterval() {},
    sessionStorage: {
      getItem: (key) => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    location: { reload() { reloads += 1; } },
    console,
    URL,
    encodeURIComponent,
  };
  let loaded = null;
  const sandbox = {
    window: null, globalThis: null, React, fetch: fetchMock,
    setInterval: () => 1, clearInterval: () => {},
    sessionStorage: env.sessionStorage, location: env.location, console, URL, encodeURIComponent,
    localStorage: {
      getItem: (key) => prefs.has(key) ? prefs.get(key) : null,
      setItem: (key, value) => prefs.set(key, String(value)),
      removeItem: (key) => prefs.delete(key),
    },
    dispatchEvent: (event) => { events.push(event); return true; },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.__ModuleLoader__ = { load(module) { loaded = module.factory(() => React); } };
  vm.runInNewContext(pluginSource, sandbox);
  assert.ok(loaded, '插件模块未加载');
  assert.ok(typeof loaded.apply === 'function');
  assert.deepEqual(Array.from(loaded.inject), ['slots', 'layout']);
  loaded.apply({ layout: ctx.layout, slots: ctx.slots, effect: (fn) => fn() });
  assert.equal(registrations.length, 2);
  assert.deepEqual(registrations.map((r) => r.slot.name), ['conversation.input.left', 'sidebar.workspaces.remoteHosts']);
  assert.equal(registrations[0].slot.id, 'dshm-host-switch-input');
  assert.equal(registrations[1].slot.id, 'dshm-host-switch-map');

  function renderTree() {
    reactState.hookIndex = 0;
    const el = registrations[0].component({});
    assert.equal(typeof el.type, 'function');
    return el.type(el.props);
  }
  reactState.hooks = [];
  let tree = renderTree();
  await new Promise((resolve) => setTimeout(resolve, 20));
  tree = renderTree();
  const flat = (node, out = []) => {
    if (node === null || node === undefined) return out;
    if (Array.isArray(node)) { node.forEach((child) => flat(child, out)); return out; }
    if (typeof node === 'object') {
      out.push(node);
      if (node.children) node.children.forEach((child) => flat(child, out));
      if (node.props && node.props.children) flat(node.props.children, out);
    }
    return out;
  };
  let nodes = flat(tree);
  const findBtn = (label) => nodes.find((n) => n.type === 'button' && (n.children || []).some((c) => c === label || (c && c.children && c.children.includes(label))));
  const trigger = nodes.find((n) => n.type === 'button' && /当前主机/.test(String(n.props['aria-label'] || '')));
  assert.ok(trigger, '缺少主机选择按钮');
  assert.ok(JSON.stringify(tree).includes('本机'));
  trigger.props.onClick();
  tree = renderTree();
  nodes = flat(tree);
  assert.ok(JSON.stringify(tree).includes('办公室 PC'), '菜单应列出已配对主机');
  assert.ok(JSON.stringify(tree).includes('家里 PC'));
  // 选择远端主机：调 connect → 写 sessionStorage → reload
  const officeRow = nodes.find((n) => n.props && n.props['data-host-id'] === 'oss-aaaa');
  assert.ok(officeRow);
  const officeSwitch = flat(officeRow).find((n) => n.type === 'button' && n.props.className && n.props.className.includes('dshm-hostx-main'));
  assert.ok(officeSwitch);
  officeSwitch.props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(requests.some(([method, url, body]) => method === 'POST' && url === '/dshm-hosts/api/connect' && body && body.hostId === 'oss-aaaa'));
  assert.equal(storage.get('dshm.activeHostId'), 'oss-aaaa');
  assert.equal(reloads, 1);
  // 选择器不再重复提供重命名/移除：这些统一收口到「设备与连接 → 远程主机」
  tree = renderTree();
  nodes = flat(tree);
  assert.ok(!nodes.some((n) => n.type === 'button' && /重命名主机|移除主机/.test(String(n.props && n.props['aria-label'] || ''))), '选择器不应重复重命名/移除入口');
  // 管理入口：写入远程主机分区偏好、打开设备与连接、广播分区事件
  if (!JSON.stringify(tree).includes('dshm-hostx-footBtn')) {
    const triggerAgain = nodes.find((n) => n.type === 'button' && /当前主机/.test(String(n.props['aria-label'] || '')));
    triggerAgain.props.onClick();
    tree = renderTree();
    nodes = flat(tree);
  }
  const manageBtn = nodes.find((n) => n.type === 'button' && n.props && n.props.className === 'dshm-hostx-footBtn');
  assert.ok(manageBtn, '缺少管理远端主机入口');
  manageBtn.props.onClick();
  assert.equal(prefs.get('dshm-device-section'), 'remote');
  assert.deepEqual(panelSelections, ['dshm-device-control']);
  assert.ok(events.some((event) => event.type === 'dshm-device-section' && event.detail === 'remote'));

  // 侧栏映射区：本机为当前主机时列出已配对主机的工作区与会话；点击远端会话
  // 切换主机并写入待打开会话；当前为远端主机时把「本机」也映射回来。
  const renderMap = () => {
    reactState.hookIndex = 0;
    const el = registrations[1].component({});
    return el.type(el.props);
  };
  storage.delete('dshm.activeHostId');
  storage.delete('dshm.activeHostName');
  reloads = 0;
  reactState.hooks = [];
  let mapTree = renderMap();
  await new Promise((resolve) => setTimeout(resolve, 20));
  mapTree = renderMap();
  assert.ok(JSON.stringify(mapTree).includes('远端项目'), '映射区应显示远端主机工作区');
  assert.ok(JSON.stringify(mapTree).includes('远端会话'), '映射区应显示远端主机会话');
  assert.ok(!JSON.stringify(mapTree).includes('本机'), '本机为当前主机时不再重复映射本机');
  nodes = flat(mapTree);
  const remoteSessionBtn = nodes.find((n) => n.type === 'button' && n.props && n.props.className === 'dshm-mapSessionBtn'
    && JSON.stringify(n).includes('远端会话'));
  assert.ok(remoteSessionBtn, '缺少远端会话按钮');
  remoteSessionBtn.props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(storage.get('dshm.activeHostId'), 'oss-aaaa');
  const pending = JSON.parse(storage.get('dshm.pendingOpenSession') || '{}');
  assert.equal(pending.hostId, 'oss-aaaa');
  assert.equal(pending.sessionId, 'rs-1');
  assert.equal(reloads, 1);

  // 切到远端后，映射区显示被映射回来的本机工作区/会话
  storage.set('dshm.activeHostId', 'oss-aaaa');
  storage.delete('dshm.pendingOpenSession');
  reloads = 0;
  reactState.hooks = [];
  mapTree = renderMap();
  await new Promise((resolve) => setTimeout(resolve, 20));
  mapTree = renderMap();
  const remoteTreeText = JSON.stringify(mapTree);
  assert.ok(remoteTreeText.includes('本机') && remoteTreeText.includes('本地会话'), '远端主机激活时应映射本机工作区/会话');
  assert.ok(!remoteTreeText.includes('办公室 PC'), '当前激活的远端主机不重复映射');
  nodes = flat(mapTree);
  const localSessionBtn = nodes.find((n) => n.type === 'button' && n.props && n.props.className === 'dshm-mapSessionBtn'
    && JSON.stringify(n).includes('本地会话'));
  assert.ok(localSessionBtn, '缺少本机会话按钮');
  localSessionBtn.props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(storage.has('dshm.activeHostId'), false, '点击本机会话应切回本机');
  assert.equal(JSON.parse(storage.get('dshm.pendingOpenSession') || '{}').hostId, '');
  assert.equal(reloads, 1);

  // 页面重载后待打开会话：当前主机匹配且会话已在列表中 ⇒ 调用 uiWorkspace.openSession 并清理标记
  storage.set('dshm.activeHostId', 'oss-aaaa');
  storage.set('dshm.pendingOpenSession', JSON.stringify({ hostId: 'oss-aaaa', sessionId: 'rs-1' }));
  const opened = [];
  const ctxPending = {
    layout: ctx.layout,
    slots: ctx.slots,
    effect: (fn) => fn(),
    get(name) {
      if (name === 'uiWorkspace') return { openSession: (id) => opened.push(id) };
      if (name === 'sessions') return { list: { getSnapshot: () => ({ ids: ['rs-1'], byId: { 'rs-1': { sessionId: 'rs-1' } } }) } };
      return null;
    },
  };
  loaded.apply(ctxPending);
  assert.deepEqual(opened, ['rs-1'], '重载后应自动打开待接管的远端会话');
  assert.equal(storage.has('dshm.pendingOpenSession'), false, '打开后应清理待打开标记');
});

if (process.exitCode) {
  console.error(`\nFAIL：host-switch 门禁失败（通过 ${passed} 项）`);
  process.exit(1);
}
console.log(`\n✅ 通过：host-switch 门禁 ${passed} 项（注册表/凭据/代理/mux/路由/管理 API/垫片/插件）`);
