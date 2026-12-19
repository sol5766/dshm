#!/usr/bin/env node
// --self-test needs only the checkout. --both exercises the two materialized
// versions with their own Cordis implementations. --staged checks pack output.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { directoryProfile, needsDirectoryFlow } from './lib/directory-profile.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const seed = read(root, 'hostcore/profile/ondevice/cordis.patch.yml');
const recipe = JSON.parse(read(root, 'hostcore/core-recipe.json'));
const current = recipe.coreVersion;
const legacy = '0.2.3-alpha.3+dshm.28';
const flow = '@deepseek-ai/dshm-directory-flow';
const native = '@deepseek-ai/dsh-client-ui-directory-picker-native';
const webRow = "    - id: ui-directory-picker-native\n      name: '" + native + "'\n";

function selfTest() {
  const factory = 'registerFactory({name:`directory.browser.native`';
  const slots = ['conversation.hero.workspace', 'sidebar.workspaces', 'workspace.picker']
    .map(name => 'register({name:`' + name + '.directoryFlow`').join('\n');
  assert.equal(directoryProfile(current, seed, webRow, factory), seed);
  const old = directoryProfile(legacy, seed, '', slots);
  assert.ok(old.includes(native) && !old.includes(flow));
  assert.equal(needsDirectoryFlow(legacy), false);
  assert.equal(needsDirectoryFlow(current), true);
  assert.throws(() => directoryProfile('not-reviewed', seed, webRow, factory), /Unreviewed/);
  for (const input of [
    [current, seed + '\n- insert:\n' + webRow, webRow, factory],
    [current, seed.replace(flow, 'missing'), webRow, factory],
    [current, seed, '', factory], [current, seed, webRow + webRow, factory],
    [current, seed, webRow, slots], [legacy, seed, webRow, slots],
    [legacy, seed, '', slots.replace('sidebar.workspaces', 'missing')]
  ]) assert.throws(() => directoryProfile(...input), assert.AssertionError);
  console.log('PASS directory picker ownership mutations, missing/duplicate rows and unknown version');
}

async function check(version, staged) {
  const stage = join(root, 'dist/core/work', 'dsh-core-' + version);
  const scope = join(stage, 'node_modules/@deepseek-ai');
  const yaml = createRequire(join(stage, 'package.json'))('yaml');
  const { applyEntryPatches } = await import(pathToFileURL(join(scope, 'cordis-plugin-include/lib/index.js')));
  const parse = text => {
    // Treat !!js conditions as data. Never boot the Host or evaluate profile expressions.
    const doc = yaml.parseDocument(text, { logLevel: 'silent' });
    assert.deepEqual(doc.errors, []);
    return doc.toJS();
  };
  const base = read(scope, 'dsh-base/cordis.patch.yml');
  const web = read(scope, 'dsh-web-app/cordis.patch.yml');
  const owner = read(scope, 'dsh-client-ui-directory-picker-native/lib/client.js');
  const profile = directoryProfile(version, seed, web, owner);
  const effective = staged ? read(stage, 'profiles/ondevice/cordis.patch.yml') : profile;
  // A previous build has its own profile outside the directory rows.
  if (staged && version === current) assert.equal(effective, profile);
  const rows = applyEntryPatches([], [base, web, effective].flatMap(parse)).data;
  const one = (id, name, count, disabled = false) => {
    const hits = rows.filter(row => row.id === id || row.name === name);
    assert.equal(hits.length, count, version + ': ' + id);
    for (const row of hits) {
      assert.equal(row.name, name);
      assert.equal(row.id, id);
      assert.equal(row.disabled ?? false, disabled);
    }
  };
  one('directory-picker', '@deepseek-ai/dsh-host-directory-picker-auto', 1, true);
  one('directory-picker-browse', '@deepseek-ai/dsh-host-directory-picker-browse', 1);
  one('ui-directory-picker-native', native, 1);
  one('ui-directory-picker-browse', '@deepseek-ai/dsh-client-ui-directory-picker-browse', Number(version === current));
  one('dshm-directory-flow', flow, Number(version === current));
  if (staged) {
    const manifest = JSON.parse(read(scope, 'dsh-web-app/package.json'));
    assert.equal(Object.hasOwn(manifest.dependencies, flow), version === current);
  }
  console.log('PASS', version, 'Cordis directory ownership', staged ? '(staged)' : '(composed)');
}

const args = process.argv.slice(2);
if (args.includes('--self-test')) selfTest();
if (!args.includes('--self-test') || args.includes('--both') || args.includes('--staged')) {
  const versions = args.includes('--both') ? [legacy, current] :
    [JSON.parse(read(root, 'hostcore/core-recipe.json')).coreVersion];
  for (const version of versions) await check(version, args.includes('--staged'));
}
