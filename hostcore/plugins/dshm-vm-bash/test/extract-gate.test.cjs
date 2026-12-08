/**
 * 解包闸门（第25轮 P1）单测：解析纯函数 + 放行/拒绝/fail-open/fail-closed 全分支。
 * 运行：node --test hostcore/plugins/dshm-vm-bash/test/extract-gate.test.cjs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseExtraction, parseTarListing, parseUnzipListing, runExtractionGate, GATE_REJECT_CODE,
} = require('../lib/extract-gate.cjs');

/* ── parseExtraction：识别面 ─────────────────────────────────────────────── */

test('parse: tar 老式/新式提取形态都能识别', () => {
  assert.deepEqual(parseExtraction('tar xzf ppt-master.tgz -C pm --strip-components=1', '/w'),
    { kind: 'tar', archive: 'ppt-master.tgz', targetDir: 'pm', compression: 'z' });
  assert.deepEqual(parseExtraction('tar -xzf a.tgz', '/w'),
    { kind: 'tar', archive: 'a.tgz', targetDir: '', compression: 'z' });
  assert.deepEqual(parseExtraction('tar --extract --file=a.tar --directory=/w/out', '/w'),
    { kind: 'tar', archive: 'a.tar', targetDir: '/w/out', compression: '' });
  assert.deepEqual(parseExtraction('tar xjvf big.tar.bz2 -C /w/out', '/w'),
    { kind: 'tar', archive: 'big.tar.bz2', targetDir: '/w/out', compression: 'j' });
  assert.deepEqual(parseExtraction('tar -xJf huge.tar.xz', '/w'),
    { kind: 'tar', archive: 'huge.tar.xz', targetDir: '', compression: 'J' });
});

test('parse: tar 创建/列目录/追加不是提取，不介入', () => {
  assert.equal(parseExtraction('tar czf out.tgz dir', '/w'), null, '老式 czf 是打包');
  assert.equal(parseExtraction('tar -czf out.tgz dir', '/w'), null, '新式 -czf 是打包');
  assert.equal(parseExtraction('tar -tzf a.tgz', '/w'), null, '-t 是列目录');
  assert.equal(parseExtraction('tar --list --file=a.tgz', '/w'), null, '--list 是列目录');
  assert.equal(parseExtraction('tar rvf a.tar f', '/w'), null, 'r 是追加');
  assert.equal(parseExtraction('tar xf -', '/w'), null, 'stdin 归档（-）无法清点');
});

test('parse: 复合/动态命令一律不介入（闸门不猜语义）', () => {
  assert.equal(parseExtraction('tar xzf a.tgz; rm -rf /', '/w'), null, '分号复合');
  assert.equal(parseExtraction('tar xzf a.tgz && echo ok', '/w'), null, '&& 复合');
  assert.equal(parseExtraction('tar xzf a.tgz | wc -l', '/w'), null, '管道');
  assert.equal(parseExtraction('tar xzf $(pwd)/a.tgz', '/w'), null, '命令替换');
  assert.equal(parseExtraction('tar xzf `pwd`/a.tgz', '/w'), null, '反引号');
  assert.equal(parseExtraction('tar xzf a.tgz > /dev/null', '/w'), null, '重定向');
  assert.equal(parseExtraction('tar xzf *.tgz', '/w'), null, 'glob');
  assert.equal(parseExtraction('tar xzf ~/a.tgz', '/w'), null, '波浪号');
  assert.equal(parseExtraction('tar xzf a.tgz\nrm -rf /', '/w'), null, '换行复合');
  assert.equal(parseExtraction('tar xzf "a.tgz', '/w'), null, '引号未闭合');
});

test('parse: unzip 形态与排除面', () => {
  assert.deepEqual(parseExtraction('unzip a.zip -d out', '/w'),
    { kind: 'unzip', archive: 'a.zip', targetDir: 'out', compression: '' });
  assert.deepEqual(parseExtraction('unzip /tmp/a.zip', '/w'),
    { kind: 'unzip', archive: '/tmp/a.zip', targetDir: '', compression: '' });
  assert.deepEqual(parseExtraction('unzip -o a.zip -d /w/out', '/w'),
    { kind: 'unzip', archive: 'a.zip', targetDir: '/w/out', compression: '' });
  assert.equal(parseExtraction('unzip -l a.zip', '/w'), null, '列目录');
  assert.equal(parseExtraction('unzip -t a.zip', '/w'), null, '测试');
  assert.equal(parseExtraction('unzip -p a.zip', '/w'), null, '打到 stdout');
  assert.equal(parseExtraction('unzip --password x a.zip', '/w'), null, '未知长选项不装懂');
});

test('parse: 非 tar/unzip 命令不介入', () => {
  assert.equal(parseExtraction('echo hi', '/w'), null);
  assert.equal(parseExtraction('ls -la', '/w'), null);
  assert.equal(parseExtraction('gzip -d a.gz', '/w'), null);
  assert.equal(parseExtraction('', '/w'), null);
});

/* ── 清点输出解析 ───────────────────────────────────────────────────────── */

test('parseTarListing: GNU/busybox 行形态累计字节与条目', () => {
  const out = [
    'drwxr-xr-x root/root        0 2026-12-03 10:00 dir/',
    '-rw-r--r-- root/root     1234 2026-12-03 10:00 dir/a.txt',
    'lrwxrwxrwx root/root        7 2026-12-03 10:00 dir/link -> a.txt',
    "tar: removing leading 'd' from member names",
    '',
  ].join('\n');
  assert.deepEqual(parseTarListing(out), { bytes: 1241, entries: 3 });
});

test('parseTarListing: 读不出尺寸的条目行整体判读不懂（宁可 fail-open 不猜小）', () => {
  assert.equal(parseTarListing('-rw-r--r-- root root  2026-12-03 10:00 x'), null);
  assert.equal(parseTarListing(''), null, '空输出：多半是格式不认');
});

test('parseUnzipListing: 摘要行给出字节与条目', () => {
  const out = [
    'Archive:  a.zip',
    '  Length      Date    Time    Name',
    '---------  ---------- -----   ----',
    '      123  2026-12-03 10:00   dir/a.txt',
    '---------  ---------- -----   ----',
    '      123                    1 file',
    '',
  ].join('\n');
  assert.deepEqual(parseUnzipListing(out), { bytes: 123, entries: 1 });
  assert.equal(parseUnzipListing('unzip: cannot find'), null);
});

/* ── runExtractionGate：放行/拒绝/fail-open/fail-closed ─────────────────── */

const ROOT = '/authorized';

function hostfsSession(execImpl) {
  return { profile: 'hostfs', authorizedRoot: ROOT, exec: execImpl };
}

const TAR_SPEC = { argv: ['sh', '-c', `tar xzf ${ROOT}/a.tgz -C ${ROOT}/out`], cwd: ROOT };
const TINY_ENV = { DSHM_UML_EXTRACT_MAX_BYTES: '10' };

test('gate: 超出展开字节上限 → 126 拒绝并给诊断', async () => {
  const listing = '-rw-r--r-- root/root  999999 2026-12-03 10:00 big.bin\n';
  const session = hostfsSession(async (cmd) => {
    assert.match(cmd, /^tar -tvzf '/, '清点命令沿用原命令的压缩标志');
    return { stdout: listing, code: 0 };
  });
  const verdict = await runExtractionGate({ spec: TAR_SPEC, session, env: TINY_ENV });
  assert.notEqual(verdict, null);
  assert.equal(verdict.code, GATE_REJECT_CODE);
  assert.match(verdict.diagnostic, /解包闸门拦截/);
  assert.match(verdict.diagnostic, /999999/);
  assert.match(verdict.diagnostic, /DSHM_UML_EXTRACT_MAX_BYTES=10/);
  assert.match(verdict.diagnostic, /DSHM_UML_EXTRACT_GATE=off/);
});

test('gate: 条目超限单独成理由；两者都超都列出', async () => {
  const listing = Array.from({ length: 5 }, (_, i) =>
    `-rw-r--r-- root/root  1 2026-12-03 10:00 f${i}`).join('\n') + '\n';
  const session = hostfsSession(async () => ({ stdout: listing, code: 0 }));
  const verdict = await runExtractionGate({
    spec: TAR_SPEC, session, env: { DSHM_UML_EXTRACT_MAX_ENTRIES: '2' },
  });
  assert.notEqual(verdict, null);
  assert.match(verdict.diagnostic, /5 个条目超出上限/);
  assert.doesNotMatch(verdict.diagnostic, /MAX_BYTES/);
});

test('gate: 限额内 → 放行（null）', async () => {
  const listing = '-rw-r--r-- root/root  5 2026-12-03 10:00 tiny\n';
  const session = hostfsSession(async () => ({ stdout: listing, code: 0 }));
  const verdict = await runExtractionGate({
    spec: TAR_SPEC, session, env: { DSHM_UML_EXTRACT_MAX_BYTES: '100' },
  });
  assert.equal(verdict, null);
});

test('gate: 清点命令失败 → fail-open 放行（真命令自己会报同样的错）', async () => {
  const session = hostfsSession(async () => ({ stdout: 'tar: no such file', code: 2 }));
  const verdict = await runExtractionGate({ spec: TAR_SPEC, session, env: TINY_ENV });
  assert.equal(verdict, null);
});

test('gate: 清点命令抛错（会话级故障）→ fail-open', async () => {
  const session = hostfsSession(async () => { throw new Error('UML session authorization changed'); });
  const verdict = await runExtractionGate({ spec: TAR_SPEC, session, env: TINY_ENV });
  assert.equal(verdict, null);
});

test('gate: 清点超时 → fail-closed 拒绝（清点都完不成的归档规模不可控）', async () => {
  const session = hostfsSession(async () => new Promise(() => {}));
  const verdict = await runExtractionGate({
    spec: TAR_SPEC, session, env: { ...TINY_ENV, DSHM_UML_EXTRACT_LIST_TIMEOUT_MS: '30' },
  });
  assert.notEqual(verdict, null);
  assert.equal(verdict.code, GATE_REJECT_CODE);
  assert.match(verdict.diagnostic, /清点归档 .* 超过 30 ms 未完成/);
  assert.match(verdict.diagnostic, /DSHM_UML_EXTRACT_LIST_TIMEOUT_MS/);
});

test('gate: DSHM_UML_EXTRACT_GATE=off 总开关直通', async () => {
  const listing = '-rw-r--r-- root/root  999999 2026-12-03 10:00 big.bin\n';
  let execed = 0;
  const session = hostfsSession(async () => { execed += 1; return { stdout: listing, code: 0 }; });
  const verdict = await runExtractionGate({
    spec: TAR_SPEC, session, env: { ...TINY_ENV, DSHM_UML_EXTRACT_GATE: 'off' },
  });
  assert.equal(verdict, null);
  assert.equal(execed, 0, '关闸后连清点命令都不发');
});

test('gate: 非 hostfs 会话 / 目标不在授权根内 / 非命令串形态 → 不介入', async () => {
  let execed = 0;
  const never = async () => { execed += 1; return { stdout: '', code: 0 }; };
  assert.equal(await runExtractionGate({
    spec: TAR_SPEC, session: { profile: 'hostfs-pending', authorizedRoot: ROOT, exec: never }, env: TINY_ENV,
  }), null, 'hostfs-pending 不算挂载完成');
  assert.equal(await runExtractionGate({
    spec: TAR_SPEC, session: { profile: 'boot-only', exec: never }, env: TINY_ENV,
  }), null, '非 hostfs profile');
  assert.equal(await runExtractionGate({
    spec: { argv: ['sh', '-c', `tar xzf /tmp/a.tgz -C /tmp/pm`], cwd: ROOT },
    session: hostfsSession(never), env: TINY_ENV,
  }), null, '目标在 guest /tmp：不在授权根内，闸门刻意不介入');
  assert.equal(await runExtractionGate({
    spec: { argv: ['tar', 'xzf', `${ROOT}/a.tgz`], cwd: ROOT },
    session: hostfsSession(never), env: TINY_ENV,
  }), null, '非 -c 命令串形态不介入');
  assert.equal(execed, 0);
});

test('gate: 相对归档/目标按命令工作目录归一后判定', async () => {
  const listing = '-rw-r--r-- root/root  999999 2026-12-03 10:00 big.bin\n';
  const seen = [];
  const session = hostfsSession(async (cmd) => { seen.push(cmd); return { stdout: listing, code: 0 }; });
  const verdict = await runExtractionGate({
    spec: { argv: ['sh', '-c', 'tar xzf a.tgz -C out'], cwd: `${ROOT}/sub` },
    session, env: TINY_ENV,
  });
  assert.notEqual(verdict, null, '相对目标归一到授权根内 ⇒ 介入');
  assert.equal(seen[0], `tar -tvzf '${ROOT}/sub/a.tgz'`, '清点用按 cwd 归一后的绝对路径');
});

test('gate: unzip 走 -l 摘要清点', async () => {
  const summary = '      999999                    3 files\n';
  const session = hostfsSession(async (cmd) => {
    assert.equal(cmd, `unzip -l '${ROOT}/a.zip'`);
    return { stdout: summary, code: 0 };
  });
  const verdict = await runExtractionGate({
    spec: { argv: ['sh', '-c', `unzip ${ROOT}/a.zip -d ${ROOT}/out`], cwd: ROOT },
    session, env: { DSHM_UML_EXTRACT_MAX_BYTES: '100' },
  });
  assert.notEqual(verdict, null);
  assert.match(verdict.diagnostic, /999999 字节超出上限/);
});

test('gate: 预估超过目标真实可用空间 → 拒绝（宿主侧 statfs）', async () => {
  const listing = '-rw-r--r-- root/root  999999999999999 2026-12-03 10:00 big.bin\n';
  const session = hostfsSession(async () => ({ stdout: listing, code: 0 }));
  const verdict = await runExtractionGate({
    spec: TAR_SPEC, session,
    env: { DSHM_UML_EXTRACT_MAX_BYTES: `${999999999999999 * 2}`, DSHM_UML_EXTRACT_MAX_ENTRIES: '100000' },
  });
  assert.notEqual(verdict, null);
  assert.match(verdict.diagnostic, /超过目标可用空间/);
});

test('gate: 非整数/非法 env 限额回退默认值，不把闸门参数当开关', async () => {
  const listing = '-rw-r--r-- root/root  5 2026-12-03 10:00 tiny\n';
  const session = hostfsSession(async () => ({ stdout: listing, code: 0 }));
  const verdict = await runExtractionGate({
    spec: TAR_SPEC, session, env: { DSHM_UML_EXTRACT_MAX_BYTES: 'not-a-number' },
  });
  assert.equal(verdict, null, '非法值回退 4GiB 默认 ⇒ 5 字节放行');
});
