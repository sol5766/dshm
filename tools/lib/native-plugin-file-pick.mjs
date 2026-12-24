import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生插件面（command-menu）下接管输入栏的「附加文件」按钮。
 *
 * 只改 `installDraftFilePicker` 里 `bindFilePicker({ available, open })` 的 `open`：
 *   · 当 `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ === "command-menu"` 且原生
 *     `__DSHM_NATIVE_PLUGIN_FILE_PICK__` 是函数并返回 `true` 时提前返回（原生已接管）；
 *   · 其它模式、原生拒绝（返回 false）、原生抛错时，**原样回落到** `fileInputRef.current?.click()`。
 * `available` 的可用性策略一个字都不动 —— 锚点把整段 stock 写法逐字包含进来，替换只落在
 * `open` 上；锚点不唯一/不存在就 fail-loud，绝不猜。
 *
 * 幂等：补丁体带 MARKER，文件里已有 MARKER 时视为已打，直接跳过（重跑安全）。
 * 自检：`node tools/lib/native-plugin-file-pick.mjs --self-test`（只做内存变异，不写文件）。
 */

const MARKER = '/* DSHM_NATIVE_PLUGIN_FILE_PICK_HOOK */';

// 真实钉住的编译产物（dist/core/work/dsh-core-0.2.3-alpha.3+dshm.28）里逐字唯一的锚点。
const ANCHOR = 'bindFilePicker({available:()=>gate.current.canAcceptDrop&&fileInputRef.current!==null&&!fileInputRef.current.disabled,open:()=>{fileInputRef.current?.click()}})';

const OPEN = 'fileInputRef.current?.click()';
const OPEN_SLICE = `open:()=>{${OPEN}}`;

const HOOK = 'if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==="command-menu"'
  + '&&typeof globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__==="function"){'
  + 'try{if(globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__()===true)return}catch(_dshm){}'
  + '}';

export const nativePluginFilePickFile = 'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js';

const PATCHED_ANCHOR = ANCHOR.replace(OPEN_SLICE, () => `open:()=>{${MARKER}${HOOK}${OPEN}}`);

export function nativePluginFilePickSource(source) {
  if (source.includes(MARKER)) return source;
  const hits = source.split(ANCHOR).length - 1;
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin file-pick anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(ANCHOR, () => PATCHED_ANCHOR);
}

export function patchNativePluginFilePick(stage, log = () => {}) {
  const file = join(stage, nativePluginFilePickFile);
  const source = readFileSync(file, 'utf8');
  const patched = nativePluginFilePickSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native plugin file-pick hook: conversation client');
  return true;
}

function selfTest() {
  const fixture = `keyboard.${ANCHOR};`;
  const once = nativePluginFilePickSource(fixture);

  assert.notEqual(once, fixture, 'anchor must be rewritten');
  assert.ok(once.includes(MARKER), 'marker must be present');
  assert.ok(
    once.includes('available:()=>gate.current.canAcceptDrop&&fileInputRef.current!==null&&!fileInputRef.current.disabled'),
    'availability policy must stay byte-identical',
  );
  assert.equal(nativePluginFilePickSource(once), once, 'second application must be a no-op');
  assert.throws(() => nativePluginFilePickSource(fixture.replace('canAcceptDrop', 'canAcceptPaste')),
    /hits=0/, 'changed availability anchor must fail loud');
  assert.throws(() => nativePluginFilePickSource(fixture + fixture),
    /hits=2/, 'duplicate anchor must fail loud');

  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedPick = globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__;
  let clicks = 0;
  const fileInputRef = { current: { click() { clicks += 1; } } };
  try {
    const open = new Function('fileInputRef', `return ()=>{${HOOK}${OPEN}};`)(fileInputRef);

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'command-menu';
    globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__ = () => true;
    open();
    assert.equal(clicks, 0, 'command-menu + handled request must not click');

    globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__ = () => false;
    open();
    assert.equal(clicks, 1, 'denied request must fall back to the original click');

    globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__ = () => { throw new Error('denied'); };
    open();
    assert.equal(clicks, 2, 'throwing hook must fall back to the original click');

    delete globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__;
    open();
    assert.equal(clicks, 3, 'missing hook must fall back to the original click');

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
    globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__ = () => true;
    open();
    assert.equal(clicks, 4, 'ordinary mode must keep the original click');
  } finally {
    if (savedMode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = savedMode;
    if (savedPick === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__;
    else globalThis.__DSHM_NATIVE_PLUGIN_FILE_PICK__ = savedPick;
  }

  // 钉住文件的只读核对：在内存里走一遍 transform，不落盘。
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, nativePluginFilePickFile);
    if (!existsSync(pinned)) {
      console.log('pinned: core tree absent (skipped)');
    } else {
      const source = readFileSync(pinned, 'utf8');
      if (source.includes(MARKER)) {
        console.log('pinned: already patched');
      } else {
        const hits = source.split(ANCHOR).length - 1;
        assert.equal(hits, 1, `pinned anchor hits=${hits}, expected 1`);
        assert.ok(nativePluginFilePickSource(source).includes(MARKER));
        console.log('pinned: anchor unique and transform OK');
      }
    }
  }

  console.log('self-test: transform + 5 behavioural cases passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly && process.argv.includes('--self-test')) selfTest();
