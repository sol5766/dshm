import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { patchStandardRunCode } from './lib/standard-run-code.mjs';

const read = url => readFileSync(url, 'utf8');
const root = new URL('../', import.meta.url);
const recipe = JSON.parse(read(new URL('hostcore/core-recipe.json', root)));
const core = new URL(`dist/core/work/dsh-core-${recipe.coreVersion}/`, root);
const require = createRequire(new URL('package.json', core));
const scopePackages = new URL('node_modules/@deepseek-ai/', core);
const load = name => import(new URL(`${name}/lib/index.js`, scopePackages));
const registry = read(new URL('dsh-agent-preset-registry/lib/index.js', scopePackages));
assert.ok(patchStandardRunCode(registry) === registry, 'staged registry missing standard run_code patch');
assert.ok(read(new URL('dshm-standard-run-code/lib/index.js', scopePackages)) ===
  read(new URL('hostcore/plugins/dshm-standard-run-code/lib/index.js', root)), 'staged run_code differs from source');

const { Context } = await load('cordis');
const { default: Tools, defineTool } = await load('dsh-tools');
const { createScope } = await load('dsh-scope');
const native = await load('dsh-tool-registry-native');
const presetModule = await load('dsh-agent-preset-registry');
const yaml = require('yaml');
const webRows = yaml.parse(read(new URL('dsh-web-app/cordis.patch.yml', scopePackages)), { logLevel: 'silent' });
const defaultId = webRows.find(row => row.id === 'agent-preset-registry').config.default;
for (const id of ['standard', 'ptc']) {
  const preset = read(new URL(`dsh-web-app/presets/${id}.patch.yml`, scopePackages));
  assert.equal(preset.includes('@deepseek-ai/dsh-tool-registry-ptc'), id === 'ptc');
}
const config = { default: defaultId, selectedDefault: { get: () => undefined } };
const ctx = new Context();
ctx.reflect.provide('systemPrompt', { tools() {} });
await ctx.plugin(Tools);
await ctx.plugin(native);
const readTool = defineTool({ name: 'read', description: 'Fixture', parameters: {},
  output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] }, execute: () => 'ok' });
ctx.tools.register(readTool);
const presets = new presetModule.AgentPresetRegistry(ctx, config);
await presets.register({ id: 'standard', plugins: [] });
const { key } = await presets.acquireScope();
for (const id of [undefined, 'standard']) {
  assert.equal(presets.requested(id), 'standard');
  assert.equal((await presets.acquireScope(id)).key, key);
  const entry = ctx.tools.get('run_code', key);
  assert.deepEqual(ctx.tools.getAll(key), [readTool, entry]);
  assert.equal(ctx.tools.get('read', key), readTool);
  assert.equal(await entry.execute({ code: 'inspect(6 * 7)' }, {}), 42);
  assert.equal(await entry.execute({ code: 'return -(2 + 3) / 2;' }, {}), -2.5);
  assert.equal(await entry.execute({ code: 'return "ok"' }, {}), 'ok');
  for (const code of ['return "ok"; 1', 'return "a" + "b"', 'return `ok`', 'return "\\q"']) {
    await assert.rejects(async () => entry.execute({ code }, {}));
  }
  for (const code of ['process.cwd()', 'tools.read()', 'while(true){}', '1;2', '1/0', '-'.repeat(34)+'1', '1'.repeat(1025)]) {
    await assert.rejects(async () => entry.execute({ code }, {}));
  }
}
ctx.tools.guard(exec => exec.name === 'read' ? 'fixture permission denied' : undefined);
const batch = await ctx.tools.execute({ agent: key, signal: new AbortController().signal, calls: [
  { id: '1', name: 'read', arguments: '{}' },
  { id: '2', name: 'run_code', arguments: '{"code":"inspect(6 * 7)"}' }
] });
assert.match(batch.results[0].result.error.message, /fixture permission denied/);
assert.deepEqual(batch.results[1].result.content, [{ type: 'text', text: '42' }]);
const decisions = ['rejected', 'allowed-once'];
ctx.reflect.provide('approval', { request: ({ toolName }) => {
  assert.equal(toolName, 'run_code');
  return decisions.shift();
} });
ctx.on('tools/pre-execute', () => ({ kind: 'ask' }));
const call = id => ctx.tools.execute({ agent: key, signal: new AbortController().signal,
  calls: [{ id, name: 'run_code', arguments: JSON.stringify({ code: 'return "ok"' }) }] });
const refused = await call('3');
assert.match(refused.results[0].result.error.message, /user rejected/);
assert.deepEqual((await call('4')).results[0].result.content, [{ type: 'text', text: 'ok' }]);
assert.equal(decisions.length, 0);
const child = createScope(ctx, {}, { parent: key });
await child.ctx.plugin({ inject: ['tools'], apply(ctx) { ctx.tools.restrict({ deny: ['read'] }); } });
const childKey = (await load('dsh-scope')).scopeOf(child.ctx);
assert.deepEqual(ctx.tools.getAll(childKey).map(tool => tool.name), ['run_code']);
assert.equal(ctx.tools.get('read', childKey), undefined);
const { carryForeignTopLevelEntries } = require(new URL('hostcore/app/dshm-user-rows.js', root).pathname);
const previous = '- id: preset-standard\n  config:\n    id: standard\n    plugins: []\n- id: agent-preset-registry\n  config:\n    default: ptc';
assert.equal(carryForeignTopLevelEntries(read(new URL('hostcore/profile/ondevice/cordis.patch.yml', root)), previous), previous);
console.log('PASS default/standard return "ok", approval allow/deny, arithmetic, scope and explicit PTC configuration');
