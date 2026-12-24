#!/usr/bin/env node
/**
 * 门禁：设置页写入的自定义模型/中转站配置跨重启不丢（2026-12-25）。
 *
 * 根因：ConfigEditor 首次写 llm-pi-ai 时用 YAML document.add 追加到文件末尾，
 * 新行会落在 dshm-user-rows 托管块 BEGIN/END 注释之间；旧 carryForeignTopLevelEntries
 * 直接掐掉整个标记区间，导致「设置 → 模型」配好的中转站 API 重启即消失。
 *
 * 判据：
 *   1. 新行追加在托管块标记内（真实复现）；
 *   2. 下次启动 composeUserRows(prevPatchText) 后该行被迁出并保留；
 *   3. 多轮重启幂等，不重复；
 *   4. 托管行（用户插件行）从账本删除后不会因为位于托管块内被误捞回来；
 *   5. 托管块 id 账本落盘。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
const userRows = require(join(ROOT, 'hostcore/app/dshm-user-rows.js'));

let failed = 0;
function check(label, ok, detail) {
  if (ok) console.log(`PASS  ${label}`);
  else { failed += 1; console.log(`FAIL  ${label}${detail === undefined ? '' : ' :: ' + String(detail).slice(0, 300)}`); }
}
const SEED = '# test seed\n- id: seed-base\n  disabled: false\n';
const CUSTOM = [
  '- id: llm-pi-ai',
  '  name: "@deepseek-ai/dsh-llm-pi-ai"',
  '  config:',
  '    providers:',
  '      my-relay:',
  '        displayName: My Relay',
  '        apiKeyEnv: MY_RELAY_API_KEY',
  '        api: openai-completions',
  '        baseURL: https://relay.example/v1',
  '        models:',
  '          - id: relay-model',
  '            name: Relay Model',
  '',
].join('\n');

function appendInsideManagedBlock(patchText, rowText) {
  const end = patchText.lastIndexOf(userRows.USER_ROWS_END);
  if (end < 0) throw new Error('managed END marker missing');
  return patchText.slice(0, end) + rowText + patchText.slice(end);
}
function boot(profileDir, prevPatchText) {
  writeFileSync(join(profileDir, 'cordis.patch.yml'), SEED);
  userRows.composeUserRows(profileDir, { prevPatchText, log: () => {}, diag: () => {}, profile: 'ondevice' });
  return readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8');
}

const dir = mkdtempSync(join(tmpdir(), 'dshm-model-persist-'));
try {
  mkdirSync(join(dir, 'node_modules', 'my-plugin'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'my-plugin', 'package.json'), JSON.stringify({ name: 'my-plugin', main: 'index.js' }));
  writeFileSync(join(dir, 'node_modules', 'my-plugin', 'index.js'), 'module.exports = {}\n');
  writeFileSync(join(dir, '.dshm-plugin-rows.yml'), '- id: my-plugin\n  disabled: false\n');

  let patch = boot(dir, '');
  check('首次合成存在托管块与用户插件行',
    patch.includes(userRows.USER_ROWS_BEGIN) && patch.includes(userRows.USER_ROWS_END) && patch.includes('- id: my-plugin'));

  // 模拟 ConfigEditor 首次新增 llm-pi-ai：该行真实落在 BEGIN/END 之间
  patch = appendInsideManagedBlock(patch, CUSTOM);
  const b = patch.indexOf(userRows.USER_ROWS_BEGIN);
  const e = patch.indexOf(userRows.USER_ROWS_END);
  const k = patch.indexOf('- id: llm-pi-ai');
  check('复现：设置行位于托管块标记内', b >= 0 && e > b && k > b && k < e);

  // 第 2 次启动：必须把设置行迁出托管块并保留，同时用户行正常
  patch = boot(dir, patch);
  const b2 = patch.indexOf(userRows.USER_ROWS_BEGIN);
  const e2 = patch.indexOf(userRows.USER_ROWS_END);
  const k2 = patch.indexOf('- id: llm-pi-ai');
  check('重启后设置行仍在 patch', k2 >= 0);
  check('设置行已迁到托管块之外', k2 >= 0 && k2 < b2);
  check('中转站 baseURL / apiKeyEnv / model 完整保留',
    patch.includes('https://relay.example/v1') && patch.includes('MY_RELAY_API_KEY') && patch.includes('relay-model'));
  check('托管用户行保留且不重复',
    (patch.match(/^-\s*id:\s*my-plugin$/gm) || []).length === 1);

  // 第 3、4 次重启保持幂等（模拟再次启动，以及设置页再次写行到末尾）
  let stable = patch;
  for (let i = 0; i < 2; i += 1) {
    stable = appendInsideManagedBlock(stable, '- id: llm-pi-ai\n  name: "@deepseek-ai/dsh-llm-pi-ai"\n  config:\n    providers:\n      my-relay:\n        displayName: My Relay\n        apiKeyEnv: MY_RELAY_API_KEY\n        api: openai-completions\n        baseURL: https://relay.example/v1\n        models:\n          - id: relay-model\n            name: Relay Model\n');
    stable = boot(dir, stable);
    check(`第 ${i + 3} 轮重启后配置仍唯一且保留`,
      (stable.match(/^-\s*id:\s*llm-pi-ai$/gm) || []).length === 1
      && stable.includes('https://relay.example/v1')
      && (stable.match(/^-\s*id:\s*my-plugin$/gm) || []).length === 1);
  }

  check('托管块 id 账本已落盘',
    (() => { try { const j = JSON.parse(readFileSync(join(dir, '.dshm-managed-block-ids.json'), 'utf8')); return Array.isArray(j.ids) && j.ids.includes('my-plugin'); } catch { return false; } })());

  // 用户删除插件行 → 托管块旧行不能因夹在标记内被 carry 误捞回来
  writeFileSync(join(dir, '.dshm-plugin-rows.yml'), '# empty\n');
  const afterRemove = boot(dir, stable);
  check('移除用户插件行后不会复活', !afterRemove.includes('- id: my-plugin'));
  check('移除用户插件行后模型配置仍保留', afterRemove.includes('- id: llm-pi-ai') && afterRemove.includes('https://relay.example/v1'));
} finally {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
}

if (failed > 0) {
  console.log(`FAILED: ${failed} 项`);
  process.exit(1);
}
console.log('OK：第三方模型/中转站配置跨重启持久化（含托管块内追加场景）通过');
