import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Use the embedded, SDK-verified Profile. A local signing configuration can
// describe another product or have been restored since the artifact was built.
export function checkInstallPermissions(manifest, verification, definitions) {
  const profile = verification?.content
  if (verification?.verifiedPassed !== true || !profile) throw new Error('Profile 验签失败')
  const name = manifest?.app?.bundleName
  if (!name || profile['bundle-info']?.['bundle-name'] !== name) throw new Error('Profile 与 HAP 包名不一致')
  if (profile.type !== 'debug') throw new Error('仅允许调试 Profile 侧载')
  const rows = Array.isArray(definitions) ? definitions : definitions?.definePermissions
  if (!Array.isArray(rows) || !rows.length) throw new Error('SDK 权限表为空')
  const levels = new Map(rows.map(r => [r.name, r.availableLevel]))
  const acl = new Set(profile.acls?.['allowed-acls'] ?? [])
  const missing = []
  for (const { name } of manifest.module.requestPermissions ?? []) {
    const level = levels.get(name)
    if ((level === 'system_basic' || level === 'system_core') && !acl.has(name)) missing.push(name)
  }
  if (missing.length) throw new Error('调试 Profile 缺少受控权限：' + missing.join('、'))
}

export function preflightHap(root, hap, manifest) {
  const lib = join(root, 'sdk/default/openharmony/toolchains/lib')
  const table = join(lib, 'PermissionDefinitions.json')
  const jar = join(lib, 'hap-sign-tool.jar')
  const java = join(root, 'jbr/bin', process.platform === 'win32' ? 'java.exe' : 'java')
  const native = join(lib, 'hap-sign-tool')
  const useJar = existsSync(java) && existsSync(jar)
  if (!existsSync(table) || (!useJar && !existsSync(native))) return false
  const work = mkdtempSync(join(tmpdir(), 'dshm-check-hap-'))
  const cert = join(work, 'chain.cer')
  const profile = join(work, 'profile.p7b')
  const result = join(work, 'verification.json')
  const verify = (...args) => {
    const run = spawnSync(useJar ? java : native, useJar ? ['-jar', jar, ...args] : args,
      { cwd: work, windowsHide: true, timeout: 60000, stdio: 'ignore' })
    if (run.status !== 0 || run.error) throw new Error('SDK ' + args[0] + ' 未通过')
  }
  try {
    verify('verify-app', '-inFile', resolve(hap), '-outCertChain', cert, '-outProfile', profile)
    verify('verify-profile', '-inFile', profile, '-outFile', result)
    checkInstallPermissions(manifest, JSON.parse(readFileSync(result, 'utf8')), JSON.parse(readFileSync(table, 'utf8')))
    return true
  } finally {
    for (const file of [result, profile, cert]) if (existsSync(file)) unlinkSync(file)
    rmdirSync(work)
  }
}
