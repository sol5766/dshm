'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { signals } = require('node:os').constants;

function inside(root, value) {
  return value === root || value.startsWith(root + path.sep);
}

function create({ executable, env, roots, workspace }) {
  let active;
  let stopped = false;
  async function run({ argv, cwd, sessionRoot, timeoutMs, signal }) {
    try {
      if (stopped) throw Error('Python host stopped');
      if (signal?.aborted) throw Error('Python request cancelled');
      if (active) throw Error('Python busy');
      /*
       * 【2026-12-11 P0-1】端侧 UML 是唯一后端时，root 必须取 UML 授权根：
       * 会话沿用的旧工作区（如 Documents/Test）在宿主侧"存在且位于 ORIGINAL_HOME"，
       * 旧逻辑因此放行，但 guest 只挂了授权根 ⇒ `cd` 在 guest 内失败，python 全不可用。
       * 以 UML 授权根为准，并把 cwd 收缩到根内（只收不扩）。
       */
      const uml = globalThis.__DSHM_PYTHON_UML__;
      const umlRoot = uml && typeof uml.workspace === 'function' ? uml.workspace() : undefined;
      const rootPath = umlRoot || sessionRoot || workspace;
      if (!rootPath || !path.isAbsolute(rootPath)) throw Error('absolute workspace required');
      const root = fs.realpathSync(rootPath);
      if (!roots.some(value => {
        try { const allowed = fs.realpathSync(value); return allowed !== '/' && inside(allowed, root); }
        catch { return false; }
      })) throw Error('workspace outside allowed roots');
      if (cwd && !path.isAbsolute(cwd)) throw Error('absolute cwd required');
      let resolvedCwd;
      try {
        resolvedCwd = fs.realpathSync(cwd || root);
      } catch {
        console.warn(`[dshm-python] cwd ${cwd} 不存在或不可达，改在授权根 ${root} 执行`);
        resolvedCwd = root;
      }
      /*
       * 【2026-12-09 修复（复测 P0-1）】会话沿用了旧工作区目录时 cwd 不在授权根内；
       * 直接拒绝会让 python 工具整体不可用 ⇒ 收缩到授权根执行（只收不扩）。
       */
      if (!inside(root, resolvedCwd)) {
        console.warn(`[dshm-python] cwd ${cwd} 不在授权根 ${root} 内（会话沿用了旧目录），改在授权根执行`);
        resolvedCwd = root;
      }
      cwd = resolvedCwd;
      if (!fs.statSync(cwd).isDirectory()) throw Error('cwd outside workspace or not a directory');
      if (!['-c', '-m', '-V', '--version'].includes(argv[0])) {
        const file = fs.realpathSync(path.resolve(cwd, argv[0]));
        if (!inside(root, file) || !fs.statSync(file).isFile()) throw Error('script outside workspace or not a regular file');
        argv = [file, ...argv.slice(1)];
      }
      const child = spawn(executable, argv, { cwd, env, detached: true, stdio: ['ignore','pipe','pipe'] });
      const result = await new Promise(resolve => {
        let reason, spawnError, bytes = 0;
        const stdout = [], stderr = [];
        const killGroup = () => {
          if (!child.pid) return;
          try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') child.kill('SIGKILL'); }
        };
        const cancel = message => {
          reason ||= message;
          killGroup();
          child.stdout.destroy(); child.stderr.destroy();
        };
        active = cancel;
        const abort = () => cancel('cancelled');
        signal?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(() => cancel('timeout'), timeoutMs);
        function collect(chunks, data) {
          if (reason) return;
          const remaining = 256 * 1024 - bytes;
          chunks.push(data.subarray(0, remaining));
          bytes += data.length;
          if (bytes > 256 * 1024) cancel('output limit exceeded');
        }
        child.stdout.on('data', data => collect(stdout, data));
        child.stderr.on('data', data => collect(stderr, data));
        child.once('error', e => { spawnError = e; });
        child.once('exit', killGroup);
        child.once('close', (code, sig) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', abort);
          active = undefined;
          const rc = reason === 'timeout' ? 124 : reason ? 1 : code ?? (128 + (signals[sig] || 0));
          resolve(spawnError ? { ok: false, error: spawnError.message, spawnCode: !reason && !child.pid && spawnError.code } : { ok: true, rc: String(rc),
            stdout: Buffer.concat(stdout).toString(), errStderr: Buffer.concat(stderr).toString()
              + (reason || sig ? `\n[python] ${reason || sig}\n` : '') });
        });
      });
      const acquire = globalThis.__DSHM_PYTHON_UML__;
      if (result.spawnCode !== 'EACCES' || !['phone', 'tablet'].includes(env.DSHM_DEVICE_FORM) || !acquire) return result;
      const controller = new AbortController();
      const cancelGuest = reason => controller.abort(Error(reason));
      const abort = () => cancelGuest('cancelled');
      active = cancelGuest;
      const timer = setTimeout(() => cancelGuest('timeout'), timeoutMs);
      signal?.addEventListener('abort', abort, { once: true });
      let session, pending;
      let rejectAcquire;
      const cancelled = new Promise((_, reject) => { rejectAcquire = reject; });
      const stopPending = () => {
        rejectAcquire(controller.signal.reason);
        if (pending) void session.cancel();
      };
      controller.signal.addEventListener('abort', stopPending);
      try {
        if (stopped || signal?.aborted) throw Error('Python request cancelled');
        const guest = await Promise.race([acquire(root, controller.signal), cancelled]);
        session = guest.session;
        const exec = async cmd => {
          guest.check();
          pending = true;
          try { return await session.exec(cmd); } finally { pending = false; }
        };
        const probe = await exec("/usr/local/bin/python3 -I -c 'import sys, json, ssl, sqlite3; print(sys.version_info.major)'");
        if (probe.code !== 0 || probe.stdout.trim() !== '3') throw Error('Guest python3 unavailable');
        const quote = s => "'" + s.replace(/'/g, "'\\''") + "'";
        const out = await exec(`cd ${quote(cwd)} && /usr/local/bin/python3 ${argv.map(quote).join(' ')}`);
        if (Buffer.byteLength(out.stdout) > 256 * 1024) throw Error('Python output limit exceeded');
        return { ok: true, backend: 'uml', rc: String(out.code), stdout: out.stdout, errStderr: '' };
      } catch (e) {
        if (controller.signal.reason?.message === 'timeout') return { ok: true, backend: 'uml', rc: '124', stdout: '', errStderr: '[python] timeout' };
        return { ok: false, backend: 'uml', error: (controller.signal.reason || e).message };
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        active = undefined;
      }
    } catch (e) { return { ok: false, error: e.message }; }
  }
  return { run, shutdown() { stopped = true; active?.('host stopped'); } };
}
module.exports = { create };
