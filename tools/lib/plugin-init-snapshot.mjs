import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

// Keep the original file read, validation, path anchoring and HMR capture. Only
// replace the YAML parse in parsePatchList in the staged copy of dsh-app-boot.
const prefix = 'function parsePatchList(binName, file, content, label) {\n\tlet parsed;\n\ttry {\n\t\tparsed = ';
const original = prefix + 'parseEntryYaml(content);';
const patched = prefix + 'globalThis.__dshmPluginSnapshot?.(file, content) ?? parseEntryYaml(content);';

export function pluginSnapshotSource(source, enable = true) {
  const clean = source.replace(patched, original);
  if (clean.split(original).length !== 2 || clean.includes('__dshmPluginSnapshot')) {
    throw new Error('Review dsh-app-boot parsePatchList before packaging');
  }
  return enable ? clean.replace(original, patched) : clean;
}

// JSON cannot preserve shared references from YAML aliases, cycles, -0, etc.
// Omit those inputs rather than changing the objects handed to the loader.
export function serializePluginRows(rows) {
  const seen = new Set();
  const text = JSON.stringify(rows, (_, value) => {
    if (value && typeof value === 'object') {
      if (seen.has(value)) return undefined;
      seen.add(value);
    }
    return value;
  });
  if (Array.isArray(rows) && isDeepStrictEqual(rows, JSON.parse(text))) return text;
}

export async function preparePluginSnapshot(stage) {
  const packages = join(stage, 'node_modules', '@deepseek-ai');
  const entry = join(packages, 'dsh-app-boot/lib/index.js');
  const source = readFileSync(entry, 'utf8');
  const next = pluginSnapshotSource(source);
  const boot = await import(pathToFileURL(entry).href);
  const { parseEntryYaml } = await import(pathToFileURL(join(packages, 'cordis-plugin-include/lib/index.js')).href);
  const entries = [];
  for (const name of ['dsh-base', 'dsh-web-app']) {
    const dir = join(packages, name);
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    for (const file of boot.bundlePatchPaths(dir, manifest.dsh.bundle)) {
      if (!file.startsWith(dir + sep)) throw new Error('Unexpected bundled plugin path: ' + file);
      const content = readFileSync(file, 'utf8');
      const rows = parseEntryYaml(content);
      // Also compare the actual boot parser. Skip overlays with machine-local
      // anchored paths or any divergence between the two bundled parsers.
      if (!isDeepStrictEqual(rows, boot.loadOverlayPatches('dsh', file))) continue;
      const json = serializePluginRows(rows);
      if (json !== undefined) entries.push([relative(stage, file).split(sep).join('/'), content, json]);
    }
  }
  const payload = Buffer.from(JSON.stringify(entries));
  const sum = createHash('sha256').update(payload).digest();
  writeFileSync(join(stage, 'dshm-plugin-init-v1.bin'), Buffer.concat([sum, payload]));
  if (source !== next) {
    const tmp = entry + '.dshm-' + process.pid + '.tmp';
    writeFileSync(tmp, next);
    renameSync(tmp, entry);
  }
  return entries.length;
}
