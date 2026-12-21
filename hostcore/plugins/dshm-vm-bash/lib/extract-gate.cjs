'use strict';

/**
 * 解包闸门（第25轮 P1）：guest 内 `tar -x` / `unzip` 在真正执行前先"清点再放行"。
 *
 * 【为什么需要】解压是把一个压缩文件展开成成千上万个文件：
 *   · 展开后的体积可能与压缩体积相差几个数量级（51 MB 的 tgz 可以展开出数 GB）；
 *   · UML guest 只有 512 MiB 内存，hostfs 目标目录背后是**宿主磁盘**——
 *     撑爆任何一边都是"命令执行了、代价收不回"的不可逆损失。
 * 闸门在命令下发前用 `tar -tvf` / `unzip -l` 清点归档，按**展开后**的字节数、
 * 条目数、目标剩余空间三件事决定放行与否——绝不按压缩包体积硬拦（那是误伤）。
 *
 * 【刻意收窄的边界（不夸大防护面）】
 *   · 只认"单条、静态可理解"的命令：含 `;` `&&` `|` `$()` 反引号、重定向、
 *     换行、glob、波浪号的复合/动态命令一律不介入（解析不了就不装懂）；
 *   · 只在 hostfs 会话（session.profile === 'hostfs'）且**解包目标在本次授权根内**
 *     时介入：授权根背后是宿主磁盘，才有"目标空间"可查；guest 自有目录（如 /tmp）
 *     的解包不在此列——那里没有宿主侧事实来源，也不归本闸门背书；
 *   · 清点命令失败（归档不存在 / 格式不认）⇒ **fail-open** 放行：真命令自己会报错，
 *     闸门不抢答；清点超时 ⇒ **fail-closed** 拒绝：清点都完不成的归档规模不可控。
 *
 * 【拒绝的形态】不 reject handle（那会被上层当执行故障复位会话），而是把中文诊断
 * 写进输出面、以退出码 126（策略拒绝约定码，与"找到了但不可执行"同语义）结算 done。
 *
 * 【调节旋钮（env）】
 *   DSHM_UML_EXTRACT_GATE=off            总开关（默认开）
 *   DSHM_UML_EXTRACT_MAX_BYTES           展开字节上限（默认 4 GiB）
 *   DSHM_UML_EXTRACT_MAX_ENTRIES         展开条目上限（默认 100000）
 *   DSHM_UML_EXTRACT_LIST_TIMEOUT_MS     清点超时（默认 60000，超时即拒绝）
 */

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MAX_BYTES = 4 * 1024 * 1024 * 1024;
const DEFAULT_MAX_ENTRIES = 100000;
const DEFAULT_LIST_TIMEOUT_MS = 60000;
/** 策略拒绝的约定退出码：命令"可见但被策略拒绝执行"，区别于执行失败。 */
const GATE_REJECT_CODE = 126;

function quote(value) {
  return `'${String(value).split("'").join("'\\''")}'`;
}

/** 与 uml-exec.cjs 同款的授权根包含判断（本地复制，保持本模块零依赖可单测）。 */
function withinRoot(cwd, root) {
  if (!root || typeof cwd !== 'string' || !path.isAbsolute(cwd)) return false;
  const relative = path.relative(root, path.resolve(cwd));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

/** guest 路径归一：相对路径按命令的工作目录（guest 与 hostfs 授权根同路径）。 */
function resolveGuestPath(cwd, dir) {
  if (typeof dir !== 'string' || dir.length === 0) return path.normalize(cwd);
  if (dir.startsWith('/')) return path.normalize(dir);
  return path.normalize(`${cwd.replace(/\/+$/, '')}/${dir}`);
}

/**
 * shell 词法切分：识别单/双引号与反斜杠转义。
 * 遇到任何**静态理解不了**的结构（; & | ( ) < > $ ` 换行、glob、~）返回 null——
 * 闸门的原则是"解析不了就不装懂"，绝不猜一条复合命令的语义。
 */
function tokenize(commandText) {
  const tokens = [];
  let current = '';
  let has = false;
  let i = 0;
  const text = String(commandText ?? '');
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const quoteChar = ch;
      i += 1;
      while (i < text.length && text[i] !== quoteChar) {
        current += text[i];
        i += 1;
      }
      if (i >= text.length) return null; // 引号未闭合：放行，不猜
      i += 1;
      has = true;
      continue;
    }
    if (ch === '\\') {
      if (i + 1 >= text.length) return null;
      current += text[i + 1];
      i += 2;
      has = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      if (has) { tokens.push(current); current = ''; has = false; }
      i += 1;
      continue;
    }
    if (ch === '\n' || ';|&()<>$`'.includes(ch) || ch === '*' || ch === '?' || ch === '[' || ch === '~' || ch === '#') {
      return null; // 复合/动态/glob/注释：不介入
    }
    current += ch;
    i += 1;
    has = true;
  }
  if (has) tokens.push(current);
  return tokens;
}

/** tar 已知布尔短字母（出现在组合短参或老式旗标束里都安全）。 */
const TAR_BOOL_LETTERS = new Set(['x', 't', 'z', 'j', 'J', 'v']);
/** tar 带值短字母：值为"剩余字母"或"下一参数"（getopt 语义）。 */
const TAR_VALUE_LETTERS = new Set(['f', 'C']);
/** tar 已知布尔长选项；未列出的长选项按"读不懂"处理（返回 null，不介入）。 */
const TAR_KNOWN_LONG_BOOL = new Set(['extract', 'get', 'list', 'gzip', 'bzip2', 'xz', 'verbose', 'no-same-owner',
  'no-same-permissions', 'numeric-owner', 'keep-old-files', 'overwrite', 'no-overwrite-dir', 'one-file-system']);
/** tar 带值长选项（`--name=value` 或 `--name value` 两种形态都认）。 */
const TAR_KNOWN_LONG_VALUE = new Set(['file', 'directory', 'strip-components']);

/** 把 tar 参数表解析成 {kind, archive, targetDir, compression}；读不懂返回 null。 */
function parseTarArgs(args) {
  let extract = false;
  let archive = null;
  let targetDir = null;
  let compression = '';
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === '--') {
      i += 1;
      if (archive === null && i < args.length) { archive = args[i]; i += 1; }
      continue; // 其余是成员名，不影响判定
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const inline = eq === -1 ? undefined : arg.slice(eq + 1);
      if (TAR_KNOWN_LONG_VALUE.has(name)) {
        const value = inline !== undefined ? inline : args[i + 1];
        if (value === undefined) return null;
        if (name === 'file') archive = value;
        else if (name === 'directory') targetDir = value;
        i += inline !== undefined ? 1 : 2;
        continue;
      }
      if (!TAR_KNOWN_LONG_BOOL.has(name)) return null; // 读不懂的长选项：不装懂
      if (name === 'extract' || name === 'get') extract = true;
      else if (name === 'list') return null; // 列目录不是解包
      else if (name === 'gzip') compression = 'z';
      else if (name === 'bzip2') compression = 'j';
      else if (name === 'xz') compression = 'J';
      i += 1;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      const letters = arg.slice(1);
      for (let j = 0; j < letters.length; j += 1) {
        const letter = letters[j];
        if (TAR_VALUE_LETTERS.has(letter)) {
          const rest = letters.slice(j + 1);
          const value = rest !== '' ? rest : args[i + 1];
          if (value === undefined) return null;
          if (letter === 'f') archive = value;
          else targetDir = value;
          j = letters.length; // 值已连同剩余字母消费掉
        } else if (TAR_BOOL_LETTERS.has(letter)) {
          if (letter === 'x') extract = true;
          else if (letter === 't') return null; // -t 是列目录
          else if (letter === 'z') compression = 'z';
          else if (letter === 'j') compression = 'j';
          else if (letter === 'J') compression = 'J';
        } else {
          return null; // 未知短字母（可能是带值选项）：不装懂
        }
      }
      i += 1;
      continue;
    }
    /* 老式旗标束：`tar xzf a.tgz` 的 `xzf`。只在首参数位、且还没见过归档时成立。 */
    if (i === 0 && archive === null && /^[a-zA-Z]+$/.test(arg)) {
      for (const letter of arg) {
        if (letter === 'f') {
          archive = args[i + 1];
          if (archive === undefined) return null;
          i += 1; // f 的值在下一参数
        } else if (letter === 'x') extract = true;
        else if (letter === 't') return null;
        else if (letter === 'z') compression = 'z';
        else if (letter === 'j') compression = 'j';
        else if (letter === 'J') compression = 'J';
        else if (letter === 'v') { /* verbose：布尔，无影响 */ }
        else return null; // r（追加）/c（创建）等：不是纯解包形态，不介入
      }
      i += 1;
      continue;
    }
    if (archive === null) archive = arg;
    /* 其余非旗标参数是待解包的成员名：不影响闸门判定。 */
    i += 1;
  }
  if (!extract || archive === null || archive === '-') return null;
  return { kind: 'tar', archive, targetDir: targetDir ?? '', compression };
}

/** unzip 已知短字母；未列出的按"读不懂"处理。 */
const UNZIP_KNOWN_LETTERS = new Set(['x', 'd', 'l', 't', 'p', 'c', 'v', 'o', 'q', 'u', 'n', 'j']);

/** 把 unzip 参数表解析成 {kind, archive, targetDir, compression}；读不懂返回 null。 */
function parseUnzipArgs(args) {
  let archive = null;
  let targetDir = null;
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith('--')) return null; // unzip 长选项罕见：不装懂
    if (arg.startsWith('-') && arg.length > 1) {
      const letters = arg.slice(1);
      let consumedNext = false;
      for (let j = 0; j < letters.length; j += 1) {
        const letter = letters[j];
        if (!UNZIP_KNOWN_LETTERS.has(letter)) return null;
        /* l=列目录、t=测试、p/c=打到 stdout、v=详细列表：都不是"往目标目录解包"。 */
        if (letter === 'l' || letter === 't' || letter === 'p' || letter === 'c' || letter === 'v') return null;
        if (letter === 'd') {
          const rest = letters.slice(j + 1);
          if (rest !== '') targetDir = rest; // -dout
          else { targetDir = args[i + 1]; consumedNext = true; } // -d out
          if (targetDir === undefined) return null;
          break;
        }
      }
      i += consumedNext ? 2 : 1;
      continue;
    }
    if (archive === null) archive = arg;
    /* 其余非旗标参数是文件模式：不影响闸门判定。 */
    i += 1;
  }
  if (archive === null || archive === '-') return null;
  return { kind: 'unzip', archive, targetDir: targetDir ?? '', compression: '' };
}

/**
 * 识别一条命令是否"静态可理解的解包命令"。
 * @returns {{kind:'tar'|'unzip', archive:string, targetDir:string, compression:string}|null}
 *   targetDir 为空串表示缺省（解到命令工作目录），由调用方按 cwd 归一。
 */
function parseExtraction(commandText, cwd) {
  if (typeof commandText !== 'string' || commandText.trim().length === 0) return null;
  const tokens = tokenize(commandText);
  if (tokens === null || tokens.length === 0) return null;
  const program = path.posix.basename(tokens[0]);
  const args = tokens.slice(1);
  if (program === 'tar') return parseTarArgs(args);
  if (program === 'unzip') return parseUnzipArgs(args);
  return null;
}

/**
 * 解析 `tar -tvf` 的清点输出，累计展开字节数与条目数。
 * 行样例（GNU/busybox 同形）：`-rw-r--r-- root/root  123 2026-12-03 10:00 a/b.txt`。
 * @returns {{bytes:number, entries:number}|null} 任何一行"看着像条目却读不出尺寸"即整体判读不懂。
 */
function parseTarListing(stdout) {
  const bytes = { total: 0 };
  let entries = 0;
  for (const rawLine of String(stdout ?? '').split('\n')) {
    const line = rawLine.trim();
    if (line === '') continue;
    if (!/^[dlbcps-][rwxsStT-]{9}/.test(line)) continue; // tar 的告警行（如 removing leading '/'）：噪声
    const tokens = line.split(/\s+/);
    if (tokens.length < 4) return null;
    /* 尺寸列：先按两种主流形态（owner/group 合并或分开）找"纯数字且后跟日期样式"的列。 */
    let size = null;
    for (let index = 2; index < tokens.length - 1; index += 1) {
      if (/^\d+$/.test(tokens[index]) && /^\d{4}-\d{2}-\d{2}/.test(tokens[index + 1] ?? '')) {
        size = Number(tokens[index]);
        break;
      }
    }
    if (size === null && /^\d+$/.test(tokens[2] ?? '')) size = Number(tokens[2]);
    if (size === null) return null; // 像条目却读不出尺寸：不猜（猜小了就是漏拦）
    bytes.total += size;
    entries += 1;
  }
  if (entries === 0) return null; // 一条都没读出来：多半是格式不认，fail-open
  return { bytes: bytes.total, entries };
}

/**
 * 解析 `unzip -l` 的清点输出。末尾摘要行样例：`  536870912          3 files`。
 * @returns {{bytes:number, entries:number}|null}
 */
function parseUnzipListing(stdout) {
  const text = String(stdout ?? '');
  const match = /(\d[\d,]*)\s+(\d+)\s+files?/i.exec(text);
  if (match === null) return null;
  const bytes = Number(match[1].replace(/,/g, ''));
  const entries = Number(match[2]);
  if (!Number.isFinite(bytes) || !Number.isFinite(entries) || entries <= 0) return null;
  return { bytes, entries };
}

/** 正整数 env 读取：缺失/非法一律回退默认值（闸门参数不合法不等于关门）。 */
function envPositiveInt(env, name, fallback) {
  const raw = String(env[name] ?? '').trim();
  if (raw === '') return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** 目标目录的宿主侧可用空间（hostfs 授权根内 guest 路径 == 宿主路径）；目录尚不存在则向上找最近存在的祖先。 */
function availableBytes(dir) {
  let current = dir;
  for (let hops = 0; hops < 64; hops += 1) {
    try {
      const stats = fs.statfsSync(current);
      return { available: stats.bavail * stats.bsize, checkedPath: current };
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
  return null;
}

/**
 * 解包闸门主入口。
 * @param {{argv:string[], cwd?:string}} spec 上游 subprocess spec（与 createUmlHandle 同源）
 * @param {{profile?:string, authorizedRoot?:string, exec:(cmd:string)=>Promise<{stdout:string, code:number}>}} session
 * @param {object} env 环境变量（默认 process.env；显式传入便于单测）
 * @returns {Promise<{code:number, diagnostic:string}|null>} null=放行；否则按 {code, diagnostic} 结算。
 */
async function runExtractionGate({ spec, session, env = process.env }) {
  const mode = String(env.DSHM_UML_EXTRACT_GATE ?? '').trim().toLowerCase();
  if (['off', '0', 'false', 'no'].includes(mode)) return null;
  const argv = Array.isArray(spec?.argv) ? spec.argv : [];
  const rest = argv.slice(1);
  /* 只认 `-c/-lc ...` 命令串形态（与 buildInlineScript 的判据一致）。 */
  if (rest.length < 2 || !/^-[-a-z]*c[-a-z]*$/.test(String(rest[0]))) return null;
  const cwd = typeof spec.cwd === 'string' && spec.cwd.length > 0 ? spec.cwd : '/';
  const parsed = parseExtraction(rest[1], cwd);
  if (parsed === null) return null;
  /* 只在 hostfs 会话 + 目标落在授权根内时介入（见文件头"刻意收窄的边界"）。 */
  if (!session || session.profile !== 'hostfs'
    || typeof session.authorizedRoot !== 'string' || session.authorizedRoot.length === 0) return null;
  const targetDir = resolveGuestPath(cwd, parsed.targetDir);
  if (!withinRoot(targetDir, session.authorizedRoot)) return null;
  try {
    const maxBytes = envPositiveInt(env, 'DSHM_UML_EXTRACT_MAX_BYTES', DEFAULT_MAX_BYTES);
    const maxEntries = envPositiveInt(env, 'DSHM_UML_EXTRACT_MAX_ENTRIES', DEFAULT_MAX_ENTRIES);
    const listTimeoutMs = envPositiveInt(env, 'DSHM_UML_EXTRACT_LIST_TIMEOUT_MS', DEFAULT_LIST_TIMEOUT_MS);
    /* 清点命令也走会话的串行队列（console 无多路复用）；归档路径按命令工作目录归一。 */
    const archive = resolveGuestPath(cwd, parsed.archive);
    const listCmd = parsed.kind === 'tar'
      ? `tar -tv${parsed.compression}f ${quote(archive)}`
      : `unzip -l ${quote(archive)}`;
    let listResult = null;
    let timedOut = false;
    try {
      listResult = await Promise.race([
        Promise.resolve(session.exec(listCmd)).catch((error) => ({ __gateExecError: error })),
        new Promise((resolve) => {
          const timer = setTimeout(() => { timedOut = true; resolve(null); }, listTimeoutMs);
          timer.unref?.();
        }),
      ]);
    } catch {
      return null; // 会话级故障：放行，让真命令暴露真实错误
    }
    if (listResult !== null && listResult.__gateExecError !== undefined) {
      /* 清点命令本身失败（归档不存在/格式不认/会话异常）⇒ fail-open：
         真命令会自己报同样的错，闸门不抢答、更不替用户猜。 */
      return null;
    }
    if (timedOut) {
      /* 超时只拒绝不够：清点命令还在 guest 的串行队列里占着，会话会卡死。取消本次会话。 */
      if (typeof session.cancel === 'function') {
        try { session.cancel(); } catch (_) { /* 取消失败不掩盖拒绝原因 */ }
      }
      return {
        code: GATE_REJECT_CODE,
        diagnostic: `dshm: 解包闸门拦截（命令未执行）：清点归档 ${parsed.archive} 超过 ${listTimeoutMs} ms 未完成，`
          + `按 fail-closed 策略拒绝执行（清点都完不成的归档规模不可控）。\n`
          + `如确认要继续：调大 DSHM_UML_EXTRACT_LIST_TIMEOUT_MS 后重试，`
          + `或设置 DSHM_UML_EXTRACT_GATE=off 关闭本次闸门。`,
      };
    }
    if (listResult === null || typeof listResult.code !== 'number' || listResult.code !== 0) return null;
    const estimate = parsed.kind === 'tar'
      ? parseTarListing(listResult.stdout)
      : parseUnzipListing(listResult.stdout);
    if (estimate === null) return null; // 清点输出读不懂：fail-open
    const reasons = [];
    if (estimate.bytes > maxBytes) {
      reasons.push(`预估展开 ${estimate.bytes} 字节超出上限（DSHM_UML_EXTRACT_MAX_BYTES=${maxBytes}）`);
    }
    if (estimate.entries > maxEntries) {
      reasons.push(`预估 ${estimate.entries} 个条目超出上限（DSHM_UML_EXTRACT_MAX_ENTRIES=${maxEntries}）`);
    }
    const space = availableBytes(targetDir);
    if (space !== null && estimate.bytes > space.available) {
      reasons.push(`预估展开 ${estimate.bytes} 字节超过目标可用空间 ${space.available} 字节（${space.checkedPath}）`);
    }
    if (reasons.length === 0) return null;
    return {
      code: GATE_REJECT_CODE,
      diagnostic: `dshm: 解包闸门拦截（命令未执行）：${reasons.join('；')}。\n`
        + `如确认要继续：调大对应环境变量后重试，或设置 DSHM_UML_EXTRACT_GATE=off 关闭本次闸门。`,
    };
  } catch {
    /* 闸门自身异常一律放行：防护设施不能成为新的故障面。 */
    return null;
  }
}

module.exports = {
  parseExtraction,
  parseTarListing,
  parseUnzipListing,
  runExtractionGate,
  GATE_REJECT_CODE,
};
