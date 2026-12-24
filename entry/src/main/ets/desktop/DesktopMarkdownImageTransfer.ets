import type { common } from '@kit.AbilityKit';
import { url } from '@kit.ArkTS';
import { fileIo } from '@kit.CoreFileKit';
import { http } from '@kit.NetworkKit';
import { getBoolean, getField, getNumber, getRecord, getString, parseJson } from 'connection';
import { WORKSPACE_FILES_STAT_ENDPOINT } from 'dshcompat';
import { mimeTypeForName, openFileLocation, safeDownloadName } from 'platform';
import type { DesktopImageOriginal, DesktopImageReveal, DesktopImageTransferSource,
  DesktopStagedImageOriginal } from './DesktopAttachmentTransfer';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopMarkdownImageSource } from './DesktopMarkdownImageModel';

const IMAGE_BYTE_LIMIT: number = 16 * 1024 * 1024;
const ORIGINAL_IMAGE_BYTE_LIMIT: number = 32 * 1024 * 1024;
const ORIGINAL_IMAGE_WINDOW: number = 2 * 1024 * 1024;
const ORIGINAL_IMAGE_TRANSFER_TIME_MS: number = 45000;
const WORKSPACE_WINDOW_TIME_MS: number = 15000;
const HTTP_TRANSFER_TIME_MS: number = 30000;
const HTTP_CONNECT_TIME_MS: number = 10000;
const HTTP_REDIRECT_LIMIT: number = 5;
const INVALID_CONTROL: RegExp = new RegExp('[\\u0000-\\u001f\\u007f]');
const HTTP_LENGTH: RegExp = new RegExp('^[0-9]+$');
const HTTP_CONTENT_RANGE: RegExp = new RegExp('^bytes ([0-9]+)-([0-9]+)/([0-9]+)$', 'i');
const HTTP_STRONG_ETAG: RegExp = new RegExp('^"[\\x21\\x23-\\x7e\\x80-\\xff]*"$');
let remoteInitialImageWork: Promise<void> = Promise.resolve();

interface DesktopMarkdownImageHop {
  redirect?: string;
  response?: http.HttpResponse;
}

interface DesktopMarkdownImageResponse {
  address: string;
  response: http.HttpResponse;
}

interface DesktopMarkdownHttpImageRange {
  offset: number;
  length: number;
  etag?: string;
}

interface DesktopMarkdownHttpImagePage {
  bytes: ArrayBuffer;
  end: number;
  total: number;
  etag: string;
  original: DesktopStagedImageOriginal;
}

interface DesktopMarkdownHttpImageStage {
  address: string;
  offset: number;
  total: number;
  original: DesktopStagedImageOriginal;
  etag: string;
}

interface DesktopMarkdownWorkspaceImageIdentity {
  absolutePath: string;
  version: string;
  bytes: number;
  original: DesktopStagedImageOriginal;
}

export interface DesktopMarkdownWorkspaceImageProbe {
  bytes: number;
  name: string;
  mediaType: string;
  oversized: boolean;
}

function fileNameOf(path: string): string {
  const start = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1;
  return path.slice(start);
}

function imageMediaType(value: string): string { return value.split(';', 1)[0].trim().toLowerCase(); }

function imageExtension(type: string): string {
  switch (type) {
    case 'image/png': return '.png';
    case 'image/jpeg': return '.jpg';
    case 'image/gif': return '.gif';
    case 'image/webp': return '.webp';
    case 'image/bmp': return '.bmp';
    case 'image/svg+xml': return '.svg';
    case 'image/avif': return '.avif';
    case 'image/heic': return '.heic';
    case 'image/heif': return '.heif';
    case 'image/tiff': return '.tiff';
    case 'image/vnd.microsoft.icon':
    case 'image/x-icon': return '.ico';
    default: return '';
  }
}

function exportName(raw: string, type: string): string {
  const name = safeDownloadName(raw || 'image');
  const extension = imageExtension(type);
  if (!extension) { return name; }
  const suffix = name.lastIndexOf('.');
  if (suffix <= 0) { return name + extension; }
  const known = mimeTypeForName(name);
  return known && known !== type ? name.slice(0, suffix) + extension : name;
}

function workspaceImageLabel(metadata: Object | undefined, path: string): DesktopStagedImageOriginal {
  const name = fileNameOf(getString(metadata, 'absolutePath') ?? path) || fileNameOf(path);
  const declared = imageMediaType(getString(metadata, 'mediaType') ?? getString(metadata, 'mimeType') ?? '');
  const mediaType = declared.startsWith('image/') ? declared : mimeTypeForName(name);
  return { name: exportName(name, mediaType), mediaType: mediaType };
}

/** Keep the original image bytes separate from any decoded display PixelMap. */
export async function readDesktopMarkdownWorkspaceImage(host: DesktopHostActions, sessionId: string,
  path: string): Promise<DesktopImageOriginal | undefined> {
  if (!sessionId || !path || INVALID_CONTROL.test(path)) { return undefined; }
  const response = await host.readWorkspaceBytes(sessionId, path, IMAGE_BYTE_LIMIT);
  if (!response.ok) { return undefined; }
  const metadata = getRecord(response.value, 'metadata');
  const bytes = getField(response.value, 'data');
  const size = getNumber(metadata, 'bytes');
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength <= 0 || bytes.byteLength > IMAGE_BYTE_LIMIT ||
    getBoolean(metadata, 'eof') !== true || getNumber(metadata, 'offset') !== 0 ||
    (size !== undefined && size !== bytes.byteLength)) { return undefined; }
  const original = workspaceImageLabel(metadata, path);
  return { bytes: bytes, name: original.name, mediaType: original.mediaType };
}

async function workspaceImageIdentity(host: DesktopHostActions, sessionId: string,
  path: string, statTimeoutMs: number = 5000): Promise<DesktopMarkdownWorkspaceImageIdentity | undefined> {
  if (!sessionId || !path || INVALID_CONTROL.test(path)) { return undefined; }
  const result = await host.call(WORKSPACE_FILES_STAT_ENDPOINT, { 'workspaceFileScopeId': sessionId, 'path': path },
    statTimeoutMs, undefined, true);
  if (!result.ok) { return undefined; }
  const absolutePath = getString(result.value, 'absolutePath') ?? '';
  const version = getString(result.value, 'version') ?? '';
  const bytes = getNumber(result.value, 'bytes');
  if (!absolutePath || INVALID_CONTROL.test(absolutePath) || !version || bytes === undefined || !Number.isSafeInteger(bytes) ||
    bytes <= 0) { return undefined; }
  return { absolutePath: absolutePath, version: version, bytes: bytes, original: workspaceImageLabel(result.value, path) };
}

/** Probe a failed bounded preview without downloading or decoding the original again. */
export async function probeDesktopMarkdownWorkspaceImage(host: DesktopHostActions, sessionId: string,
  path: string): Promise<DesktopMarkdownWorkspaceImageProbe | undefined> {
  const source = await workspaceImageIdentity(host, sessionId, path);
  if (source === undefined) { return undefined; }
  return { bytes: source.bytes, name: source.original.name, mediaType: source.original.mediaType,
    oversized: source.bytes > IMAGE_BYTE_LIMIT && source.bytes <= ORIGINAL_IMAGE_BYTE_LIMIT &&
      imageExtension(source.original.mediaType).length > 0 };
}

function matchesWorkspaceImage(source: DesktopMarkdownWorkspaceImageIdentity, metadata?: Object): boolean {
  return getString(metadata, 'absolutePath') === source.absolutePath && getString(metadata, 'version') === source.version &&
    getNumber(metadata, 'bytes') === source.bytes;
}

/** The caller owns the empty temporary file. An incomplete transfer never leases it for use. */
async function writeWorkspaceImageOriginal(host: DesktopHostActions, sessionId: string, path: string,
  current: () => boolean, destinationFd: number): Promise<DesktopStagedImageOriginal | undefined> {
  const deadline = Date.now() + ORIGINAL_IMAGE_TRANSFER_TIME_MS;
  const active = (): boolean => current() && Date.now() < deadline;
  if (!active()) { return undefined; }
  const source = await workspaceImageIdentity(host, sessionId, path);
  if (source === undefined || source.bytes > ORIGINAL_IMAGE_BYTE_LIMIT || !active()) { return undefined; }
  let offset = 0;
  let window = ORIGINAL_IMAGE_WINDOW;
  let adjusted = false;
  while (offset < source.bytes) {
    if (!active()) { return undefined; }
    const length = Math.min(window, source.bytes - offset);
    const timeout = Math.max(1, Math.min(WORKSPACE_WINDOW_TIME_MS, deadline - Date.now()));
    const result = await host.readWorkspaceBytes(sessionId, path, length, { offset: offset, length: length }, timeout);
    if (!active()) { return undefined; }
    if (!result.ok) {
      if (adjusted || result.error?.code !== 'workspace-file/too-large') { return undefined; }
      const details = parseJson(result.error.details);
      const limit = getNumber(details, 'limit');
      const rejectedPath = getString(details, 'path');
      if (limit === undefined || !Number.isSafeInteger(limit) || limit <= 0 || limit >= length ||
        (rejectedPath !== undefined && rejectedPath !== path)) { return undefined; }
      // An older/configured Host may allow a smaller window. No bytes from the rejected range were written.
      window = limit;
      adjusted = true;
      continue;
    }
    const metadata = getRecord(result.value, 'metadata');
    const bytes = getField(result.value, 'data');
    const end = offset + length;
    if (!matchesWorkspaceImage(source, metadata) || getNumber(metadata, 'offset') !== offset ||
      getBoolean(metadata, 'eof') !== (end === source.bytes) || !(bytes instanceof ArrayBuffer) ||
      bytes.byteLength !== length) { return undefined; }
    if (await fileIo.write(destinationFd, bytes) !== length || !active()) { return undefined; }
    offset = end;
  }
  if (!active()) { return undefined; }
  const final = await workspaceImageIdentity(host, sessionId, path, Math.max(1, Math.min(5000, deadline - Date.now())));
  return active() && final !== undefined && final.absolutePath === source.absolutePath && final.version === source.version &&
    final.bytes === source.bytes ? source.original : undefined;
}

function canonicalImageUrl(value: string, base?: string): string {
  if (!value || INVALID_CONTROL.test(value)) { return ''; }
  try {
    const target = url.URL.parseURL(value, base);
    if ((target.protocol !== 'http:' && target.protocol !== 'https:') || !target.hostname ||
      target.username || target.password) { return ''; }
    return target.href.split('#', 1)[0];
  } catch (_) { return ''; }
}

/** Empty means absent. Undefined means an ambiguous or malformed header. */
function singleResponseHeader(headers: Object, field: string): string | undefined {
  let found = false;
  let content = '';
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== field) { continue; }
    if (found) { return undefined; }
    found = true;
    const value = getField(headers, key);
    if (typeof value === 'string') { content = value.trim(); }
    else if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') { content = value[0].trim(); }
    else { return undefined; }
  }
  return content;
}

function responseHeader(headers: Object, field: string): string { return singleResponseHeader(headers, field) ?? ''; }

function remoteFileName(address: string): string {
  const leaf = fileNameOf(url.URL.parseURL(address).pathname);
  if (!leaf) { return ''; }
  try { return decodeURIComponent(leaf); } catch (_) { return leaf; }
}

async function readImageHop(address: string, deadline: number,
  current: () => boolean, range?: DesktopMarkdownHttpImageRange,
  followRedirects: boolean = true, byteLimit: number = IMAGE_BYTE_LIMIT): Promise<DesktopMarkdownImageHop | undefined> {
  const remaining = deadline - Date.now();
  if (remaining <= 0 || !current()) { return undefined; }
  const request = http.createHttp();
  let redirect = '';
  let intercepted = false;
  try {
    const interceptor: http.HttpInterceptor = {
      interceptorType: http.InterceptorType.REDIRECTION,
      interceptorHandle: async (_request: http.HttpRequestContext, response: http.HttpResponse): Promise<boolean> => {
        intercepted = true;
        redirect = current() && followRedirects && range?.etag === undefined ?
          canonicalImageUrl(responseHeader(response.header, 'location'), address) : '';
        // Never continue the underlying request to another origin. The next hop gets a fresh transport.
        return false;
      }
    };
    const chain = new http.HttpInterceptorChain();
    if (!chain.addChain([interceptor]) || !chain.apply(request)) { return undefined; }
    const headers: Record<string, string> = { 'accept': 'image/*', 'accept-encoding': 'identity' };
    if (range !== undefined) {
      headers['range'] = `bytes=${range.offset}-${range.offset + range.length - 1}`;
      if (range.etag !== undefined) { headers['if-match'] = range.etag; }
    }
    const maxLimit = range !== undefined && range.etag !== undefined ? range.length : byteLimit;
    const options: http.HttpRequestOptions = { method: http.RequestMethod.GET, header: headers,
      expectDataType: http.HttpDataType.ARRAY_BUFFER, maxLimit: maxLimit,
      maxRedirects: HTTP_REDIRECT_LIMIT,
      usingCache: false, connectTimeout: Math.min(HTTP_CONNECT_TIME_MS, remaining), readTimeout: remaining };
    const result = await request.request(address, options);
    if (!current() || Date.now() > deadline) { return undefined; }
    return intercepted ? { redirect: redirect } : { response: result };
  } catch (_) {
    return intercepted && redirect && current() && Date.now() <= deadline ? { redirect: redirect } : undefined;
  } finally {
    request.destroy();
  }
}

async function readFollowingImage(address: string, deadline: number, current: () => boolean,
  range?: DesktopMarkdownHttpImageRange, byteLimit: number = IMAGE_BYTE_LIMIT):
  Promise<DesktopMarkdownImageResponse | undefined> {
  let target = canonicalImageUrl(address);
  const seen = new Set<string>();
  for (let hop = 0; hop <= HTTP_REDIRECT_LIMIT; hop++) {
    if (!target || seen.has(target) || !current()) { return undefined; }
    seen.add(target);
    const result = await readImageHop(target, deadline, current, range, true, byteLimit);
    if (result === undefined || !current()) { return undefined; }
    if (result.redirect !== undefined) { target = result.redirect; continue; }
    return result.response === undefined ? undefined : { address: target, response: result.response };
  }
  return undefined;
}

function remoteImageLabel(source: string, target: string, contentType: string): DesktopStagedImageOriginal | undefined {
  const name = remoteFileName(source) || remoteFileName(target);
  const supplied = imageMediaType(contentType);
  if (supplied && supplied !== 'application/octet-stream' && !supplied.startsWith('image/')) { return undefined; }
  const type = supplied.startsWith('image/') ? supplied : mimeTypeForName(name);
  return { name: exportName(name, type), mediaType: type };
}

function completeRemoteImage(address: string, target: string, reply: http.HttpResponse,
  staged: boolean = false): DesktopImageOriginal | undefined {
  const byteLimit = staged ? ORIGINAL_IMAGE_BYTE_LIMIT : IMAGE_BYTE_LIMIT;
  if (reply.responseCode !== 200 || !(reply.result instanceof ArrayBuffer) ||
    reply.result.byteLength <= 0 || reply.result.byteLength > byteLimit) { return undefined; }
  const contentEncoding = singleResponseHeader(reply.header, 'content-encoding');
  const contentLength = singleResponseHeader(reply.header, 'content-length');
  const contentType = singleResponseHeader(reply.header, 'content-type');
  const length = contentLength ?? '';
  const declaredBytes = length ? Number(length) : undefined;
  if (staged && (contentEncoding === undefined || contentLength === undefined || contentType === undefined ||
    imageMediaType(contentType).includes(',') || (declaredBytes !== undefined &&
    (!HTTP_LENGTH.test(length) || declaredBytes <= 0 || declaredBytes > byteLimit)))) { return undefined; }
  const encoding = (contentEncoding ?? '').toLowerCase();
  if ((!encoding || encoding === 'identity') && declaredBytes !== undefined &&
    (!HTTP_LENGTH.test(length) || declaredBytes !== reply.result.byteLength)) { return undefined; }
  const original = remoteImageLabel(address, target, contentType ?? '');
  return original === undefined ? undefined : { bytes: reply.result, name: original.name, mediaType: original.mediaType };
}

async function readRemoteImage(address: string, current: () => boolean): Promise<DesktopImageOriginal | undefined> {
  const result = await readFollowingImage(address, Date.now() + HTTP_TRANSFER_TIME_MS, current);
  return result === undefined || !current() ? undefined : completeRemoteImage(address, result.address, result.response);
}

function remoteImagePage(address: string, target: string, reply: http.HttpResponse,
  range: DesktopMarkdownHttpImageRange): DesktopMarkdownHttpImagePage | undefined {
  if (reply.responseCode !== 206 || !(reply.result instanceof ArrayBuffer)) { return undefined; }
  const encoding = singleResponseHeader(reply.header, 'content-encoding');
  const length = singleResponseHeader(reply.header, 'content-length');
  const contentType = singleResponseHeader(reply.header, 'content-type');
  const rawTag = singleResponseHeader(reply.header, 'etag');
  const etag = rawTag !== undefined && HTTP_STRONG_ETAG.test(rawTag) ? rawTag : '';
  if (encoding === undefined || (encoding && encoding.toLowerCase() !== 'identity') || length === undefined ||
    contentType === undefined || imageMediaType(contentType).includes(',') || rawTag === undefined || (rawTag && !etag &&
    !(rawTag.startsWith('W/') && HTTP_STRONG_ETAG.test(rawTag.slice(2)))) ||
    (range.etag !== undefined && etag !== range.etag)) { return undefined; }
  const match = HTTP_CONTENT_RANGE.exec(responseHeader(reply.header, 'content-range'));
  if (match === null) { return undefined; }
  const start = Number(match[1]);
  const end = Number(match[2]) + 1;
  const total = Number(match[3]);
  if (!Number.isSafeInteger(total) || total <= 0 || total > ORIGINAL_IMAGE_BYTE_LIMIT ||
    start !== range.offset || start >= total || end !== Math.min(start + range.length, total) ||
    reply.result.byteLength !== end - start || (length && (!HTTP_LENGTH.test(length) || Number(length) !== end - start))) {
    return undefined;
  }
  const original = remoteImageLabel(address, target, contentType);
  if (original === undefined || !original.mediaType.startsWith('image/') || original.mediaType.length <= 'image/'.length) {
    return undefined;
  }
  return { bytes: reply.result, end: end, total: total, etag: etag, original: original };
}

async function stageCompleteRemoteImage(address: string, target: string, reply: http.HttpResponse,
  active: () => boolean, destinationFd: number): Promise<DesktopMarkdownHttpImageStage | undefined> {
  const complete = completeRemoteImage(address, target, reply, true);
  if (complete === undefined || !active() || await fileIo.write(destinationFd, complete.bytes) !== complete.bytes.byteLength || !active()) {
    return undefined;
  }
  const original: DesktopStagedImageOriginal = { name: complete.name, mediaType: complete.mediaType };
  return { address: target, offset: complete.bytes.byteLength, total: complete.bytes.byteLength, etag: '', original: original };
}

async function stageFirstRemoteImage(address: string, deadline: number, active: () => boolean,
  destinationFd: number): Promise<DesktopMarkdownHttpImageStage | undefined> {
  const range: DesktopMarkdownHttpImageRange = { offset: 0, length: ORIGINAL_IMAGE_WINDOW };
  const result = await readFollowingImage(address, deadline, active, range, ORIGINAL_IMAGE_BYTE_LIMIT);
  if (result === undefined || !active()) { return undefined; }
  const target = result.address;
  if (result.response.responseCode === 200) {
    // An origin may ignore Range and return the complete image in this response.
    return stageCompleteRemoteImage(address, target, result.response, active, destinationFd);
  }
  const page = remoteImagePage(address, target, result.response, range);
  if (result.response.responseCode === 416 || (page !== undefined && !page.etag && page.end < page.total)) {
    // Start from a complete bounded response at the resolved URL before writing any bytes.
    const whole = await readImageHop(target, deadline, active, undefined, false, ORIGINAL_IMAGE_BYTE_LIMIT);
    return whole?.response === undefined ? undefined :
      stageCompleteRemoteImage(address, target, whole.response, active, destinationFd);
  }
  if (page === undefined || await fileIo.write(destinationFd, page.bytes) !== page.bytes.byteLength || !active()) {
    return undefined;
  }
  return { address: target, offset: page.end, total: page.total, etag: page.etag, original: page.original };
}

async function writeRemoteImageOriginal(address: string, current: () => boolean,
  destinationFd: number): Promise<DesktopStagedImageOriginal | undefined> {
  const deadline = Date.now() + ORIGINAL_IMAGE_TRANSFER_TIME_MS;
  const active = (): boolean => current() && Date.now() < deadline;
  // Only the initial request and its fallback can buffer a complete original.
  const initial = remoteInitialImageWork.then((): Promise<DesktopMarkdownHttpImageStage | undefined> =>
    stageFirstRemoteImage(address, deadline, active, destinationFd));
  remoteInitialImageWork = initial.then((): void => {}, (): void => {});
  const stage = await initial;
  if (stage === undefined || !active()) { return undefined; }
  let offset = stage.offset;
  while (offset < stage.total) {
    if (!active()) { return undefined; }
    const range: DesktopMarkdownHttpImageRange = { offset: offset, length: Math.min(ORIGINAL_IMAGE_WINDOW, stage.total - offset),
      etag: stage.etag };
    // The validator belongs to this exact URL. Later requests may never follow another redirect.
    const hop = await readImageHop(stage.address, deadline, active, range);
    if (hop?.response === undefined || !active()) { return undefined; }
    const page = remoteImagePage(address, stage.address, hop.response, range);
    if (page === undefined || page.total !== stage.total || page.original.mediaType !== stage.original.mediaType ||
      await fileIo.write(destinationFd, page.bytes) !== page.bytes.byteLength || !active()) { return undefined; }
    offset = page.end;
  }
  return stage.original;
}

async function resolveWorkspaceImageReveal(host: DesktopHostActions, sessionId: string,
  path: string, current: () => boolean): Promise<DesktopImageReveal | undefined> {
  if (!current() || !host.isLoopbackHost()) { return undefined; }
  const result = await host.call(WORKSPACE_FILES_STAT_ENDPOINT, { 'workspaceFileScopeId': sessionId, 'path': path },
    5000, undefined, true);
  if (!current() || !host.isLoopbackHost() || !result.ok) { return undefined; }
  const absolute = getString(result.value, 'absolutePath') ?? '';
  if (!absolute.startsWith('/') || absolute.startsWith('//') || INVALID_CONTROL.test(absolute)) { return undefined; }
  return (context: common.Context): boolean => current() && host.isLoopbackHost() && openFileLocation(context, absolute) === 'ok';
}

export function desktopMarkdownImageTransfer(destination: string, directory: string, host: DesktopHostActions | undefined,
  sessionId: string, current: () => boolean): DesktopImageTransferSource | undefined {
  const target = desktopMarkdownImageSource(destination, directory);
  if (target === undefined || !current()) { return undefined; }
  if (target.remote) {
    return { current: current, read: (): Promise<DesktopImageOriginal | undefined> => readRemoteImage(target.remote, current),
      writeOriginal: (destinationFd: number, active: () => boolean): Promise<DesktopStagedImageOriginal | undefined> =>
        writeRemoteImageOriginal(target.remote, (): boolean => current() && active(), destinationFd) };
  }
  if (host === undefined || !sessionId || !target.path) { return undefined; }
  const scopedHost = host;
  const source: DesktopImageTransferSource = { current: current, read: async (): Promise<DesktopImageOriginal | undefined> => {
    if (!current()) { return undefined; }
    const original = await readDesktopMarkdownWorkspaceImage(scopedHost, sessionId, target.path);
    return current() ? original : undefined;
  }, writeOriginal: (destinationFd: number, active: () => boolean): Promise<DesktopStagedImageOriginal | undefined> =>
    writeWorkspaceImageOriginal(scopedHost, sessionId, target.path, (): boolean => current() && active(), destinationFd) };
  if (scopedHost.isLoopbackHost()) {
    source.resolveReveal = (): Promise<DesktopImageReveal | undefined> =>
      resolveWorkspaceImageReveal(scopedHost, sessionId, target.path, current);
  }
  return source;
}
