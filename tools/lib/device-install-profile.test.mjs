import test from 'node:test'
import assert from 'node:assert/strict'
import { checkInstallPermissions } from './device-install-profile.mjs'

const manifest = {
  app: { bundleName: 'com.example.qa' },
  module: { requestPermissions: [{ name: 'ordinary' }, { name: 'disk' }, { name: 'control' }] },
}
const definitions = { definePermissions: [
  { name: 'ordinary', availableLevel: 'normal' },
  { name: 'disk', availableLevel: 'system_basic' },
  { name: 'control', availableLevel: 'system_core' },
] }
const verified = {
  verifiedPassed: true,
  content: {
    type: 'debug', 'bundle-info': { 'bundle-name': 'com.example.qa' },
    acls: { 'allowed-acls': ['control', 'disk'] },
  },
}

test('only SDK-controlled permissions require ACLs, all missing grants reported together', () => {
  checkInstallPermissions(manifest, verified, definitions)
  checkInstallPermissions(manifest, verified, definitions.definePermissions)
  const noAcl = { ...verified, content: { ...verified.content, acls: {} } }
  assert.throws(() => checkInstallPermissions(manifest, noAcl, definitions), /disk、control/)
  assert.throws(() => checkInstallPermissions(manifest, verified, []), /权限表/)
})

test('reject a failed verification, wrong bundle or release Profile before HDC installation', () => {
  assert.throws(() => checkInstallPermissions(manifest, { ...verified, verifiedPassed: false }, definitions), /验签/)
  for (const [fields, reason] of [
    [{ 'bundle-info': { 'bundle-name': 'com.example.other' } }, /包名/],
    [{ type: 'release' }, /调试/],
  ]) {
    const profile = { ...verified, content: { ...verified.content, ...fields } }
    assert.throws(() => checkInstallPermissions(manifest, profile, definitions), reason)
  }
})
