import test from 'node:test'
import assert from 'node:assert/strict'
import { installationVerdict, verifyInstalledApp } from './device-install-result.mjs'

test('HSP success cannot mask HAP failure, even on exit 0', () => {
  const success = { stdout: 'install bundle successfully', stderr: '', status: 0 }
  const failure = 'error: install failed due to grant request permissions failed.'
  assert.equal(installationVerdict(success), 'ok')
  assert.equal(installationVerdict({ ...success, stderr: failure }), 'fail')
  assert.equal(installationVerdict({ ...success, stdout: failure + '\n' + success.stdout }), 'fail')
  assert.equal(installationVerdict({ ...success, status: 1 }), 'fail')
  assert.equal(installationVerdict({ ...success, stdout: '' }), 'unknown')
})

test('same version code and changed updateTime do not prove the entry HAP changed', () => {
  const expected = { bundleName: 'com.example.qa', versionCode: 42, versionName: '1.2.0' }
  const dump = fields => 'com.example.qa:\n' + JSON.stringify({
    abilities: [expected], updateTime: 2, ...expected, ...fields,
  })
  verifyInstalledApp(dump({}), expected)
  verifyInstalledApp(dump({ name: expected.bundleName, bundleName: undefined }), expected)
  assert.throws(() => verifyInstalledApp(dump({ versionName: '1.1.9' }), expected), /versionName/)
  assert.throws(() => verifyInstalledApp(dump({ versionCode: 41 }), expected), /versionCode/)
  assert.throws(() => verifyInstalledApp(dump({ bundleName: 'com.other' }), expected), /bundleName/)
  assert.throws(() => verifyInstalledApp('', expected))
})
