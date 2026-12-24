import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

/**
 * 原生插件面（mode `sidebar-more`）下，把侧栏「更多」菜单与「浏览/创建插件」入口
 * 交给原生接管。只改两处钉住的编译产物：
 *
 *   ① `@deepseek-ai/dsh-client-ui-sidebar/lib/client.js` 的 `PanelMoreMenu`：
 *      · 给弹层列表的 `listClassName` 追加稳定类 `dshm-sidebar-more-menu`；
 *      · 给**原版「更多」按钮**（`className` 为 `panelRow` 且带
 *        `aria-haspopup="menu"` 的那一个）加 `data-dshm-sidebar-more-trigger=""`。
 *      菜单项、行主体、其它面板区域的按钮一个都不碰。
 *
 *   ② `@deepseek-ai/dsh-client-ui-entry-customization/lib/client.js`：
 *      · `browsePlugins`（分析埋点之后、`openList()` 之前）改走原生；
 *      · `createPlugin`（`startSession()` 之前）改走原生，并把原提示词按原样传过去；
 *      · 两处只在**精确配对**下生效：`region === "sidebar"` 且 mode 全局为 `sidebar-more`，
 *        或 `region === "rightbar"` 且 mode 全局为 `right-guide-more`；其它任何组合都不接管；
 *      · 原生返回**精确 true** 才提前 return，false/缺失/抛错一律走原逻辑；
 *      · 原生抛错被吞掉，绝不打断原路径。
 *
 *   ③ `@deepseek-ai/dsh-client-ui-sidebar-right/lib/client.js` 的 guide `GuideBody`：
 *      · 给弹层列表的 `listClassName` 追加同一个稳定类 `dshm-sidebar-more-menu`；
 *      · 给**原版 guide 入口按钮**（`className` 为 `.entry` 且带 `aria-label:label` /
 *        `aria-haspopup` / `aria-expanded:open` / `onClick:setOpen` 的那一个）加
 *        `data-dshm-right-guide-more-trigger=""`。按钮行为逐字不动。
 *
 * 锚点逐字来自 `0.2.3-alpha.3+dshm.28` 的编译产物；锚点不唯一/不存在即 fail-loud，
 * 绝不猜。补丁体带 MARKER，重跑视为已打（幂等）；已打过的 stage 若仍是 v1 钩子
 * （只有 `sidebar` 配对），按 MARKER + 精确 v1 字节升级成精确配对版本，不重复插入。
 *
 * 自检：`node tools/lib/native-plugin-sidebar-more.mjs --self-test`
 *       （只做内存变异，不写文件；含变异用例、行为用例与 v1→精确配对升级用例）
 */

// 每个插入点各自一枚 MARKER：既能逐点幂等，也能在重跑时报告到底哪一处已打过。
const LIST_MARKER = '/* DSHM_NATIVE_PLUGIN_SIDEBAR_MORE_CLASS_HOOK */';
const TRIGGER_MARKER = '/* DSHM_NATIVE_PLUGIN_SIDEBAR_MORE_TRIGGER_HOOK */';
const RIGHT_LIST_MARKER = '/* DSHM_NATIVE_PLUGIN_RIGHT_GUIDE_MORE_CLASS_HOOK */';
const RIGHT_TRIGGER_MARKER = '/* DSHM_NATIVE_PLUGIN_RIGHT_GUIDE_MORE_TRIGGER_HOOK */';
const BROWSE_MARKER = '/* DSHM_NATIVE_PLUGIN_SIDEBAR_BROWSE_HOOK */';
const CREATE_MARKER = '/* DSHM_NATIVE_PLUGIN_SIDEBAR_CREATE_HOOK */';

const BT = String.fromCharCode(96); // 编译产物里的模板字符串定界符
const CLOSE = `${BT}menu${BT}`;

export const nativePluginSidebarMoreFiles = Object.freeze({
  sidebar: 'node_modules/@deepseek-ai/dsh-client-ui-sidebar/lib/client.js',
  rightbar: 'node_modules/@deepseek-ai/dsh-client-ui-sidebar-right/lib/client.js',
  entry: 'node_modules/@deepseek-ai/dsh-client-ui-entry-customization/lib/client.js',
});

// ①-a：弹层列表的类名（只在 PanelMoreMenu 里出现一次）。
const LIST_ANCHOR = 'SidebarRoot_module_css_default.moreAnchor,listClassName:SidebarRoot_module_css_default.moreMenu,anchor:';
const LIST_PATCHED = 'SidebarRoot_module_css_default.moreAnchor,listClassName:SidebarRoot_module_css_default.moreMenu+" dshm-sidebar-more-menu",anchor:';

// ①-b：原版「更多」按钮（panelRow + aria-label:label + aria-haspopup:menu），
// 唯一一处。属性插在 className 之后，按钮的类名/行为逐字不动。
const BUTTON_ANCHOR = 'className:SidebarRoot_module_css_default.panelRow,"aria-label":label,';
const BUTTON_PATCHED = 'className:SidebarRoot_module_css_default.panelRow,"data-dshm-sidebar-more-trigger":"","aria-label":label,';

// ③-a：右栏 guide 弹层列表的类名（与左栏共用同一个稳定类）。
const RIGHT_LIST_ANCHOR = 'listClassName:GuideBody_module_css_default.moreMenu,anchor:';
const RIGHT_LIST_PATCHED = 'listClassName:GuideBody_module_css_default.moreMenu+" dshm-sidebar-more-menu",anchor:';

// ③-b：右栏 guide 的原版入口按钮，属性串一起钉住（className + aria-label + 菜单语义 +
// open 状态 + setOpen 点击），确保命中的就是那个按钮。属性插在 className 之后。
const RIGHT_TRIGGER_ANCHOR = 'className:GuideBody_module_css_default.entry,"aria-label":label,'
  + `"aria-haspopup":${CLOSE},"aria-expanded":open,onClick:()=>{setOpen(value=>!value)}`;
const RIGHT_TRIGGER_PATCHED = 'className:GuideBody_module_css_default.entry,'
  + '"data-dshm-right-guide-more-trigger":"","aria-label":label,'
  + `"aria-haspopup":${CLOSE},"aria-expanded":open,onClick:()=>{setOpen(value=>!value)}`;

// ②-a：browsePlugins 的收尾调用（全文件唯一）。
const BROWSE_ANCHOR = `ctx.get(${BT}pluginNavigation${BT})?.openList()`;

// ②-b：createPlugin 的建会话调用（全文件唯一）。
const CREATE_ANCHOR = `ctx.uiWorkspace.startSession(void 0,{agentPreset:${BT}cordis${BT},`
  + `prompt:t(${BT}createPrompt.\${region}${BT}),whenDraftExists:${BT}append${BT}})`;

/*
 * 精确「区域 + 模式」配对，只有这两种组合会接管：
 *   · 左栏行 More：`region === "sidebar"` + mode `sidebar-more`；
 *   · 右栏 guide More：`region === "rightbar"` + mode `right-guide-more`。
 * 交叉组合（sidebar+right-guide-more、rightbar+sidebar-more）一律不接管。
 */
const SURFACE_PAIR = `((region===${BT}sidebar${BT}&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===${BT}sidebar-more${BT})`
  + `||(region===${BT}rightbar${BT}&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===${BT}right-guide-more${BT}))`;

// v1 钩子（只认 sidebar 配对）的逐字副本：仅用于升级已打过的 stage。
const BROWSE_HOOK_V1 = `if(region===${BT}sidebar${BT}&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===${BT}sidebar-more${BT}`
  + `&&typeof globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__==="function"){`
  + `try{if(globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__("browse-plugins","")===true)return}catch(_dshm){}`
  + `}`;

const CREATE_HOOK_V1 = `if(region===${BT}sidebar${BT}&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__===${BT}sidebar-more${BT}`
  + `&&typeof globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__==="function"){`
  + `try{if(globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__("create-plugin",t(${BT}createPrompt.\${region}${BT}))===true)return}catch(_dshm){}`
  + `}`;

const BROWSE_HOOK = `if(${SURFACE_PAIR}`
  + `&&typeof globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__==="function"){`
  + `try{if(globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__("browse-plugins","")===true)return}catch(_dshm){}`
  + `}`;

const CREATE_HOOK = `if(${SURFACE_PAIR}`
  + `&&typeof globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__==="function"){`
  + `try{if(globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__("create-plugin",t(${BT}createPrompt.\${region}${BT}))===true)return}catch(_dshm){}`
  + `}`;

function patchOnce(source, marker, anchor, replacement, label) {
  if (source.includes(marker)) return source;
  const hits = source.split(anchor).length - 1;
  if (hits !== 1) {
    throw new Error(`[pack-core] Native plugin sidebar ${label} anchor changed: hits=${hits}, expected 1`);
  }
  return source.replace(anchor, () => replacement);
}

/*
 * 已打过 v1 的 stage：MARKER 还在，patchOnce 会直接跳过。这里按「MARKER + v1 精确字节」
 * 整段换成新钩子；换完 v1 字节消失，重跑只走 patchOnce 的标记跳过，绝不会二次插入。
 */
function upgradePatchedHook(source, marker, previous, next, label) {
  const stamped = marker + previous;
  if (!source.includes(stamped)) return source;
  if (source.split(stamped).length !== 2) {
    throw new Error(`[pack-core] Native plugin sidebar ${label} upgrade ambiguous`);
  }
  return source.replace(stamped, () => marker + next);
}

export function nativePluginSidebarMenuSource(source) {
  const withList = patchOnce(source, LIST_MARKER, LIST_ANCHOR, `${LIST_MARKER}${LIST_PATCHED}`, 'more-menu class');
  const popup = '"aria-haspopup":' + CLOSE + ',';
  return patchOnce(withList, TRIGGER_MARKER, BUTTON_ANCHOR + popup, `${TRIGGER_MARKER}${BUTTON_PATCHED}${popup}`, 'more-trigger attribute');
}

export function nativePluginSidebarRightMenuSource(source) {
  const withList = patchOnce(source, RIGHT_LIST_MARKER, RIGHT_LIST_ANCHOR, `${RIGHT_LIST_MARKER}${RIGHT_LIST_PATCHED}`, 'right more-menu class');
  return patchOnce(withList, RIGHT_TRIGGER_MARKER, RIGHT_TRIGGER_ANCHOR, `${RIGHT_TRIGGER_MARKER}${RIGHT_TRIGGER_PATCHED}`, 'right more-trigger attribute');
}

export function nativePluginSidebarEntrySource(source) {
  const upgraded = upgradePatchedHook(
    upgradePatchedHook(source, BROWSE_MARKER, BROWSE_HOOK_V1, BROWSE_HOOK, 'browse-plugins'),
    CREATE_MARKER, CREATE_HOOK_V1, CREATE_HOOK, 'create-plugin');
  const withBrowse = patchOnce(upgraded, BROWSE_MARKER, BROWSE_ANCHOR, `${BROWSE_MARKER}${BROWSE_HOOK}${BROWSE_ANCHOR}`, 'browse-plugins');
  return patchOnce(withBrowse, CREATE_MARKER, CREATE_ANCHOR, `${CREATE_MARKER}${CREATE_HOOK}${CREATE_ANCHOR}`, 'create-plugin');
}

export function patchNativePluginSidebarMore(stage, log = () => {}) {
  const targets = [
    {
      file: join(stage, nativePluginSidebarMoreFiles.sidebar),
      transform: nativePluginSidebarMenuSource,
      label: 'sidebar more menu',
      applied: '[pack-core] Native plugin sidebar hook: more menu (class + trigger)',
    },
    {
      file: join(stage, nativePluginSidebarMoreFiles.rightbar),
      transform: nativePluginSidebarRightMenuSource,
      label: 'right guide more menu',
      applied: '[pack-core] Native plugin sidebar hook: right guide more menu (class + trigger)',
    },
    {
      file: join(stage, nativePluginSidebarMoreFiles.entry),
      transform: nativePluginSidebarEntrySource,
      label: 'entry customization',
      applied: '[pack-core] Native plugin sidebar hook: entry customization (browse + create)',
    },
  ];
  let changed = false;
  for (const target of targets) {
    if (!existsSync(target.file)) {
      throw new Error(`[pack-core] Native plugin sidebar ${target.label}: missing ${target.file}`);
    }
    const source = readFileSync(target.file, 'utf8');
    const patched = target.transform(source);
    if (patched === source) continue;
    writeFileSync(target.file, patched, 'utf8');
    log(target.applied);
    changed = true;
  }
  return changed;
}

function selfTest() {
  const sidebarFixture = 'function PanelMoreMenu({open,label,setOpen,trackEntryClick}){return(0,react_jsx_runtime.jsxs)(Popover,{'
    + `${LIST_ANCHOR}someAnchor,`
    + `children:[(0,react_jsx_runtime.jsx)(${BT}button${BT},{${BUTTON_ANCHOR}"aria-haspopup":${CLOSE},`
    + `"aria-expanded":open,onClick:()=>{trackEntryClick({menu_name:${BT}more${BT},position:${BT}sidebar${BT}});`
    + 'setOpen(value=>!value)},children:label})]})}';

  const menuOnce = nativePluginSidebarMenuSource(sidebarFixture);
  assert.notEqual(menuOnce, sidebarFixture, 'more-menu anchors must be rewritten');
  assert.ok(menuOnce.includes(LIST_MARKER), 'list-class marker must be present');
  assert.ok(menuOnce.includes(TRIGGER_MARKER), 'trigger marker must be present');
  assert.ok(menuOnce.includes('moreMenu+" dshm-sidebar-more-menu"'), 'stable list class must be appended');
  assert.ok(
    menuOnce.includes('className:SidebarRoot_module_css_default.panelRow,"data-dshm-sidebar-more-trigger":""'),
    'trigger attribute must sit on the original button',
  );
  assert.equal(menuOnce.split('data-dshm-sidebar-more-trigger').length - 1, 1, 'trigger attribute must appear exactly once');
  assert.equal(nativePluginSidebarMenuSource(menuOnce), menuOnce, 'sidebar patch must be idempotent');
  assert.ok(
    menuOnce.includes('"aria-haspopup":' + CLOSE + ',"aria-expanded":open,onClick:()=>{trackEntryClick('),
    'button props must stay byte-identical around the insertion',
  );
  assert.throws(
    () => nativePluginSidebarMenuSource(sidebarFixture.replace('"aria-haspopup":' + CLOSE, '"aria-haspopup":' + BT + 'list' + BT)),
    /hits=0/, 'changed button anchor must fail loud',
  );
  assert.throws(
    () => nativePluginSidebarMenuSource(sidebarFixture + sidebarFixture),
    /hits=2/, 'duplicate sidebar anchors must fail loud',
  );

  const rightFixture = 'function GuideMoreMenu({open,label,setOpen}){return(0,react_jsx_runtime.jsxs)(Popover,{'
    + `${RIGHT_LIST_ANCHOR}someAnchor,`
    + `children:[(0,react_jsx_runtime.jsx)(${BT}button${BT},{${RIGHT_TRIGGER_ANCHOR},children:label})]})}`;

  const rightOnce = nativePluginSidebarRightMenuSource(rightFixture);
  assert.notEqual(rightOnce, rightFixture, 'right more-menu anchors must be rewritten');
  assert.ok(rightOnce.includes(RIGHT_LIST_MARKER), 'right list-class marker must be present');
  assert.ok(rightOnce.includes(RIGHT_TRIGGER_MARKER), 'right trigger marker must be present');
  assert.ok(rightOnce.includes('moreMenu+" dshm-sidebar-more-menu"'), 'right list must reuse the same stable class');
  assert.ok(
    rightOnce.includes('className:GuideBody_module_css_default.entry,"data-dshm-right-guide-more-trigger":""'),
    'right trigger attribute must sit on the original entry button',
  );
  assert.equal(rightOnce.split('data-dshm-right-guide-more-trigger').length - 1, 1, 'right trigger attribute must appear exactly once');
  assert.equal(nativePluginSidebarRightMenuSource(rightOnce), rightOnce, 'right patch must be idempotent');
  assert.ok(
    rightOnce.includes('"aria-label":label,"aria-haspopup":' + CLOSE + ',"aria-expanded":open,onClick:()=>{setOpen(value=>!value)},children:label'),
    'right button props must stay byte-identical around the insertion',
  );
  assert.throws(
    () => nativePluginSidebarRightMenuSource(rightFixture.replace('"aria-haspopup":' + CLOSE, '"aria-haspopup":' + BT + 'list' + BT)),
    /hits=0/, 'changed right trigger anchor must fail loud',
  );
  assert.throws(
    () => nativePluginSidebarRightMenuSource(rightFixture + rightFixture),
    /hits=2/, 'duplicate right anchors must fail loud',
  );

  const entryFixture = 'function EntryMenuContent({region,browsePlugins,createPlugin,t,ctx}){return(0,react_jsx_runtime.jsx)(Menu,{'
    + `browsePlugins:()=>{trackEntryClick({menu_name:${BT}plugins${BT},position:region});${BROWSE_ANCHOR}},`
    + `createPlugin:()=>{${CREATE_ANCHOR}}})}`;

  const entryOnce = nativePluginSidebarEntrySource(entryFixture);
  assert.notEqual(entryOnce, entryFixture, 'entry anchors must be rewritten');
  assert.ok(entryOnce.includes(BROWSE_MARKER), 'browse marker must be present');
  assert.ok(entryOnce.includes(CREATE_MARKER), 'create marker must be present');
  assert.equal(entryOnce.split('"browse-plugins",""').length - 1, 1, 'browse hook must be inserted once');
  assert.equal(entryOnce.split('"create-plugin",t(').length - 1, 1, 'create hook must be inserted once');
  assert.equal(nativePluginSidebarEntrySource(entryOnce), entryOnce, 'entry patch must be idempotent');
  assert.ok(entryOnce.includes(BROWSE_ANCHOR) && entryOnce.includes(CREATE_ANCHOR), 'fallback calls must stay byte-identical');
  assert.throws(
    () => nativePluginSidebarEntrySource(entryFixture.replace('?.openList()', '?.openSettings()')),
    /hits=0/, 'changed browse anchor must fail loud',
  );
  assert.throws(
    () => nativePluginSidebarEntrySource(entryFixture + entryFixture),
    /hits=2/, 'duplicate entry anchors must fail loud',
  );

  // 已打过 v1 的 stage：按 MARKER + v1 精确字节升级，且只升级一次。
  const v1Patched = 'function EntryMenuContent({region,browsePlugins,createPlugin,t,ctx}){return(0,react_jsx_runtime.jsx)(Menu,{'
    + `browsePlugins:()=>{${BROWSE_MARKER}${BROWSE_HOOK_V1}${BROWSE_ANCHOR}},`
    + `createPlugin:()=>{${CREATE_MARKER}${CREATE_HOOK_V1}${CREATE_ANCHOR}}})}`;
  const upgradedOnce = nativePluginSidebarEntrySource(v1Patched);
  assert.notEqual(upgradedOnce, v1Patched, 'v1 hooks must be upgraded');
  assert.ok(upgradedOnce.includes(BROWSE_HOOK), 'browse hook must be the exact-pair version');
  assert.ok(upgradedOnce.includes(CREATE_HOOK), 'create hook must be the exact-pair version');
  assert.ok(!upgradedOnce.includes(BROWSE_HOOK_V1), 'v1 browse hook bytes must be gone');
  assert.ok(!upgradedOnce.includes(CREATE_HOOK_V1), 'v1 create hook bytes must be gone');
  assert.equal(upgradedOnce.split(BROWSE_MARKER).length - 1, 1, 'upgrade must not duplicate the browse marker');
  assert.equal(upgradedOnce.split(CREATE_MARKER).length - 1, 1, 'upgrade must not duplicate the create marker');
  assert.equal(nativePluginSidebarEntrySource(upgradedOnce), upgradedOnce, 'upgrade must be idempotent');

  const savedMode = globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
  const savedAction = globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__;
  const runBrowse = new Function('region', 'ctx', `return()=>{${BROWSE_HOOK}${BROWSE_ANCHOR};}`);
  const runCreate = new Function('region', 't', 'ctx',
    `return()=>{${CREATE_HOOK}${CREATE_ANCHOR};}`);

  const makeCtx = () => {
    const calls = { openList: 0, startSession: 0, preset: null, prompt: null };
    const ctx = {
      get: () => ({ openList() { calls.openList += 1; } }),
      uiWorkspace: {
        startSession(_target, options) {
          calls.startSession += 1;
          calls.preset = options.agentPreset;
          calls.prompt = options.prompt;
        },
      },
    };
    return { ctx, calls };
  };
  const t = (key) => `T:${key}`;

  try {
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'sidebar-more';
    let seen = null;
    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = (action, prompt) => { seen = [action, prompt]; return true; };
    let probe = makeCtx();
    runBrowse('sidebar', probe.ctx)();
    assert.equal(probe.calls.openList, 0, 'handled browse must skip openList');
    assert.deepEqual(seen, ['browse-plugins', ''], 'browse action must receive ("browse-plugins","")');

    probe = makeCtx();
    runCreate('sidebar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 0, 'handled create must skip startSession');
    assert.deepEqual(seen, ['create-plugin', 'T:createPrompt.sidebar'], 'create action must receive the original prompt');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => false;
    probe = makeCtx();
    runBrowse('sidebar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'denied browse must fall back');
    probe = makeCtx();
    runCreate('sidebar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 1, 'denied create must fall back');
    assert.equal(probe.calls.prompt, 'T:createPrompt.sidebar', 'fallback prompt must be unchanged');
    assert.equal(probe.calls.preset, 'cordis', 'fallback preset must be unchanged');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => { throw new Error('denied'); };
    probe = makeCtx();
    runBrowse('sidebar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'throwing browse hook must fall back');
    probe = makeCtx();
    runCreate('sidebar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 1, 'throwing create hook must fall back');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => 1;
    probe = makeCtx();
    runBrowse('sidebar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'truthy-but-not-true must fall back');

    delete globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__;
    probe = makeCtx();
    runBrowse('sidebar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'missing hook must fall back');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => true;
    probe = makeCtx();
    runBrowse('conversation', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'non-sidebar region must keep the original path');
    probe = makeCtx();
    runCreate('conversation', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 1, 'non-sidebar region must keep the original create path');

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
    probe = makeCtx();
    runBrowse('sidebar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'ordinary mode must keep the original browse path');
    probe = makeCtx();
    runCreate('sidebar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 1, 'ordinary mode must keep the original create path');

    // 右栏精确配对：rightbar + right-guide-more。
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'right-guide-more';
    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = (action, prompt) => { seen = [action, prompt]; return true; };
    probe = makeCtx();
    runBrowse('rightbar', probe.ctx)();
    assert.equal(probe.calls.openList, 0, 'right-guide-more + rightbar browse must be handled');
    assert.deepEqual(seen, ['browse-plugins', ''], 'right browse action must receive ("browse-plugins","")');
    probe = makeCtx();
    runCreate('rightbar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 0, 'right-guide-more + rightbar create must be handled');
    assert.deepEqual(seen, ['create-plugin', 'T:createPrompt.rightbar'], 'right create must pass the localized rightbar prompt');

    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => false;
    probe = makeCtx();
    runCreate('rightbar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 1, 'denied right create must fall back');
    assert.equal(probe.calls.prompt, 'T:createPrompt.rightbar', 'right fallback prompt must stay localized');

    // 交叉配对一律不接管：sidebar+right-guide-more、rightbar+sidebar-more、rightbar+right-dock。
    globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = () => true;
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'sidebar-more';
    probe = makeCtx();
    runBrowse('rightbar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'rightbar under sidebar-more must keep the original browse path');
    probe = makeCtx();
    runCreate('rightbar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 1, 'rightbar under sidebar-more must keep the original create path');

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'right-guide-more';
    probe = makeCtx();
    runBrowse('sidebar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'sidebar under right-guide-more must keep the original browse path');
    probe = makeCtx();
    runCreate('sidebar', t, probe.ctx)();
    assert.equal(probe.calls.startSession, 1, 'sidebar under right-guide-more must keep the original create path');

    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'right-dock';
    probe = makeCtx();
    runBrowse('rightbar', probe.ctx)();
    assert.equal(probe.calls.openList, 1, 'rightbar under right-dock must keep the original browse path');
  } finally {
    if (savedMode === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = savedMode;
    if (savedAction === undefined) delete globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__;
    else globalThis.__DSHM_NATIVE_PLUGIN_SIDEBAR_ACTION__ = savedAction;
  }

  // 钉住文件的只读核对：在内存里走一遍 transform，不落盘。
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const recipe = join(root, 'hostcore', 'core-recipe.json');
  if (existsSync(recipe)) {
    const version = JSON.parse(readFileSync(recipe, 'utf8')).coreVersion;
    const pinnedKinds = {
      sidebar: { markers: [LIST_MARKER, TRIGGER_MARKER], transform: nativePluginSidebarMenuSource },
      rightbar: { markers: [RIGHT_LIST_MARKER, RIGHT_TRIGGER_MARKER], transform: nativePluginSidebarRightMenuSource },
      entry: { markers: [BROWSE_MARKER, CREATE_MARKER], transform: nativePluginSidebarEntrySource },
    };
    for (const [label, relative] of Object.entries(nativePluginSidebarMoreFiles)) {
      const pinned = join(root, 'dist', 'core', 'work', `dsh-core-${version}`, relative);
      if (!existsSync(pinned)) {
        console.log(`pinned ${label}: core tree absent (skipped)`);
        continue;
      }
      const kind = pinnedKinds[label];
      assert.ok(kind, `pinned ${label}: transform must be registered`);
      const source = readFileSync(pinned, 'utf8');
      const patched = kind.transform(source);
      assert.ok(kind.markers.every((marker) => patched.includes(marker)), `pinned ${label}: transform must apply`);
      if (label === 'entry') {
        assert.ok(!patched.includes(BROWSE_HOOK_V1), 'pinned entry: v1 browse hook must be upgraded');
        assert.ok(!patched.includes(CREATE_HOOK_V1), 'pinned entry: v1 create hook must be upgraded');
        assert.ok(patched.includes('rightbar'), 'pinned entry: exact rightbar pair must be present');
      }
      console.log(`pinned ${label}: anchors unique and transform OK`);
    }
  }

  console.log('self-test: transform + 10 mutation cases + 20 behavioural cases + v1 upgrade passed');
}

const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly && process.argv.includes('--self-test')) selfTest();
