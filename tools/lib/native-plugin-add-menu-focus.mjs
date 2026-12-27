import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import {
  ADD_MENU_SCOPE_SEL,
  ADD_MENU_OUTLET_SEL,
  addMenuPrimitivesFile,
  countHits,
  isolatedAddMenuGuard,
  patchMarkedSource,
  patchStagedFile,
  probePinnedAddMenuPatch,
} from './native-plugin-add-menu-walk.mjs';

/**
 * R428（依赖 R423 的 menuButtons 收窄补丁）：plugin-manager-slot 隔离模式下，真实
 * hostcore client.js 先给 html 打 mode 并注入隔离 CSS，再由 rAF 观察器给 menu portal
 * 打 path 标；Menu 的 autoFocus effect 在首帧（menu 仍 display:none）就跑了，
 * menuButtons 过滤后为空 => 首帧 autoFocus 落空、焦点留在 body、方向键失效。
 * 这里只在该 effect 的「隔离添加菜单且候选全空」分支做有界 rAF 重试：菜单打标可见后
 * 聚焦首个可见行；以下任一情况立即停手且绝不异步抢焦：
 *   · WebView 文档无焦点（document.hasFocus() !== true）；
 *   · 用户已另选（document.activeElement 已不是调度时的 owner，或已进入列表内）；
 *   · 菜单卸载（list.isConnected === false）或过期（listRef.current !== list / openRef 已关闭）；
 *   · effect cleanup / 超过 12 帧。
 * 不改 stock / 普通 WebUI / 其它槽位行为，不做全局 monkeypatch。
 * 自检：node tools/lib/native-plugin-add-menu-focus.mjs --self-test
 */

const BT = String.fromCharCode(96);
const MARK = '/*DSHM_ADD_MENU_FOCUS*/';
export const nativePluginAddMenuFocusFile = addMenuPrimitivesFile;
export const ADD_MENU_FOCUS_RETRY_FRAMES = 12;

const ANCHOR = 'const first=menuButtons(listRef.current)[0];walkIndex.current=first===void 0?null:0;if(first!==void 0)focusWithoutRing(first)';
const GUARD = isolatedAddMenuGuard('list');
const RETRY_FRAMES = ADD_MENU_FOCUS_RETRY_FRAMES;
const REPLACEMENT = `const list=listRef.current;const first=menuButtons(list)[0];${MARK}`
  + `if(first!==void 0){walkIndex.current=0;focusWithoutRing(first)}`
  + `else if(${GUARD}){`
  + `walkIndex.current=null;`
  + `if(typeof requestAnimationFrame===${BT}function${BT}){let tries=0;let cancelled=false;`
  + `const owner=document.activeElement;`
  + `const alive=()=>!cancelled&&typeof document.hasFocus===${BT}function${BT}&&document.hasFocus()===true`
  + `&&listRef.current===list&&list.isConnected!==false&&openRef.current===true`
  + `&&document.activeElement===owner&&list.contains(document.activeElement)!==true;`
  + `const retry=()=>{if(cancelled)return;const cur=menuButtons(list);`
  + `if(cur.length>0){if(alive()){walkIndex.current=0;focusWithoutRing(cur[0])}return}`
  + `if(tries>=${RETRY_FRAMES}||!alive())return;tries+=1;requestAnimationFrame(retry)};`
  + `if(alive()){requestAnimationFrame(retry);return()=>{cancelled=true}}}}`;

export function nativePluginAddMenuFocusSource(source) {
  return patchMarkedSource(source, 'add-menu focus', MARK, ANCHOR, REPLACEMENT);
}

export function patchNativePluginAddMenuFocus(stage, log = () => {}) {
  return patchStagedFile(stage, addMenuPrimitivesFile, 'add-menu focus',
    nativePluginAddMenuFocusSource, log);
}

/** 纯行为自检：用最小替身执行替换后的 autoFocus 分支（含负例）。 */
export function selfTestNativePluginAddMenuFocus() {
  const make = ({
    scoped = true, outlet = true, connected = true, open = true, inside = false,
    hasFocus = true, focusApi = true,
  } = {}) => {
    const frames = [];
    const focused = [];
    const vis = { key: 'tp-menuitem' };
    const body = { key: 'body' };
    let menuButtons = () => [];
    const list = {
      isConnected: connected,
      closest: (sel) => { assert.equal(sel, ADD_MENU_SCOPE_SEL); return scoped ? {} : null; },
      querySelector: (sel) => {
        if (sel === ADD_MENU_OUTLET_SEL) return outlet ? {} : null;
        throw new Error(`unexpected selector ${sel}`);
      },
      contains: () => inside,
    };
    const doc = { activeElement: body, body, documentElement: { key: 'html' } };
    if (focusApi) doc.hasFocus = () => hasFocus;
    const listRef = { current: list };
    const walkIndex = { current: 7 };
    const openRef = { current: open };
    const raf = (fn) => { frames.push(fn); return frames.length; };
    const run = new Function('menuButtons', 'listRef', 'walkIndex', 'focusWithoutRing', 'openRef', 'document', 'requestAnimationFrame',
      `return (function(){${REPLACEMENT.replace(MARK, '')}})()`);
    const cleanup = run((...a) => menuButtons(...a), listRef, walkIndex, (b) => focused.push(b.key || b), openRef, doc, raf);
    const flush = (limit = 20) => { let n = 0; while (frames.length > 0 && n < limit) { const f = frames.shift(); f(); n += 1; } return n; };
    return {
      focused, vis, walkIndex, doc, list, listRef, openRef, flush, frames, cleanup,
      setVisible: (fn) => { menuButtons = fn; },
      setConnected: (value) => { list.isConnected = value; },
    };
  };

  // 1. 隔离菜单首帧全隐藏（[]）→ 打标后 rAF 重试落到首个可见第三方行。
  let t = make();
  let calls = 0;
  t.setVisible(() => { calls += 1; return calls >= 3 ? [t.vis] : []; });
  t.flush();
  assert.equal(calls, 3);
  assert.deepEqual(t.focused, ['tp-menuitem']);
  assert.equal(t.walkIndex.current, 0);
  assert.equal(t.frames.length, 0);

  // 2. 非隔离菜单（无 scope / 无出口）：不重试、不动焦点。
  for (const opt of [{ scoped: false }, { outlet: false }]) {
    t = make(opt);
    t.setVisible(() => []);
    t.flush();
    assert.equal(t.frames.length, 0);
    assert.deepEqual(t.focused, []);
  }

  // 3. 菜单已卸载 / 已关闭：不排队、不聚焦。
  t = make({ connected: false });
  t.setVisible(() => []); t.flush();
  assert.equal(t.frames.length, 0); assert.deepEqual(t.focused, []);
  t = make({ open: false });
  t.setVisible(() => []); t.flush();
  assert.equal(t.frames.length, 0);

  // 4. 用户焦点已在列表内：不抢焦。
  t = make({ inside: true });
  t.setVisible(() => [t.vis]); t.flush();
  assert.deepEqual(t.focused, []); assert.equal(t.walkIndex.current, null);

  // 5. WebView 文档无焦点 / 无 hasFocus API：不排队、不抢焦。
  t = make({ hasFocus: false });
  t.setVisible(() => [t.vis]); t.flush();
  assert.equal(t.frames.length, 0); assert.deepEqual(t.focused, []);
  t = make({ focusApi: false });
  t.setVisible(() => [t.vis]); t.flush();
  assert.equal(t.frames.length, 0); assert.deepEqual(t.focused, []);

  // 6. 重试期间用户另选（activeElement 变化）：停止且不抢焦。
  t = make();
  t.setVisible(() => [t.vis]);
  t.flush(0);
  assert.equal(t.frames.length, 1);
  t.doc.activeElement = { key: 'user-picked' };
  t.flush();
  assert.deepEqual(t.focused, []); assert.equal(t.frames.length, 0);

  // 7. 重试期间菜单卸载 / 关闭 / 过期（listRef 换指向）：停止且不抢焦。
  for (const breakIt of [
    (x) => x.setConnected(false),
    (x) => { x.openRef.current = false; },
    (x) => { x.listRef.current = {}; },
  ]) {
    t = make();
    t.setVisible(() => [t.vis]);
    t.flush(0);
    assert.equal(t.frames.length, 1);
    breakIt(t);
    t.flush();
    assert.deepEqual(t.focused, []); assert.equal(t.frames.length, 0);
  }

  // 8. 有界：始终空时最多再排 12 帧后停。
  t = make(); t.setVisible(() => []);
  const n = t.flush(100);
  assert.equal(n, RETRY_FRAMES + 1); assert.equal(t.frames.length, 0);

  // 9. 首帧已可见：立即聚焦（等价原行为）。
  t = make(); t.setVisible(() => [t.vis]); t.flush();
  assert.deepEqual(t.focused, ['tp-menuitem']); assert.equal(t.frames.length, 0);

  // 10. cleanup 后（effect 卸载/重跑）不再重试也不再触碰 DOM。
  t = make();
  let afterCleanupCalls = 0;
  t.setVisible(() => { afterCleanupCalls += 1; return [t.vis]; });
  t.flush(0);
  t.cleanup?.();
  t.flush();
  assert.equal(afterCleanupCalls, 0);
  assert.deepEqual(t.focused, []);

  // 负例：锚点缺失 / 重复 / marker 损坏 / 旧片段被改必须 fail-loud。
  assert.throws(() => nativePluginAddMenuFocusSource('const first=menuButtons(x)[0]'), /anchor changed/);
  assert.throws(() => nativePluginAddMenuFocusSource(ANCHOR + ANCHOR), /anchor changed/);
  assert.throws(() => nativePluginAddMenuFocusSource(`${REPLACEMENT}${MARK}`), /marker changed/);
  assert.throws(() => nativePluginAddMenuFocusSource(REPLACEMENT.replace('tries>=12', 'tries>=99')), /previous snippet changed/);
  const once = nativePluginAddMenuFocusSource(`x${ANCHOR}y`);
  assert.equal(nativePluginAddMenuFocusSource(once), once);
  assert.equal(countHits(once, MARK), 1);
  return { cases: 10, negative: 10 };
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    const behavior = selfTestNativePluginAddMenuFocus();
    const pinned = probePinnedAddMenuPatch(nativePluginAddMenuFocusSource, MARK, 'focus');
    console.log(`self-test: add-menu focus retry behavior passed (${behavior.cases} cases, ${behavior.negative} negative); ${pinned}`);
  } else {
    console.error('usage: node tools/lib/native-plugin-add-menu-focus.mjs --self-test');
    process.exitCode = 2;
  }
}