#!/usr/bin/env node
// 生成器只放进一次性的调试 HSP。正常 HSP 不含生成入口，也不接受可写目录的快照。
'use strict';
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { join, basename } = require('node:path');
const assert = require('node:assert/strict');

const flags = ['--jitless', '--max-old-space-size=1024', '--experimental-sqlite', '--expose-internals'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function assets(host) {
  const dir = join(host, 'src/main/resources/resfile/node-startup');
  const lib = join(host, 'libs/arm64-v8a/libnode.so.147');
  return { dir, lib, blob: join(dir, 'phone.blob'), json: join(dir, 'phone.json') };
}

// 仅支持已验收的 Node v26.13.0 默认快照。头部为 magic、类型、三个 size_t 前缀的字符串。
function manifest(lib, bytes) {
  const required = '需要 openharmony arm64 Node 26.13.0 默认快照';
  assert(bytes.length >= 60 && bytes.readUInt32LE() === 0x0143da19 && bytes[4] === 0, required);
  let cursor = 5;
  for (const field of ['26.13.0', 'arm64', 'openharmony']) {
    assert(bytes.readBigUInt64LE(cursor) === BigInt(field.length), required);
    cursor += 8;
    assert(bytes.toString('utf8', cursor, cursor + field.length) === field, required);
    cursor += field.length;
  }
  // SnapshotFlags 目前只验过默认值和 kWithoutCodeCache 两种。
  assert(bytes.readUInt32LE(cursor) <= 1, '不支持的 SnapshotFlags');
  const heapSize = bytes.readUInt32LE(cursor + 4);
  assert(heapSize > 0 && cursor + 8 + heapSize < bytes.length, '快照不完整');
  return { library: digest(fs.readFileSync(lib)), sha256: digest(bytes), size: bytes.length, flags };
}

function verify(host) {
  const { dir, lib, blob, json } = assets(host);
  if (!fs.existsSync(dir)) return;
  const meta = JSON.parse(fs.readFileSync(json, 'utf8'));
  assert.deepEqual(manifest(lib, fs.readFileSync(blob)), meta,
    'Node 快照与库、启动参数或校验值不符，请重新生成或运行 startup-snapshot.cjs clear');
}

function stage(host, input, expectedHash) {
  const { dir, lib, blob, json } = assets(host);
  const bytes = fs.readFileSync(input);
  const meta = manifest(lib, bytes);
  assert.equal(meta.sha256, expectedHash, '快照与生成端读回的 SHA-256 不匹配');
  assert.equal(basename(input), 'node-' + meta.library + '.blob', '快照须来自本次打包的 libnode');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(blob, bytes);
  fs.writeFileSync(json, JSON.stringify(meta) + '\n');
  verify(host);
}

function generator(host) {
  const hash = digest(fs.readFileSync(assets(host).lib));
  // 仅供隔离的模拟器构建替换 NodeStartupSnapshot.ets。用相同库、相同 flags，绝不执行 main.js。
  return `import { DEBUG } from '../../../../BuildProfile';
export function prepareNodeSnapshot(argv: string[], moduleName: string, safeMode: boolean,
  resources: string, files: string, port: number): string {
  if (!DEBUG || safeMode || moduleName !== 'phone' ||
    JSON.stringify(argv.slice(0, -1)) !== '${JSON.stringify(flags)}') {
    throw new Error('生成器仅支持匹配的调试手机 HSP');
  }
  argv.pop();
  argv.push('--snapshot-blob=' + files + '/node-${hash}.blob', '--build-snapshot', 'node:generate_default_snapshot');
  return '';
}
export function confirmNodeSnapshot(pending: string): void {}
`;
}

module.exports = { verify, stage, generator };
if (require.main === module) {
  const host = join(__dirname, '../../hostruntime');
  const [action, file, sha256] = process.argv.slice(2);
  if (action === 'generator') process.stdout.write(generator(host));
  else if (action === 'stage' && file && sha256) stage(host, file, sha256);
  else if (action === 'verify') verify(host);
  else if (action === 'clear') {
    const { dir, blob, json } = assets(host);
    for (const f of [blob, json]) fs.rmSync(f, { force: true });
    if (fs.existsSync(dir)) fs.rmdirSync(dir);
  } else throw new Error('用法: startup-snapshot.cjs generator | stage <blob> <sha256> | verify | clear');
}
