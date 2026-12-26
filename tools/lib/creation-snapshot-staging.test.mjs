import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import installer from '../../hostcore/app/dshm-installer.js'
import {
  CREATION_SNAPSHOT_MARK,
  creationSnapshotMethodsSource,
  patchCreationSnapshotStaging,
} from './creation-snapshot-staging.mjs'

const ID = '11111111-2222-4333-8444-555555555555'
const ID2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const RESERVED = '@dsh-local/view-'
const nameOf = (id) => RESERVED + id

function makeFixture(text) {
  return [
    'import { cp, lstat, mkdir, readFile, readdir, readlink, realpath } from "node:fs/promises";',
    'import { dirname, extname, isAbsolute, join, resolve, sep } from "node:path";',
    'var PersonalizedPages = class {',
    '\toperations = /* @__PURE__ */ new Set();',
    '\tasync generate() {',
    '\t\t\tawait validateGeneratedBundle(directory, bundleName);',
    '\t\t\tsignal.throwIfAborted();',
    '\t\t\tawait this.installProfileCopy(agent, card, directory);',
    '\t\t}',
    '\tasync restore() {',
    '\t\t\toutcome = await this.installProfileCopy(agent, receipt, directory);',
    '\t\t}',
    '\tasync decide() {',
    '\t\t\tconst card = result === void 0 ? {',
    '\t\t\t\t...previous,',
    '\t\t\t\tphase: "removed",',
    '\t\t\t\tapplication: "applied"',
    '\t\t\t} : {',
    '\t\t\t\t...previous,',
    '\t\t\t\tphase: result.application === "applied" ? "removed" : previous.phase,',
    '\t\t\t\tapplication: result.application',
    '\t\t\t};',
    '\t\t\tthis.record(agent, card);',
    '\t\t}',
    '\tasync installProfileCopy() {',
    '\t\tthis.record(current, outcome);',
    '\t\treturn outcome;',
    '\t}',
    '};',
    '/**',
    '* Register the page planning skill and the `create_personalized_page` card kind; disposing the plugin stops owned',
    '',
  ].join('\n').replace('result === void 0 ? {', 'result === void 0 ? {')
}

test('patch is idempotent, refuses missing anchors and never embeds probe paths', (t) => {
  const base = makeFixture()
  const once = patchCreationSnapshotStaging(base)
  assert.notEqual(once, base)
  assert.equal(once.split(CREATION_SNAPSHOT_MARK).length - 1, 1)
  assert.equal(patchCreationSnapshotStaging(once), once)
  assert.equal(once.includes('dshm-r245-host'), false)
  assert.equal(/[A-Za-z]:[\\/]Temp[\\/]/.test(once), false)
  assert.equal(once.includes('await this.installProfileCopy(agent, card, directory);'), false)
  assert.equal(once.includes('outcome = await this.installProfileCopy(agent, receipt, directory);'), false)
  assert.equal(once.includes('installValidatedGeneratedCopy(agent, card, directory, signal)'), true)
  assert.equal(once.includes('installValidatedGeneratedCopy(agent, receipt, directory, void 0)'), true)

  const dir = fs.mkdtempSync(path.join(tmpdir(), 'dshm-creation-patch-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'index.js')
  fs.writeFileSync(file, once)
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  assert.equal(check.status, 0, check.stderr)

  const broken = base.replace('await this.installProfileCopy(agent, card, directory);', 'await installOther();')
  assert.throws(() => patchCreationSnapshotStaging(broken), /install call anchor/)
  const halfPatched = once.replace('async installValidatedGeneratedCopy(agent, card, profileCopy, signal) {', 'async removedForTest() {')
  assert.throws(() => patchCreationSnapshotStaging(halfPatched), /injected code is incomplete/)
})

async function loadHarness(t) {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'dshm-creation-harness-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'harness.mjs')
  const source = [
    'import { cp as copyRaw, lstat, mkdir, open, readFile, readdir, realpath, rm } from "node:fs/promises";',
    'import { basename, dirname, join, resolve, sep } from "node:path";',
    'import { randomUUID } from "node:crypto";',
    'const RESERVED_PREFIX = "@dsh-local/view-";',
    'let validateHook = async () => {};',
    'let installHook = async () => {};',
    'let copyHook = void 0;',
    'export function setValidateHook(fn) { validateHook = fn; }',
    'export function setInstallHook(fn) { installHook = fn; }',
    'export function setCopyHook(fn) { copyHook = fn; }',
    'async function cp(src, dest, options) { return copyHook !== void 0 ? copyHook(src, dest, options) : copyRaw(src, dest, options); }',
    'async function validateGeneratedBundle(directory, name) { return validateHook(directory, name); }',
    'export class SnapshotHost {',
    '  ctx;',
    '  creationSnapshotQueue = new Map();',
    '  records = [];',
    '  currentRoot(id) { return { id }; }',
    '  record(agent, card) { this.records.push(card); }',
    '  async installProfileCopy(agent, card, directory) { return installHook(agent, card, directory); }',
    creationSnapshotMethodsSource(),
    '}',
    '',
  ].join('\n')
  fs.writeFileSync(file, source)
  return import(pathToFileURL(file).href)
}

function validateBundle(directory, name) {
  const root = fs.realpathSync(directory)
  const manifestPath = path.join(root, 'package.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.name !== name) throw new Error('wrong package name')
  if (typeof manifest.version !== 'string' || manifest.version.length === 0) throw new Error('missing version')
  if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') throw new Error('wrong patch manifest')
  const patchFile = path.resolve(root, manifest.dsh.bundle.patch)
  if (!fs.realpathSync(patchFile).startsWith(root + path.sep) || !fs.statSync(patchFile).isFile()) throw new Error('patch missing')
  const mainFile = path.resolve(root, manifest.main ?? './index.js')
  if (!fs.realpathSync(mainFile).startsWith(root + path.sep) || !fs.statSync(mainFile).isFile()) throw new Error('entry missing')
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        const link = fs.readlinkSync(full)
        if (path.isAbsolute(link)) throw new Error('absolute link')
        const resolved = fs.realpathSync(path.resolve(path.dirname(full), link))
        if (!resolved.startsWith(root + path.sep)) throw new Error('link escapes bundle')
      } else if (entry.isDirectory()) walk(full)
    }
  }
  walk(root)
}

function writeBundle(directory, name, extra = {}) {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({
    name,
    version: '0.1.0',
    main: './index.js',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
    ...extra,
  }))
  fs.writeFileSync(path.join(directory, 'cordis.patch.yml'), [
    '- insert:',
    `  - id: "${name}:page"`,
    `    name: "${name}"`,
    '',
  ].join('\n'))
  fs.writeFileSync(path.join(directory, 'index.js'), 'export const value = 1;\n')
}

function ownerMarkerPath(root, name) {
  const id = name.slice(RESERVED.length)
  return path.join(root, '.dshm-creation-owner-' + id + '.json')
}

function writeOwnerMarker(root, name, token = 'test-owned-token') {
  const id = name.slice(RESERVED.length)
  const marker = ownerMarkerPath(root, name)
  fs.writeFileSync(marker, JSON.stringify({
    format: 'dshm-creation-snapshot-owner-v1',
    bundleName: name,
    id,
    snapshot: id,
    token,
  }) + '\n')
  return marker
}

function setup(t, { makeImportsRoot = true } = {}) {
  const base = fs.mkdtempSync(path.join(tmpdir(), 'dshm-creation-snapshot-'))
  t.after(() => {
    assert.equal(path.dirname(base), path.resolve(tmpdir()))
    fs.rmSync(base, { recursive: true, force: true })
  })
  const app = path.join(base, 'app')
  const homeDir = path.join(app, 'dsh', 'home')
  const profileDir = path.join(homeDir, 'profiles', 'ondevice')
  const importsRoot = path.join(app, 'plugin-imports')
  fs.mkdirSync(profileDir, { recursive: true })
  if (makeImportsRoot) fs.mkdirSync(importsRoot, { recursive: true })
  return { base, app, homeDir, profileDir, importsRoot }
}

// Mirrors the installer's canonical local-import gate (inside <app>/plugin-imports,
// realpath(directory) === directory, plain directory, not inside profile) and the
// resulting profile placement (`file:<snapshot>` dependency + node_modules copy).
// The real installer's own profile-copy rejection is asserted separately below.
function mockInstall(s, agent, card, directory) {
  const home = fs.realpathSync(s.homeDir)
  const root = path.join(path.dirname(path.dirname(home)), 'plugin-imports')
  assert.equal(fs.realpathSync(root), root)
  assert.equal(path.resolve(directory).startsWith(root + path.sep), true)
  assert.equal(fs.realpathSync(directory), directory)
  assert.equal(fs.statSync(directory).isDirectory(), true)
  const profile = fs.realpathSync(s.profileDir)
  assert.equal(profile === directory || profile.startsWith(directory + path.sep) || directory.startsWith(profile + path.sep), false)
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'))
  const dest = path.join(s.profileDir, 'node_modules', manifest.name)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.rmSync(dest, { recursive: true, force: true })
  fs.cpSync(directory, dest, { recursive: true })
  const pkgPath = path.join(s.profileDir, 'package.json')
  const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : {}
  pkg.dependencies = { ...(pkg.dependencies ?? {}), [manifest.name]: 'file:' + directory }
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2))
  return { ...card, phase: 'installed', application: 'applied' }
}

function mockRemove(s, name) {
  fs.rmSync(path.join(s.profileDir, 'node_modules', name), { recursive: true, force: true })
  const pkgPath = path.join(s.profileDir, 'package.json')
  if (!fs.existsSync(pkgPath)) return
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  if (pkg.dependencies) delete pkg.dependencies[name]
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2))
}

async function makeHost(t, setupResult, { validate = validateBundle, install } = {}) {
  const mod = await loadHarness(t)
  mod.setValidateHook(validate)
  const { profileDir } = setupResult
  const isInstalled = (name) => fs.existsSync(path.join(profileDir, 'node_modules', name, 'package.json'))
  mod.setInstallHook(install ?? ((agent, card, directory) => mockInstall(setupResult, agent, card, directory)))
  const host = new mod.SnapshotHost()
  host.ctx = {
    profileContext: { dir: profileDir },
    pluginManager: {
      listBundles: async ({ names }) => names.map((name) => ({ name, installed: isInstalled(name) })),
    },
    logger: { warn() {} },
  }
  return host
}

test('validated profile copy is refused by installer unchanged; staged snapshot installs and keeps profile copy', async (t) => {
  const s = setup(t)
  const id = ID
  const name = nameOf(id)
  const profileCopy = path.join(s.profileDir, 'created-plugins', id)
  writeBundle(profileCopy, name)

  const direct = await installer.installSpec(profileCopy, { homeDir: s.homeDir, profile: 'ondevice', enabled: false })
  assert.equal(direct.ok, false)
  assert.match(direct.error, /plugin-imports/)

  const host = await makeHost(t, s)
  const card = { cardId: 'card-1', phase: 'creating', bundleName: name, slot: 'page' }
  const outcome = await host.installValidatedGeneratedCopy({ id: 'agent-1' }, card, profileCopy, new AbortController().signal)
  assert.equal(outcome.phase, 'installed')
  assert.equal(outcome.application, 'applied')

  const snapshot = path.join(s.importsRoot, id)
  assert.equal(fs.existsSync(snapshot), true)
  assert.equal(fs.existsSync(path.join(profileCopy, 'index.js')), true)
  const installedCopy = path.join(s.profileDir, 'node_modules', name)
  assert.equal(fs.readFileSync(path.join(installedCopy, 'index.js'), 'utf8'), 'export const value = 1;\n')
  assert.deepEqual(fs.readdirSync(installedCopy).sort(), ['cordis.patch.yml', 'index.js', 'package.json'])
  assert.equal(fs.existsSync(ownerMarkerPath(s.importsRoot, name)), true)
  const pkg = JSON.parse(fs.readFileSync(path.join(s.profileDir, 'package.json'), 'utf8'))
  assert.equal(pkg.dependencies[name], 'file:' + snapshot)

  // Active install snapshot is never deleted by cleanup; undo removes only this bundle snapshot.
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.equal(fs.existsSync(snapshot), true)
  assert.equal(fs.existsSync(ownerMarkerPath(s.importsRoot, name)), true)
  const sibling = path.join(s.importsRoot, ID2)
  fs.mkdirSync(sibling)
  mockRemove(s, name)
  assert.equal(await host.discardCreationSnapshot(name, true), true)
  assert.equal(fs.existsSync(snapshot), false)
  assert.equal(fs.existsSync(ownerMarkerPath(s.importsRoot, name)), false)
  assert.equal(fs.existsSync(sibling), true)
  assert.equal(fs.existsSync(profileCopy), true)
})

test('missing imports root is created canonically; restore reuses or restages from retained copy', async (t) => {
  const s = setup(t, { makeImportsRoot: false })
  const id = ID
  const name = nameOf(id)
  const profileCopy = path.join(s.profileDir, 'created-plugins', id)
  writeBundle(profileCopy, name)
  const host = await makeHost(t, s)
  const card = { cardId: 'card-2', phase: 'installing', bundleName: name, slot: 'page' }
  const first = await host.installValidatedGeneratedCopy({ id: 'agent-2' }, card, profileCopy, undefined)
  assert.equal(first.phase, 'installed')
  const snapshot = path.join(s.importsRoot, id)
  assert.equal(fs.existsSync(snapshot), true)
  assert.equal(fs.realpathSync(s.importsRoot), s.importsRoot)

  // Repeated restore with the same bundle rechecks installed state without touching files.
  const again = await host.installValidatedGeneratedCopy({ id: 'agent-2' }, card, profileCopy, undefined)
  assert.equal(again.phase, 'installed')
  assert.equal(fs.existsSync(snapshot), true)

  // Removal + restore reuses the existing validated snapshot.
  mockRemove(s, name)
  const restored = await host.installValidatedGeneratedCopy({ id: 'agent-2' }, card, profileCopy, undefined)
  assert.equal(restored.phase, 'installed')
  assert.equal(fs.existsSync(path.join(s.profileDir, 'node_modules', name, 'package.json')), true)

  // An owned corrupt leftover (verified owner marker) is discarded only when not installed, then restaged.
  mockRemove(s, name)
  fs.rmSync(snapshot, { recursive: true, force: true })
  fs.rmSync(ownerMarkerPath(s.importsRoot, name), { force: true })
  fs.mkdirSync(snapshot, { recursive: true })
  fs.writeFileSync(path.join(snapshot, 'package.json'), '{"name":"broken"}')
  writeOwnerMarker(s.importsRoot, name, 'owned-corrupt')
  const restaged = await host.installValidatedGeneratedCopy({ id: 'agent-2' }, card, profileCopy, undefined)
  assert.equal(restaged.phase, 'installed')
  assert.equal(JSON.parse(fs.readFileSync(path.join(snapshot, 'package.json'), 'utf8')).name, name)
  assert.equal(fs.existsSync(ownerMarkerPath(s.importsRoot, name)), true)
})

test('existing unowned directory at the UUID candidate is a preserved conflict even with a plausible manifest', async (t) => {
  const s = setup(t)
  const id = ID
  const name = nameOf(id)
  const profileCopy = path.join(s.profileDir, 'created-plugins', id)
  writeBundle(profileCopy, name)
  const card = { cardId: 'card-unowned', phase: 'creating', bundleName: name, slot: 'page' }
  const snapshot = path.join(s.importsRoot, id)
  const marker = ownerMarkerPath(s.importsRoot, name)

  // Plausible valid generated bundle planted by someone else: no owner marker.
  writeBundle(snapshot, name)
  fs.writeFileSync(path.join(snapshot, 'sentinel.txt'), 'keep-me')
  const before = fs.readdirSync(snapshot).sort()
  const host = await makeHost(t, s)
  await assert.rejects(
    () => host.installValidatedGeneratedCopy({ id: 'agent-u' }, card, profileCopy, undefined),
    /not owned by this creation/,
  )
  assert.deepEqual(fs.readdirSync(snapshot).sort(), before)
  assert.equal(fs.readFileSync(path.join(snapshot, 'sentinel.txt'), 'utf8'), 'keep-me')
  assert.equal(fs.existsSync(marker), false)
  assert.equal(fs.existsSync(path.join(s.profileDir, 'node_modules', name)), false)

  // Undo/cleanup never deletes an unowned directory either.
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.deepEqual(fs.readdirSync(snapshot).sort(), before)
  assert.equal(fs.readFileSync(path.join(snapshot, 'sentinel.txt'), 'utf8'), 'keep-me')
  assert.equal(fs.existsSync(marker), false)

  // A foreign invalid owner marker next to an unowned directory is also a preserved conflict.
  fs.writeFileSync(marker, '{"format":"foreign","bundleName":"' + name + '"}')
  const markerBefore = fs.readFileSync(marker, 'utf8')
  await assert.rejects(
    () => host.installValidatedGeneratedCopy({ id: 'agent-u' }, card, profileCopy, undefined),
    /not owned by this creation/,
  )
  assert.equal(fs.readFileSync(marker, 'utf8'), markerBefore)
  assert.deepEqual(fs.readdirSync(snapshot).sort(), before)
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.equal(fs.readFileSync(marker, 'utf8'), markerBefore)
  assert.deepEqual(fs.readdirSync(snapshot).sort(), before)
})

test('two UUIDs with an absent root initialize it concurrently; a concurrently failed copy cleans only its own claim', async (t) => {
  const s = setup(t, { makeImportsRoot: false })
  const names = [ID, ID2].map(nameOf)
  const copies = names.map((name, index) => {
    const id = [ID, ID2][index]
    const dir = path.join(s.profileDir, 'created-plugins', id)
    writeBundle(dir, name)
    return dir
  })
  const hostA = await makeHost(t, s)
  const hostB = await makeHost(t, s)
  const cards = names.map((name, index) => ({
    cardId: 'card-concurrent-' + index,
    phase: 'creating',
    bundleName: name,
    slot: 'page',
  }))
  const [outA, outB] = await Promise.all([
    hostA.installValidatedGeneratedCopy({ id: 'agent-root-a' }, cards[0], copies[0], undefined),
    hostB.installValidatedGeneratedCopy({ id: 'agent-root-b' }, cards[1], copies[1], undefined),
  ])
  assert.equal(outA.phase, 'installed')
  assert.equal(outB.phase, 'installed')
  assert.equal(fs.realpathSync(s.importsRoot), s.importsRoot)
  for (let index = 0; index < 2; index++) {
    const id = [ID, ID2][index]
    assert.equal(fs.existsSync(path.join(s.importsRoot, id, 'package.json')), true)
    assert.equal(fs.existsSync(ownerMarkerPath(s.importsRoot, names[index])), true)
    assert.equal(fs.existsSync(path.join(s.profileDir, 'node_modules', names[index], 'package.json')), true)
    assert.equal(fs.existsSync(path.join(copies[index], 'index.js')), true)
  }

  // Concurrent copy failure for one UUID while another UUID succeeds: only the failed claim is recycled.
  const sFail = setup(t)
  const [nameFail, nameOk] = [nameOf(ID), nameOf(ID2)]
  const copyFail = path.join(sFail.profileDir, 'created-plugins', ID)
  const copyOk = path.join(sFail.profileDir, 'created-plugins', ID2)
  writeBundle(copyFail, nameFail)
  writeBundle(copyOk, nameOk)
  const mod = await loadHarness(t)
  mod.setValidateHook(validateBundle)
  mod.setInstallHook((agent, card, directory) => mockInstall(sFail, agent, card, directory))
  let failedCopyStarted
  const failedStarted = new Promise((resolve) => { failedCopyStarted = resolve })
  let releaseOkCopy
  const okCopyGate = new Promise((resolve) => { releaseOkCopy = resolve })
  mod.setCopyHook(async (src, dest, options) => {
    if (dest.includes(ID) && dest.includes('plugin-imports')) {
      failedCopyStarted()
      // Simulate a partial copy before a concurrent I/O failure.
      fs.writeFileSync(dest, 'partial')
      throw new Error('concurrent copy failed')
    }
    if (dest.includes(ID2) && dest.includes('plugin-imports')) await okCopyGate
    return (await import('node:fs/promises')).cp(src, dest, options)
  })
  const hostFail = new mod.SnapshotHost()
  const hostOk = new mod.SnapshotHost()
  for (const host of [hostFail, hostOk]) {
    host.ctx = {
      profileContext: { dir: sFail.profileDir },
      pluginManager: {
        listBundles: async ({ names: requested }) => requested.map((name) => ({
          name,
          installed: fs.existsSync(path.join(sFail.profileDir, 'node_modules', name, 'package.json')),
        })),
      },
      logger: { warn() {} },
    }
  }
  const failCard = { cardId: 'card-copy-fail', phase: 'creating', bundleName: nameFail, slot: 'page' }
  const okCard = { cardId: 'card-copy-ok', phase: 'creating', bundleName: nameOk, slot: 'page' }
  const failing = hostFail.installValidatedGeneratedCopy({ id: 'agent-fail' }, failCard, copyFail, undefined)
  await failedStarted
  const succeeding = hostOk.installValidatedGeneratedCopy({ id: 'agent-ok' }, okCard, copyOk, undefined)
  await assert.rejects(() => failing, /concurrent copy failed/)
  releaseOkCopy()
  const okOutcome = await succeeding
  assert.equal(okOutcome.phase, 'installed')
  assert.equal(fs.existsSync(path.join(sFail.importsRoot, ID)), false)
  assert.equal(fs.existsSync(ownerMarkerPath(sFail.importsRoot, nameFail)), false)
  assert.equal(fs.existsSync(path.join(copyFail, 'index.js')), true)
  assert.equal(fs.existsSync(path.join(sFail.importsRoot, ID2, 'package.json')), true)
  assert.equal(fs.existsSync(ownerMarkerPath(sFail.importsRoot, nameOk)), true)
  assert.equal(fs.existsSync(path.join(sFail.profileDir, 'node_modules', nameOk, 'package.json')), true)
})

test('installed, uncertain and profile-referenced snapshots are preserved during cleanup', async (t) => {
  const s = setup(t)
  const id = ID
  const name = nameOf(id)
  const profileCopy = path.join(s.profileDir, 'created-plugins', id)
  writeBundle(profileCopy, name)
  const card = { cardId: 'card-uncertain', phase: 'creating', bundleName: name, slot: 'page' }
  const snapshot = path.join(s.importsRoot, id)
  const marker = ownerMarkerPath(s.importsRoot, name)
  const host = await makeHost(t, s)
  const out = await host.installValidatedGeneratedCopy({ id: 'agent-x' }, card, profileCopy, undefined)
  assert.equal(out.phase, 'installed')

  // Installed state remains protected even when the bundle list reports an installed entry.
  host.ctx.pluginManager.listBundles = async () => [{ name, installed: true }]
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.equal(fs.existsSync(snapshot), true)
  assert.equal(fs.existsSync(marker), true)

  // Uncertain installed state: listBundles(undefined) protects snapshot and marker.
  const originalList = host.ctx.pluginManager.listBundles
  host.ctx.pluginManager.listBundles = async () => [{ name, installed: undefined }]
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.equal(fs.existsSync(snapshot), true)
  assert.equal(fs.existsSync(marker), true)

  // listBundles failure: uncertain state protects snapshot and marker.
  host.ctx.pluginManager.listBundles = async () => { throw new Error('probe failed') }
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.equal(fs.existsSync(snapshot), true)
  assert.equal(fs.existsSync(marker), true)

  // Profile still references the snapshot via a file: dependency: protect snapshot and marker.
  host.ctx.pluginManager.listBundles = async () => [{ name, installed: false }]
  const pkgPath = path.join(s.profileDir, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  assert.equal(pkg.dependencies[name], 'file:' + snapshot)
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.equal(fs.existsSync(snapshot), true)
  assert.equal(fs.existsSync(marker), true)

  // Once the profile reference is removed and the bundle is explicitly not installed, cleanup is allowed.
  delete pkg.dependencies[name]
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2))
  assert.equal(await host.discardCreationSnapshot(name, true), true)
  assert.equal(fs.existsSync(snapshot), false)
  assert.equal(fs.existsSync(marker), false)
  assert.equal(fs.existsSync(profileCopy), true)
  host.ctx.pluginManager.listBundles = originalList
})

test('copy/validation/install failures roll back only own snapshot; foreign paths stay untouched', async (t) => {
  const s = setup(t)
  const id = ID
  const name = nameOf(id)
  const profileCopy = path.join(s.profileDir, 'created-plugins', id)
  writeBundle(profileCopy, name)
  const card = { cardId: 'card-3', phase: 'creating', bundleName: name, slot: 'page' }
  const snapshot = path.join(s.importsRoot, id)

  // Validation failure on the staged snapshot (not on the profile copy) removes the snapshot.
  let calls = 0
  const hostValidateFail = await makeHost(t, s, {
    validate: async (dir, bundle) => {
      calls++
      if (path.resolve(dir) === path.resolve(snapshot)) throw new Error('snapshot validation failed')
      return validateBundle(dir, bundle)
    },
  })
  await assert.rejects(() => hostValidateFail.installValidatedGeneratedCopy({ id: 'a' }, card, profileCopy, undefined), /snapshot validation failed/)
  assert.equal(fs.existsSync(snapshot), false)
  assert.equal(fs.existsSync(path.join(profileCopy, 'index.js')), true)
  assert.equal((await hostValidateFail.ctx.pluginManager.listBundles({ names: [name] }))[0].installed, false)
  assert.equal(calls, 2)

  // installBundle rejection rolls back the staged snapshot.
  const hostInstallFail = await makeHost(t, s, {
    install: async (agent, failedCard) => ({ ...failedCard, phase: 'failed', application: 'failed' }),
  })
  const failed = await hostInstallFail.installValidatedGeneratedCopy({ id: 'a' }, card, profileCopy, undefined)
  assert.equal(failed.phase, 'failed')
  assert.equal(fs.existsSync(snapshot), false)

  // installBundle throwing also rolls back the staged snapshot.
  const hostInstallThrow = await makeHost(t, s, {
    install: async () => { throw new Error('install threw') },
  })
  await assert.rejects(() => hostInstallThrow.installValidatedGeneratedCopy({ id: 'a' }, card, profileCopy, undefined), /install threw/)
  assert.equal(fs.existsSync(snapshot), false)

  // An existing plain file at the canonical snapshot path is never deleted or overwritten.
  fs.writeFileSync(snapshot, 'foreign')
  const host = await makeHost(t, s)
  await assert.rejects(() => host.installValidatedGeneratedCopy({ id: 'a' }, card, profileCopy, undefined), /plain directory/)
  assert.equal(fs.readFileSync(snapshot, 'utf8'), 'foreign')
  assert.equal(await host.discardCreationSnapshot(name, true), false)
  assert.equal(fs.readFileSync(snapshot, 'utf8'), 'foreign')
  fs.rmSync(snapshot, { force: true })

  // Non-layout profile directories and non-reserved bundle names are refused before any write.
  const badProfile = path.join(s.base, 'other', 'profiles', 'ondevice')
  fs.mkdirSync(badProfile, { recursive: true })
  const hostBad = await makeHost(t, s)
  hostBad.ctx.profileContext.dir = badProfile
  await assert.rejects(() => hostBad.installValidatedGeneratedCopy({ id: 'a' }, card, profileCopy, undefined), /application data layout/)
  assert.equal(fs.existsSync(path.join(s.base, 'other', 'plugin-imports')), false)
  for (const badName of ['@dsh-local/view-../escape', '@dsh-local/view-not-a-uuid', '@other/view-' + ID]) {
    await assert.rejects(
      () => host.installValidatedGeneratedCopy({ id: 'a' }, { ...card, bundleName: badName }, profileCopy, undefined),
      /reserved/,
    )
  }
  assert.equal(await host.discardCreationSnapshot('@dsh-local/view-../escape', true), false)
})

test('concurrent attempts serialize; abort and active-install guard never orphan or remove active snapshots', async (t) => {
  const s = setup(t)
  const id = ID
  const name = nameOf(id)
  const profileCopy = path.join(s.profileDir, 'created-plugins', id)
  writeBundle(profileCopy, name)
  const card = { cardId: 'card-4', phase: 'creating', bundleName: name, slot: 'page' }
  const snapshot = path.join(s.importsRoot, id)

  let installs = 0
  let releaseInstall
  const gate = new Promise((resolve) => { releaseInstall = resolve })
  let startedInstall
  const installStarted = new Promise((resolve) => { startedInstall = resolve })
  const host = await makeHost(t, s, {
    install: async (agent, currentCard, directory) => {
      installs++
      startedInstall()
      await gate
      return mockInstall(s, agent, currentCard, directory)
    },
  })
  const first = host.installValidatedGeneratedCopy({ id: 'agent-4' }, card, profileCopy, undefined)
  await installStarted
  const second = host.installValidatedGeneratedCopy({ id: 'agent-4' }, card, profileCopy, undefined)
  releaseInstall()
  const [outcomeA, outcomeB] = await Promise.all([first, second])
  assert.equal(outcomeA.phase, 'installed')
  assert.equal(outcomeB.phase, 'installed')
  assert.equal(installs, 1)
  assert.equal(fs.existsSync(snapshot), true)

  // Aborting before the install call cleans up the staged snapshot and leaves profile copy.
  mockRemove(s, name)
  fs.rmSync(snapshot, { recursive: true, force: true })
  const abort = new AbortController()
  abort.abort('cancelled')
  await assert.rejects(
    () => host.installValidatedGeneratedCopy({ id: 'agent-4' }, card, profileCopy, abort.signal),
    (error) => error === 'cancelled' || error?.name === 'AbortError',
  )
  assert.equal(fs.existsSync(snapshot), false)
  assert.equal(fs.existsSync(profileCopy), true)

  // A failed install followed by retry succeeds without deleting the retained profile copy.
  const retryCard = { cardId: 'card-5', phase: 'creating', bundleName: nameOf(ID2), slot: 'page' }
  const id2 = ID2
  const profileCopy2 = path.join(s.profileDir, 'created-plugins', id2)
  writeBundle(profileCopy2, retryCard.bundleName)
  let attempt = 0
  const hostRetry = await makeHost(t, s, {
    install: async (agent, currentCard, directory) => {
      attempt++
      if (attempt === 1) return { ...currentCard, phase: 'failed', application: 'failed' }
      return mockInstall(s, agent, currentCard, directory)
    },
  })
  const failed = await hostRetry.installValidatedGeneratedCopy({ id: 'agent-5' }, retryCard, profileCopy2, undefined)
  assert.equal(failed.phase, 'failed')
  assert.equal(fs.existsSync(path.join(s.importsRoot, id2)), false)
  const retried = await hostRetry.installValidatedGeneratedCopy({ id: 'agent-5' }, retryCard, profileCopy2, undefined)
  assert.equal(retried.phase, 'installed')
  assert.equal(fs.existsSync(path.join(s.importsRoot, id2)), true)
  assert.equal(fs.existsSync(path.join(profileCopy2, 'index.js')), true)
})

test('creation-side snapshot module stays self-contained and wired in pack-core', () => {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const packCore = fs.readFileSync(path.join(here, '..', 'pack-core.mjs'), 'utf8')
  assert.equal(packCore.includes("from './lib/creation-snapshot-staging.mjs'"), true)
  assert.match(packCore, /function patchCreationSnapshotStaging\(\) \{/)
  assert.match(packCore, /patchInstallSpecNormalize\(\);\npatchCreationSnapshotStaging\(\);/)
  const helper = fs.readFileSync(path.join(here, 'creation-snapshot-staging.mjs'), 'utf8')
  assert.equal(helper.includes('dshm-r245-host'), false)
  assert.equal(/[A-Za-z]:[\\/]Temp[\\/]/.test(helper), false)
})