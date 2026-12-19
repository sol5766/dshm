import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { readConfig } from './product-config.mjs'
import { assertPermissions } from './permission-surface.mjs'

const products = [
  ['default', 'entry', '2in1'],
  ['tablet', 'entry', 'tablet'],
  ['phone', 'phone', 'phone'],
]

export function validateProducts(profile) {
  const { app, modules } = profile
  assert(!modules.some(m => m.name === 'pc' || m.name === 'tablet'), 'unexpected separate pc or Web-only tablet module')
  assert(!app.products.some(p => p.name === 'pc'), 'unexpected pc product')
  for (const [product, shell] of products) {
    assert(app.products.some(p => p.name === product), 'missing product ' + product)
    const active = modules.filter(m => m.targets?.some(t => t.name === 'default' && t.applyToProducts?.includes(product)))
    assert.deepEqual(active.filter(m => ['entry', 'phone'].includes(m.name)).map(m => m.name), [shell],
      product + ' requires exactly one native shell')
    for (const name of [shell, 'hostruntime']) {
      assert(active.some(m => m.name === name && m.srcPath === './' + name), product + ' missing ' + name)
    }
  }
}

function simulateBuild(root, source, product, config) {
  let hook
  const app = { getProjectPath: () => root, getCurrentProduct: () => ({ getProductName: () => product }) }
  const hap = { getModuleJsonOpt: () => structuredClone(config), setModuleJsonOpt: next => { config = next } }
  const js = stripTypeScriptTypes(source.replace(/^import .*$/gm, '').split('export default')[0])
  runInNewContext(js, {
    __filename: join(root, 'entry/hvigorfile.ts'), join,
    FileUtil: { readJson5: readConfig }, OhosPluginId: {},
    getNode: () => ({ getContext: () => hap }),
    hvigor: { getRootNode: () => ({ getContext: () => app }), nodesEvaluated: fn => { hook = fn } },
  })
  hook()
  return config
}

export function checkNativeProducts(root, { artifacts = false, hookSource } = {}) {
  for (const file of ['build-profile.portable.json5', 'build-profile.json5']) {
    const path = join(root, file)
    if (file !== 'build-profile.json5' || existsSync(path)) validateProducts(readConfig(path))
  }
  const hook = hookSource ?? readFileSync(join(root, 'entry/hvigorfile.ts'), 'utf8')
  const entry = readConfig(join(root, 'entry/src/main/module.json5'))
  for (const [product, shell, face] of products) {
    const manifest = product === 'default' ? 'entry' : product
    const expected = readConfig(join(root, manifest, 'src/main/module.json5')).module
    const built = simulateBuild(root, hook, product, entry)
    if (product !== 'tablet') assert.deepEqual(built, entry)
    if (shell === 'entry') {
      assert.deepEqual(built.module, { ...entry.module, deviceTypes: expected.deviceTypes,
        requestPermissions: expected.requestPermissions, abilities: expected.abilities })
    }
    if (!artifacts) continue
    const path = join(root, shell, 'build', product, 'outputs/default', shell + '-default-signed.hap')
    const read = name => execFileSync('tar', ['-xOf', path, name], { maxBuffer: 160 * 1024 * 1024 })
    const actual = JSON.parse(read('module.json')).module
    assert.equal(actual.name, shell)
    assert.deepEqual(actual.deviceTypes, [face])
    assertPermissions(manifest, actual)
    assert.deepEqual(actual.abilities.map(a => a.name).sort(), expected.abilities.map(a => a.name).sort())
    if (shell === 'entry') assert(read('ets/modules.abc').includes('pages/DesktopWorkspace'), product + ' missing ArkUI workspace')
  }
}
