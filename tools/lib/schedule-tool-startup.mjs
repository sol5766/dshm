import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

/*
 * 指纹随 0.2.3-alpha.3 复核（2026-11-30）：
 * - schedule 上游把 systemPrompt.section 改为 defineTool 的 guidance 选项（经 options 展开透传，
 *   本补丁的 dshmDefineScheduleTool 包装不丢 guidance）；4 处 ctx.tools.register(defineTool({ 锚点不变。
 * - dsh-tools 上游重构（候选/包含系统），shared chunk 换名 shared-B6s8-yfD.js。
 * - valueSchemaSpecToJsonSchema 的四份输出投影与 a2 **逐字节一致** ⇒ projectionsHash 不变。
 */
const scheduleHash = '5ca838adcbc959c596243027c95f0ed20bbacb7e3b69c0f7d51f4dc5350c9d57';
const toolsHashes = {
  'package.json': 'a85cdadfd02b259c2dbd5e8a4bd65cbafa959fa4fed5ea89ff73201adeaee3e8',
  'lib/index.js': 'e380e48e4c7bf1a73a969b683dc37050f73522810b1a937bdf00c3bc1f2f1925',
  'lib/shared-B6s8-yfD.js': '8aa197403002f68cae241195afcc70f189ce49aca51a2bd58f4620f5a237643d',
};
const projectionsHash = '1dacb3433a94e8d6942feb2a15137337588b6aac1e0b505248ac08a66c633479';
const names = ['create', 'list', 'view', 'edit'];
const originalCall = 'ctx.tools.register(defineTool({';
const patchedCall = 'ctx.tools.register(dshmDefineScheduleTool({';
const marker = '\n// DSHM: precompiled built-in Schedule output schemas.\n';
const hash = data => createHash('sha256').update(data).digest('hex');

export function originalScheduleSource(source) {
  const at = source.indexOf(marker);
  const raw = at === -1 ? source : source.slice(0, at).replaceAll(patchedCall, originalCall);
  if (hash(raw) !== scheduleHash) throw new Error('Unexpected built-in Schedule tool source');
  return raw;
}

export function scheduleOutputSource(source, compile) {
  const raw = originalScheduleSource(source);
  // This exact, fingerprinted declaration block contains only the four author
  // schemas and their static data. Dynamic caller descriptions stay in apply().
  const start = raw.indexOf('const SESSION_CREATE_SCHEMA');
  const end = raw.indexOf('const MANAGEMENT_AUTHORIZATION');
  const constants = names.map(name => name.toUpperCase() + '_OUTPUT_SCHEMA');
  const inputs = runInNewContext(raw.slice(start, end) + '\n[' + constants.join(', ') + ']');
  const compiled = Array.from(inputs, input => compile(input));
  if (hash(JSON.stringify(compiled)) !== projectionsHash) throw new Error('Unexpected Schedule output projections');
  const cases = names.map((name, index) => {
    const json = JSON.stringify(compiled[index]);
    return '    case "schedule_' + name + '": return JSON.parse(' + JSON.stringify(json) + ');';
  });
  const wrapper = [
    'function dshmDefineScheduleTool(options) {',
    '  if (process.env.DSHM_SCHEDULE_OUTPUT_PRECOMPILED !== "1") return defineTool(options);',
    '  const tool = defineTool({ ...options, output: { ...options.output, schema: { type: "json" } } });',
    '  tool.output.schema = dshmScheduleOutput(options.name);',
    '  return tool;',
    '}',
  ].join('\n');
  const previous = raw.replaceAll(originalCall, patchedCall) + marker + [
    wrapper,
    'function dshmScheduleOutput(name) {',
    '  switch (name) {',
    ...cases,
    '    default: throw new Error("Unexpected built-in Schedule tool");',
    '  }',
    '}',
    '',
  ].join('\n');
  const timed = wrapper.replace('  const tool = defineTool', '  const endDefine = globalThis.__dshmSchedulePhase?.("defineWrapper", options.name);\n  const tool = defineTool')
    .replace('  tool.output.schema = dshmScheduleOutput(options.name);', [
      '  endDefine?.();',
      '  const endCopy = globalThis.__dshmSchedulePhase?.("copyOutput", options.name);',
      '  tool.output.schema = dshmScheduleOutput(options.name);',
      '  endCopy?.();',
    ].join('\n'));
  const next = previous.replace(wrapper, timed);
  if (source !== raw && source !== previous && source !== next) throw new Error('Modified generated Schedule output projections');
  return previous;
}

export async function useScheduleOutputPrecompile(stage) {
  const target = resolve(stage, 'node_modules/@deepseek-ai/dsh-tool-schedule/lib/index.js');
  const source = readFileSync(target, 'utf8');
  originalScheduleSource(source);
  const tools = createRequire(target).resolve('@deepseek-ai/dsh-tools');
  const root = dirname(dirname(tools));
  for (const [file, expected] of Object.entries(toolsHashes)) {
    const bytes = readFileSync(join(root, file), 'utf8');
    if (hash(bytes) !== expected) throw new Error('Unexpected dsh-tools compiler: ' + file);
  }
  if (tools !== join(root, 'lib', 'index.js')) throw new Error('Unexpected dsh-tools entry');
  const { valueSchemaSpecToJsonSchema } = await import(pathToFileURL(tools).href);
  const next = scheduleOutputSource(source, valueSchemaSpecToJsonSchema);
  if (next === source) return;
  const temporary = target + '.dshm-' + process.pid + '.tmp';
  writeFileSync(temporary, next);
  renameSync(temporary, target);
}
