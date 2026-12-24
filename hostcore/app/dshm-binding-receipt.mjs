import { createHash, randomBytes } from 'node:crypto';
import { constants as flags } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

export const RECEIPT_NAME = '.dshm-storage-binding-v1.json';
export const READ_DISABLE_NAME = '.dshm-home-authority-disabled-v1';
export const RECEIPT_LIMIT = 2048;
const WORKSPACE = ['storages', 'workspace.json'];
const SESSIONS = ['sessions'];
const directoryFlags = flags.O_RDONLY | flags.O_DIRECTORY | flags.O_NOFOLLOW;
const readFlags = flags.O_RDONLY | flags.O_NOFOLLOW | flags.O_NONBLOCK;
const uid = BigInt(process.geteuid());
const digest = data => createHash('sha256').update(data).digest('hex');
const encoding = value => value === 'none' || value === 'zstd';
const id = stat => [stat.dev.toString(), stat.ino.toString(), stat.uid.toString()].join(':');
const revision = stat => [id(stat), stat.mode, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
const bindingKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const equals = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function expectedFacts(value) {
  if (!value || !bindingKey(value.scope) || !bindingKey(value.coreIdentity) ||
      !bindingKey(value.configurationGeneration) ||
      (value.encoding !== undefined && !encoding(value.encoding))) return undefined;
  return {
    scope: value.scope, coreIdentity: value.coreIdentity,
    configurationGeneration: value.configurationGeneration, encoding: value.encoding,
  };
}

async function openBase(base) {
  if (await fs.realpath(base) !== base) throw new Error('noncanonical binding directory');
  const fd = await fs.open(base, directoryFlags);
  try {
    const opened = await fd.stat({ bigint: true });
    const named = await fs.lstat(base, { bigint: true });
    if (!opened.isDirectory() || opened.uid !== uid || !named.isDirectory() || id(opened) !== id(named)) {
      throw new Error('foreign binding directory');
    }
    return { fd, stat: opened };
  } catch (error) {
    await fd.close();
    throw error;
  }
}

async function currentBase(base, owner) {
  const named = await fs.lstat(base, { bigint: true });
  return named.isDirectory() && id(named) === id(owner.stat) && await fs.realpath(base) === base;
}

async function stableMedium(home, base, owner) {
  if (!await currentBase(base, owner) || await fs.realpath(home) !== home) return undefined;
  const rows = await Promise.all([
    fs.lstat(home, { bigint: true }),
    fs.lstat(join(home, WORKSPACE[0]), { bigint: true }),
    fs.lstat(join(home, SESSIONS[0]), { bigint: true }),
    fs.lstat(join(home, ...WORKSPACE), { bigint: true }),
  ]);
  const [root, storage, sessions, unit] = rows;
  if (rows.some(item => item.uid !== uid || item.dev !== owner.stat.dev) ||
      !root.isDirectory() || !storage.isDirectory() || !sessions.isDirectory() ||
      !unit.isFile() || unit.nlink !== 1n || !await currentBase(base, owner)) return undefined;
  return { base: id(owner.stat), home: id(root), storage: id(storage), sessions: id(sessions) };
}

function bound(facts, medium, encodingValue) {
  return {
    version: 1,
    state: 'bound',
    scope: { key: facts.scope, base: medium.base, home: medium.home },
    coreIdentity: facts.coreIdentity,
    configurationGeneration: facts.configurationGeneration,
    workspace: { path: [...WORKSPACE], parent: medium.storage, backend: 'json', layout: 'single', version: 2 },
    sessions: { path: [...SESSIONS], root: medium.sessions, backend: 'jsonl', encoding: encodingValue, version: 4 },
  };
}

function encode(record) {
  return Buffer.from(JSON.stringify({ ...record, sha256: digest(JSON.stringify(record)) }) + '\n', 'utf8');
}

async function currentReceipt(file, base, owner) {
  let named;
  try {
    named = await fs.lstat(file, { bigint: true });
  } catch (error) {
    if (error?.code === 'ENOENT' && await currentBase(base, owner)) {
      return { witness: digest('missing:' + id(owner.stat)) };
    }
    throw error;
  }
  if (!named.isFile() || named.uid !== uid || named.dev !== owner.stat.dev ||
      named.nlink !== 1n || (named.mode & 0o7777n) !== 0o600n ||
      named.size <= 0 || named.size > BigInt(RECEIPT_LIMIT)) throw new Error('invalid receipt file');
  const fd = await fs.open(file, readFlags);
  try {
    const opened = await fd.stat({ bigint: true });
    if (revision(opened) !== revision(named)) throw new Error('receipt rebound during open');
    const bytes = Buffer.alloc(Number(opened.size));
    let consumed = 0;
    while (consumed < bytes.length) {
      const { bytesRead } = await fd.read(bytes, consumed, bytes.length - consumed, consumed);
      if (bytesRead === 0) throw new Error('short receipt');
      consumed += bytesRead;
    }
    const last = await fd.stat({ bigint: true });
    const current = await fs.lstat(file, { bigint: true });
    if (revision(last) !== revision(opened) || revision(current) !== revision(opened) ||
        !await currentBase(base, owner)) throw new Error('receipt changed');
    return { bytes, witness: digest(id(owner.stat) + '|' + revision(opened) + '|' + digest(bytes)) };
  } finally {
    await fd.close();
  }
}

function accepted(record, expected, medium, raw) {
  if (!record || record.state !== 'bound' || !encoding(record.sessions?.encoding) ||
      (expected.encoding !== undefined && record.sessions.encoding !== expected.encoding)) return undefined;
  const canonical = bound(expected, medium, record.sessions.encoding);
  return raw.equals(encode(canonical)) ? canonical : undefined;
}

async function verifiedEncoding(verified, home, expected) {
  if (verified?.eligible !== true || typeof verified.confirm !== 'function') return undefined;
  const found = verified.binding;
  const workspace = found?.workspace;
  const sessions = found?.sessions;
  if (found?.home !== home || workspace?.backend !== 'json' || workspace.layout !== 'single' ||
      workspace.version !== 2 || workspace.file !== join(home, ...WORKSPACE) ||
      sessions?.backend !== 'jsonl' || sessions.version !== 4 ||
      sessions.root !== join(home, ...SESSIONS) || !encoding(sessions.encoding) ||
      (expected.encoding !== undefined && sessions.encoding !== expected.encoding) ||
      await verified.confirm() !== true) return undefined;
  return sessions.encoding;
}

async function replaceReceipt(file, base, owner, payload, check, beforeRename) {
  const temporary = join(base, '.binding-next-' + randomBytes(16).toString('hex'));
  const fd = await fs.open(temporary, 'wx', 0o600);
  let published = false;
  try {
    await fd.writeFile(payload);
    await fd.sync();
    await beforeRename?.();
    if (!await check()) return false;
    await fs.rename(temporary, file);
    published = true;
    await owner.fd.sync();
    return true;
  } finally {
    await fd.close();
    if (!published) await fs.unlink(temporary).catch(() => {});
  }
}

/** Host claims come from effective storage inspection. Facts come from
 * independent current scope/core/configuration authority, never this receipt.
 * beforeRename is an isolated fixture hook.
 */
export function createBindingReceipt({ home, readFacts, tryLockExclusive, beforeRename }) {
  if (!isAbsolute(home) || resolve(home) !== home || basename(home) !== 'home' ||
      basename(dirname(home)) !== 'dsh') throw new TypeError('expected a canonical CoreStore home');
  const base = dirname(home);
  const file = join(base, RECEIPT_NAME);

  async function directReadEnabled() {
    try {
      await fs.lstat(join(base, READ_DISABLE_NAME));
      return false;
    } catch (error) {
      return error?.code === 'ENOENT';
    }
  }

  async function useBase(work, lock = false) {
    const owner = await openBase(base);
    try {
      if (lock) await tryLockExclusive(owner.fd.fd);
      if (!await currentBase(base, owner)) return undefined;
      return await work(owner);
    } finally {
      await owner.fd.close();
    }
  }

  async function capture(owner) {
    if (!await directReadEnabled()) return undefined;
    const current = await currentReceipt(file, base, owner);
    const facts = expectedFacts(await readFacts());
    const medium = facts && await stableMedium(home, base, owner);
    if (!current.bytes || !facts || !medium) return undefined;
    const record = JSON.parse(current.bytes.toString('utf8'));
    const value = accepted(record, facts, medium, current.bytes);
    if (!value || !equals(facts, expectedFacts(await readFacts()))) return undefined;
    const final = await currentReceipt(file, base, owner);
    const finalMedium = await stableMedium(home, base, owner);
    if (current.witness !== final.witness || !equals(medium, finalMedium) ||
        !await directReadEnabled()) return undefined;
    return { witness: current.witness, binding: value };
  }

  return {
    async observe() {
      try {
        return await useBase(async owner => await directReadEnabled() ?
          (await currentReceipt(file, base, owner)).witness : undefined);
      } catch (_) {
        return undefined;
      }
    },

    async publish(observed, verified, verifiedFacts) {
      try {
        const initial = expectedFacts(verifiedFacts);
        if (!bindingKey(observed) || !initial) return false;
        return await useBase(async owner => {
          if (!await directReadEnabled() || (await currentReceipt(file, base, owner)).witness !== observed) return false;
          const facts = expectedFacts(await readFacts());
          const medium = await stableMedium(home, base, owner);
          const selected = medium && equals(initial, facts) && await verifiedEncoding(verified, home, facts);
          if (!selected) return false;
          return await replaceReceipt(file, base, owner, encode(bound(facts, medium, selected)), async () =>
            await directReadEnabled() && (await currentReceipt(file, base, owner)).witness === observed &&
            equals(facts, expectedFacts(await readFacts())) &&
            await verifiedEncoding(verified, home, facts) === selected &&
            equals(medium, await stableMedium(home, base, owner)), beforeRename);
        }, true) === true;
      } catch (_) {
        return false;
      }
    },

    async withdraw(observed) {
      try {
        return await useBase(async owner => {
          const stillObserved = async () => await currentBase(base, owner) &&
            (observed === undefined || (await currentReceipt(file, base, owner)).witness === observed);
          if (!await stillObserved()) return false;
          return await replaceReceipt(file, base, owner, encode({ version: 1, state: 'withdrawn' }), stillObserved);
        }, true) === true;
      } catch (_) {
        return false;
      }
    },

    async read() {
      try { return await useBase(capture); } catch (_) { return undefined; }
    },

    async withCurrent(witness, commit) {
      try {
        if (!bindingKey(witness) || typeof commit !== 'function' ||
            Object.prototype.toString.call(commit) !== '[object Function]') return false;
        return await useBase(async owner => {
          const current = await capture(owner);
          if (current?.witness !== witness) return false;
          commit(current.binding);
          return true;
        }, true) === true;
      } catch (_) {
        return false;
      }
    },
  };
}
