'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const uml = require('../hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs');
const setOffline = require('koffi').load(process.env.LD_PRELOAD).func('int uml_test_set_offline(int)');

async function main() {
  const base = fs.mkdtempSync('/tmp/dshm-default-recovery-');
  const root = path.join(base, 'workspace');
  const download = '/storage/Users/currentUser/Download/com.dshm.dshmbeta';
  const grant = path.join(base, 'grant.json');
  fs.mkdirSync(root);
  fs.writeFileSync(grant, JSON.stringify({ path: root }));
  Object.assign(process.env, { DSHM_UML_ROOT_FILE: grant, DSHM_PUBLIC_DOWNLOAD: download,
    DSHM_VM_DIR: path.join(base, 'vm'), DSHM_VM_LIBS: path.resolve('hostruntime/libs/arm64-v8a'),
    DSHM_VM_RESFILE: path.resolve('hostruntime/src/main/resources/resfile/vm') });
  assert.ok(['phone', 'tablet'].includes(process.env.DSHM_DEVICE_FORM));
  delete process.env.DSHM_UML_EXEC;
  let shutdown = false;
  function held() {
    return fs.readdirSync('/proc/self/fd').flatMap(fd => {
      try { return [fs.readlinkSync('/proc/self/fd/' + fd)]; } catch { return []; }
    }).filter(target => target === root || target === download);
  }
  try {
    const { session } = await uml.startUmlExecution(line => {
      console.log(line);
      if (line.includes('error=0 entry=0 shutdown=1')) shutdown = true;
    });
    const probe = `busybox timeout 20 python3 -c 'import urllib.request; print(urllib.request.urlopen("https://pypi.org/pypi/six/json", timeout=6).status)'`;
    async function online() {
      const result = await session.exec(probe);
      assert.equal(result.code, 0, result.stdout);
      assert.equal(result.stdout.trim(), '200');
    }
    await online();
    setOffline(1);
    const failed = await session.exec(probe);
    const denied = setOffline(0);
    assert.notEqual(failed.code, 0);
    assert.ok(denied > 0, 'SLiRP must encounter a host-side connect failure');
    await online();
    console.log(`PASS default PyPI HTTPS 200, host ENETUNREACH (${denied} connections), same guest HTTPS 200`);
    assert.deepEqual(new Set(held()), new Set([root, download]));
    const start = Date.now();
    fs.unlinkSync(grant);
    while ((!shutdown || held().length) && Date.now() - start < 10000) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(shutdown);
    assert.deepEqual(held(), []);
    assert.equal(uml.getUmlSession(), null);
    await assert.rejects(session.exec('true'));
    console.log(`PASS idle revocation: normal shutdown and both FDs released in ${Date.now() - start} ms`);
  } finally {
    setOffline(0);
    if (uml.getUmlSession()) await uml.stopUmlExecution();
    fs.rmSync(base, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
