import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 上下文菜单 provider 的模块归属垫片。
 *
 * 目标只有一份钉住的编译产物
 * `node_modules/@deepseek-ai/dsh-client-ui-context-menu/lib/client.js`。
 *
 * 背景：菜单动作由各插件通过 `ctx.contextMenus.register(input)` 注册；原生侧需要知道
 * 每条动作属于哪个插件模块。Cordis 在 `ctx.provide('contextMenus', …)` 的服务对象上
 * 读取 `[Symbol.for('cordis.tracker')] = { property: 'ctx' }`，把服务方法里的 `this.ctx`
 * 追踪成**调用方**的 context；由此可取到
 * `this.ctx.fiber.entry.options.name`（dsh-client-modules 写入的插件名）。
 *
 * 五处窄锚点：
 *
 *   ① 注册表 `register(input)` → `register(input,providerModule)`，第二参数默认可缺省；
 *   ② provider 对象在 `kind` 后补 `module:providerModule`；
 *   ③ `project` 产出的每个 `MenuActionView` 在 `id` 后、同一对象字面量层补
 *      `[Symbol.for('dshm.menu-provider-module')]:provider.module`、
 *      `[Symbol.for('dshm.menu-provider-order')]:provider.order` 与
 *      `[Symbol.for('dshm.menu-provider-id')]:provider.id`；同序号时按原版 Registry
 *      的 `a.order-b.order||a.id.localeCompare(b.id)` 排序，必须用注册表 provider.id，
 *      不得从动作 id 字符串反推；
 *   ④ 读取服务的 `register` 时捕获调用方模块名，取出函数后仍可按原接口调用；
 *   ⑤ `ctx.provide('contextMenus', contextMenus)` 之前给服务对象补非枚举 `ctx`
 *      与 Cordis tracker。普通 WebUI 不读这两个属性，行为逐字不变。
 *
 * 每个锚点都必须恰好命中一次；重复、缺失或已带标记但片段被改动都 fail-loud。
 * 旧版 ③ 的 PROJECT marker + 双 Symbol（module + order）或更早的单 Symbol（module）
 * 片段按完整片段精确升级，未知片段继续报错；幂等：五处标记齐全且为当前片段时返回原字符串。
 *
 * 自检：
 *   node tools/lib/native-menu-ownership.mjs --self-test
 */

const BT = String.fromCharCode(96);
const q = (value) => BT + value + BT;

const SIGNATURE_MARK = '/* DSHM_NATIVE_MENU_OWNERSHIP_REGISTER */';
const PROVIDER_MARK = '/* DSHM_NATIVE_MENU_OWNERSHIP_PROVIDER */';
const PROJECT_MARK = '/* DSHM_NATIVE_MENU_OWNERSHIP_PROJECT */';
const SERVICE_MARK = '/* DSHM_NATIVE_MENU_OWNERSHIP_SERVICE */';
const PROVIDE_MARK = '/* DSHM_NATIVE_MENU_OWNERSHIP_PROVIDE */';

export const nativeMenuOwnershipFile =
  'node_modules/@deepseek-ai/dsh-client-ui-context-menu/lib/client.js';

const SIGNATURE_ANCHOR = 'register(input){if(this.disposed)';
const SIGNATURE_PATCHED = `register(input,providerModule){${SIGNATURE_MARK}if(this.disposed)`;

const PROVIDER_ANCHOR = 'const provider={id:input.id,kind:input.target,';
const PROVIDER_PATCHED = `const provider={id:input.id,kind:input.target,module:providerModule,${PROVIDER_MARK}`;

const PROJECT_ANCHOR =
  'return{...view,id,...children===void 0?{}:{children:children.map(child=>project(child,id))}}';
const PROJECT_TAIL = '...children===void 0?{}:{children:children.map(child=>project(child,id))}}';
const PROJECT_MODULE_FRAGMENT = `[Symbol.for(${q('dshm.menu-provider-module')})]:provider.module,`;
const PROJECT_ORDER_FRAGMENT = `[Symbol.for(${q('dshm.menu-provider-order')})]:provider.order,`;
const PROJECT_ID_FRAGMENT = `[Symbol.for(${q('dshm.menu-provider-id')})]:provider.id,`;
const PROJECT_PATCHED = `return{...view,id,${PROJECT_MODULE_FRAGMENT}${PROJECT_ORDER_FRAGMENT}${PROJECT_ID_FRAGMENT}${PROJECT_MARK}${PROJECT_TAIL}`;
const PROJECT_DUAL_SYMBOL_PATCHED = `return{...view,id,${PROJECT_MODULE_FRAGMENT}${PROJECT_ORDER_FRAGMENT}${PROJECT_MARK}${PROJECT_TAIL}`;
const PROJECT_SINGLE_SYMBOL_PATCHED = `return{...view,id,${PROJECT_MODULE_FRAGMENT}${PROJECT_MARK}${PROJECT_TAIL}`;

const SERVICE_ANCHOR = 'register:input=>registry.register(input),resolve:target=>';
const SERVICE_PATCHED = `get register(){${SERVICE_MARK}`
  + 'const module=this.ctx?.fiber?.entry?.options?.name;return input=>registry.register(input,module)},resolve:target=>';

const PROVIDE_CALL = 'ctx.provide(';
const PROVIDE_PATTERN = /^ctx\.provide\(\s*(['"`])contextMenus\1\s*,\s*([A-Za-z_$][\w$]*)\s*\)/;

function countHits(source, anchor) {
  return source.split(anchor).length - 1;
}

function replaceOnce(source, marker, anchor, replacement, label) {
  const markerHits = countHits(source, marker);
  if (markerHits !== 0) {
    if (markerHits !== 1) {
      throw new Error(`[pack-core] Native menu ownership ${label} marker changed: hits=${markerHits}, expected 1`);
    }
    if (countHits(source, replacement) !== 1) {
      throw new Error(`[pack-core] Native menu ownership ${label} previous snippet changed: marker present without current snippet`);
    }
    return source;
  }
  const hits = countHits(source, anchor);
  if (hits !== 1) {
    throw new Error(`[pack-core] Native menu ownership ${label} anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(anchor, () => replacement);
}

function patchProject(source) {
  const markerHits = countHits(source, PROJECT_MARK);
  if (markerHits === 0) {
    const hits = countHits(source, PROJECT_ANCHOR);
    if (hits !== 1) {
      throw new Error(`[pack-core] Native menu ownership projected view module anchor changed: hits=${hits}, expected 1`);
    }
    return source.replace(PROJECT_ANCHOR, () => PROJECT_PATCHED);
  }
  if (markerHits !== 1) {
    throw new Error(`[pack-core] Native menu ownership projected view module marker changed: hits=${markerHits}, expected 1`);
  }
  if (countHits(source, PROJECT_PATCHED) === 1) return source;
  for (const previous of [PROJECT_DUAL_SYMBOL_PATCHED, PROJECT_SINGLE_SYMBOL_PATCHED]) {
    if (countHits(source, previous) === 1) {
      return source.replace(previous, () => PROJECT_PATCHED);
    }
  }
  throw new Error('[pack-core] Native menu ownership projected view module previous snippet changed: marker present without current or known previous snippet');
}

function decorationFor(name) {
  return `${PROVIDE_MARK}Object.defineProperties(${name},{ctx:{value:ctx,enumerable:false,configurable:true},`
    + `[Symbol.for(${q('cordis.tracker')})]:{value:{property:${q('ctx')}},enumerable:false,configurable:true}});`;
}

function contextMenusProvide(source) {
  const found = [];
  let from = 0;
  while (true) {
    const at = source.indexOf(PROVIDE_CALL, from);
    if (at < 0) break;
    const match = PROVIDE_PATTERN.exec(source.slice(at));
    if (match !== null) found.push({ at, name: match[2] });
    from = at + PROVIDE_CALL.length;
  }
  if (found.length !== 1) {
    throw new Error(`[pack-core] Native menu ownership provide anchor changed: hits=${found.length}, expected 1`);
  }
  return found[0];
}

function patchProvide(source) {
  const markerHits = countHits(source, PROVIDE_MARK);
  if (markerHits !== 0) {
    if (markerHits !== 1) {
      throw new Error(`[pack-core] Native menu ownership provide marker changed: hits=${markerHits}, expected 1`);
    }
    const markerAt = source.indexOf(PROVIDE_MARK);
    const call = contextMenusProvide(source);
    if (call.at < markerAt || source.slice(markerAt, call.at) !== decorationFor(call.name)) {
      throw new Error('[pack-core] Native menu ownership provide previous snippet changed: decoration no longer matches');
    }
    return source;
  }

  const call = contextMenusProvide(source);
  return source.slice(0, call.at) + decorationFor(call.name) + source.slice(call.at);
}

export function nativeMenuOwnershipSource(source) {
  let patched = replaceOnce(
    source, SIGNATURE_MARK, SIGNATURE_ANCHOR, SIGNATURE_PATCHED, 'registry signature',
  );
  patched = replaceOnce(
    patched, PROVIDER_MARK, PROVIDER_ANCHOR, PROVIDER_PATCHED, 'provider module',
  );
  patched = patchProject(patched);
  patched = replaceOnce(
    patched, SERVICE_MARK, SERVICE_ANCHOR, SERVICE_PATCHED, 'service register',
  );
  return patchProvide(patched);
}

export function patchNativeMenuOwnership(stage, log = () => {}) {
  const file = join(stage, nativeMenuOwnershipFile);
  if (!existsSync(file)) {
    throw new Error(`[pack-core] Native menu ownership: missing ${file}`);
  }
  const source = readFileSync(file, 'utf8');
  const patched = nativeMenuOwnershipSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native menu ownership: provider module + provider order + provider id + Cordis tracker');
  return true;
}

// ── 离线自检 ────────────────────────────────────────────────────────────────
const FIXTURE = 'var Registry=class{'
  + `${SIGNATURE_ANCHOR}throw new Error("disposed");`
  + `${PROVIDER_ANCHOR}order:input.order,value:input.value};`
  + 'function project(view,id){'
  + PROJECT_ANCHOR
  + '}'
  + 'return provider}};'
  + `var contextMenus={${SERVICE_ANCHOR}registry.resolve(target)};`
  + 'ctx.provide("contextMenus",contextMenus);';

function selfTest() {
  const once = nativeMenuOwnershipSource(FIXTURE);
  assert.notEqual(once, FIXTURE, 'all five anchors must be rewritten');

  assert.equal(countHits(once, SIGNATURE_MARK), 1, 'registry signature marker must appear once');
  assert.ok(once.includes('register(input,providerModule){'), 'registry must accept providerModule');
  assert.equal(countHits(once, PROVIDER_MARK), 1, 'provider marker must appear once');
  assert.ok(once.includes('kind:input.target,module:providerModule,'), 'provider must carry module');
  assert.equal(countHits(once, PROJECT_MARK), 1, 'project marker must appear once');
  assert.ok(once.includes(`return{...view,id,${PROJECT_MODULE_FRAGMENT}${PROJECT_ORDER_FRAGMENT}${PROJECT_ID_FRAGMENT}${PROJECT_MARK}`),
    'projected view must add provider module, provider order, and registry provider id symbols after id at the same layer');
  assert.ok(once.includes(`${PROJECT_MODULE_FRAGMENT}${PROJECT_ORDER_FRAGMENT}${PROJECT_ID_FRAGMENT}`),
    'projected view must carry provider module, provider order, and registry provider id symbols');
  assert.equal(PROJECT_ID_FRAGMENT, `[Symbol.for(${q('dshm.menu-provider-id')})]:provider.id,`,
    'projected view must use registry provider.id rather than infer it from the action id string');
  assert.equal(countHits(once, PROJECT_ID_FRAGMENT), 1, 'provider id symbol must appear once');
  assert.equal(countHits(once, SERVICE_MARK), 1, 'service marker must appear once');
  assert.ok(once.includes('this.ctx?.fiber?.entry?.options?.name'),
    'service register must resolve the caller module name');
  assert.equal(countHits(once, PROVIDE_MARK), 1, 'provide marker must appear once');
  assert.ok(once.includes('Object.defineProperties(contextMenus,{ctx:{value:ctx,enumerable:false,configurable:true},'),
    'service object must get a non-enumerable ctx');
  assert.ok(once.includes(`[Symbol.for(${q('cordis.tracker')})]:{value:{property:${q('ctx')}},enumerable:false,configurable:true}`),
    'service object must get the Cordis tracker');
  assert.ok(once.indexOf(PROVIDE_MARK) < once.indexOf(PROVIDE_CALL),
    'decoration must precede ctx.provide');
  assert.equal(nativeMenuOwnershipSource(once), once, 'transform must be idempotent');

  // 上一版 PROJECT marker + 双 Symbol（module + order）片段没有 provider id，必须精确升级一次。
  const dual = once.replace(PROJECT_ID_FRAGMENT, '');
  assert.notEqual(dual, once, 'dual-symbol fixture must omit the provider id symbol');
  assert.equal(countHits(dual, PROJECT_MARK), 1, 'dual-symbol fixture keeps the project marker');
  assert.equal(nativeMenuOwnershipSource(dual), once,
    'dual-symbol project marker + module/order snippet must upgrade to include provider id');
  assert.equal(nativeMenuOwnershipSource(once), once, 'upgraded dual-symbol transform must remain idempotent');

  // 更早的旧版 PROJECT marker + 单 Symbol（只有 module）片段必须精确升级一次。
  const single = dual.replace(PROJECT_ORDER_FRAGMENT, '');
  assert.notEqual(single, dual, 'single-symbol fixture must omit the provider order symbol');
  assert.equal(countHits(single, PROJECT_SINGLE_SYMBOL_PATCHED), 1, 'single-symbol fixture matches the legacy snippet');
  assert.equal(countHits(single, PROJECT_MARK), 1, 'single-symbol fixture keeps the project marker');
  assert.equal(nativeMenuOwnershipSource(single), once,
    'single-symbol project marker + module snippet must upgrade to module/order/id');
  assert.equal(nativeMenuOwnershipSource(once), once, 'upgraded single-symbol transform must remain idempotent');

  // 读取注册函数时绑定调用来源，取出后调用仍保留来源。
  const calls = [];
  const registry = { register: (...args) => { calls.push(args); }, resolve: () => null };
  const service = new Function('registry', 'ctx',
    `const contextMenus={${SERVICE_PATCHED}registry.resolve(target)};${decorationFor('contextMenus')}return contextMenus;`)(
    registry, { fiber: { entry: { options: { name: 'plugin-a' } } } },
  );
  const detached = service.register;
  assert.doesNotThrow(() => detached({ id: 'x' }), 'detached register must stay callable');
  assert.deepEqual(calls[0], [{ id: 'x' }, 'plugin-a'], 'detached register must retain the caller module');
  assert.doesNotThrow(() => service.register({ id: 'y' }), 'attached register must stay callable');
  assert.deepEqual(calls[1], [{ id: 'y' }, 'plugin-a'], 'attached register must pass the caller module');

  // 每个锚点缺失或重复都必须 fail loud，不允许静默跳过。
  const cases = [
    [SIGNATURE_ANCHOR, 'register(input){if(this.disposed2)', /registry signature anchor changed/],
    [PROVIDER_ANCHOR, 'const provider={id:input.id,kind:input.kind,', /provider module anchor changed/],
    [PROJECT_ANCHOR, 'return{...view,id,...children===void 0?{}:{}}', /projected view module anchor changed/],
    [SERVICE_ANCHOR, 'register:input=>registry.register(input),resolve:targets=>', /service register anchor changed/],
    ['ctx.provide("contextMenus",contextMenus);', 'provide.contextMenus;', /provide anchor changed/],
  ];
  for (const [anchor, replacement, pattern] of cases) {
    assert.throws(() => nativeMenuOwnershipSource(FIXTURE.replace(anchor, () => replacement)), pattern,
      `missing anchor must fail loud: ${anchor.slice(0, 24)}`);
    assert.throws(() => nativeMenuOwnershipSource(FIXTURE.replace(anchor, () => anchor + anchor)), pattern,
      `duplicate anchor must fail loud: ${anchor.slice(0, 24)}`);
  }

  // 已带标记但片段被改动：必须报 previous snippet changed，不能当幂等放过。
  assert.throws(
    () => nativeMenuOwnershipSource(once.replace('this.ctx?.fiber', 'this.ctx.fiber')),
    /previous snippet changed/,
    'tampered service snippet must fail loud',
  );
  assert.throws(
    () => nativeMenuOwnershipSource(once + PROVIDE_MARK),
    /provide marker changed/,
    'duplicate provide marker must fail loud',
  );
  assert.throws(
    () => nativeMenuOwnershipSource(once.replace('provider.order,', 'provider.rank,')),
    /previous snippet changed/,
    'tampered project order snippet must fail loud',
  );
  assert.throws(
    () => nativeMenuOwnershipSource(once.replace('provider.id,', 'view.id,')),
    /previous snippet changed/,
    'tampered project provider id snippet must fail loud',
  );
  assert.throws(
    () => nativeMenuOwnershipSource(dual.replace('provider.order,', 'provider.rank,')),
    /previous snippet changed/,
    'tampered dual-symbol previous snippet must fail loud',
  );
  assert.throws(
    () => nativeMenuOwnershipSource(dual.replace(PROJECT_MODULE_FRAGMENT, '')),
    /previous snippet changed/,
    'unknown projected symbol fragment must fail loud',
  );
  assert.throws(
    () => nativeMenuOwnershipSource(single.replace('provider.module,', 'provider.owner,')),
    /previous snippet changed/,
    'tampered single-symbol legacy snippet must fail loud',
  );
  assert.throws(
    () => nativeMenuOwnershipSource(once + PROJECT_MARK),
    /projected view module marker changed/,
    'duplicate project marker must fail loud',
  );

  // 钉住的树在场时只读核对；dist 被 gitignore，缺失即跳过。
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, nativeMenuOwnershipFile);
    if (!existsSync(pinned)) {
      console.log('pinned menu ownership: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      const patched = nativeMenuOwnershipSource(source);
      for (const marker of [SIGNATURE_MARK, PROVIDER_MARK, PROJECT_MARK, SERVICE_MARK, PROVIDE_MARK]) {
        assert.equal(countHits(patched, marker), 1, `pinned menu ownership: ${marker} must appear once`);
      }
      assert.equal(countHits(patched, PROJECT_ORDER_FRAGMENT), 1,
        'pinned menu ownership: provider order symbol must appear once');
      assert.equal(countHits(patched, PROJECT_ID_FRAGMENT), 1,
        'pinned menu ownership: provider id symbol must appear once');
      assert.equal(nativeMenuOwnershipSource(patched), patched, 'pinned transform must be idempotent');
      console.log('pinned menu ownership: anchors unique, transform idempotent');
    }
  }

  console.log('self-test: provider module/order/id + projected symbols + Cordis tracker + detached register passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    console.error('usage: node tools/lib/native-menu-ownership.mjs --self-test');
    process.exitCode = 2;
  }
}
