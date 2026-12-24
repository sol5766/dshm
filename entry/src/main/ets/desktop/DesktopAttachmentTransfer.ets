import { common } from '@kit.AbilityKit';
import { unifiedDataChannel, uniformTypeDescriptor } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { fileIo } from '@kit.CoreFileKit';
import { getString, randomUuid } from 'connection';
import { SESSION_ATTACHMENT_ENDPOINT } from 'dshcompat';
import { mimeTypeForName, safeDownloadName, saveCachedDownload, uriFromPath } from 'platform';
import type { DesktopMediaAttachment } from './DesktopAttachments';
import type { DesktopHostActions } from './DesktopHostActions';
import { copyDesktopImageBytes, copyDesktopStagedImage } from './DesktopReferenceActions';

const DRAG_FILE_LIFETIME: number = 5 * 60 * 1000;
const DRAG_RECEIVER_GRACE: number = 15000;
const DRAG_ROOT: string = '/assistant-image-drag';
const DRAG_DIRECTORY_ID: RegExp = new RegExp('^[0-9a-f-]{36}$', 'i');

export enum DesktopAttachmentAction {
  COPY = 'copy',
  DOWNLOAD = 'download',
  REVEAL = 'reveal'
}

export interface DesktopImageOriginal {
  bytes: ArrayBuffer;
  name: string;
  mediaType: string;
}

export interface DesktopStagedImageOriginal {
  name: string;
  mediaType: string;
}

export type DesktopImageReveal = (context: common.Context) => boolean;

export interface DesktopImageTransferSource {
  current: () => boolean;
  read: () => Promise<DesktopImageOriginal | undefined>;
  writeOriginal?: (destinationFd: number, active: () => boolean) => Promise<DesktopStagedImageOriginal | undefined>;
  copyFromStagedFile?: boolean;
  prepareDrag?: (ui: UIContext) => Promise<void>;
  resolveReveal?: () => Promise<DesktopImageReveal | undefined>;
}

interface DesktopAttachmentDragFile {
  directory: string;
  path: string;
  uri: string;
  name: string;
  mediaType: string;
  expiresAt: number;
  cleanup: number;
}

export async function readDesktopAttachmentBytes(host: DesktopHostActions | undefined, sessionId: string,
  row: DesktopMediaAttachment): Promise<ArrayBuffer | undefined> {
  if (host === undefined || !sessionId || row.reference === undefined) { return undefined; }
  const responseLimit = row.bytes > 0 ? Math.min(100 * 1024 * 1024, Math.ceil(row.bytes / 3) * 4 + 4096) : undefined;
  const result = await host.call(SESSION_ATTACHMENT_ENDPOINT, { 'sessionId': sessionId, 'attachment': row.reference },
    30000, responseLimit);
  const data = result.ok ? getString(result.value, 'data') : undefined;
  if (!data) { return undefined; }
  const bytes = await new util.Base64Helper().decode(data);
  if (!bytes.byteLength || (row.bytes > 0 && bytes.byteLength !== row.bytes)) { return undefined; }
  const array = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(array).set(bytes);
  return array;
}

export function desktopAttachmentImageTransfer(host: DesktopHostActions, sessionId: string, row: DesktopMediaAttachment,
  current: () => boolean): DesktopImageTransferSource {
  return { current: current, read: async (): Promise<DesktopImageOriginal | undefined> => {
    const bytes = await readDesktopAttachmentBytes(host, sessionId, row);
    return bytes === undefined ? undefined : { bytes: bytes, name: row.name,
      mediaType: getString(row.reference, 'mediaType') ?? mimeTypeForName(row.name) };
  } };
}

async function stageAttachment(path: string, source: DesktopImageTransferSource): Promise<DesktopStagedImageOriginal | undefined> {
  if (!source.current()) { return undefined; }
  const file = await fileIo.open(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC);
  try {
    if (!source.current()) { return undefined; }
    if (source.writeOriginal !== undefined) { return await source.writeOriginal(file.fd, source.current); }
    const original = await source.read();
    if (original === undefined || !source.current()) { return undefined; }
    if (await fileIo.write(file.fd, original.bytes) !== original.bytes.byteLength) {
      throw new Error('Image snapshot incomplete');
    }
    return { name: original.name, mediaType: original.mediaType };
  } finally {
    await fileIo.close(file);
  }
}

/** Expose the verified staged original to the native decoder for the duration of a read. */
export async function withDesktopStagedImage<T>(context: common.Context, source: DesktopImageTransferSource,
  read: (fd: number) => Promise<T | undefined>): Promise<T | undefined> {
  if (source.writeOriginal === undefined || !source.current()) { return undefined; }
  const path = context.cacheDir + '/assistant-image-read-' + randomUuid();
  try {
    const original = await stageAttachment(path, source);
    if (original === undefined || !source.current()) { return undefined; }
    const file = await fileIo.open(path, fileIo.OpenMode.READ_ONLY);
    try {
      return source.current() ? await read(file.fd) : undefined;
    } finally {
      await fileIo.close(file);
    }
  } finally {
    await fileIo.unlink(path).catch((): void => {});
  }
}

export async function runDesktopAttachmentAction(context: common.Context, source: DesktopImageTransferSource,
  action: DesktopAttachmentAction, reveal?: DesktopImageReveal): Promise<boolean> {
  if (!source.current()) { return false; }
  if (action === DesktopAttachmentAction.REVEAL) {
    if (reveal === undefined || !reveal(context)) { throw new Error('Image location unavailable'); }
    return true;
  }
  if (action === DesktopAttachmentAction.COPY) {
    if (source.copyFromStagedFile === true) {
      const copied = await withDesktopStagedImage<boolean>(context, source, (fd: number): Promise<boolean> =>
        copyDesktopStagedImage(fd, source.current));
      if (!source.current()) { return false; }
      if (copied !== true) { throw new Error('Original image unavailable'); }
      return true;
    }
    const original = await source.read();
    if (!source.current()) { return false; }
    if (original === undefined) { throw new Error('Original image unavailable'); }
    await copyDesktopImageBytes(original.bytes, source.current);
    return source.current();
  }
  const cache = context.cacheDir + '/assistant-image-' + randomUuid();
  try {
    const original = await stageAttachment(cache, source);
    if (!source.current()) { return false; }
    if (original === undefined) { throw new Error('Original image unavailable'); }
    return (await saveCachedDownload(context, cache, original.name, source.current)).length > 0;
  } finally {
    await fileIo.unlink(cache).catch((): void => {});
  }
}

async function removeDragFile(directory: string, file: string): Promise<void> {
  if (file) { await fileIo.unlink(file).catch((): void => {}); }
  await fileIo.rmdir(directory).catch((): void => {});
}

async function pruneDragFiles(root: string): Promise<void> {
  try {
    const directories = await fileIo.listFile(root);
    const before = Math.floor((Date.now() - DRAG_FILE_LIFETIME) / 1000);
    for (const name of directories) {
      if (!DRAG_DIRECTORY_ID.test(name)) { continue; }
      const path = root + '/' + name;
      const stat = await fileIo.stat(path).catch((): undefined => undefined);
      if (stat?.isDirectory() && stat.mtime < before) { await fileIo.rmdir(path).catch((): void => {}); }
    }
  } catch (_) {}
}

function attachmentDragData(file: DesktopAttachmentDragFile): unifiedDataChannel.UnifiedData {
  const item = new unifiedDataChannel.File();
  item.uri = file.uri;
  item.details = { 'name': file.name, 'type': file.mediaType || mimeTypeForName(file.name) };
  return new unifiedDataChannel.UnifiedData(item);
}

function discardPreparedDrag(file: DesktopAttachmentDragFile): void {
  clearTimeout(file.cleanup);
  removeDragFile(file.directory, file.path);
}

async function loadAttachmentDrag(context: common.Context, source: DesktopImageTransferSource):
  Promise<DesktopAttachmentDragFile | null> {
  if (!source.current()) { return null; }
  let directory = '';
  let path = '';
  let exposed = false;
  try {
    const root = context.cacheDir + DRAG_ROOT;
    await fileIo.mkdir(root, true).catch(async (): Promise<void> => {
      if (!(await fileIo.stat(root)).isDirectory()) { throw new Error('Image drag directory unavailable'); }
    });
    pruneDragFiles(root);
    directory = root + '/' + randomUuid();
    await fileIo.mkdir(directory);
    const staged = directory + '/.original';
    const original = await stageAttachment(staged, source);
    if (original === undefined || !source.current()) { return null; }
    const name = safeDownloadName(original.name);
    path = directory + '/' + name;
    await fileIo.rename(staged, path);
    const uri = source.current() ? uriFromPath(path) : '';
    if (!uri) { return null; }
    const cleanup = setTimeout((): void => { removeDragFile(directory, path); }, DRAG_FILE_LIFETIME);
    exposed = true;
    return { directory: directory, path: path, uri: uri, name: name, mediaType: original.mediaType,
      expiresAt: Date.now() + DRAG_FILE_LIFETIME, cleanup: cleanup };
  } catch (_) {
    return null;
  } finally {
    if (!exposed && directory) { await removeDragFile(directory, path); }
  }
}

/** A large original must be ready before a different app asks the system for its URI. */
export class DesktopPreparedAttachmentDrag {
  private generation: number = 0;
  private pending?: Promise<boolean>;
  private file?: DesktopAttachmentDragFile;
  private current?: () => boolean;
  private handedToReceiver: boolean = false;

  ready(): boolean {
    return this.file !== undefined && this.current?.() === true && Date.now() + DRAG_RECEIVER_GRACE < this.file.expiresAt;
  }

  prepare(context: common.Context, source: DesktopImageTransferSource): Promise<boolean> {
    if (!source.current()) { return Promise.resolve(false); }
    if (this.ready()) { return Promise.resolve(true); }
    if (this.pending !== undefined) { return this.pending; }
    this.clear();
    const generation = this.generation;
    const current = (): boolean => generation === this.generation && source.current();
    const guarded: DesktopImageTransferSource = { current: current, read: source.read, writeOriginal: source.writeOriginal };
    this.pending = loadAttachmentDrag(context, guarded).then((file: DesktopAttachmentDragFile | null): boolean => {
      if (generation === this.generation) { this.pending = undefined; }
      if (file === null) { return false; }
      if (!current()) { discardPreparedDrag(file); return false; }
      this.file = file;
      this.current = current;
      return true;
    });
    return this.pending;
  }

  start(event: DragEvent): boolean {
    const file = this.file;
    if (file === undefined || !this.ready()) { return false; }
    event.setData(attachmentDragData(file));
    this.handedToReceiver = true;
    return true;
  }

  clear(): void {
    this.generation++;
    if (this.file !== undefined && !this.handedToReceiver) { discardPreparedDrag(this.file); }
    this.file = undefined;
    this.current = undefined;
    this.pending = undefined;
    this.handedToReceiver = false;
  }
}

export function startDesktopAttachmentDrag(event: DragEvent, context: common.Context,
  source: DesktopImageTransferSource): void {
  const types = new Set<string>([uniformTypeDescriptor.UniformDataType.FILE, uniformTypeDescriptor.UniformDataType.FILE_URI]);
  const boundedRead: DesktopImageTransferSource = { current: source.current, read: source.read };
  let pending: Promise<unifiedDataChannel.UnifiedData | null> | undefined;
  const options: unifiedDataChannel.DataLoadParams = {
    dataLoadInfo: { types: types, recordCount: 1 },
    loadHandler: (): null => null,
    delayedDataLoadHandler: (): Promise<unifiedDataChannel.UnifiedData | null> => {
      if (!source.current()) { return Promise.resolve(null); }
      pending ??= loadAttachmentDrag(context, boundedRead).then((file: DesktopAttachmentDragFile | null):
        unifiedDataChannel.UnifiedData | null => file === null ? null : attachmentDragData(file));
      return pending;
    }
  };
  event.setDataLoadParams(options);
}
