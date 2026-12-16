import { util } from '@kit.ArkTS';
import { getArray, getBoolean, getNumber, getRecord, getString, isRecord, isStringArray, parseJson,
  toStringArray } from 'connection';
import { AuthorityDirectoryWitness, AuthorityEntry, AuthorityEntryKind, AuthorityFileReader,
  AuthorityOwnerKey, AuthorityOwnerLease, AuthoritySessionHeader, AuthorityWorkspaceBaseline,
  AuthorityWorkspaceCandidate, AuthorityWorkspaceGroup, AuthorityWorkspaceReadOptions, AuthorityWorkspaceReceipt,
  AuthorityWorkspaceRow, AuthorityWorkspaceSelectedSession, AuthorityWorkspaceStartupCandidate, AuthorityZstdDecoder }
  from './AuthorityWorkspaceBinding';

const UNIT_VERSION: number = 2;
const SESSION_VERSION: number = 4;
const DOMAIN_LIMIT: number = 1 << 20;
const HEADER_LIMIT: number = 8192;
const PROJECT_LIMIT: number = 256;
const SESSION_DIRECTORY_LIMIT: number = 1024;
const LEAF_LIMIT: number = 24;
const ROW_LIMIT: number = 1024;
const SESSION_ID_LIMIT: number = 4096;

const LOCAL_ORIGIN: RegExp = new RegExp('^http://(?:127\\.0\\.0\\.1|localhost)(?::[0-9]+)?$');
const ENVELOPE_KEYS: string[] = ['unit', 'global', 'tables'];
const UNIT_KEYS: string[] = ['name', 'version'];
const STATE_KEYS: string[] = ['initialized', 'defaultWorkspaceId', 'workspaceIds',
  'archivedSessionIds', 'pinnedSessionIds', 'pendingMutation'];
const TABLE_KEYS: string[] = ['workspaces'];
const ROW_KEYS: string[] = ['path', 'title', 'sessionIds', 'createdAt', 'updatedAt'];
const HEADER_KEYS: string[] = ['type', 'version', 'id', 'createdAt', 'isSeeded', 'delegationDepth',
  'cwd', 'parentSession', 'origin', 'agentPreset'];

const GENERATION_NAME: RegExp = new RegExp('^session\\.v([1-9][0-9]*)\\.jsonl$');
const UNSAFE_SEGMENT_UNIT: RegExp = new RegExp('[^A-Za-z0-9._-]', 'g');
const CWD_SEPARATORS: RegExp = new RegExp('[\\\\/:]+', 'g');
const LEADING_DASHES: RegExp = new RegExp('^-+');

function hasOnlyKeys(value: Object, allowed: string[]): boolean {
  return isRecord(value) && Object.keys(value).every((key: string): boolean => allowed.includes(key));
}

function hasOwnKey(value: Object, key: string): boolean {
  return Object.keys(value).includes(key);
}

function stringProperty(record: Object, key: string): string {
  const value: string | undefined = getString(record, key);
  if (value === undefined) { throw new Error('invalid workspace string'); }
  return value;
}

function nestedRecord(record: Object, key: string): Object {
  const value: Object | undefined = getRecord(record, key);
  if (value === undefined) { throw new Error('invalid workspace record'); }
  return value;
}

function identifierList(record: Object, key: string, optional: boolean): string[] {
  if (optional && !hasOwnKey(record, key)) { return []; }
  const raw: Object[] | undefined = getArray(record, key);
  if (raw === undefined || raw.length > SESSION_ID_LIMIT || !isStringArray(raw)) {
    throw new Error('invalid workspace identifiers');
  }
  const ids: string[] = toStringArray(raw);
  if (new Set<string>(ids).size !== ids.length) { throw new Error('duplicate workspace identifier'); }
  return ids;
}

function isAbsoluteLocalPath(path: string): boolean {
  return path.startsWith('/') && !path.includes('\0');
}

function isNatural(value: number | undefined): boolean {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 && (value !== 0 || 1 / value > 0);
}

function decodeJson(bytes: Uint8Array): Object {
  // A BOM is not part of the packed workspace or JSONL header syntax.
  if (bytes.length >= 3 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) {
    throw new Error('unexpected JSON byte order mark');
  }
  const text: string = util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(bytes);
  const record: Object | undefined = parseJson(text);
  if (record === undefined || !isRecord(record)) { throw new Error('invalid persisted JSON'); }
  return record;
}

function readDomain(data: ArrayBuffer): AuthorityWorkspaceBaseline {
  if (data.byteLength > DOMAIN_LIMIT) { throw new Error('workspace domain budget exceeded'); }
  const envelope: Object = decodeJson(new Uint8Array(data));
  if (!hasOnlyKeys(envelope, ENVELOPE_KEYS)) { throw new Error('unsupported workspace unit'); }
  const unit: Object = nestedRecord(envelope, 'unit');
  if (!hasOnlyKeys(unit, UNIT_KEYS) || getString(unit, 'name') !== 'workspace' ||
      getNumber(unit, 'version') !== UNIT_VERSION) {
    throw new Error('unsupported workspace unit');
  }

  const state: Object = nestedRecord(envelope, 'global');
  if (!hasOnlyKeys(state, STATE_KEYS) || getBoolean(state, 'initialized') !== true ||
      hasOwnKey(state, 'pendingMutation')) {
    throw new Error('workspace recovery required');
  }
  if (hasOwnKey(state, 'defaultWorkspaceId')) { stringProperty(state, 'defaultWorkspaceId'); }
  const order: string[] = identifierList(state, 'workspaceIds', false);
  const archived: string[] = identifierList(state, 'archivedSessionIds', true);
  const pinned: string[] = identifierList(state, 'pinnedSessionIds', true);
  const archivedIds = new Set<string>(archived);
  if (pinned.some((id: string): boolean => archivedIds.has(id))) {
    throw new Error('workspace archive and pin state conflict');
  }

  const tables: Object = nestedRecord(envelope, 'tables');
  if (!hasOnlyKeys(tables, TABLE_KEYS)) { throw new Error('unsupported workspace tables'); }
  const rows: Object = nestedRecord(tables, 'workspaces');
  const rowIds: string[] = Object.keys(rows);
  if (order.length > ROW_LIMIT || order.length !== rowIds.length) {
    throw new Error('workspace order does not match storage');
  }
  const availableRows = new Set<string>(rowIds);
  const paths = new Set<string>();
  const accounted = new Set<string>();
  const items: AuthorityWorkspaceRow[] = [];
  for (const workspaceId of order) {
    if (!availableRows.has(workspaceId)) { throw new Error('workspace row is missing'); }
    const row: Object = nestedRecord(rows, workspaceId);
    if (!hasOnlyKeys(row, ROW_KEYS)) { throw new Error('unsupported workspace row'); }
    const path: string = stringProperty(row, 'path');
    if (!isAbsoluteLocalPath(path) || paths.has(path)) { throw new Error('invalid workspace path'); }
    paths.add(path);
    const sessionIds: string[] = identifierList(row, 'sessionIds', false);
    for (const id of sessionIds) {
      if (accounted.has(id) || accounted.size >= SESSION_ID_LIMIT) {
        throw new Error('workspace membership is ambiguous or too large');
      }
      accounted.add(id);
    }
    const projected: AuthorityWorkspaceRow = {
      workspaceId,
      path,
      title: stringProperty(row, 'title'),
      sessionIds,
      createdAt: stringProperty(row, 'createdAt'),
      updatedAt: stringProperty(row, 'updatedAt'),
    };
    items.push(projected);
  }
  return { items, archivedSessionIds: archived, pinnedSessionIds: pinned };
}

// Mirror the packed physical ID and project-key escaping over single UTF-16 code units.
function escapePathUnit(unit: string): string {
  return '~' + unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
}

function physicalSessionKey(raw: string): string {
  if (raw.length === 0) { throw new Error('invalid session id'); }
  if (raw === '.') { return '~002E'; }
  if (raw === '..') { return '~002E~002E'; }
  return raw.replace(UNSAFE_SEGMENT_UNIT, escapePathUnit);
}

function physicalProjectKey(cwd: string): string {
  if (cwd.length === 0) { return '_no-cwd'; }
  const readable: string = cwd.replace(CWD_SEPARATORS, '-')
    .replace(UNSAFE_SEGMENT_UNIT, escapePathUnit).replace(LEADING_DASHES, '');
  return '--' + (readable.length === 0 ? 'root' : readable.slice(0, 251)) + '--';
}

function physicalGeneration(name: string, compression: 'zstd' | 'none'): number | undefined {
  const suffix: string = compression === 'zstd' ? '.zstd' : '';
  if (!name.endsWith(suffix)) { return undefined; }
  const bare: string = name.slice(0, name.length - suffix.length);
  if (bare === 'session.jsonl') { return 0; }
  const match: RegExpExecArray | null = GENERATION_NAME.exec(bare);
  if (match === null) { return undefined; }
  const parsed: number = Number(match[1]);
  return isNatural(parsed) ? parsed : undefined;
}

function checkedHeaderFrame(input: Uint8Array, decoder: AuthorityZstdDecoder | undefined): Uint8Array {
  if (input.length < 6 || input[0] !== 40 || input[1] !== 181 || input[2] !== 47 ||
      input[3] !== 253 || decoder === undefined) {
    throw new Error('compressed header frame is unavailable');
  }
  const descriptor: number = input[4];
  if ((descriptor & 0x18) !== 0 || (descriptor & 3) !== 0) {
    throw new Error('unsupported compressed header frame');
  }
  const singleSegment: boolean = (descriptor & 0x20) !== 0;
  const sizeFlag: number = descriptor >>> 6;
  const sizeWidth: number = sizeFlag === 0 && !singleSegment ? 0 : 1 << sizeFlag;
  // The shipped async writer can emit a window descriptor with no content size.
  let offset: number = singleSegment ? 5 : 6;
  if (offset + sizeWidth > input.length) { throw new Error('truncated compressed header'); }
  let maximumOutput: number = HEADER_LIMIT;
  if (sizeWidth !== 0) {
    let declared: number = 0;
    for (let index: number = 0; index < sizeWidth; ++index) {
      declared += input[offset++] * Math.pow(256, index);
    }
    if (sizeFlag === 1) { declared += 256; }
    if (!isNatural(declared) || declared === 0 || declared > HEADER_LIMIT) {
      throw new Error('compressed header output budget exceeded');
    }
    maximumOutput = declared;
  }
  while (true) {
    if (offset + 3 > input.length) { throw new Error('truncated compressed block'); }
    const block: number = input[offset] + input[offset + 1] * 256 + input[offset + 2] * 65536;
    offset += 3;
    const type: number = (block >>> 1) & 3;
    if (type === 3) { throw new Error('invalid compressed block'); }
    offset += type === 1 ? 1 : block >>> 3;
    if (offset > input.length) { throw new Error('truncated compressed block'); }
    if ((block & 1) !== 0) { break; }
  }
  if ((descriptor & 4) !== 0) { offset += 4; }
  if (offset > input.length) { throw new Error('truncated compressed checksum'); }
  const frame: ArrayBuffer = new ArrayBuffer(offset);
  const target: Uint8Array = new Uint8Array(frame);
  target.set(input.subarray(0, offset));
  const text: Uint8Array = new Uint8Array(decoder.decodeChecked(frame, maximumOutput));
  if (text.length === 0 || text.length > maximumOutput || (sizeWidth !== 0 && text.length !== maximumOutput) ||
      text.indexOf(10) !== text.length - 1) {
    throw new Error('invalid compressed header framing');
  }
  return text.subarray(0, text.length - 1);
}

function headerLine(data: ArrayBuffer, compression: 'zstd' | 'none',
  decoder: AuthorityZstdDecoder | undefined): Uint8Array {
  if (data.byteLength > HEADER_LIMIT) { throw new Error('header read budget exceeded'); }
  const bytes: Uint8Array = new Uint8Array(data);
  if (compression === 'zstd') { return checkedHeaderFrame(bytes, decoder); }
  const end: number = bytes.indexOf(10);
  if (end <= 0) { throw new Error('invalid JSONL header framing'); }
  return bytes.subarray(0, end);
}

function selectedHeader(data: ArrayBuffer, compression: 'zstd' | 'none',
  decoder: AuthorityZstdDecoder | undefined, relative: string[]): AuthoritySessionHeader {
  const header: Object = decodeJson(headerLine(data, compression, decoder));
  if (!hasOnlyKeys(header, HEADER_KEYS) || getString(header, 'type') !== 'session' ||
      getNumber(header, 'version') !== SESSION_VERSION || !isNatural(getNumber(header, 'createdAt')) ||
      !isNatural(getNumber(header, 'delegationDepth')) || getBoolean(header, 'isSeeded') === undefined) {
    throw new Error('unsupported persisted session header');
  }
  const id: string = stringProperty(header, 'id');
  const cwd: string = hasOwnKey(header, 'cwd') ? stringProperty(header, 'cwd') : '';
  if (hasOwnKey(header, 'cwd') && !isAbsoluteLocalPath(cwd)) { throw new Error('invalid header cwd'); }
  if (hasOwnKey(header, 'parentSession')) { stringProperty(header, 'parentSession'); }
  if (hasOwnKey(header, 'agentPreset')) { stringProperty(header, 'agentPreset'); }
  if (hasOwnKey(header, 'origin') && getString(header, 'origin') !== 'subagent') {
    throw new Error('invalid session origin');
  }
  if (relative[1] !== physicalProjectKey(cwd) || relative[2] !== physicalSessionKey(id)) {
    throw new Error('persisted session path disagrees with its header');
  }
  // Current v4 stores title changes as events. The session resolver supplies the actual title.
  return { id, cwd, title: '', relative };
}

function safeEntryName(name: string): boolean {
  return name.length > 0 && name !== '.' && name !== '..' && !name.includes('\0') &&
    !name.includes('/') && !name.includes('\\');
}

function checkedEntries(entries: AuthorityEntry[], maximum: number): AuthorityEntry[] {
  if (entries.length > maximum) { throw new Error('persisted session enumeration budget exceeded'); }
  const names = new Set<string>();
  for (const entry of entries) {
    if (!safeEntryName(entry.name) || names.has(entry.name) ||
        (entry.kind !== AuthorityEntryKind.File && entry.kind !== AuthorityEntryKind.Directory)) {
      throw new Error('unsupported persisted entry');
    }
    names.add(entry.name);
  }
  return entries;
}

function pickCurrent(files: AuthorityEntry[], compression: 'zstd' | 'none'): string | undefined {
  const opposite: 'zstd' | 'none' = compression === 'zstd' ? 'none' : 'zstd';
  let selected: string | undefined;
  let highest: number = -1;
  for (const file of files) {
    if (physicalGeneration(file.name, opposite) !== undefined) { throw new Error('session encoding mismatch'); }
    const observed: number | undefined = physicalGeneration(file.name, compression);
    if (observed === undefined || observed <= highest) { continue; }
    if (file.kind !== AuthorityEntryKind.File) { throw new Error('invalid session generation kind'); }
    selected = file.name;
    highest = observed;
  }
  if (selected !== undefined && highest !== SESSION_VERSION) {
    throw new Error('unsupported persisted session generation');
  }
  return selected;
}

async function readCurrentHeader(options: AuthorityWorkspaceReadOptions, directory: string[]):
  Promise<AuthoritySessionHeader | undefined> {
  const files: AuthorityEntry[] = checkedEntries(await options.reader.list(directory), LEAF_LIMIT);
  const file: string | undefined = pickCurrent(files, options.compression);
  if (file === undefined) { return undefined; }
  const relative: string[] = directory.concat(file);
  const data: ArrayBuffer = await options.reader.readPrefix(relative, HEADER_LIMIT);
  return selectedHeader(data, options.compression, options.decoder, relative);
}

async function readHeaders(options: AuthorityWorkspaceReadOptions): Promise<Map<string, AuthoritySessionHeader>> {
  const reader: AuthorityFileReader = options.reader;
  const headers = new Map<string, AuthoritySessionHeader>();
  const projects: AuthorityEntry[] = checkedEntries(await reader.list(['sessions']), PROJECT_LIMIT);
  let directoriesRead: number = 0;
  for (const project of projects) {
    if (project.kind !== AuthorityEntryKind.Directory) { continue; }
    const directories: AuthorityEntry[] = checkedEntries(
      await reader.list(['sessions', project.name]), SESSION_DIRECTORY_LIMIT);
    for (const directory of directories) {
      if (directory.kind === AuthorityEntryKind.File) {
        if (directory.name.endsWith('.jsonl') || directory.name.endsWith('.jsonl.zstd')) {
          throw new Error('obsolete flat session storage');
        }
        continue;
      }
      ++directoriesRead;
      if (directoriesRead > SESSION_DIRECTORY_LIMIT) { throw new Error('session scan budget exceeded'); }
      const header: AuthoritySessionHeader | undefined = await readCurrentHeader(options,
        ['sessions', project.name, directory.name]);
      if (header === undefined) { continue; }
      if (headers.has(header.id)) { throw new Error('duplicate persisted session identity'); }
      headers.set(header.id, header);
    }
  }
  return headers;
}

async function confirmDirectory(options: AuthorityWorkspaceReadOptions,
  witnessed: Map<string, AuthorityDirectoryWitness>, path: string): Promise<AuthorityDirectoryWitness> {
  const previous: AuthorityDirectoryWitness | undefined = witnessed.get(path);
  if (previous !== undefined) { return previous; }
  const next: AuthorityDirectoryWitness | undefined = await options.cwdResolver.resolveAuthorizedDirectory(path);
  if (next === undefined || !isAbsoluteLocalPath(next.canonical)) { throw new Error('cwd is unverified'); }
  witnessed.set(path, next);
  return next;
}

async function workspaceProjection(options: AuthorityWorkspaceReadOptions, before: AuthorityWorkspaceBaseline,
  headers: Map<string, AuthoritySessionHeader>, witnessed: Map<string, AuthorityDirectoryWitness>):
  Promise<AuthorityWorkspaceBaseline> {
  const items: AuthorityWorkspaceRow[] = [];
  for (const item of before.items) {
    const workspace: AuthorityDirectoryWitness = await confirmDirectory(options, witnessed, item.path);
    if (workspace.canonical !== item.path) { throw new Error('workspace path changed'); }
    const sessionIds: string[] = [];
    for (const id of item.sessionIds) {
      const header: AuthoritySessionHeader | undefined = headers.get(id);
      if (header === undefined || header.cwd.length === 0) { continue; }
      const cwd: AuthorityDirectoryWitness = await confirmDirectory(options, witnessed, header.cwd);
      if (cwd.canonical === item.path) { sessionIds.push(id); }
    }
    const projected: AuthorityWorkspaceRow = {
      workspaceId: item.workspaceId, path: item.path, title: item.title, sessionIds,
      createdAt: item.createdAt, updatedAt: item.updatedAt,
    };
    items.push(projected);
  }
  return { items, archivedSessionIds: before.archivedSessionIds, pinnedSessionIds: before.pinnedSessionIds };
}

async function stillValid(options: AuthorityWorkspaceReadOptions, owner: AuthorityOwnerKey,
  lease: AuthorityOwnerLease, directories: Map<string, AuthorityDirectoryWitness>): Promise<boolean> {
  try {
    if (lease.owner.origin !== owner.origin || lease.owner.scope !== owner.scope ||
        options.reader.scope !== owner.scope || !await options.fence.isCurrent(lease) ||
        !await options.reader.verify()) { return false; }
    for (const directory of directories.values()) {
      if (!await directory.confirm()) { return false; }
    }
    return await options.fence.isCurrent(lease);
  } catch (_) {
    return false;
  }
}

function isLocalOwner(options: AuthorityWorkspaceReadOptions, owner: AuthorityOwnerKey): boolean {
  return LOCAL_ORIGIN.test(owner.origin) && owner.scope.length > 0 && options.reader.scope === owner.scope &&
    (options.compression === 'zstd' || options.compression === 'none');
}

async function beginOwnedRead(options: AuthorityWorkspaceReadOptions, owner: AuthorityOwnerKey):
  Promise<AuthorityOwnerLease | undefined> {
  if (!isLocalOwner(options, owner)) { return undefined; }
  const lease: AuthorityOwnerLease | undefined = await options.fence.begin(owner);
  if (lease === undefined || lease.owner.origin !== owner.origin || lease.owner.scope !== owner.scope ||
      !await options.fence.isCurrent(lease)) { return undefined; }
  return lease;
}

async function ungroupedSessionHeader(options: AuthorityWorkspaceReadOptions, sessionId: string):
  Promise<AuthoritySessionHeader | undefined> {
  const key: string = physicalSessionKey(sessionId);
  const projects: AuthorityEntry[] = checkedEntries(await options.reader.list(['sessions']), PROJECT_LIMIT);
  let directory: string[] | undefined;
  for (const project of projects) {
    if (project.kind !== AuthorityEntryKind.Directory || !await options.reader.hasSessionDirectory(project.name, key)) {
      continue;
    }
    if (directory !== undefined) { return undefined; }
    directory = ['sessions', project.name, key];
  }
  if (directory === undefined) { return undefined; }
  const header: AuthoritySessionHeader | undefined = await readCurrentHeader(options, directory);
  return header?.id === sessionId ? header : undefined;
}

async function selectedWorkspaceSession(options: AuthorityWorkspaceReadOptions, domain: AuthorityWorkspaceBaseline,
  sessionId: string, directories: Map<string, AuthorityDirectoryWitness>): Promise<AuthorityWorkspaceSelectedSession | undefined> {
  if (!sessionId || domain.archivedSessionIds.includes(sessionId)) { return undefined; }
  const workspace: AuthorityWorkspaceRow | undefined = domain.items.find((row: AuthorityWorkspaceRow): boolean =>
    row.sessionIds.includes(sessionId));
  if (workspace !== undefined) {
    const witness: AuthorityDirectoryWitness = await confirmDirectory(options, directories, workspace.path);
    if (witness.canonical !== workspace.path) { return undefined; }
    const header: AuthoritySessionHeader | undefined = await readCurrentHeader(options,
      ['sessions', physicalProjectKey(workspace.path), physicalSessionKey(sessionId)]);
    if (header?.id !== sessionId || header.cwd !== workspace.path) { return undefined; }
    return { workspaceId: workspace.workspaceId, header: header };
  }

  const header: AuthoritySessionHeader | undefined = await ungroupedSessionHeader(options, sessionId);
  // The live Host excludes sessions without a working directory.
  if (header === undefined || !header.cwd) { return undefined; }
  const witness: AuthorityDirectoryWitness = await confirmDirectory(options, directories, header.cwd);
  if (witness.canonical !== header.cwd) { return undefined; }
  return { workspaceId: '', header: header };
}

export async function readDirectStartupWorkspace(options: AuthorityWorkspaceReadOptions, sessionId: string,
  workspaceReady?: (groups: AuthorityWorkspaceGroup[]) => void):
  Promise<AuthorityWorkspaceStartupCandidate | undefined> {
  try {
    const owner: AuthorityOwnerKey = { origin: options.owner.origin, scope: options.owner.scope };
    const lease: AuthorityOwnerLease | undefined = await beginOwnedRead(options, owner);
    if (lease === undefined) { return undefined; }
    const raw: ArrayBuffer = await options.reader.readFile(['storages', 'workspace.json'], DOMAIN_LIMIT);
    const domain: AuthorityWorkspaceBaseline = readDomain(raw);
    const directories = new Map<string, AuthorityDirectoryWitness>();
    const groups: AuthorityWorkspaceGroup[] = [];
    for (const item of domain.items) {
      groups.push({ id: item.workspaceId, title: item.title, sessionIds: [] });
    }
    if (workspaceReady !== undefined && groups.length > 0) {
      if (!await stillValid(options, owner, lease, directories)) { return undefined; }
      workspaceReady(groups);
    }

    let selected: AuthorityWorkspaceSelectedSession | undefined;
    try { selected = await selectedWorkspaceSession(options, domain, sessionId, directories); }
    catch (_) { /* The workspace registry can render before this session is available. */ }
    if (selected === undefined) { directories.clear(); }
    if ((groups.length === 0 && selected === undefined) || !await stillValid(options, owner, lease, directories)) {
      return undefined;
    }
    const candidate: AuthorityWorkspaceStartupCandidate = {
      groups: groups, selected: selected,
      confirm: (): Promise<boolean> => stillValid(options, owner, lease, directories),
    };
    return candidate;
  } catch (_) {
    return undefined;
  }
}

export async function readDirectWorkspace(options: AuthorityWorkspaceReadOptions):
  Promise<AuthorityWorkspaceCandidate | undefined> {
  try {
    const owner: AuthorityOwnerKey = { origin: options.owner.origin, scope: options.owner.scope };
    const lease: AuthorityOwnerLease | undefined = await beginOwnedRead(options, owner);
    if (lease === undefined) { return undefined; }
    const raw: ArrayBuffer = await options.reader.readFile(['storages', 'workspace.json'], DOMAIN_LIMIT);
    const domain: AuthorityWorkspaceBaseline = readDomain(raw);
    const selected: Map<string, AuthoritySessionHeader> = await readHeaders(options);
    const directories = new Map<string, AuthorityDirectoryWitness>();
    const baseline: AuthorityWorkspaceBaseline = await workspaceProjection(options, domain, selected, directories);
    if (!await stillValid(options, owner, lease, directories)) { return undefined; }
    const headers: AuthoritySessionHeader[] = [];
    for (const header of selected.values()) { headers.push(header); }
    const groups: AuthorityWorkspaceGroup[] = [];
    for (const item of baseline.items) {
      const group: AuthorityWorkspaceGroup = { id: item.workspaceId, title: item.title, sessionIds: item.sessionIds };
      groups.push(group);
    }
    const receipt: AuthorityWorkspaceReceipt = { formatVersion: UNIT_VERSION, headerVersion: SESSION_VERSION,
      headerCount: headers.length, workspaceCount: groups.length };
    const result: AuthorityWorkspaceCandidate = {
      source: 'authoritative-persistence', owner, baseline, groups, receipt, headers,
      confirm: (): Promise<boolean> => stillValid(options, owner, lease, directories),
    };
    return result;
  } catch (_) {
    return undefined;
  }
}
