// node tools/pc-facts.mjs <device serial> <installed PC bundle>
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveHdc, runHdc } from './lib/hdc-client.mjs';

const [, , serial, bundle] = process.argv;
if (!serial || !['com.dshm.dshclient', 'com.dshm.dshmbeta'].includes(bundle)) {
  throw Error('Usage: node tools/pc-facts.mjs <serial> com.dshm.dshclient|com.dshm.dshmbeta');
}
const hdc = resolveHdc();
if (!hdc) throw Error('hdc unavailable');
const files = `/data/app/el2/100/base/${bundle}/haps/entry/files`;
const script = readFileSync(new URL('./pc-facts.sh', import.meta.url), 'utf8');
const run = args => {
  const result = runHdc(hdc, serial, args, { timeout: 30000 });
  if (args[0] === 'shell') process.stdout.write(result.stdout);
  if (result.error || result.status !== 0) console.error('Diagnostic command failed');
  return result.status === 0 && !result.error && !result.stdout.includes('[Fail]');
};
if (!run(['shell', `set -- ${bundle} ${files}\n${script}`])) process.exitCode = 1;
const dir = mkdtempSync(join(tmpdir(), 'pc-facts-'));
try {
  for (const name of ['runtime-facts.json', 'profiles/ondevice/package.json']) {
    const file = `data/storage/el2/base/haps/entry/files/dsh/home/${name}`;
    const local = join(dir, name.split('/').pop());
    console.log(`\n${bundle}: ${file}`);
    if (run(['file', 'recv', '-b', bundle, file, local])) {
      let snapshot;
      try {
        snapshot = JSON.parse(readFileSync(local, 'utf8'));
      } catch {
        throw Error('Unreadable diagnostic JSON');
      }
      if (name === 'runtime-facts.json') {
        for (const library of ['libkoffi.so', 'libpty.so']) {
          const path = `/data/storage/el1/bundle/libs/arm64/${library}`;
          const binding = snapshot.runtime.bindings?.find(row => row.path === path);
          const direct = snapshot.runtime.natives?.find(row => row.name === 'bundle-dlopen' && row.path === path);
          console.log(JSON.stringify({ path, packageLoad: typeof binding?.ok === 'boolean' ? binding.ok : 'unobserved',
            directProbe: typeof direct?.ok === 'boolean' ? direct.ok : 'untested',
            pid: Number.isInteger(snapshot.pid) ? snapshot.pid : undefined }));
        }
      } else {
        console.log(JSON.stringify({ dependencyCount: Object.keys(snapshot.dependencies ?? {}).length }));
      }
    } else {
      console.log('Snapshot unavailable');
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
