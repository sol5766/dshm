'use strict';
const { createHash, randomBytes, timingSafeEqual, X509Certificate } = require('node:crypto');
const { isIP } = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const officeTransfer = require('./dshm-office-transfer.cjs');
const nativeStore = require('./dshm-native-host-store.cjs');
const hostRegistry = require('./dshm-host-registry.cjs');

/*
 * 提交即时反馈（防重复点击 + 「正在处理」状态）。
 * CSP 用这段脚本的 sha256 哈希钉死唯一许可，不放开任何其他脚本来源；
 * 页面其余部分（样式/结构）仍由 default-src 'none' 兜底。
 */
const SUBMIT_SCRIPT = "document.querySelectorAll('form').forEach(function(f){f.addEventListener('submit',function(){var b=f.querySelector('button');if(b){b.disabled=true;b.textContent='正在处理，请稍候…';}});});";
const SCRIPT_HASH = createHash('sha256').update(SUBMIT_SCRIPT).digest('base64');

function registerRemote(ctx, options = {}) {
  const csrf = randomBytes(32).toString('hex');
  let current;
  let connecting = false;
  let epoch = 0;
  const home = typeof options.home === 'string' ? options.home : '';
  const hostStateDir = path.join(home || os.tmpdir(), 'device-control', 'hostkit');
  const historyFile = path.join(home || os.tmpdir(), 'device-control', 'remote-history.json');
  let history = [];
  try {
    const saved = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
    if (Array.isArray(saved)) history = saved.filter((item) => item && /^[a-f0-9]{32}$/.test(item.id)
      && /^[a-zA-Z0-9.:[\]-]+$/.test(item.host) && Number.isInteger(item.port) && item.port > 0 && item.port <= 65535)
      .slice(0, 20).map((item) => ({ id: item.id, host: item.host, port: item.port, name: String(item.name || '').slice(0, 120), connectedAt: Number(item.connectedAt) || 0 }));
  } catch {}
  const rememberPeer = (uri, name) => {
    try {
      const value = String(uri);
      const query = value.indexOf('?');
      if (query < 0) return;
      const normalized = new URL('https://pair/?' + value.slice(query + 1));
      const params = normalized.searchParams;
      const host = params.get('host') || '';
      const port = Number(params.get('port'));
      if (!/^[a-zA-Z0-9.:[\]-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return;
      const id = createHash('sha256').update(host + ':' + port + ':' + (params.get('pub') || '')).digest('hex').slice(0, 32);
      history = [{ id, host, port, name: String(name || host).slice(0, 120), connectedAt: Date.now() }, ...history.filter((item) => item.id !== id)].slice(0, 20);
      fs.mkdirSync(path.dirname(historyFile), { recursive: true });
      fs.writeFileSync(historyFile + '.tmp', JSON.stringify(history), { mode: 0o600 });
      fs.renameSync(historyFile + '.tmp', historyFile);
    } catch {}
  };
  let hostServer = null;
  let hostMode = 'lan';
  let hostStarting = false;
  let hostPairing = null;
  let hostQr = null;
  const officeWorkspace = typeof options.workspace === 'string' && path.isAbsolute(options.workspace)
    ? options.workspace : path.join(home || os.tmpdir(), 'workspace');
  const office = officeTransfer.create({
    home: home || os.tmpdir(),
    workspace: officeWorkspace,
    roots: Array.isArray(options.roots) ? options.roots : [officeWorkspace],
    deviceForm: options.deviceForm || process.env.DSHM_DEVICE_FORM || '',
    hostName: typeof options.deviceName === 'string' ? options.deviceName : 'DSHM 电脑',
    getConnection: () => current && !current.closed ? current : null,
    diag: typeof options.diag === 'function' ? options.diag : () => {},
  });
  const load = options.load || (() => import(pathToFileURL(path.join(__dirname, 'remote', 'phone-client.mjs')).href));
  const safe = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STYLE = 'body{font:14px system-ui;max-width:100%;margin:0;padding:12px;color:#202124;background:#f5f6f8}h1{font-size:20px;margin:4px 0 12px}textarea,input,button{box-sizing:border-box;width:100%;font:inherit;margin:8px 0;padding:10px}textarea{min-height:96px}button{background:#1769df;color:#fff;border:0;border-radius:10px}button:disabled{background:#9ab3e2}section{background:#fff;padding:14px;border-radius:14px}p,li{line-height:1.5;overflow-wrap:anywhere}ol{padding-left:18px;margin:8px 0}ol li{margin:6px 0}code{background:#f1f3f4;padding:1px 5px;border-radius:5px;overflow-wrap:anywhere;font-size:12px}.status{border-radius:8px;padding:8px 10px;margin:8px 0;background:#e8f0fe;color:#174ea6}.status.idle{background:#f1f3f4;color:#5f6368}.msg{border-radius:8px;padding:8px 10px;margin:8px 0;background:#fdecea;color:#c5221f}.msg.info{background:#e6f4ea;color:#137333}.note{color:#5f6368;font-size:12px}';
  const page = (message = '', kind = 'error') => {
    const active = current && !current.closed ? current : null;
    const status = active
      ? `<div class="status">已连接设备：<strong>${safe(active.name || '未命名设备')}</strong>（端到端加密隧道工作中）。粘贴新配对URI会先断开当前连接。</div>`
      : '<div class="status idle">当前未连接设备。按下面步骤拿到对方鸿蒙设备的配对URI后粘贴连接。</div>';
    const notice = message ? `<div class="msg${kind === 'info' ? ' info' : ''}" role="alert">${safe(message)}</div>` : '';
    const steps = '<ol><li>本页原生方案用于<strong>鸿蒙设备之间</strong>（DSHM ↔ DSHM）。让对方在其「被远程连接」生成配对码/二维码。</li><li>扫码，或把对方设备终端/面板上的 <code>dshkit://pair?…</code> 配对URI完整复制，粘贴到下方输入框。</li><li>点「配对并连接」，成功后自动进入对方工作区。配对窗口默认120秒，过期请让对方重新生成。</li></ol>';
    const connectForm = `<form method="post" action="/dshm-remote/connect"><input type="hidden" name="csrf" value="${csrf}"><label>配对URI<textarea name="uri" autocomplete="off" required placeholder="dshkit://pair?..."></textarea></label><label>DSH启动token（URI已含dshToken时可留空）<input type="password" name="token" autocomplete="off"></label><button>配对并连接</button></form>`;
    const disconnectForm = active ? `<form method="post" action="/dshm-remote/disconnect"><input type="hidden" name="csrf" value="${csrf}"><button>断开当前设备连接</button></form>` : '';
    return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>远程连接</title><style>${STYLE}</style><h1>远程连接（鸿蒙设备间）</h1><section>${status}${notice}${steps}${connectForm}${disconnectForm}<p class="note">对方核心仍只监听127.0.0.1，本机经端到端加密隧道访问。配对票据不落盘；DSH token 仅存本机私有凭据用于重连，不写日志。PC 重启后需重新配对。不要分享配对URI或截图。</p></section><script>${SUBMIT_SCRIPT}</script></html>`;
  };
  const html = (res, status, message, kind = 'error') => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${SCRIPT_HASH}'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'` });
    res.end(page(message, kind));
  };
  const sendJson = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
    res.end(JSON.stringify(body));
  };
  const errorText = (error) => {
    const message = String(error && error.message ? error.message : error);
    return /^(配对|设备公钥|缺少|公网|证书|PC身份|DSH授权|连接PC)/.test(message)
      ? message : '连接失败，请核对PC服务、防火墙、配对有效期及TLS证书';
  };
  const nativeHome = () => home || os.tmpdir();
  const persistNativeBinding = (tunnel, token) => {
    try {
      if (!tunnel || !tunnel.identity) return null;
      const binding = nativeStore.saveNativeBinding(nativeHome(), {
        name: tunnel.name,
        host: tunnel.identity.host,
        port: tunnel.identity.port,
        tls: tunnel.identity.tls,
        certFp: tunnel.identity.certFp,
        hostkitPub: tunnel.identity.hostkitPub,
        deviceId: tunnel.identity.deviceId,
        devicePrivate: tunnel.identity.devicePrivate,
        devicePublic: tunnel.identity.devicePublic,
        dshToken: tunnel.identity.dshToken || token,
      });
      tunnel.nativeHostId = binding.hostId;
      const host = hostRegistry.getRegistry(nativeHome()).upsert({
        id: binding.hostId,
        provider: 'native',
        remoteDeviceId: binding.hostId,
        defaultName: nativeStore.defaultNativeName(binding.name, binding.hostkitPub),
        lastKnownStatus: 'online',
        lastConnectedAt: Date.now(),
        protocolVersion: 1,
      });
      return host;
    } catch (e) { return null; }
  };
  const connectTunnel = async (uri, token, parentOrigin = '') => {
    if (connecting) throw new Error('正在连接，请勿重复提交');
    connecting = true;
    const generation = ++epoch;
    try {
      const { PhoneTunnel } = await load();
      const next = await PhoneTunnel.pair(uri, token);
      if (generation !== epoch) { next.close(); throw new Error('连接已取消'); }
      let url;
      try { url = await next.startLocal(parentOrigin); } catch (error) { next.close(); throw error; }
      if (generation !== epoch) { next.close(); throw new Error('连接已取消'); }
      const host = persistNativeBinding(next, token);
      current?.close();
      current = next;
      currentPeer = { uri, name: next.name, hostId: host ? host.id : '' };
      return url;
    } finally { connecting = false; }
  };
  let currentPeer;
  const readHostReady = () => {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(home || os.tmpdir(), 'host-ready.json'), 'utf8'));
      const baseUrl = typeof info.baseUrl === 'string' ? info.baseUrl : '';
      const token = typeof info.token === 'string' ? info.token : '';
      let port = Number(process.env.DSHM_PORT || 0);
      try { if (!port && baseUrl.length > 0) port = Number(new URL(baseUrl).port); } catch (e) { /* ignore */ }
      return { baseUrl, token, port: port > 0 ? port : 3120 };
    } catch (e) {
      return { baseUrl: '', token: '', port: Number(process.env.DSHM_PORT || 3120) };
    }
  };
  let hostkit = null;
  const loadHostkit = async () => {
    if (hostkit !== null) return hostkit;
    const base = pathToFileURL(path.join(__dirname, 'remote-host')).href;
    const serverMod = await import(base + '/server.mjs');
    const configMod = await import(base + '/config.mjs');
    const qrMod = await import(base + '/qr.mjs');
    hostkit = { HostkitServer: serverMod.HostkitServer, loadConfig: configMod.loadConfig, qr: qrMod };
    return hostkit;
  };
  const qrSvg = (modules) => {
    const quiet = 4;
    const size = modules.length + quiet * 2;
    let d = '';
    for (let y = 0; y < modules.length; y += 1) {
      for (let x = 0; x < modules.length; x += 1) {
        if (modules[y][x]) d += 'M' + (x + quiet) + ' ' + (y + quiet) + 'h1v1h-1z';
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size
      + '" width="300" height="300" shape-rendering="crispEdges"><rect width="' + size + '" height="' + size
      + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  };
  const hostSnapshot = () => {
    if (hostServer === null) return { running: false };
    const report = hostServer.stateReport();
    const result = {
      running: true,
      mode: hostMode,
      host: report.advertiseHost,
      port: report.port,
      devices: report.devices,
      pairing: report.pairing,
    };
    if (!report.pairing.open) hostPairing = null;
    if (hostPairing !== null && hostPairing.expiresAt === report.pairing.expiresAt) {
      result.uri = hostPairing.uri;
      result.manualCode = hostPairing.manualCode;
      result.expiresAt = hostPairing.expiresAt;
      result.qrSvg = hostPairing.qrSvg;
    }
    return result;
  };
  const startRemoteHost = async (mode, publicConfig) => {
    if (hostServer !== null) {
      if (mode !== hostMode) throw new Error('连接模式切换前，请先停止被连接');
      return;
    }
    const ready = readHostReady();
    const mods = await loadHostkit();
    let lastError = null;
    for (const port of mode === 'public' ? [null] : [8798, 8799, 8800, 8801, 8802]) {
      const cfg = mods.loadConfig({ argv: ['--state-dir', hostStateDir], env: {}, overrides: {
        ...(port === null ? {} : { port, discoveryPort: port + 1 }), bindHost: '0.0.0.0',
        dshHost: '127.0.0.1', dshPort: ready.port, dshCmd: '', noDiscovery: true,
        logLevel: 'silent', name: 'DSHM 本机', pairingWindowMs: 300000,
      } }).config;
      if (mode === 'public') {
        if (publicConfig !== undefined) {
          for (const key of ['advertiseHost', 'cert', 'certKey']) {
            if (typeof publicConfig?.[key] !== 'string' || !publicConfig[key].trim()) {
              throw new Error('公网连接需要填写地址、证书路径和私钥路径');
            }
            cfg[key] = publicConfig[key].trim();
          }
          if (!Number.isInteger(publicConfig.port) || publicConfig.port < 1 || publicConfig.port > 65535) {
            throw new Error('公网连接的监听端口必须在 1–65535 之间');
          }
          cfg.port = publicConfig.port;
        }
        if (typeof cfg.advertiseHost !== 'string' || !cfg.advertiseHost.trim()
          || typeof cfg.cert !== 'string' || !cfg.cert || typeof cfg.certKey !== 'string' || !cfg.certKey) {
          throw new Error('公网连接需要填写地址、证书路径和私钥路径');
        }
        cfg.advertiseHost = cfg.advertiseHost.trim().replace(/^\[|\]$/g, '');
        if (!path.isAbsolute(cfg.cert) || !path.isAbsolute(cfg.certKey)) {
          throw new Error('公网连接的证书和私钥需要使用本机绝对路径');
        }
        let certificate;
        try {
          const certFile = fs.statSync(cfg.cert);
          const keyFile = fs.statSync(cfg.certKey);
          if (!certFile.isFile() || !keyFile.isFile() || certFile.size > 1024 * 1024 || keyFile.size > 1024 * 1024) throw new Error();
          certificate = new X509Certificate(fs.readFileSync(cfg.cert));
        } catch {
          throw new Error('公网连接无法读取证书或私钥文件，请检查路径和访问权限');
        }
        const match = isIP(cfg.advertiseHost)
          ? certificate.checkIP(cfg.advertiseHost)
          : certificate.checkHost(cfg.advertiseHost, { subject: 'never' });
        if (!match) throw new Error('公网连接地址与证书不匹配');
        const now = Date.now();
        if (now < Date.parse(certificate.validFrom) || now > Date.parse(certificate.validTo)) {
          throw new Error('公网连接证书不在有效期内');
        }
        cfg.bindHost = '::';
      } else {
        cfg.advertiseHost = '';
        cfg.cert = '';
        cfg.certKey = '';
      }
      cfg.tlsSelfSigned = false;
      const server = new mods.HostkitServer(cfg, {
        logger: { debug() {}, info() {}, warn() {}, error() {} },
        officeRequest: (peerId, payload) => office.handleHostRequest(peerId, payload),
      });
      try {
        await server.start();
        hostServer = server;
        hostMode = mode;
        hostQr = mods.qr;
        return;
      } catch (error) {
        lastError = error;
        try { await server.stop(); } catch (e) { /* ignore */ }
        if (mode === 'public') {
          if (error.code === 'EADDRINUSE') throw new Error('公网连接端口已被占用');
          throw new Error('公网连接启动失败，请检查监听地址及 TLS 证书配置');
        }
        if (error.code !== 'EADDRINUSE') throw error;
      }
    }
    throw lastError || new Error('无法启动远程连接服务');
  };
  const openHostPairing = (includeToken) => {
    const ready = readHostReady();
    if (includeToken && !ready.token) throw new Error('缺少本机 DSH 启动令牌，请稍后重试');
    hostPairing = hostServer.openPairingWindow({ dshUrl: ready.baseUrl, dshToken: includeToken ? ready.token : '' });
    try { hostPairing.qrSvg = qrSvg(hostQr.encode(hostPairing.uri).modules); } catch { hostPairing.qrSvg = ''; }
    return hostSnapshot();
  };
  const stopRemoteHost = async () => {
    if (hostServer === null) return;
    const server = hostServer;
    hostServer = null;
    hostPairing = null;
    try { await server.stop(); } catch (e) { /* ignore */ }
  };
  ctx.webServer.register({
    kind: 'prefix', path: '/dshm-remote', auth: 'required',
    handler: async (req, res) => {
      const host = req.headers.host || '';
      if (!/^127\.0\.0\.1:\d+$/.test(host) || !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(req.socket.remoteAddress)) { res.writeHead(403); res.end(); return; }
      if (req.headers.origin && req.headers.origin !== `http://${host}`) { res.writeHead(403); res.end(); return; }
      if (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) { res.writeHead(403); res.end(); return; }
      const urlObj = new URL(req.url || '/', `http://${host}`);
      if (req.method === 'POST' && urlObj.pathname === '/dshm-remote/api/office') {
        if (req.headers.origin !== `http://${host}` || req.headers['sec-fetch-site'] !== 'same-origin'
          || !String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
          sendJson(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        let raw = '';
        let tooLarge = false;
        for await (const chunk of req) {
          raw += chunk.toString('utf8');
          if (Buffer.byteLength(raw, 'utf8') > 8192) { tooLarge = true; break; }
        }
        if (tooLarge) { sendJson(res, 413, { ok: false, error: 'body too large' }); return; }
        let parsed;
        try { parsed = JSON.parse(raw || '{}'); } catch { sendJson(res, 400, { ok: false, error: 'bad json' }); return; }
        try {
          await office.ready;
          if (parsed.action === 'start') {
            const job = await office.start(parsed.path);
            sendJson(res, 200, { ok: true, job });
            return;
          }
          if (parsed.action === 'status') {
            sendJson(res, 200, { ok: true, job: office.status() });
            return;
          }
          if (parsed.action === 'stop') {
            const job = await office.stop();
            sendJson(res, 200, { ok: true, job });
            return;
          }
          if (parsed.action === 'resume') {
            const job = await office.resume();
            sendJson(res, 200, { ok: true, job });
            return;
          }
          sendJson(res, 400, { ok: false, error: 'unknown action' });
        } catch (error) {
          sendJson(res, 400, { ok: false, error: String(error && error.message ? error.message : error) });
        }
        return;
      }
      if (req.method === 'GET' && urlObj.pathname === '/dshm-remote/api/status') {
        const active = current && !current.closed;
        if (active && current.workspacePhase === 'ready' && currentPeer) {
          rememberPeer(currentPeer.uri, currentPeer.name);
          currentPeer = undefined;
          sendJson(res, 200, { phase: 'ready', history });
          return;
        }
        sendJson(res, 200, { phase: active ? current.workspacePhase : 'disconnected', history });
        return;
      }
      if (req.method === 'POST' && urlObj.pathname === '/dshm-remote/api/resume') {
        if (req.headers.origin !== `http://${host}`) { sendJson(res, 403, { ok: false }); return; }
        const url = current?.workspacePhase === 'failed' ? '' : current?.resumeLocal(`http://${host}`) || '';
        sendJson(res, 200, { ok: Boolean(url), url });
        return;
      }
      if (urlObj.pathname === '/dshm-remote/api/connect' || urlObj.pathname === '/dshm-remote/api/disconnect') {
        if (urlObj.pathname === '/dshm-remote/api/disconnect' && req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method' }); return; }
        if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method' }); return; }
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) { sendJson(res, 415, { ok: false, error: 'content-type' }); return; }
        if (req.headers.origin && req.headers.origin !== `http://${host}`) { sendJson(res, 403, { ok: false, error: 'forbidden' }); return; }
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString();
          if (Buffer.byteLength(body) > 16384) { sendJson(res, 413, { ok: false, error: 'body too large' }); return; }
        }
        let parsed = {};
        try { parsed = JSON.parse(body || '{}'); } catch (e) { sendJson(res, 400, { ok: false, error: 'bad json' }); return; }
        if (urlObj.pathname === '/dshm-remote/api/disconnect') {
          epoch++;
          current?.close();
          current = undefined;
          currentPeer = undefined;
          sendJson(res, 200, { ok: true });
          return;
        }
        const uri = typeof parsed?.uri === 'string' ? parsed.uri.trim() : '';
        const token = typeof parsed?.token === 'string' ? parsed.token : '';
        if (uri.length === 0) { sendJson(res, 400, { ok: false, error: '缺少配对 URI' }); return; }
        try {
          const url = await connectTunnel(uri, token, `http://${host}`);
          sendJson(res, 200, { ok: true, url });
        } catch (error) {
          sendJson(res, 400, { ok: false, error: errorText(error) });
        }
        return;
      }
      if (urlObj.pathname.startsWith('/dshm-remote/api/host/')) {
        const hostApi = urlObj.pathname.slice('/dshm-remote/api/host/'.length);
        if (req.method === 'GET' && hostApi === 'state') { sendJson(res, 200, hostSnapshot()); return; }
        if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method' }); return; }
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) { sendJson(res, 415, { ok: false, error: 'content-type' }); return; }
        if (req.headers.origin !== `http://${host}`) { sendJson(res, 403, { ok: false, error: 'forbidden' }); return; }
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString();
          if (Buffer.byteLength(body) > 4096) { sendJson(res, 413, { ok: false, error: 'body too large' }); return; }
        }
        let parsed = {};
        try { parsed = JSON.parse(body || '{}'); } catch (e) { sendJson(res, 400, { ok: false, error: 'bad json' }); return; }
        try {
          if (hostApi === 'start' || hostApi === 'pair') {
            if (hostStarting) { sendJson(res, 409, { ok: false, error: '正在启动，请稍后重试' }); return; }
            hostStarting = true;
            try {
              await startRemoteHost(hostApi === 'pair' && hostServer ? hostMode : (parsed?.mode === 'public' ? 'public' : 'lan'), parsed?.publicConfig);
              sendJson(res, 200, openHostPairing(parsed?.includeToken === true));
            } finally { hostStarting = false; }
            return;
          }
          if (hostApi === 'stop') {
            if (hostStarting) { sendJson(res, 409, { ok: false, error: '正在启动，请稍后重试' }); return; }
            await stopRemoteHost(); sendJson(res, 200, { running: false }); return;
          }
    if (hostApi === 'revoke') {
            if (hostServer === null) { sendJson(res, 409, { ok: false, error: '未启动' }); return; }
            const deviceId = typeof parsed?.deviceId === 'string' ? parsed.deviceId : '';
            if (deviceId.length === 0) { sendJson(res, 400, { ok: false, error: '缺少 deviceId' }); return; }
            const revoked = hostServer.revoke(deviceId);
      sendJson(res, 200, { ...revoked, ...hostSnapshot() });
      return;
          }
          sendJson(res, 404, { ok: false, error: 'unknown host action' });
        } catch (error) {
          const message = error?.message;
          sendJson(res, 500, { ok: false, error: typeof message === 'string' && /^(公网连接|连接模式|缺少公网配置)/.test(message) ? message : errorText(error) });
        }
        return;
      }
      if (req.method === 'GET') {
        const url = new URL(req.url, `http://${host}`);
        if (url.pathname !== '/dshm-remote') { res.writeHead(404); res.end(); return; }
        const nativeNavigation = req.headers.origin === undefined && req.headers['sec-fetch-site'] === 'none' && req.headers['sec-fetch-mode'] === 'navigate';
        if (req.headers.origin !== `http://${host}` && req.headers['sec-fetch-site'] !== 'same-origin' && !nativeNavigation) { res.writeHead(403); res.end(); return; }
        html(res, 200, url.searchParams.get('done') === 'disconnect' ? '已断开PC连接。' : '', 'info');
        return;
      }
      if (req.method !== 'POST' || !['/dshm-remote/connect', '/dshm-remote/disconnect'].includes(req.url)) { res.writeHead(404); res.end(); return; }
      if (req.headers.origin !== `http://${host}` || !String(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) { res.writeHead(403); res.end(); return; }
      try {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString();
          if (Buffer.byteLength(body) > 16384) { html(res, 413, '配对内容过长'); return; }
        }
        const form = new URLSearchParams(body);
        const proof = Buffer.from(form.get('csrf') || '');
        if (proof.length !== csrf.length || !timingSafeEqual(proof, Buffer.from(csrf))) { res.writeHead(403); res.end(); return; }
        if (req.url === '/dshm-remote/disconnect') {
          epoch++;
          current?.close();
        current = undefined;
        currentPeer = undefined;
          res.writeHead(303, { location: '/dshm-remote?done=disconnect', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
          res.end();
          return;
        }
        const url = await connectTunnel(form.get('uri') || '', form.get('token') || '');
        res.writeHead(303, { location: url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
        res.end();
      } catch (error) {
        // 网络异常可能包含原始URL；仅显示受控错误，不回显票据或token。
        html(res, 400, errorText(error));
      } finally { connecting = false; }
    },
  });
  const nativeError = (error) => {
    const message = error && error.message ? String(error.message) : String(error);
    const reauth = /DSH授权失败|缺少DSH token|缺少DSH启动令牌|重新配对|白名单|handshake rejected|PC身份|配对已过期|配对被拒绝/.test(message);
    const next = new Error(message);
    next.code = reauth ? 'HOST_REAUTH' : 'HOST_UNAVAILABLE';
    return next;
  };
  const ensureNativeTunnel = async (hostId) => {
    const binding = nativeStore.readNativeBinding(nativeHome(), hostId);
    if (!binding) throw nativeError(new Error('原生主机凭据缺失，请重新配对'));
    if (current && !current.closed && current.nativeHostId === hostId) {
      await current.startLoopbackProxy();
      return current;
    }
    let next;
    try {
      const { PhoneTunnel } = await load();
      if (typeof PhoneTunnel.reconnect !== 'function') throw new Error('当前客户端不支持原生主机重连，请重新配对');
      next = await PhoneTunnel.reconnect(binding);
      next.nativeHostId = hostId;
      await next.startLoopbackProxy();
    } catch (error) {
      try { hostRegistry.getRegistry(nativeHome()).touch(hostId, { lastKnownStatus: 'reauth' }); } catch (e) { /* 忽略 */ }
      throw nativeError(error);
    }
    current?.close();
    current = next;
    currentPeer = { name: binding.name, hostId };
    try {
      hostRegistry.getRegistry(nativeHome()).touch(hostId, {
        lastKnownStatus: 'online',
        lastConnectedAt: Date.now(),
        defaultName: nativeStore.defaultNativeName(binding.name, binding.hostkitPub),
        protocolVersion: 1,
      });
    } catch (e) { /* 忽略 */ }
    return next;
  };
  const nativeBridge = {
    connectionStatus(hostId) {
      const host = hostRegistry.getRegistry(nativeHome()).get(hostId);
      if (host === null) return 'unknown';
      if (current && !current.closed && current.nativeHostId === hostId) return 'online';
      if (!nativeStore.readNativeBinding(nativeHome(), hostId)) return 'reauth';
      return host.lastKnownStatus || 'unknown';
    },
    async ensureLocalProxy(hostId) {
      const tunnel = await ensureNativeTunnel(hostId);
      const proxy = await tunnel.startLoopbackProxy();
      return Object.assign({ hostId, tunnel }, proxy);
    },
    async probeHost(hostId) {
      try {
        await ensureNativeTunnel(hostId);
        const binding = nativeStore.readNativeBinding(nativeHome(), hostId);
        const host = hostRegistry.getRegistry(nativeHome()).touch(hostId, {
          lastKnownStatus: 'online',
          lastConnectedAt: Date.now(),
          defaultName: nativeStore.defaultNativeName(binding.name, binding.hostkitPub),
          protocolVersion: 1,
        });
        return {
          host,
          info: {
            protocolVersion: 1,
            name: binding.name,
            coreVersion: '',
            capabilities: ['native'],
          },
        };
      } catch (error) {
        const next = nativeError(error);
        try {
          hostRegistry.getRegistry(nativeHome()).touch(hostId, {
            lastKnownStatus: next.code === 'HOST_REAUTH' ? 'reauth' : 'offline',
          });
        } catch (e) { /* 忽略 */ }
        throw next;
      }
    },
    async disconnectHost(hostId) {
      if (current && !current.closed && current.nativeHostId === hostId) {
        current.close();
        current = undefined;
        currentPeer = undefined;
      }
      try { hostRegistry.getRegistry(nativeHome()).touch(hostId, { lastKnownStatus: 'offline' }); } catch (e) { /* 忽略 */ }
      return true;
    },
    listBindingIds() {
      return nativeStore.listNativeBindings(nativeHome()).map((binding) => binding.hostId);
    },
  };
  return {
    office,
    native: nativeBridge,
    close() {
      epoch++;
      current?.close();
      current = undefined;
      currentPeer = undefined;
      office.close();
      if (hostServer !== null) { const server = hostServer; hostServer = null; hostPairing = null; server.stop().catch(() => {}); }
    },
  };
}
module.exports = { registerRemote };
