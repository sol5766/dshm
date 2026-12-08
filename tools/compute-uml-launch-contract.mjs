#!/usr/bin/env node
/*
 * 按 runtime/session/launch_contract.cmake 的口径计算候选树（ABI19/v3）的
 * UML_LAUNCH_CONTRACT：对 launch_headers.txt 列出的每个头文件取
 * "名称 sha256\n" 逐行拼接后再整体 sha256。未来 ABI19 worker 构建必须导出
 * 相同值（UmlWorkerLaunchContract / UmlLauncherContract）。
 *
 * 用法：node tools/compute-uml-launch-contract.mjs <runtime-dir>
 *   <runtime-dir> 例：third_party/uml-ohos/src/uml-ohos-main-candidate/runtime
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const runtimeDir = resolve(process.argv[2] ?? 'third_party/uml-ohos/src/uml-ohos-main/runtime');
const sessionDir = join(runtimeDir, 'session');
const headers = readFileSync(join(sessionDir, 'launch_headers.txt'), 'utf8')
  .split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
let contract = '';
for (const header of headers) {
  const digest = createHash('sha256').update(readFileSync(join(sessionDir, header))).digest('hex');
  contract += `${header} ${digest}\n`;
}
console.log(`headers (${headers.length}):`);
for (const header of headers) {
  console.log(`  ${header} ${createHash('sha256').update(readFileSync(join(sessionDir, header))).digest('hex')}`);
}
console.log(`UML_LAUNCH_CONTRACT=${createHash('sha256').update(contract).digest('hex')}`);
