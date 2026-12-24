import assert from 'node:assert/strict';

const legacy = '0.2.3-alpha.3+dshm.28';
// 0.3.0-rc.4+dshm.51 与 .50/.47/.41 同一目录选择器归属：web 原生 picker + ondevice 目录流插层。
const current = '0.3.0-rc.4+dshm.51';
const previous = ['0.3.0-rc.4+dshm.50', '0.3.0-rc.4+dshm.47', '0.3.0-rc.4+dshm.41'];
const nativeId = 'ui-directory-picker-native';
const nativeName = '@deepseek-ai/dsh-client-ui-directory-picker-native';
const flow = "- insert:\n    - id: dshm-directory-flow\n      name: '@deepseek-ai/dshm-directory-flow'";

export function needsDirectoryFlow(version) {
  if (version !== current && !previous.includes(version) && version !== legacy) {
    throw new Error('Unreviewed directory picker ownership for ' + version);
  }
  return version === current || previous.includes(version);
}

// Cordis appends inserts even when another layer already mounted the same id.
// Keep exactly one provider of the native UI and of the three workspace flows.
export function directoryProfile(version, profile, web, native) {
  const modern = needsDirectoryFlow(version);
  const seed = profile.replace(/\r\n/g, '\n');
  const ids = web.match(/^\s*- id: ui-directory-picker-native\s*$/gm) ?? [];
  assert.equal(ids.length, modern ? 1 : 0, 'Unexpected web native picker entry count');
  assert.equal(web.split(nativeName).length, modern ? 2 : 1, 'Unexpected native picker package');
  assert.doesNotMatch(seed, /^\s*- id: ui-directory-picker-native\s*$/m, 'Duplicate native picker insert');
  assert.equal(seed.split(flow).length, 2, 'Expected exactly one ondevice directory flow insert');
  assert.equal(native.split('registerFactory({name:`directory.browser.native`').length,
    modern ? 2 : 1, 'Unexpected native directory browser factory');
  for (const name of ['conversation.hero.workspace', 'sidebar.workspaces', 'workspace.picker']) {
    assert.equal(native.split('register({name:`' + name + '.directoryFlow`').length,
      modern ? 1 : 2, 'Unexpected native owner for ' + name);
  }
  if (modern) return profile;
  // The old native client provides all three slots itself and has no factory.
  const row = `- insert:\n    - id: ${nativeId}\n      name: '${nativeName}'`;
  return profile.replace(flow.replaceAll('\n', profile.includes('\r\n') ? '\r\n' : '\n'),
    row.replaceAll('\n', profile.includes('\r\n') ? '\r\n' : '\n'));
}
