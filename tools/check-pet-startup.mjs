// node tools/check-pet-startup.mjs [--bench]
// 只统计桌宠发现过程中的目录枚举，避免把机器负载或文件缓存差异当成 CI 判据。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-pet-'));
const reads = [];
const io = {
  ...fs,
  readdirSync(dir, options) {
    reads.push(dir);
    return fs.readdirSync(dir, options);
  },
};
const source = fs.readFileSync('hostcore/app/dshm-pet-host.cjs', 'utf8');
const module = { exports: {} };
// 隔离本机可能存在的全局插件，只让 require.resolve 走未命中分支。
const load = name => {
  if (name === 'node:fs') return io;
  if (name === 'node:path') return path;
  throw Error('unexpected module ' + name);
};
load.resolve = () => { throw Error('not installed'); };
vm.runInNewContext(source, { module, require: load, process: { env: {}, cwd: () => home }, __dirname: home });
const { findPetRoot, registerPetHost } = module.exports;

function plugin(...parts) {
  const dir = path.join(home, ...parts, 'node_modules', 'dsh-pet');
  fs.mkdirSync(path.join(dir, 'runtime', 'electron-helper'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{}');
  return dir;
}

function measure() {
  reads.length = 0;
  const t = performance.now();
  const result = findPetRoot(home);
  const ms = performance.now() - t;
  assert.equal(result, '');
  return { directories: reads.length, ms };
}

try {
  fs.mkdirSync(path.join(home, 'profiles', 'ondevice', 'node_modules'), { recursive: true });
  const empty = measure();
  const bench = process.argv.includes('--bench');
  const sessions = bench ? 2000 : 40;
  for (let i = 0; i < sessions; i++) {
    const dir = path.join(home, 'sessions', '--project-' + (i % 20) + '--', 'session-' + i);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), '');
  }
  fs.mkdirSync(path.join(home, 'dshm-continue-quarantine', 'sessions', 'old'), { recursive: true });
  const populated = measure();
  if (bench) {
    console.log(JSON.stringify({ sessions, empty, populated }));
  } else {
    assert.ok(empty.directories > 0);
    assert.equal(populated.directories, empty.directories, 'session history must not add plugin lookups');
    // 数据目录中即便存在同名包也不能抢占真正的插件路由。
    plugin('sessions');
    plugin('dshm-continue-quarantine');
    plugin('profiles', 'sessions', 'custom', 'v1', 'too-deep');
    plugin('.hidden');
    const routes = [];
    const ctx = { webServer: { register: route => routes.push(route) } };
    assert.equal(registerPetHost(ctx, home), false);
    assert.equal(routes.length, 0);
    const nested = plugin('profiles', 'sessions', 'custom', 'v1');
    assert.equal(findPetRoot(home), nested, 'same name below profiles remains searchable at depth 4');
    const profile = plugin('profiles', 'ondevice');
    assert.equal(findPetRoot(home), profile, 'shallower profile wins');
    assert.equal(registerPetHost(ctx, home), true);
    assert.equal(routes.length, 1);
    assert.equal(routes[0].path, '/dsh-pet-native');
    const direct = plugin('plugins');
    reads.length = 0;
    assert.equal(findPetRoot(home), direct);
    assert.equal(reads.length, 0, 'direct install skips fallback');
    console.log('PASS pet startup: data roots skipped, profile fallback, direct install and route registration');
  }
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
