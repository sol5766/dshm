/**
 * R261 legacy `@deepseek-ai/dsh-session/surface` shim for the packed core.
 * Better Sidebar 0.33.0 imports `{ foldSurface, isSurfaceEligibleType }` from this removed
 * subpath; both remain public root exports of staged dsh-session / dsh-session-store.
 * Scope is only `<stage>/node_modules/@deepseek-ai/dsh-session`. An upstream non-shim
 * `./surface` is preserved untouched; unknown shim files are refused.
 */
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LEGACY_SESSION_SURFACE_SUBPATH = '@deepseek-ai/dsh-session/surface';
export const SHIM_EXPORT_KEY = './surface';
export const SHIM_EXPORT_TARGET = './lib/dshm-session-surface.js';
export const SHIM_SOURCE = `/* DSHM_SESSION_SURFACE_SHIM_R261: legacy dsh-session/surface -> real public root exports. */
export { isSurfaceEligibleType } from "@deepseek-ai/dsh-session";
export { foldSurface } from "@deepseek-ai/dsh-session-store";
`;

const fail = (message) => { throw new Error(`[session-surface-shim] ${message}`); };

function lstat(path) {
  try { return lstatSync(path); } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    throw error;
  }
}
function plainDir(path, label) {
  const stat = lstat(path);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) fail(`${label} 缺失或不是普通目录：${path}`);
}
function plainFile(path, label) {
  const stat = lstat(path);
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) fail(`${label} 缺失或不是普通文件：${path}`);
}
function inside(root, path, label) {
  const rel = relative(root, path);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) fail(`${label} 越出作用域：${path}`);
}
function readPkg(dir, name, label) {
  const path = join(dir, 'package.json');
  plainFile(path, `${label} package.json`);
  const raw = readFileSync(path, 'utf8');
  let pkg;
  try { pkg = JSON.parse(raw); } catch (error) { fail(`${label} package.json 不是合法 JSON：${error.message}`); }
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) fail(`${label} package.json 不是对象`);
  if (pkg.name !== name) fail(`${label} 包名不是 ${name}`);
  if (!pkg.exports || typeof pkg.exports !== 'object' || Array.isArray(pkg.exports)) fail(`${label} 缺少对象形式 exports`);
  return { path, pkg };
}
function rootEntry(pkg, dir, label) {
  const root = pkg.exports['.'];
  const target = typeof root === 'string' ? root
    : root && typeof root === 'object' && !Array.isArray(root)
      ? (typeof root.default === 'string' ? root.default : (typeof root.import === 'string' ? root.import : null))
      : null;
  if (!target || !target.startsWith('./')) fail(`${label} exports["."] 缺少本地 default/import 入口`);
  const entry = resolve(dir, target);
  const rel = relative(dir, entry);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) fail(`${label} 根入口越出包目录：${target}`);
  plainFile(entry, `${label} 根入口`);
  return entry;
}
function exposes(source, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\bexport\\s+(?:async\\s+)?function\\s+${escaped}\\b`).test(source)
    || new RegExp(`\\bexport\\s+(?:const|let|var|class)\\s+${escaped}\\b`).test(source)
    || new RegExp(`\\bexport\\s*\\{[^}]*\\b${escaped}\\b[^}]*\\}`).test(source);
}
const isOwnEntry = (entry) => entry === SHIM_EXPORT_TARGET
  || (entry !== null && typeof entry === 'object' && !Array.isArray(entry) && entry.default === SHIM_EXPORT_TARGET);

function writeFileAtomic(filePath, content) {
  const tmp = join(dirname(filePath), `.dshm-session-surface-${process.pid}-${Math.random().toString(36).slice(2)}.tmp`);
  try {
    writeFileSync(tmp, content, { encoding: 'utf8', flag: 'wx' });
    renameSync(tmp, filePath);
  } finally {
    try { if (existsSync(tmp)) rmSync(tmp, { force: true }); } catch { /* best effort */ }
  }
}

/** @param {string} stage packed core stage root; returns {changed, reason, subpath, shim, target} */
export function ensureLegacySessionSurfaceShim(stage) {
  if (typeof stage !== 'string' || !stage || !isAbsolute(stage)) fail('stage 必须是打包暂存目录的绝对路径');
  const stageDir = resolve(stage);
  plainDir(stageDir, '打包暂存目录');
  const stageReal = realpathSync(stageDir);
  const scope = join(stageDir, 'node_modules', '@deepseek-ai');
  plainDir(join(stageDir, 'node_modules'), 'stage node_modules');
  plainDir(scope, 'stage @deepseek-ai');
  const sessionDir = join(scope, 'dsh-session');
  plainDir(sessionDir, 'stage dsh-session');
  inside(stageReal, realpathSync(sessionDir), 'dsh-session');
  const session = readPkg(sessionDir, '@deepseek-ai/dsh-session', 'dsh-session');
  const base = {
    subpath: LEGACY_SESSION_SURFACE_SUBPATH,
    shim: join(sessionDir, 'lib', 'dshm-session-surface.js'),
    target: SHIM_EXPORT_TARGET,
  };
  const existingEntry = session.pkg.exports[SHIM_EXPORT_KEY];
  // Upstream restored ./surface itself: preserve as-is; do not require store or touch files.
  if (existingEntry !== undefined && !isOwnEntry(existingEntry)) {
    return { changed: false, reason: 'official-subpath-present', ...base };
  }
  // Own shim add/verify: shim-path conflicts first, then real public root exports.
  const libDir = join(sessionDir, 'lib');
  plainDir(libDir, 'dsh-session lib');
  inside(realpathSync(sessionDir), realpathSync(libDir), 'dsh-session lib');
  const shimStat = lstat(base.shim);
  if (shimStat && (shimStat.isSymbolicLink() || !shimStat.isFile())) fail(`shim 目标不是普通文件：${base.shim}`);
  const existingShim = shimStat ? readFileSync(base.shim, 'utf8') : null;
  if (existingShim !== null && existingShim !== SHIM_SOURCE) fail(`shim 目标已存在且内容未知，拒绝覆盖：${base.shim}`);
  if (existingEntry !== undefined && existingShim === null) fail(`./surface 已指向本 shim 但 shim 缺失（半成品）：${base.shim}`);
  if (existingEntry !== undefined && existingShim === SHIM_SOURCE) return { changed: false, reason: 'already-applied', ...base };

  const sessionRoot = rootEntry(session.pkg, sessionDir, 'dsh-session');
  if (!exposes(readFileSync(sessionRoot, 'utf8'), 'isSurfaceEligibleType')) fail(`dsh-session 根入口未公开导出 isSurfaceEligibleType：${sessionRoot}`);
  const storeDir = join(scope, 'dsh-session-store');
  plainDir(storeDir, 'stage dsh-session-store');
  inside(stageReal, realpathSync(storeDir), 'dsh-session-store');
  const store = readPkg(storeDir, '@deepseek-ai/dsh-session-store', 'dsh-session-store');
  const storeRoot = rootEntry(store.pkg, storeDir, 'dsh-session-store');
  if (!exposes(readFileSync(storeRoot, 'utf8'), 'foldSurface')) fail(`dsh-session-store 根入口未公开导出 foldSurface：${storeRoot}`);

  const nextRaw = JSON.stringify({
    ...session.pkg, exports: { ...session.pkg.exports, [SHIM_EXPORT_KEY]: SHIM_EXPORT_TARGET },
  }, null, 2) + '\n';
  let wroteShim = false;
  try {
    if (existingShim === null) { writeFileAtomic(base.shim, SHIM_SOURCE); wroteShim = true; }
    writeFileAtomic(session.path, nextRaw);
  } catch (error) {
    if (wroteShim) { try { rmSync(base.shim, { force: true }); } catch { /* best effort */ } }
    throw error;
  }
  return { changed: true, reason: 'installed', ...base };
}

/* ── fixture self-test: `node tools/lib/session-surface-shim.mjs --self-test` ── */
function writeFixture(stage, { official = false, storeExport = true } = {}) {
  const scope = join(stage, 'node_modules', '@deepseek-ai');
  const sessionDir = join(scope, 'dsh-session');
  const storeDir = join(scope, 'dsh-session-store');
  mkdirSync(join(sessionDir, 'lib'), { recursive: true });
  mkdirSync(join(storeDir, 'lib'), { recursive: true });
  const exports = {
    '.': { types: './lib/types/index.d.ts', default: './lib/index.js' },
    './types': { types: './lib/types/types.d.ts', default: './lib/types/types.js' },
    './package.json': './package.json',
    './future-official': './lib/future-official.js',
  };
  if (official) exports['./surface'] = './lib/official-surface.js';
  writeFileSync(join(sessionDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-session', version: '0.0.0-fixture', type: 'module', exports,
  }, null, 2) + '\n');
  writeFileSync(join(sessionDir, 'lib', 'index.js'),
    'export function isSurfaceEligibleType(type) { return type === "user/message"; }\n');
  writeFileSync(join(storeDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-session-store', version: '0.0.0-fixture', type: 'module',
    exports: { '.': { default: './lib/index.js' }, './package.json': './package.json' },
  }, null, 2) + '\n');
  writeFileSync(join(storeDir, 'lib', 'index.js'), storeExport
    ? 'export function foldSurface(events, projections = []) { return { events, projections }; }\n'
    : 'const foldSurface = () => {};\n');
  return { storeDir, pkgPath: join(sessionDir, 'package.json'), shimPath: join(sessionDir, 'lib', 'dshm-session-surface.js') };
}

const check = (cond, why) => { if (!cond) throw new Error(`[session-surface-shim self-test] ${why}`); };

export async function runSelfTest() {
  const root = mkdtempSync(join(tmpdir(), 'dshm-session-surface-selftest-'));
  try {
    const stage = join(root, 'stage');
    const fx = writeFixture(stage);
    check(ensureLegacySessionSurfaceShim(stage).changed === true, 'first run installs');
    const pkgText = readFileSync(fx.pkgPath, 'utf8');
    const pkg = JSON.parse(pkgText);
    check(pkg.exports['./surface'] === SHIM_EXPORT_TARGET, './surface points to shim');
    check(pkg.exports['.']?.default === './lib/index.js' && pkg.exports['./future-official'] === './lib/future-official.js',
      'original/unknown official exports preserved');
    const probe = join(stage, 'probe.mjs');
    writeFileSync(probe, [
      'import { isSurfaceEligibleType as rootGuard } from "@deepseek-ai/dsh-session";',
      'import { foldSurface as rootFold } from "@deepseek-ai/dsh-session-store";',
      'import { isSurfaceEligibleType, foldSurface } from "@deepseek-ai/dsh-session/surface";',
      'export { rootGuard, rootFold, isSurfaceEligibleType, foldSurface };', '',
    ].join('\n'));
    const loaded = await import(pathToFileURL(probe).href);
    check(Object.keys(loaded).sort().join(',') === 'foldSurface,isSurfaceEligibleType,rootFold,rootGuard', 'exact import names');
    check(loaded.isSurfaceEligibleType === loaded.rootGuard && loaded.foldSurface === loaded.rootFold, 'original function identity');
    const shimText = readFileSync(fx.shimPath, 'utf8');
    const second = ensureLegacySessionSurfaceShim(stage);
    check(second.changed === false && second.reason === 'already-applied', 'second run is no-op');
    check(readFileSync(fx.pkgPath, 'utf8') === pkgText && readFileSync(fx.shimPath, 'utf8') === shimText, 'idempotent bytes');

    const official = join(root, 'official');
    const off = writeFixture(official, { official: true });
    rmSync(off.storeDir, { recursive: true, force: true });
    const offBefore = readFileSync(off.pkgPath, 'utf8');
    const offRes = ensureLegacySessionSurfaceShim(official);
    check(offRes.reason === 'official-subpath-present' && readFileSync(off.pkgPath, 'utf8') === offBefore
      && !existsSync(off.shimPath), 'official ./surface preserved without store');

    const bad = join(root, 'bad');
    const badFx = writeFixture(bad, { storeExport: false });
    const badPkg = readFileSync(badFx.pkgPath, 'utf8');
    let err = '';
    try { ensureLegacySessionSurfaceShim(bad); } catch (error) { err = error.message; }
    check(/foldSurface/.test(err) && readFileSync(badFx.pkgPath, 'utf8') === badPkg && !existsSync(badFx.shimPath), 'failed run writes nothing');
    writeFileSync(badFx.shimPath, 'export const foreign = 1;\n');
    err = '';
    try { ensureLegacySessionSurfaceShim(bad); } catch (error) { err = error.message; }
    check(/未知/.test(err) && readFileSync(badFx.shimPath, 'utf8') === 'export const foreign = 1;\n', 'unknown shim refused');
    console.log('[session-surface-shim] ✓ self-test passed: names/identity + idempotency + guards');
  } finally {
    try { rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (!process.argv.includes('--self-test')) { console.error('usage: node tools/lib/session-surface-shim.mjs --self-test'); process.exit(2); }
  await runSelfTest();
}