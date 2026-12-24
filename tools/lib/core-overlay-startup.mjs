import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const apps = 'node_modules/@deepseek-ai/';
const appBootModule = apps + 'dsh-app-boot/lib/index.js';
export const overlayIndexFile = 'dshm-bundled-overlays.json';
const bundledOverlays = new Set([
  apps + 'dsh-base/cordis.patch.yml',
  apps + 'dsh-web-app/cordis.patch.yml',
  ...['standard', 'ptc', 'minimal', 'cordis'].map(name => `${apps}dsh-web-app/presets/${name}.patch.yml`),
]);
const maxIndexBytes = 256 * 1024;
const parseSignature = 'function parsePatchList(binName, file, content, label) {';
const parseBody = `${parseSignature}\n\tlet parsed;`;
const lookup = `
\tif (label === "overlay") {
\t\tconst compiled = dshmCompiledOverlay(file, content);
\t\tif (compiled !== void 0) return compiled;
\t}`;
const marker = '// DSHM_PACKAGED_OVERLAY_INDEX';
const begin = marker + '_BEGIN\n';
const end = marker + '_END\n';

export function overlayDigest(value) {
  return createHash('sha256').update(value).digest('hex');
}

// The serialized tree must retain shape, primitive values, prototypes and identity semantics.
export function portableOverlay(value, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  const array = Array.isArray(value);
  if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) return false;
  const keys = Reflect.ownKeys(value).filter(key => !array || key !== 'length');
  if (array && (keys.length !== value.length || keys.some((key, index) => key !== String(index)))) return false;
  return keys.every(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return typeof key === 'string' && descriptor.enumerable && descriptor.configurable && descriptor.writable &&
      portableOverlay(descriptor.value, seen);
  });
}

export function compileBundledOverlayIndex(coreDir, appBoot, warn = console.warn) {
  const entries = {};
  const mirrorDir = mkdtempSync(join(tmpdir(), 'dshm-overlay-check-'));
  const relocated = join(mirrorDir, 'relocated.patch.yml');
  try {
    for (const bundle of ['dsh-base', 'dsh-web-app']) {
      const dir = join(coreDir, apps, bundle);
      const manifest = appBoot.readProfileManifest('dsh', dir);
      for (const path of appBoot.bundlePatchPaths(dir, manifest.dsh.bundle)) {
        const key = relative(coreDir, path).split(sep).join('/');
        if (isAbsolute(key) || !bundledOverlays.has(key)) continue;
        try {
          const content = readFileSync(path, 'utf8');
          const patches = appBoot.loadOverlayPatches('dsh', path);
          if (!portableOverlay(patches)) throw new Error('Result is not a portable JSON tree');
          writeFileSync(relocated, content);
          const relocatedPatches = appBoot.loadOverlayPatches('dsh-overlay-check', relocated);
          if (!portableOverlay(relocatedPatches)) throw new Error('Relocated result is not portable');
          deepStrictEqual(relocatedPatches, patches);
          deepStrictEqual(JSON.parse(JSON.stringify(patches)), patches);
          entries[key] = [overlayDigest(content), patches];
        } catch (error) {
          warn(`Bundled overlay ${key} will be parsed at runtime: ${error.message}`);
        }
      }
    }
  } finally {
    try { unlinkSync(relocated); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    rmdirSync(mirrorDir);
  }
  return entries;
}

function generatedLookup(keys, digest) {
  return `${begin}const dshmIndexedOverlayPaths = new Set(${JSON.stringify(keys)});
let dshmOverlayIndexRoot;
let dshmOverlayIndex;
function dshmCompiledOverlay(file, content) {
\tconst core = process.env.DSHM_CORE_DIR;
\tif (process.env.DSHM_PLATFORM !== "ohos" || process.env.DSHM_DEVICE_FORM !== "desktop" ||
\t\tprocess.env.DSHM_WORKBENCH_STARTUP !== "1" || !core || !file.startsWith(core + "/node_modules/")) return;
\tconst key = file.slice(core.length + 1);
\tif (!dshmIndexedOverlayPaths.has(key)) return;
\ttry {
\t\tconst { createHash } = __require("node:crypto");
\t\tif (dshmOverlayIndexRoot !== core) {
\t\t\tdshmOverlayIndexRoot = core;
\t\t\tdshmOverlayIndex = void 0;
\t\t\tconst payload = readFileSync(join(core, ${JSON.stringify(overlayIndexFile)}));
\t\t\tif (payload.length <= ${maxIndexBytes} && createHash("sha256").update(payload).digest("hex") === ${JSON.stringify(digest)}) {
\t\t\t\tdshmOverlayIndex = JSON.parse(payload);
\t\t\t}
\t\t}
\t\tconst entry = dshmOverlayIndex?.[key];
\t\tif (entry && createHash("sha256").update(content).digest("hex") === entry[0]) return structuredClone(entry[1]);
\t} catch { /* Missing index or changed inputs use the original parser. */ }
}
${end}`;
}

export function bundledOverlayStartupSource(source, entries, digest) {
  const first = source.indexOf(begin);
  const finish = source.indexOf(end);
  if (first !== -1 || finish !== -1) {
    if (first < 0 || finish <= first || source.lastIndexOf(begin) !== first || source.lastIndexOf(end) !== finish ||
        source.split(parseSignature + lookup).length !== 2) {
      throw new Error('Review bundled overlay startup generated anchors');
    }
    source = (source.slice(0, first) + source.slice(finish + end.length)).replace(parseSignature + lookup, parseSignature);
  }
  if (source.split(parseBody).length !== 2) throw new Error('Review dsh-app-boot parsePatchList');
  const generated = generatedLookup(Object.keys(entries), digest);
  return source.replace(parseBody, () => generated + parseSignature + lookup + '\n\tlet parsed;');
}

function writeAtomically(path, content) {
  const next = path + '.dshm-overlay-' + process.pid;
  try {
    writeFileSync(next, content);
    renameSync(next, path);
  } finally {
    try { unlinkSync(next); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export async function prepareBundledOverlayStartup(coreDir, warn = console.warn) {
  const file = join(coreDir, appBootModule);
  const previous = process.env.DSHM_WORKBENCH_STARTUP;
  let entries;
  try {
    // A repeated pack must read the YAML through the parser, even if its old seed was valid.
    delete process.env.DSHM_WORKBENCH_STARTUP;
    const appBoot = await import(pathToFileURL(file).href);
    entries = compileBundledOverlayIndex(coreDir, appBoot, warn);
  } finally {
    if (previous !== undefined) process.env.DSHM_WORKBENCH_STARTUP = previous;
  }
  const payload = JSON.stringify(entries);
  if (Buffer.byteLength(payload) > maxIndexBytes) throw new Error('Packaged core overlay index exceeds its bounded size');
  const source = readFileSync(file, 'utf8');
  const patched = bundledOverlayStartupSource(source, entries, overlayDigest(payload));
  writeAtomically(join(coreDir, overlayIndexFile), payload);
  if (patched !== source) writeAtomically(file, patched);
}
