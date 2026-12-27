import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生插件面（plugin-manager-slot + plugins.add.actions）：同步收窄打包 primitives
 * `menuButtons(container)` 的候选集。隔离层只用 CSS `display:none!important` 隐藏
 * stock 行（安装已有插件 / stock Creator），它们仍是 `button:not(:disabled)`；
 * 只在目标菜单确实含 `plugins.add.actions` 出口且带 `plugins.add.actions|` 打标时，
 * 过滤掉没有布局盒（被隐藏）的候选。不改 disabled / 第三方节点 / 其它槽 / 嵌套菜单，
 * 不做全局 prototype / 全局函数 monkeypatch。
 * 自检：node tools/lib/native-plugin-add-menu-walk.mjs --self-test
 */

const BT = String.fromCharCode(96);
const MARK = '/*DSHM_ADD_MENU_WALK*/';

export const nativePluginAddMenuWalkFile = 'node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js';
/** R423 与 R428 两个补丁共用同一份钉住产物。 */
export const addMenuPrimitivesFile = nativePluginAddMenuWalkFile;
export const ADD_MENU_SCOPE_SEL = 'html[data-dshm-native-plugin-surface="plugin-manager-slot"]';
export const ADD_MENU_OUTLET_SEL = '[data-slot="plugins.add.actions"]';

export function countHits(source, needle) {
  return source.split(needle).length - 1;
}

/** 生成「隔离添加菜单」判定片段，供 walk 与 focus 两个补丁共用同一条件。 */
export function isolatedAddMenuGuard(expr) {
  return `typeof ${expr}?.closest===${BT}function${BT}&&${expr}.closest(${BT}${ADD_MENU_SCOPE_SEL}${BT})`
    + `&&typeof ${expr}?.querySelector===${BT}function${BT}&&${expr}.querySelector(${BT}${ADD_MENU_OUTLET_SEL}${BT})`;
}

/** 通用带 marker 幂等补丁：锚点唯一；marker 存在但片段被改 / 重复均 fail-loud。 */
export function patchMarkedSource(source, label, mark, anchor, replacement) {
  const marks = countHits(source, mark);
  if (marks !== 0) {
    if (marks !== 1) throw new Error(`[pack-core] ${label} marker changed: hits=${marks}, expected 1`);
    if (countHits(source, replacement) !== 1) {
      throw new Error(`[pack-core] ${label} previous snippet changed: marker present without current snippet`);
    }
    return source;
  }
  const hits = countHits(source, anchor);
  if (hits !== 1) throw new Error(`[pack-core] ${label} anchor changed: hits=${hits}, expected 1`);
  return source.replace(anchor, () => replacement);
}

/** 写入打包暂存区目标文件；无变化不落盘。 */
export function patchStagedFile(stage, relativeFile, label, patchSource, log) {
  const file = join(stage, relativeFile);
  if (!existsSync(file)) throw new Error(`[pack-core] ${label} target missing: ${file}`);
  const source = readFileSync(file, 'utf8');
  const patched = patchSource(source);
  if (patched !== source) {
    writeFileSync(file, patched, 'utf8');
    if (typeof log === 'function') log(`[pack-core]   ${label}: patched`);
  }
  return patched !== source;
}

/** 探测当前钉住 primitives：锚点唯一且幂等（产物缺失时跳过）。 */
export function probePinnedAddMenuPatch(patchSource, mark, label) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (!existsSync(recipe)) return 'recipe absent (skipped)';
  const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
  const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, addMenuPrimitivesFile);
  if (!existsSync(pinned)) return 'pinned primitives absent (skipped)';
  const source = readFileSync(pinned, 'utf8');
  const patched = patchSource(source);
  assert.equal(countHits(patched, mark), 1, `pinned ${label} marker must appear once`);
  assert.equal(patchSource(patched), patched, `pinned ${label} must be idempotent`);
  return `pinned primitives ${label} anchor unique, idempotent`;
}

const ANCHOR = `function menuButtons(container){return Array.from(container?.querySelectorAll(${BT}button:not(:disabled)${BT})??[])}`;
const REPLACEMENT = `function menuButtons(container){${MARK}const buttons=Array.from(container?.querySelectorAll(${BT}button:not(:disabled)${BT})??[]);`
  + `if(!(${isolatedAddMenuGuard('container')}))return buttons;`
  + `return buttons.filter(b=>typeof b.getClientRects!=='function'||b.getClientRects().length>0)}`;

export function nativePluginAddMenuWalkSource(source) {
  return patchMarkedSource(source, 'add-menu walk', MARK, ANCHOR, REPLACEMENT);
}

export function patchNativePluginAddMenuWalk(stage, log = () => {}) {
  return patchStagedFile(stage, addMenuPrimitivesFile, 'add-menu walk',
    nativePluginAddMenuWalkSource, log);
}

/** 纯行为自检：用最小 DOM 替身验证过滤条件与负例。 */
export function selfTestNativePluginAddMenuWalk() {
  const fn = new Function(`${REPLACEMENT};return menuButtons;`)();
  const mk = (key, visible, disabled = false) => ({
    key, disabled, hidden: false, rects: visible ? [{}] : [],
    getClientRects() { return this.rects; },
  });
  const container = (candidates, { outlet = false, scoped = false } = {}) => ({
    closest(sel) { assert.equal(sel, ADD_MENU_SCOPE_SEL); return scoped ? {} : null; },
    querySelectorAll(sel) { assert.equal(sel, `button:not(:disabled)`); return candidates.filter((b) => !b.disabled); },
    querySelector(sel) {
      if (sel === ADD_MENU_OUTLET_SEL) return outlet ? {} : null;
      throw new Error(`unexpected selector ${sel}`);
    },
  });

  const stockHidden = mk('stock', false);
  const tp = mk('tp', true);
  const tpDisabled = mk('tp-disabled', true, true);
  const pick = (list) => list.map((b) => b.key);

  // 1. 未隔离：原样返回（含隐藏项），disabled 仍由原选择器排除。
  const plain = fn(container([stockHidden, tp, tpDisabled]));
  assert.deepEqual(pick(plain), ['stock', 'tp']);
  // 2. 隔离激活（出口 + 打标）：只剔除被隐藏的 stock，保留可见第三方；不改任何控件状态。
  const iso = fn(container([stockHidden, tp, tpDisabled], { outlet: true, scoped: true }));
  assert.deepEqual(pick(iso), ['tp']);
  assert.equal(stockHidden.disabled, false);
  assert.equal(stockHidden.hidden, false);
  assert.equal(tp.disabled, false);
  // 3. 非 plugin-manager-slot 模式（关闭恢复 / 普通 WebUI）：不干预。
  assert.deepEqual(pick(fn(container([stockHidden, tp], { outlet: true }))), ['stock', 'tp']);
  // 4. 嵌套 / 其它菜单容器（无 add.actions 出口）：不干预，即使页面处于隔离模式。
  assert.deepEqual(pick(fn(container([stockHidden, tp], { scoped: true }))), ['stock', 'tp']);
  // 5. 空容器 / 无 querySelector 的容器不抛错。
  assert.deepEqual(pick(fn({ querySelectorAll: () => [] })), []);
  assert.deepEqual(pick(fn({ querySelectorAll: () => [tp] })), ['tp']);

  // 负例：锚点缺失 / 重复 / marker 损坏必须 fail-loud。
  assert.throws(() => nativePluginAddMenuWalkSource('function menuButtons(c){return []}'), /anchor changed/);
  assert.throws(() => nativePluginAddMenuWalkSource(ANCHOR + ANCHOR), /anchor changed/);
  assert.throws(() => nativePluginAddMenuWalkSource(`${REPLACEMENT}${MARK}`), /marker changed/);
  assert.throws(() => nativePluginAddMenuWalkSource(REPLACEMENT.replace('length>0', 'length>=0')), /previous snippet changed/);
  // 正例：幂等。
  const once = nativePluginAddMenuWalkSource(`x${ANCHOR}y`);
  assert.equal(nativePluginAddMenuWalkSource(once), once);
  assert.equal(countHits(once, MARK), 1);
  return { cases: 5, negative: 4 };
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    const behavior = selfTestNativePluginAddMenuWalk();
    const pinned = probePinnedAddMenuPatch(nativePluginAddMenuWalkSource, MARK, 'walk');
    console.log(`self-test: menuButtons candidate filter behavior passed (${behavior.cases} cases, ${behavior.negative} negative); ${pinned}`);
  } else {
    console.error('usage: node tools/lib/native-plugin-add-menu-walk.mjs --self-test');
    process.exitCode = 2;
  }
}