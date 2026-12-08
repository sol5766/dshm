'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const uml = require('../hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs');

async function main() {
  const download = '/storage/Users/currentUser/Download/com.dshm.dshclient';
  const base = fs.mkdtempSync('/tmp/dshm-publish-');
  let output;
  try {
    const root = path.join(base, 'work');
    fs.mkdirSync(root);
    const grant = path.join(base, 'grant');
    fs.writeFileSync(grant, JSON.stringify({ path: root }));
    Object.assign(process.env, { DSHM_DEVICE_FORM: 'phone', DSHM_UML_ROOT_FILE: grant,
      DSHM_PUBLIC_DOWNLOAD: download, DSHM_VM_DIR: path.join(base, 'vm'),
      DSHM_VM_LIBS: path.resolve('hostruntime/libs/arm64-v8a'),
      DSHM_VM_RESFILE: path.resolve('hostruntime/src/main/resources/resfile/vm') });
    for (const form of ['desktop', 'unknown']) assert.equal(uml.resolveUmlRoot({ ...process.env, DSHM_DEVICE_FORM: form }).download, '');
    for (const invalid of ['', path.dirname(download), download + '/../other']) {
      assert.equal(uml.resolveUmlRoot({ ...process.env, DSHM_PUBLIC_DOWNLOAD: invalid }).download, '');
    }
    output = fs.mkdtempSync(path.join(download, 'readback-'));
    const { session } = await uml.startUmlExecution(console.log);
    const pkg = process.argv[2];
    const { apply } = await import(path.resolve(pkg, 'lib/index.js'));
    let publish;
    apply({ emit() {}, systemPrompt: { section() {} }, tools: { register(tool) { if (tool.name === 'publish') publish = tool; } },
      fs: { resolve: async displayPath => ({ displayPath }), lstat: fs.promises.lstat } });
    const bytes = crypto.randomBytes(4096);
    const source = path.join(root, 'source');
    fs.writeFileSync(source, bytes);
    const { path: delivered } = await publish.execute({ source, target: path.relative(download, path.join(output, 'published')) }, {});
    const secret = path.join(base, 'outside');
    fs.writeFileSync(secret, crypto.randomBytes(32));
    fs.symlinkSync(secret, path.join(root, 'link'));
    const result = await session.exec(`/usr/local/bin/python3 - <<'PY'\nfrom pathlib import Path\nimport hashlib, shutil\np = Path('${delivered}')\nassert hashlib.sha256(p.read_bytes()).hexdigest() == '${crypto.createHash('sha256').update(bytes).digest('hex')}'\nassert not Path('${root}/link').exists()\nassert list(Path('${path.dirname(download)}').iterdir()) == [Path('${download}')]\nprint('Office renderers:', [(s, shutil.which(s)) for s in ('soffice', 'libreoffice', 'mutool', 'pdftoppm', 'pandoc')])\nPY`);
    assert.equal(result.code, 0, result.stdout);
    console.log(result.stdout);
    for (const flags of ['--jitless', '']) {
      const wasm = await session.exec(`/usr/bin/node ${flags} -e 'new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.of(0,97,115,109,1,0,0,0))); console.log("WASM instance ready")'`);
      console.log('Guest node', flags, wasm.code, wasm.stdout.slice(-900));
    }
    if (process.argv.includes('--office')) {
      const engine = path.resolve(pkg, '../libreoffice-kit-wasm/assets/dsoffice.wasm');
      fs.copyFileSync(engine, path.join(root, 'office.wasm'));
      const probe = await session.exec(`cd '${root}' && /bin/busybox timeout 90 /usr/bin/node -e 'const m = new WebAssembly.Module(require("fs").readFileSync("office.wasm")); console.log("compiled imports:", WebAssembly.Module.imports(m).length)'`);
      console.log('Guest Office module compilation:', probe.code, probe.stdout);
    }
    fs.unlinkSync(grant);
    const targets = () => fs.readdirSync('/proc/self/fd').flatMap(fd => {
      try { return [fs.readlinkSync('/proc/self/fd/' + fd)]; } catch { return []; }
    });
    const deadline = Date.now() + 10000;
    while (targets().some(p => p === root || p === download) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(!targets().some(p => p === root || p === download));
    assert.equal(uml.getUmlSession(), null);
    await assert.rejects(session.exec('true'));
    console.log('PASS publish, guest Python digest, isolated parent, symlink, revocation and FD release');
  } finally {
    await uml.stopUmlExecution();
    if (output) fs.rmSync(output, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
