'use strict';

const { randomBytes } = require('node:crypto');
const MARKER_PREFIX = '__DSHM_END_';
const MARKER_RE = /__DSHM_END_([0-9a-f]{8})__(\d{1,3})\r?\n/g;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const EMPTY_TAIL = Buffer.alloc(0);

/**
 * 【2026-12-07 乱码修复：UTF-8 严格扫描】
 *
 * 控制台是**字节流**。用户报"UML 终端里 ls 的中文文件名显示成方块/问号"——guest 里
 * 那些历史文件名是 GBK/GB18030，UTF-8 解码会把它们变成 U+FFFD（方块/问号）。而同一
 * 终端的输入回显（宿主本地回显）中文正常，说明渲染与字体没问题，问题在"字节→文本"。
 *
 * 这里先按 UTF-8 严格扫描，得到三种结论：
 *   · ok        整段都是完整合法的 UTF-8（最常见，行为与旧实现逐字一致）；
 *   · incomplete 只有**结尾**是不完整的 UTF-8 序列 ⇒ 尾部挂起到下一块再拼（分片中文不受影响）；
 *   · invalid    出现非法 UTF-8 字节 ⇒ 调用方对非法段走 GB18030 兜底。
 */
function scanUtf8(bytes) {
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let need = 0;
    if (b < 0x80) need = 0;
    else if (b >= 0xC2 && b <= 0xDF) need = 1;
    else if (b >= 0xE0 && b <= 0xEF) need = 2;
    else if (b >= 0xF0 && b <= 0xF4) need = 3;
    else return { validEnd: i, status: 'invalid' };
    if (i + need >= bytes.length) {
      return { validEnd: i, status: 'incomplete' };
    }
    for (let k = 1; k <= need; k++) {
      if ((bytes[i + k] & 0xC0) !== 0x80) return { validEnd: i, status: 'invalid' };
    }
    i += need + 1;
  }
  return { validEnd: i, status: 'ok' };
}

/** GB18030 严格解码（失败返回 null）——旧编码文件名的兜底显示。 */
let gbDecoder = null;
function gb18030Decode(bytes) {
  if (bytes.length === 0) return '';
  try {
    if (gbDecoder === null) gbDecoder = new TextDecoder('gb18030', { fatal: true });
    return gbDecoder.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * 逐段把"非 UTF-8 字节"按 GB18030 转码（纯函数）。
 *
 * 不能对整段直接 `TextDecoder('gb18030')`：一段输出里可能同时有 GBK 文件名和真正
 * 无法解码的噪声字节（整段解码会因一个坏字节全盘失败 ⇒ 又退回方块）。
 * 这里逐字节推进：ASCII 原样、0x81–0xFE 起头的双/四字节按 GB18030 试解、
 * 解不了的单字节记 U+FFFD（绝不静默丢字节）；结尾只剩半个序列时挂起到下一块。
 * @returns {{text: string, pending: Buffer}}
 */
function decodeLegacySegment(tail, guardText) {
  let out = '';
  let i = 0;
  const markerAt = (pos) => guardText.length > 0 && pos + guardText.length <= tail.length
    && tail.toString('latin1', pos, pos + guardText.length) === guardText;
  while (i < tail.length) {
    /*
     * 协议标记（__DSHM_END_<nonce>__）是纯 ASCII。GBK 的 trail 字节允许 0x40–0xFE，
     * 会把标记首字符'_'（0x5F）当成某个双字节字符的后半吃掉 ⇒ 标记再也匹配不上。
     * 一旦在当前位置看到完整标记，就原样透传剩余字节（全是协议 ASCII），不再按 GBK 解。
     */
    if (markerAt(i)) {
      out += tail.subarray(i).toString('latin1');
      return { text: out, pending: EMPTY_TAIL };
    }
    const b = tail[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
      continue;
    }
    /* 双/四字节编码会"跨过"标记起点时，宁可把这个坏字节记替换符，也不能吃掉标记。 */
    if (b >= 0x81 && b <= 0xFE && i + 1 < tail.length) {
      if (!markerAt(i + 1)) {
        const text2 = gb18030Decode(tail.subarray(i, i + 2));
        if (text2 !== null) {
          out += text2;
          i += 2;
          continue;
        }
        /* GB18030 四字节扩展：首字节 0x81–0xFE、次字节 0x30–0x39。 */
        if (tail[i + 1] >= 0x30 && tail[i + 1] <= 0x39 && i + 3 < tail.length
            && !markerAt(i + 2) && !markerAt(i + 3)) {
          const text4 = gb18030Decode(tail.subarray(i, i + 4));
          if (text4 !== null) {
            out += text4;
            i += 4;
            continue;
          }
        }
      }
    }
    if (b >= 0x81 && b <= 0xFE && i === tail.length - 1) {
      /* 结尾半个 GBK 序列：挂起到下一块再拼。 */
      return { text: out, pending: Buffer.from(tail.subarray(i)) };
    }
    out += '\uFFFD';
    i += 1;
  }
  return { text: out, pending: EMPTY_TAIL };
}

/**
 * 把一块控制台字节解成文本，必要时把"结尾不完整序列"挂起。
 * @returns {{text: string, pending: Buffer}}
 */
function decodeConsole(pending, chunk, guardText = '') {
  const bytes = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
  if (bytes.length === 0) return { text: '', pending: EMPTY_TAIL };
  const scan = scanUtf8(bytes);
  if (scan.status === 'ok') {
    return { text: bytes.toString('utf8'), pending: EMPTY_TAIL };
  }
  if (scan.status === 'incomplete') {
    const head = bytes.subarray(0, scan.validEnd).toString('utf8');
    return { text: head, pending: Buffer.from(bytes.subarray(scan.validEnd)) };
  }
  /*
   * 出现非法字节：有效前缀按 UTF-8 原样输出；其余逐段按 GB18030 转码（ASCII 在其中
   * 逐字不变，GBK 文件名恢复成中文）。GB18030 也解不了的字节记替换符 —— 与旧行为
   * 一致，绝不静默丢字节。
   */
  const head = scan.validEnd > 0 ? bytes.subarray(0, scan.validEnd).toString('utf8') : '';
  const legacy = decodeLegacySegment(bytes.subarray(scan.validEnd), guardText);
  return { text: head + legacy.text, pending: legacy.pending };
}

function quote(value) {
  return `'${String(value).split("'").join("'\\''")}'`;
}

// 每条请求使用随机边界。脚本作为 console shell 的输入，语法错误、exit 均不影响后续。
/*
 * 【2026-12-01 真机修复：减少 fork 次数】
 * 旧版每条命令要起 **3 个进程**：`printf`(BEGIN) + `/bin/sh -c <cmd>` + `printf`(END)。
 * UML 是用户态模拟内核，fork/exec 的开销被放大，真机上表现为"回车后卡一会儿"。
 *
 * 现在只起 **1 个子 shell**：把 BEGIN、用户命令、END 一起塞进同一次 `sh -c`，
 * 用户命令在 `{ }` 里跑以便统一 `2>&1`，用 `$?` 拿到真实退出码。
 *   · 外层 console shell 负责喂这一行，不再额外 fork printf；
 *   · 用户命令若是内建/简单命令，仍只多一个 sh；
 *   · 尾部 `:` 保证整行退出码不影响下一轮。
 * 语义不变：BEGIN 行、输出、`__DSHM_END_<nonce>__<code>` 三段仍然齐全。
 */
function encodeCommand(command) {
  if (typeof command !== 'string' || command.length === 0 || command.includes('\0')) {
    throw new Error('empty command or NUL in command');
  }
  const nonce = randomBytes(4).toString('hex');
  const marker = `${MARKER_PREFIX}${nonce}__`;
  const begin = `__DSHM_BEGIN_${nonce}__\n`;
  /*
   * 【2026-12-01 真机修复：回显污染】console 是 echo 模式，会把整条 wire **原样回显**
   * 在真实输出之前。旧版把 `__DSHM_BEGIN_xxx__` 写死在命令里，于是回显里就有了
   * 一份完整的 BEGIN ⇒ 解码器命中"假 BEGIN"，随后回显里剩下的
   * `; ( eval 'ls' ) 2>&1 ...` 被当成命令输出显示（真机截图：命令重复出现一次）。
   *
   * 现在把 BEGIN 拆成两段用变量拼：回显里出现的是 `B='__DSHM_BE'` 这类片段，
   * **不含完整标记**，解码器只会命中 printf 真正打出来的那一行。
   * 结束标记同理（END 前缀也拆开），保证回显不会伪造结束。
   */
  const bHead = '__DSHM_BE';
  const bTail = `GIN_${nonce}__`;
  const eHead = MARKER_PREFIX.slice(0, 8);   // '__DSHM_E'
  const eTail = `${MARKER_PREFIX.slice(8)}${nonce}__`;
  /*
   * 【2026-12-01 第二次降 fork：去掉外层 /bin/sh -c】
   *
   * console 那一端**本来就是持久 sh**（shellHandshake 里 exec /bin/sh /proc/self/fd/0
   * 读 stdin）。之前每条命令还套一层 `/bin/sh -c '<script>'`，等于多一次 fork。
   * UML 是用户态模拟内核，每次 fork 都是实打实的耗时 ⇒ 直接把脚本喂给持久 sh。
   *
   * 实测（本机 /bin/sh）：脚本喂 stdin 后 `( eval 'cmd' )` 里的 exit/cd 都不会
   * 影响外层，command 的输出/退出码照样完整，shell 继续可用。
   *
   * 现在每条命令只剩 **1 次 fork**（eval 的子 shell），比最初 3 次少两次。
   */
  /*
   * 【2026-12-01 二修：guest 缺 tzdata，不能用时区名】
   *
   * 真机复测：注入 `TZ=Asia/Shanghai` 后 `date +%z` 仍是 `+0000`、`date +%Z` 只回
   * `Asia` —— 因为 guest 的 initramfs 里**没有 /usr/share/zoneinfo**，musl 解析不了
   * 时区名，只能退化成 UTC。
   *
   * 改用 POSIX TZ 字符串 `CST-8`：它自带偏移量，musl 直接解析、完全不查 zoneinfo
   * （POSIX 规定符号与偏移相反，`CST-8` = UTC+8）。再补一个 `TZ_NAMED` 供需要
   * 可读时区名的场景用，不参与运算。
   */
  const script = `B=${quote(bHead)}; C=${quote(bTail)}; D=${quote(eHead)}; F=${quote(eTail)};`
    + ` TZ=${quote('CST-8')}; export TZ;`
    /*
     * 清掉 GIT_CONFIG_COUNT 残留：宿主侧已确认这套 env 机制不可用（子进程安全清洗会把
     * GIT_CONFIG_KEY_* 当凭据丢弃，只剩 COUNT ⇒ git 在读配置文件前就 fatal）。
     * 宿主已不再设置，这里再兜一层，防止旧版本/平台注入把 COUNT 带进 guest。
     * 配置本身走 guest 的 `/root/.gitconfig`（见 uml-exec.cjs 的 verifyWorkspace）。
     */
    + ` unset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_KEY_1 GIT_CONFIG_VALUE_0 GIT_CONFIG_VALUE_1 2>/dev/null;`
    /*
     * 显式导出 HOME：UML console 的 sh 不保证带 HOME，而 git 找全局配置靠 `$HOME/.gitconfig`。
     * 真机现象：`git config --global --replace-all safe.directory "*"` 执行了，但
     * `git config --global --get-all safe.directory` 仍为空 —— 因为写入时 $HOME 为空，
     * 落到不可写处被静默吞掉。这里兜一层，两条命令用同一个 HOME，读写才对得上。
     */
    + ` HOME=${quote('/root')}; export HOME;`
    + ` printf '%s%s\\n' "$B" "$C"; ( eval ${quote(command)}\n) 2>&1 </dev/null;`
    + ` printf '%s%s%d\\n' "$D" "$F" "$?"; :`;
  const wire = script + '\n';
  return { wire, marker, begin, nonce };
}

class ConsoleDecoder {
  constructor({ maxOutputBytes = MAX_OUTPUT_BYTES } = {}) {
    this.maxOutputBytes = maxOutputBytes;
    this.reset();
  }

  expect(nonce) {
    this.reset();
    this.nonce = nonce;
  }

  push(chunk, onOutput) {
    const chunkBuf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    const guard = this.nonce === null ? '' : `${MARKER_PREFIX}${this.nonce}__`;
    const decoded = decodeConsole(this.pendingTail, chunkBuf, guard);
    this.pendingTail = decoded.pending;
    this.buffer += decoded.text;
    if (!this.started) {
      const begin = new RegExp(`__DSHM_BEGIN_${this.nonce}__\\r?\\n`);
      const match = begin.exec(this.buffer);
      if (match === null) {
        // 只丢弃开始边界以外的启动/握手噪声，不清洗任何用户输出。
        this.buffer = this.buffer.slice(-64);
        return null;
      }
      this.buffer = this.buffer.slice(match.index + match[0].length);
      this.started = true;
    }
    const end = new RegExp(`${MARKER_PREFIX}${this.nonce}__(\\d{1,3})\\r?\\n`);
    const match = end.exec(this.buffer);
    if (Buffer.byteLength(match ? this.buffer.slice(0, match.index) : this.buffer) > this.maxOutputBytes) {
      throw new Error(`UML 输出超过 ${this.maxOutputBytes} 字节上限；未静默截断`);
    }
    if (onOutput) {
      // Retain only a suffix that can still become this frame's END marker.
      const marker = `${MARKER_PREFIX}${this.nonce}__`;
      let safe = match ? match.index : this.buffer.length;
      if (!match) {
        const start = Math.max(this.delivered, safe - marker.length - 4);
        for (let i = start; i < safe; i++) {
          const suffix = this.buffer.slice(i);
          if (marker.startsWith(suffix) || (suffix.startsWith(marker) && /^\d{0,3}\r?$/.test(suffix.slice(marker.length)))) {
            safe = i;
            break;
          }
        }
      }
      if (safe > this.delivered) onOutput(this.buffer.slice(this.delivered, safe));
      this.delivered = safe;
    }
    if (!match) return null;
    const output = this.buffer.slice(0, match.index);
    this.buffer = this.buffer.slice(match.index + match[0].length);
    return { output, code: Number(match[1]), nonce: this.nonce };
  }

  reset() {
    this.delivered = 0;
    this.buffer = '';
    this.pendingTail = EMPTY_TAIL;
    this.nonce = null;
    this.started = false;
  }
}

module.exports = { encodeCommand, ConsoleDecoder, MARKER_PREFIX, MARKER_RE };
