import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { createHash, randomUUID, X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { PairingService } from './core/pairing.mjs';
import { generateIdentityPrivate, identityPublicFromPrivate, randomToken, sealPairing } from './core/crypto.mjs';
import { connect, acceptUpgrade } from './core/ws.mjs';
import { clientHandshake } from './core/tunnel.mjs';

const LIMIT = 8 * 1024 * 1024;
const OFFICE_LIMIT = 100 * 1024;
const OFFICE_PATH = '/__hostkit/office-copy-v1';

// 配对URI不是普通URL；严禁将其中的token写入日志或用dsh字段选择网络出口。
export function parsePhonePairing(uri, now = Date.now()) {
  const p = PairingService.fromUri(uri.trim());
  if (!p.host || !/^[a-zA-Z0-9.:[\]-]+$/.test(p.host) || p.host === '0.0.0.0' || p.host === '::') throw new Error('配对地址无效');
  if (!Number.isInteger(p.port) || p.port < 1 || p.port > 65535) throw new Error('配对端口无效');
  if (!Number.isSafeInteger(p.expiresAt) || p.expiresAt <= now) throw new Error('配对已过期，请在PC重新生成');
  if (!/^[A-Za-z0-9_-]{43}$/.test(p.hostkitPub) || Buffer.from(p.hostkitPub, 'base64url').toString('base64url') !== p.hostkitPub) throw new Error('设备公钥无效');
  if (!p.pairId || !p.pairToken) throw new Error('缺少配对票据');
  const host = p.host.replace(/^\[|\]$/g, '');
  const privateV4 = isIP(host) === 4 && (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host));
  const privateV6 = isIP(host) === 6 && (host === '::1' || /^(fc|fd)[a-f0-9]{2}:|^fe[89ab][a-f0-9]:/i.test(host));
  if (!p.tls && !privateV4 && !privateV6 && host !== 'localhost') throw new Error('公网配对必须使用有效TLS证书');
  if (p.certFp && !/^[a-fA-F0-9]{32}$/.test(p.certFp)) throw new Error('证书指纹无效');
  return p;
}

export function certCheck(fp) {
  return (host, cert) => {
    const ip = host.replace(/^\[|\]$/g, '');
    if (isIP(ip) === 6) {
      if (!cert.raw || !new X509Certificate(cert.raw).checkIP(ip)) return new Error('证书 IPv6 地址不匹配');
    }
    const error = isIP(ip) === 6 ? undefined : tls.checkServerIdentity(host, cert);
    if (error) return error;
    if (fp && cert.fingerprint256.replace(/:/g, '').toLowerCase().slice(0, 32) !== fp.toLowerCase()) return new Error('证书指纹不匹配');
    return undefined;
  };
}

export function requestJson(url, body, options = {}) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST', headers: { 'content-type': 'application/json', 'content-length': data.length },
      timeout: 10000, ...options,
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total > 65536) req.destroy(new Error('配对响应过大'));
        else chunks.push(chunk);
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`配对被拒绝（HTTP ${res.statusCode}），请重新生成配对URI`));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch { reject(new Error('配对响应无效')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('连接PC超时，请检查网络与防火墙')));
    req.on('error', reject);
    req.end(data);
  });
}

function storageHost(host) {
  return String(host || '').replace(/^\[|\]$/g, '');
}

function endpointAuthority(host, port) {
  const clean = storageHost(host);
  return `${clean.includes(':') ? '[' + clean + ']' : clean}:${port}`;
}

export class PhoneTunnel {
  static async pair(uri, token = '') {
    const p = parsePhonePairing(uri);
    if (!p.dshToken && !token) throw new Error('缺少DSH token，请填写PC启动token或使用 --with-dsh-token');
    const devicePrivate = generateIdentityPrivate();
    const devicePublic = identityPublicFromPrivate(devicePrivate);
    const deviceId = randomUUID();
    const authority = endpointAuthority(p.host, p.port);
    const options = p.tls ? { checkServerIdentity: certCheck(p.certFp) } : {};
    const reply = await requestJson(new URL(`${p.tls ? 'https' : 'http'}://${authority}/pair`), sealPairing({
      pairId: p.pairId, pairToken: p.pairToken, deviceId, devicePub: devicePublic, deviceName: 'DSHM 手机',
    }, devicePrivate, p.hostkitPub), options);
    if (reply.hostkitPub !== p.hostkitPub || reply.deviceId !== deviceId) throw new Error('PC身份不匹配，已拒绝连接');
    const ws = await connect(new URL(`${p.tls ? 'wss' : 'ws'}://${authority}/tunnel`), options);
    let client;
    try {
      client = await clientHandshake(ws, { deviceId, devicePrivate, devicePublic, hostkitPublic: p.hostkitPub });
      const tunnel = new PhoneTunnel(client, p.name, p.hostkitPub);
      tunnel.identity = {
        deviceId,
        devicePrivate,
        devicePublic,
        hostkitPub: p.hostkitPub,
        host: storageHost(p.host),
        port: p.port,
        tls: p.tls === true,
        certFp: p.certFp || '',
        dshToken: p.dshToken || token,
      };
      await tunnel.authenticate(p.dshToken || token);
      return tunnel;
    } catch (error) {
      if (client) client.close();
      ws.destroy();
      throw error;
    }
  }

  /**
   * 使用本机已保存的配对身份重新握手（PC 端白名单仍信任该设备时无需重新扫码）。
   * DSH token 失效时抛出授权错误，由上层标记为需重新配对。
   */
  static async reconnect(record) {
    if (!record || typeof record !== 'object') throw new Error('缺少已保存的主机凭据');
    const host = storageHost(record.host);
    const port = Number(record.port);
    if (!host || !/^[a-zA-Z0-9.:[\]-]+$/.test(host) || host === '0.0.0.0' || host === '::'
      || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('已保存的主机地址无效');
    }
    if (typeof record.hostkitPub !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(record.hostkitPub)
      || Buffer.from(record.hostkitPub, 'base64url').toString('base64url') !== record.hostkitPub) {
      throw new Error('hostkit 主机公钥无效');
    }
    if (typeof record.deviceId !== 'string' || !record.deviceId
      || typeof record.devicePrivate !== 'string' || record.devicePrivate.length < 20
      || typeof record.devicePublic !== 'string' || record.devicePublic.length < 20) {
      throw new Error('缺少已保存的设备身份，请重新配对');
    }
    if (!record.dshToken) throw new Error('缺少DSH启动令牌，请重新配对');
    const tls = record.tls === true;
    const ip = isIP(host);
    const privateV4 = ip === 4 && (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host));
    const privateV6 = ip === 6 && (host === '::1' || /^(fc|fd)[a-f0-9]{2}:|^fe[89ab][a-f0-9]:/i.test(host));
    if (!tls && !privateV4 && !privateV6 && host !== 'localhost') throw new Error('公网配对必须使用有效TLS证书');
    const authority = endpointAuthority(host, port);
    const options = tls ? { checkServerIdentity: certCheck(record.certFp || '') } : {};
    const ws = await connect(new URL(`${tls ? 'wss' : 'ws'}://${authority}/tunnel`), options);
    let client;
    try {
      try {
        client = await clientHandshake(ws, {
          deviceId: record.deviceId,
          devicePrivate: record.devicePrivate,
          devicePublic: record.devicePublic,
          hostkitPublic: record.hostkitPub,
        });
      } catch (error) {
        if (/handshake rejected/i.test(String(error && error.message))) {
          throw new Error('设备已不在PC配对白名单，请重新配对');
        }
        throw error;
      }
      const tunnel = new PhoneTunnel(client, record.name || host, record.hostkitPub);
      tunnel.identity = {
        deviceId: record.deviceId,
        devicePrivate: record.devicePrivate,
        devicePublic: record.devicePublic,
        hostkitPub: record.hostkitPub,
        host,
        port,
        tls,
        certFp: record.certFp || '',
        dshToken: record.dshToken,
      };
      await tunnel.authenticate(record.dshToken);
      return tunnel;
    } catch (error) {
      if (client) client.close();
      ws.destroy();
      throw error;
    }
  }

  constructor(client, name, hostkitPublic = '') {
    this.client = client;
    this.name = name;
    this.officePeerId = hostkitPublic === '' ? '' : `SHA256:${createHash('sha256').update(Buffer.from(hostkitPublic, 'base64url')).digest('base64').replace(/=+$/, '')}`;
    this.pending = new Map();
    this.streams = new Map();
    this.opening = new Map();
    this.cookies = new Map();
    this.localSockets = new Set();
    this.frameAncestor = '';
    this.workspacePhase = 'loading';
    this.client.on('envelope', (frame) => this.receive(frame));
    this.client.on('error', () => this.close());
    this.client.on('close', () => this.close());
  }

  remember(headers) {
    const raw = headers?.['set-cookie'];
    for (const cookie of raw ? (Array.isArray(raw) ? raw : [raw]) : []) {
      const pair = cookie.split(';')[0];
      const split = pair.indexOf('=');
      if (split > 0) this.cookies.set(pair.slice(0, split), pair.slice(split + 1));
    }
  }

  receive(frame) {
    if (frame.kind === 'http-res' || frame.kind === 'error' || frame.kind === 'ws-open-res') {
      const task = this.pending.get(frame.id);
      if (task) {
        this.pending.delete(frame.id);
        if (frame.kind === 'error' || frame.ok === false) task.reject(new Error('PC请求失败：' + (frame.code || 'unknown')));
        else task.resolve(frame);
      }
    }
    const socket = this.streams.get(frame.id);
    if (!socket && (frame.kind === 'ws-data' || frame.kind === 'ws-close') && this.opening.has(frame.id)) {
      const queue = this.opening.get(frame.id);
      queue.push(frame);
      if (queue.length > 256) this.close();
      return;
    }
    if (socket && frame.kind === 'ws-data') socket.send(Buffer.from(frame.dataB64, 'base64'), { binary: frame.t === 'b' });
    if (socket && frame.kind === 'ws-close') socket.close(frame.code || 1000, 'PC已关闭连接');
  }

  call(frame, timeoutMs = 30000) {
    if (this.client.closed) return Promise.reject(new Error('PC连接已断开'));
    frame.id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(frame.id); this.opening.delete(frame.id); reject(new Error('PC响应超时')); }, timeoutMs);
      this.pending.set(frame.id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); this.opening.delete(frame.id); reject(error); }
      });
      if (frame.kind === 'ws-open') this.opening.set(frame.id, []);
      try { this.client.send(frame); } catch (error) { this.pending.delete(frame.id); this.opening.delete(frame.id); clearTimeout(timer); reject(error); }
    });
  }

  async officeRequest(payload) {
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('office payload must be a JSON object');
    let json;
    try { json = JSON.stringify(payload); } catch { throw new TypeError('office payload is not JSON serializable'); }
    if (typeof json !== 'string') throw new TypeError('office payload is not JSON serializable');
    const body = Buffer.from(json, 'utf8');
    const bodyB64 = body.toString('base64');
    if (bodyB64.length > OFFICE_LIMIT) throw new RangeError('office payload exceeds 100 KiB');
    const reply = await this.call({ kind: 'http', method: 'POST', path: OFFICE_PATH, headers: { 'content-type': 'application/json' }, bodyB64 });
    if (reply.error) throw new Error(`office request failed: ${reply.error}`);
    if (reply.status !== 200) throw new Error(`office endpoint unavailable (HTTP ${reply.status})`);
    if (typeof reply.bodyB64 !== 'string' || reply.bodyB64.length > OFFICE_LIMIT) throw new RangeError('office result exceeds 100 KiB');
    const resultBytes = Buffer.from(reply.bodyB64 || '', 'base64');
    let result;
    try { result = JSON.parse(resultBytes.toString('utf8')); } catch { throw new Error('office response is invalid JSON'); }
    if (result === null || typeof result !== 'object' || Array.isArray(result)) throw new Error('office response is not a JSON object');
    return result;
  }

  headers(input = {}) {
    const out = {};
    // 本地代理先校验Origin，再终止浏览器边界；不伪造远端Host/Origin。
    for (const [key, value] of Object.entries(input)) {
      if (!['host', 'origin', 'referer', 'cookie', 'connection', 'upgrade', 'content-length'].includes(key.toLowerCase()) && !key.toLowerCase().startsWith('sec-')) out[key] = value;
    }
    if (this.cookies.size) out.cookie = [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; ');
    return out;
  }

  async authenticate(token) {
    if (!token) throw new Error('缺少DSH token，请填写PC启动token或使用 --with-dsh-token');
    const reply = await this.call({ kind: 'http', method: 'GET', path: '/?token=' + encodeURIComponent(token), headers: {}, bodyB64: '' });
    this.remember(reply.headers);
    if (reply.status === 401 || reply.status === 403 || this.cookies.size === 0) throw new Error('DSH授权失败，请获取PC重启后的最新token');
  }

  async ensureServer() {
    if (this.server) return;
    const server = http.createServer((req, res) => { void this.handle(req, res); });
    server.on('upgrade', (req, socket, head) => { void this.upgrade(req, socket, head); });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    this.server = server;
    this.origin = `http://127.0.0.1:${server.address().port}`;
  }

  async startLocal(parentOrigin = '') {
    if (parentOrigin && !/^http:\/\/127\.0\.0\.1:\d+$/.test(parentOrigin)) throw new Error('工作区来源无效');
    this.frameAncestor = parentOrigin;
    this.capability = randomToken(32);
    this.session = randomToken(32);
    await this.ensureServer();
    return `${this.origin}/__dshm_bootstrap/${this.capability}`;
  }

  /**
   * 供本机同源代理使用的无 iframe 本地转发入口：返回 origin/host/cookie，
   * 主界面通过该入口把 /api 请求和 remote.mux 原样转发到加密隧道。
   */
  async startLoopbackProxy() {
    if (this.closed) throw new Error('PC连接已断开');
    await this.ensureServer();
    if (!this.session) this.session = randomToken(32);
    return {
      origin: this.origin,
      host: this.origin.slice(7),
      cookie: `dshm_remote=${this.session}`,
    };
  }

  resumeLocal(parentOrigin) {
    if (this.closed || !this.origin || this.frameAncestor !== parentOrigin || !parentOrigin) return '';
    this.capability = randomToken(32);
    return `${this.origin}/__dshm_bootstrap/${this.capability}`;
  }

  allowed(req, websocket = false) {
    const site = req.headers['sec-fetch-site'];
    const embeddedNavigation = !websocket && this.frameAncestor !== ''
      && req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate'
      && req.headers['sec-fetch-dest'] === 'iframe' && site === 'same-site';
    const source = req.headers.origin === this.origin
      || (!websocket && req.headers.origin === undefined && (site === 'same-origin' || embeddedNavigation));
    return !this.closed && req.headers.host === this.origin.slice(7)
      && source
      && (!site || site === 'same-origin' || embeddedNavigation)
      && /^\/(?!\/)/.test(req.url) && !/[\\\r\n]/.test(req.url)
      && String(req.headers.cookie || '').split(/;\s*/).includes(`dshm_remote=${this.session}`);
  }

  async handle(req, res) {
    const navigation = req.headers.origin === undefined && req.headers['sec-fetch-mode'] === 'navigate'
      && ['same-origin', 'same-site', 'none'].includes(req.headers['sec-fetch-site']);
    if (!this.closed && navigation && this.capability && req.method === 'GET'
      && req.url === `/__dshm_bootstrap/${this.capability}`
      && req.headers.host === this.origin.slice(7)) {
      this.capability = '';
      const ancestors = this.frameAncestor === '' ? "'none'" : this.frameAncestor;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': `dshm_remote=${this.session}; HttpOnly; SameSite=Strict; Path=/`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': `default-src 'none'; base-uri 'none'; frame-ancestors ${ancestors}` });
      res.end('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><title>连接PC</title><a href="/">进入PC工作区</a>');
      return;
    }
    if (!this.allowed(req)) { res.writeHead(403); res.end('本地远程会话未授权'); return; }
    if (req.method === 'POST' && req.url === '/__dshm_disconnect') {
      res.writeHead(200, { 'cache-control': 'no-store', 'set-cookie': 'dshm_remote=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/' });
      res.once('finish', () => this.close());
      res.end('已断开PC');
      return;
    }
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > LIMIT) throw new Error('请求超过8MiB');
        chunks.push(chunk);
      }
      const reply = await this.call({ kind: 'http', method: req.method, path: req.url, headers: this.headers(req.headers), bodyB64: Buffer.concat(chunks).toString('base64') });
      this.remember(reply.headers);
      const headers = { ...reply.headers, 'referrer-policy': 'no-referrer' };
      delete headers['set-cookie'];
      if (this.frameAncestor !== '') {
        delete headers['x-frame-options'];
        delete headers['X-Frame-Options'];
        const ancestors = `frame-ancestors ${this.frameAncestor}`;
        for (const key of ['content-security-policy', 'content-security-policy-report-only']) {
          const csp = headers[key];
          if (typeof csp !== 'string') continue;
          headers[key] = /frame-ancestors/i.test(csp)
            ? csp.replace(/frame-ancestors[^;]*/i, ancestors)
            : `${csp}; ${ancestors}`;
        }
      }
      if (req.url === '/' && reply.status >= 400) this.workspacePhase = 'failed';
      if (headers.location && (!/^\/(?!\/)/.test(headers.location) || /[\\\r\n]/.test(headers.location))) {
        res.writeHead(502); res.end('拒绝远端跨源重定向'); return;
      }
      res.writeHead(reply.status, headers);
      res.end(Buffer.from(reply.bodyB64 || '', 'base64'));
    } catch {
      if (req.url === '/') this.workspacePhase = 'failed';
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('PC连接不可用，请返回手机远程PC入口重新配对');
    }
  }

  async upgrade(req, socket, head) {
    if (!this.allowed(req, true)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    try {
      const frame = { kind: 'ws-open', path: req.url, headers: this.headers(req.headers) };
      await this.call(frame);
      const local = acceptUpgrade(req, socket, head);
      if (req.url.split('?')[0] === '/api/remote.mux') this.workspacePhase = 'ready';
      this.streams.set(frame.id, local);
      this.localSockets.add(local);
      const queued = this.opening.get(frame.id) || [];
      this.opening.delete(frame.id);
      for (const packet of queued) this.receive(packet);
      local.on('message', (data, binary) => this.client.send({ kind: 'ws-data', id: frame.id, dataB64: data.toString('base64'), t: binary ? 'b' : 't' }));
      local.on('error', () => local.destroy());
      local.on('close', () => {
        this.streams.delete(frame.id); this.localSockets.delete(local);
        this.client.send({ kind: 'ws-close', id: frame.id, code: 1000 });
      });
    } catch { socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'); }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.capability = '';
    this.session = '';
    this.cookies.clear();
    for (const task of this.pending.values()) task.reject(new Error('PC连接已断开，请重新配对'));
    this.pending.clear();
    this.client.close();
    for (const socket of this.localSockets) socket.destroy();
    this.localSockets.clear();
    this.opening.clear();
    this.server?.closeAllConnections();
    this.server?.close();
  }
}
