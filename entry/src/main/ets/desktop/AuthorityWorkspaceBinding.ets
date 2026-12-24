export enum AuthorityEntryKind {
  File = 'file',
  Directory = 'directory',
  Unsupported = 'unsupported',
}

export interface AuthorityEntry {
  name: string;
  kind: AuthorityEntryKind;
}

export interface AuthorityOwnerKey {
  origin: string;
  scope: string;
}

export interface AuthorityOwnerLease {
  readonly owner: AuthorityOwnerKey;
  readonly generation: string;
}

export interface AuthorityStartupFence {
  begin(owner: AuthorityOwnerKey): Promise<AuthorityOwnerLease | undefined>;
  isCurrent(lease: AuthorityOwnerLease): Promise<boolean>;
}

export interface AuthorityDirectoryWitness {
  readonly canonical: string;
  confirm(): Promise<boolean>;
}

export interface AuthorityCwdResolver {
  resolveAuthorizedDirectory(path: string): Promise<AuthorityDirectoryWitness | undefined>;
}

export interface AuthoritySessionSourceRead {
  readonly data: ArrayBuffer;
  readonly firstFrameBytes: number;
}

export interface AuthorityFileReader {
  readonly scope: string;
  list(relative: string[]): Promise<AuthorityEntry[]>;
  hasSessionDirectory(project: string, name: string): Promise<boolean>;
  readFile(relative: string[], maximum: number): Promise<ArrayBuffer>;
  readPrefix(relative: string[], maximum: number): Promise<ArrayBuffer>;
  // Only the native side decides whether this exact path is a v4 session source;
  // it reads the stored bytes and, for .zstd, decodes them inside the same lease.
  readSessionSource(relative: string[], maximum: number,
    deadlineMs: number): Promise<AuthoritySessionSourceRead>;
  verify(): Promise<boolean>;
  close(): Promise<void>;
}

export interface AuthorityZstdDecoder {
  // Validate one complete frame and enforce the output cap inside the native decoder.
  decodeChecked(frame: ArrayBuffer, maximumOutput: number): ArrayBuffer;
}

export interface AuthorityWorkspaceRow {
  workspaceId: string;
  path: string;
  title: string;
  sessionIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AuthorityWorkspaceBaseline {
  items: AuthorityWorkspaceRow[];
  archivedSessionIds: string[];
  pinnedSessionIds: string[];
}

export interface AuthorityWorkspaceGroup {
  id: string;
  title: string;
  sessionIds: string[];
}

export interface AuthoritySessionHeader {
  id: string;
  cwd: string;
  title: string;
  relative: string[];
}

export interface AuthorityWorkspaceReceipt {
  formatVersion: number;
  headerVersion: number;
  headerCount: number;
  workspaceCount: number;
}

export interface AuthorityWorkspaceCandidate {
  readonly source: 'authoritative-persistence';
  readonly owner: AuthorityOwnerKey;
  readonly baseline: AuthorityWorkspaceBaseline;
  readonly groups: AuthorityWorkspaceGroup[];
  readonly headers: AuthoritySessionHeader[];
  readonly receipt: AuthorityWorkspaceReceipt;
  readonly confirm: () => Promise<boolean>;
}

export interface AuthorityWorkspaceSelectedSession {
  readonly workspaceId: string;
  readonly header: AuthoritySessionHeader;
}

export interface AuthorityWorkspaceStartupCandidate {
  readonly groups: AuthorityWorkspaceGroup[];
  readonly selected?: AuthorityWorkspaceSelectedSession;
  readonly confirm: () => Promise<boolean>;
}

export type AuthoritySessionCompression = 'zstd' | 'none';

export interface AuthorityWorkspaceReadOptions {
  owner: AuthorityOwnerKey;
  fence: AuthorityStartupFence;
  reader: AuthorityFileReader;
  cwdResolver: AuthorityCwdResolver;
  compression: AuthoritySessionCompression;
  decoder: AuthorityZstdDecoder | undefined;
}
