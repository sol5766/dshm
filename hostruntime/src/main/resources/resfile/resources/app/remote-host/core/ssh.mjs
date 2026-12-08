/**
 * SSH access to a remote Host that has nothing but an SSH server and `dsh` installed.
 *
 * Why this module exists: hostkit's existing path assumes the operator can run *hostkit itself* on
 * the machine that runs `dsh web`. That fails for the most common real-world case — "my other
 * computer has SSH and dsh, but I can't install anything else on it". SSH forwarding closes that gap
 * without weakening the existing posture:
 *
 *   - The forward always binds **loopback only** (`-L 127.0.0.1:...`), so the tunnel exit stays a
 *     loopback literal exactly like the local case. hostkit's red line is unchanged.
 *   - Host identity is **TOFU with an explicit trust step**. `scan` only reports; `trust` is the only
 *     way to write the pin. After that, `ssh` itself enforces it with `StrictHostKeyChecking=yes`
 *     against a private known_hosts file, so a changed host key fails closed before anything is
 *     forwarded.
 *   - Arguments are passed as an argv array, never a shell string. The remote command is a single
 *     argv element (ssh runs it on the far side by design); callers never interpolate user input
 *     into a local shell.
 *   - We only ever kill the child we spawned (`SshForward` owns its pid), matching hostkit's
 *     "never kill a process you did not spawn" rule.
 *
 * Two modes, mirroring the split that makes the remote UX predictable:
 *   `managed`  — hostkit starts (or reuses) `dsh web` on the far side and forwards to it.
 *   `connect`  — the operator already runs `dsh web` there; we only forward to the given port and
 *                never start, stop, or restart anything.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const DEFAULT_SSH_PORT = 22;

/**
 * Parse `user@host`, `user@host:2222`, `host`, `[::1]:22`.
 * @returns {{user: string|null, host: string, port: number, target: string}}
 */
export function parseTarget(input) {
  if (typeof input !== 'string' || input.trim() === '') throw new Error('target is empty');
  let rest = input.trim();
  let user = null;
  const at = rest.lastIndexOf('@');
  if (at >= 0) {
    user = rest.slice(0, at);
    rest = rest.slice(at + 1);
    if (!user) throw new Error('target has an empty user');
  }
  let host = rest;
  let port = DEFAULT_SSH_PORT;
  if (rest.startsWith('[')) {
    const close = rest.indexOf(']');
    if (close < 0) throw new Error('unterminated IPv6 literal');
    host = rest.slice(1, close);
    const tail = rest.slice(close + 1);
    if (tail.startsWith(':')) port = parsePort(tail.slice(1));
  } else {
    const colon = rest.lastIndexOf(':');
    if (colon >= 0 && rest.indexOf(':') === colon) {
      host = rest.slice(0, colon);
      port = parsePort(rest.slice(colon + 1));
    }
  }
  if (!host) throw new Error('target has an empty host');
  const target = `${user ? user + '@' : ''}${host}:${port}`;
  return { user, host, port, target };
}

/** `user@host` without the port: ssh takes the port from -p, and repeating it in the destination
 *  would make ssh treat the whole string as a hostname. */
function destinationOf(parsed) {
  return parsed.user ? `${parsed.user}@${parsed.host}` : parsed.host;
}

function parsePort(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`invalid port: ${value}`);
  return n;
}

/** ssh prints SHA256 fingerprints as `SHA256:<base64-without-padding>`. */
export function fingerprintOfKey(keyBlobB64) {
  const digest = createHash('sha256').update(Buffer.from(keyBlobB64, 'base64')).digest('base64');
  return 'SHA256:' + digest.replace(/=+$/, '');
}

/**
 * Parse `ssh-keyscan` output: `<host> <algo> <base64>`, ignoring comment lines.
 * @returns {Array<{algo: string, key: string, fingerprint: string}>}
 */
export function parseKeyscan(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 3) continue;
    const algo = parts[1];
    const key = parts[2];
    if (!/^(ssh-|ecdsa-|sk-)/.test(algo)) continue;
    out.push({ algo, key, fingerprint: fingerprintOfKey(key) });
  }
  return out;
}

/** Prefer ed25519, then ecdsa, then rsa — stable choice so pins do not flap between runs. */
export function pickPreferred(keys) {
  const order = ['ssh-ed25519', 'ecdsa-sha2-nistp256', 'ssh-rsa'];
  for (const algo of order) {
    const hit = keys.find((k) => k.algo === algo);
    if (hit) return hit;
  }
  return keys[0] ?? null;
}

/**
 * Build the argv for `ssh -N -L`. Pure, so the tests can assert the security-relevant flags without
 * spawning anything.
 */
export function buildForwardArgs({
  target,
  remoteHost = '127.0.0.1',
  remotePort,
  localPort,
  identityFile,
  knownHostsFile,
  compress = true,
  connectTimeoutSec = 10,
  serverAliveInterval = 15,
}) {
  if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) throw new Error('remotePort required');
  if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535) throw new Error('localPort required');
  if (!knownHostsFile) throw new Error('knownHostsFile required (pinning is not optional)');
  if (remoteHost !== '127.0.0.1' && remoteHost !== '::1' && remoteHost !== 'localhost') {
    throw new Error('remoteHost must be loopback: the forward exits the far side, not the LAN');
  }
  const args = [
    '-N',
    '-o', 'ExitOnForwardFailure=yes',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `UserKnownHostsFile=${knownHostsFile}`,
    '-o', `ConnectTimeout=${connectTimeoutSec}`,
    '-o', `ServerAliveInterval=${serverAliveInterval}`,
    '-o', 'ServerAliveCountMax=3',
    '-o', 'BatchMode=no',
    '-L', `127.0.0.1:${localPort}:${remoteHost}:${remotePort}`,
  ];
  if (compress) args.push('-C');
  if (identityFile) args.push('-i', identityFile);
  const parsed = parseTarget(target);
  args.push('-p', String(parsed.port));
  args.push(destinationOf(parsed));
  return args;
}

/** Ask the user's ssh client for the far side's host keys. Read-only: never writes a pin. */
export function scanHostKeys({ target, sshBinary = 'ssh' }) {
  const { host, port } = parseTarget(target);
  return new Promise((resolve, reject) => {
    const child = spawn(sshBinary.replace(/ssh$/, 'ssh-keyscan'), ['-p', String(port), '-T', '10', host], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      const keys = parseKeyscan(out);
      if (keys.length === 0) {
        reject(new Error(`no host key returned by ssh-keyscan (exit ${code}): ${err.trim().split('\n')[0] || 'no output'}`));
        return;
      }
      resolve(keys);
    });
  });
}

/**
 * TOFU pin store. `scan` only reports; only `trust()` writes. A changed key is a hard error until the
 * operator removes the entry, which is what "trust on first use" has to mean to be worth anything.
 */
export class SshHostStore {
  constructor(file) {
    this.file = file;
    this.entries = {};
    this.#load();
  }

  #load() {
    try {
      this.entries = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.entries = {};
    }
  }

  #save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.entries, null, 2));
  }

  get(target) { return this.entries[target] ?? null; }

  /** Throw unless the pin exists and matches. */
  assertTrusted(target, fingerprint) {
    const entry = this.get(target);
    if (!entry) throw new Error(`host ${target} is not trusted yet; run: hostkit ssh trust ${target}`);
    if (entry.fingerprint !== fingerprint) {
      throw new Error(`host key mismatch for ${target}: pinned ${entry.fingerprint}, offered ${fingerprint} `
        + '(possible MITM or a rebuilt host; verify out of band, then `hostkit ssh forget` and re-trust)');
    }
    return entry;
  }

  trust(target, key) {
    const prev = this.get(target);
    if (prev && prev.fingerprint !== key.fingerprint) {
      throw new Error(`refusing to replace an existing pin for ${target}; run \`hostkit ssh forget ${target}\` first`);
    }
    this.entries[target] = {
      algo: key.algo,
      fingerprint: key.fingerprint,
      key: key.key,
      addedAt: new Date().toISOString(),
    };
    this.#save();
    return this.entries[target];
  }

  forget(target) {
    const had = Boolean(this.entries[target]);
    delete this.entries[target];
    this.#save();
    return had;
  }

  /** known_hosts line in the format ssh expects, so the client enforces the pin itself. */
  knownHostsLine(target) {
    const { host, port } = parseTarget(target);
    const entry = this.get(target);
    if (!entry) throw new Error(`host ${target} is not trusted`);
    const name = port === DEFAULT_SSH_PORT ? host : `[${host}]:${port}`;
    return `${name} ${entry.algo} ${entry.key}`;
  }
}

/** Reserve a free loopback port, then hand it to ssh. Small race window, acceptable for a local bind. */
export function pickFreeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

export function waitPortAccepts({ port, host = '127.0.0.1', timeoutMs = 15_000, intervalMs = 150 }) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect({ port, host });
      const done = (ok, err) => {
        socket.removeAllListeners();
        socket.destroy();
        if (ok) resolve(true);
        else if (Date.now() > deadline) reject(err ?? new Error(`port ${host}:${port} did not open in ${timeoutMs}ms`));
        else setTimeout(attempt, intervalMs);
      };
      socket.once('connect', () => done(true));
      socket.once('error', (e) => done(false, e));
      socket.setTimeout(1000, () => done(false, new Error('timeout')));
    };
    attempt();
  });
}

/**
 * A running `ssh -N -L` child. Owns exactly one pid; `stop()` signals that pid only.
 */
export class SshForward {
  constructor(options) {
    this.options = options;
    this.child = null;
    this.localPort = options.localPort ?? null;
    this.stderr = '';
  }

  async start({ readyTimeoutMs = 15_000 } = {}) {
    const localPort = this.localPort && this.localPort > 0 ? this.localPort : await pickFreeLoopbackPort();
    this.localPort = localPort;
    const args = buildForwardArgs({ ...this.options, localPort });
    const child = spawn(this.options.sshBinary ?? 'ssh', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    this.child = child;
    child.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-4000); });
    const exited = new Promise((_, reject) => {
      child.once('exit', (code, signal) => {
        reject(new Error(`ssh exited before the forward was ready (code=${code} signal=${signal}): ${this.lastStderrLine()}`));
      });
      child.once('error', reject);
    });
    await Promise.race([waitPortAccepts({ port: localPort, timeoutMs: readyTimeoutMs }), exited]);
    return { localPort, pid: child.pid };
  }

  lastStderrLine() {
    const lines = this.stderr.split(/\r?\n/).filter(Boolean);
    return lines[lines.length - 1] ?? '(no stderr)';
  }

  stop() {
    if (!this.child) return;
    const child = this.child;
    this.child = null;
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 2000);
    timer.unref?.();
  }
}

/**
 * Run one command on the far side. Used for the managed mode only (`dsh` presence check, start).
 * The command is a single argv element; ssh's own remote shell interprets it, which is why callers
 * must never paste untrusted text into it.
 */
export function remoteExec({ target, command, sshBinary = 'ssh', knownHostsFile, identityFile, timeoutMs = 20_000 }) {
  const args = [
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `UserKnownHostsFile=${knownHostsFile}`,
    '-o', 'ConnectTimeout=10',
    '-o', 'BatchMode=yes',
  ];
  if (identityFile) args.push('-i', identityFile);
  const parsed = parseTarget(target);
  args.push('-p', String(parsed.port));
  args.push(destinationOf(parsed));
  args.push(command);
  return new Promise((resolve, reject) => {
    const child = spawn(sshBinary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } ; reject(new Error('remote command timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: out, stderr: err });
    });
  });
}

/* The remote command is one argv element, but ssh hands it to the far side's shell, so refuse the
 * characters that would let a config value break out of `nohup <cmd>`. This is a denylist on purpose:
 * real commands contain spaces, flags and paths, but never these. */
const SHELL_METACHARS = /[;&|`$<>(){}[\]"'\\\n\r]/;

/**
 * Managed mode: make sure `dsh web` is running on the far side and return the port it listens on.
 * Deliberately conservative — if an instance is already listening on the port we reuse it instead of
 * restarting, and we never kill anything we did not start.
 */
export async function ensureRemoteDsh({ target, remotePort, dshCmd, sshBinary, knownHostsFile, identityFile, log = () => {} }) {
  if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) throw new Error('remotePort required');
  const cmd = (dshCmd || `dsh web --host 127.0.0.1 --port ${remotePort} --no-open`).trim();
  if (SHELL_METACHARS.test(cmd)) {
    throw new Error('dshCmd contains shell metacharacters; hostkit refuses to send it to a remote shell');
  }
  const probe = await remoteExec({
    target, sshBinary, knownHostsFile, identityFile,
    command: `(command -v dsh >/dev/null && echo DSH_OK) || echo DSH_MISSING`,
  });
  if (!probe.stdout.includes('DSH_OK')) {
    throw new Error('remote host has no `dsh` on PATH; install it (npm i -g @deepseek-ai/dsh) or use `--mode connect`');
  }
  const listening = await remoteExec({
    target, sshBinary, knownHostsFile, identityFile,
    command: `(command -v ss >/dev/null && ss -ltn 2>/dev/null | grep -q ':${remotePort} ') && echo LISTENING || echo FREE`,
  });
  if (listening.stdout.includes('LISTENING')) {
    log(`remote 127.0.0.1:${remotePort} already listening; reusing it (no restart)`);
    return { started: false, remotePort };
  }
  log(`starting remote dsh: ${cmd}`);
  const started = await remoteExec({
    target, sshBinary, knownHostsFile, identityFile,
    command: `nohup ${cmd} >/tmp/dsh-hostkit.log 2>&1 & echo STARTED $!`,
  });
  if (!started.stdout.includes('STARTED')) {
    throw new Error(`remote start failed: ${started.stderr.trim().split('\n').pop() || 'no output'}`);
  }
  return { started: true, remotePort, log: '/tmp/dsh-hostkit.log' };
}
