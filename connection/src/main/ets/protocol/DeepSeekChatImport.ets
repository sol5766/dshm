import { util } from '@kit.ArkTS';
import lazy { rcp } from '@kit.RemoteCommunicationKit';
import { RemoteFailure, rpcFail, rpcOkVoid } from './RpcTypes';
import type { RpcResult } from './RpcTypes';
import type { RpcCancellation } from './Types';
import type { ChatImportReader } from './DeepSeekChatImportFile';

export interface ChatImportClient {
  version: string;
  locale: string;
  timezoneOffsetSeconds: number;
}

interface ChatImportAccountBody {
  workspaceId: string;
  client: ChatImportClient;
}

/** Created by Connection only. Never accepted from the UI. */
export interface ChatImportBinding {
  origin: string;
  cookie: string;
  generation: RpcCancellation;
  cancel: RpcCancellation;
  current: () => boolean;
}

const MAX_LINE_BYTES: number = 8 * 1024 * 1024;
const MAX_ANSWER_BYTES: number = 16 * 1024 * 1024;
const MAX_LINES: number = 32768;

function transferFailure(status: number = 0): RpcResult {
  return rpcFail(new RemoteFailure(status > 0 ? 'resource/http' : 'carrier/transport',
    'chat-import-transfer-failed', '', status));
}

/** Buffer at most one UTF-8 line, splitting on LF before decoding so a chunk may end mid-character. */
class ChatImportLines {
  private buffer: Uint8Array = new Uint8Array(1024);
  private used: number = 0;
  private total: number = 0;
  private count: number = 0;

  take(chunk: ArrayBuffer, accept: (line: string) => boolean): boolean {
    this.total += chunk.byteLength;
    if (this.total > MAX_ANSWER_BYTES) { return false; }
    const bytes = new Uint8Array(chunk);
    let start = 0;
    while (start < bytes.length) {
      const lf = bytes.indexOf(10, start);
      const end = lf < 0 ? bytes.length : lf;
      const size = this.used + end - start;
      if (size > MAX_LINE_BYTES) { return false; }
      if (size > this.buffer.length) {
        const next = new Uint8Array(Math.min(MAX_LINE_BYTES, Math.max(size, this.buffer.length * 2)));
        next.set(this.buffer.subarray(0, this.used));
        this.buffer = next;
      }
      this.buffer.set(bytes.subarray(start, end), this.used);
      this.used = size;
      if (lf < 0) { break; }
      if (++this.count > MAX_LINES || this.used === 0) { return false; }
      const line = util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(this.buffer.subarray(0, this.used));
      if (!accept(line)) { return false; }
      this.used = 0;
      start = lf + 1;
    }
    return true;
  }

  complete(): boolean {
    return this.count > 0 && this.used === 0;
  }
}

class ChatArchiveStream implements rcp.ReadStream {
  private readonly source: ChatImportReader;
  private readonly current: () => boolean;
  private readonly bytes: number;
  private readBytes: number = 0;

  constructor(source: ChatImportReader, bytes: number, current: () => boolean) {
    this.source = source;
    this.bytes = bytes;
    this.current = current;
  }

  async read(buffer: ArrayBuffer): Promise<number> {
    if (!this.current()) { throw new Error('chat-import-cancelled'); }
    if (this.readBytes === this.bytes) { return 0; }
    let count = 0;
    try { count = await this.source.read(buffer); } catch (_) { throw new Error('chat-import-read-failed'); }
    if (!this.current() || !Number.isSafeInteger(count) || count <= 0 || count > buffer.byteLength ||
      count > this.bytes - this.readBytes) {
      throw new Error('chat-import-read-failed');
    }
    this.readBytes += count;
    return count;
  }
}

function ndjson(headers: rcp.ResponseHeaders): boolean {
  const mime = headers['content-type'] ?? headers['Content-Type'];
  return typeof mime === 'string' && mime.split(';')[0].trim().toLowerCase() === 'application/x-ndjson';
}

function validMetadata(client: ChatImportClient): boolean {
  const safe = new RegExp('^[\\x20-\\x7e]{0,64}$');
  return typeof client.version === 'string' && typeof client.locale === 'string' &&
    safe.test(client.version) && safe.test(client.locale) && Number.isSafeInteger(client.timezoneOffsetSeconds);
}

/**
 * This Host operation creates fresh Sessions. Never follow redirects, rebind, retry, or include wire
 * text in errors. A successful return only confirms a complete transport; the caller checks outcome.
 */
export async function sendChatImport(binding: ChatImportBinding | undefined, workspaceId: string,
  reader: ChatImportReader | undefined, bytes: number, client: ChatImportClient | undefined,
  onProgress: (sent: number) => void,
  onLine: (line: string) => boolean): Promise<RpcResult> {
  if (binding === undefined || !binding.current() || typeof workspaceId !== 'string' ||
    workspaceId.length === 0 || workspaceId.length > 512 ||
    workspaceId.includes('\0') || !Number.isSafeInteger(bytes) || bytes < 0) { return transferFailure(); }
  const owner = binding;
  let closed = false;
  const current = (): boolean => !closed && !owner.cancel.cancelled && !owner.generation.cancelled && owner.current();
  let session: rcp.Session | undefined;
  let unwatchCancel: (() => void) | undefined;
  let unwatchGeneration: (() => void) | undefined;
  try {
    const archive = reader !== undefined;
    if ((archive && bytes === 0) || (!archive && bytes !== 0)) { return transferFailure(); }
    const headers: Record<string, string> = {
      'cookie': owner.cookie,
      'accept': 'application/x-ndjson',
      'content-type': archive ? 'application/octet-stream' : 'application/json'
    };
    let url: string;
    let content: rcp.RequestContent;
    if (reader !== undefined) {
      url = owner.origin + '/api/deepseek-chat-import/archive?workspaceId=' + encodeURIComponent(workspaceId);
      headers['content-length'] = String(bytes);
      content = new rcp.UploadFromStream(new ChatArchiveStream(reader, bytes, current));
    } else {
      if (client === undefined || !validMetadata(client)) { return transferFailure(); }
      url = owner.origin + '/api/deepseek-chat-import/account';
      const message: ChatImportAccountBody = { workspaceId: workspaceId, client: {
        version: client.version, locale: client.locale, timezoneOffsetSeconds: client.timezoneOffsetSeconds
      } };
      content = JSON.stringify(message);
    }
    const lines = new ChatImportLines();
    let status = 0;
    let verifiedType = false;
    let sent = 0;
    // Some carriers announce the HTTP status only at completion. Hold bounded lines until
    // both the HTTP 200 and NDJSON content type are established.
    const pending: string[] = [];
    const deliver = (line: string): boolean => current() && onLine(line) && current();
    const flush = (): boolean => {
      for (const line of pending) { if (!deliver(line)) { return false; } }
      pending.length = 0;
      return true;
    };
    const receive = (line: string): boolean => {
      if (status !== 200 || !verifiedType) { pending.push(line); return true; }
      return (pending.length === 0 || flush()) && deliver(line);
    };
    let interrupt: () => void = (): void => {};
    const interrupted = new Promise<rcp.Response | undefined>((resolve): void => {
      interrupt = (): void => { resolve(undefined); };
    });
    session = rcp.createSession();
    const transport = session;
    let request: rcp.Request | undefined;
    const stop = (): void => {
      if (closed) { return; }
      closed = true;
      interrupt();
      try { transport.cancel(request); } catch (_) {}
    };
    const options: rcp.Configuration = {
      transfer: { autoRedirect: false, timeout: { connectMs: 15000, transferMs: 30 * 60 * 1000 } },
      tracing: { httpEventsHandler: {
        onStatusCodeReceive: (code: number): void => { if (current()) { status = code; } },
        onHeaderReceive: (received: rcp.ResponseHeaders): void => { if (current()) { verifiedType = ndjson(received); } },
        onUploadProgress: (_total: number, uploaded: number): void => {
          if (archive && current() && Number.isSafeInteger(uploaded) && uploaded > sent && uploaded <= bytes) {
            sent = uploaded;
            try { onProgress(sent); } catch (_) { stop(); }
          }
        },
        onDataReceive: (chunk: ArrayBuffer): void => {
          if (!current() || status >= 300) { return; }
          try { if (!lines.take(chunk, receive)) { stop(); } } catch (_) { stop(); }
        }
      } }
    };
    request = new rcp.Request(url, 'POST', headers, content, undefined, undefined, options);
    unwatchCancel = owner.cancel.watch(stop);
    unwatchGeneration = owner.generation.watch(stop);
    if (!current()) { return transferFailure(); }
    const response = await Promise.race<rcp.Response | undefined>([transport.fetch(request), interrupted]);
    if (!current() || response === undefined) { return transferFailure(); }
    if (response.statusCode !== 200) { return transferFailure(response.statusCode); }
    if (!ndjson(response.headers) || !lines.complete() || !flush() || !current()) { return transferFailure(); }
    return rpcOkVoid();
  } catch (_) {
    return transferFailure();
  } finally {
    closed = true;
    unwatchCancel?.();
    unwatchGeneration?.();
    try { session?.close(); } catch (_) {}
  }
}
