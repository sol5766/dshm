import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const webReasoningClient = 'node_modules/@deepseek-ai/dsh-client-ui-model-selection/lib/client.js';

// 账号通道本身支持 Off。只解除选择器对该通道的过滤，选项仍由模型能力列表提供。
const before = 'const OFF_HIDDEN_PROVIDERS=new Set([`deepseek-account`,`deepseek-official`]);';
const after = 'const OFF_HIDDEN_PROVIDERS=new Set([`deepseek-official`]);';

export function webReasoningSource(source) {
  const original = source.split(before).length - 1;
  const patched = source.split(after).length - 1;
  if (original + patched !== 1) throw new Error('Unexpected model picker anchor for OFF_HIDDEN_PROVIDERS');
  return original ? source.replace(before, after) : source;
}

export function patchWebReasoning(stage) {
  const file = join(stage, webReasoningClient);
  const source = readFileSync(file, 'utf8');
  const patched = webReasoningSource(source);
  if (source !== patched) writeFileSync(file, patched, 'utf8');
}
