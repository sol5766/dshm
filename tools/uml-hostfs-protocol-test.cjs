'use strict';
// 独立原生进程与实际 JS 协议组合验收；只使用探针新建的临时目录。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { UmlSession } = require('../hostcore/plugins/dshm-vm-bash/lib/uml-session.cjs');
const { buildInlineScript } = require('../hostcore/plugins/dshm-vm-bash/lib/uml-handle.cjs');

async function main() {
  const [probe, worker, initramfs, mode] = process.argv.slice(2);
  if (!probe || !worker || !initramfs || (mode && mode !== '--timeout')) throw new Error('用法：node uml-hostfs-protocol-test.cjs PROBE WORKER INITRAMFS [--timeout]');
  const child = spawn(probe, [worker, initramfs, '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const decoder = new StringDecoder('utf8');
  let output = '';
  let diagnostic = '';
  let processError = null;
  let bootstrap = true;
  child.stdout.on('data', (data) => {
    output = (output + decoder.write(data)).slice(-65536);
    if (bootstrap && data.includes(Buffer.from('\x1b[6n'))) child.stdin.write('\x1b[1;1R');
  });
  child.stdin.on('error', (error) => { processError = error; });
  child.stderr.on('data', (data) => { diagnostic += data.toString(); });
  const exited = new Promise((resolve) => {
    child.once('error', (error) => { processError = error; resolve({ code: null, signal: null }); });
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  async function waitFor(predicate, label) {
    const deadline = Date.now() + 60000;
    while (!predicate()) {
      if (processError) throw processError;
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`${label}之前进程退出：${diagnostic}\n${output}`);
      if (Date.now() >= deadline) throw new Error(`${label}超时：${diagnostic}\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  let session;
  const deadline = setTimeout(() => child.kill('SIGKILL'), 90000);
  try {
    await waitFor(() => output.includes('UML_SHELL_READY') && /PROBE_NONCE=\d+/.test(diagnostic), '内核启动');
    const nonce = /PROBE_NONCE=(\d+)/.exec(diagnostic)[1];
    const root = /PROBE_ROOT=(\/tmp\/dshm-hostfs-probe-[^\r\n]+)/.exec(diagnostic)[1];
    // 发送握手前停止光标响应，避免迟到的响应成为脚本输入。
    bootstrap = false;
    child.stdin.write("exec /bin/sh -c 'PS1=; PS2=; export PS1 PS2; [ -r /proc/self/fd/0 ] || /bin/busybox mount -t proc proc /proc; /bin/busybox stty -echo -onlcr 2>/dev/null; printf \"%s%s\\n\" __DSHM_READY_ ECHO__; exec /bin/sh /proc/self/fd/0'\n");
    await waitFor(() => output.includes('__DSHM_READY_ECHO__'), '非交互握手');
    bootstrap = false;
    session = new UmlSession({ channel: {
      write: (wire) => child.stdin.write(wire),
      onData: (callback) => child.stdout.on('data', callback),
      close() {},
    }, timeoutMs: 15000 });
    child.once('close', () => session.onExit(diagnostic));
    session.markReady();
    async function command(text, code = 0) {
      let result;
      try { result = await session.exec(text); }
      catch (error) { throw new Error(`命令失败：${text}\n${error.message}\nconsole尾部：${output.slice(-4096)}\n${diagnostic}`, { cause: error }); }
      assert.equal(result.code, code, `${text}\n${result.stdout}`);
      return result.stdout;
    }
    const mount = await command('/bin/busybox mkdir -p /mnt/granted /mnt/denied && /bin/busybox mount -t hostfs -o hostfs=0,uid=0,gid=0 hostfs /mnt/granted && /bin/busybox grep " /mnt/granted hostfs " /proc/mounts');
    assert.match(mount, /hostfs \/mnt\/granted hostfs rw,.*hostfs=0/);
    console.log(`实际挂载：${mount.trim()}`);
    assert.equal(await command('/bin/busybox cat /mnt/granted/host.txt'), `host-${nonce}\n`);
    if (mode === '--timeout') {
      session.timeoutMs = 100;
      const pending = await Promise.allSettled([session.exec('/bin/busybox sleep 30'), session.exec('printf NEVER')]);
      assert.ok(pending.every((result) => result.status === 'rejected' && /uml exec timeout/.test(result.reason.message)));
      assert.equal(session.state, 'failed');
      child.kill('SIGKILL');
      const result = await exited;
      assert.equal(result.signal, 'SIGKILL');
      console.log(`通过：真实挂载后命令超时拒绝在途与排队请求，独立实例已回收；pid=${child.pid}`);
      return;
    }
    const denied = await session.exec('/bin/busybox mount -t hostfs -o hostfs=1 hostfs /mnt/denied');
    assert.notEqual(denied.code, 0);
    for (const name of ['escape', 'relative-escape']) {
      const result = await session.exec(`/bin/busybox cat /mnt/granted/${name}`);
      assert.notEqual(result.code, 0);
      assert.ok(!result.stdout.includes('not-authorized'));
    }
    const missing = await session.exec(buildInlineScript({ argv: ['sh', '-c', 'printf NEVER'], cwd: '/mnt/granted/missing' }));
    assert.equal(missing.code, 127);
    assert.ok(!missing.stdout.includes('NEVER'));
    await command('exit 42', 42);
    assert.notEqual((await session.exec('if then')).code, 0);
    const text = '\u0000# > 中文\x1b[6n\x1b[31mOK\x1b[0m\n';
    assert.equal(await command("printf '\\000# > 中文\\033[6n\\033[31mOK\\033[0m\\n'"), text);
    const unit = '中文分片# > \n';
    const long = await command("i=0; while [ $i -lt 1200 ]; do printf '中文分片# > \\n'; i=$((i+1)); done");
    assert.equal(long, unit.repeat(1200));
    await command(buildInlineScript({ argv: ['sh', '-c', `/bin/busybox mkdir nested && printf 'guest-${nonce}\\n' > guest.txt && /bin/busybox mv guest.txt nested/guest.txt && /bin/busybox chmod 600 nested/guest.txt`], cwd: '/mnt/granted' }));
    const proof = path.join(root, 'share/nested/guest.txt');
    assert.equal(fs.readFileSync(proof, 'utf8'), `guest-${nonce}\n`);
    assert.equal(fs.statSync(proof).mode & 0o777, 0o600);
    const results = await Promise.all([command('printf first'), command('printf second'), command('printf third')]);
    assert.deepEqual(results, ['first', 'second', 'third']);
    const executables = await command('for p in /bin/bash /usr/bin/node /bin/sh; do if [ -x "$p" ]; then printf "%s=present\\n" "$p"; else printf "%s=missing\\n" "$p"; fi; done');
    console.log(`guest 可执行文件实测：\n${executables.trim()}`);
    if (executables.includes('/bin/bash=present')) {
      console.log(`GNU bash：${(await command("/bin/bash -c 'a=(zero one); [[ ${#a[@]} = 2 ]] && printf \"%s:%s\\n\" \"$BASH_VERSION\" \"${a[1]}\"'")).trim()}`);
      console.log(`Node：${(await command('/usr/bin/node --jitless -e \'console.log(process.version); console.log(require("fs").readFileSync("/mnt/granted/host.txt","utf8").trim())\'')).trim()}`);
      console.log(`Python：${(await command('/usr/local/bin/python3 -c \'import sys, ssl, sqlite3; print(sys.version.split()[0]); print("Python_SSL_SQLITE_OK")\'')).trim()}`);
      console.log(`Git：${(await command('git --version')).trim()}`);
      console.log(`pnpm：${(await command('NODE_OPTIONS=--jitless pnpm --version')).trim()}`);
    }
    // 不先关闭 stdin，确保关机及原生报告由子进程完整处理。
    child.stdin.write('/bin/busybox poweroff -f\n');
    const result = await exited;
    assert.deepEqual(result, { code: 0, signal: null }, diagnostic);
    assert.match(diagnostic, /host_read=1 report=1 errno=0 entry=0 shutdown=1/);
    console.log('通过：真实挂载、双向读写、未授权槽和符号链接拒绝、失败 cd/exit/语法错误后复用、NUL/ANSI/中文长输出、并发串行、正常关机');
    console.log(`长输出字节数=${Buffer.byteLength(long)}；${diagnostic.trim()}`);
  } finally {
    clearTimeout(deadline);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
