/**
 * UML 会话（P2 第二块）：一条长期存在的 console + 串行命令队列。
 *
 * 为什么不每次 exec 都起一台 VM：`UmlAppShellRun` 是阻塞调用，起一台的代价就是冷启动代价。
 * 产品形态必须是"一台会话常驻，命令排队进去"——与 QEMU 侧"一进程一 VM"的纪律一致，
 * 但生命周期更短（可空闲回收）。
 *
 * 设计要点：
 *   · **单飞**：并发 exec 排队，绝不让两条命令的字节交错（console 没有多路复用）；
 *   · **nonce 校验**：解码器切出来的结果只有 nonce 与本次命令一致才算数，否则当噪声丢弃；
 *   · **超时即判死**：超时后不再复用这台会话（残留输出会污染后续命令），由上层重建；
 *   · **不碰 QEMU**：本模块只依赖注入的 channel，不认识 spawn/QGA。
 */

const { encodeCommand, ConsoleDecoder } = require('./uml-exec-protocol.cjs');

class UmlExecTimeout extends Error {
  constructor(ms) {
    super(`uml exec timeout after ${ms}ms`);
    this.code = 'uml-timeout';
  }
}

/**
 * 【第25轮 P2】排队中被取消的命令专用错误。
 *
 * 上层（uml-handle）在请求取消时先尝试 cancelQueued() 把**还没开始执行**的命令
 * 从队列摘除——这是纯本地动作，会话毫发无伤。这条拒绝必须与"会话坏了"区分开：
 * uml-exec 的包装层看到本错误**绝不停会话**（错误 code 是唯一判据，别用消息文本）。
 */
class UmlExecCancelled extends Error {
  constructor() {
    super('uml exec cancelled before start');
    this.code = 'uml-cancelled';
  }
}

class UmlSession {
  /**
   * @param {{channel: {write:(s:string)=>void, onData:(cb:(b:Buffer|string)=>void)=>void, close:()=>void}, timeoutMs?: number}} opts timeoutMs 为 0 时不限制命令时长。
   */
  constructor(opts) {
    if (!opts || !opts.channel) throw new Error('channel required');
    this.channel = opts.channel;
    this.timeoutMs = opts.timeoutMs ?? 15000;
    this.decoder = new ConsoleDecoder();
    this.state = 'idle';
    this.seq = 0;
    this.pending = null;   // {nonce, resolve, reject, timer, output, cancelToken}
    this.queue = [];
    /*
     * 【第25轮 P3】运行输出尾部：无论有没有等待中的命令，console 来的每一块都滚动
     * 记录在这里（上限约 8 KiB）。后端意外退出时，退出诊断用它区分"上一条命令跑到
     * 一半挂了"与"压根没跑过命令"——握手尾（启动时的输出）回答不了这个问题。
     */
    this._runTail = '';
    /* per-call 计时日志出口（诊断报告 D-1）；不传则完全静默，行为与之前一致。 */
    this._logExec = typeof opts.log === 'function' ? opts.log : null;
    this.channel.onData((chunk) => this.#onData(chunk));
  }

  #onData(chunk) {
    /* 运行尾部先记：pending 为空（闲置期/两条命令之间）也要持续滚动（第25轮 P3）。 */
    this._runTail += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    if (this._runTail.length > 8192) this._runTail = this._runTail.slice(-4096);
    if (this.pending === null) return;
    try {
      const out = this.decoder.push(chunk, this.pending.onOutput);
      if (out !== null) this.#settle(out);
    } catch (error) {
      this.#fail(error);
    }
  }

  #settle(out) {
    const p = this.pending;
    if (p === null) return;            // 没有等待者：噪声/上一轮残留
    if (out.nonce !== p.nonce) return; // 不是本命令的结果：丢弃，继续等
    clearTimeout(p.timer);
    this.pending = null;
    this.state = 'ready';
    p.resolve({ stdout: p.output + out.output, code: out.code });
    this.#drain();
  }

  #drain() {
    if (this.pending !== null) return;
    const next = this.queue.shift();
    if (next === undefined) return;
    next.send();
  }

  #send(cmd, resolve, reject, cancelToken, onOutput) {
    const { wire, nonce } = encodeCommand(cmd, { index: this.seq++ });
    this.decoder.expect(nonce);
    const timer = this.timeoutMs === 0 ? null : setTimeout(() => {
      this.#fail(new UmlExecTimeout(this.timeoutMs));
    }, this.timeoutMs);
    timer?.unref?.();
    this.pending = { nonce, resolve, reject, timer, output: '', cancelToken, onOutput };
    this.state = 'busy';
    try {
      this.channel.write(wire);
    } catch (error) {
      this.#fail(error);
    }
  }

  #fail(error) {
    if (this.pending !== null) {
      clearTimeout(this.pending.timer);
      this.pending.reject(error);
      this.pending = null;
    }
    for (const item of this.queue) item.reject(error);
    this.queue = [];
    this.decoder.reset();
    this.state = 'failed';
  }

  /** 标记会话可用（UML_SHELL_READY 之后调用）。 */
  markReady() {
    if (this.state === 'idle') this.state = 'ready';
  }

  /**
   * @param {string} cmd
   * @param {{cancelToken?: string}} [opts] cancelToken：上层请求取消时用它从队列摘除本命令（第25轮 P2）。
   * @returns {Promise<{stdout: string, code: number}>}
   */
  exec(cmd, opts) {
    if (this.state === 'failed' || this.state === 'stopped') return Promise.reject(new Error(`uml session is ${this.state}; restart it`));
    const cancelToken = opts && typeof opts === 'object' ? opts.cancelToken : undefined;
    /*
     * 【2026-12-01 per-call 计时（诊断报告 D-1）】
     * 之前"响应慢"只能靠事件循环看门狗间接推断，分不清是「排队等前一条」、
     * 「UML 往返」还是「宿主卡住」。这里给每条命令记三个数：
     *   queued = 从 exec() 到真正写进通道的时间（等前一条 / 等会话）
     *   exec   = 从写入到收到标记的时间（UML 侧真正执行 + 控制台往返）
     * 打一条标签固定的日志，真机 grep `[uml-exec]` 即可定位瓶颈在哪一段。
     */
    const t0 = Date.now();
    let sentAt;
    return new Promise((resolve, reject) => {
      if (this.state === 'idle') this.state = 'ready';
      const wrappedResolve = (value) => {
        const done = Date.now();
        const queued = sentAt - t0;
        if (this._logExec) {
          try {
            /* 2026-12-02 D13：同时给 `tool=bash ms=N` 通用形态，诊断侧统一 grep 这一种。
               此前只写 [uml-exec]，按 tool= 统计恒为 0 行。 */
            this._logExec(`[uml-exec] tool=bash ms=${done - t0} ok=${value && value.code === 0}`
              + ` queued=${queued}ms exec=${done - sentAt}ms code=${value && value.code}`
              + ` out=${value && typeof value.stdout === 'string' ? value.stdout.length : 0}B cmd=${String(cmd).slice(0, 40)}`);
          } catch { /* 日志失败不影响命令 */ }
        }
        resolve(value);
      };
      const wrappedReject = (error) => {
        if (this._logExec) {
          try {
            this._logExec(`[uml-exec] tool=bash ms=${Date.now() - t0} ok=false cmd=${String(cmd).slice(0, 40)}: ${error && error.message}`);
          } catch { /* ignore */ }
        }
        reject(error);
      };
      const send = () => {
        sentAt = Date.now();
        this.#send(cmd, wrappedResolve, wrappedReject, cancelToken, opts?.onOutput);
      };
      if (this.pending === null && this.queue.length === 0) send();
      else this.queue.push({ send, reject: wrappedReject, cancelToken });
    });
  }

  /**
   * 【第25轮 P2】取消仍在排队的命令：只从队列摘除并按"已取消"拒绝，**绝不动会话**。
   *
   * console 没有多路复用，一条命令在途时其余命令只能排队；此前上层取消一条请求
   * 只能整体停会话——排队中的命令也随之陪葬，共享会话被单个请求的取消连带重启。
   * 现在取消分两级：还在排队的走这里（无副作用出队），已在途的才由上层决定停会话。
   * @returns {boolean} true=确实摘掉了一条排队命令；false=队列里没有（未提交或在途）。
   */
  cancelQueued(cancelToken) {
    if (cancelToken === undefined || cancelToken === null) return false;
    const index = this.queue.findIndex((item) => item.cancelToken === cancelToken);
    if (index === -1) return false;
    const [item] = this.queue.splice(index, 1);
    item.reject(new UmlExecCancelled());
    return true;
  }

  /** 【第25轮 P2】该 cancelToken 的命令是否已写入 console 正在执行（尚未返回）。 */
  isRunning(cancelToken) {
    return cancelToken !== undefined && cancelToken !== null
      && this.pending !== null && this.pending.cancelToken === cancelToken;
  }

  /**
   * 【第25轮 P3】最近的运行输出尾部（默认 2048 字符），剥掉协议标记行。
   * 给后端退出诊断用：回答"退出前最后在跑什么"，握手尾回答不了这个问题。
   */
  outputTail(maxChars = 2048) {
    return this._runTail
      .replace(/__DSHM_(?:BEGIN|END)_[0-9a-f]{8}__\d*/g, '')
      .slice(-maxChars);
  }

  /**
   * 后端（worker/guest）退出时立刻打断在途命令（r62）：不再等 15 s 超时，
   * 并把最后一段 console 带进错误，便于区分 sh 退出 vs 内核 panic。
   * @param {string} [tail]
   */
  onExit(tail = '') {
    const p = this.pending;
    if (p !== null) {
      clearTimeout(p.timer);
      this.pending = null;
      const suffix = tail === '' ? '' : `；console 尾部：${tail.slice(-2048)}`;
      p.reject(new Error(`UML console closed while waiting for command${suffix}`));
    }
    for (const item of this.queue) item.reject(new Error('UML session died'));
    this.queue = [];
    this.state = 'failed';
  }

  /** 干净收场：让 guest 自己关机，再关 channel。失败不抛（收场阶段不该制造新错误）。 */
  async stop() {
    try { this.channel.write('poweroff -f\n'); } catch { /* ignore */ }
    try { this.channel.close(); } catch { /* ignore */ }
    if (this.pending !== null) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error('uml session stopped'));
      this.pending = null;
    }
    for (const item of this.queue) item.reject(new Error('uml session stopped'));
    this.queue = [];
    this.state = 'stopped';
  }
}

module.exports = { UmlSession, UmlExecTimeout, UmlExecCancelled };
