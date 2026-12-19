'use strict';
/*
 * 远端主机管理接口（本机 /dshm-hosts/api/*）。
 *
 * 只服务本机 WebView 插件（host-switch），只返回主机元数据，不返回任何凭据。
 * 所有错误以 HTTP 200 {ok:false,error} 返回（与 dshm-remote / dshm-oss 面板接口同约定）。
 */
const path = require('node:path');
const hostRegistry = require('./dshm-host-registry.cjs');
const hostStore = require('./dshm-oss-host-store.cjs');
const nativeStore = require('./dshm-native-host-store.cjs');
const ossConnect = require('./dshm-oss-connect.cjs');
const overviewMod = require('./dshm-hosts-overview.cjs');

const PREFIX = '/dshm-hosts/api';

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function registerHostsApi(ctx, options) {
  const opts = options || {};
  const home = typeof opts.home === 'string' ? opts.home : '';
  const coreDir = typeof opts.coreDir === 'string' ? opts.coreDir : '';
  if (!ctx || !ctx.webServer || typeof ctx.webServer.register !== 'function') return null;
  const registry = hostRegistry.getRegistry(home);
  const connector = ossConnect.getOssConnector(home, { coreDir });
  const nativeBridge = opts.nativeBridge || null;
  try { hostStore.migrateLegacy(home, registry); } catch (e) { /* 忽略 */ }

  const sendJson = (response, status, body) => {
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    response.end(JSON.stringify(body));
  };
  const loopback = (request) => {
    const host = String(request.headers.host || '');
    return /^127\.0\.0\.1:\d+$/.test(host)
      && ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.socket.remoteAddress)
      && (!request.headers.origin || request.headers.origin === `http://${host}`);
  };
  const readBody = async (request) => {
    let text = '';
    for await (const chunk of request) {
      text += chunk.toString('utf8');
      if (Buffer.byteLength(text) > 16384) throw new Error('body too large');
    }
    return text;
  };

  const hostStatus = (host) => {
    if (host.provider === 'native') {
      if (nativeBridge && typeof nativeBridge.connectionStatus === 'function') {
        return nativeBridge.connectionStatus(host.id);
      }
      return nativeStore.readNativeBinding(home, host.id) ? (host.lastKnownStatus || 'unknown') : 'reauth';
    }
    return connector.connectionStatus(host.id);
  };

  /* 只向渲染层暴露可展示字段；远端设备 ID/服务器地址等留在宿主进程。 */
  const publicHost = (host) => ({
    id: host.id,
    provider: host.provider,
    name: host.name,
    status: hostStatus(host),
    lastConnectedAt: host.lastConnectedAt,
    lastKnownStatus: host.lastKnownStatus,
    remoteCoreVersion: host.remoteCoreVersion,
    protocolVersion: host.protocolVersion,
    updatedAt: host.updatedAt,
    canRename: true,
    canRemove: true,
  });

  let lastHostSummary = null;
  const hostDiag = (line) => {
    try {
      if (typeof globalThis.__DSHM_HOST_DIAG__ === 'function') globalThis.__DSHM_HOST_DIAG__(line);
    } catch (e) { /* 忽略 */ }
  };
  const listPayload = () => {
    try { hostStore.migrateLegacy(home, registry); } catch (e) { /* 忽略 */ }
    const hosts = registry.list().map(publicHost);
    const summary = hosts.map((h) => `${h.id}:${h.provider}:${h.name}:${h.status}`).join(' | ');
    if (summary !== lastHostSummary) {
      lastHostSummary = summary;
      hostDiag('已配对主机列表：' + (summary || '（空）'));
    }
    return { hosts, localName: '本机' };
  };

  /* 主界面映射视图：本机 + 所有已配对主机的只读工作区/会话摘要（带短缓存）。 */
  const overview = overviewMod.createOverviewService({
    ctx,
    connector,
    nativeBridge,
    coreDir,
    listHosts: () => registry.list(),
    hostStatus,
  });
  try {
    registry.onChange(() => overview.invalidate());
  } catch (e) { /* 忽略 */ }

  ctx.webServer.register({
    kind: 'prefix',
    path: PREFIX,
    auth: 'required',
    handler: async (request, response) => {
      if (!loopback(request)) { sendJson(response, 403, { ok: false, error: 'forbidden' }); return; }
      let url;
      try { url = new URL(request.url || '/', 'http://127.0.0.1'); } catch (e) {
        sendJson(response, 400, { ok: false, error: 'bad_request' });
        return;
      }
      const action = url.pathname.slice(PREFIX.length).replace(/^\/+/, '');
      try {
        if (action === 'list') {
          if (request.method !== 'GET') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
          sendJson(response, 200, Object.assign({ ok: true }, listPayload()));
          return;
        }
        if (action === 'overview') {
          if (request.method !== 'GET') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
          const data = await overview.collect();
          sendJson(response, 200, { ok: true, local: data.local, hosts: data.hosts });
          return;
        }
        if (request.method !== 'POST') { sendJson(response, 405, { ok: false, error: 'method' }); return; }
        const mediaType = String(request.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
        if (mediaType !== 'application/json') { sendJson(response, 415, { ok: false, error: 'content-type' }); return; }
        let bodyText;
        try { bodyText = await readBody(request); } catch (e) {
          sendJson(response, 413, { ok: false, error: 'body too large' });
          return;
        }
        let body = {};
        try { body = bodyText.length > 0 ? JSON.parse(bodyText) : {}; } catch (e) {
          sendJson(response, 400, { ok: false, error: 'bad_json' });
          return;
        }
        if (!isRecord(body)) { sendJson(response, 400, { ok: false, error: 'bad_json' }); return; }

        if (action === 'rename') {
          const hostId = typeof body.hostId === 'string' ? body.hostId : '';
          if (!registry.has(hostId)) throw new Error('远端主机不存在');
          const host = registry.rename(hostId, body.name);
          overview.invalidate();
          sendJson(response, 200, { ok: true, host: publicHost(host), hosts: listPayload().hosts });
          return;
        }
        if (action === 'remove') {
          const hostId = typeof body.hostId === 'string' ? body.hostId : '';
          const existing = registry.get(hostId);
          if (existing === null) throw new Error('远端主机不存在');
          if (existing.provider === 'native') {
            if (nativeBridge && typeof nativeBridge.disconnectHost === 'function') await nativeBridge.disconnectHost(hostId);
            nativeStore.deleteNativeBinding(home, hostId);
          } else {
            await connector.disconnectHost(hostId);
            hostStore.deleteHostBinding(home, hostId);
            try { hostStore.markHostRemoved(home, hostId); } catch (e) { /* 忽略 */ }
            try { hostStore.clearLegacyIfMatch(home, existing.remoteDeviceId); } catch (e) { /* 忽略 */ }
          }
          registry.remove(hostId);
          overview.invalidate();
          sendJson(response, 200, { ok: true, hosts: listPayload().hosts });
          return;
        }
        if (action === 'connect' || action === 'refresh') {
          const hostId = typeof body.hostId === 'string' ? body.hostId : '';
          const host = registry.get(hostId);
          if (host === null) throw new Error('远端主机不存在');
          let result;
          if (host.provider === 'native') {
            if (!nativeBridge || typeof nativeBridge.probeHost !== 'function') throw new Error('原生远端提供方未就绪');
            result = await nativeBridge.probeHost(hostId);
          } else {
            result = await connector.probeHost(hostId);
          }
          overview.invalidate();
          sendJson(response, 200, {
            ok: true,
            host: publicHost(registry.get(hostId) || result.host),
            info: result.info,
            hosts: listPayload().hosts,
          });
          return;
        }
        if (action === 'disconnect') {
          const hostId = typeof body.hostId === 'string' ? body.hostId : '';
          const host = registry.get(hostId);
          if (host === null) throw new Error('远端主机不存在');
          if (host.provider === 'native') {
            if (nativeBridge && typeof nativeBridge.disconnectHost === 'function') await nativeBridge.disconnectHost(hostId);
          } else {
            await connector.disconnectHost(hostId);
          }
          sendJson(response, 200, { ok: true, hosts: listPayload().hosts });
          return;
        }
        sendJson(response, 404, { ok: false, error: 'unknown_action' });
      } catch (error) {
        const message = error && error.message ? String(error.message) : String(error);
        const code = error && typeof error.code === 'string' ? error.code : undefined;
        sendJson(response, 200, Object.assign({ ok: false, error: message }, code ? { code } : {}));
      }
    },
  });
  return { registry, connector };
}

module.exports = { registerHostsApi, PREFIX };
