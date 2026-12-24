/**
 * Node ESM loader for dependency-free ArkTS model files (.ets).
 *
 * Why: transcript/session projection lives in real .ets sources, and copying the
 * algorithm into JS makes a perf benchmark measure the copy instead of the code
 * that ships. Node 24 can strip TypeScript types, so the loader:
 *   · maps the two leaf packages (`appstate`, `connection`) to a shared shim;
 *   · resolves extensionless relative imports to `.ets`;
 *   · strips types with `stripTypeScriptTypes(..., { mode: 'transform' })`.
 *
 * Scope is deliberately narrow: only pure model modules can be loaded this way.
 * UI structs, decorators, @kit imports and native bindings are out of scope.
 *
 * Usage:
 *   import { register } from 'node:module';
 *   register(new URL('../lib/ets-loader.mjs', import.meta.url));
 *   const model = await import(pathToFileURL(ETS_PATH).href);
 */
import { readFileSync, existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve as resolvePath } from 'node:path';

const STUB_SCHEME = 'dshm-ets-stub:';
const runtimeUrl = new URL('./ets-runtime.mjs', import.meta.url).href;
const stubSource = `export * from ${JSON.stringify(runtimeUrl)};\n`;

function isStub(specifier) {
  return specifier === 'appstate' || specifier === 'connection';
}

export async function resolve(specifier, context, nextResolve) {
  if (isStub(specifier)) {
    return { url: STUB_SCHEME + specifier, shortCircuit: true };
  }
  if (specifier.startsWith('.') && context.parentURL !== undefined && context.parentURL.startsWith('file:')) {
    const base = dirname(fileURLToPath(context.parentURL));
    let target = resolvePath(base, specifier);
    if (!existsSync(target) && existsSync(`${target}.ets`)) target = `${target}.ets`;
    if (existsSync(target)) return { url: pathToFileURL(target).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith(STUB_SCHEME)) {
    return { format: 'module', source: stubSource, shortCircuit: true };
  }
  if (url.startsWith('file:') && url.endsWith('.ets')) {
    const source = stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  }
  return nextLoad(url, context);
}
