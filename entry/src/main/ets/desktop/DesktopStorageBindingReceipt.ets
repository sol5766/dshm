import { util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { getRecord, getString, parseJson } from 'connection';
import direct, { DirectBindingReceipt } from 'libdshdirect.so';

export type DesktopStorageBindingEncoding = 'none' | 'zstd';

export interface DesktopStorageBinding {
  readonly stamp: string;
  readonly encoding: DesktopStorageBindingEncoding;
}

interface BindingScope {
  key: string;
  base: string;
  home: string;
}

interface BindingWorkspace {
  path: string[];
  parent: string;
  backend: 'json';
  layout: 'single';
  version: number;
}

interface BindingSessions {
  path: string[];
  root: string;
  backend: 'jsonl';
  encoding: DesktopStorageBindingEncoding;
  version: number;
}

interface BoundRecord {
  version: number;
  state: 'bound';
  scope: BindingScope;
  coreIdentity: string;
  configurationGeneration: string;
  workspace: BindingWorkspace;
  sessions: BindingSessions;
}

const RECEIPT_LIMIT: number = 2048;
const SHA256_HEX: RegExp = new RegExp('^[0-9a-f]{64}$');
const NATIVE_STAMP: RegExp = new RegExp('^dshbr1:[0-9a-f]{64}$');
const DIRECTORY_ID: RegExp = new RegExp('^(0|[1-9][0-9]*):(0|[1-9][0-9]*):(0|[1-9][0-9]*)$');

function sha256Utf8(text: string): string | undefined {
  try {
    const bytes: Uint8Array = new util.TextEncoder().encodeInto(text);
    const input: cryptoFramework.DataBlob = { data: bytes };
    const md: cryptoFramework.Md = cryptoFramework.createMd('SHA256');
    md.updateSync(input);
    const value: Uint8Array = md.digestSync().data;
    if (value.length !== 32) { return undefined; }
    let hex: string = '';
    for (let i: number = 0; i < value.length; i++) {
      hex += value[i].toString(16).padStart(2, '0');
    }
    return hex;
  } catch (_) {
    return undefined;
  }
}

export function desktopStorageBindingScope(appFiles: string, profile: string, origin: string): string | undefined {
  return sha256Utf8(JSON.stringify(['dshm.storage-binding.scope.v1', appFiles, profile, origin]));
}

function canonicalBoundText(read: DirectBindingReceipt, encoding: DesktopStorageBindingEncoding,
  scopeKey: string, coreIdentity: string, configurationGeneration: string): string | undefined {
  const scope: BindingScope = { key: scopeKey, base: read.base, home: read.home };
  const workspace: BindingWorkspace = {
    path: ['storages', 'workspace.json'], parent: read.storages, backend: 'json', layout: 'single', version: 2,
  };
  const sessions: BindingSessions = {
    path: ['sessions'], root: read.sessions, backend: 'jsonl', encoding: encoding, version: 4,
  };
  const record: BoundRecord = {
    version: 1, state: 'bound', scope: scope, coreIdentity: coreIdentity,
    configurationGeneration: configurationGeneration, workspace: workspace, sessions: sessions,
  };
  const text: string = JSON.stringify(record);
  const digest: string | undefined = sha256Utf8(text);
  if (digest === undefined) { return undefined; }
  return text.slice(0, -1) + ',"sha256":"' + digest + '"}\n';
}

/** Recognizes exactly the canonical Node bound receipt against independent current facts. */
export function readDesktopStorageBinding(home: string, expectedScope: string, expectedCoreIdentity: string,
  expectedConfigurationGeneration: string): DesktopStorageBinding | undefined {
  if (!home || !SHA256_HEX.test(expectedScope) || !SHA256_HEX.test(expectedCoreIdentity) ||
    !SHA256_HEX.test(expectedConfigurationGeneration)) { return undefined; }
  try {
    const read: DirectBindingReceipt | undefined = direct.readDirectBindingReceipt(home);
    if (read === undefined || typeof read.text !== 'string' || read.text.length === 0 ||
      read.text.length > RECEIPT_LIMIT || !NATIVE_STAMP.test(read.stamp) ||
      !DIRECTORY_ID.test(read.base) || !DIRECTORY_ID.test(read.home) ||
      !DIRECTORY_ID.test(read.storages) || !DIRECTORY_ID.test(read.sessions)) {
      return undefined;
    }
    const document: Object | undefined = parseJson(read.text);
    if (getString(document, 'state') !== 'bound') { return undefined; }
    const encoding: string | undefined = getString(getRecord(document, 'sessions'), 'encoding');
    if (encoding !== 'none' && encoding !== 'zstd') { return undefined; }
    const expected: string | undefined = canonicalBoundText(read, encoding, expectedScope, expectedCoreIdentity,
      expectedConfigurationGeneration);
    return read.text === expected ? { stamp: read.stamp, encoding: encoding } : undefined;
  } catch (_) {
    return undefined;
  }
}

/** Retain the exact receipt stamp across the caller's synchronous UI assignment. */
export function publishDesktopStorageBinding(home: string, binding: DesktopStorageBinding,
  assign: () => boolean): boolean {
  if (!home || !NATIVE_STAMP.test(binding.stamp) || typeof direct.closeDirectBindingRead !== 'function') {
    return false;
  }
  try {
    const permit: number | undefined = direct.tryAcquireDirectBindingRead(home, binding.stamp);
    if (permit === undefined || !Number.isSafeInteger(permit) || permit <= 0) { return false; }
    try {
      return assign() === true;
    } finally {
      direct.closeDirectBindingRead(permit);
    }
  } catch (_) {
    return false;
  }
}
