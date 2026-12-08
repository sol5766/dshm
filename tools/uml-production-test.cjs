'use strict';
// 使用生产 worker/FFI/会话实现；授权范围仅本次创建的临时测试目录。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const base = fs.mkdtempSync('/tmp/dshm-r70-production-');
const root = path.join(base, 'share');
fs.mkdirSync(root);
process.env.DSHM_UML_ROOT_FILE = path.join(base, 'grant.json');
const mobile = ['phone', 'tablet'].includes(process.env.DSHM_DEVICE_FORM);
const download = '/storage/Users/currentUser/Download/com.dshm.dshmbeta';
process.env.DSHM_PUBLIC_DOWNLOAD = mobile ? download : root;
if (mobile) fs.writeFileSync(process.env.DSHM_UML_ROOT_FILE, JSON.stringify({ path: root }));
let publication;
process.env.DSHM_VM_DIR = path.join(base, 'vm');
process.env.DSHM_VM_LIBS = path.resolve('hostruntime/libs/arm64-v8a');
process.env.DSHM_VM_RESFILE = path.resolve('hostruntime/src/main/resources/resfile/vm');
const execution = require('../hostcore/plugins/dshm-vm-bash/lib/uml-exec.cjs');
const { buildInlineScript } = require('../hostcore/plugins/dshm-vm-bash/lib/uml-handle.cjs');
(async () => {
  console.log('授权测试目录', root);
  assert.equal(execution.umlStartupDecision().artifacts.profile, 'hostfs');
  const probeNetwork = execution.umlStartupDecision().artifacts.networkReady;
  if (mobile || process.argv.includes('--network')) assert.equal(probeNetwork, true);
  try {
    const nonce = require('node:crypto').randomBytes(16).toString('hex');
    fs.writeFileSync(path.join(root, 'host.txt'), nonce);
    const before = fs.statSync(root, { bigint: true }).mtimeNs;
    const first = await execution.startUmlExecution(console.log);
    const session = first.session;
    assert.equal(session.profile, 'hostfs');
    assert.equal(execution.umlExecutionDecision({ cwd: root }).take, true);
    assert.equal(execution.umlExecutionDecision({ cwd: path.dirname(root) }).take, false);
    assert.equal(execution.umlExecutionDecision({ cwd: root + '-outside' }).take, false);
    assert.equal((await execution.startUmlExecution()).session, session);
    async function run(command, code = 0, cwd = root, shell = 'bash') {
      const result = await session.exec(buildInlineScript({ argv: [shell, '-c', command], cwd }));
      assert.equal(result.code, code, result.stdout);
      return result.stdout;
    }
    assert.equal(await run('pwd'), root + '\n');
    assert.equal(session.toolchain, 'ready', session.selfcheckError);
    assert.equal(fs.statSync(root, { bigint: true }).mtimeNs, before);
    assert.deepEqual(fs.readdirSync(root), ['host.txt']);
    assert.equal(await run('cat host.txt'), nonce);
    if (mobile) {
      publication = fs.mkdtempSync(path.join(download, 'uml-readback-'));
      fs.writeFileSync(path.join(publication, 'published'), nonce);
      assert.equal(await run(`cat '${publication}/published'`), nonce);
      assert.match(await run(`touch '${publication}/blocked'`, 1), /read-only/i);
      fs.symlinkSync(path.join(base, 'grant.json'), path.join(root, 'escape'));
      await run('test ! -e escape');
      await run('python3 -c "import docx, openpyxl, pptx"');
    }
    if (probeNetwork) {
      console.log(await run('uname -r; busybox ip -4 addr show; busybox ip route; cat /etc/resolv.conf'));
      console.log(await run('busybox timeout 15 busybox nslookup pypi.org'));
      console.log(await run(`busybox timeout 30 python3 - <<'PY'
import http.client, ssl, json, urllib.request, tempfile, pathlib, hashlib
c = http.client.HTTPSConnection('pypi.org', timeout=10, context=ssl.create_default_context())
c.connect()
print('peer', c.sock.getpeername(), 'tls', c.sock.version(), 'certificate', c.sock.getpeercert()['subject'], flush=True)
c.request('GET', '/simple/pip/', headers={'Range': 'bytes=0-255'})
r = c.getresponse()
sample = r.read(256)
print('HTTP', r.status, repr(sample), flush=True)
if r.status not in (200, 206) or not sample:
    raise SystemExit(1)
c.close()
with urllib.request.urlopen('https://pypi.org/pypi/six/1.17.0/json', timeout=10) as response:
    wheel = next(u for u in json.load(response)['urls'] if u['filename'].endswith('.whl'))
with tempfile.TemporaryDirectory(dir='/tmp') as tmp:
    target = pathlib.Path(tmp, wheel['filename'])
    with urllib.request.urlopen(wheel['url'], timeout=10) as response:
        target.write_bytes(response.read())
    assert hashlib.sha256(target.read_bytes()).hexdigest() == wheel['digests']['sha256']
    print('verified', target, target.stat().st_size)
PY`));
      if (mobile) {
        assert.match(await run('busybox timeout 90 npx semver@7.6.2 1.2.3'), /1\.2\.3/);
        await run('busybox ip link set eth0 down');
        assert.match(await run('busybox timeout 40 npx semver@7.6.3 2.3.4', 1), /offline|network|unreachable/i);
        await run('busybox ip link set eth0 up && busybox ip route replace default via 10.0.2.2');
        assert.match(await run('busybox timeout 90 npx semver@7.6.3 2.3.4'), /2\.3\.4/);
      }
    } else {
      const started = Date.now();
      await run('busybox wget -O /dev/null http://192.0.2.1/ && exit 0; exit 1', 1);
      assert.ok(Date.now() - started < 5000, 'offline guest request should fail promptly');
    }
    assert.match(await run('uname -r'), /^6\.18\.60\+/);
    assert.equal(await run('a=(first second); [[ ${#a[@]} = 2 ]] && printf "%s" "${a[1]}"'), 'second');
    await run('printf ok > created.txt');
    assert.equal(fs.readFileSync(path.join(root, 'created.txt'), 'utf8'), 'ok');
    await run('printf NEVER', 127, root + '/missing');
    await run('exit 42', 42);
    await run('if then', 2);
    assert.equal(await run('printf alive'), 'alive');
    const large = await run('for ((i=0;i<1200;i++)); do printf "中文# > \\n"; done');
    assert.equal(large, '中文# > \n'.repeat(1200));
    const concurrent = await Promise.all(['one', 'two', 'three'].map((v) => run('printf ' + v)));
    assert.deepEqual(concurrent, ['one', 'two', 'three']);
    console.log('PASS 授权根/根外拒绝/cwd/真实bash/双向读写/错误后复用/中文长输出/并发串行');
    if (process.argv.includes('--timeout')) {
      session.timeoutMs = 100;
      const results = await Promise.allSettled([session.exec('sleep 30'), session.exec('printf NEVER')]);
      assert.ok(results.every((r) => r.status === 'rejected'));
      await execution.stopUmlExecution();
      assert.equal(execution.getUmlSession(), null);
      console.log('PASS 超时管理通道关机和在途/排队拒绝');
    }
  } finally {
    await execution.stopUmlExecution();
  }
  assert.equal(execution.getUmlSession(), null);
  const again = await execution.startUmlExecution(console.log);
  assert.equal(again.session.profile, 'hostfs');
  await execution.stopUmlExecution();
  console.log('PASS 原生退出后重新启动与正常关机');
  let replaced = false;
  await assert.rejects(execution.startUmlExecution(message => {
    if (!replaced && message.startsWith('UML 路径：')) {
      fs.renameSync(root, path.join(base, 'original'));
      fs.mkdirSync(root);
      replaced = true;
    }
  }), /directory identity mismatch/);
  assert.ok(replaced);
  assert.equal(execution.getUmlSession(), null);
  assert.deepEqual(fs.readdirSync(root), []);
  console.log('PASS replaced temporary workspace denied before admission');
})().catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await execution.stopUmlExecution(); if (publication) fs.rmSync(publication, { recursive: true, force: true }); fs.rmSync(base, { recursive: true, force: true }); });
