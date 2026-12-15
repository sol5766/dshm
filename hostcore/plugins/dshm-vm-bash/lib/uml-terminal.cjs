/*
 * UML 命令式终端（2026-12-01，UML-only 阶段 2B）
 *
 * 【为什么不是真 PTY】上游 uml-ohos 的 PTY 在 C++ 层（runtime/frontend/terminal_stream），
 * 通过 UmlAppShellRun 暴露；本项目生产 worker 只导出 UmlWorkerRun，会话层用 nonce 协议
 * 串行包裹命令（uml-session.cjs）。把裸 console 当 PTY 会破坏 nonce 协议 ⇒ 这里采用
 * "命令式终端"：把终端输入按行交给 UML exec，输出回推给终端 UI。
 *
 * 【明确降级的能力】
 *   · resize：空实现（UML 无 tty winsize；终端 UI 的换行由前端自己处理）；
 *   · inspectForeground / signalForeground：返回 idle / 不支持（无前台进程组概念）；
 *   · done.exitCode：恒 null（shell 活在 guest 里，宿主拿不到退出码）。
 *
 * 【不降级的能力】
 *   · 双向字节流：write(data) 接收输入；output 是可读流，命令输出推入；
 *   · cwd：每次 exec 用创建时的 cwd（与授权根绑定）；
 *   · terminate：终止会话（UML 会话是共享的，终止只清本终端的缓冲，不杀内核）。
 */
const { PassThrough } = require('node:stream');
const { buildInlineScript } = require('./uml-handle.cjs');

/**
 * 终端提示符。UML 没有可交互的 shell 提示符（`exec` 是一次性 `sh -c`），
 * 由宿主固定输出一个 `$ `，否则用户看到的是一片输出没有"输入起点"。
 */
const PROMPT = '$ ';

/**
 * @param spec 上游 terminal spec（argv/cwd/env/cols/rows/signal）
 * @param acquire async (cwd) => UmlSession（返回 {exec(cmd):Promise<{stdout,code}>}）
 */
async function createUmlTerminal(spec, acquire) {
  const cwd = typeof spec?.cwd === 'string' ? spec.cwd : '';
  /*
   * 【2026-12-01 真机修复：惰性获取会话】原来在这里同步 `await acquire(cwd)`，
   * 而 UML 冷启动要 8~13 s，终端 UI 等不及就报"终端错误:UML 终端不可用"。
   * 改为：句柄立即返回（终端可以先画出来），真正跑命令时再取会话并把等待/失败
   * 显示在终端输出里 —— 报错位置从"打不开终端"变成"这条命令等到 UML 后正常执行"。
   */
  let sessionPromise = null;
  const getSession = () => {
    if (sessionPromise === null) {
      sessionPromise = Promise.resolve()
        .then(() => acquire(cwd))
        .catch((error) => {
          sessionPromise = null;   // 失败可重试
          throw error;
        });
    }
    return sessionPromise;
  };
  const output = new PassThrough();
  let ended = false;
  let line = '';
  let pending = Promise.resolve();
  let queuedCommands = 0;
  let queuedBytes = 0;
  let lastWasCr = false;
  let settledResolve;
  const done = new Promise((resolve) => { settledResolve = resolve; });
  const writeOutput = (text) => {
    if (ended || typeof text !== 'string' || text.length === 0) return;
    output.write(text);
  };
  const runLine = (cmd) => {
    if (cmd.trim().length === 0) return pending;
    pending = pending.then(async () => {
      try {
        if (ended) return;
        const session = await getSession();
        if (ended) return;
        if (session === null || typeof session.exec !== 'function') {
          throw new Error('UML 会话未就绪');
        }
        /*
         * 【2026-12-01 真机修复：终端必须落在工作区】
         *
         * UML 的 console 是持久 sh，但它的 cwd 一直是 `/`：verifyWorkspace 只负责
         * hostfs 挂载与工具链核验，**从不 cd**；而每条命令又跑在 `( … )` 子 shell 里
         * （r68 回归要求：exit/cd 不得污染常驻 shell），子 shell 也不会把 cd 带回去。
         * 结果就是用户设好工作区、打开终端却停在 guest 根目录（`pwd` 不是工作区）。
         *
         * 修法：本条命令显式前置 `cd <工作区>`。cwd 已由 acquireUml 的 withinRoot
         * 校验过在授权根内，hostfs 也把它挂在了**同一条宿主路径**上，所以直接 cd
         * 宿主路径在 guest 里逐字成立。cd 失败就让这条命令以非零退出（不静默跑到
         * 错的目录里执行），报错会显示在终端上。
         */
        /*
         * 【2026-12-11 中文文件名变 ?：终端必须用 GNU bash】
         * guest 的 /bin/sh 是 Debian BusyBox ash，且带 FEATURE_SH_STANDALONE：裸命令
         * 先按 busybox applet 解析，PATH 里装的 GNU coreutils 根本没机会顶替
         * （实测 `ls` 走 busybox 把每个非 ASCII 字符显示成 ?，而 `/bin/ls` 是 GNU）。
         * 上游给的 terminal argv 常是 /bin/sh ⇒ 这里固定用 /bin/bash（guest 工具链
         * 必有），bash 的 PATH 查找会正常命中 /bin/ls -> coreutils。
         */
        const shellCmd = buildInlineScript({ cwd, argv: ['/bin/bash', '-c', cmd] });
        let last = '';
        const onOutput = (text) => {
          if (!text) return;
          const prefix = last === '\r' && text[0] === '\n' ? 1 : 0;
          writeOutput(text.slice(0, prefix) + text.slice(prefix).replace(/\r?\n/g, '\r\n'));
          last = text.at(-1);
        };
        const result = await session.exec(shellCmd, { onOutput });
        if (!last) onOutput(result?.stdout);
        if (last && last !== '\n') writeOutput(last === '\r' ? '\n' : '\r\n');
        const code = result?.code;
        /* 非零退出码只在确实有输出时补一行提示；空输出零噪声留给用户。 */
        if (typeof code === 'number' && code !== 0) {
          writeOutput(`[exit ${code}]\r\n`);
        }
      } catch (error) {
        const msg = error && error.message ? error.message : String(error);
        writeOutput(`[UML 命令失败：${msg}]\r\n`);
      } finally {
        queuedCommands--;
        queuedBytes -= Buffer.byteLength(cmd, 'utf8');
      }
      writeOutput(PROMPT);
    });
    return pending;
  };
  spec?.signal?.addEventListener('abort', () => {
    if (ended) return;
    ended = true;
    output.end();
    settledResolve({ exitCode: null, signal: 'SIGTERM' });
  }, { once: true });
  /* 打开终端立刻给一个提示符，用户才知道可以输入。 */
  writeOutput(PROMPT);
  return {
    output,
    done,    async write(data) {
      if (ended) throw new Error('UML 终端会话已结束');
      const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
      if (queuedCommands >= 64 || queuedBytes + Buffer.byteLength(line + text, 'utf8') > 262144) {
        throw new Error('UML 终端输入队列已满，请等待命令完成');
      }
      /*
       * 【2026-12-01 真机修复】UML 无 tty，guest 侧 sh 不做行内回显，
       * 终端 UI 会把用户输入当成"没反应"。这里由宿主做**本地回显**：
       * 可打印字符原样回写；退格删一个已缓冲字符并回 "\\b \\b"；
       * 回车先回显换行再提交命令。避免把 echo 交给 guest（会重复且无 tty）。
       */
      for (const ch of text) {
        if (ch === '\n' && lastWasCr) { lastWasCr = false; continue; }
        lastWasCr = ch === '\r';
        if (ch === '\n' || ch === '\r') {
          const cmd = line;
          line = '';
          writeOutput('\r\n');
          if (cmd.trim().length > 0) {
            if (queuedCommands >= 64) {
              writeOutput('[UML 输入队列已满，本行未执行]\r\n');
              continue;
            }
            queuedCommands++;
            queuedBytes += Buffer.byteLength(cmd, 'utf8');
            void runLine(cmd);
          } else if (queuedCommands === 0) {
            writeOutput(PROMPT);
          }
        } else if (ch === '\u007f' || ch === '\b') {
          if (line.length > 0) {
            line = line.slice(0, -1);
            writeOutput('\b \b');
          }
        } else if (ch === '\u0003') {
          // Ctrl+C：丢弃当前行并回显 ^C（UML 无前台进程组，不能真发信号）
          line = '';
          writeOutput('^C\r\n');
        } else if (ch >= ' ' || ch === '\t') {
          line += ch;
          writeOutput(ch);
        }
      }
    },
    async resize() {
      // UML 无 tty winsize；前端负责换行显示，这里不报错也不假装改了内核终端尺寸。
    },
    async inspectForeground() {
      return ended ? undefined : { state: 'idle', revision: 1 };
    },
    async signalForeground(signal) {
      throw new Error(`UML 命令式终端不支持前台信号 ${String(signal)}`);
    },
    async inspectActivity() {
      return ended ? { state: 'ended', revision: 2 } : { state: 'idle', revision: 1 };
    },
    async terminate() {
      if (ended) return;
      ended = true;
      await pending.catch(() => {});
      output.end();
      settledResolve({ exitCode: null, signal: 'SIGTERM' });
    },
  };
}

module.exports = { createUmlTerminal };
