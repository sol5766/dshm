import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Loader needs a boolean here, not all pending tasks. Preserve overridden tree
// methods and the full getTasks() used by await() and third-party callers.
const pending = 'if (this.loader.getTasks().length) return;';
const treeEnd = 'var Entry = class Entry {';
const taskProbe = `const dshmGetTasks = EntryTree.prototype.getTasks;
const dshmEntries = EntryTree.prototype.entries;
function dshmHasTasks(loader) {
	if (globalThis.__dshmProfileMount) {
		const raw = loader[Symbol.for("cordis.original")] ?? loader;
		if (raw.getTasks === dshmGetTasks && raw.entries === dshmEntries) {
			for (const entry of loader.entries()) {
				if (isNonNullable(entry._initTask || entry.fiber?.inertia)) return true;
			}
			return false;
		}
	}
	return loader.getTasks().length > 0;
}
`;

// Index only the initial synchronous flush. Keep live entries (including
// duplicate names), then drop the index BEFORE any async manifest resolves.
const qualify = 'if (configured.has(entryName)) return true;';
const seed = 'for (const entry of ctx.loader.entries()) dirty.add(entry.options.name);';
const initialFlush = `await Promise.all(flush((err) => {
		failures.push(err);
	}));`;
const patches = {
  'cordis-plugin-loader': [
    [treeEnd, taskProbe + treeEnd],
    [pending, 'if (dshmHasTasks(this.loader)) return;'],
  ],
  'dsh-typert-loader': [
    ['const qualifies = (entryName) => {', 'let dshmSeed;\n\tconst qualifies = (entryName) => {'],
    [qualify, qualify + `
		if (dshmSeed) return dshmSeed.get(entryName)?.some((entry) => entry.fiber !== void 0 && !entry.disabled) ?? false;`],
    [seed, `if (globalThis.__dshmProfileMount) dshmSeed = new Map();
	for (const entry of ctx.loader.entries()) {
		const name = entry.options.name;
		dirty.add(name);
		if (!dshmSeed) continue;
		const group = dshmSeed.get(name);
		if (group) group.push(entry);
		else dshmSeed.set(name, [entry]);
	}`],
    [initialFlush, `const dshmInitialTasks = flush((err) => {
		failures.push(err);
	});
	dshmSeed = undefined;
	await Promise.all(dshmInitialTasks);`],
  ],
};

export function profileMountSource(name, source, enable = true) {
  const edits = patches[name];
  const installed = source.includes('globalThis.__dshmProfileMount');
  for (const pair of edits) {
    const current = pair[Number(installed)];
    if (source.split(current).length !== 2) throw new Error('Review profile mount anchor in ' + name);
    if (installed !== enable) source = source.replace(current, () => pair[Number(enable)]);
  }
  return source;
}

export function patchProfileMount(stage) {
  for (const name of Object.keys(patches)) {
    const file = join(stage, 'node_modules', '@deepseek-ai', name, 'lib/index.js');
    const source = readFileSync(file, 'utf8');
    const patched = profileMountSource(name, source);
    if (source === patched) continue;
    const tmp = file + '.dshm-' + process.pid + '.tmp';
    writeFileSync(tmp, patched);
    renameSync(tmp, file);
  }
}
