import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createZodFactory, isBundledZodBenchmarks, verifyZodFactories } from './lib/zod-factories-startup.mjs';

const { values } = parseArgs({ options: { stage: { type: 'string' }, 'self-test': { type: 'boolean' } } });
assert(values.stage, 'Use --stage with a packed core working tree');
const stage = resolve(values.stage);
const copies = verifyZodFactories(stage);
const nestedRoot = owner => join(stage, 'node_modules/@deepseek-ai', owner, 'node_modules/zod');
const topLevel = join(stage, 'node_modules/zod');
const owners = ['dsh-cua', 'dsh-goal'];
/*
 * 0.2.3-alpha.3 起上游把 zod 去重成顶层单份：两个宿主包解析到**同一个** zod 实例，
 * 「每副本隔离」断言退化为「同一实例」断言；alpha.2 的嵌套多副本布局仍走原断言。
 */
const roots = owners.map(owner => existsSync(join(nestedRoot(owner), 'package.json')) ? nestedRoot(owner) : topLevel);
const deduped = roots.every(root => root === topLevel);
const load = (root, file) => import(pathToFileURL(join(root, file)));
const [primary, secondary] = await Promise.all(roots.map(root => load(root, 'index.js')));
const a = primary.z;
const b = secondary.z;

const identity = (left, right) => deduped ? assert.equal(left, right) : assert.notEqual(left, right);
identity(a.ZodString, b.ZodString);
identity(a.core.$ZodString, b.core.$ZodString);
identity(a.core.$ZodString.prototype, b.core.$ZodString.prototype);
identity(a.core.compile, b.core.compile);
identity(a.core.parse, b.core.parse);
identity(a.core.$ZodError, b.core.$ZodError);
identity(a.core.regexes.email, b.core.regexes.email);
assert.equal(a.globalRegistry, b.globalRegistry);
assert.equal(a.config(), b.config());

const schema = a.object({
  tag: a.literal('task'),
  title: a.string().min(3),
  count: a.number().int().positive(),
  items: a.array(a.union([a.string(), a.null()])),
});
const valid = { tag: 'task', title: 'host', count: 3, items: [null, 'text'] };
const invalid = { tag: 'other', title: 'x', count: -1, items: [false] };
assert.deepEqual(schema.parse(valid), valid);
const failed = await schema.safeParseAsync(invalid);
assert(failed.error instanceof a.ZodError);
assert.deepEqual(failed.error.issues.map(issue => issue.code),
  ['invalid_value', 'too_small', 'too_small', 'invalid_union']);
const metadata = a.registry();
const separate = b.registry();
metadata.add(schema, { id: 'local-item' });
assert.equal(metadata.get(schema).id, 'local-item');
assert.equal(separate.get(schema), undefined);
const restored = a.fromJSONSchema(a.toJSONSchema(schema));
assert.equal(restored.safeParse(valid).success, true);
assert.equal(restored.safeParse(invalid).success, false);

const [core, classic, compiler, mini] = await Promise.all([
  load(roots[0], 'v4/core/schemas.js'), load(roots[0], 'v4/classic/schemas.js'),
  load(roots[0], 'v4/core/compile.js'), load(roots[0], 'v4/mini/index.js'),
]);
assert.equal(a.core.$ZodString, core.$ZodString);
assert.equal(a.ZodString, classic.ZodString);
assert.equal(a.core.compile, compiler.compile);
assert.equal(mini.string().safeParse('small').success, true);
assert.equal(mini.string().safeParse(3).success, false);

if (values['self-test']) {
  // 嵌套多副本布局（alpha.2）才带 v3 benchmarks 语料；去重布局（alpha.3+）无嵌套副本可验。
  if (!deduped) {
    const benchmarkPath = 'node_modules/@deepseek-ai/dsh-cua/node_modules/zod/src/v3/benchmarks';
    const zodPath = 'node_modules/@deepseek-ai/dsh-cua/node_modules/zod';
    assert.equal(isBundledZodBenchmarks(stage, benchmarkPath), true);
    assert.equal(isBundledZodBenchmarks(stage, zodPath + '/src/v3'), false);
    const fixture = realpathSync(mkdtempSync(join(tmpdir(), 'dshm-zod-benchmarks-')));
    assert.equal(dirname(fixture), realpathSync(tmpdir()));
    try {
      mkdirSync(join(fixture, zodPath), { recursive: true });
      cpSync(join(stage, zodPath, 'package.json'), join(fixture, zodPath, 'package.json'));
      cpSync(join(stage, benchmarkPath), join(fixture, benchmarkPath), { recursive: true });
      assert.equal(isBundledZodBenchmarks(fixture, benchmarkPath), true);
      writeFileSync(join(fixture, benchmarkPath, 'index.ts'), 'export const changed = true;');
      assert.equal(isBundledZodBenchmarks(fixture, benchmarkPath), false);
      cpSync(join(stage, benchmarkPath, 'index.ts'), join(fixture, benchmarkPath, 'index.ts'));
      writeFileSync(join(fixture, benchmarkPath, 'NOTICE'), 'Keep this notice.');
      assert.equal(isBundledZodBenchmarks(fixture, benchmarkPath), false);
      rmSync(join(fixture, benchmarkPath, 'NOTICE'));
      writeFileSync(join(fixture, zodPath, 'package.json'), '{}');
      assert.equal(isBundledZodBenchmarks(fixture, benchmarkPath), false);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  }


  assert.throws(() => createZodFactory('export let mutable = 1;\n', 'make', './shared.mjs'),
    /Unconverted module syntax/);
  assert.throws(() => createZodFactory('export * from "./other.js";\n', 'make', './shared.mjs'),
    /Unconverted module syntax/);
  const { wrapper, implementation } = createZodFactory(
    'import { name as dep } from "./dep.js";\nconst slot = {};\nexport { slot as null };\nexport const one = dep;\n',
    'make', './shared.mjs');
  assert.match(wrapper, /slot as null/);
  assert.match(wrapper, /make\(dep\)/);
  assert.match(implementation, /return \{slot,one\}/);
}

console.log('PASS shared Zod ESM, known artifact hashes, per-copy identities, global state, parse, JSON Schema and mini across ' + copies + ' copies');
