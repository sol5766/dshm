/**
 * UML 后端（P2 接线层）：把 `uml-worker.cjs` 的握手包成一台可复用的执行会话。
 *
 * 为什么单独一层：worker 只负责"把内核跑起来并阻塞在 console 上"，它对命令语义一无所知；
 * 会话层（uml-session.cjs）只认字节流。夹在中间的这一层只有三件事：
 *   1. 起 worker（`execArgv: []`，否则继承 --jitless 会触发严格校验失败）；
 *   2. 收 `prepared` 里的 consoleFd，包成 Socket；
 *   3. 回 `go` 让内核进；此后所有字节交给会话层。
 *
 * 依赖注入（`spawnWorker` / `makeSocket`）不是为测试而测试：dev shell 里没有 koffi，
 * 真机才有。把这两件事做成可替换的，才能在 CI 上验证握手顺序而不需要一台手机。
 */

const path = require('node:path');

/**
 * @param {object} opts
 * @param {(arg: {file: string, workerData: object}) => any} opts.spawnWorker  返回 Worker 兼容对象（on/postMessage/terminate）
 * @param {(fd: number) => any} opts.makeSocket                                返回 Socket 兼容对象（on/write/end/destroy）
 * @param {object} opts.workerData                                             传给 uml-worker 的参数
 * @param {(msg: string) => void} [opts.log]
 */
function createUmlBackend(opts) {
  const log = opts.log ?? (() => {});
  const workerFile = opts.workerFile ?? path.join(__dirname, 'uml-worker.cjs');

  let worker = null;
  let socket = null;
  let enteredAt = 0;
  /** worker 线程的 stderr/stdout 累积（只留尾部，用于启动失败时定位 dlopen/内核错误）。 */
  let workerStderr = '';
  let interactiveBootstrap = true;
  let ready = null;          // { resolve, reject }
  const dataListeners = [];
  const exitListeners = [];
  let stopped = null;
  let exited = false;
  let exitError = null;
  /** 第17轮：worker 若在 VM 起不来时返回，带上原生 ShellExitReport（errno 等）。 */
  let lastReport = null;

  function describeReport(report) {
    if (!report || typeof report !== 'object') return '';
    if (typeof report.error === 'number') {
      const name = report.errnoName ? ` ${report.errnoName}` : '';
      return `；[阶段 native-result] worker 报告 error=${report.error}${name} entry=${report.entry} shutdown=${report.shutdown}`;
    }
    if (typeof report.readError === 'string') return `；[阶段 read-exit-report] ${report.readError}`;
    if (typeof report.readBytes === 'number') {
      return `；[阶段 read-exit-report] readBytes=${report.readBytes} received=${report.received}/16 recv_errno=${report.errno}`;
    }
    return '';
  }

  function notifyExit(error) {
    if (exited) return;
    exited = true;
    exitError = error;
    if (ready !== null) {
      ready.reject(error ?? new Error('UML 后端已退出'));
      ready = null;
    }
    for (const cb of [...exitListeners]) cb(error);
  }

  /** 等待内核把 console 打开（`prepared`），返回 host 端 fd。 */
  function waitPrepared() {
    return new Promise((resolve, reject) => {
      ready = { resolve, reject };
      worker = opts.spawnWorker({ file: workerFile, workerData: opts.workerData });
      /* 收集 worker 的 stdout/stderr（启动期 dlopen / 内核 panic 只能从这里看到）。 */
      for (const stream of [worker.stdout, worker.stderr]) {
        if (stream && typeof stream.on === 'function') {
          stream.on('data', (chunk) => {
            workerStderr += String(chunk);
            if (workerStderr.length > 16384) workerStderr = workerStderr.slice(-8192);
          });
        }
      }
      worker.on('message', (message) => {
        if (!message || typeof message.type !== 'string') return;
        if (message.type === 'diag') { log(`worker: ${message.message}`); return; }
        if (message.type === 'preloaded') { log(`preloaded: ${(message.names ?? []).join(',')}`); return; }
        if (message.type === 'error') {
          notifyExit(new Error(`${message.step ? `[阶段 ${message.step}] ` : ''}${message.message}`));
          return;
        }
        if (message.type === 'prepared') {
          if (ready === null) return;
          log(`console fd=${message.consoleFd}`);
          socket = opts.makeSocket(message.consoleFd);
          socket.on('data', (buf) => {
            /* busybox sh -i 会发 ESC[6n 索要光标位置；宿主不回，shell 会停在提示符。
             * 即便新 init 用非交互 sh，这里也兜底，防止交互模式再次踩坑。 */
            const text = buf.toString('latin1');
            if (interactiveBootstrap && text.includes('\x1b[6n')) {
              try { socket.write('\x1b[1;1R'); } catch { /* ignore */ }
            }
            for (const cb of [...dataListeners]) cb(buf);
          });
          socket.on('close', () => notifyExit(new Error('console closed')));
          ready.resolve(message.consoleFd);
          ready = null;
          return;
        }
        if (message.type === 'entered') { enteredAt = message.t0 ?? Date.now(); log('UmlWorkerRun 已进入'); return; }
        if (message.type === 'returned') {
          lastReport = message.report ?? null;
          const detail = describeReport(message.report);
          if (message.report && typeof message.report.error === 'number' && message.report.error === 0) {
            /* 原生报告 error=0 = 正常关机路径（用户/空闲回收），不是故障。 */
            log(`UmlWorkerRun 返回（${message.ms} ms）${detail}`);
            notifyExit(null);
            return;
          }
          log(`UmlWorkerRun 返回（${message.ms} ms）${detail}`);
          notifyExit(new Error(`UML 内核在 console 就绪前返回（${message.ms} ms）${detail}`));
        }
      });
      worker.on('error', (error) => {
        notifyExit(error);
      });
      worker.on('exit', (code) => {
        /*
         * 【2026-12-01 真机诊断】原来在 ready===null 时 notifyExit(null)，把退出码丢了，
         * 上层只剩「console closed before ready（无输出）」——无法区分 dlopen 失败 /
         * 内核 panic / worker 线程起不来。现在始终带上退出码与已收集的 stderr。
         */
        const tail = workerStderr.length > 0 ? `；worker stderr：${workerStderr.slice(-900)}` : '';
        /*
         * 【2026-12-02 审核修复】phase 判据曾写反：exit 早于 prepared 时 `ready` 仍是
         * **待决议的 Promise 句柄**（非 null），prepared 之后才被置 null ⇒ 旧三元
         * `ready === null ? 'prepare' : 'running'` 恰好颠倒（真机日志会把启动失败标成
         * phase=running）。判据只用于诊断分流，不影响退出/拒绝语义。
         */
        notifyExit(new Error(`UML worker 退出（code=${code}，phase=${ready !== null ? 'prepare' : 'running'}）${tail}`));
      });
    });
  }

  return {
    /** 起 worker 并等到 console 可写；之后才允许发命令。 */
    async start() {
      if (exited) throw exitError ?? new Error('UML 后端已停止');
      const fd = await waitPrepared();
      if (exited) throw exitError ?? new Error('UML 后端已停止');
      worker.postMessage({ type: 'go' });
      return { consoleFd: fd };
    },
    /** 会话层用：往 console 写命令。 */
    write(text) {
      if (socket === null) throw new Error('uml console not ready');
      socket.write(text);
    },
    enterProtocol() { interactiveBootstrap = false; },
    onData(cb) {
      dataListeners.push(cb);
      return () => {
        const index = dataListeners.indexOf(cb);
        if (index >= 0) dataListeners.splice(index, 1);
      };
    },
    onExit(cb) {
      if (exited) {
        queueMicrotask(() => cb(exitError));
        return () => {};
      }
      exitListeners.push(cb);
      return () => {
        const index = exitListeners.indexOf(cb);
        if (index >= 0) exitListeners.splice(index, 1);
      };
    },
    /** 停止也拒绝尚未完成的启动；并发清理共用一次 worker 终止。 */
    stop() {
      if (stopped !== null) return stopped;
      stopped = Promise.resolve().then(async () => {
        const wasRunning = socket !== null && !exited;
        notifyExit(new Error('UML 后端已停止'));
        const closingSocket = socket;
        const closingWorker = worker;
        socket = null;
        worker = null;
        if (closingWorker && wasRunning) {
          const returned = new Promise((resolve) => {
            closingWorker.once('exit', resolve);
            closingWorker.on('message', (message) => { if (message?.type === 'returned') resolve(); });
          });
          try { await opts.requestStop?.(); } catch (error) { log(`UML 管理关机失败：${error.message}`); }
          try { closingSocket?.write('\u0003\n/bin/busybox poweroff -f\n'); } catch { /* 继续清理 */ }
          let timer;
          const graceful = await Promise.race([returned.then(() => true), new Promise((resolve) => { timer = setTimeout(() => resolve(false), 10000); })]);
          clearTimeout(timer);
          log(graceful ? 'UML 原生关机已返回' : 'UML 原生关机未确认，停止worker回收');
        }
        try { closingSocket?.end(); } catch { /* ignore */ }
        try { closingSocket?.destroy(); } catch { /* ignore */ }
        try { await closingWorker?.terminate(); } catch { /* ignore */ }
      });
      return stopped;
    },
    get enteredAtMs() { return enteredAt; },
    /** 第17轮：最近一次 `returned` 携带的原生报告（`null` = 未拿到）。 */
    get lastReport() { return lastReport; },
  };
}

module.exports = { createUmlBackend };
