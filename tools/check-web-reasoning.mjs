/** 直接执行打包树里模型选择器的等级选项逻辑，不修改暂存文件。 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { webReasoningClient, webReasoningSource } from './lib/web-reasoning.mjs';

function stagedClient() {
  const work = fileURLToPath(new URL('../dist/core/work', import.meta.url));
  const stages = readdirSync(work).filter(name => name.startsWith('dsh-core-'));
  assert.equal(stages.length, 1, 'Pass the path to dsh-client-ui-model-selection/lib/client.js');
  return join(work, stages[0], webReasoningClient);
}

const source = webReasoningSource(readFileSync(process.argv[2] ?? stagedClient(), 'utf8'));
new Script(source);
assert.equal(webReasoningSource(source), source);
assert.throws(() => webReasoningSource(source.replace('const OFF_HIDDEN_PROVIDERS=', 'const UNKNOWN=')), /anchor/);
assert.throws(() => webReasoningSource(source + source), /anchor/);
const providers = source.match(/const OFF_HIDDEN_PROVIDERS=new Set\(\[[^\]]*\]\);/)?.[0];
const picker = source.match(/const hidesOff=.*?const effortChoices=.*?;const\{pending\}=state;/)?.[0];
assert.ok(providers && picker, 'Missing model picker reasoning fragment');
const script = new Script(providers + picker + 'effortChoices');
function choices(provider, ids, defaultEffort = 'high') {
  const levels = script.runInNewContext({
    currentChoice: { selection: { provider } }, state: { pending: null },
    react: { useMemo: fn => fn() }, t: s => s,
    reasoning: { efforts: ids.map(id => ({ id, name: id })), defaultEffort },
  });
  return Array.from(levels, entry => entry.effort);
}
const all = ['off', 'low', 'high', 'max'];
assert.deepEqual(choices('deepseek-account', all), all);
assert.deepEqual(choices('deepseek-account', ['high']), ['high']);
assert.deepEqual(choices('deepseek-official', all), all.slice(1));
assert.deepEqual(choices('deepseek-official', all, 'off'), all);
assert.deepEqual(choices('custom', all), all);
console.log('OK  DeepSeek 账号显示模型支持的 Off，保留其它通道的原有选项');
