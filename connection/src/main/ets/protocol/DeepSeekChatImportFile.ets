import { fileIo as fs } from '@kit.CoreFileKit';

/** Reads the next part of a single user-selected file. Zero denotes EOF. */
export interface ChatImportReader {
  read(buffer: ArrayBuffer): Promise<number>;
}

export interface ChatImportFile extends ChatImportReader {
  readonly name: string;
  readonly bytes: number;
  readonly finished: boolean;
  close(): Promise<void>;
}

class SelectedChatArchive implements ChatImportFile {
  readonly name: string;
  readonly bytes: number;
  private readonly file: fs.File;
  private readonly modified: number;
  private consumed: number = 0;
  private pending?: Promise<number>;
  private closing?: Promise<void>;

  constructor(file: fs.File, info: fs.Stat) {
    this.file = file;
    this.bytes = info.size;
    this.modified = info.mtime;
    let name = '';
    try { name = file.name; } catch (_) {}
    this.name = /[\\/\u0000-\u001f\u007f]/.test(name) ? '' : name;
  }

  get finished(): boolean { return this.consumed === this.bytes; }

  private async verify(): Promise<void> {
    const latest = await fs.stat(this.file.fd);
    if (!latest.isFile() || latest.size !== this.bytes || latest.mtime !== this.modified) {
      throw new Error('chat-import-file-changed');
    }
  }

  private async next(buffer: ArrayBuffer): Promise<number> {
    if (this.consumed === 0) { await this.verify(); }
    if (this.closing !== undefined) { throw new Error('chat-import-file-closed'); }
    const length = Math.min(buffer.byteLength, this.bytes - this.consumed);
    const count = await fs.read(this.file.fd, buffer, { length: length });
    if (!Number.isSafeInteger(count) || count <= 0 || count > length) {
      throw new Error('chat-import-short-read');
    }
    if (this.consumed + count === this.bytes) { await this.verify(); }
    this.consumed += count;
    return count;
  }

  async read(buffer: ArrayBuffer): Promise<number> {
    if (this.closing !== undefined || this.pending !== undefined || buffer.byteLength === 0) {
      throw new Error('chat-import-file-unavailable');
    }
    if (this.finished) { return 0; }
    this.pending = this.next(buffer);
    try { return await this.pending; }
    catch (_) { throw new Error('chat-import-read-failed'); }
    finally { this.pending = undefined; }
  }

  private async release(): Promise<void> {
    // Do not close an fd while its outstanding asynchronous read can still use it.
    try { await this.pending; } catch (_) {}
    try { await fs.close(this.file); } catch (_) {}
  }

  close(): Promise<void> {
    if (this.closing === undefined) { this.closing = this.release(); }
    return this.closing;
  }
}

/** The caller owns this descriptor until cancellation, replacement or transfer completion. */
export async function openChatImportFile(uri: string, maxBytes: number, onTooLarge?: () => void): Promise<ChatImportFile | undefined> {
  if (!uri.startsWith('file://') || uri.includes('\0') || !Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    return undefined;
  }
  let file: fs.File | undefined;
  try {
    file = await fs.open(uri, fs.OpenMode.READ_ONLY);
    const info = await fs.stat(file.fd);
    if (info.isFile() && Number.isSafeInteger(info.size) && info.size > 0 && info.size <= maxBytes) {
      return new SelectedChatArchive(file, info);
    }
    if (info.isFile() && Number.isSafeInteger(info.size) && info.size > maxBytes) { onTooLarge?.(); }
  } catch (_) {}
  if (file !== undefined) {
    try { await fs.close(file); } catch (_) {}
  }
  return undefined;
}
