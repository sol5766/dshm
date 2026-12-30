import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Only the background self-update probe needs this one row. Keep the explicit
// update's fresh validation and the plugin manager's full inventory unchanged.
const probe = 'return bundleUpdatable(await manager.listBundles(), REMOTE_PLUGIN_PACKAGE);';
const narrow = probe.replace('listBundles()', 'listBundles({ names: [REMOTE_PLUGIN_PACKAGE] })');

export function scopeRemoteUpgradeProbe(source) {
  const owner = source.indexOf('var LocalPluginUpgrade = class {');
  const start = source.indexOf('  async readReady() {', owner);
  const end = source.indexOf('  async execute(', start);
  const block = source.slice(start, end);
  const matches = block.split(probe).length - 1 + (block.split(narrow).length - 1);
  if (owner < 0 || start < 0 || end < 0 || matches !== 1) {
    throw new Error('Review ds-harness-remote LocalPluginUpgrade.readReady before packaging');
  }
  return source.slice(0, start) + block.replace(probe, narrow) + source.slice(end);
}

export function patchRemoteUpgradeProbe(stage) {
  const file = join(stage, 'node_modules/ds-harness-remote/dist/index.js');
  const source = readFileSync(file, 'utf8');
  const patched = scopeRemoteUpgradeProbe(source);
  if (patched !== source) writeFileSync(file, patched);
}
