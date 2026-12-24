import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const storageBindingPolicyName = 'dshm-storage-binding-policy.json';
export const storageBindingRuntimeFiles = [
  'dshm-storage-binding-publisher.mjs',
  'dshm-storage-config-generation.mjs',
  'dshm-effective-storage.mjs',
  'dshm-binding-receipt.mjs',
];
const policyInputs = [
  'main.js',
  'dshm-user-rows.js',
  'dshm-deferred-bundles.js',
  'dshm-storage-authority.cjs',
  'StorageConfigSpec.json',
  ...storageBindingRuntimeFiles,
];

export function packagedStorageBindingPolicy(sourceDir) {
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const entries = policyInputs.map(name => [name, readFileSync(join(sourceDir, name))]);
  const configuration = JSON.parse(entries.find(([name]) => name === 'StorageConfigSpec.json')[1]);
  const launcherSha256 = digest(JSON.stringify(entries.map(([name, bytes]) => [name, digest(bytes)])));
  return Buffer.from(JSON.stringify({ version: 1, launcherSha256, configuration }) + '\n');
}
