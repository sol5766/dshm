/**
 * Connection facts, with one rule: **never invent a number**.
 *
 * Why this module exists: the connection card is the only place a user can tell "why is this slow".
 * The failure mode we are designing against is a card that shows `rtt 0 ms` because the measurement
 * failed and the code defaulted to zero — that reads as "perfectly healthy" and sends the user
 * looking in the wrong place. So every field is either *measured* (and carries its source) or `null`
 * with the field listed in `unknown`.
 *
 * What hostkit can honestly report today:
 *   `path`      — `loopback` (same machine), `ssh` (forward to a remote host), `lan` (hostkit's
 *                 tunnel to a loopback Host on this PC). Anything else must be reported as `null`,
 *                 not guessed: a relay path is the caller's knowledge, never inferred here.
 *   `connectMs` — wall time from "asked to connect" to "exit accepts", only when both timestamps exist.
 *   `rttMs`     — TCP-connect round trip to the exit, sampled; `null` when every sample failed.
 *
 * There is deliberately no `fallbackReason` default of `"none"`: `null` means "we did not fall back
 * *and* nothing told us to", which is different from "we tried and succeeded".
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export const PATHS = Object.freeze(['loopback', 'ssh', 'lan']);

export const STATE_FILE = 'connection.json';

/**
 * @param {object} input
 * @param {'loopback'|'ssh'|'lan'|null} input.path
 * @param {number|null} input.startedAt  epoch ms, when the connect attempt began
 * @param {number|null} input.connectedAt epoch ms, when the exit accepted
 * @param {{rttMs: number|null, samples: number, reason?: string}|null} input.rtt
 * @param {string|null} input.fallbackReason
 * @param {string|null} [input.note]
 */
export function buildConnectionReport(input) {
  const unknown = [];
  const pathKind = input.path ?? null;
  if (pathKind === null) {
    unknown.push('path');
  } else if (!PATHS.includes(pathKind)) {
    throw new Error(`unknown connection path: ${pathKind}`);
  }

  let connectMs = null;
  if (Number.isFinite(input.startedAt) && Number.isFinite(input.connectedAt) && input.connectedAt >= input.startedAt) {
    connectMs = Math.round(input.connectedAt - input.startedAt);
  } else {
    unknown.push('connectMs');
  }

  const rtt = input.rtt ?? null;
  let rttMs = null;
  let rttSamples = 0;
  let rttReason = null;
  if (rtt !== null && Number.isFinite(rtt.rttMs)) {
    rttMs = Math.round(rtt.rttMs * 10) / 10;
    rttSamples = rtt.samples ?? 1;
  } else {
    unknown.push('rttMs');
    rttReason = rtt?.reason ?? 'no successful sample';
  }

  return {
    path: pathKind,
    connectMs,
    rttMs,
    rttSamples,
    rttReason,
    fallbackReason: input.fallbackReason ?? null,
    note: input.note ?? null,
    unknown,
    measuredAt: new Date().toISOString(),
    // 只有 path 与 rtt 都拿到实测值，才说这次连接"可核对"；其余情况一律明确标未测。
    verified: pathKind !== null && rttMs !== null,
  };
}

/**
 * TCP-connect latency to `host:port`, median of `samples` successful attempts.
 * Failure is a *result*, not an exception: the caller must still be able to render the card.
 */
export function measurePortRtt({ host = '127.0.0.1', port, samples = 3, timeoutMs = 800 } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve({ rttMs: null, samples: 0, reason: 'invalid port' });
  }
  const one = () => new Promise((resolve) => {
    const started = process.hrtime.bigint();
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs, () => finish(null));
    socket.once('connect', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      finish(ms);
    });
    socket.once('error', () => finish(null));
  });

  return (async () => {
    const values = [];
    for (let i = 0; i < samples; i += 1) {
      const v = await one();
      if (v !== null) values.push(v);
    }
    if (values.length === 0) {
      return { rttMs: null, samples: 0, reason: `no successful sample of ${samples}` };
    }
    values.sort((a, b) => a - b);
    const median = values[Math.floor(values.length / 2)];
    return { rttMs: median, samples: values.length };
  })();
}

/** Persist the last connection facts so `hostkit status` can show them after the CLI exits. */
export function writeConnectionState(stateDir, report) {
  const file = path.join(stateDir, STATE_FILE);
  fs.mkdirSync(stateDir, { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(report, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return file;
}

export function readConnectionState(stateDir) {
  const file = path.join(stateDir, STATE_FILE);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** One line for humans; every absent value is spelled out instead of being omitted. */
export function formatConnectionLine(report) {
  if (report === null) return 'connection: not recorded yet';
  const bits = [
    `path=${report.path ?? 'unknown'}`,
    report.connectMs === null ? 'connect=unknown' : `connect=${report.connectMs}ms`,
    report.rttMs === null
      ? `rtt=unknown (${report.rttReason ?? 'not measured'})`
      : `rtt=${report.rttMs}ms/${report.rttSamples} samples`,
  ];
  if (report.fallbackReason !== null) bits.push(`fallback=${report.fallbackReason}`);
  if (report.unknown.length > 0) bits.push(`unknown=${report.unknown.join(',')}`);
  return 'connection: ' + bits.join(' ');
}
