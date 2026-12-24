import { createHash } from 'node:crypto';
import { constants, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { posix } from 'node:path';

const { join, normalize } = posix;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const SHA256 = /^[a-f0-9]{64}$/;
const version = 1;
const contextKeys = ['profile', 'origin', 'home', 'appFiles', 'core', 'cwd', 'coreArchiveSha256', 'launcherSha256'];
const definitionIdentity = Symbol('configuration-definition');
let packagedDefinition;

function relativeArgument(path) {
  return typeof path === 'string' && path.length > 0 && !path.includes('\\') && !path.includes('\0') &&
    path.split('/').every(part => part.length > 0 && part !== '.' && part !== '..');
}
function verifiedDefinition(supplied) {
  // Product callers pass the authenticated manifest's configuration. The
  // sibling JSON file only supports the isolated example and local tests.
  const definition = supplied !== undefined ? supplied :
    (packagedDefinition ??= JSON.parse(readFileSync(new URL('./StorageConfigSpec.json', import.meta.url), 'utf8')));
  const media = definition?.loadedStorage;
  if (definition?.version !== version || definition.tag !== 'dshm.storage-config.v1' ||
      definition.contextKeys?.join('|') !== contextKeys.join('|') ||
      !relativeArgument(definition.homeRelative) || !relativeArgument(definition.profileRelative) ||
      !Number.isSafeInteger(definition.maximumDocumentBytes) || definition.maximumDocumentBytes < 1 ||
      definition.maximumDocumentBytes > 1048576 || !Array.isArray(definition.coreDocuments) ||
      !definition.coreDocuments.every(row => Array.isArray(row) && row.length === 2 && relativeArgument(row[0]) && SHA256.test(row[1])) ||
      !Array.isArray(definition.localInputs) || !definition.localInputs.every(slot =>
        slot && ['core', 'home', 'profile', 'cwd'].includes(slot.root) && relativeArgument(slot.path) &&
        ['document', 'presence'].includes(slot.read) &&
        (slot.root !== 'cwd' || (slot.path === '.env' && slot.read === 'presence'))) ||
      !relativeArgument(media?.workspace?.homeRelative) || !relativeArgument(media?.sessions?.homeRelative)) {
    throw new Error('unknown configuration definition');
  }
  return definition;
}

class UnverifiedInput extends Error {
  constructor(fact, reason) { super(reason); this.fact = fact; }
}
const decline = (reason, fact) => ({ eligible: false, reason, ...(fact === undefined ? {} : { fact }) });
function normalizedAbsolute(path) {
  return typeof path === 'string' && path.startsWith('/') && !path.includes('\0') && !path.includes('\\') &&
    normalize(path) === path && (path === '/' || !path.endsWith('/'));
}
function localOrigin(value) {
  if (typeof value !== 'string') return false;
  const match = /^http:\/\/(?:127\.0\.0\.1|localhost):([1-9][0-9]{0,4})$/.exec(value);
  return match !== null && Number(match[1]) <= 65535;
}
function fileIdentity(info) {
  if (typeof info.mtimeNs !== 'bigint' || typeof info.ctimeNs !== 'bigint') throw new Error('unverified-stat');
  return [info.dev, info.ino, info.mode, info.nlink, info.size, info.mtimeNs, info.ctimeNs].join(':');
}
async function optionalStat(path) {
  try { return await lstat(path, { bigint: true }); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}
function optionalStatSync(path) {
  try { return lstatSync(path, { bigint: true }); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}
function directoryIdentityOf(info) {
  return [info.dev, info.ino, info.uid].join(':');
}
function directoryIdentitySync(path) {
  const info = lstatSync(path, { bigint: true });
  if (!info.isDirectory() || realpathSync.native(path) !== path) throw new Error('unverified-directory');
  return directoryIdentityOf(info);
}
function ordinaryDocument(info, maximumDocumentBytes) {
  return info.isFile() && info.nlink === 1n && info.size >= 0n && info.size <= BigInt(maximumDocumentBytes);
}
function configWitness(label, path, readMode, info) {
  return { label, path, readMode, state: info === undefined ? 'absent' : 'present',
    identity: info === undefined ? '' : fileIdentity(info) };
}
async function directoryIdentity(path) {
  try {
    const info = await lstat(path, { bigint: true });
    if (!info.isDirectory() || await realpath(path) !== path) throw new Error('unverified-directory');
    return directoryIdentityOf(info);
  } catch (_) { throw new UnverifiedInput('launch-directory', 'unverified-local-directory'); }
}

async function observe({ label, path, read }, maximumDocumentBytes) {
  try {
    const prior = await optionalStat(path);
    const witness = configWitness(label, path, read, prior);
    if (prior === undefined || read === 'presence') return { witness };
    if (!ordinaryDocument(prior, maximumDocumentBytes) || await realpath(path) !== path) {
      throw new Error('configuration-file-not-ordinary');
    }
    const expected = witness.identity;
    const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (fileIdentity(await fd.stat({ bigint: true })) !== expected) throw new Error('configuration-open-raced');
      const bytes = Buffer.alloc(Number(prior.size));
      for (let position = 0; position < bytes.length;) {
        const { bytesRead } = await fd.read(bytes, position, bytes.length - position, position);
        if (bytesRead <= 0) throw new Error('configuration-read-raced');
        position += bytesRead;
      }
      if (fileIdentity(await fd.stat({ bigint: true })) !== expected) throw new Error('configuration-read-raced');
      return { witness, sha256: hash(bytes), emptyArray: bytes.toString('utf8').trim() === '[]' };
    } finally {
      await fd.close();
    }
  } catch (_) { throw new UnverifiedInput(label, 'unverified-configuration-file'); }
}

async function recheck(witnesses) {
  for (const row of witnesses) {
    try {
      const current = await optionalStat(row.path);
      const identity = current === undefined ? '' : fileIdentity(current);
      const state = current === undefined ? 'absent' : 'present';
      if (row.state !== state || row.identity !== identity ||
          (current && row.readMode !== 'presence' && await realpath(row.path) !== row.path)) {
        throw new Error('configuration-changed');
      }
    } catch (_) { throw new UnverifiedInput(row.label, 'configuration-changed-during-read'); }
  }
}

function configurationPlan(scope, configurationDefinition) {
  let spec;
  try { spec = verifiedDefinition(configurationDefinition); }
  catch (_) { return decline('unverified-configuration-definition'); }
  if (scope?.kind !== spec.kind || !localOrigin(scope.origin)) return decline('external-host');
  const profile = scope.profile || spec.defaultProfile;
  if (profile !== spec.defaultProfile) return decline('external-profile');
  if (!Array.isArray(scope.overlayPaths) || scope.overlayPaths.length !== 0) return decline('external-overlay');
  if (![scope.appFiles, scope.home, scope.core, scope.cwd, scope.profileDirectory].every(normalizedAbsolute) ||
      scope.home !== join(scope.appFiles, spec.homeRelative) || !SHA256.test(scope.coreArchiveSha256 ?? '') ||
      !SHA256.test(scope.launcherSha256 ?? '')) return decline('unverified-launch-scope');
  if (scope.profileDirectory !== join(scope.home, spec.profileRelative)) return decline('external-profile');
  // Never read the invoking project's files. The known app cwd is probed for
  // .env presence only. A caller must supply the cwd the embedded Node sees.
  if (scope.cwd !== '/' && scope.cwd !== scope.appFiles && !scope.cwd.startsWith(scope.appFiles + '/')) {
    return decline('untrusted-working-directory');
  }

  const roots = [scope.appFiles, scope.home, scope.core, scope.profileDirectory, scope.cwd];
  const context = Object.fromEntries(contextKeys.map(key => [key, key === 'profile' ? profile : scope[key]]));
  const bases = { home: scope.home, profile: scope.profileDirectory, core: scope.core, cwd: scope.cwd };
  const coreSlots = spec.coreDocuments.map(([file, sha256]) => ({
    label: 'core/' + file, path: join(scope.core, file), read: 'document', sha256,
  }));
  const localSlots = spec.localInputs.filter(slot => !slot.whenCwdDiffersFromHome || scope.cwd !== scope.home)
    .map(slot => ({ ...slot, path: join(bases[slot.root], slot.path) }));
  return { eligible: true, spec, roots, context, coreSlots, localSlots };
}

/** Before runProfile, capture file identities from the signed plan without opening its documents. */
export function captureStorageConfigBeforeLoad(scope = {}, configurationDefinition) {
  if (configurationDefinition === undefined) return decline('unverified-configuration-definition');
  const plan = configurationPlan(scope, configurationDefinition);
  if (!plan.eligible) return plan;
  try {
    const { spec, context, roots, coreSlots, localSlots } = plan;
    const directoryWitnesses = roots.map(path => ({ path, identity: directoryIdentitySync(path) }));
    const fileWitnesses = [];
    for (const slot of [...coreSlots, ...localSlots]) {
      const info = optionalStatSync(slot.path);
      if ((slot.sha256 || slot.requireCoreDocument) && info === undefined) {
        return decline('missing-required-configuration-file', slot.label);
      }
      if (info !== undefined && !(slot.sha256 || slot.requireCoreDocument || slot.allowEmptyArray === true)) {
        return decline('unproven-configuration-override', slot.label);
      }
      if (info !== undefined && slot.read === 'document' &&
          (!ordinaryDocument(info, spec.maximumDocumentBytes) || realpathSync.native(slot.path) !== slot.path)) {
        return decline('unverified-configuration-file', slot.label);
      }
      fileWitnesses.push(configWitness(slot.label, slot.path, slot.read, info));
    }
    if (!directoryWitnesses.every(({ path, identity }) => directoryIdentitySync(path) === identity)) {
      return decline('launch-directory-changed');
    }
    return { eligible: true, version, ...context, [definitionIdentity]: JSON.stringify(spec),
      directoryWitnesses, fileWitnesses };
  } catch (_) {
    return decline('unverified-launch-configuration');
  }
}

/** Hash only the named inputs of one trusted embedded launch. */
export async function readStorageConfigGeneration(scope = {}, configurationDefinition) {
  const plan = configurationPlan(scope, configurationDefinition);
  if (!plan.eligible) return plan;
  try {
    const { spec, context, roots, coreSlots, localSlots } = plan;
    const rootStamps = await Promise.all(roots.map(directoryIdentity));
    const observedCore = await Promise.all(coreSlots.map(slot => observe(slot, spec.maximumDocumentBytes)));
    const observed = await Promise.all(localSlots.map(slot => observe(slot, spec.maximumDocumentBytes)));
    const all = [...observedCore, ...observed];
    const fileWitnesses = all.map(item => item.witness);
    await recheck(fileWitnesses);
    const after = await Promise.all(roots.map(directoryIdentity));
    if (!after.every((stamp, index) => stamp === rootStamps[index])) return decline('launch-directory-changed');
    const inputs = all.map(({ witness, sha256 }) => [witness.label, witness.state, sha256 ?? null]);
    const generation = hash(JSON.stringify([spec.tag, context, inputs]));

    const offendingCore = observedCore.find((item, index) => item.sha256 !== coreSlots[index].sha256);
    if (offendingCore) return { ...decline('unknown-core-configuration', offendingCore.witness.label), generation };
    const knownCore = Object.fromEntries(spec.coreDocuments);
    for (const [index, item] of observed.entries()) {
      const slot = localSlots[index];
      const verified = slot.requireCoreDocument ? item.sha256 !== undefined && item.sha256 === knownCore[slot.requireCoreDocument]
        : item.witness.state === 'absent' || (slot.allowEmptyArray === true && item.emptyArray === true);
      if (!verified) return { ...decline('unproven-configuration-override', item.witness.label), generation };
    }
    return { eligible: true, version, generation, ...context, sourceCount: inputs.length, inputs,
      [definitionIdentity]: JSON.stringify(spec),
      directoryWitnesses: roots.map((path, index) => ({ path, identity: rootStamps[index] })),
      fileWitnesses, expectedStorage: spec.loadedStorage };
  } catch (error) {
    if (error instanceof UnverifiedInput) return decline(error.message, error.fact);
    return decline('unverified-launch-configuration');
  }
}

function matchingWitnesses(before, after, compare) {
  return Array.isArray(before) && Array.isArray(after) && before.length === after.length &&
    before.every((witness, i) => compare(witness, after[i]));
}

/** Compare the pre-loader identities with the fully validated inputs of the live Host. */
export function storageConfigStayedSame(before, after) {
  return before?.eligible === true && after?.eligible === true && before.version === version &&
    after.version === version && typeof before[definitionIdentity] === 'string' &&
    before[definitionIdentity] === after[definitionIdentity] && SHA256.test(after.generation ?? '') &&
    (before.generation === undefined || before.generation === after.generation) &&
    contextKeys.every(key => before[key] === after[key]) &&
    matchingWitnesses(before.directoryWitnesses, after.directoryWitnesses, (a, b) =>
      a?.path === b?.path && a?.identity === b?.identity) &&
    matchingWitnesses(before.fileWitnesses, after.fileWitnesses, (a, b) =>
      a?.label === b?.label && a?.path === b?.path && a?.readMode === b?.readMode &&
      a?.state === b?.state && a?.identity === b?.identity);
}

/** Bind an authenticated already-loaded Host's actual media facts to this generation. */
export function confirmLoadedStorageConfiguration(before, after, loaded) {
  const expected = after?.expectedStorage;
  if (!storageConfigStayedSame(before, after) ||
      !expected?.workspace || !expected.sessions ||
      loaded?.workspace?.provider !== expected.workspace.provider || loaded.workspace.backend !== expected.workspace.backend ||
      loaded.workspace.layout !== expected.workspace.layout || loaded.workspace.version !== expected.workspace.version ||
      loaded.workspace.path !== join(after.home, expected.workspace.homeRelative) ||
      loaded.sessions?.provider !== expected.sessions.provider || loaded.sessions.root !== join(after.home, expected.sessions.homeRelative) ||
      loaded.sessions.compression !== expected.sessions.compression || loaded.sessions.headerVersion !== expected.sessions.headerVersion) return undefined;
  return { version, generation: after.generation, home: after.home, profile: after.profile,
    origin: after.origin, coreArchiveSha256: after.coreArchiveSha256 };
}

/** Revalidate the same named configuration objects without reading documents again. */
export async function recheckStorageConfigWitnesses(snapshot) {
  if (snapshot?.eligible !== true || !Array.isArray(snapshot.fileWitnesses) || !Array.isArray(snapshot.directoryWitnesses)) return false;
  try {
    await recheck(snapshot.fileWitnesses);
    for (const witness of snapshot.directoryWitnesses) {
      if (await directoryIdentity(witness.path) !== witness.identity) return false;
    }
    return true;
  } catch (_) { return false; }
}

/** The caller must obtain the prior proof from the trusted local Host path. */
export function canUseColdStorageConfiguration(current, proof) {
  return current?.eligible === true && proof?.version === version && current.generation === proof.generation &&
    current.home === proof.home && current.profile === proof.profile && current.origin === proof.origin &&
    current.coreArchiveSha256 === proof.coreArchiveSha256;
}
