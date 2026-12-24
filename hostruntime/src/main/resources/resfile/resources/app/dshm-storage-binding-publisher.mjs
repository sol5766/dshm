import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createBindingReceipt } from './dshm-binding-receipt.mjs';
import { createEffectiveStorageInspector } from './dshm-effective-storage.mjs';
import { captureStorageConfigBeforeLoad, confirmLoadedStorageConfiguration, readStorageConfigGeneration,
  recheckStorageConfigWitnesses, storageConfigStayedSame } from './dshm-storage-config-generation.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const hexDigest = /^[a-f0-9]{64}$/;
const owners = [
  ['dsh-storage', ['Storage', 'storageBackendServiceKey']],
  ['dsh-storage-domain', ['DomainFacility']],
  ['dsh-storage-json', ['JsonStorageBackend']],
  ['dsh-workspace', ['WorkspaceRegistry', 'workspaceDomainSpec']],
  ['dsh-session-persistence-jsonl', ['JsonlSessionPersistence']],
  ['dsh-session-query', ['SessionQueryEngine']],
  ['dsh-session-query-sqlite', ['SqliteSessionQueryEngine']],
  ['dsh-api-workspace-controller', ['WorkspaceController']],
  ['dsh-api-session-controller', ['SessionController']],
];

async function loadInspector(core) {
  const actual = {};
  await Promise.all(owners.map(async ([name, exports]) => {
    const module = await import(pathToFileURL(join(core, 'node_modules', '@deepseek-ai', name, 'lib', 'index.js')).href);
    for (const exported of exports) actual[exported] = module[exported];
  }));
  return createEffectiveStorageInspector(actual);
}

export function readPackagedStorageBindingPolicy(file) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 32768) return undefined;
    const value = JSON.parse(readFileSync(file, 'utf8'));
    if (value?.version !== 1 || typeof value.launcherSha256 !== 'string' ||
        !hexDigest.test(value.launcherSha256) || value.configuration?.version !== 1) return undefined;
    return value;
  } catch (_) {
    return undefined;
  }
}

export function storageBindingScope(appFiles, profile, origin) {
  return sha256(JSON.stringify(['dshm.storage-binding.scope.v1', appFiles, profile, origin]));
}

function lockWith(systemBinding, fd) {
  return new Promise((locked, failed) => {
    systemBinding.tryLock(fd, status => {
      if (status === 0) locked();
      else failed(new Error('storage binding directory lock unavailable'));
    });
  });
}

export function prepareStorageBinding({ home, core, cwd, profile, profileDirectory, origin,
  capability, policy, systemBinding }) {
  const appFiles = dirname(dirname(home));
  const coreArchiveSha256 = capability?.coreIdentity?.slice('sha256:'.length);
  const launcherSha256 = policy?.launcherSha256;
  if (!capability || home !== join(appFiles, 'dsh', 'home') || resolve(home) !== home ||
      core !== join(appFiles, 'dsh', 'cores', capability?.coreVersion ?? '') ||
      !capability.coreIdentity.startsWith('sha256:') || !hexDigest.test(coreArchiveSha256 ?? '') ||
      !hexDigest.test(launcherSha256 ?? '') || typeof systemBinding?.tryLock !== 'function') return undefined;
  const launch = { kind: 'embedded-local', profile, origin, home, appFiles, core, cwd, profileDirectory,
    coreArchiveSha256, launcherSha256, overlayPaths: [] };
  const before = captureStorageConfigBeforeLoad(launch, policy.configuration);
  if (!before.eligible) return undefined;
  return Object.freeze({
    async publish(ctx) {
      if (origin !== 'http://127.0.0.1:' + ctx?.webServer?.port) return 'inactive-origin';
      if (process.cwd() !== cwd || process.env.DSH_HOME !== home) return 'configuration-changed';
      const after = await readStorageConfigGeneration(launch, policy.configuration);
      if (!storageConfigStayedSame(before, after)) return 'configuration-changed';
      const scope = storageBindingScope(appFiles, profile, origin);
      const facts = { scope, coreIdentity: coreArchiveSha256, configurationGeneration: after.generation };
      const receipt = createBindingReceipt({
        home,
        async readFacts() {
          if (process.cwd() !== cwd || process.env.DSH_HOME !== home) return undefined;
          return await recheckStorageConfigWitnesses(after) ? facts : undefined;
        },
        tryLockExclusive(fd) { return lockWith(systemBinding, fd); },
      });
      const observed = await receipt.observe();
      if (observed === undefined) return 'unavailable';
      const inspector = await loadInspector(core);
      const verified = inspector.captureActiveReads(ctx, home);
      const opened = verified.binding;
      const media = opened && {
        workspace: { provider: '@deepseek-ai/dsh-storage-json', backend: opened.workspace.backend,
          layout: opened.workspace.layout, version: opened.workspace.version, path: opened.workspace.file },
        sessions: { provider: '@deepseek-ai/dsh-session-persistence-jsonl', root: opened.sessions.root,
          headerVersion: opened.sessions.version, compression: opened.sessions.encoding },
      };
      if (!verified.eligible || confirmLoadedStorageConfiguration(before, after, media) === undefined) {
        return await receipt.withdraw(observed) ? 'withdrawn' : 'unavailable';
      }
      const old = await receipt.read();
      if (old?.witness === observed && old.binding.sessions.encoding === verified.binding.sessions.encoding &&
          verified.confirm()) return 'current';
      return await receipt.publish(observed, verified, facts) ? 'published' : 'unavailable';
    },
  });
}
