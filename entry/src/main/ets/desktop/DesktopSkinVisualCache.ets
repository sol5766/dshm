import { bundleManager, common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { fileIo as fs, fileUri } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';

/** Only the local main workspace may use this cache. The caller binds origin and account
 * fence into scope, supplies the enabled plugin/version/config fingerprint input, and
 * forwards only same-origin allowlisted raster data sampled by DesktopWorkspaceSkinScript.
 * Live WebUI remains the sole authority for behavior and registration. */
export interface DesktopSkinAssets {
  backdrop: string;
  trim: string;
  swag: string;
  corner: string;
  composerLace: string;
}

const MAX_IMAGE: number = 384 * 1024;
const MAX_INDEX: number = 512;
const TTL: number = 24 * 60 * 60 * 1000;
const FILE_PATTERN: RegExp = new RegExp('^[a-f0-9]{32}(-[0-4]\\.(png|webp|jpeg)|\\.tmp)$');
const HASH_PATTERN: RegExp = new RegExp('^[a-f0-9]{64}$');
const DATA_PATTERN: RegExp = new RegExp('^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$');
let revision: number = 0;
let invalid: boolean = false;
// One local main-window preview may still be painting when a prior publication starts sweeping.
let previewId: string = '';
let previewRoot: string = '';
let previewFields: string[] = [];
let previewFiles: string[] = [];

interface VerifiedDesktopSkin {
  run: number;
  root: string;
  uris: string[];
  images: string[];
}

let verified: VerifiedDesktopSkin | undefined = undefined;
let serial: Promise<void> = Promise.resolve();
let version: string = '';

function rootPath(context: common.Context): string {
  return context.cacheDir + '/desktop-skin-visual';
}

function digest(input: string): string {
  if (!input) { throw new Error('missing skin binding'); }
  const blob: cryptoFramework.DataBlob = { data: new util.TextEncoder().encodeInto(input) };
  const md: cryptoFramework.Md = cryptoFramework.createMd('SHA256');
  md.updateSync(blob);
  const bytes: Uint8Array = md.digestSync().data;
  if (bytes.length !== 32) { throw new Error('bad digest'); }
  let hex: string = '';
  for (let i: number = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function binding(scope: string, mode: string): string {
  if (!scope || scope.length > 4096 || (mode !== 'dark' && mode !== 'light')) {
    throw new Error('bad skin scope');
  }
  if (!version) {
    const info: bundleManager.BundleInfo =
      bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
    version = 'v1/' + info.versionCode.toString();
  }
  return digest(version + '/' + mode + '/' + scope);
}

function pluginDigest(pluginSet: string): string {
  if (pluginSet.length > 16384) { throw new Error('bad plugin set'); }
  return digest(pluginSet);
}

function fileStamp(stat: fs.Stat): string {
  return [stat.ino.toString(), stat.size.toString(), stat.mtime.toString(), stat.ctime.toString(),
    stat.mtimeNs?.toString() ?? '', stat.ctimeNs?.toString() ?? ''].join(':');
}

function existingUri(root: string, id: string, slot: number, part: string, files: string[]): string {
  if (slot > 0 && part === '-') { return ''; }
  if (!new RegExp('^(png|jpeg|webp):[1-9][0-9]{0,5}$').test(part)) { throw new Error('bad slot'); }
  const pair: string[] = part.split(':');
  const path: string = root + '/' + id + '-' + slot.toString() + '.' + pair[0];
  const stat: fs.Stat = fs.lstatSync(path);
  if (!stat.isFile() || stat.size > MAX_IMAGE || stat.size !== Number(pair[1])) {
    throw new Error('bad image');
  }
  files[slot] = fileStamp(stat);
  const uri: string = fileUri.getUriFromPath(path);
  if (!uri.startsWith('file://')) { throw new Error('bad local uri'); }
  return uri;
}

function lookup(context: common.Context, scope: string, mode: string, pluginSet?: string): DesktopSkinAssets | undefined {
  if (invalid) { return undefined; }
  try {
    const root: string = rootPath(context);
    const index: string = root + '/current';
    if (!fs.lstatSync(root).isDirectory()) { return undefined; }
    const stat: fs.Stat = fs.lstatSync(index);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_INDEX) { return undefined; }
    const text: string = fs.readTextSync(index, { length: stat.size });
    const items: string[] = text.split('|');
    if (text.length !== stat.size || items.length !== 9 || !new RegExp('^[0-9]{13}$').test(items[0]) ||
      !new RegExp('^[a-f0-9]{32}$').test(items[1]) || !HASH_PATTERN.test(items[3])) { return undefined; }
    const age: number = Date.now() - Number(items[0]);
    if (age < 0 || age >= TTL || items[2] !== binding(scope, mode) ||
      (pluginSet !== undefined && pluginDigest(pluginSet) !== items[3])) { return undefined; }
    const files: string[] = ['', '', '', '', ''];
    const assets: DesktopSkinAssets = {
      backdrop: existingUri(root, items[1], 0, items[4], files),
      trim: existingUri(root, items[1], 1, items[5], files),
      swag: existingUri(root, items[1], 2, items[6], files),
      corner: existingUri(root, items[1], 3, items[7], files),
      composerLace: existingUri(root, items[1], 4, items[8], files)
    };
    if (pluginSet === undefined) {
      previewId = items[1];
      previewRoot = root;
      previewFields = items;
      previewFiles = files;
      verified = undefined;
    }
    return assets;
  } catch (_) { return undefined; }
}

export function readDesktopSkinAssets(context: common.Context, scope: string, mode: string): DesktopSkinAssets | undefined {
  return lookup(context, scope, mode);
}

export function desktopSkinAssetsMatch(context: common.Context, scope: string, mode: string, pluginSet: string): boolean {
  if (!invalid) { return lookup(context, scope, mode, pluginSet) !== undefined; }
  // A storage notification can precede the first plugin list. Only validate the existing
  // local main-window preview here. No read or publication is authorized by this check.
  if (!previewId || previewFields[1] !== previewId) { return false; }
  try {
    const age: number = Date.now() - Number(previewFields[0]);
    return age >= 0 && age < TTL && rootPath(context) === previewRoot &&
      previewFields[2] === binding(scope, mode) && previewFields[3] === pluginDigest(pluginSet);
  } catch (_) { return false; }
}

function slots(assets: DesktopSkinAssets): string[] {
  return [assets.backdrop, assets.trim, assets.swag, assets.corner, assets.composerLace];
}

/** Compare only the currently displayed private files. Never open a caller-supplied URI. */
export async function sameDesktopSkinAssets(context: common.Context, cached: DesktopSkinAssets,
  live: DesktopSkinAssets): Promise<boolean> {
  verified = undefined;
  const id: string = previewId;
  const run: number = revision;
  if (!id || !live.backdrop) { return false; }
  try {
    const root: string = rootPath(context);
    if (!(await fs.lstat(root)).isDirectory()) { return false; }
    const uris: string[] = slots(cached);
    const images: string[] = slots(live);
    for (let i: number = 0; i < images.length; i++) {
      if (run !== revision || previewId !== id) { return false; }
      const data: string = images[i];
      if (!data && !uris[i]) { continue; }
      if (!uris[i] || data.length > MAX_IMAGE / 3 * 4 + 32 || !DATA_PATTERN.test(data)) { return false; }
      const format: string = data.slice(11, data.indexOf(';'));
      const path: string = root + '/' + id + '-' + i.toString() + '.' + format;
      if (fileUri.getUriFromPath(path) !== uris[i]) { return false; }
      const stat: fs.Stat = await fs.lstat(path);
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_IMAGE || fileStamp(stat) !== previewFiles[i]) { return false; }
      const file: fs.File = await fs.open(path, fs.OpenMode.READ_ONLY | fs.OpenMode.NOFOLLOW);
      const buffer: ArrayBuffer = new ArrayBuffer(stat.size);
      try {
        if (await fs.read(file.fd, buffer) !== stat.size) { return false; }
      } finally { await fs.close(file); }
      const encoded: string = await new util.Base64Helper().encodeToString(new Uint8Array(buffer));
      if (encoded !== data.slice(data.indexOf(',') + 1)) { return false; }
    }
    if (run !== revision || previewId !== id) { return false; }
    verified = { run: run, root: root, uris: uris, images: images };
    return true;
  } catch (_) { return false; }
}

async function sweep(root: string, keep: string, discardOnly: string = ''): Promise<void> {
  try {
    if (!(await fs.lstat(root)).isDirectory()) { return; }
    const names: string[] = await fs.listFile(root);
    for (const name of names) {
      if (discardOnly && !name.startsWith(discardOnly)) { continue; }
      if (previewId && name.startsWith(previewId + '-')) { continue; }
      if (FILE_PATTERN.test(name) && (!keep || !name.startsWith(keep + '-'))) {
        try { await fs.unlink(root + '/' + name); } catch (_) {}
      }
    }
  } catch (_) {}
}

function invalidate(root: string): void {
  invalid = true;
  try {
    if (fs.lstatSync(root).isDirectory()) { fs.unlinkSync(root + '/current'); }
  } catch (_) {}
}

/** Storage changed without a key. Revoke cold reads immediately while the live sampler resolves it. */
export function invalidateDesktopSkinIndex(context: common.Context): void {
  revision++;
  verified = undefined;
  invalidate(rootPath(context));
}

export function clearDesktopSkinAssets(context: common.Context): void {
  previewId = '';
  previewRoot = '';
  previewFields = [];
  previewFiles = [];
  invalidateDesktopSkinIndex(context);
  const root: string = rootPath(context);
  serial = serial.then((): Promise<void> => sweep(root, ''));
}

function checkMagic(bytes: Uint8Array, format: string): boolean {
  if (bytes.length < 16 || bytes.length > MAX_IMAGE) { return false; }
  if (format === 'png') {
    return bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71 &&
      bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10;
  }
  if (format === 'jpeg') { return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255; }
  return format === 'webp' && bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 &&
    bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
}

async function writeAll(path: string, data: ArrayBuffer): Promise<void> {
  const file: fs.File = await fs.open(path,
    fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC | fs.OpenMode.NOFOLLOW);
  try {
    if (await fs.write(file.fd, data) !== data.byteLength) { throw new Error('short skin write'); }
  } finally { await fs.close(file); }
}

async function saveImage(root: string, id: string, slot: number, data: string): Promise<string> {
  if (!data && slot > 0) { return '-'; }
  if (data.length > MAX_IMAGE / 3 * 4 + 32 || !DATA_PATTERN.test(data)) { throw new Error('bad raster data'); }
  const format: string = data.slice(11, data.indexOf(';'));
  const bytes: Uint8Array = await new util.Base64Helper().decode(data.slice(data.indexOf(',') + 1));
  if (!checkMagic(bytes, format)) { throw new Error('bad raster signature'); }
  const buffer: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const source: image.ImageSource = image.createImageSource(buffer);
  try {
    const size: image.Size = (await source.getImageInfo()).size;
    if (size.width <= 0 || size.height <= 0 || size.width > 8192 || size.height > 8192 ||
      size.width * size.height > 16777216 || await source.getFrameCount() !== 1) {
      throw new Error('bad raster dimensions or frames');
    }
  } finally { await source.release(); }
  await writeAll(root + '/' + id + '-' + slot.toString() + '.' + format, buffer);
  return format + ':' + bytes.length.toString();
}

// One verified comparison authorizes only the next matching save. A fresh temporary index
// is independent of the pinned image generation, including on cancellation or short write.
async function renew(root: string, run: number, scope: string, mode: string, pluginSet: string,
  proof: VerifiedDesktopSkin): Promise<void> {
  if (run !== revision || !previewId || previewFields.length !== 9) { return; }
  const id: string = previewId;
  let tmp: string = '';
  try {
    const age: number = Date.now() - Number(previewFields[0]);
    if (age < 0 || age >= TTL || root !== previewRoot ||
      previewFields[2] !== binding(scope, mode) || previewFields[3] !== pluginDigest(pluginSet) ||
      !(await fs.lstat(root)).isDirectory()) { return; }
    const fields: string[] = previewFields.slice();
    fields[0] = Date.now().toString();
    const bytes: Uint8Array = new util.TextEncoder().encodeInto(fields.join('|'));
    tmp = root + '/' + id + '.tmp';
    await writeAll(tmp, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (run !== revision || previewId !== id || !fs.lstatSync(root).isDirectory()) { return; }
    const files: string[] = ['', '', '', '', ''];
    for (let i: number = 0; i < proof.uris.length; i++) {
      if (existingUri(root, id, i, fields[i + 4], files) !== proof.uris[i] || files[i] !== previewFiles[i]) {
        throw new Error('skin preview changed');
      }
    }
    fs.renameSync(tmp, root + '/current');
    tmp = '';
    previewFields = fields;
    invalid = false;
    await sweep(root, id);
  } catch (_) {
    if (run === revision) { invalidate(root); }
  } finally {
    if (tmp) { try { await fs.unlink(tmp); } catch (_) {} }
  }
}

async function publish(root: string, run: number, scope: string, mode: string, pluginSet: string,
  assets: DesktopSkinAssets): Promise<void> {
  let staged: string = '';
  if (run !== revision) { return; }
  try {
    const id: string = util.generateRandomUUID().replace(/-/g, '').toLowerCase();
    if (!new RegExp('^[a-f0-9]{32}$').test(id)) { throw new Error('bad skin id'); }
    const fields: string[] = [Date.now().toString(), id, binding(scope, mode), pluginDigest(pluginSet)];
    const images: string[] = slots(assets);
    try { await fs.mkdir(root); } catch (_) {}
    if (!(await fs.lstat(root)).isDirectory()) { throw new Error('bad skin directory'); }
    staged = id;
    for (let i: number = 0; i < images.length; i++) {
      if (run !== revision) { return; }
      fields.push(await saveImage(root, id, i, images[i]));
    }
    const tmp: string = root + '/' + id + '.tmp';
    const bytes: Uint8Array = new util.TextEncoder().encodeInto(fields.join('|'));
    await writeAll(tmp, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (run !== revision) { return; }
    // Commit only the tiny index without yielding between generation check and rename.
    fs.renameSync(tmp, root + '/current');
    staged = '';
    // Only a successful fresh sample after revocation can retire the displayed preview.
    if (invalid) { previewId = ''; }
    invalid = false;
    await sweep(root, id);
  } catch (_) {
    if (run === revision) {
      invalidate(root);
      await sweep(root, '');
    }
  } finally {
    // A revoked writer may clean up only its own unpublished files, never another generation.
    if (staged && run !== revision) { await sweep(root, '', staged); }
  }
}

export function saveDesktopSkinAssets(context: common.Context, scope: string, mode: string,
  pluginSet: string, assets: DesktopSkinAssets, retained?: DesktopSkinAssets): Promise<void> {
  const proof: VerifiedDesktopSkin | undefined = verified;
  verified = undefined;
  const root: string = rootPath(context);
  if (retained !== undefined) {
    if (proof === undefined || proof.run !== revision || proof.root !== root) { return Promise.resolve(); }
    const uris: string[] = slots(retained);
    const images: string[] = slots(assets);
    for (let i: number = 0; i < images.length; i++) {
      if (proof.images[i] !== images[i] || proof.uris[i] !== uris[i]) { return Promise.resolve(); }
    }
    const renewal: number = ++revision;
    serial = serial.then((): Promise<void> => renew(root, renewal, scope, mode, pluginSet, proof));
    return serial;
  }
  const run: number = ++revision;
  serial = serial.then((): Promise<void> => publish(root, run, scope, mode, pluginSet, assets));
  return serial;
}
