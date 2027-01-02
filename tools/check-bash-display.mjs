import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { registerHooks } from 'node:module';
import { DSHM_TERMINAL_DISPLAY_MAX_LINES, patchBashDisplay, patchBashTerminalDisplay, patchPersistentBashDisplay } from './lib/bash-display.mjs';

const recipe = JSON.parse(readFileSync(new URL('../hostcore/core-recipe.json', import.meta.url)));
const entry = new URL(`../dist/core/work/dsh-core-${recipe.coreVersion}/node_modules/@deepseek-ai/dsh-tool-bash/lib/index.js`, import.meta.url);
registerHooks({ load(url, context, nextLoad) {
  if (url !== entry.href) return nextLoad(url, context);
  return { format: 'module', shortCircuit: true, source: process.argv[2]
    ? readFileSync(process.argv[2], 'utf8') : patchBashDisplay(readFileSync(entry, 'utf8')) };
} });
const { apply } = await import(entry);
const persistentEntry = new URL('../../dsh-tool-bash-persistent/lib/index.js', entry);
registerHooks({ load(url, context, nextLoad) {
  if (url !== persistentEntry.href) return nextLoad(url, context);
  const source = patchPersistentBashDisplay(readFileSync(persistentEntry, 'utf8'));
  assert.equal(patchPersistentBashDisplay(source), source);
  return { format: 'module', shortCircuit: true, source: source + '\nexport { renderCaptured };' };
} });
const { renderCaptured } = await import(persistentEntry);
for (const count of [200, 201, 300, 600]) {
  const text = Array.from({length: count}, (_, i) => String(i + 1)).join('\n');
  const result = renderCaptured({text, incomplete: false, exitCode: 7}, 16000);
  assert.ok(result.endsWith('[Command finished with exit code 7]'));
  if (count === 200) { assert.ok(result.startsWith(text + '\n')); continue; }
  assert.ok(result.includes(`${count - 200} omitted`));
  assert.ok(!result.split('\n').includes('101'));
  const file = /\[output truncated; full output: (.+)\]/.exec(result)?.[1];
  assert.equal(readFileSync(file, 'utf8'), text);
  rmSync(file); rmdirSync(dirname(file));
}
console.log('PASS persistent Bash: 200/201/300/600 lines, spill contents and exit status');
let tool;
apply({ tools: { register: (definition) => { tool = definition; } },
  systemPrompt: { section() {}, getSectionOrder: () => 0 }, shellEnv: { collect: () => ({}) },
  inject: () => {}, effect: () => {}, get: () => undefined,
  shell: { sandboxMode: undefined, resolve: request => ({ ...request, workdir: process.cwd() }), execute(spec) {
    const p = spawnSync('sh', ['-c', spec.command], { encoding: 'utf8', cwd: spec.workdir });
    if (p.error) throw p.error;
    return { result: () => Promise.resolve({ stdout: { text: p.stdout, truncated: false },
      stderr: { text: p.stderr, truncated: false }, exitCode: p.status, signal: p.signal,
      timedOut: false, aborted: false, timeoutMs: 5000 }) };
  } } }, { enableRunInBackground: false });
for (const count of [3, 200, 201, 300]) {
  const args = { command: `seq 1 ${count}; exit 7`, description: 'Check command output line budget' };
  const value = await tool.execute(args, { signal: new AbortController().signal });
  const content = tool.output.render(args, value);
  const card = tool.presentResult(args, { value, content });
  assert.equal(card.card, 'terminal');
  const lines = Array.from({ length: count }, (_, i) => String(i + 1));
  let expected = (count <= 200 ? lines : [...lines.slice(0, 100),
    `[output preview: ${count} lines; ${count - 200} omitted]`, ...lines.slice(-100)]).join('\n');
  if (count > 200) {
    const file = /\[output truncated; full output: (.+)\]/.exec(content[0].text)?.[1];
    assert.ok(file);
     assert.equal(readFileSync(file, 'utf8'), lines.join('\n') + '\n');
    if (process.argv[3]) copyFileSync(file, join(process.argv[3], `round23-shell-${count}.txt`));
    rmSync(file);
    rmdirSync(dirname(file));
    expected += `\n\n[output truncated; full output: ${file}]`;
  }
  assert.equal(content[0].text, `${expected}\n[exit code: 7]`);
  assert.equal(card.output.trimEnd(), expected);
  console.log(`PASS ${count} lines through bash.execute, output.render and presentResult`);
}

/*
 * 【P2-1 真机形态（2026-12-04 PC 复测）】模型可见文本的截断不能依赖"能把完整输出
 * 另存为文件"：PC 端 tmpdir 不可写时，旧实现走 `catch` 保留全文 ⇒ 300/600 行原样
 * 进入上下文，表现就是"仍不截断"。这里把 TMPDIR 指到不存在目录，强制 spill 失败，
 * 断言仍是头 100 + 省略提示 + 尾 100，并如实说明完整输出不可用。
 */
{
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = join(process.cwd(), 'no-such-dshm-tmpdir');
  try {
    const args = { command: 'seq 1 300; exit 0', description: 'Check fallback when spill is unwritable' };
    const value = await tool.execute(args, { signal: new AbortController().signal });
    const text = tool.output.render(args, value)[0].text;
    const body = text.split('\n[exit code')[0];
    assert.ok(body.includes('output preview: 300 lines; 100 omitted'), 'spill 失败仍须给出省略提示');
    assert.ok(!body.includes('\n150\n151\n152\n'), 'spill 失败不得把全文放回上下文');
    assert.equal(body.split('\n').filter(line => /^\d+$/.test(line)).length, 200);
    assert.ok(text.includes('full output: (unavailable)'), '须如实说明完整输出不可用');
    console.log('PASS spill 不可写时仍按 200 行截断并说明完整输出不可用');
  } finally {
    if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
  }
}

// ── 最终展示链（Web UI 终端卡）：两处 maxLines:Infinity 收敛为统一 200 行预算 ──
// 工具级预算只约束进入会话的文本；聊天工具行（ToolRow）与 Bash 行（bash-sample）
// 的 TerminalBlock 传 Infinity ⇒ 300/600 行展开即全量渲染。收敛后由 TerminalBlock
// 内建头/尾截断 + “其余 {n} 行”展开按钮兜住（前 100 + 提示 + 后 100，可展开全文）。
{
  const fileOf = (pkg, file) => new URL(`../dist/core/work/dsh-core-${recipe.coreVersion}/node_modules/@deepseek-ai/${pkg}/${file}`, import.meta.url);
  // ① 补丁形态：对树里真实的编译产物跑 patchBashTerminalDisplay。树已被
  //    pack-core 打过补丁时 patch 幂等返回原文，两种状态断言一致。
  const treeText = readFileSync(fileOf('dsh-client-ui-tool', 'lib/client.js'), 'utf8');
  const patched = patchBashTerminalDisplay(treeText);
  if (treeText !== patched) {
    // 原始上游：恰好两处全量渲染点（ToolRow 聊天行 + bash-sample 行）。
    assert.equal((treeText.match(/maxLines:Infinity/g) ?? []).length, 2);
  }
  assert.equal((patched.match(/maxLines:Infinity/g) ?? []).length, 0);
  assert.equal((patched.match(new RegExp(`maxLines:${DSHM_TERMINAL_DISPLAY_MAX_LINES}(?!\\d)`, 'g')) ?? []).length, 2);
  assert.ok(patched.includes('/*DSHM_TERMINAL_DISPLAY_MAX_LINES*/'));
  assert.equal(patchBashTerminalDisplay(patched), patched);
  // 漂移防护：渲染点锚点变化必须抛错，而不是静默跳过。
  assert.throws(() => patchBashTerminalDisplay('...terminal.card,maxLines:Infinity,labels,'),
    /Unexpected dsh-client-ui-tool source/);
  // ② 省略提示在：TerminalBlock 的“其余 {n} 行”展开按钮文案键（expandRest）。
  assert.ok(patched.includes('expandRest'));
  // ③ 截断形态实测：从随包 primitives 的编译产物里按大括号配平提取 shipped 的
  //    headTailCap。>200 行 ⇒ 前 100 行 + “其余 N 行”提示 + 后 100 行；
  //    ≤200 行全量；展开（= 完整输出获取途径）后解除封顶。
  const bundle = readFileSync(fileOf('dsh-client-ui-primitives', 'lib/client.js'), 'utf8');
  const at = bundle.indexOf('function headTailCap(');
  assert.ok(at >= 0);
  let end = -1;
  for (let i = bundle.indexOf('{', at), depth = 0; i < bundle.length; i++) {
    if (bundle[i] === '{') depth++;
    else if (bundle[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  assert.ok(end > at);
  const headTailCap = new Function(`return (${bundle.slice(at, end)})`)();
  const cap = headTailCap(600, DSHM_TERMINAL_DISPLAY_MAX_LINES, false);
  assert.deepEqual(
    { hidden: cap.hidden, capped: cap.capped, headLines: cap.headLines, tailLines: cap.tailLines },
    { hidden: 400, capped: true, headLines: 100, tailLines: 100 });
  assert.equal(headTailCap(200, DSHM_TERMINAL_DISPLAY_MAX_LINES, false).capped, false);
  assert.equal(headTailCap(600, DSHM_TERMINAL_DISPLAY_MAX_LINES, true).capped, false);
  console.log(`PASS Web UI terminal cards cap at ${DSHM_TERMINAL_DISPLAY_MAX_LINES} lines: `
    + `600 行渲染为前 ${cap.headLines} 行 + “其余 ${cap.hidden} 行”提示 + 后 ${cap.tailLines} 行（shipped headTailCap 实测）`);
}
