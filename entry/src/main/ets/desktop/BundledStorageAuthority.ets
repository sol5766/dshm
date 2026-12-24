import { fileIo as fs, hash } from '@kit.CoreFileKit';
import direct from 'libdshdirect.so';
import { CoreStore, isSafeVersion, matchesBundledIdentity, selectBootCoreVersion } from 'hostruntime';
import { getNumber, getRecord, getString, parseJson } from 'connection';

const CAPABILITY_FILE: string = 'resources/app/dshm-storage-authority.json';
const MANIFEST_LIMIT: number = 2048;
const WORKSPACE_WRITER: string = 'node_modules/@deepseek-ai/dsh-storage-json/lib/index.js';
const SESSION_WRITER: string = 'node_modules/@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js';

interface StorageAuthorityMember {
  readonly bytes: number;
  readonly sha256: string;
}

export interface BundledStorageAuthority {
  readonly version: string;
  readonly identity: string;
  readonly workspaceWriter: StorageAuthorityMember;
  readonly sessionWriter: StorageAuthorityMember;
}

function member(record: Object | undefined): StorageAuthorityMember | undefined {
  const bytes: number | undefined = getNumber(record, 'bytes');
  const digest: string = getString(record, 'sha256') ?? '';
  if (bytes === undefined || !Number.isSafeInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{64}$/.test(digest)) {
    return undefined;
  }
  return { bytes: bytes, sha256: digest };
}

export async function readBundledStorageAuthority(resourceDir: string): Promise<BundledStorageAuthority | undefined> {
  try {
    const path: string = resourceDir + '/' + CAPABILITY_FILE;
    const stat: fs.Stat = await fs.lstat(path);
    if (!stat.isFile() || stat.size >= MANIFEST_LIMIT) { return undefined; }
    const document: string = await fs.readText(path, { length: MANIFEST_LIMIT });
    if (document.length >= MANIFEST_LIMIT) { return undefined; }
    const value: Object | undefined = parseJson(document);
    if (getNumber(value, 'formatVersion') !== 1 ||
        getString(value, 'protocol') !== 'dshm-home-authority-v1') { return undefined; }
    const version: string = getString(value, 'coreVersion') ?? '';
    const identity: string = getString(value, 'coreIdentity') ?? '';
    const workspaceWriter: StorageAuthorityMember | undefined = member(getRecord(value, 'workspaceWriter'));
    const sessionWriter: StorageAuthorityMember | undefined = member(getRecord(value, 'sessionWriter'));
    if (!isSafeVersion(version) || !/^sha256:[a-f0-9]{64}$/.test(identity) ||
        workspaceWriter === undefined || sessionWriter === undefined) { return undefined; }
    return { version: version, identity: identity, workspaceWriter: workspaceWriter, sessionWriter: sessionWriter };
  } catch (_) {
    return undefined;
  }
}

function matchesCoreStamp(store: CoreStore, version: string, identity: string): boolean {
  const stamp: string = fs.readTextSync(store.coreDir(version) + '/.dshm-bundled-stamp', { length: 72 });
  return matchesBundledIdentity(stamp.trim(), identity);
}

export function matchesInstalledStorageAuthority(dataDir: string, capability: BundledStorageAuthority): boolean {
  try {
    const store: CoreStore = new CoreStore(dataDir);
    const selected: string = selectBootCoreVersion(store.readState().current,
      store.listInstalled(direct.listDirectInstalledCoreDirectories));
    return selected === capability.version && matchesCoreStamp(store, capability.version, capability.identity);
  } catch (_) {
    return false;
  }
}

async function isVerifiedWriter(path: string, member: StorageAuthorityMember): Promise<boolean> {
  const stat: fs.Stat = await fs.lstat(path);
  if (!stat.isFile() || stat.size !== member.bytes) { return false; }
  const digest: string = (await hash.hash(path, 'sha256')).toLowerCase();
  const current: fs.Stat = await fs.lstat(path);
  return digest === member.sha256 && current.isFile() && current.ino === stat.ino && current.size === stat.size &&
    current.ctime === stat.ctime && current.mtime === stat.mtime &&
    current.ctimeNs === stat.ctimeNs && current.mtimeNs === stat.mtimeNs;
}

/** Verify bundled writer contents before the direct workspace worker reads. */
export async function verifiesBundledStorageWriters(dataDir: string,
  capability: BundledStorageAuthority): Promise<boolean> {
  try {
    const store: CoreStore = new CoreStore(dataDir);
    if (!matchesCoreStamp(store, capability.version, capability.identity)) { return false; }
    const coreDir: string = store.coreDir(capability.version);
    const verified: boolean[] = await Promise.all([
      isVerifiedWriter(coreDir + '/' + WORKSPACE_WRITER, capability.workspaceWriter),
      isVerifiedWriter(coreDir + '/' + SESSION_WRITER, capability.sessionWriter),
    ]);
    return verified[0] && verified[1] && matchesCoreStamp(store, capability.version, capability.identity);
  } catch (_) {
    return false;
  }
}
