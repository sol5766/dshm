import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function wireBundledNodeBindings(stage) {
  const desktop = "process.arch === 'arm64' && process.env.DSHM_PLATFORM === 'ohos' && process.env.DSHM_DEVICE_FORM === 'desktop'";
  for (const [pkg, library, entries] of [
    ['koffi', 'libkoffi.so', ['src/koffi/src/static.cjs', 'src/koffi/src/static.js']],
    ['node-pty', 'libpty.so', ['lib/utils.js']],
  ]) {
    const root = join(stage, 'node_modules', pkg);
    // A package-local CJS module shares the native instance across import and require.
    const file = `/data/storage/el1/bundle/libs/arm64/${library}`;
    writeFileSync(join(root, 'dshm-binding.cjs'), `const file = ${JSON.stringify(file)};
const channel = require('node:diagnostics_channel').channel('dshm.native-binding');
try {
  process.dlopen(module, file);
} catch (error) {
  channel.publish({ file, ok: false, error: error.message });
  throw error;
}
channel.publish({ file, ok: true });
`);
    for (const entry of entries) {
      const target = join(root, entry);
      const source = readFileSync(target, 'utf8');
      const koffi = pkg === 'koffi';
      const anchor = koffi ? 'function loadStatic(pkg) {' : 'function loadNativeModule(name) {';
      const branch = koffi
        ? `if (${desktop}) return require('../../../dshm-binding.cjs');`
        : `if (name === 'pty' && ${desktop}) return { dir: '../prebuilds/openharmony-arm64', module: require('../dshm-binding.cjs') };`;
      const patched = `${anchor}\n    ${branch}`;
      if (source.includes(patched)) continue;
      if (source.split(anchor).length !== 2) throw new Error(`Unexpected binding loader in ${target}`);
      writeFileSync(target, source.replace(anchor, patched));
    }
  }
}
