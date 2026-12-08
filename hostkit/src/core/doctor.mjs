/**
 * `hostkit doctor` — why can the phone not reach this PC *right now*?
 *
 * Why this module exists: the PC-side report (2026-11-29) showed the real failure mode is not a bug
 * but a *configuration*: dsh listens on `127.0.0.1:3121`, advertises `http://127.0.0.1:3121`, and the
 * product correctly classifies that as `unreachable-host` for a phone. The tempting "fix" — bind dsh
 * to `0.0.0.0` or to the LAN IP — is exactly what dsh refuses, and for good reason (it would expose
 * remote code execution to the network).
 *
 * hostkit's answer is different and must stay different: **dsh keeps listening on loopback; hostkit's
 * own listener is the only thing on the LAN, and the payload inside it is end-to-end sealed.** The
 * doctor's job is to make that distinction visible, and to name the one missing step when the phone
 * still cannot connect (usually: no LAN address, or the pairing window never opened).
 *
 * The report is a pure function of injected facts so it can be tested without a network.
 */

export const SEVERITY = Object.freeze({ OK: 'ok', WARN: 'warn', FAIL: 'fail' });

const LAN_PRIVATE = [
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
];

export function isPrivateIPv4(value) {
  return typeof value === 'string' && LAN_PRIVATE.some((re) => re.test(value));
}

/**
 * @param {object} facts
 * @param {boolean} facts.dshReachable      loopback probe of the dsh Host
 * @param {boolean} facts.listenerBound     hostkit listener answering on 127.0.0.1:<port>
 * @param {string}  facts.bindHost          hostkit bind address (0.0.0.0 is fine *for hostkit*)
 * @param {number}  facts.port
 * @param {string[]} facts.lanIps           non-loopback IPv4 addresses of this machine
 * @param {number}  facts.pairedDevices     active (non-revoked) device count
 * @param {boolean} facts.pairingOpen       pairing window currently open
 * @param {string}  [facts.dshHost]         must stay loopback
 * @param {number}  [facts.dshPort]
 * @param {boolean} [facts.tokenKnown]      hostkit captured the dsh startup URL (so the phone can be handed it)
 */
export function buildDoctorReport(facts) {
  const checks = [];
  const push = (id, severity, title, detail, fix) => checks.push({ id, severity, title, detail, fix });

  /* 1. dsh 必须在回环。这条不是"建议"，是产品安全边界。 */
  const dshHost = facts.dshHost ?? '127.0.0.1';
  if (dshHost !== '127.0.0.1' && dshHost !== '::1' && dshHost !== 'localhost') {
    push('dsh-loopback', SEVERITY.FAIL, 'dsh Host 不在回环地址',
      `当前 dshHost=${dshHost}`,
      '把 dsh 改回 127.0.0.1；对手机暴露由 hostkit 完成，不要把 dsh 绑到 LAN 或 0.0.0.0');
  } else if (!facts.dshReachable) {
    push('dsh-reachable', SEVERITY.FAIL, 'dsh Host 在回环端口上没有响应',
      `127.0.0.1:${facts.dshPort ?? '?'} 连不上`,
      '先启动 Host（例如 dsh web --host 127.0.0.1 --port <port>），或让 hostkit start 托管启动它');
  } else {
    push('dsh-reachable', SEVERITY.OK, 'dsh Host 在回环上可达',
      `127.0.0.1:${facts.dshPort ?? '?'} 已响应`, null);
  }

  /* 2. hostkit 自己的监听：这是手机唯一应该看到的面。 */
  if (facts.listenerBound) {
    push('listener', SEVERITY.OK, 'hostkit 监听已就绪',
      `${facts.bindHost}:${facts.port} (LAN 侧)`, null);
  } else {
    push('listener', SEVERITY.FAIL, 'hostkit 监听没有起来',
      `无法在 ${facts.bindHost}:${facts.port} 提供服务`,
      '运行 hostkit start；若端口被占用，用 --port 换一个');
  }

  /* 3. 没有私有 LAN 地址 ⇒ 手机根本走不到这台机器。 */
  const privates = (facts.lanIps ?? []).filter((ip) => isPrivateIPv4(ip));
  if (privates.length === 0) {
    push('lan-address', SEVERITY.FAIL, '本机没有私有局域网地址',
      `可用地址：${(facts.lanIps ?? []).join(', ') || '无'}`,
      '确认已连上 Wi-Fi/以太网（同网段）；手机与 PC 必须在同一局域网');
  } else {
    push('lan-address', SEVERITY.OK, '本机有局域网地址',
      privates.map((ip) => `${ip}:${facts.port}`).join(', '), null);
  }

  /* 4. 配过设备没有：没配对就等于没有信任关系。 */
  if ((facts.pairedDevices ?? 0) > 0) {
    push('paired', SEVERITY.OK, `已配对设备 ${facts.pairedDevices} 台`, '', null);
  } else if (facts.pairingOpen) {
    push('paired', SEVERITY.WARN, '还没有配对设备，配对窗口已开',
      '请在手机上完成扫码/短码配对', null);
  } else {
    push('paired', SEVERITY.WARN, '还没有配对设备',
      '手机端无法建立信任',
      '运行 hostkit pair 打开配对窗口（120 秒），手机扫码或输入短码');
  }

  /* 5. token：手机端 ConnectPane 需要「地址 + token」，拿不到就只能让用户自己翻 PC 日志。 */
  if (facts.tokenKnown === true) {
    push('token', SEVERITY.OK, '已捕获 Host 启动 URL（含 token）',
      'hostkit 托管启动时从 stdout 解析；只在内存里保留，不落盘', null);
  } else if (facts.tokenKnown === false) {
    push('token', SEVERITY.WARN, '没有捕获到 Host 启动 URL',
      '手机端将无法自动获得 token',
      '让 hostkit 托管启动 dsh（hostkit start 带 --dsh-cmd），或手动把 dsh 启动输出里的 ?token= 粘到手机');
  }

  /* 6. 别把 dsh 直接暴露到 LAN —— 这是最常见的错误修法，明确写出来。 */
  push('no-lan-bind', SEVERITY.OK, 'dsh 不需要、也不应该绑到 LAN',
    '手机流量应经 hostkit 的 E2E 隧道到 127.0.0.1', null);

  const failed = checks.filter((c) => c.severity === SEVERITY.FAIL);
  return {
    ready: failed.length === 0,
    blockedBy: failed.map((c) => c.id),
    checks,
    nextStep: failed.length === 0
      ? (facts.pairedDevices ?? 0) > 0
        ? '手机与 PC 同网段时，直接连接即可'
        : '运行 hostkit pair，然后手机扫码'
      : failed[0].fix,
  };
}

/** One-line-per-check rendering; `fix` lines are what a human should do next. */
export function formatDoctorReport(report) {
  const mark = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL' };
  const lines = [`remote access: ${report.ready ? 'ready' : 'blocked (' + report.blockedBy.join(',') + ')'}`];
  for (const check of report.checks) {
    lines.push(`  [${mark[check.severity]}] ${check.title}${check.detail ? ' — ' + check.detail : ''}`);
    if (check.fix) lines.push(`         fix: ${check.fix}`);
  }
  if (report.nextStep) lines.push(`next: ${report.nextStep}`);
  return lines.join('\n');
}
