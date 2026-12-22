#!/usr/bin/env node
/** 邀测 #93/#94/#97 门禁：插件状态单一真源 + 默认不延迟。 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { pluginState } = require('../hostcore/app/dshm-plugin-state.js');
const problems = [];

const main = readFileSync(join(ROOT, 'hostcore/app/main.js'), 'utf8');
const extras = readFileSync(join(ROOT, 'hostcore/plugins/dshm-boot-extras/lib/index.js'), 'utf8');
if (!/process\.env\.DSHM_DEFER_BUNDLES === '1'/.test(main)) {
  problems.push('main.js 默认仍在延迟用户 bundle');
}
if (/process\.env\.DSHM_DEFER_BUNDLES !== '0'/.test(main)) {
  problems.push('main.js 出现旧默认值 !== 0');
}
if (!/conf\.autoDeferUserBundles === true/.test(extras)) {
  problems.push('dshm-boot-extras 默认仍在 autoDefer');
}

/* 【2026-11-30】profile 是延迟机制的第三处开关：代码默认关了也会被 profile 里的
 * autoDeferUserBundles: true 重新打开（真机复现过）。这里把 profile 也锁进"不延迟"。
 * 只测真正的配置行（去掉 # 注释行），历史注释里的字段名不参与判定。 */
const patchYml = readFileSync(join(ROOT, 'hostcore/profile/ondevice/cordis.patch.yml'), 'utf8');
const patchConfigLines = patchYml.split('\n').filter((line) => !line.trimStart().startsWith('#')).join('\n');
if (/autoDeferUserBundles:\s*true/.test(patchConfigLines)) {
  problems.push('cordis.patch.yml 仍把 autoDeferUserBundles 打开（profile 层重新启用了延迟）');
}
if (!/autoDeferUserBundles:\s*false/.test(patchConfigLines)) {
  problems.push('cordis.patch.yml 缺少 autoDeferUserBundles: false 的显式声明');
}

/* 纯函数用例：状态与挂载分开，且不一致要给 reason */
const cases = [
  [{ id: 'a', declared: true, enabled: true, mounted: true }, true, ''],
  [{ id: 'b', declared: true, enabled: true, mounted: false }, false, 'enabled-but-not-mounted'],
  [{ id: 'c', declared: true, enabled: false, mounted: false }, true, ''],
  [{ id: 'd', declared: false, enabled: false, mounted: false }, false, 'not-installed'],
];
for (const [input, consistent, reason] of cases) {
  const got = pluginState(input);
  if (got.consistent !== consistent || got.reason !== reason) {
    problems.push(`pluginState(${input.id}) 期望 consistent=${consistent}/reason=${reason}，得到 ${got.consistent}/${got.reason}`);
  }
}
if (!/registerPluginStateEndpoint/.test(main) || !/'\/dshm-plugins\/state'/.test(main)) {
  problems.push('main.js 未注册 /dshm-plugins/state 单一真源端点');
}
/* 跨角色交接文档（JD/…）不随本工作树分发；按 AGENTS.md §8，实质结论记录在
 * `.workbuddy/memory/YYYY-MM-DD.md`。这里钉这份在树内的日期记录，而不是缺席的 JD 产物。 */
const decisionDoc = join(ROOT, '.workbuddy/memory/2026-11-30.md');
if (!existsSync(decisionDoc)) {
  problems.push('邀测 #93/#94/#97 修复结论记录缺失（.workbuddy/memory/2026-11-30.md）');
}

console.log('# 插件状态门禁（邀测 #93/#94/#97）');
if (problems.length === 0) {
  console.log('PASS 默认不延迟用户插件；状态/挂载分开且不一致可诊断。');
  process.exit(0);
}
for (const p of problems) console.error('  FAIL  ' + p);
process.exit(1);
