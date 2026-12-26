/**
 * Creation-side validated snapshot staging for dsh-creation-recommendations (R248).
 *
 * Upstream validates a Creator-written bundle in the profile's retained
 * `created-plugins/<id>` copy and then calls `pluginManager.installBundle(<copy>)`.
 * On device the local-import installer (`hostcore/app/dshm-installer.js`, stageLocalPackage)
 * accepts only a plain, non-symlink top-level directory under the app's canonical
 * `<app>/plugin-imports` root and never a directory inside the profile. Instead of
 * weakening that trust boundary, creation/restore exclusively claim the reserved
 * `<app>/plugin-imports/<id>` snapshot directory, prove ownership with an owner marker,
 * copy the validated profile copy entry-by-entry with the unchanged cp/symlink options,
 * validate the exact snapshot with the same generate-bundle validator and then call the
 * existing installBundle(snapshot) path. The installer rules remain untouched and the
 * retained profile copy stays as the restore fallback.
 *
 * Ownership/rollback rules:
 *   - root initialization tolerates concurrent `mkdir` EEXIST and re-validates the
 *     canonical plain root directory afterwards;
 *   - a snapshot directory is claimed with exclusive `mkdir` at the reserved UUID path;
 *     an already existing directory without this bundle's verified owner marker
 *     (`<root>/.dshm-creation-owner-<id>.json`) is a conflict and is always preserved,
 *     even when it contains a plausible generated-bundle manifest;
 *   - owner markers are written exclusively (`wx`) and verified (regular non-symlink file,
 *     matching format/bundle/id/token) before reuse, replacement or cleanup; no path is
 *     followed through symlinks and only the exact reserved snapshot/marker is touched;
 *   - cleanup preserves the snapshot whenever the bundle is installed, its install state
 *     is uncertain, `listBundles` fails, or the profile still references the snapshot via
 *     a `file:` dependency; a failed copy/validation/install recycles only the ownership
 *     token claimed by that attempt;
 *   - repeated/concurrent attempts for one bundle are serialized; an already installed
 *     bundle is never touched.
 *
 * The patch is a pure text transform so tools/pack-core.mjs can apply it to the staged
 * upstream `lib/index.js` without touching any build/archive step.
 */

export const CREATION_SNAPSHOT_MARK = 'DSHM_CREATION_IMPORT_SNAPSHOT';

const MARK = CREATION_SNAPSHOT_MARK;
const ANCHOR_FS_IMPORT =
  'import { cp, lstat, mkdir, readFile, readdir, readlink, realpath } from "node:fs/promises";';
const PATCHED_FS_IMPORT =
  'import { cp, lstat, mkdir, open, readFile, readdir, readlink, realpath, rm } from "node:fs/promises";';
const ANCHOR_PATH_IMPORT =
  'import { dirname, extname, isAbsolute, join, resolve, sep } from "node:path";';
const PATCHED_PATH_IMPORT =
  'import { dirname, extname, isAbsolute, join, resolve, sep, basename } from "node:path";';
const ANCHOR_CLASS_FIELD = '\toperations = /* @__PURE__ */ new Set();\n';
const PATCHED_CLASS_FIELD = ANCHOR_CLASS_FIELD +
  '\tcreationSnapshotQueue = /* @__PURE__ */ new Map();\n';
const ANCHOR_GENERATE_INSTALL = [
  '\t\t\tawait validateGeneratedBundle(directory, bundleName);',
  '\t\t\tsignal.throwIfAborted();',
  '\t\t\tawait this.installProfileCopy(agent, card, directory);',
  '',
].join('\n');
const PATCHED_GENERATE_INSTALL = [
  '\t\t\tawait validateGeneratedBundle(directory, bundleName);',
  '\t\t\tsignal.throwIfAborted();',
  '\t\t\tawait this.installValidatedGeneratedCopy(agent, card, directory, signal);',
  '',
].join('\n');
const ANCHOR_RESTORE_INSTALL = '\t\t\toutcome = await this.installProfileCopy(agent, receipt, directory);';
const PATCHED_RESTORE_INSTALL =
  '\t\t\toutcome = await this.installValidatedGeneratedCopy(agent, receipt, directory, void 0);';
const ANCHOR_UNDO_RECORD = [
  '\t\t\t} : {',
  '\t\t\t\t...previous,',
  '\t\t\t\tphase: result.application === "applied" ? "removed" : previous.phase,',
  '\t\t\t\tapplication: result.application',
  '\t\t\t};',
  '\t\t\tthis.record(agent, card);',
  '',
].join('\n');
const PATCHED_UNDO_RECORD = [
  '\t\t\t} : {',
  '\t\t\t\t...previous,',
  '\t\t\t\tphase: result.application === "applied" ? "removed" : previous.phase,',
  '\t\t\t\tapplication: result.application',
  '\t\t\t};',
  '\t\t\t/* Creation snapshot: only recycle this bundle snapshot after an applied removal. */',
  '\t\t\tif (card.phase === "removed") await this.discardCreationSnapshot(card.bundleName, true);',
  '\t\t\tthis.record(agent, card);',
  '',
].join('\n');
const ANCHOR_CLASS_END = [
  '\t\tthis.record(current, outcome);',
  '\t\treturn outcome;',
  '\t}',
  '};',
  '/**',
  '* Register the page planning skill and the `create_personalized_page` card kind; disposing the plugin stops owned',
  '',
].join('\n');
const PATCHED_CLASS_END_HEAD = [
  '\t\tthis.record(current, outcome);',
  '\t\treturn outcome;',
  '\t}',
].join('\n');

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

function replaceOne(text, anchor, replacement, label) {
  const hits = countOccurrences(text, anchor);
  if (hits !== 1) {
    throw new Error(`Creation snapshot staging patch: expected exactly one ${label} anchor (found ${hits})`);
  }
  return text.replace(anchor, () => replacement);
}

/** Runtime methods injected into PersonalizedPages (class body). */
export function creationSnapshotMethodsSource() {
  return String.raw`	async creationLstat(path) {
		try {
			return await lstat(path);
		} catch (error) {
			if (error?.code === "ENOENT") return void 0;
			throw error;
		}
	}
	/** Resolve the canonical app local-import root, reserved snapshot path and owner marker path. */
	async creationSnapshotPaths(bundleName, createRoot) {
		if (typeof bundleName !== "string" || !bundleName.startsWith(RESERVED_PREFIX)) throw new Error("Created bundle name is outside the reserved namespace.");
		const id = bundleName.slice(RESERVED_PREFIX.length);
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error("Created bundle id is not a reserved snapshot name.");
		const profile = await realpath(this.ctx.profileContext.dir);
		const profiles = dirname(profile);
		const home = dirname(profiles);
		if (basename(profiles) !== "profiles" || basename(home) !== "home" || basename(dirname(home)) !== "dsh") throw new Error("Profile directory is not inside the application data layout.");
		const root = join(dirname(dirname(home)), "plugin-imports");
		let entry = await this.creationLstat(root);
		if (entry === void 0) {
			if (createRoot !== true) throw new Error("Application plugin-imports root does not exist.");
			try {
				await mkdir(root);
			} catch (error) {
				if (error?.code !== "EEXIST") throw error;
			}
			entry = await this.creationLstat(root);
		}
		if (entry === void 0 || entry.isSymbolicLink() || !entry.isDirectory()) throw new Error("Application plugin-imports root must be a plain directory.");
		if ((await realpath(root)) !== root) throw new Error("Application plugin-imports root must be canonical.");
		const snapshot = join(root, id);
		const owner = join(root, ".dshm-creation-owner-" + id + ".json");
		if (snapshot === profile || snapshot.startsWith(profile + sep) || profile.startsWith(snapshot + sep)) throw new Error("Creation snapshot must stay outside the profile directory.");
		if (owner === profile || owner.startsWith(profile + sep) || profile.startsWith(owner + sep)) throw new Error("Creation snapshot owner marker must stay outside the profile directory.");
		return {
			root,
			snapshot,
			owner
		};
	}
	async withCreationSnapshotLock(bundleName, task) {
		const previous = this.creationSnapshotQueue.get(bundleName) ?? Promise.resolve();
		const run = previous.catch(() => void 0).then(task);
		const tail = run.catch(() => void 0);
		this.creationSnapshotQueue.set(bundleName, tail);
		try {
			return await run;
		} finally {
			if (this.creationSnapshotQueue.get(bundleName) === tail) this.creationSnapshotQueue.delete(bundleName);
		}
	}
	async inspectCreationSnapshotOwner(bundleName, ownerPath) {
		if (typeof bundleName !== "string" || !bundleName.startsWith(RESERVED_PREFIX)) return {
			present: false,
			owned: false,
			token: void 0
		};
		const id = bundleName.slice(RESERVED_PREFIX.length);
		const entry = await this.creationLstat(ownerPath);
		if (entry === void 0) return {
			present: false,
			owned: false,
			token: void 0
		};
		if (entry.isSymbolicLink() || !entry.isFile() || entry.size > 4096 || (await realpath(ownerPath)) !== ownerPath) return {
			present: true,
			owned: false,
			token: void 0
		};
		let owner;
		try {
			owner = JSON.parse(await readFile(ownerPath, "utf8"));
		} catch (error) {
			return {
				present: true,
				owned: false,
				token: void 0
			};
		}
		if (owner === null || typeof owner !== "object" || Array.isArray(owner) || owner.format !== "dshm-creation-snapshot-owner-v1" || owner.bundleName !== bundleName || owner.id !== id || owner.snapshot !== id || typeof owner.token !== "string" || owner.token.length === 0) return {
			present: true,
			owned: false,
			token: void 0
		};
		return {
			present: true,
			owned: true,
			token: owner.token
		};
	}
	async claimCreationSnapshotOwner(bundleName, ownerPath) {
		const id = bundleName.slice(RESERVED_PREFIX.length);
		const token = randomUUID();
		const payload = JSON.stringify({
			format: "dshm-creation-snapshot-owner-v1",
			bundleName,
			id,
			snapshot: id,
			token
		}) + "\n";
		let handle;
		try {
			handle = await open(ownerPath, "wx", 384);
		} catch (error) {
			if (error?.code === "EEXIST") throw new Error("Creation snapshot owner marker already exists.");
			throw error;
		}
		try {
			await handle.writeFile(payload, "utf8");
			await handle.close();
		} catch (error) {
			try {
				await handle.close();
			} catch (closeError) {}
			try {
				await rm(ownerPath, { force: false });
			} catch (cleanupError) {}
			throw error;
		}
		const written = await this.inspectCreationSnapshotOwner(bundleName, ownerPath);
		if (!written.owned || written.token !== token) {
			try {
				await rm(ownerPath, { force: false });
			} catch (cleanupError) {}
			throw new Error("Creation snapshot owner marker verification failed.");
		}
		return token;
	}
	async releaseCreationSnapshotOwner(bundleName, ownerPath, token) {
		const owner = await this.inspectCreationSnapshotOwner(bundleName, ownerPath);
		if (!owner.owned || owner.token !== token) return false;
		await rm(ownerPath, { force: false });
		return true;
	}
	async profileReferencesCreationSnapshot(snapshot) {
		const profile = await realpath(this.ctx.profileContext.dir);
		const manifestPath = join(profile, "package.json");
		let raw;
		try {
			raw = await readFile(manifestPath, "utf8");
		} catch (error) {
			if (error?.code === "ENOENT") return false;
			throw error;
		}
		let manifest;
		try {
			manifest = JSON.parse(raw);
		} catch (error) {
			throw new Error("Profile package.json is not readable JSON.");
		}
		if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("Profile package.json is not an object.");
		for (const field of ["dependencies", "peerDependencies"]) {
			const dependencies = manifest[field];
			if (dependencies === void 0 || dependencies === null) continue;
			if (typeof dependencies !== "object" || Array.isArray(dependencies)) throw new Error("Profile package.json dependency table is invalid.");
			for (const value of Object.values(dependencies)) {
				if (typeof value !== "string" || !value.startsWith("file:")) continue;
				const target = value.slice(5);
				if (target === snapshot) return true;
				if (target.length > 0 && resolve(target) === snapshot) return true;
				if (target.length > 0 && resolve(profile, target) === snapshot) return true;
			}
		}
		return false;
	}
	async creationSnapshotSafeToRemove(bundleName, snapshot) {
		let bundles;
		try {
			bundles = await this.ctx.pluginManager.listBundles({ names: [bundleName] });
		} catch (error) {
			return false;
		}
		if (!Array.isArray(bundles)) return false;
		const matches = bundles.filter((bundle) => bundle?.name === bundleName);
		if (matches.length > 1) return false;
		if (matches.length === 1 && matches[0].installed !== false) return false;
		try {
			if (await this.profileReferencesCreationSnapshot(snapshot)) return false;
		} catch (error) {
			return false;
		}
		return true;
	}
	async removeCreationSnapshot(bundleName, expectedToken) {
		if (typeof bundleName !== "string" || !bundleName.startsWith(RESERVED_PREFIX)) return false;
		const { snapshot, owner: ownerPath } = await this.creationSnapshotPaths(bundleName, false);
		const owner = await this.inspectCreationSnapshotOwner(bundleName, ownerPath);
		if (!owner.owned) return false;
		if (expectedToken !== void 0 && owner.token !== expectedToken) return false;
		const entry = await this.creationLstat(snapshot);
		if (entry !== void 0) {
			if (entry.isSymbolicLink() || !entry.isDirectory() || (await realpath(snapshot)) !== snapshot) return false;
			if (!(await this.creationSnapshotSafeToRemove(bundleName, snapshot))) return false;
			await rm(snapshot, { recursive: true, force: false });
		}
		const latest = await this.inspectCreationSnapshotOwner(bundleName, ownerPath);
		if (latest.owned && latest.token === owner.token) await rm(ownerPath, { force: false });
		return true;
	}
	async discardCreationSnapshot(bundleName, warn, token) {
		try {
			return await this.removeCreationSnapshot(bundleName, token);
		} catch (error) {
			if (warn === true) this.ctx.logger.warn("Cannot clean up creation snapshot for %s: %s", String(bundleName), String(error));
			return false;
		}
	}
	async copyCreationSnapshotEntries(source, snapshot) {
		const entries = await readdir(source, { withFileTypes: true });
		for (const entry of entries) {
			const name = entry.name;
			if (name === "." || name === ".." || name.includes("/") || name.includes("\\") || name.includes("\0")) throw new Error("Generated bundle contains an unsafe entry name.");
			await cp(join(source, name), join(snapshot, name), {
				recursive: true,
				force: false,
				errorOnExist: true,
				verbatimSymlinks: true
			});
		}
	}
	async stageCreationSnapshot(profileCopy, bundleName, signal) {
		signal?.throwIfAborted();
		const { snapshot, owner: ownerPath } = await this.creationSnapshotPaths(bundleName, true);
		/* Revalidate the retained source copy before every copy or reuse. */
		await validateGeneratedBundle(profileCopy, bundleName);
		signal?.throwIfAborted();
		const existing = await this.creationLstat(snapshot);
		const owner = await this.inspectCreationSnapshotOwner(bundleName, ownerPath);
		if (existing !== void 0) {
			if (existing.isSymbolicLink() || !existing.isDirectory() || (await realpath(snapshot)) !== snapshot) throw new Error("Creation snapshot path already exists and is not a plain directory.");
			if (!owner.owned) throw new Error("Creation snapshot path already exists and is not owned by this creation.");
			try {
				await validateGeneratedBundle(snapshot, bundleName);
				return {
					snapshot,
					token: owner.token
				};
			} catch (error) {
				const removed = await this.discardCreationSnapshot(bundleName, true, owner.token);
				if (!removed) throw new Error("Existing creation snapshot is invalid and cannot be safely replaced.");
			}
		} else if (owner.present) {
			if (!owner.owned) throw new Error("Creation snapshot owner marker conflicts with this creation.");
			const removed = await this.discardCreationSnapshot(bundleName, true, owner.token);
			if (!removed) throw new Error("Stale creation snapshot owner marker cannot be safely replaced.");
		}
		signal?.throwIfAborted();
		const token = await this.claimCreationSnapshotOwner(bundleName, ownerPath);
		try {
			const raced = await this.creationLstat(snapshot);
			if (raced !== void 0) throw new Error("Creation snapshot path already exists and is not owned by this creation.");
			signal?.throwIfAborted();
			await mkdir(snapshot);
			await this.copyCreationSnapshotEntries(profileCopy, snapshot);
			signal?.throwIfAborted();
			await validateGeneratedBundle(snapshot, bundleName);
			return {
				snapshot,
				token
			};
		} catch (error) {
			await this.discardCreationSnapshot(bundleName, true, token);
			throw error;
		}
	}
	async installValidatedGeneratedCopy(agent, card, profileCopy, signal) {
		return this.withCreationSnapshotLock(card.bundleName, async () => {
			signal?.throwIfAborted();
			const [installed] = await this.ctx.pluginManager.listBundles({ names: [card.bundleName] });
			if (installed?.installed === true) {
				const current = this.currentRoot(agent.id);
				const outcome = {
					...card,
					phase: "installed"
				};
				if (current !== void 0) this.record(current, outcome);
				return outcome;
			}
			const staged = await this.stageCreationSnapshot(profileCopy, card.bundleName, signal);
			let outcome;
			try {
				signal?.throwIfAborted();
				outcome = await this.installProfileCopy(agent, card, staged.snapshot);
			} catch (error) {
				await this.discardCreationSnapshot(card.bundleName, true, staged.token);
				throw error;
			}
			if (outcome === void 0) return void 0;
			if (outcome.phase !== "installed") await this.discardCreationSnapshot(card.bundleName, true, staged.token);
			return outcome;
		});
	}
`;
}

function assertAlreadyPatched(text) {
  if (countOccurrences(text, MARK) !== 1) {
    throw new Error('Creation snapshot staging patch: marker present but not exactly once (partial/conflicting state)');
  }
  if (!text.includes(PATCHED_FS_IMPORT) || !text.includes(PATCHED_PATH_IMPORT)) {
    throw new Error('Creation snapshot staging patch: marker present but runtime imports are incomplete');
  }
  if (!text.includes('creationSnapshotQueue = /* @__PURE__ */ new Map();') ||
      !text.includes('async installValidatedGeneratedCopy(agent, card, profileCopy, signal) {') ||
      !text.includes('async inspectCreationSnapshotOwner(bundleName, ownerPath) {') ||
      !text.includes(PATCHED_GENERATE_INSTALL) || !text.includes(PATCHED_RESTORE_INSTALL) ||
      !text.includes(PATCHED_UNDO_RECORD)) {
    throw new Error('Creation snapshot staging patch: marker present but injected code is incomplete');
  }
  if (text.includes('await this.installProfileCopy(agent, card, directory);') ||
      text.includes('outcome = await this.installProfileCopy(agent, receipt, directory);')) {
    throw new Error('Creation snapshot staging patch: marker present but original install call remains');
  }
}

/** Apply the creation snapshot staging patch to dsh-creation-recommendations lib/index.js. */
export function patchCreationSnapshotStaging(text) {
  if (typeof text !== 'string') throw new Error('Creation snapshot staging patch: input must be source text');
  if (text.includes(MARK)) {
    assertAlreadyPatched(text);
    return text;
  }
  if (text.includes('installValidatedGeneratedCopy') || text.includes('creationSnapshotQueue')) {
    throw new Error('Creation snapshot staging patch: injected identifiers already exist without marker');
  }
  let next = replaceOne(text, ANCHOR_FS_IMPORT, PATCHED_FS_IMPORT, 'fs/promises import');
  next = replaceOne(next, ANCHOR_PATH_IMPORT, PATCHED_PATH_IMPORT, 'path import');
  next = replaceOne(next, ANCHOR_CLASS_FIELD, PATCHED_CLASS_FIELD, 'PersonalizedPages snapshot queue field');
  next = replaceOne(next, ANCHOR_GENERATE_INSTALL, PATCHED_GENERATE_INSTALL, 'generate install call');
  next = replaceOne(next, ANCHOR_RESTORE_INSTALL, PATCHED_RESTORE_INSTALL, 'restore install call');
  next = replaceOne(next, ANCHOR_UNDO_RECORD, PATCHED_UNDO_RECORD, 'undo record site');
  const methods = '\t/* ' + MARK + ': validated snapshot staging under <app>/plugin-imports */\n' +
    creationSnapshotMethodsSource();
  next = replaceOne(next, ANCHOR_CLASS_END, PATCHED_CLASS_END_HEAD + '\n' + methods + '};\n/**\n' +
    '* Register the page planning skill and the `create_personalized_page` card kind; disposing the plugin stops owned\n',
  'PersonalizedPages class end');
  return next;
}