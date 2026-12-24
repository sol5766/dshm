export interface DurableDecodedFrames {
  data: ArrayBuffer;
  firstFrameBytes: number;
}

export interface DirectEntry {
  name: string;
  kind: string;
}

export interface DirectListing {
  entries: DirectEntry[];
  stamp: string;
}

export interface DirectRead {
  data: ArrayBuffer;
  stamp: string;
}

/** Session sources own the stored and, for .zstd, decoded bytes in one lease. */
export interface DirectSessionRead extends DirectRead {
  firstFrameBytes: number;
}

export function openDirectHome(path: string): number | undefined;
export function listDirect(handle: number, path: string[], limit: number): DirectListing | undefined;

/** The stamp witnesses the parent directory at ['sessions', project]. */
export interface DirectSessionDirectoryProbe {
  present: boolean;
  stamp: string;
}

export function probeDirectSessionDirectory(handle: number, project: string, name: string):
  DirectSessionDirectoryProbe | undefined;
export function readDirect(handle: number, path: string[], limit: number, prefix: boolean): DirectRead | undefined;
export function readDirectSessionSource(handle: number, path: string[], limit: number,
  deadlineMs: number): DirectSessionRead | undefined;
export function verifyDirect(handle: number, path: string[], stamp: string): boolean;
export function isDirectChildAbsent(handle: number, name: string): boolean;
export function stampDirectGrantedDirectory(path: string): string | undefined;
export function stampDirectDirectory(handle: number): string | undefined;
export function closeDirect(handle: number): void;
export function decodeDurableZstd(input: ArrayBuffer, limit: number): DurableDecodedFrames | undefined;

export interface DirectAuthorityReadLease {
  handle: number;
  generation: string;
}
export function tryAcquireDirectAuthorityRead(home: string,
  expectedGeneration: string): DirectAuthorityReadLease | undefined;
export function closeDirectAuthorityRead(handle: number): void;

export interface DirectBindingReceipt {
  text: string;
  stamp: string;
  base: string;
  home: string;
  storages: string;
  sessions: string;
}

export function readDirectBindingReceipt(home: string): DirectBindingReceipt | undefined;
export function tryAcquireDirectBindingRead(home: string, expectedStamp: string): number | undefined;
export function closeDirectBindingRead(handle: number): void;

export function readStorageBindingWorkingDirectory(): string | undefined;
export function stampStorageBindingConfigDirectory(path: string): string | undefined;

export interface StorageBindingConfigPath {
  state: string;
  identity: string;
  size: number;
}

export function inspectStorageBindingConfigPath(path: string, document: boolean): StorageBindingConfigPath | undefined;
export function readStorageBindingConfigDocument(path: string, expectedIdentity: string, maximum: number): ArrayBuffer | undefined;

export function listDirectInstalledCoreDirectories(directory: string, names: string[]): string[] | undefined;
