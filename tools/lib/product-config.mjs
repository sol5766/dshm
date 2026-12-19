import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { resolveDevecoRoot } from './deveco-home.mjs'

export function readConfig(file) {
  const text = readFileSync(file, 'utf8')
  try {
    return JSON.parse(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'))
  } catch {
    // Local DevEco profiles may use single quotes and unquoted keys. Never log signing fields.
    const root = resolveDevecoRoot()
    if (root) {
      for (const prefix of ['tools', '']) {
        const parser = join(root, prefix, 'hvigor/hvigor-ohos-plugin/node_modules/json5')
        if (existsSync(parser)) {
          try { return createRequire(import.meta.url)(parser).parse(text) } catch { break }
        }
      }
    }
    throw new Error('Cannot read JSON5 build profile')
  }
}

export function configuredBundle(root, productName) {
  const file = join(root, 'build-profile.json5')
  const product = existsSync(file) ? readConfig(file).app?.products?.find(p => p.name === productName) : undefined
  return product?.bundleName || readConfig(join(root, 'AppScope/app.json5')).app?.bundleName
}
