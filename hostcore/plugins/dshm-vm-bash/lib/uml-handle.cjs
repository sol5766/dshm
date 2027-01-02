/**
 * UML handle（P2 接线）：把一次 subprocess spawn 变成 UmlSession 上的一条命令。
 *
 * 与原生 spawn 的关键差别：
 *   · 没有 guest PID、没有 QGA ⇒ 不提供 stdin/kill(pid)；取消分两态：还在排队的命令
 *     只从队列摘除（会话无伤），已在途的命令只能停共享会话（console 无单命令中断手段）；
 *   · console 是合并流 ⇒ 无法区分 stdout/stderr；优先写 stdout 收集面，避免
 *     dsh-tool-bash 再拼一个 `[stderr]` 段导致同一段输出出现两次（只有调用方
 *     只要 stderr 时才写 stderr）；
 *   · 脚本必须**内联**：guest 看不到宿主的 tmp 目录（hostfs 是 P3），所以不能把
 *     脚本写到宿主再让 guest 去读，只能随命令一起写进 console。
 */

'use strict';

const { runExtractionGate } = require('./extract-gate.cjs');

/** 每个 handle 一个唯一取消令牌（第25轮 P2）：排队中的命令凭它从会话队列摘除。 */
let handleSeq = 0;

/** 与 handle.js 同款 shell quoting（不引入 ESM 依赖）；保持单行以便与旧实现逐字对照。 */
function quote(value) {
  return `'${String(value).split("'").join("'\\''")}'`;
}

/** 行数（用于截断提示；与内容本身无关，只做统计）。 */
function countLines(text) {
  if (typeof text !== 'string' || text.length === 0) return 1;
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lines += 1;
  }
  return lines;
}

/** 摊平一条 spec 为可直接在 guest shell 里执行的脚本（纯内联，不依赖宿主文件）。 */
function buildInlineScript(spec) {
  const argv = Array.isArray(spec.argv) ? spec.argv : [];
  if (argv.length === 0) return null;
  const rest = argv.slice(1);
  const isCommandString = rest.length >= 2 && /^-[-a-z]*c[-a-z]*$/.test(rest[0]);
  const lines = [];
  lines.push("export PATH='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'");
  lines.push('export HOME=/root');
  /* 【中文变 ? 的根因】guest 只有 busybox ls；其 printable_string 在非 UTF-8 locale 下
   * 会把非 ASCII 字节替换成 ?。console/worker 继承的环境通常没有 LANG/LC_ALL ⇒ 必须
   * 在每条命令前显式设好（LC_ALL 优先级最高，避免镜像里残留的 C 生效）。 */
  lines.push('export LANG=C.UTF-8');
  lines.push('export LC_ALL=C.UTF-8');
  lines.push('export LC_CTYPE=C.UTF-8');
  // Re-evaluate the route for each command so reconnecting needs no session restart.
  lines.push('if [ -n "$(busybox ip route show default 2>/dev/null)" ]; then export npm_config_offline=false; else export npm_config_offline=true; fi');
  lines.push('export npm_config_fetch_retries=0');
  const env = spec.env && typeof spec.env === 'object' ? spec.env : {};
  for (const [key, value] of Object.entries(env)) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) lines.push(`export ${key}=${quote(value)}`);
  }
  lines.push('export NODE_OPTIONS="${NODE_OPTIONS:-} --jitless"');
  const cwd = typeof spec.cwd === 'string' && spec.cwd.length > 0 ? spec.cwd : '/';
  lines.push(`cd -- ${quote(cwd)} || { printf '%s\\n' ${quote(`dshm: 工作目录在 UML guest 中不存在：${cwd}`)} >&2; exit 127; }`);
  /* 【r63】不能在这里 exec < /dev/null：常驻 shell 的 stdin 就是 console，
   * 一重定向就 EOF → shell 退出 → init poweroff。stdin 隔离下移到命令分组。 */
  // 不把 bash -c 降级为 ash：管道、数组和 [[ ]] 必须由真实 GNU bash 解释。
  const program = /^(?:.*\/)?bash$/.test(String(argv[0])) ? '/bin/bash' : '/bin/sh';
  lines.push(isCommandString
    ? `${program} ${rest.map(quote).join(' ')}`
    : [program, ...rest].map(quote).join(' '));
  return `${lines.join('\n')}\n`;
}

/**
 * @param {object} spec 上游 subprocess spec
 * @param {() => Promise<{exec:(cmd:string)=>Promise<{stdout:string,code:number}>}>} acquire
 */
function createUmlHandle(spec, acquire) {
  const script = buildInlineScript(spec);
  if (script === null) return null;

  const outMode = spec.stdio?.stdout;
  const errMode = spec.stdio?.stderr;
  const wantOut = outMode !== 'ignore' && outMode !== 'inherit';
  const wantErr = errMode !== 'ignore' && errMode !== 'inherit';
  const PassThrough = require('node:stream').PassThrough;
  const stdout = wantOut && outMode === 'pipe' ? new PassThrough() : undefined;
  const stderr = wantErr && errMode === 'pipe' ? new PassThrough() : undefined;
  /* 【r66】必须与上游 OutputCollector 同形：{text, lossy, spillPath?}。
   * 缺 lossy 会被 snapshotJsonValue() 判为"非无损 JSON"，所有 bash 在返回阶段被拒。 */
  const makeCollector = (mode) => ({
    chunks: [],
    sealed: false,
    maxBytes: mode && typeof mode.maxBytes === 'number' ? mode.maxBytes : 0,
    push(text) {
      if (this.sealed || typeof text !== 'string' || text.length === 0) return;
      this.chunks.push(Buffer.from(text, 'utf8'));
    },
    seal() { this.sealed = true; },
    readFrom() {
      const full = Buffer.concat(this.chunks);
      const limit = this.maxBytes > 0 ? this.maxBytes : full.length;
      if (full.length <= limit) return { text: full.toString('utf8'), lossy: false };
      /*
       * 【第17轮 P2：截断不能只留开头】
       *
       * 真机读数：bash 执行 300/600 行输出时"全量返回"，把上下文顶满；而只留头部时，
       * 报错往往在**最后**（退出前的错误摘要），反而最该看。保留头 + 尾、中间明确标注。
       *
       * 切点必须落在 UTF-8 字符边界（旧实现靠 StringDecoder 容忍半字符，但"头+尾"
       * 两段拼起来后就会真的出现替换字符）—— 这里主动往回退到边界再切。
       */
      const totalLines = countLines(full.toString('utf8'));
      let headBytes = Math.max(0, limit - Math.floor(limit / 4));
      while (headBytes > 0 && (full[headBytes] & 0xc0) === 0x80) headBytes -= 1;
      let tailStart = full.length - Math.floor(limit / 4);
      while (tailStart < full.length && (full[tailStart] & 0xc0) === 0x80) tailStart += 1;
      const head = full.subarray(0, headBytes).toString('utf8');
      const tail = full.subarray(tailStart).toString('utf8');
      const omitted = Math.max(0, totalLines - (countLines(head) + countLines(tail)));
      return {
        text: `${head}\n…[dshm] 输出过长：共 ${totalLines} 行 / ${full.length} 字节，`
          + `中间省略约 ${omitted} 行（限制 ${limit} 字节）；需要全文请把输出重定向到文件再分段读取…\n${tail}`,
        lossy: true,
        totalLines,
      };
    },
  });
  const collected = {};
  if (wantOut) collected.stdout = makeCollector(outMode);
  if (wantErr) collected.stderr = makeCollector(errMode);

  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
  let completed = false;
  let activeSession = null;
  /* 【第25轮 P2】submitted：命令是否已交给会话（排队或在途）。
   * 取消语义按它分三态：
   *   未提交（还在 acquire/闸门阶段）→ 什么都不做，会话不知情；
   *   已提交且在排队               → 只从队列摘除（cancelQueued），会话毫发无伤；
   *   已提交且在途                 → 只能停会话（UML console 没有 tty/前台进程组，
   *                                  停会话是回收 console 的唯一手段——见文件头注释）。 */
  let submitted = false;
  const cancelToken = `uml-handle-${++handleSeq}`;

  Promise.resolve()
    .then(acquire)
    .then(async (session) => {
      if (completed) return null;
      activeSession = session;
      /*
       * 【第25轮 P1】解包闸门：tar -x / unzip 在真正下发前先清点（展开字节/条目/目标空间）。
       * 拒绝时不 reject done（那会被上层当执行故障复位会话），而是把诊断写进输出面、
       * 以约定码 126 结算——用户看到的是"命令被策略拒绝"而不是一次执行失败。
       */
      const verdict = await runExtractionGate({ spec, session, env: process.env });
      if (completed) return null;
      if (verdict !== null) {
        completed = true;
        const text = String(verdict.diagnostic);
        /* 策略拒绝不是命令输出：写 stderr 面；stderr 被显式 ignore 时退到 stdout 面，
         * 确保诊断一定可见（两个面都关的 spec 本来就不收集任何输出）。 */
        if (collected.stderr !== undefined || stderr !== undefined) {
          collected.stderr?.push(text);
          stderr?.write(text);
        } else {
          collected.stdout?.push(text);
          stdout?.write(text);
        }
        resolveDone({ exitCode: verdict.code, signal: null });
        return null;
      }
      submitted = true;
      return session.exec(script, { cancelToken });
    })
    .then((result) => {
      if (completed || result === null) return;
      completed = true;
      /* console 合并流：只投递到一个输出面，避免 stdout/stderr 两段重复同一份文本。
       * bash-local 同时请求 stdout+stderr 收集；有 stdout 面时优先 stdout。 */
      if (collected.stdout !== undefined || stdout !== undefined) {
        collected.stdout?.push(result.stdout);
        stdout?.write(result.stdout);
      } else {
        collected.stderr?.push(result.stdout);
        stderr?.write(result.stdout);
      }
      resolveDone({ exitCode: result.code, signal: null });
    }, (error) => {
      if (!completed) {
        completed = true;
        rejectDone(error);
      }
    });

  const settled = done.then(() => undefined, () => undefined).finally(() => {
    spec.signal?.removeEventListener('abort', cancel);
    stdout?.end();
    stderr?.end();
    collected.stdout?.seal();
    collected.stderr?.seal();
  });
  const cancel = () => {
    if (completed) return;
    completed = true;
    /*
     * 【第25轮 P2】取消不再"一刀切停会话"：先试 cancelQueued 把还没轮到的命令
     * 从队列摘除（会话上有别的命令在跑也不受影响）；摘不到且命令确实已提交，
     * 说明它在途——UML console 没有单命令中断手段，只能停会话（保留旧语义，
     * 现有单测钉住"运行中取消必须停会话恰好一次"）。
     * 兼容旧 mock：会话没有 cancelQueued 方法时（undefined）直接走停会话分支，
     * 行为与改造前完全一致。
     */
    if (activeSession !== null && activeSession !== undefined) {
      const dequeued = typeof activeSession.cancelQueued === 'function'
        && activeSession.cancelQueued(cancelToken);
      if (!dequeued && submitted) void activeSession.cancel?.();
    }
    resolveDone({ exitCode: null, signal: 'SIGTERM' });
  };
  if (spec.signal?.aborted) cancel();
  else spec.signal?.addEventListener('abort', cancel, { once: true });
  return {
    stdout,
    stderr,
    collected,
    done,
    terminate: cancel,
    terminateForHostExit: cancel,
    waitForExit: () => settled,
  };
}

module.exports = { buildInlineScript, createUmlHandle };
