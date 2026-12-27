import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, lstatSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, isAbsolute, resolve as resolvePath } from 'node:path';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const source = (file) => readFileSync(new URL(file, root), 'utf8');

test('Bundle preflight preserves string and ordered array patches and rejects escapes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dshm-bundles-'));
  try {
    const names = ['single', 'array', 'missing', 'empty', 'escape'];
    const patches = ['first.yml', ['first.yml', 'next.yml'], ['first.yml', 'absent.yml'], [], '../outside.yml'];
    names.forEach((name, i) => {
      const pkg = join(dir, 'node_modules', name);
      mkdirSync(pkg, { recursive: true });
      writeFileSync(join(pkg, 'package.json'), JSON.stringify({ main: 'index.js', dsh: { bundle: { patch: patches[i] } } }));
      for (const file of ['index.js', 'first.yml', 'next.yml']) writeFileSync(join(pkg, file), '');
    });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: names } } }));
    require('../hostcore/app/dshm-user-rows.js').sanitizeDependencies(dir);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'package.json'))).dsh.profile.bundles, ['single', 'array']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Every observation uses a new dump and paging retains an explicit short-lived snapshot', async () => {
  const commands = [];
  let now = Date.now();
  let failure = false;
  const code = source('hostcore/app/dshm-device-control.cjs').replace('async function runShell(', 'async function originalRunShell(');
  const sandbox = { require: createRequire(new URL('../hostcore/app/dshm-device-control.cjs', import.meta.url)),
    module: { exports: {} }, Buffer, Date: class extends Date { static now() { return now; } },
    runShell: async (port, command) => {
      commands.push(command);
      return { ok: true, output: failure ? '' : JSON.stringify({ attributes: { text: 'view-' + commands.length, type: 'Button', accessibilityText: 'Settings', bounds: '[0,0][30,40]' } }) };
    } };
  runInNewContext(code, sandbox);
  const observe = sandbox.module.exports.observe;
  const first = await observe(1234);
  const second = await observe(1234);
  assert.notEqual(first.snapshotId, second.snapshotId);
  assert.notEqual(commands[0], commands[1]);
  assert.equal(first.nodes[0].label, 'Settings');
  assert.equal((await observe(1234, { snapshotId: first.snapshotId })).nodes[0].text, 'view-1');
  assert.equal(commands.length, 2);
  assert.equal((await observe(4321, { snapshotId: first.snapshotId })).ok, false);
  now += 31000;
  assert.equal((await observe(1234, { snapshotId: first.snapshotId })).ok, false);
  failure = true;
  assert.equal((await observe(1234)).ok, false);
});

test('Observation pages can reach nodes after 100 and preserve type and label within output budget', () => {
  const code = source('hostcore/plugins/dshm-device-control-tools/lib/index.js');
  const formatter = code.slice(code.indexOf('function formatNodes('), code.indexOf('\nconst imageDimensions ='));
  const format = runInNewContext('const MAX_TEXT = 12000;\n' + formatter + '\nformatNodes');
  const nodes = Array.from({ length: 338 }, (_, i) => ({ text: i === 337 ? 'LAST' : '', type: 'Button', label: 'Accessible label', id: String(i), bounds: '[0,0][1,1]' }));
  const result = { nodes, snapshotId: 'snapshot', capturedAt: 1 };
  const text = format(result, 300, 60);
  assert.ok(text.includes('LAST') && text.includes('type="Button"') && text.includes('Accessible label'));
  assert.ok(text.includes('338.') && text.includes('已列完'));
  const long = format({ ...result, nodes: nodes.map((node) => ({ ...node, text: 'x'.repeat(500) })) }, 0, 100);
  assert.ok(long.length <= 12000 && long.includes('offset='));
});

test('Panel close declares both the service and its client module dependency', () => {
  const pkg = JSON.parse(source('hostcore/plugins/dshm-remote-pc-entry/package.json'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'));
  let client;
  const loader = { load(module) { client = module.factory(() => ({})); } };
  runInNewContext(source('hostcore/plugins/dshm-remote-pc-entry/lib/client.js'), { window: { __ModuleLoader__: loader } });
  assert.ok(client.inject.includes('slots') && client.inject.includes('layout'));
});

test('publish/remove/move resolve relative paths against the current working directory (like read/grep)', async () => {
  const stage = mkdtempSync(join(tmpdir(), 'dshm-cwd-'));
  const withEnv = async (run) => {
    const prev = [process.env.DSHM_FS_SCOPE, process.env.DSHM_PUBLIC_DOWNLOAD];
    process.env.DSHM_FS_SCOPE = 'off';
    process.env.DSHM_PUBLIC_DOWNLOAD = join(stage, 'download');
    try {
      return await run();
    } finally {
      if (prev[0] === undefined) delete process.env.DSHM_FS_SCOPE;
      else process.env.DSHM_FS_SCOPE = prev[0];
      if (prev[1] === undefined) delete process.env.DSHM_PUBLIC_DOWNLOAD;
      else process.env.DSHM_PUBLIC_DOWNLOAD = prev[1];
    }
  };
  try {
    mkdirSync(join(stage, 'download'), { recursive: true });
    /* 工作区搬迁场景（反馈 1010036 的 351 字节案例）：header.cwd 是会话原始目录
     * （陈旧的 old/），workingDirectory.ensure() 返回搬迁后的当前目录（current/）。
     * 文件只存在于 current/ —— 修复前三工具按 header.cwd 解析 ⇒ 旧目录下 not found，
     * 而 read/grep 按当前目录解析成功（同一相对路径行为分叉）。 */
    const oldDir = join(stage, 'old');
    const currentDir = join(stage, 'current');
    mkdirSync(oldDir);
    mkdirSync(currentDir);
    const payload = Buffer.alloc(351, 7);
    writeFileSync(join(currentDir, 'notes.md'), payload);
    writeFileSync(join(oldDir, 'bait.md'), 'stale');
    /* 舞台加载插件（与 check-denial-hints.mjs 的 C 段同一手法：只补两个上游桩，
     * 且只把插件**复制**进舞台，绝不写回源码树）。 */
    const pkgRoot = join(stage, 'node_modules', '@deepseek-ai');
    const pluginDir = join(stage, 'plugin', 'dshm-tool-fs-remove');
    mkdirSync(join(pkgRoot, 'dsh-tools'), { recursive: true });
    mkdirSync(join(pkgRoot, 'dsh-fs'), { recursive: true });
    mkdirSync(join(pluginDir, 'lib'), { recursive: true });
    for (const file of ['index.js', 'denial-hints.js', 'fs-fence.js']) {
      copyFileSync(new URL(`../hostcore/plugins/dshm-tool-fs-remove/lib/${file}`, import.meta.url), join(pluginDir, 'lib', file));
    }
    writeFileSync(join(pkgRoot, 'dsh-tools', 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-tools', type: 'module', main: 'index.js' }));
    writeFileSync(join(pkgRoot, 'dsh-tools', 'index.js'), 'export const defineTool = (definition) => definition;\n');
    writeFileSync(join(pkgRoot, 'dsh-fs', 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-fs', type: 'module', main: 'index.js' }));
    writeFileSync(join(pkgRoot, 'dsh-fs', 'index.js'), [
      'export class FsError extends Error {',
      '  constructor(message, code, options) {',
      '    super(message);',
      "    this.name = 'FsError';",
      '    this.code = code;',
      '    if (options && options.cause !== undefined) this.cause = options.cause;',
      '  }',
      '}',
      'export const FsVersion = (value) => value;',
      '',
    ].join('\n'));
    /* 假 ctx：resolve/lstat 按「记录到的 cwd + 真实磁盘」工作 —— 判据落在插件
     * 自己的解析行为上（cwd 来自 workingDirectory.ensure，而不是 header.cwd）。 */
    const resolveCwds = [];
    const lstatPaths = [];
    const registered = new Map();
    const ctx = {
      tools: {
        register: (definition) => { registered.set(definition.name, definition); },
        get: (n) => registered.get(n),
      },
      fs: {
        resolve: async (requestedPath, opts) => {
          resolveCwds.push(opts && opts.cwd);
          return {
            displayPath: isAbsolute(requestedPath) ? requestedPath : resolvePath(opts?.cwd ?? '', requestedPath),
            targetKey: `k:${requestedPath}`,
          };
        },
        lstat: async (requestedPath, opts) => {
          const abs = isAbsolute(requestedPath) ? requestedPath : resolvePath(opts?.cwd ?? '', requestedPath);
          lstatPaths.push(abs);
          let info;
          try {
            info = lstatSync(abs);
          } catch (error) {
            /* 上游 lstat 契约：路径不存在 ⇒ 返回 undefined（resolveTarget 头注），
             * move 的目的地在移动前正是这种情形。 */
            if (error && error.code === 'ENOENT') return undefined;
            throw error;
          }
          return {
            version: 'v1',
            type: info.isDirectory() ? 'directory' : info.isSymbolicLink() ? 'symlink' : 'file',
            size: info.size,
          };
        },
      },
      workingDirectory: { ensure: async () => currentDir },
      systemPrompt: { section: () => {} },
      emit: () => {},
    };
    const plugin = await import(pathToFileURL(join(pluginDir, 'lib', 'index.js')).href);
    plugin.apply(ctx);
    const exec = { agent: { session: { header: { cwd: oldDir } } }, signal: undefined };
    await withEnv(async () => {
      /* publish：相对源必须按当前工作目录解析（修复前按 header.cwd=old/ ⇒ not found）。 */
      const published = await registered.get('publish').execute({ source: 'notes.md' }, exec);
      assert.equal(published.bytes, 351);
      assert.equal(published.operation, 'create');
      assert.ok(existsSync(join(stage, 'download', 'notes.md')));
      assert.equal(readFileSync(join(stage, 'download', 'notes.md')).length, 351);
      /* remove：同一相对路径删的是当前工作目录里的文件。 */
      const removed = await registered.get('remove').execute({ path: 'notes.md' }, exec);
      assert.equal(removed.kind, 'file');
      assert.ok(!existsSync(join(currentDir, 'notes.md')));
      /* 旧目录里的诱饵**不得**经相对路径删掉（不许退回 header.cwd 解析）。 */
      await assert.rejects(registered.get('remove').execute({ path: 'bait.md' }, exec));
      assert.ok(existsSync(join(oldDir, 'bait.md')));
      /* move：两端都按当前工作目录解析。 */
      writeFileSync(join(currentDir, 'draft.md'), 'x');
      await registered.get('move').execute({ source: 'draft.md', destination: 'final.md' }, exec);
      assert.ok(!existsSync(join(currentDir, 'draft.md')));
      assert.ok(existsSync(join(currentDir, 'final.md')));
      /* 全部相对解析的 cwd 都来自 workingDirectory.ensure（current/），从不来自 header.cwd（old/）。 */
      const usedCwds = resolveCwds.filter((cwd) => cwd !== undefined);
      assert.ok(usedCwds.length > 0);
      assert.ok(usedCwds.every((cwd) => cwd === currentDir), `cwds: ${usedCwds.join(',')}`);
      assert.ok(!resolveCwds.includes(oldDir));
      assert.ok(lstatPaths.every((p) => !p.startsWith(oldDir + join('/', ''))), `lstat leaked to old cwd: ${lstatPaths.filter((p) => p.startsWith(oldDir)).join(',')}`);
    });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
});

test('rescue scan reads every file of an array-declared bundle patch instead of falling back', async () => {
  const profileDir = mkdtempSync(join(tmpdir(), 'dshm-rescue-'));
  try {
    /* 上游 loader（dsh-app-boot 的 bundlePatchFiles()）认 `dsh.bundle.patch` 的
     * 字符串与字符串数组两种声明 —— 救援扫描必须同口径（反馈 1010036）。 */
    const install = (name, manifest, files) => {
      const dir = join(profileDir, 'node_modules', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
      for (const [file, text] of Object.entries(files || {})) writeFileSync(join(dir, file), text);
    };
    install('array-pkg', { name: 'array-pkg', dsh: { bundle: { patch: ['one.yml', 'two.yml'] } } }, {
      'one.yml': '- insert:\n  - id: plugin-one\n    name: one\n',
      'two.yml': '- insert:\n  - id: plugin-two\n    name: two\n',
    });
    /* 数组里缺一个文件：其余文件照读（单文件失败不拖累整体）。 */
    install('missing-pkg', { name: 'missing-pkg', dsh: { bundle: { patch: ['gone.yml', 'present.yml'] } } }, {
      'present.yml': '- insert:\n  - id: plugin-three\n',
    });
    /* 非法声明（非字符串数组）：保持缺省 cordis.patch.yml（loader 的容错降级）。 */
    install('bad-pkg', { name: 'bad-pkg', dsh: { bundle: { patch: [42] } } }, {
      'cordis.patch.yml': '- insert:\n  - id: plugin-four\n',
    });
    writeFileSync(join(profileDir, 'package.json'),
      JSON.stringify({ dependencies: { 'array-pkg': '*', 'missing-pkg': '*', 'bad-pkg': '*' } }));

    const rescue = await import(pathToFileURL(join(fileURLToPath(root), 'hostcore/plugins/dshm-boot-rescue/lib/index.js')).href);
    const entries = await rescue.scanInstalledPluginEntries(profileDir);
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    /* 数组 patch 全量读取：真实 insert 行 source='installed'（修复前是 installed-fallback，id=包名）。 */
    assert.equal(byId.get('plugin-one')?.source, 'installed');
    assert.equal(byId.get('plugin-one')?.name, 'one');
    assert.equal(byId.get('plugin-two')?.source, 'installed');
    assert.equal(byId.get('plugin-two')?.packageName, 'array-pkg');
    assert.ok(!byId.has('array-pkg'), '数组 patch 的包不得退化成 installed-fallback（id=包名）');
    assert.equal(byId.get('plugin-three')?.source, 'installed');
    assert.ok(!byId.has('missing-pkg'));
    assert.equal(byId.get('plugin-four')?.source, 'installed');
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
});


test('Device control tap auto double-clicks in accessibility activation mode and launch falls back abilities', () => {
  const host = source('hostcore/app/dshm-device-control.cjs');
  const plugin = source('hostcore/plugins/dshm-device-control-tools/lib/index.js');
  assert.ok(host.includes('accessibilityDoubleTap') && host.includes('双击即可执行') && host.includes('uitest uiInput ${verb}'));
  assert.ok(plugin.includes('double_click') && plugin.includes('doubleClick'));
  assert.ok(host.includes("for (const fallback of ['EntryAbility', 'MainAbility'])"));
});
