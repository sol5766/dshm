/**
 * The compute page and its CSP.
 *
 * The page is intentionally boring: it polls `/next`, runs one job in a Blob
 * Worker, posts `/result`. All of the interesting orchestration lives on the
 * host side; this file only has to be correct as a document.
 */

export const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  "worker-src blob:",
  "connect-src 'self'",
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const WORKER_SOURCE = `
/* ArkWeb 的 Worker 没有全局 AsyncFunction（Node 也不是标准全局）。 */
var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

self.onmessage = async function (event) {
  var data = event.data || {};
  var logs = [];
  var total = 0;
  var baseUrl = String(data.baseUrl || '');
  var token = String(data.token || '');
  function push(line) {
    if (total >= 64000) { return; }
    var text = String(line);
    if (text.length > 4000) { text = text.slice(0, 4000) + '…'; }
    logs.push(text);
    total += text.length + 1;
  }
  function fmt(value) {
    try {
      if (value === undefined) { return 'undefined'; }
      if (value === null) { return 'null'; }
      if (typeof value === 'bigint') { return value.toString() + 'n'; }
      if (typeof value === 'string') { return value; }
      if (typeof value === 'number' || typeof value === 'boolean') { return String(value); }
      if (value instanceof Error) { return value.stack || String(value); }
      if (ArrayBuffer.isView(value)) { return value.constructor.name + '(' + value.length + ')'; }
      if (value instanceof ArrayBuffer) { return 'ArrayBuffer(' + value.byteLength + ')'; }
      var json = JSON.stringify(value);
      if (json === undefined) { return String(value); }
      return json.length > 2000 ? json.slice(0, 2000) + '…' : json;
    } catch (error) {
      return String(value);
    }
  }
  function formatArgs(args) {
    return Array.prototype.map.call(args, fmt).join(' ');
  }

  function endpoint(name, path) {
    return baseUrl + name + '?token=' + encodeURIComponent(token)
      + '&path=' + encodeURIComponent(String(path || ''));
  }

  async function readFile(path) {
    var response = await fetch(endpoint('/input', path), { cache: 'no-store' });
    if (!response.ok) {
      var text = await response.text().catch(function () { return ''; });
      throw new Error('readFile failed: HTTP ' + response.status + ' ' + text);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async function writeFile(path, data) {
    var response = await fetch(endpoint('/output', path), {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: data
    });
    var text = await response.text();
    var parsed;
    try { parsed = JSON.parse(text); } catch (error) { parsed = null; }
    if (!response.ok || parsed === null || parsed.ok !== true) {
      throw new Error('writeFile failed: HTTP ' + response.status + ' ' + text);
    }
    return parsed;
  }
  var consoleShim = {
    log: function () { push(formatArgs(arguments)); },
    info: function () { push(formatArgs(arguments)); },
    warn: function () { push('WARN ' + formatArgs(arguments)); },
    error: function () { push('ERROR ' + formatArgs(arguments)); }
  };
  try {
    var fn = new AsyncFunction('console', 'readFile', 'writeFile', String(data.code || ''));
    var value = await fn(consoleShim, readFile, writeFile);
    self.postMessage({ id: data.id, ok: true, output: logs.join('\\n'), completion: fmt(value) });
  } catch (error) {
    self.postMessage({
      id: data.id,
      ok: false,
      output: logs.join('\\n'),
      error: String((error && error.stack) || error)
    });
  }
};
`;

export const PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>DSHM compute view</title>
<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">
<style>
  :root { --accent: #4d6bfe; --bg: #0b0d12; --muted: #7c8798; }
  html, body {
    margin: 0; padding: 0; overflow: hidden;
    background: var(--bg); color: var(--muted);
    font: 9px/10px ui-sans-serif, system-ui, sans-serif;
    user-select: none;
  }
  #status {
    height: 10px; box-sizing: border-box;
    display: flex; align-items: center; gap: 5px;
    padding: 0 7px; white-space: nowrap;
  }
  #status[data-state="error"] { --accent: #ff6b6b; }
  .wheel {
    width: 6px; height: 6px; flex: none; border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent);
    border-top-color: var(--accent);
    opacity: 0; transition: opacity .18s;
  }
  #status[data-state="running"] .wheel {
    opacity: 1; animation: spin .8s linear infinite;
  }
  .dots { display: inline-flex; align-items: center; gap: 3px; height: 10px; }
  .dots i {
    width: 3px; height: 3px; border-radius: 50%;
    background: var(--accent); opacity: .45;
    animation: bounce 1.15s ease-in-out infinite;
  }
  .dots i:nth-child(2) { animation-delay: .14s; }
  .dots i:nth-child(3) { animation-delay: .28s; }
  #status[data-state="running"] .dots i { animation-duration: .55s; }
  #status[data-state="error"] .dots i { animation: none; opacity: .25; }
  .label { color: var(--muted); font-size: 8px; letter-spacing: .3px; }
  @keyframes bounce {
    0%, 100% { transform: translateY(1px); opacity: .4; }
    50% { transform: translateY(-2px); opacity: 1; }
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) {
    .wheel, .dots i { animation: none !important; opacity: .7; }
  }
</style>
</head>
<body>
<div id="status" data-state="waiting" role="status" aria-label="compute ready">
  <span class="wheel" aria-hidden="true"></span>
  <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
  <span class="label">JIT</span>
</div>
<script id="workerSrc" type="text/plain">
${WORKER_SOURCE}
</script>
<script>
(function () {
  'use strict';
  var token = new URLSearchParams(location.search).get('token') || '';
  var workerSource = document.getElementById('workerSrc').textContent;
  var statusEl = document.getElementById('status');
  var statusLabel = statusEl ? statusEl.querySelector('.label') : null;

  function setStatus(state, label) {
    if (!statusEl) { return; }
    statusEl.dataset.state = state;
    statusEl.setAttribute('aria-label', label || state);
    if (statusLabel) { statusLabel.textContent = label || 'JIT'; }
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function postResult(result) {
    return fetch('/result?token=' + encodeURIComponent(token), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(result)
    }).then(function (response) {
      return response.ok;
    }).catch(function () {
      return false;
    });
  }

  function run(job) {
    return new Promise(function (resolve) {
      var started = performance.now();
      var limit = Math.max(100, Math.min(120000, Number(job.timeout_ms) || 30000));
      var blob = new Blob([workerSource], { type: 'text/javascript' });
      var url = URL.createObjectURL(blob);
      var worker;
      try {
        worker = new Worker(url);
      } catch (error) {
        postResult({
          id: job.id,
          ok: false,
          error: 'worker unavailable: ' + String(error),
          output: '',
          completion: '',
          duration_ms: 0,
          engine: navigator.userAgent
        }).then(resolve);
        return;
      }

      var done = false;
      var timer = setTimeout(function () {
        if (done) { return; }
        done = true;
        try { worker.terminate(); } catch (error) {}
        URL.revokeObjectURL(url);
        postResult({
          id: job.id,
          ok: false,
          error: 'timeout',
          output: '',
          completion: '',
          duration_ms: Math.round(performance.now() - started),
          engine: navigator.userAgent
        }).then(resolve);
      }, limit);

      function finish(result) {
        if (done) { return; }
        done = true;
        clearTimeout(timer);
        try { worker.terminate(); } catch (error) {}
        URL.revokeObjectURL(url);
        result.id = job.id;
        result.duration_ms = Math.round(performance.now() - started);
        result.engine = navigator.userAgent;
        if (typeof result.output !== 'string') { result.output = ''; }
        if (typeof result.completion !== 'string') { result.completion = ''; }
        postResult(result).then(resolve);
      }

      worker.onmessage = function (event) {
        finish(event.data || { ok: false, error: 'empty result' });
      };
      worker.onerror = function (event) {
        finish({ ok: false, error: String((event && event.message) || event) });
      };
      worker.postMessage({
        id: job.id,
        code: job.code,
        baseUrl: location.origin,
        token: token
      });
    });
  }

  (async function loop() {
    while (true) {
      try {
        var response = await fetch('/next?token=' + encodeURIComponent(token), { cache: 'no-store' });
        if (response.status === 204) {
          setStatus('waiting');
          continue;
        }
        if (!response.ok) {
          setStatus('error', 'offline');
          await sleep(1000);
          continue;
        }
        var job = await response.json();
        setStatus('running');
        await run(job);
        setStatus('waiting');
      } catch (error) {
        setStatus('error', 'retry');
        await sleep(1000);
      }
    }
  })();
})();
</script>
</body>
</html>
`;
