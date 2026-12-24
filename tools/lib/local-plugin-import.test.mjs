import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import installer from '../../hostcore/app/dshm-installer.js'

const name = '@example/controls'
function setup(t) {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'dshm-plugin-import-'))
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(tmpdir()))
    assert(path.basename(root).startsWith('dshm-plugin-import-'))
    fs.rmSync(root, { recursive: true, force: true })
  })
  const source = path.join(root, 'plugin-imports', 'controls')
  const homeDir = path.join(root, 'dsh', 'home')
  const profileDir = path.join(homeDir, 'profiles', 'ondevice')
  const target = path.join(profileDir, 'node_modules', name)
  const manifest = { name, version: '1.0.0', exports: { '.': './main.js' },
    dsh: { bundle: { patch: './bundle.yml' } } }
  fs.mkdirSync(source, { recursive: true })
  fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify(manifest))
  fs.writeFileSync(path.join(source, 'bundle.yml'), '[]')
  fs.writeFileSync(path.join(source, 'main.js'), 'throw Error("must not run during install")')
  const install = (spec = source, extra = {}) => installer.installSpec(spec, { homeDir, enabled: false, ...extra })
  return { source, homeDir, profileDir, target, manifest, install }
}

test('local bundle is copied once, never linked or auto-enabled, same-version updates retain rollback', async t => {
  const { source, profileDir, target, install } = setup(t)
  fs.mkdirSync(path.join(source, 'node_modules'))
  const result = await install()
  assert.equal(result.ok, true, result.error)
  assert.equal(result.name, name)
  assert.equal(fs.lstatSync(target).isDirectory(), true)
  assert.equal(fs.existsSync(path.join(target, 'node_modules')), false)
  const file = path.join(profileDir, 'package.json')
  const profile = JSON.parse(fs.readFileSync(file))
  assert.equal(profile.dependencies[name], 'file:' + source)
  assert(!profile.dsh?.profile?.bundles?.includes(name))
  fs.writeFileSync(path.join(source, 'main.js'), 'updated')
  assert.notEqual(fs.readFileSync(path.join(target, 'main.js'), 'utf8'), 'updated')
  assert.equal((await install()).ok, true)
  fs.unlinkSync(path.join(source, 'main.js'))
  assert.equal((await install()).ok, false)
  assert.equal(fs.readFileSync(path.join(target, 'main.js'), 'utf8'), 'updated')
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), profile)
})

test('refuse paths outside imports, catalog links, unexpected identities and nested links', async t => {
  const { source, homeDir, target, install } = setup(t)
  for (const bad of [homeDir, path.dirname(source), path.join(source, '..', '..', 'dsh'), 'link:' + source]) {
    assert.equal((await install(bad)).ok, false)
  }
  assert.equal((await install(source, { expected: { name, version: '2.0.0' } })).ok, false)
  fs.symlinkSync(homeDir, path.join(source, 'outside'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.equal((await install()).ok, false)
  assert.equal(fs.existsSync(target), false)
})

test('a local package must declare its own bundle patch', async t => {
  const { source, target, manifest, install } = setup(t)
  manifest.dsh.bundle.patch = '../outside.yml'
  fs.writeFileSync(path.join(source, '..', 'outside.yml'), '[]')
  fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify(manifest))
  assert.equal((await install()).ok, false)
  assert.equal(fs.existsSync(target), false)
})
