// 逐一变异布局夹具里的模型逻辑副本，必须由目标断言检出，编译错误不算通过。
import { spawnSync } from 'node:child_process';

const gate = 'tools/check-layout-fixtures.mjs';
for (const [variant, assertion] of [
  ['', ''],
  ['key', 'deriveKeyRef：普通 id'],
  ['url', '端点：缺协议不合法'],
  ['empty', '模型检查：空目录拒绝'],
  ['index', '路径：模型目录整值写']
]) {
  const args = variant ? [gate, '--piai-mutation=' + variant] : [gate];
  const { status, error, stdout, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8' });
  if (error) throw error;
  const output = stdout + stderr;
  const ok = variant ? status === 1 && output.includes('✗ ' + assertion) :
    status === 0 && /断言 [1-9]\d* 条，失败 0 条/.test(output);
  console.log(ok ? 'PASS' : 'FAIL', variant || 'baseline', assertion);
  if (!ok) {
    console.error(output.slice(-1200));
    process.exit(1);
  }
}
