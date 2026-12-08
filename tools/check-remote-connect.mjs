#!/usr/bin/env node
/**
 * 门禁：远程控制（B 线）的结构红线。
 *
 * 为什么要有：远程控制这条线只应该动 `hostkit/**`。它与 VM 替换（A 线，DevEco 负责）
 * 并行推进，任何一方跨线改文件都会让另一方的验收失真。这个门禁把三件事变成可判红：
 *
 *   ① **SSH 连接的安全不变量**：严格主机密钥校验、私有 known_hosts、转发只出回环、
 *      不把用户输入拼进本地 shell、TOFU 必须显式 trust；
 *   ② **边界**：`hostkit/**` 不得引用 VM 插件/VM 资产（避免与 A 线耦合）；
 *   ③ **零依赖**：hostkit 的 package.json `dependencies` 必须为空（它靠 Node 内建实现协议，
 *      引入三方依赖会让它在端侧/无网环境里变成新的部署风险）。
 *
 * 用法：`node tools/check-remote-connect.mjs`（退出码 0 = 合规）
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const HOSTKIT = join(ROOT, 'hostkit');

const problems = [];
const ok = [];

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) { problems.push(`缺少文件：${rel}`); return ''; }
  return readFileSync(abs, 'utf8');
}

function mustInclude(rel, needles) {
  const text = read(rel);
  for (const needle of needles) {
    if (!text.includes(needle)) problems.push(`${rel} 缺少「${needle}」`);
  }
}

/* ── A. 文件存在 ──────────────────────────────────────────────── */
for (const rel of ['hostkit/src/core/ssh.mjs', 'hostkit/test/ssh.test.mjs']) {
  if (!existsSync(join(ROOT, rel))) problems.push(`缺少 ${rel}`);
}

/* ── B. SSH 安全不变量（文本级，行为由 hostkit/test/ssh.test.mjs 覆盖） ── */
mustInclude('hostkit/src/core/ssh.mjs', [
  'StrictHostKeyChecking=yes',
  'UserKnownHostsFile=',
  'ExitOnForwardFailure=yes',
  '127.0.0.1:${localPort}:${remoteHost}:${remotePort}',
  'assertTrusted',
  'refusing to replace an existing pin',
  'SHELL_METACHARS',
]);
mustInclude('hostkit/bin/hostkit.mjs', [
  'hostkit ssh scan',
  'hostkit ssh trust',
  'hostkit ssh start',
]);

/* 明确禁止：把命令拼成 shell 字符串再执行 */
const sshSource = read('hostkit/src/core/ssh.mjs');
if (/shell\s*:\s*true/.test(sshSource)) {
  problems.push('hostkit/src/core/ssh.mjs 使用了 shell:true；ssh 参数必须以 argv 数组传递');
}
if (/execSync|exec\(/.test(sshSource)) {
  problems.push('hostkit/src/core/ssh.mjs 使用了 exec/execSync；必须用 spawn 传 argv 数组');
}

/* ── C. 边界：hostkit 不得依赖 VM（A 线） ─────────────────────── */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) walk(abs, out);
    else if (/\.(mjs|js|cjs|json|md)$/.test(name)) out.push(abs);
  }
  return out;
}
const FORBIDDEN = [/dshm-vm-bash/, /resfile\/vm/, /libqemu/, /rootfs_aarch64/, /kernel_aarch64/];
if (existsSync(HOSTKIT)) {
  for (const abs of walk(HOSTKIT)) {
    const text = readFileSync(abs, 'utf8');
    for (const re of FORBIDDEN) {
      if (re.test(text)) problems.push(`hostkit 内的 ${relative(ROOT, abs)} 引用了 VM 资产/插件（${re}），跨线了`);
    }
  }
  ok.push('hostkit 与 VM 资产无引用关系');
}

/* ── C2. 连接可视化：数字只能来自实测 ─────────────────────────── */
const METRICS = 'hostkit/src/core/metrics.mjs';
if (!existsSync(join(ROOT, METRICS))) {
  problems.push(`缺少 ${METRICS}`);
} else {
  mustInclude(METRICS, ['unknown.push', 'verified', 'rttReason', 'no successful sample']);
  const metrics = read(METRICS);
  /* 反例：把"没量到"写成 0，会让人以为连接健康。 */
  for (const bad of [/rttMs\s*\?\?\s*0/, /connectMs\s*\?\?\s*0/, /rttMs\s*\|\|\s*0/]) {
    if (bad.test(metrics)) problems.push(`${METRICS} 出现了「未知即 0」的兜底（${bad}）`);
  }
  mustInclude('hostkit/bin/hostkit.mjs', ['writeConnectionState', 'formatConnectionLine(report.connection)']);
  const indexText2 = read('hostkit/test/index.mjs');
  if (!indexText2.includes("'./metrics.test.mjs'")) {
    problems.push("hostkit/test/index.mjs 未引入 './metrics.test.mjs'");
  }
  ok.push('连接指标只报实测值，未知一律 null + unknown');
}

/* ── C3. 精简历史：正文与审批不可被改写 ───────────────────────── */
const HISTORY = 'hostkit/src/core/history.mjs';
if (!existsSync(join(ROOT, HISTORY))) {
  problems.push(`缺少 ${HISTORY}`);
} else {
  mustInclude(HISTORY, [
    'PROTECTED_TYPES', 'user/message', 'assistant/message', 'system/message',
    'approval/request', 'user-questions/request', 'SUMMARY_KEY', 'savedPct',
  ]);
  mustInclude('hostkit/bin/hostkit.mjs', ['history compact', 'compactHistory']);
  const indexText3 = read('hostkit/test/index.mjs');
  if (!indexText3.includes("'./history.test.mjs'")) {
    problems.push("hostkit/test/index.mjs 未引入 './history.test.mjs'");
  }
  ok.push('精简历史保留正文/审批，只压工具字段');
}

/* ── C4. 软总线分片：载体只负责切/拼，不负责加密，且不允许半帧 ── */
const FRAMING = 'hostkit/src/core/softbus-framing.mjs';
if (!existsSync(join(ROOT, FRAMING))) {
  problems.push(`缺少 ${FRAMING}`);
} else {
  mustInclude(FRAMING, [
    "'DSB1'", 'HEADER_BYTES = 14', 'maxFrameBytes', 'length-mismatch', 'frame-too-large',
    'interleaved-frame', 'carrier only',
  ]);
  const framing = read(FRAMING);
  /* 反例：分片层不得自己做加密（会与 SealedChannel 双加密，且掩盖真实密钥来源）。 */
  if (/createCipheriv|createDecipheriv|aes-256-gcm/i.test(framing)) {
    problems.push(`${FRAMING} 出现了加密逻辑；软总线只作载体，机密性归 SealedChannel`);
  }
  if (!read('hostkit/test/index.mjs').includes("'./softbus-framing.test.mjs'")) {
    problems.push("hostkit/test/index.mjs 未引入 './softbus-framing.test.mjs'");
  }
  ok.push('软总线分片：固定头 14B、半帧不出、无自带加密');
}

/* ── C5. 远程可达性自检：只报事实，不提供"把 dsh 绑 LAN"的修法 ── */
const DOCTOR = 'hostkit/src/core/doctor.mjs';
if (!existsSync(join(ROOT, DOCTOR))) {
  problems.push(`缺少 ${DOCTOR}`);
} else {
  mustInclude(DOCTOR, ['dsh-loopback', 'lan-address', 'no-lan-bind', 'blockedBy', 'nextStep']);
  mustInclude('hostkit/bin/hostkit.mjs', ['commandDoctor', 'formatDoctorReport']);
  if (!read('hostkit/test/index.mjs').includes("'./doctor.test.mjs'")) {
    problems.push("hostkit/test/index.mjs 未引入 './doctor.test.mjs'");
  }
  ok.push('远程可达性自检存在，且明确拒绝"把 dsh 绑到 LAN"的修法');
}

/* ── C6. 配对 URI v2：扫码即连的字段契约 ─────────────────────── */
const PAIRING = 'hostkit/src/core/pairing.mjs';
if (!existsSync(join(ROOT, PAIRING))) {
  problems.push(`缺少 ${PAIRING}`);
} else {
  mustInclude(PAIRING, ['dshToken', 'certFp', 'redactUri', 'uriCarriesDshToken', 'unsupported dshkit URI version']);
  mustInclude('hostkit/src/config.mjs', ["'--with-dsh-token'"]);
  const pairingSrc = read(PAIRING);
  /* 反例：默认就带 token ⇒ 一次 print/截图即泄露。 */
  if (/params\.set\('dshToken'/.test(pairingSrc) && !/payload\.dshToken !== ''/.test(pairingSrc)) {
    problems.push(`${PAIRING} 无条件写入 dshToken；必须由调用方显式开启`);
  }
  ok.push('配对 URI v2 字段齐备，token 默认不带且可脱敏');
}

/* ── D. 零依赖 ───────────────────────────────────────────────── */
const pkgPath = join(HOSTKIT, 'package.json');
if (!existsSync(pkgPath)) {
  problems.push('缺少 hostkit/package.json');
} else {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const deps = Object.keys(pkg.dependencies ?? {});
  if (deps.length > 0) problems.push(`hostkit 出现了运行时依赖：${deps.join(', ')}（必须为零依赖）`);
  else ok.push('hostkit 运行时依赖为 0');
}

/* ── E. 测试入口包含 ssh 套件 ─────────────────────────────────── */
const indexText = read('hostkit/test/index.mjs');
if (!indexText.includes("'./ssh.test.mjs'")) {
  problems.push("hostkit/test/index.mjs 未引入 './ssh.test.mjs'，npm test 不会跑 SSH 用例");
}

console.log('# 远程控制结构门禁（SSH 接入 P0-1）');
if (problems.length === 0) {
  for (const line of ok) console.log('  PASS  ' + line);
  console.log('PASS SSH 安全不变量、零依赖、与 VM 线无耦合。');
  process.exit(0);
}
for (const p of problems) console.error('  FAIL  ' + p);
process.exit(1);
