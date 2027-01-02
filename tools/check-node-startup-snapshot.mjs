// Node 24，临时 HSP 目录 + 实际 ArkTS 函数（只替换 CoreFileKit 和日志）。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import snapshot from './node-runtime/startup-snapshot.cjs';

const root = fs.mkdtempSync(join(tmpdir(), 'node-startup-'));
const resources = join(root, 'src/main/resources/resfile');
const dir = join(resources, 'node-startup');
const runtime = fs.readFileSync('hostruntime/src/main/ets/runtime/NodeStartupSnapshot.ets', 'utf8');
const code = stripTypeScriptTypes(runtime.replace(/^import .*;$/gm, '').replace(/^export /gm, ''));
const { prepare, confirm } = Function('fs', 'hilog', code +
  '\nreturn {prepare:prepareNodeSnapshot, confirm:confirmNodeSnapshot};')({
  ...fs, accessSync: fs.existsSync, readTextSync: p => fs.readFileSync(p, 'utf8')
}, { info() {}, warn() {} });
// 直接取运行时的参数构造器，避免构建工具和测试同时写死一套过期的 V8 参数。
const contract = fs.readFileSync('hostruntime/src/main/ets/runtime/RuntimePort.ets', 'utf8');
const argvSource = contract.slice(contract.indexOf('export const HOST_MAX_OLD_SPACE_MB:'),
  contract.indexOf('\n}', contract.indexOf('export function buildHostArgv(')) + 2);
const buildArgv = Function(stripTypeScriptTypes(argvSource.replace(/^export /gm, '')) +
  '\nreturn buildHostArgv;')();
const flags = buildArgv('/app/main.js', true).slice(0, -1);
const attempt = (mod = 'phone', safe = false, args = flags, port = 3120) => {
  const argv = [...args, '/app/main.js'];
  const pending = prepare(argv, mod, safe, resources, root, port);
  assert.deepEqual(argv, pending ? [...args, '--snapshot-blob=' + join(dir, 'phone.blob'), '/app/main.js']
    : [...args, '/app/main.js']);
  return pending;
};
try {
  snapshot.verify(root);
  assert.equal(attempt(), '');
  const lib = join(root, 'libs/arm64-v8a/libnode.so.147');
  fs.mkdirSync(join(root, 'libs/arm64-v8a'), { recursive: true });
  fs.writeFileSync(lib, 'test-library');
  const hash = createHash('sha256').update('test-library').digest('hex');
  const input = join(root, 'node-' + hash + '.blob');
  const generator = snapshot.generator(root);
  assert(generator.includes(basename(input)) && generator.includes('node:generate_default_snapshot'));
  // 仅构造格式测试数据，绝不将伪快照交给 V8。
  const bytes = Buffer.alloc(2048);
  bytes.writeUInt32LE(0x0143da19);
  let offset = 5;
  for (const s of ['26.13.0', 'arm64', 'openharmony']) {
    bytes.writeBigUInt64LE(BigInt(s.length), offset);
    offset += 8;
    offset += bytes.write(s, offset);
  }
  bytes.writeUInt32LE(1024, offset + 4);
  bytes.writeUInt32LE(2, offset);
  fs.writeFileSync(input, bytes);
  assert.throws(() => snapshot.stage(root, input), /SnapshotFlags/);
  bytes.writeUInt32LE(0, offset);
  const sha = createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(input, bytes.subarray(0, 65));
  assert.throws(() => snapshot.stage(root, input), /不完整/);
  const wrong = join(root, 'node-wrong.blob');
  fs.writeFileSync(wrong, bytes);
  assert.throws(() => snapshot.stage(root, wrong, sha), /libnode/);
  bytes[28] = 0;
  fs.writeFileSync(input, bytes);
  assert.throws(() => snapshot.stage(root, input), /arm64/);
  fs.copyFileSync(wrong, input);
  assert.throws(() => snapshot.stage(root, input, '0'.repeat(64)), /SHA-256/);
  snapshot.stage(root, input, sha);
  snapshot.verify(root);
  assert.equal(attempt('tablet'), '');
  assert.equal(attempt('entry'), '');
  assert.equal(attempt('phone', true), '');
  assert.equal(attempt('phone', false, buildArgv('/app/main.js', false).slice(0, -1)), '');
  assert.equal(attempt('phone', false, [...flags, '--trace-warnings']), '');
  const first = attempt();
  assert(first && fs.existsSync(first));
  assert.equal(attempt(), '');
  const other = attempt('phone', false, flags, 3121);
  assert(other && other !== first);
  confirm(other);
  confirm(first);
  assert.equal(attempt(), first);
  confirm(first);
  fs.appendFileSync(lib, 'changed');
  assert.throws(() => snapshot.verify(root), /快照与库/);
  fs.writeFileSync(lib, 'test-library');
  const blob = join(dir, 'phone.blob');
  const changed = Buffer.from(fs.readFileSync(blob));
  changed[changed.length - 1] ^= 1;
  fs.writeFileSync(blob, changed);
  assert.throws(() => snapshot.verify(root), /快照与库/);
  fs.writeFileSync(blob, bytes);
  assert.throws(() => snapshot.verify(root), /arm64/);
  fs.truncateSync(blob, 1);
  assert.equal(attempt(), '');
  fs.writeFileSync(join(dir, 'phone.json'), '{');
  assert.equal(attempt(), '');
  assert.throws(() => snapshot.verify(root));
  console.log('Node 启动快照校验、参数隔离、崩溃回退和确认重用通过');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
