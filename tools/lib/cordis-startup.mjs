import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const originalSpecialProperty = `const RESERVED_WORDS = ["prototype", "then"];
function isSpecialProperty(prop) {
	return typeof prop === "symbol" || RESERVED_WORDS.includes(prop) || parseInt(prop).toString() === prop || prop.startsWith("_");
}`;
const fastSpecialProperty = `const defaultEventResolve = EventsService.prototype._resolve;
const defaultEventWaterfall = EventsService.prototype.waterfall;
function isSpecialProperty(prop) {
	if (typeof prop === "symbol" || prop === "then" || prop === "prototype" || prop === "NaN") return true;
	const first = prop.charCodeAt(0);
	// Ordinary names cannot be the canonical spelling of an integer.
	return first === 95 || ((first === 45 || (first >= 48 && first <= 57)) && parseInt(prop).toString() === prop);
}`;

const serviceRead = '\t\t\tif (Reflect.has(target, prop)) return getTraceable(ctx, Reflect.get(target, prop, ctx));';
// A successful read with the stock dispatcher and no observers needs no error or waterfall.
const fastServiceRead = `${serviceRead}
			const def = target.reflect.props[prop];
			if (def?.type !== "accessor") {
				const site = ctx[symbols.shadow] ?? ctx;
				if (!site.fiber.runtime) return ctx.reflect.get(prop, false);
				const events = ctx.events;
				if (events?.[symbols.original] === target.events && !target.events._hooks["internal/get"]?.length &&
					events._resolve === defaultEventResolve && events.waterfall === defaultEventWaterfall) {
					const key = site[symbols.isolate][prop];
					let fiber = site.fiber;
					while (true) {
						let impl = fiber.committed?.[prop];
						for (const provision of fiber.provisions) if (provision.name === prop && provision.ctx[symbols.isolate][prop] === key) impl = provision;
						if (impl) return getTraceable(ctx, impl.value);
						if (prop in fiber.inject || !fiber.runtime || fiber.parent[symbols.isolate][prop] !== key) break;
						fiber = fiber.parent.fiber;
					}
				}
			}`;

// The service store spans the whole context tree. A fiber with no
// provisions cannot own any entries. For one provision verify the live
// isolation key. Leave the ordered scan intact for multiple services.
const scan = 'for (const key of Reflect.ownKeys(this.ctx.reflect.store)) {';
const owned = `if (globalThis.__dshmProfileMount) {
			if (!this.provisions.size) return;
			if (this.provisions.size === 1) {
				const impl = this.provisions.values().next().value;
				if (this.ctx.reflect.store[impl.isolate] === impl && impl.ctx.fiber === this) {
					this.ctx.isolate(impl.name, impl.isolate).reflect.notify([impl.name]);
				}
				return;
			}
		}
		${scan}`;
const notify = 'for (const runtime of this.ctx.registry.values()) for (const fiber of runtime.fibers) {';
const skipEmpty = `if (globalThis.__dshmProfileMount && Array.isArray(names) && !names.length) return;
		${notify}`;
const mountEdits = [[scan, owned], [notify, skipEmpty]];

const edits = [[originalSpecialProperty, fastSpecialProperty], [serviceRead, fastServiceRead]];

export function cordisStartupSource(source, enabled = true) {
  const patched = source.includes('const defaultEventResolve = EventsService.prototype._resolve;');
  for (const edit of edits) {
    const current = edit[Number(patched)];
    if (source.split(current).length !== 2) throw new Error('Review Cordis startup anchor');
    if (patched !== enabled) source = source.replace(current, () => edit[Number(enabled)]);
  }
  return serviceMountSource(source, enabled);
}

export function serviceMountSource(source, enabled = true) {
  const mounted = source.includes('globalThis.__dshmProfileMount');
  for (const edit of mountEdits) {
    const current = edit[Number(mounted)];
    if (source.split(current).length !== 2) throw new Error('Review Cordis service notification anchor');
    if (mounted !== enabled) source = source.replace(current, () => edit[Number(enabled)]);
  }
  return source;
}

export function patchCordisStartup(stage) {
  const file = join(stage, 'node_modules', '@deepseek-ai', 'cordis', 'lib', 'index.js');
  const before = readFileSync(file, 'utf8');
  const after = cordisStartupSource(before);
  if (after === before) return;
  const temporary = file + '.dshm-' + process.pid + '.tmp';
  writeFileSync(temporary, after);
  renameSync(temporary, file);
}
