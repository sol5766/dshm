#!/usr/bin/env node
/**
 * `hostkit` CLI.
 *
 * Why this module exists: hostkit is a PC-side service a human runs. The CLI is therefore the whole
 * user interface, and its job is to make the security posture *legible*: `pair` prints the window and
 * its expiry, `devices` and `audit` show who was let in, `revoke` shows what was torn down, and `status`
 * shows whether the dsh Host is actually reachable on loopback. A bridge service that hides those facts
 * would be worse than no bridge service.
 *
 * Commands: start | pair | devices | revoke | audit | status | discover | help
 * Exit codes: 0 success, 1 usage/validation error, 2 runtime failure.
 */

import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, assertLoopbackHost, loadConfig } from '../src/config.mjs';
import { platform } from '../src/platform/index.mjs';
import { WhitelistStore } from '../src/core/whitelist.mjs';
import { AuditLog } from '../src/core/audit.mjs';
import { PairingService } from '../src/core/pairing.mjs';
import { HostkitServer, createLogger } from '../src/server.mjs';
import { listenForHosts } from '../src/discovery.mjs';
import { encode, renderAscii, renderBlocks } from '../src/qr.mjs';
import {
  SshForward, SshHostStore, ensureRemoteDsh, parseTarget, pickPreferred, scanHostKeys,
} from '../src/core/ssh.mjs';
import {
  buildConnectionReport, formatConnectionLine, measurePortRtt, readConnectionState, writeConnectionState,
} from '../src/core/metrics.mjs';
import { compactHistory, formatStats } from '../src/core/history.mjs';
import { buildDoctorReport, formatDoctorReport } from '../src/core/doctor.mjs';
import os from 'node:os';
import fs from 'node:fs';

const EXIT = { OK: 0, USAGE: 1, RUNTIME: 2 };

const USAGE = `hostkit — optional PC-side bridge for the DeepSeek Harness HarmonyOS client

Usage:
  hostkit start   [--pair] [options]     run discovery + pairing endpoint + tunnel endpoint
  hostkit pair    [options]              open a 120 s pairing window and print the dshkit:// URI + QR
  hostkit devices [--json]               list paired devices
  hostkit revoke  <deviceId> [...]       revoke one or more devices (closes their live sessions)
  hostkit audit   [--tail N] [--json]    print the audit log
  hostkit status  [--json]               print hostkit/Host status
  hostkit discover [--wait SECONDS]      listen for LAN announces and print found hosts
  hostkit ssh scan  <user@host[:port]>   print the far side's host key fingerprint (read-only)
  hostkit ssh trust <user@host[:port]>   pin that fingerprint (TOFU) and write ssh_known_hosts
  hostkit ssh forget <user@host[:port]>  remove the pin
  hostkit ssh list [--json]              list pinned hosts
  hostkit doctor [--json]                why the phone cannot reach this PC right now
  hostkit history compact <in.json> [--out <file>] [--max-field-bytes N] [--json]
                                         summarise large tool fields in a snapshot/page payload
  hostkit ssh start <user@host[:port]> [--remote-port 3111] [--local-port 0]
                                       [--identity <file>] [--mode managed|connect]
                                       [--dsh-cmd "<cmd>"]
                                         open a loopback-only forward and keep it alive

Options:
  --port <n>                hostkit listener port (default ${DEFAULTS.port})
  --bind <addr>             listener bind address (default ${DEFAULTS.bindHost})
  --discovery-port <n>      UDP discovery port (default ${DEFAULTS.discoveryPort})
  --dsh-port <n>            loopback port of the dsh Host (default ${DEFAULTS.dshPort})
  --dsh-cmd "<cmd>"         command that starts the dsh Host, supervised by hostkit
  --name <text>             advertised host name
  --advertise-host <host>   publish a DNS name or IPv6 address; requires --cert and --key
  --cert <pem> --key <pem>  serve wss:// on the listener (TLS is an *additional* layer)
  --tls-selfsigned          mint a self-signed TLS pair with openssl when available
  --state-dir <dir>         state directory (default ${platform.stateDir()})
  --no-discovery            do not announce/listen on UDP
  --no-audit                do not append to the audit log
  --pair-window <seconds>   pairing window length (default ${DEFAULTS.pairingWindowMs / 1000})
  --wait <seconds>          listen duration for 'discover' (default 5)
  --log-level <level>       silent|error|warn|info|debug
  --json                    machine-readable output
  -h, --help                this text

The tunnel exit is always 127.0.0.1:<dsh-port>; hostkit refuses to start otherwise.
`;

/**
 * @param {string[]} argv
 * @returns {Promise<number>} exit code
 */
export async function main(argv = process.argv.slice(2)) {
  const first = loadConfig({ argv });
  const options = {
    json: first.config.json === true,
    waitMs: typeof first.config.waitSeconds === 'number' ? first.config.waitSeconds * 1000 : 5000,
  };
  if (first.errors.length > 0) {
    for (const error of first.errors) process.stderr.write(`hostkit: ${error}\n`);
    return EXIT.USAGE;
  }
  const command = first.command;
  if (first.config.help === true || command === undefined || command === 'help') {
    process.stdout.write(USAGE);
    return command === undefined && first.config.help !== true ? EXIT.USAGE : EXIT.OK;
  }

  // Re-resolve so command-specific defaults (no Host supervision while pairing, no wait-seconds leak)
  // are part of one config object instead of scattered mutations.
  const overrides = {};
  if (command === 'pair') {
    // Pairing must never spawn a Host: `hostkit pair` is meant to run next to an already-running Host,
    // and hostkit is optional by design.
    overrides.dshCmd = '';
  }
  const { config, warnings } = loadConfig({ argv, overrides });
  for (const warning of warnings) process.stderr.write(`hostkit: warning: ${warning}\n`);

  try {
    assertLoopbackHost(config.dshHost);
    switch (command) {
      case 'start':
        return await commandStart(config, first.config.pair === true);
      case 'pair':
        return await commandPair(config, options);
      case 'devices':
        return commandDevices(config, options);
      case 'revoke':
        return commandRevoke(config, first.positionals);
      case 'audit':
        return commandAudit(config, options);
      case 'status':
        return await commandStatus(config, options);
      case 'discover':
        return await commandDiscover(config, options);
      case 'ssh':
        return await commandSsh(config, first);
      case 'history':
        return commandHistory(config, first);
      case 'doctor':
        return await commandDoctor(config, options);
      default:
        process.stderr.write(`hostkit: unknown command ${JSON.stringify(command)}\n\n${USAGE}`);
        return EXIT.USAGE;
    }
  } catch (error) {
    process.stderr.write(`hostkit: ${error.message}\n`);
    return EXIT.RUNTIME;
  }
}

/** @param {object} config @param {boolean} openPair @returns {Promise<number>} */
async function commandStart(config, openPair) {
  const logger = createLogger(config.logLevel);
  const server = new HostkitServer(config, { logger });
  const info = await server.start();
  logger.info(`hostkit ${info.tls ? 'wss' : 'ws'} listener on ${config.bindHost}:${info.port}`);
  logger.info(`advertise to the phone as ${server.advertiseHost()}:${info.port}${info.tls ? ' (TLS)' : ''}`);
  logger.info(`tunnel exit → http://${config.dshHost}:${config.dshPort} (loopback only)`);
  logger.info(`state dir: ${config.stateDir}`);

  /* 记录一次可核对的 LAN 连接事实：dsh 通就有 RTT，不通就 null（不写 0）。 */
  const dshUp = await probePort(config.dshHost, config.dshPort);
  const rtt = dshUp ? await measurePortRtt({ port: config.dshPort }) : { rttMs: null, samples: 0, reason: 'dsh Host not reachable' };
  const lanReport = buildConnectionReport({
    path: 'lan',
    startedAt: Date.now(),
    connectedAt: dshUp ? Date.now() : null,
    rtt,
    note: `listener=${config.bindHost}:${info.port} exit=127.0.0.1:${config.dshPort}`,
  });
  writeConnectionState(config.stateDir, lanReport);
  logger.info(formatConnectionLine(lanReport));

  /* 只记「有没有捕获到 token」，URL 去掉 query 再落盘：doctor 需要事实，不需要秘密。 */
  const announcement = server.supervisor?.status()?.announcement ?? null;
  if (announcement !== null && typeof announcement.url === 'string') {
    try {
      const parsed = new URL(announcement.url);
      const hasToken = (parsed.searchParams.get('token') ?? '').length > 0;
      parsed.search = '';
      fs.writeFileSync(
        path.join(config.stateDir, 'dsh-announcement.json'),
        JSON.stringify({ url: parsed.toString(), hasToken, capturedAt: new Date().toISOString() }, null, 2),
        { mode: 0o600 },
      );
      if (hasToken) logger.info('captured the dsh startup URL (token present); phone can be handed it once');
    } catch {
      /* 解析失败就不写，doctor 会显示"没有捕获" */
    }
  }

  if (openPair) {
    printPairing(server.openPairingWindow(await pairExtras(config, server, logger)), config, logger);
  } else {
    logger.info('connect a phone with: restart hostkit start --pair (keep this listener running)');
  }

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`received ${signal}; shutting down (closing sessions, stopping the supervised Host)`);
    try {
      await server.stop();
    } catch (error) {
      logger.error(`shutdown error: ${error.message}`);
    }
    process.exit(EXIT.OK);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  // Keep the process alive while the listener is up.
  await new Promise(() => {});
  return EXIT.OK;
}

/** @param {object} config @param {{json: boolean}} options @returns {Promise<number>} */
async function commandPair(config, options) {
  const logger = createLogger(config.logLevel);
  const server = new HostkitServer(config, { logger });
  const info = await server.start();
  const window = server.openPairingWindow(await pairExtras(config, server, logger));
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ ...window, port: info.port, tls: info.tls, stateDir: config.stateDir })}\n`);
  } else {
    printPairing(window, config, logger);
  }
  const paired = await waitForPairing(server, Math.max(0, window.expiresAt - Date.now()));
  await server.stop();
  if (!paired) {
    process.stderr.write('hostkit: pairing window closed without a device\n');
    return EXIT.RUNTIME;
  }
  return EXIT.OK;
}

/**
 * Wait for `POST /pair` to land, or for the window to expire.
 * @param {HostkitServer} server @param {number} timeoutMs @returns {Promise<boolean>}
 */
function waitForPairing(server, timeoutMs) {
  return new Promise((resolve) => {
    const before = server.whitelist.list().length;
    const deadline = Date.now() + timeoutMs;
    const timer = setInterval(() => {
      const devices = server.whitelist.list();
      if (devices.length > before) {
        clearInterval(timer);
        process.stdout.write(`\npaired: ${devices[0].deviceName} (${devices[0].deviceId})\n`);
        resolve(true);
        return;
      }
      if (Date.now() >= deadline) {
        clearInterval(timer);
        resolve(false);
      }
    }, 250);
  });
}

/** @param {object} window @param {object} config @param {object} logger @returns {void} */
/**
 * 配对窗口的可选字段：默认**不带** dsh token；`--with-dsh-token` 才带，并且明确告知泄露面。
 *
 * 为什么默认不带：token 一旦进了 URI，就同时进了终端回滚区、剪贴板和二维码截图。
 * 默认值选"安全"，把它变成一次显式决定，是这里唯一负责任的做法。
 */
export async function pairExtras(config, server, logger) {
  if (config.withDshToken !== true) return {};
  const supervisor = server.supervisor;
  if (supervisor?.status().supervised && supervisor.status().announcement === null) {
    await new Promise((resolve) => {
      const done = () => { clearTimeout(timer); supervisor.off('announcement', done); resolve(); };
      const timer = setTimeout(done, 10000);
      supervisor.once('announcement', done);
    });
  }
  const announcement = supervisor?.status()?.announcement ?? null;
  if (announcement === null || typeof announcement.url !== 'string') {
    logger.warn('--with-dsh-token: 还没有捕获到 dsh 启动 URL；URI 里不会带 token');
    return {};
  }
  try {
    const parsed = new URL(announcement.url);
    const token = parsed.searchParams.get('token') ?? '';
    if (token === '') return {};
    parsed.search = '';
    logger.warn('--with-dsh-token: 配对 URI 将包含一次性 dsh token（终端回滚区与二维码可见）');
    return { dshUrl: parsed.toString(), dshToken: token };
  } catch {
    return {};
  }
}

function printPairing(window, config, logger) {
  const seconds = Math.max(0, Math.round((window.expiresAt - Date.now()) / 1000));
  process.stdout.write('\n');
  try {
    process.stdout.write(renderBlocks(encode(window.uri).modules));
  } catch (error) {
    logger.warn(`qr: ${error.message}; falling back to the ASCII renderer`);
    try {
      process.stdout.write(renderAscii(encode(window.uri).modules));
    } catch (fallbackError) {
      logger.warn(`qr: ASCII fallback unavailable too (${fallbackError.message}); use the URI below`);
    }
  }
  process.stdout.write(`manual code: ${window.manualCode}\n`);
  process.stdout.write(`expires in : ${seconds}s (${new Date(window.expiresAt).toISOString()})\n`);
  process.stdout.write(`state dir  : ${config.stateDir}\n\n`);
  process.stdout.write(`${window.uri}\n\n`);
  if (PairingService.uriCarriesDshToken(window.uri)) {
    process.stdout.write('⚠ 该 URI 含一次性 dsh token：不要截图外发；配对本机后 token 仍会在 Host 重启时失效。\n');
  }
  process.stdout.write('Scan the QR (or paste the URI) into the DSH HarmonyOS client → device pairing.\n');
  process.stdout.write('The window accepts exactly one device and burns itself on success.\n');
}

/** @param {object} config @param {{json: boolean}} options @returns {number} */
function commandDevices(config, options) {
  const devices = new WhitelistStore(config.devicesPath).load().list();
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ devices }, null, 2)}\n`);
    return EXIT.OK;
  }
  if (devices.length === 0) {
    process.stdout.write(`no paired devices (state dir ${config.stateDir})\n`);
    return EXIT.OK;
  }
  process.stdout.write(`${'deviceId'.padEnd(20)} ${'name'.padEnd(20)} ${'pairedAt'.padEnd(26)} ${'lastSeen'.padEnd(26)} status\n`);
  for (const device of devices) {
    process.stdout.write(
      `${device.deviceId.padEnd(20)} ${String(device.deviceName).padEnd(20)} ${String(device.pairedAt).padEnd(26)} ` +
        `${String(device.lastSeenAt ?? '-').padEnd(26)} ${device.revokedAt === undefined ? 'active' : `revoked ${device.revokedAt}`}\n`,
    );
  }
  return EXIT.OK;
}

/** @param {object} config @param {string[]} positionals @returns {number} */
function commandRevoke(config, positionals) {
  if (positionals.length === 0) {
    process.stderr.write('hostkit: revoke requires at least one <deviceId>\n');
    return EXIT.USAGE;
  }
  const whitelist = new WhitelistStore(config.devicesPath).load();
  const audit = new AuditLog(config.auditPath, { disabled: config.audit === false });
  let failures = 0;
  for (const deviceId of positionals) {
    const record = whitelist.revoke(deviceId);
    if (record === undefined) {
      process.stderr.write(`hostkit: no such device ${deviceId}\n`);
      failures += 1;
      continue;
    }
    audit.append('device.revoke', { deviceId, sessionsClosed: 0, source: 'cli' });
    process.stdout.write(
      `revoked ${deviceId} (${record.deviceName}); a running \`hostkit start\` refuses its next handshake. ` +
        'To close its live sessions immediately, revoke through the running server (`GET /state` shows them).\n',
    );
  }
  return failures === 0 ? EXIT.OK : EXIT.RUNTIME;
}

/** @param {object} config @param {{json: boolean}} options @returns {number} */
function commandAudit(config, options) {
  const audit = new AuditLog(config.auditPath, { disabled: false });
  const tail = Number.isFinite(config.tail) ? config.tail : 50;
  const { records, skipped } = audit.read({ tail });
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ records, skipped }, null, 2)}\n`);
    return EXIT.OK;
  }
  if (skipped > 0) process.stderr.write(`hostkit: warning: ${skipped} unparseable audit line(s) skipped\n`);
  for (const record of records) {
    const { at, event, ...rest } = record;
    process.stdout.write(`${at}  ${String(event).padEnd(20)} ${JSON.stringify(rest)}\n`);
  }
  if (records.length === 0) process.stdout.write(`no audit records in ${config.auditPath}\n`);
  return EXIT.OK;
}

/** @param {object} config @param {{json: boolean}} options @returns {Promise<number>} */
async function commandStatus(config, options) {
  const whitelist = new WhitelistStore(config.devicesPath).load();
  const audit = new AuditLog(config.auditPath, { disabled: false });
  const devices = whitelist.list();
  const hostUp = await probePort(config.dshHost, config.dshPort);
  const listenerUp = await probePort('127.0.0.1', config.port);
  const report = {
    stateDir: config.stateDir,
    configPath: config.configPath,
    bindHost: config.bindHost,
    port: config.port,
    discoveryPort: config.discoveryPort,
    dsh: { host: config.dshHost, port: config.dshPort, reachable: hostUp, cmd: config.dshCmd === '' ? null : config.dshCmd },
    listener: { port: config.port, running: listenerUp },
    devices: {
      total: devices.length,
      active: devices.filter((device) => device.revokedAt === undefined).length,
      revoked: devices.filter((device) => device.revokedAt !== undefined).length,
    },
    audit: { records: audit.count() },
    platform: platform.name,
    connection: readConnectionState(config.stateDir),
  };
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return EXIT.OK;
  }
  process.stdout.write('hostkit status\n');
  process.stdout.write(`  state dir           : ${report.stateDir}\n`);
  process.stdout.write(`  hostkit listener    : ${report.bindHost}:${report.port}${report.listener.running ? ' (answering on 127.0.0.1)' : ' (not running)'}\n`);
  process.stdout.write(`  discovery (UDP)     : ${report.discoveryPort}\n`);
  process.stdout.write(`  dsh Host (loopback) : ${report.dsh.host}:${report.dsh.port}${hostUp ? ' (reachable)' : ' (NOT reachable)'}\n`);
  process.stdout.write(`  last connection     : ${formatConnectionLine(report.connection)}\n`);
  process.stdout.write(`  supervised Host cmd : ${report.dsh.cmd ?? 'none (hostkit was not told to spawn one)'}\n`);
  process.stdout.write(`  devices             : ${report.devices.active} active / ${report.devices.revoked} revoked\n`);
  process.stdout.write(`  audit records       : ${report.audit.records}\n`);
  process.stdout.write(`  platform            : ${report.platform}\n`);
  if (!hostUp) {
    process.stdout.write(
      '\n  note: hostkit is optional. L0 (same-machine loopback) needs no hostkit at all. To let hostkit\n' +
        `        supervise a Host: hostkit start --dsh-port ${config.dshPort} --dsh-cmd "dsh web --no-open --host 127.0.0.1 --port ${config.dshPort}"\n`,
    );
  }
  return EXIT.OK;
}

/**
 * @param {string} host @param {number} port @returns {Promise<boolean>}
 */
function probePort(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(1200, () => done(false));
  });
}

/** @param {object} config @param {{json: boolean, waitMs: number}} options @returns {Promise<number>} */
async function commandDiscover(config, options) {
  const seconds = Math.max(1, Math.round(options.waitMs / 1000));
  process.stdout.write(`listening for hostkit announces on UDP ${config.discoveryPort} for ${seconds}s...\n`);
  const hosts = await listenForHosts({ discoveryPort: config.discoveryPort, durationMs: options.waitMs });
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ hosts }, null, 2)}\n`);
    return EXIT.OK;
  }
  if (hosts.length === 0) {
    process.stdout.write('no hosts found (same LAN? firewall? --discovery-port mismatch?)\n');
    return EXIT.OK;
  }
  for (const entry of hosts) {
    const { announce, address } = entry;
    process.stdout.write(
      `${announce.name}  ${address}:${announce.port}  tls=${announce.tls ? 'yes' : 'no'}  ` +
        `pairing=${announce.pairing ? 'open' : 'closed'}  instance=${announce.instanceId}\n`,
    );
  }
  return EXIT.OK;
}

/** True when this file is the process entry point (`node bin/hostkit.mjs …`), not an import. */
/**
 * `hostkit ssh ...` — access a Host on a machine where we may only assume sshd + `dsh`.
 *
 * The command is deliberately split into `scan` / `trust` / `start`, because a single "just connect"
 * command would have to auto-trust on first contact, which defeats the point of pinning. `scan` is
 * read-only, `trust` is the explicit decision, `start` refuses to run for an unpinned host.
 *
 * @param {object} config
 * @param {{positionals: string[], flags: Record<string, unknown>}} parsed
 */
export async function commandSsh(config, parsed) {
  const [sub, target] = parsed.positionals;
  const storeFile = path.join(config.stateDir, 'ssh-hosts.json');
  const knownHostsFile = path.join(config.stateDir, 'ssh_known_hosts');
  const store = new SshHostStore(storeFile);
  /* 旗标已由 loadConfig 映射进 config（kebab → camel），这里只做别名。 */
  const FLAG_KEYS = {
    'remote-port': 'remotePort',
    'local-port': 'localPort',
    identity: 'identity',
    mode: 'mode',
    'dsh-cmd': 'dshCmd',
  };
  const readFlag = (name) => {
    const key = FLAG_KEYS[name] ?? name;
    const value = config[key];
    return typeof value === 'string' || typeof value === 'number' ? value : undefined;
  };

  const requireTarget = () => {
    if (!target) throw new Error('usage: hostkit ssh <scan|trust|forget|start> <user@host[:port]>');
    return parseTarget(target).target;
  };

  const writeKnownHosts = () => {
    const lines = Object.keys(store.entries).map((key) => store.knownHostsLine(key));
    fs.mkdirSync(path.dirname(knownHostsFile), { recursive: true });
    fs.writeFileSync(knownHostsFile, lines.join('\n') + (lines.length ? '\n' : ''), { mode: 0o600 });
    return knownHostsFile;
  };

  if (sub === 'scan') {
    const t = requireTarget();
    const keys = await scanHostKeys({ target: t });
    const preferred = pickPreferred(keys);
    if (config.json === true) {
      process.stdout.write(JSON.stringify({ target: t, keys }) + '\n');
    } else {
      process.stdout.write(`${t}\n`);
      for (const k of keys) process.stdout.write(`  ${k.algo}  ${k.fingerprint}${k === preferred ? '   <- would pin' : ''}\n`);
      process.stdout.write('verify this on the remote machine (`ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub`), then: '
        + `hostkit ssh trust ${t}\n`);
    }
    return EXIT.OK;
  }

  if (sub === 'trust') {
    const t = requireTarget();
    const keys = await scanHostKeys({ target: t });
    const preferred = pickPreferred(keys);
    const entry = store.trust(t, preferred);
    const file = writeKnownHosts();
    if (config.json === true) {
      process.stdout.write(JSON.stringify({ target: t, pinned: entry, knownHosts: file }) + '\n');
    } else {
      process.stdout.write(`pinned ${t}  ${entry.algo} ${entry.fingerprint}\n`);
      process.stdout.write(`known_hosts: ${file}\n`);
    }
    return EXIT.OK;
  }

  if (sub === 'forget') {
    const t = requireTarget();
    const had = store.forget(t);
    writeKnownHosts();
    process.stdout.write(`${had ? 'removed' : 'no pin for'} ${t}\n`);
    return EXIT.OK;
  }

  if (sub === 'list') {
    const entries = Object.entries(store.entries);
    if (config.json === true) {
      process.stdout.write(JSON.stringify(store.entries) + '\n');
    } else if (entries.length === 0) {
      process.stdout.write('no pinned ssh hosts\n');
    } else {
      for (const [key, value] of entries) {
        process.stdout.write(`${key}\t${value.algo}\t${value.fingerprint}\t${value.addedAt}\n`);
      }
    }
    return EXIT.OK;
  }

  if (sub === 'start') {
    const t = requireTarget();
    const remotePort = Number(readFlag('remote-port') ?? config.dshPort);
    if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) {
      throw new Error('--remote-port must be 1..65535');
    }
    const localFlag = readFlag('local-port');
    const localPort = localFlag === undefined ? 0 : Number(localFlag);
    const mode = readFlag('mode') ?? 'managed';
    if (mode !== 'managed' && mode !== 'connect') throw new Error('--mode must be managed or connect');

    // Pin must already exist and match what the host offers *now*; a changed key fails closed.
    const keys = await scanHostKeys({ target: t });
    const preferred = pickPreferred(keys);
    store.assertTrusted(t, preferred.fingerprint);
    writeKnownHosts();

    if (mode === 'managed') {
      const started = await ensureRemoteDsh({
        target: t,
        remotePort,
        dshCmd: readFlag('dsh-cmd'),
        knownHostsFile,
        identityFile: readFlag('identity'),
        log: (m) => process.stderr.write(`hostkit: ${m}\n`),
      });
      if (started.started) process.stderr.write(`hostkit: remote dsh started, log at ${started.log}\n`);
    }

    const forward = new SshForward({
      target: t,
      remotePort,
      localPort,
      knownHostsFile,
      identityFile: readFlag('identity'),
    });
    const startedAt = Date.now();
    const info = await forward.start();
    const connectedAt = Date.now();
    // 实测 RTT：量不出就是 null，绝不写 0（见 metrics.mjs 头注）。
    const rtt = await measurePortRtt({ port: info.localPort });
    const report = buildConnectionReport({
      path: 'ssh',
      startedAt,
      connectedAt,
      rtt,
      fallbackReason: mode === 'connect' ? 'managed-bypassed' : null,
      note: `target=${t} remote=127.0.0.1:${remotePort}`,
    });
    writeConnectionState(config.stateDir, report);
    process.stdout.write(`forward ready: 127.0.0.1:${info.localPort} -> ${t} 127.0.0.1:${remotePort} (pid ${info.pid})\n`);
    process.stdout.write(formatConnectionLine(report) + '\n');
    process.stdout.write(`next: hostkit start --dsh-port ${info.localPort}\n`);
    await new Promise((resolve) => {
      const stop = () => { forward.stop(); resolve(); };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
    return EXIT.OK;
  }

  process.stderr.write(`hostkit: unknown ssh subcommand ${JSON.stringify(sub)}\n`);
  return EXIT.USAGE;
}

/**
 * `hostkit history compact <file>` — apply the same compaction the client would apply to a snapshot.
 *
 * Why a CLI instead of only an in-process hook: the transform's value is a *number* (bytes saved), and
 * the cheapest way to keep that number honest is to be able to run it on a captured payload from a
 * real device without standing up the whole app. It writes nothing unless `--out` is given.
 *
 * @param {object} config
 * @param {{positionals: string[], flags: Record<string, unknown>}} parsed
 */
export function commandHistory(config, parsed) {
  const [sub, file] = parsed.positionals;
  if (sub !== 'compact' || !file) {
    process.stderr.write('usage: hostkit history compact <in.json> [--out <file>] [--max-field-bytes N] [--json]\n');
    return EXIT.USAGE;
  }
  const raw = fs.readFileSync(file, 'utf8');
  const payload = JSON.parse(raw);
  const maxFieldBytes = Number(config.maxFieldBytes ?? 512);
  const { payload: out, stats } = compactHistory(payload, { maxFieldBytes });
  const outFile = typeof config.out === 'string' ? config.out : undefined;
  if (outFile !== undefined) fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  if (config.json === true) {
    process.stdout.write(JSON.stringify({ ...stats, outFile: outFile ?? null }, null, 2) + '\n');
  } else {
    process.stdout.write(formatStats(stats) + '\n');
    if (outFile !== undefined) process.stdout.write(`written: ${outFile}\n`);
    if (!stats.applied) process.stdout.write(`(nothing compacted: ${stats.reason})\n`);
  }
  return EXIT.OK;
}

/**
 * `hostkit doctor` — enumerate the facts that determine whether a phone can reach this PC.
 *
 * Deliberately read-only: it probes, it never starts or restarts anything. The PC-side report showed
 * the failure is usually configuration, not code, so the doctor's value is naming the *one* missing
 * step instead of letting the user guess between firewall, pairing, and LAN binding.
 */
async function commandDoctor(config, options) {
  const lanIps = Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry !== undefined && entry.family === 'IPv4' && entry.internal === false)
    .map((entry) => entry.address);

  const whitelist = new WhitelistStore(config.devicesPath).load();
  const active = whitelist.list().filter((device) => device.revokedAt === undefined).length;

  let tokenKnown;
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(config.stateDir, 'dsh-announcement.json'), 'utf8'));
    tokenKnown = saved.hasToken === true;
  } catch {
    tokenKnown = undefined; // 不知道 ≠ 没有
  }

  const facts = {
    dshReachable: await probePort(config.dshHost, config.dshPort),
    listenerBound: await probePort('127.0.0.1', config.port),
    bindHost: config.bindHost,
    port: config.port,
    lanIps,
    pairedDevices: active,
    pairingOpen: false,
    dshHost: config.dshHost,
    dshPort: config.dshPort,
    tokenKnown,
  };
  const report = buildDoctorReport(facts);
  if (options.json) {
    process.stdout.write(JSON.stringify({ ...report, facts }, null, 2) + '\n');
  } else {
    process.stdout.write(formatDoctorReport(report) + '\n');
  }
  return report.ready ? EXIT.OK : EXIT.RUNTIME;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(entry);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(`hostkit: fatal: ${error?.stack ?? error}\n`);
      process.exitCode = EXIT.RUNTIME;
    },
  );
}
