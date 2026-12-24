#!/usr/bin/env node
/*
 * beta 构建入口静态契约。
 *
 * 【2026-12-13 M3 改口径】beta 不再 spawnSync('devecocli')（那要求 PATH 里有
 * devecocli + node）。入口改由 lib/deveco-exec 的 runTool 起进程，解析交给
 * lib/deveco-components 的 buildCommand；本门禁改为断言**新形态**，
 * 并保留一条负向判据：不许回到 `run(command, args)` 的 PATH 依赖写法。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync('tools/build-beta.mjs', 'utf8');
/** 判"调用形态"前先去掉注释：注释里解释「不再 spawnSync('devecocli')」不该判红。 */
const codeOnly = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
function check(s) {
  /* 入口解析：devecocli 参数原样保留，且失败时回落到 hvigorw 的工程级 assembleApp。 */
  assert.ok(s.includes("['build', '--product', 'default', '--build-mode', 'debug']"));
  assert.ok(s.includes("if (buildCommand('devecocli', cliArgs) !== null)"));
  assert.ok(s.includes("if (buildCommand('hvigor', hvigorArgs) !== null)"));
  assert.ok(s.includes('const entry = resolveBuildCommand();'));
  assert.ok(s.includes('runTool(entry.tool, entry.args, {'));
  /* 负控制：PATH 上的裸 devecocli 调用不许回来。 */
  assert.ok(!/(?:run|spawnSync)\(\s*(['"`])devecocli\1/.test(codeOnly(s)));
  assert.ok(s.includes('prepareBuildCache({') && s.includes('forceClean: FORCE_CLEAN, skipClean: SKIP_CLEAN'));
  assert.ok(!/run\(process\.execPath,\s*\[\s*hvigorw/.test(s));
  assert.ok(s.includes('} finally {\n  restoreAll();'));
  assert.ok(s.includes('readFileSync(path).equals(bytes)'));
  assert.ok(s.includes('refuse') || s.includes('拒绝覆盖'));
  assert.ok(s.includes('verifyBetaProfileAcls();'));
  assert.ok(s.includes("'phone-default-signed.hap'") || s.includes('phone-default-signed.hap'));
}
check(source);
if (process.argv.includes('--self-test')) {
  const arms = [
    ['  restoreAll();\n  restoreCoreArchiveOverride();', '  BROKEN;\n  restoreCoreArchiveOverride();'],
    ['readFileSync(path).equals(bytes)', 'BROKEN'],
    ['runTool(entry.tool, entry.args, {', 'BROKEN'],
    ['verifyBetaProfileAcls();', 'BROKEN'],
  ];
  for (const [anchor, broken] of arms) {
    assert.ok(source.includes(anchor), `自检锚点未命中：${anchor}`);
    assert.throws(() => check(source.replace(anchor, broken)));
  }
}
console.log('Beta入口静态契约 PASS（统一解析 + runTool · 4个负控制 · 未执行构建）');
