'use strict';

const { createRequire } = require('node:module');
const { basename, dirname, isAbsolute, join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { prepareWorkspaceWriteProof, retireVerifiedWorkspaceWrites } = require('./workspace-recovery-host.cjs');

const { createHash } = require('node:crypto');
const { lstatSync, readFileSync, realpathSync } = require('node:fs');

const MANIFEST_LIMIT = 2048;
const WORKSPACE_WRITER = 'node_modules/@deepseek-ai/dsh-storage-json/lib/index.js';
const SESSION_WRITER = 'node_modules/@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js';

function readPackagedStorageAuthority(file) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size >= MANIFEST_LIMIT) return undefined;
    const value = JSON.parse(readFileSync(file, 'utf8'));
    const validMember = member => member !== null && typeof member === 'object' &&
      Number.isSafeInteger(member.bytes) && member.bytes > 0 &&
      typeof member.sha256 === 'string' && /^[a-f0-9]{64}$/.test(member.sha256);
    if (value?.formatVersion !== 1 || value.protocol !== 'dshm-home-authority-v1' ||
        typeof value.coreVersion !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,95}$/.test(value.coreVersion) ||
        value.coreVersion.includes('..') ||
        typeof value.coreIdentity !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(value.coreIdentity) ||
        !validMember(value.workspaceWriter) || !validMember(value.sessionWriter)) return undefined;
    return value;
  } catch (_) {
    return undefined;
  }
}

function verifiesInstalledStorageAuthority(coreDir, capability) {
  if (capability === undefined || !isAbsolute(coreDir) || basename(coreDir) !== capability.coreVersion) return false;
  try {
    if (readFileSync(join(coreDir, '.dshm-bundled-stamp'), 'utf8').trim() !== capability.coreIdentity) return false;
    for (const [file, member] of [[WORKSPACE_WRITER,capability.workspaceWriter],[SESSION_WRITER,capability.sessionWriter]]) {
      const path = join(coreDir, file);
      const stat = lstatSync(path, { bigint: true });
      if (!stat.isFile() || stat.size !== BigInt(member.bytes)) return false;
      if (createHash('sha256').update(readFileSync(path)).digest('hex') !== member.sha256) return false;
      const current = lstatSync(path, { bigint: true });
      if (!current.isFile() || current.dev !== stat.dev || current.ino !== stat.ino || current.size !== stat.size ||
          current.mtimeNs !== stat.mtimeNs || current.ctimeNs !== stat.ctimeNs) return false;
    }
    return readFileSync(join(coreDir, '.dshm-bundled-stamp'), 'utf8').trim() === capability.coreIdentity;
  } catch (_) {
    return false;
  }
}
const WRITERS = Symbol.for('dshm.authority.writers.v1');

function loadStorageSystemBinding(coreDir) {
  const requireCore = createRequire(join(coreDir, 'package.json'));
  const packageName = '@deepseek-ai/node-addon-system-linux-' + process.arch;
  const manifest = requireCore.resolve(packageName + '/package.json');
  return requireCore(join(dirname(manifest), 'bin', 'musl', 'system.node'));
}

function storageHomeIdentity(homeDir) {
  try {
    const parent = dirname(homeDir);
    if (basename(parent) !== 'dsh' || basename(homeDir) !== 'home' ||
        realpathSync(homeDir) !== homeDir) return undefined;
    const base = lstatSync(parent, { bigint: true });
    const home = lstatSync(homeDir, { bigint: true });
    if (!base.isDirectory() || !home.isDirectory() || base.uid !== BigInt(process.geteuid()) ||
        base.uid !== home.uid || base.dev !== home.dev) return undefined;
    return ['dshm-home-v1', base.dev, base.ino, base.uid, home.dev, home.ino, home.uid].join(':');
  } catch (_) {
    return undefined;
  }
}

async function waitForWriter(begin, signal) {
  let handle;
  do {
    signal?.throwIfAborted();
    handle = begin();
    if (handle === 0) await delay(4, undefined, { signal });
  } while (handle === 0);
  return handle;
}

async function holdUnverifiedStorageHost({ homeDir, coreDir, nativeLibsDir }) {
  // The HSP owns this ABI even when the chosen core predates its addon.
  const binding = isAbsolute(nativeLibsDir) ? require(join(nativeLibsDir, 'libsystem.so')) :
    loadStorageSystemBinding(coreDir);
  if (typeof binding?.dshHoldUnverifiedStorageHost !== 'function' ||
      await waitForWriter(() => binding.dshHoldUnverifiedStorageHost(homeDir)) !== 1) {
    throw new Error('Cannot retire local startup reads before loading the selected core');
  }
}

function publishStorageWriter({ homeDir, binding, diagnostic = () => {} }) {
  if (!isAbsolute(homeDir) || typeof binding?.dshInitializeStorageAuthority !== 'function' ||
      typeof binding.dshBeginStorageWrite !== 'function' || typeof binding.dshFinishStorageWrite !== 'function') {
    return false;
  }
  if (globalThis[WRITERS] !== undefined) {
    throw new Error('A storage writer provider is already active in this Host');
  }

  const scope = typeof binding.dshBeginStorageWriteWithoutDirectRead === 'function' ? storageHomeIdentity(homeDir) : undefined;
  const initial = binding.dshInitializeStorageAuthority(homeDir);
  const initialized = initial > 0;
  if (!initialized && scope === undefined) return false;
  let releaseFailureReported = false;
  let disabledReported = false;
  const provider = Object.freeze({
    retireWorkspaceWrites(registry) { return retireVerifiedWorkspaceWrites({ homeDir, binding, registry }); },
    async acquire(request, signal) {
      if (request?.kind !== 'workspace' && request?.kind !== 'sessions') {
        throw new Error('Unknown durable storage writer scope');
      }

      let handle = initialized ? await waitForWriter(() => binding.dshBeginStorageWrite(homeDir), signal) : -1;
      const guarded = Number.isSafeInteger(handle) && handle > 0;
      if (!guarded && scope !== undefined) {
        handle = await waitForWriter(() => binding.dshBeginStorageWriteWithoutDirectRead(homeDir, scope), signal);
      }
      if (!Number.isSafeInteger(handle) || handle <= 0) {
        throw new Error('The local durable storage gate is unavailable');
      }
      if (!guarded && !disabledReported) {
        disabledReported = true;
        try { diagnostic('direct storage reads disabled before an ordinary Host write'); } catch (_) {}
      }

      const workspaceProof = guarded ? prepareWorkspaceWriteProof(homeDir, binding, handle, request) : undefined;
      let released = false;
      return {
        stageWorkspaceWrite(path, contents) { return workspaceProof?.stage(path, contents) ?? false; },
        release(completed) {
          if (released) return;
          released = true;
          if (completed === true) workspaceProof?.complete();
          let releasedSafely = false;
          try { releasedSafely = binding.dshFinishStorageWrite(handle, completed === true); } catch (_) {}
          if (!releasedSafely && !releaseFailureReported) {
            releaseFailureReported = true;
            try { diagnostic('durable storage writer release left the reader disabled'); } catch (_) {}
          }
        },
      };
    },
  });

  Object.defineProperty(globalThis, WRITERS, { value: provider, configurable: true });
  // Return whether direct reads may be published. The provider can still admit a write by disarming them.
  return initialized;
}

function ensureStorageWriterFenced() {
  if (globalThis[WRITERS] !== undefined) return;
  const provider = Object.freeze({
    async acquire(_request, signal) {
      signal?.throwIfAborted();
      throw new Error('The local durable storage gate is unavailable');
    },
  });
  Object.defineProperty(globalThis, WRITERS, { value: provider, configurable: true });
}

async function recoverWorkspaceStorageWrites(registry) {
  const provider = globalThis[WRITERS];
  if (typeof provider?.retireWorkspaceWrites !== 'function') return { status: -1, retired: 0 };
  return provider.retireWorkspaceWrites(registry);
}

module.exports = { loadStorageSystemBinding, holdUnverifiedStorageHost, publishStorageWriter, readPackagedStorageAuthority,
  verifiesInstalledStorageAuthority, ensureStorageWriterFenced, recoverWorkspaceStorageWrites };
