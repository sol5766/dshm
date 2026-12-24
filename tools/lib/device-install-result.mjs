/** HDC may report a successful HSP and a rejected HAP in the same invocation. */
export function installationVerdict(result) {
  const output = [result.stdout, result.stderr].join('\n')
  if (result.error || result.status !== 0 || /\bfail(?:ed|ure)?\b|\berror\s*:/i.test(output)) return 'fail'
  return /\bsuccessfully\b/i.test(output) ? 'ok' : 'unknown'
}

/** Compare the application, never an ability or dependency with its own version fields. */
export function verifyInstalledApp(dump, expected) {
  const start = dump.indexOf('{')
  if (start < 0) throw new Error('设备未返回应用信息')
  const actual = JSON.parse(dump.slice(start))
  actual.bundleName ??= actual.name ?? actual.applicationInfo?.bundleName
  for (const field of ['bundleName', 'versionCode', 'versionName']) {
    if (expected[field] === undefined || actual[field] !== expected[field]) {
      throw new Error(`设备 ${field}=${actual[field]}，HAP ${field}=${expected[field]}`)
    }
  }
}
