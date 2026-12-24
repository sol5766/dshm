import { util } from '@kit.ArkTS';
import { getArray, getBoolean, getNumber, getString, isStringArray, toStringArray } from 'connection';

export interface StorageConfigScope {
  kind: string;
  profile?: string;
  origin: string;
  home: string;
  appFiles: string;
  core: string;
  cwd: string;
  profileDirectory: string;
  coreArchiveSha256: string;
  launcherSha256: string;
  overlayPaths: string[];
}

export interface StorageConfigFileStamp {
  state: string;
  identity: string;
  size: number;
}

export interface StorageConfigStatIo {
  directoryIdentity(path: string): string | undefined;
  inspect(path: string, readMode: string): StorageConfigFileStamp | undefined;
}

export interface StorageConfigIo extends StorageConfigStatIo {
  readStableDocument(path: string, prior: StorageConfigFileStamp, maximum: number): Promise<ArrayBuffer | undefined>;
  sha256(bytes: Uint8Array): Promise<string | undefined>;
}

export interface StorageConfigDirectoryWitness {
  path: string;
  identity: string;
}
export interface StorageConfigFileWitness {
  label: string;
  path: string;
  readMode: string;
  state: string;
  identity: string;
}
export interface StorageConfigSnapshot {
  generation: string;
  directoryWitnesses: StorageConfigDirectoryWitness[];
  fileWitnesses: StorageConfigFileWitness[];
}

export interface StorageConfigCoreDocument {
  path: string;
  sha256: string;
}
export interface StorageConfigInput {
  label: string;
  root: string;
  path: string;
  readMode: string;
  requireCoreDocument: string;
  allowEmptyArray: boolean;
  whenCwdDiffersFromHome: boolean;
}
export interface StorageConfigDefinition {
  tag: string;
  kind: string;
  defaultProfile: string;
  homeRelative: string;
  profileRelative: string;
  maximumDocumentBytes: number;
  coreDocuments: StorageConfigCoreDocument[];
  localInputs: StorageConfigInput[];
}

interface StorageConfigContext {
  profile: string;
  origin: string;
  home: string;
  appFiles: string;
  core: string;
  cwd: string;
  coreArchiveSha256: string;
  launcherSha256: string;
}

const DIGEST = new RegExp('^[a-f0-9]{64}$');
const LOCAL_ORIGIN = new RegExp('^http://(?:127\\.0\\.0\\.1|localhost):([1-9][0-9]{0,4})$');
const CONTEXT_KEYS: string = 'profile|origin|home|appFiles|core|cwd|coreArchiveSha256|launcherSha256';
const EMPTY: string = '';

function relativeIsOrdinary(path: string): boolean {
  return path.length > 0 && !path.includes('\\') && !path.includes('\0') &&
    path.split('/').every((part: string): boolean => part.length > 0 && part !== '.' && part !== '..');
}
function absoluteIsCanonical(path: string): boolean {
  return path === '/' || (path.startsWith('/') && relativeIsOrdinary(path.substring(1)));
}
function joinScoped(root: string, relative: string): string {
  return root === '/' ? root + relative : root + '/' + relative;
}

export function parseStorageConfigDefinition(value: Object | undefined): StorageConfigDefinition | undefined {
  const maximumDocumentBytes = getNumber(value, 'maximumDocumentBytes');
  const kind = getString(value, 'kind');
  const tag = getString(value, 'tag');
  const defaultProfile = getString(value, 'defaultProfile');
  const homeRelative = getString(value, 'homeRelative');
  const profileRelative = getString(value, 'profileRelative');
  const keys = getArray(value, 'contextKeys');
  const coreRows = getArray(value, 'coreDocuments');
  const localRows = getArray(value, 'localInputs');
  if (getNumber(value, 'version') !== 1 || tag !== 'dshm.storage-config.v1' || kind !== 'embedded-local' ||
      defaultProfile === undefined || defaultProfile.length === 0 || homeRelative === undefined ||
      profileRelative === undefined || !relativeIsOrdinary(homeRelative) || !relativeIsOrdinary(profileRelative) ||
      keys === undefined || !isStringArray(keys) || toStringArray(keys).join('|') !== CONTEXT_KEYS ||
      coreRows === undefined || localRows === undefined || maximumDocumentBytes === undefined ||
      !Number.isSafeInteger(maximumDocumentBytes) || maximumDocumentBytes < 1 || maximumDocumentBytes > 1048576) {
    return undefined;
  }
  const coreDocuments: StorageConfigCoreDocument[] = [];
  for (const row of coreRows) {
    if (!Array.isArray(row) || !isStringArray(row)) { return undefined; }
    const pair: string[] = toStringArray(row);
    if (pair.length !== 2 || !relativeIsOrdinary(pair[0]) || !DIGEST.test(pair[1])) { return undefined; }
    const document: StorageConfigCoreDocument = { path: pair[0], sha256: pair[1] };
    coreDocuments.push(document);
  }
  const localInputs: StorageConfigInput[] = [];
  for (const row of localRows) {
    const label = getString(row, 'label');
    const root = getString(row, 'root');
    const path = getString(row, 'path');
    const readMode = getString(row, 'read');
    if (!label || root === undefined || path === undefined || !relativeIsOrdinary(path) ||
        !['core', 'home', 'profile', 'cwd'].includes(root) || (readMode !== 'document' && readMode !== 'presence') ||
        (root === 'cwd' && (path !== '.env' || readMode !== 'presence'))) { return undefined; }
    const input: StorageConfigInput = { label: label, root: root, path: path, readMode: readMode,
      requireCoreDocument: getString(row, 'requireCoreDocument') ?? EMPTY,
      allowEmptyArray: getBoolean(row, 'allowEmptyArray') === true,
      whenCwdDiffersFromHome: getBoolean(row, 'whenCwdDiffersFromHome') === true };
    localInputs.push(input);
  }
  const definition: StorageConfigDefinition = {
    tag: tag, kind: kind, defaultProfile: defaultProfile, homeRelative: homeRelative, profileRelative: profileRelative,
    maximumDocumentBytes: maximumDocumentBytes, coreDocuments: coreDocuments, localInputs: localInputs,
  };
  return definition;
}

function localOrigin(origin: string): boolean {
  const match = LOCAL_ORIGIN.exec(origin);
  return match !== null && Number(match[1]) <= 65535;
}
function rootOf(scope: StorageConfigScope, root: string): string {
  switch (root) {
    case 'core': return scope.core;
    case 'home': return scope.home;
    case 'profile': return scope.profileDirectory;
    case 'cwd': return scope.cwd;
    default: throw new Error('unknown configuration root');
  }
}

export function recheckColdStorageConfigWitnesses(snapshot: StorageConfigSnapshot, io: StorageConfigStatIo): boolean {
  try {
    for (const witness of snapshot.fileWitnesses) {
      const current = io.inspect(witness.path, witness.readMode);
      if (current === undefined || current.state !== witness.state || current.identity !== witness.identity) { return false; }
    }
    for (const witness of snapshot.directoryWitnesses) {
      if (io.directoryIdentity(witness.path) !== witness.identity) { return false; }
    }
    return true;
  } catch (_) { return false; }
}

interface StorageConfigObservation {
  witness: StorageConfigFileWitness;
  sha256: string | null;
  emptyArray: boolean;
}

async function observe(label: string, path: string, readMode: string, maximum: number,
  allowEmptyArray: boolean, io: StorageConfigIo): Promise<StorageConfigObservation | undefined> {
  const stamp = io.inspect(path, readMode);
  if (stamp === undefined) { return undefined; }
  const witness: StorageConfigFileWitness = { label: label, path: path, readMode: readMode,
    state: stamp.state, identity: stamp.identity };
  if (stamp.state === 'absent') {
    if (stamp.identity.length !== 0) { return undefined; }
    const absent: StorageConfigObservation = { witness: witness, sha256: null, emptyArray: false };
    return absent;
  }
  if (stamp.state !== 'present' || stamp.identity.length === 0) { return undefined; }
  if (readMode === 'presence') {
    const presence: StorageConfigObservation = { witness: witness, sha256: null, emptyArray: false };
    return presence;
  }
  if (!Number.isSafeInteger(stamp.size) || stamp.size < 0 || stamp.size > maximum) { return undefined; }
  const data = await io.readStableDocument(path, stamp, maximum);
  if (data === undefined || data.byteLength !== stamp.size) { return undefined; }
  const bytes = new Uint8Array(data);
  const sha256 = await io.sha256(bytes);
  if (sha256 === undefined || !DIGEST.test(sha256)) { return undefined; }
  const emptyArray = allowEmptyArray && util.TextDecoder.create('utf-8').decodeToString(bytes).trim() === '[]';
  const result: StorageConfigObservation = { witness: witness, sha256: sha256, emptyArray: emptyArray };
  return result;
}

export async function readColdStorageConfigGeneration(scope: StorageConfigScope, definition: StorageConfigDefinition,
  io: StorageConfigIo): Promise<StorageConfigSnapshot | undefined> {
  try {
    const profile = scope.profile || definition.defaultProfile;
    const roots: string[] = [scope.appFiles, scope.home, scope.core, scope.profileDirectory, scope.cwd];
    if (scope.kind !== definition.kind || profile !== definition.defaultProfile || !localOrigin(scope.origin) ||
        scope.overlayPaths.length !== 0 || !roots.every(absoluteIsCanonical) || !DIGEST.test(scope.coreArchiveSha256) ||
        !DIGEST.test(scope.launcherSha256) || scope.home !== joinScoped(scope.appFiles, definition.homeRelative) ||
        scope.profileDirectory !== joinScoped(scope.home, definition.profileRelative) ||
        (scope.cwd !== '/' && scope.cwd !== scope.appFiles && !scope.cwd.startsWith(scope.appFiles + '/'))) { return undefined; }
    const directoryWitnesses: StorageConfigDirectoryWitness[] = [];
    for (const path of roots) {
      const identity = io.directoryIdentity(path);
      if (identity === undefined || identity.length === 0) { return undefined; }
      const witness: StorageConfigDirectoryWitness = { path: path, identity: identity };
      directoryWitnesses.push(witness);
    }

    const knownCore = new Map<string, string>();
    const inputs: (string | null)[][] = [];
    const fileWitnesses: StorageConfigFileWitness[] = [];
    for (const document of definition.coreDocuments) {
      const label = 'core/' + document.path;
      const observed = await observe(label, joinScoped(scope.core, document.path), 'document',
        definition.maximumDocumentBytes, false, io);
      if (observed === undefined || observed.sha256 !== document.sha256) { return undefined; }
      knownCore.set(document.path, document.sha256);
      inputs.push([label, observed.witness.state, observed.sha256]);
      fileWitnesses.push(observed.witness);
    }
    for (const input of definition.localInputs) {
      if (input.whenCwdDiffersFromHome && scope.cwd === scope.home) { continue; }
      const observed = await observe(input.label, joinScoped(rootOf(scope, input.root), input.path), input.readMode,
        definition.maximumDocumentBytes, input.allowEmptyArray, io);
      if (observed === undefined) { return undefined; }
      const proven = input.requireCoreDocument.length > 0 ? observed.sha256 !== null &&
        knownCore.get(input.requireCoreDocument) === observed.sha256 : observed.witness.state === 'absent' || observed.emptyArray;
      if (!proven) { return undefined; }
      inputs.push([input.label, observed.witness.state, observed.sha256]);
      fileWitnesses.push(observed.witness);
    }
    const context: StorageConfigContext = { profile: profile, origin: scope.origin, home: scope.home, appFiles: scope.appFiles,
      core: scope.core, cwd: scope.cwd, coreArchiveSha256: scope.coreArchiveSha256, launcherSha256: scope.launcherSha256 };
    const snapshot: StorageConfigSnapshot = { generation: EMPTY, directoryWitnesses: directoryWitnesses,
      fileWitnesses: fileWitnesses };
    const payload: Object[] = [definition.tag, context, inputs];
    const generation = await io.sha256(new util.TextEncoder().encodeInto(JSON.stringify(payload)));
    if (generation === undefined || !DIGEST.test(generation) || !recheckColdStorageConfigWitnesses(snapshot, io)) { return undefined; }
    snapshot.generation = generation;
    return snapshot;
  } catch (_) { return undefined; }
}
