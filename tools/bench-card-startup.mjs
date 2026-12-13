// 从待测 checkout 根目录执行 node --jitless tools/bench-card-startup.mjs。
// 单独测 Host 注册和事件循环响应，不将它当作设备首屏总耗时。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const main = fs.readFileSync('hostcore/app/main.js', 'utf8');
const start = main.indexOf('function registerCardState(ctx) {');
const end = main.indexOf('\n/**', start);
assert.ok(start >= 0 && end > start);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dshm-usage-'));
try {
  const usage = path.join(home, 'card-usage.jsonl');
  const now = Date.now();
  const lines = Array.from({ length: 20000 }, (_, i) => JSON.stringify({ t: now - 20000 + i, in: i, out: 2 }));
  fs.writeFileSync(usage, lines.join('\n') + '\n');
  let writes = 0;
  const io = { ...fs, writeFileSync(file, ...args) {
    if (file === usage + '.tmp') writes++;
    fs.writeFileSync(file, ...args);
  } };
  // 同一脚本也可在同步恢复的旧版上运行。只替换定时器，避免真正查询余额、回填或常驻。
  const code = main.slice(start, end).replace('void restoreUsage();', 'const restored = restoreUsage();')
    .replace('return { stateFile, usageFile };',
      'return { done: typeof restored === "undefined" ? undefined : restored, usageSummary };');
  const stubTimer = () => ({});
  const register = vm.compileFunction(code + '\nreturn registerCardState;', [
    'path', 'fs', 'HOME_DIR', 'SANDBOX_HOME', 'setTimeout', 'setInterval', 'stage', 'diag',
  ])(path, io, home, home, stubTimer, stubTimer, () => {}, () => {});
  let listenerMs;
  const t = performance.now();
  const next = new Promise(resolve => setImmediate(() => resolve(performance.now() - t)));
  const state = register({ on() { listenerMs = performance.now() - t; } });
  await state.done;
  const restoredMs = performance.now() - t;
  const nextMs = await next;
  assert.ok(Number.isFinite(listenerMs));
  assert.equal(state.usageSummary().last5h, 20000 * (19999 / 2 + 2));
  assert.equal(fs.readFileSync(usage, 'utf8'), lines.join('\n') + '\n');
  console.log(JSON.stringify({ rows: lines.length, listenerMs, nextMs, restoredMs, writes }));
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
