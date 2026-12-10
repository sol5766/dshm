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
  :root { --accent: #4d6bfe; --bg: #ffffff; }
  html, body {
    margin: 0; padding: 0; overflow: hidden;
    background: var(--bg);
    user-select: none;
  }
  #status {
    position: relative; width: 100%; height: 10px;
    overflow: hidden; background: var(--bg);
  }
  #ball {
    position: absolute; top: 0; left: 0;
    width: 10px; height: 10px; border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #a8b8ff 0%, #4d6bfe 48%, #2942d8 100%);
    box-shadow: 0 0 8px rgba(77, 107, 254, .55);
    will-change: transform;
    animation: patrol 30s cubic-bezier(.45, .05, .55, .95) infinite alternate;
  }
  #status[data-state="running"] #ball { animation-duration: 2.4s; }
  #status[data-state="error"] #ball {
    background: radial-gradient(circle at 35% 30%, #ffc1c1 0%, #ff6b6b 55%, #c02f2f 100%);
    box-shadow: 0 0 8px rgba(255, 107, 107, .5);
    animation-duration: 3s;
  }
  @keyframes patrol {
    from { transform: translateX(0); }
    to { transform: translateX(calc(100vw - 10px)); }
  }
  @media (prefers-reduced-motion: reduce) {
    #ball { animation: none; transform: translateX(calc(50vw - 5px)); }
  }
</style>
</head>
<body>
<div id="status" data-state="waiting" role="status" aria-label="compute ready">
  <div id="ball" aria-hidden="true"></div>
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

  function setStatus(state, label) {
    if (!statusEl) { return; }
    statusEl.dataset.state = state;
    statusEl.setAttribute('aria-label', label || state);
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
