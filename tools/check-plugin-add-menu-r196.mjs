#!/usr/bin/env node
/**
 * 门禁 R196（plugins.add.actions 添加菜单：第三方关闭请求 + 限高 / 内部滚动）。
 *
 * P0.1「关闭请求与回焦」：
 *   · hostcore `client.js`：添加菜单这一轮见过真菜单后菜单 DOM 消失，才 latch `closeRequested`；
 *     首帧、空槽、重绘、失败一律 false；同一挂载轮只 latch 一次，重开（重新挂载）后新请求可再生效。
 *   · 原生链路：`DesktopNativePluginSurface` 解析快照 `closeRequested` → `DesktopPluginManagerSlot`
 *     按当前 epoch 门控转发 → `DesktopPluginAddMenu` 关闭弹层并把焦点还给触发器 `desktopPluginAddMore`；
 *     表面侧 latch 去重，旧 epoch 重复请求不重放。
 *
 * P0.2「限高与内部滚动」：
 *   · 高度链路与 R193 宽度链同构：`DesktopWorkspace`（workbenchHeight 实测）→ `DesktopPluginsPane`
 *     → `DesktopPluginAddMenu`；未测量回退保守上限，已测量按原版 24vp 内扣。
 *   · 弹层限高 + 贡献项内部 `Scroll` 滚动容器；两条原生固定行不随滚动移出；Esc 仍由外层关闭。
 *
 * 用法：
 *   node tools/check-plugin-add-menu-r196.mjs             # 静态契约 + 真实 client.js 回放
 *   node tools/check-plugin-add-menu-r196.mjs --self-test # 追加合成变异体（必须逐条判红）
 *
 * 退出码：0 通过；1 判红；3 前置源码缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { selfTestNativePluginAddMenuWalk } from './lib/native-plugin-add-menu-walk.mjs';
import { selfTestNativePluginAddMenuFocus } from './lib/native-plugin-add-menu-focus.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  client: join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js'),
  surface: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets'),
  slot: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginManagerSlot.ets'),
  addMenu: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginAddMenu.ets'),
  pane: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginsPane.ets'),
  workspace: join(ROOT, 'entry', 'src', 'main', 'ets', 'pages', 'DesktopWorkspace.ets'),
  packCore: join(ROOT, 'tools', 'pack-core.mjs')
};

function loadSource(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

/** 截取缩进为 2 空格的实例方法源码（含签名与闭合花括号）；缺失时返回空串。 */
function methodText(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const bodyStart = source.indexOf('{', start);
  if (bodyStart < 0) return '';
  const end = source.indexOf('\n  }\n', bodyStart);
  if (end < 0) return '';
  return source.slice(start, end + 4);
}

// ── 静态契约判定 ────────────────────────────────────────────────────────────

/** 纯判定：sources 为各文件文本；返回问题列表。 */
export function judge(sources) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const client = sources.client;
  const surface = sources.surface;
  const slot = sources.slot;
  const addMenu = sources.addMenu;
  const pane = sources.pane;
  const workspace = sources.workspace;

  need(sources.packCore.includes("from './lib/native-plugin-add-menu-walk.mjs'") &&
    sources.packCore.includes('patchNativePluginAddMenuWalk(STAGE, log);'),
    '✗ pack-core 未接 plugins.add.actions 菜单行走候选过滤补丁（隐藏 stock 行不得参与 menuButtons）');
  need(sources.packCore.includes("from './lib/native-plugin-add-menu-focus.mjs'") &&
    sources.packCore.includes('patchNativePluginAddMenuFocus(STAGE, log);'),
    '✗ pack-core 未接隔离菜单首帧 autoFocus 重试点（首帧 display:none 时 autoFocus 落空、方向键失效）');

  // P0.1 hostcore 状态机
  need(client.includes('menuSeenOpen: false,'), '✗ client.js 缺少添加菜单「见过真菜单」状态 menuSeenOpen');
  need(client.includes('dismissed: false,'), '✗ client.js 缺少关闭请求 latch 状态 dismissed');
  need(client.includes('if (state.dismissed === true || state.menuSeenOpen === true) {\n\t\t\t\treturn { dismissed: true };'),
    '✗ client.js 添加菜单定位缺少「见过菜单后消失 ⇒ dismissed」分支（首帧不得误判）');
  need(client.includes('state.dismissed = true;'), '✗ client.js 扫描分支未 latch dismissed');
  need(client.includes('closeRequested: state.slot === \'plugins.add.actions\' && state.dismissed === true,'),
    '✗ client.js 快照 closeRequested 必须仅由 plugins.add.actions 的 latch 驱动，其它槽位不得报关闭');

  // P0.1 原生链路：表面侧 latch + 槽位 epoch 门控 + 菜单回焦
  need(surface.includes('const MANAGER_SLOT_ADD_ACTIONS: string = \'plugins.add.actions\';'),
    '✗ 表面缺少 add.actions 槽位本地常量（避免循环引用）');
  need(surface.includes('onManagerSlotClose: () => void = (): void => {};'),
    '✗ 表面缺少 onManagerSlotClose 回调 prop');
  need(surface.includes('private managerSlotCloseFired: boolean = false;'),
    '✗ 表面缺少关闭请求消费 latch（同一挂载轮只回调一次）');
  need(surface.includes('this.managerSlotCloseFired = false;'),
    '✗ 表面换槽/重挂载时未重置关闭 latch');
  need(surface.includes('snapshot.closeRequested && this.managerSlot === MANAGER_SLOT_ADD_ACTIONS &&') &&
    surface.includes('!this.managerSlotCloseFired) {'),
    '✗ 表面未按槽位 + latch 门控触发 onManagerSlotClose');
  need(surface.includes('this.managerSlotCloseFired = true;') && surface.includes('this.onManagerSlotClose();'),
    '✗ 表面触发 onManagerSlotClose 前未置位 latch');

  need(slot.includes('onManagerSlotClose: () => void = (): void => {};'),
    '✗ 槽位缺少 onManagerSlotClose prop');
  need(slot.includes('onManagerSlotClose: (): void => {') && slot.includes('this.slotCallbackCurrent(epoch)') &&
    slot.includes('this.onManagerSlotClose();'),
    '✗ 槽位转发 onManagerSlotClose 未做当前 epoch 门控（旧挂载不得关闭新菜单）');

  need(addMenu.includes('onManagerSlotClose: (): void => { this.dismissFromContribution(); }'),
    '✗ 添加菜单未把槽位关闭请求接到 dismissFromContribution');
  need(addMenu.includes('private dismissFromContribution(): void {'), '✗ 添加菜单缺少 dismissFromContribution');
  need(addMenu.includes("requestFocus('desktopPluginAddMore')"),
    '✗ 关闭后未把焦点还给触发器 desktopPluginAddMore');
  need(addMenu.includes('KeyCode.KEYCODE_ESCAPE') && addMenu.includes('private popupKey(event: KeyEvent): boolean {'),
    '✗ 添加菜单 Esc 关闭路径丢失');
  // R418：物理 Esc / 方向键在部分设备只走 onKeyEvent、另一些只走 pre-IME（同 DesktopNativePluginSurface.commandCloseRow）。
  need(addMenu.includes('.onKeyPreIme((event: KeyEvent): boolean => this.popupKey(event))') &&
    addMenu.includes('.onKeyEvent((event: KeyEvent): boolean => this.popupKey(event))'),
    '✗ 添加菜单弹层按键未同时接住 onKeyPreIme 与 onKeyEvent');
  need(addMenu.includes('private moveNativeRowFocus(step: number): boolean {') &&
    addMenu.includes('private moveNativeRowFocusEdge(toLast: boolean): boolean {') &&
    addMenu.includes('private contributionsPresent(): boolean {'),
    '✗ 添加菜单键盘边界（原生行 / 贡献区 / ArkWeb 持焦）逻辑丢失');
  // R445：原生行边界方向键必须经焦点桥转入可见贡献区首 / 末项，ArkWeb 内部按键不被原生截走。
  need(addMenu.includes('private readonly contributionFocusBridge: DesktopManagerSlotFocusBridge = new DesktopManagerSlotFocusBridge();') &&
    addMenu.includes('return this.contributionFocusBridge.focus(step);') &&
    addMenu.includes('focusBridge: this.contributionFocusBridge,'),
    '✗ 添加菜单原生边界方向键未接贡献区焦点桥（↓ / ↑ 无法进入第三方贡献项）');
  need(slot.includes('focusBridge?: DesktopManagerSlotFocusBridge = undefined;') &&
    slot.includes('focusBridge: this.focusBridge,'),
    '✗ 插件槽位未把焦点桥透传给 DesktopNativePluginSurface');

  // R445：焦点桥必须按实例记录 owner，只解绑自己的处理器；旧实例卸载不得误清新 owner。
  need(surface.includes('export class DesktopManagerSlotFocusBridge {') &&
    surface.includes('private focusOwner: Object | undefined = undefined;') &&
    surface.includes('bind(owner: Object, handler: (step: number) => boolean): void {') &&
    surface.includes('this.focusOwner = owner;') &&
    surface.includes('unbind(owner: Object): void {') &&
    surface.includes('if (this.focusOwner !== owner) { return; }') &&
    surface.includes('this.focusOwner = undefined;') &&
    surface.includes('this.focusHandler = undefined;') &&
    surface.includes('private focusHandler: ((step: number) => boolean) | undefined = undefined;'),
    '✗ 焦点桥缺少按实例 owner 绑定 / 条件解绑（旧实例卸载不得误清新 owner 的处理器）');

  // R453：贡献区边界归还原生（FIRST / LAST / RESTORE）与生命周期绑定。
  need(addMenu.includes('this.contributionFocusBridge.bindHandoff(this, (edge: number): boolean => this.focusNativeRowFromContribution(edge));') &&
    addMenu.includes('this.contributionFocusBridge.unbindHandoff(this);'),
    '✗ 添加菜单未绑定 / 解绑贡献区边界归还处理器（原生↔贡献区双向交接）');
  need(surface.includes('bindHandoff(owner: Object, handler: (edge: number) => boolean): void {') &&
    surface.includes('unbindHandoff(owner: Object): void {') &&
    surface.includes('this.handoffOwner !== owner') &&
    surface.includes('return this.handoffHandler(edge);') &&
    surface.includes("this.focusBridge.handoff(token === 'L' ? DESKTOP_MANAGER_SLOT_HANDOFF_LAST : DESKTOP_MANAGER_SLOT_HANDOFF_FIRST);"),
    '✗ 焦点桥缺少贡献区→原生归还（F/L）或按 owner 解绑');

  const appear = methodText(surface, '  aboutToAppear(): void {');
  need(appear.includes('if (this.focusBridge !== undefined && this.managerSlotMode() && !this.managerSlotProbe) {') &&
    appear.includes('this.focusBridge.bind(this, (step: number): boolean => this.focusManagerSlotContribution(step));'),
    '✗ 插件表面未在 aboutToAppear 仅对非探针 plugin-manager-slot 面按实例绑定焦点桥');
  const disappear = methodText(surface, '  aboutToDisappear(): void {');
  need(disappear.includes('if (this.focusBridge !== undefined) { this.focusBridge.unbind(this); }') &&
    disappear.includes('this.managerSlotPendingFocusStep = 0;') &&
    disappear.includes('this.managerSlotFocusSerial += 1;'),
    '✗ 插件表面 aboutToDisappear 未按实例解绑焦点桥并清空 pending / 作废旧交接');

  // R445：交接链路每一段都门控 managerSlot 非探针 + webFocusable，不触碰其它模式。
  const focusManager = methodText(surface, '  private focusManagerSlotContribution(step: number): boolean {');
  need(focusManager.includes('if (step === 0 || !this.alive || !this.managerSlotMode() || this.managerSlotProbe ||') &&
    focusManager.includes('!this.webFocusable()) { return false; }') &&
    focusManager.includes('this.managerSlotPendingFocusStep = step > 0 ? 1 : -1;') &&
    focusManager.includes('this.getUIContext().getFocusController().requestFocus(this.pageWebFocusId);') &&
    focusManager.includes('if (this.pageWebFocused) { this.consumePendingManagerSlotFocus(); }'),
    '✗ 原生边界焦点请求未门控 managerSlot 非探针 / webFocusable，或未走 requestFocus + onFocus 消费');
  const consume = methodText(surface, '  private consumePendingManagerSlotFocus(): void {');
  need(consume.includes('if (this.managerSlotPendingFocusStep === 0 || !this.alive || !this.managerSlotMode() ||') &&
    consume.includes('this.managerSlotProbe || !this.pageWebFocused || !this.webFocusable()) { return; }') &&
    consume.includes('this.managerSlotPendingFocusStep = 0;') &&
    consume.includes('setTimeout((): void => { this.runManagerSlotFocusScript(step, serial); }, 0);'),
    '✗ 待交接焦点消费未门控 managerSlot / webFocusable / Web 持焦状态');
  const runScript = methodText(surface, '  private runManagerSlotFocusScript(step: number, serial: number): void {');
  need(runScript.includes('if (!this.alive || serial !== this.managerSlotFocusSerial || !this.managerSlotMode() ||') &&
    runScript.includes('this.managerSlotProbe || !this.pageWebFocused || !this.webFocusable()) { return; }') &&
    runScript.includes('this.controller.runJavaScript(this.managerSlotFocusScript(step)).then((result: string): void => {') &&
    runScript.includes('}).catch((): void => {});'),
    '✗ 贡献区焦点脚本执行未按存活 / 世代 / managerSlot / Web 持焦状态门控');

  // R445 重点：ArkWeb 的 focusable / tabIndex 真正接到 webFocusable()，onFocus 真正消费待交接焦点，onBlur 清 pending。
  const webStart = surface.indexOf('      .focusable(this.webFocusable())');
  const webEnd = surface.indexOf('      .accessibilityLevel(this.webAccessible()', webStart);
  const webBlock = webStart >= 0 && webEnd > webStart ? surface.slice(webStart, webEnd) : '';
  need(webBlock.includes('      .focusable(this.webFocusable())\n') &&
    webBlock.includes('      .tabIndex(this.webFocusable() ? 0 : -1)\n') &&
    webBlock.includes('      .onFocus((): void => {\n        this.pageWebFocused = true;\n        this.consumePendingManagerSlotFocus();\n      })\n      .onBlur((): void => {\n        this.pageWebFocused = false;\n        this.managerSlotPendingFocusStep = 0;\n        this.managerSlotFocusSerial += 1;\n      })'),
    '✗ ArkWeb 未真实接线 focusable / tabIndex→webFocusable() 或 onFocus→consumePendingManagerSlotFocus / onBlur 清 pending');
  const webFocusable = methodText(surface, '  private webFocusable(): boolean {');
  need(webFocusable.includes('if (this.compatShadowCovering?.() === true) { return false; }') &&
    webFocusable.includes("if (this.mode === 'shell-slots') { return this.inspectorInteractive(); }") &&
    webFocusable.includes('if (this.rowProjectionMode()) { return false; }') &&
    webFocusable.includes('if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }'),
    '✗ webFocusable() 的 managerSlot 分支缺失，或改动了其它模式的可聚焦语义');

  // R460：菜单与贡献按钮必须有非零布局盒；outlet 允许 display:contents（无自身布局盒）；只接受最近 menu / outlet。
  const focusScript = methodText(surface, '  private managerSlotFocusScript(step: number): string {');
  const keyBridgeScript = methodText(surface, '  private managerSlotAddMenuKeyBridgeScript(): string {');
  const boxedContract = (body) =>
    body.includes('var boxed=function(el,allowContents){if(!el||el.nodeType!==1||el.isConnected===false||el.hidden===true)return false;') &&
    body.includes("try{if(typeof el.closest==='function'&&(el.closest('[hidden]')||el.closest('[aria-hidden=\"true\"]')))return false}catch(_){}") &&
    body.includes("if(s&&(s.visibility==='hidden'||s.display==='none'))return false;") &&
    body.includes("var contents=s?s.display==='contents':!!(el.style&&el.style.display==='contents');") &&
    body.includes('if(allowContents===true&&contents===true)return true;') &&
    body.includes("if(typeof el.getClientRects!=='function'||el.getClientRects().length===0)return false;") &&
    body.includes("if(typeof el.getBoundingClientRect==='function'){var r=el.getBoundingClientRect();") &&
    body.includes('if(!r||!(r.width>0)||!(r.height>0))return false}}catch(_){return false}return true};');
  const closestContract = (body) =>
    body.includes("var menuOf=function(el){try{return typeof el.closest==='function'?el.closest('[role=\"menu\"]'):null}catch(_){return null}};") &&
    body.includes("var outletOf=function(el){try{return typeof el.closest==='function'?el.closest('[data-slot=\"plugins.add.actions\"]'):null}catch(_){return null}};");
  const nestedContract = (body) =>
    body.includes("var nested=function(m){var p=m.parentElement;return !!(p&&typeof p.closest==='function'&&p.closest('[role=\"menu\"]'))};");
  need(boxedContract(focusScript) && closestContract(focusScript) && nestedContract(focusScript),
    '✗ 贡献区焦点脚本必须用最近 menu / outlet 并排除嵌套菜单，且菜单与按钮要求非零布局盒（hidden / aria-hidden / 不可见 / 零尺寸不得参与）');
  need(boxedContract(keyBridgeScript) && closestContract(keyBridgeScript) && nestedContract(keyBridgeScript) &&
    keyBridgeScript.includes('var findMenu=function(active){var m=menuOf(active);if(!m||!boxed(m,false)||nested(m))return null;') &&
    keyBridgeScript.includes('var o=outletOf(active);if(!o||menuOf(o)!==m||!boxed(o,true))return null;') &&
    keyBridgeScript.includes("if(typeof m.contains!=='function'||m.contains(o)!==true||typeof o.contains!=='function'||o.contains(active)!==true)return null") &&
    keyBridgeScript.includes("if(editable(b)===true)continue;if(menuOf(b)!==menu||outletOf(b)!==outlet)continue;if(!boxed(b,false))continue;") &&
    keyBridgeScript.includes("if(!item||item.isConnected===false||menuOf(item)!==menu||outletOf(item)!==outlet)continue;out.push(b)}return out};"),
    '✗ 添加菜单 DOM 按键桥必须按最近 menu / outlet 判定并排除嵌套菜单，且菜单与按钮要求非零布局盒（outlet 允许 display:contents；hidden / aria-hidden 不得参与；项必须归属当前菜单与出口）');
  need(focusScript.includes("var menus=doc.querySelectorAll('[role=\"menu\"]');") &&
    focusScript.includes("if(!m||m.isConnected===false||!boxed(m,false)||nested(m))continue;") &&
    focusScript.includes("os=m.querySelectorAll('[data-slot=\"plugins.add.actions\"]')") &&
    focusScript.includes("if(!o||menuOf(o)!==m||!boxed(o,true))continue;") &&
    focusScript.includes("if(typeof m.contains!=='function'||m.contains(o)!==true)continue") &&
    focusScript.includes('var eligible=function(b,menu,outlet){if(!b||b.isConnected===false||b.disabled===true)return false;') &&
    focusScript.includes("try{if(typeof b.getAttribute==='function'&&b.getAttribute('aria-disabled')==='true')return false}catch(_){}") &&
    focusScript.includes("if(editable(b)===true)return false;if(menuOf(b)!==menu||outletOf(b)!==outlet)return false;if(!boxed(b,false))return false;") &&
    focusScript.includes("var item=null;try{item=typeof b.closest==='function'?b.closest('[data-slot-item]'):null}catch(_){item=null}") &&
    focusScript.includes('return !!item&&item.isConnected!==false&&menuOf(item)===menu&&outletOf(item)===outlet};') &&
    focusScript.includes("var candidates=function(menu,outlet){var raw=[];try{raw=outlet.querySelectorAll('button:not(:disabled)')}catch(_){raw=[]}") &&
    focusScript.includes('var out=[];for(var i=0;i<raw.length;i++){if(eligible(raw[i],menu,outlet)===true)out.push(raw[i])}return out};') &&
    focusScript.includes('var valid=function(){return seq===globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__&&!nested(menu)&&boxed(menu,false)&&boxed(outlet,true)&&menuOf(outlet)===menu&&eligible(target,menu,outlet)};') &&
    focusScript.includes('var apply=function(){if(!valid())return false;var active=document.activeElement;') &&
    focusScript.includes("step > 0 ? 'list[0]' : 'list[list.length-1]'"),
    '✗ 贡献区焦点脚本必须精确选中含 plugins.add.actions 的非嵌套可见菜单 / 归属出口，并只取该出口内最近同属、非 hidden / aria-hidden、可见真实贡献按钮（重试帧也须复核）');

  // P0.2 限高链路 + 内部滚动（宽度公式保持 R193 不变）
  need(addMenu.includes('@Prop viewportHeight: number = 0;'), '✗ 添加菜单缺少 viewportHeight prop');
  need(addMenu.includes('private popupMaxHeight(): number {'), '✗ 添加菜单缺少弹层限高方法 popupMaxHeight');
  need(addMenu.includes('Math.max(ADD_MENU_MIN_HEIGHT, Math.floor(this.viewportHeight - ADD_MENU_VIEWPORT_INSET))'),
    '✗ 弹层限高未按实测高度扣原版 24vp 内边距');
  need(addMenu.includes('private contributionMaxHeight(): number {'), '✗ 添加菜单缺少贡献滚动区上限 contributionMaxHeight');
  need(addMenu.includes('Scroll(this.addMenuScroller)'), '✗ 贡献长列表缺少内部滚动容器 Scroll');
  need(addMenu.includes('Math.max(1, Math.min(320, this.viewportWidth - 48))'),
    '✗ R193 宽度公式被改动（min(320, viewportWidth-48) 且保留小数）');

  need(pane.includes('@Prop viewportHeight: number = 0;'), '✗ 插件面板缺少 viewportHeight prop');
  need(pane.includes('viewportHeight: this.viewportHeight,'), '✗ 插件面板未把 viewportHeight 透传给添加菜单');
  need(workspace.includes('viewportHeight: this.workbenchHeight,'),
    '✗ 工作台根未把实测 workbenchHeight 透传给插件面板');

  return problems;
}

// ── 极简假 DOM + 真实 client.js 装载回放 ─────────────────────────────────────

function parseSelector(selector) {
  const groups = [];
  for (const raw of String(selector).split(',')) {
    const text = raw.trim();
    if (!text) continue;
    const cond = { tag: null, id: null, classes: [], attrs: [] };
    let i = 0; let ok = true;
    while (i < text.length) {
      const ch = text[i]; const rest = text.slice(i);
      let m;
      if (ch === '[') {
        m = /^\[([^\]="']+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
        if (!m) { ok = false; break; }
        cond.attrs.push({ name: m[1], value: m[2] ?? m[3] ?? m[4] }); i += m[0].length;
      } else if (ch === '#') {
        m = /^#([\w-]+)/.exec(rest); if (!m) { ok = false; break; }
        cond.id = m[1]; i += m[0].length;
      } else if (ch === '.') {
        m = /^\.([\w-]+)/.exec(rest); if (!m) { ok = false; break; }
        cond.classes.push(m[1]); i += m[0].length;
      } else if (/^[a-zA-Z]/.test(ch)) {
        m = /^([a-zA-Z][\w-]*)/.exec(rest); cond.tag = m[1].toLowerCase(); i += m[0].length;
      } else { ok = false; break; }
    }
    if (ok) groups.push(cond);
  }
  return groups;
}

function matchesNode(node, groups) {
  if (!node || typeof node.getAttribute !== 'function') return false;
  const tag = String(node.tagName ?? '').toLowerCase();
  return groups.some((g) => {
    if (g.tag !== null && tag !== g.tag) return false;
    if (g.id !== null && node.getAttribute('id') !== g.id) return false;
    if (g.classes.length && !String(node.getAttribute('class') ?? '').split(/\s+/).every((c) => g.classes.includes(c))) return false;
    return g.attrs.every((a) => node.getAttribute(a.name) !== null && (a.value === undefined || node.getAttribute(a.name) === a.value));
  });
}

function makeElement(entries = [], tag = 'div', opts = {}) {
  const attrs = new Map(entries);
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    children: [],
    parentElement: null,
    parentNode: null,
    style: { getPropertyValue: () => '', setProperty: () => {}, removeProperty: () => '' },
    dataset: {},
    textContent: '',
    click: opts.click ?? (() => {}),
    getAttribute: (n) => (attrs.has(n) ? attrs.get(n) : null),
    setAttribute: (n, v) => attrs.set(n, String(v)),
    removeAttribute: (n) => attrs.delete(n),
    hasAttribute: (n) => attrs.has(n),
    appendChild(child) {
      if (child.parentElement) child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
      node.children.push(child); child.parentElement = node; child.parentNode = node; return child;
    },
    removeChild(child) {
      node.children = node.children.filter((c) => c !== child);
      child.parentElement = null; child.parentNode = null; return child;
    },
    closest(sel) {
      const g = parseSelector(sel); let cur = node;
      while (cur) { if (matchesNode(cur, g)) return cur; cur = cur.parentElement; }
      return null;
    },
    matches(sel) { return matchesNode(node, parseSelector(sel)); },
    querySelectorAll(sel) {
      const g = parseSelector(sel); const out = [];
      const walk = (el) => { for (const c of el.children) { if (matchesNode(c, g)) out.push(c); walk(c); } };
      walk(node); return out;
    },
    querySelector(sel) { const l = node.querySelectorAll(sel); return l[0] ?? null; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 120, height: 72, bottom: 72, right: 120 }),
    checkVisibility: () => true,
    computedStyleMap: () => new Map([['height', '72px']]),
    get firstElementChild() { return node.children[0] ?? null; },
    get lastElementChild() { return node.children[node.children.length - 1] ?? null; }
  };
  Object.defineProperty(node, 'isConnected', { get: () => true });
  return node;
}

/** 装载真实 client.js；返回宿主桥 `api`、body 与装载错误。 */
function boot(source, options = {}) {
  const html = makeElement([], 'html');
  const body = makeElement([], 'body');
  html.appendChild(body);
  const react = {
    createElement: (t, p, ...c) => ({ t, p, c }),
    useReducer: () => [0, () => {}],
    useEffect: (f) => f(),
    useCallback: (c) => c,
    useMemo: (c) => c()
  };
  let apply;
  const sandbox = {
    __ModuleLoader__: { load: (item) => { apply = item.factory(() => react).apply; } },
    __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'plugin-manager-slot',
    __DSHM_NATIVE_PLUGIN_MANAGER_SLOT__: { slot: 'plugins.add.actions', target: 'add', probe: false },
    document: {
      documentElement: html, head: { appendChild: () => {}, removeChild: () => {} }, body,
      createElement: (t) => makeElement([], t),
      querySelector: (s) => html.querySelector(s),
      querySelectorAll: (s) => html.querySelectorAll(s),
      getElementById: (id) => html.querySelector(`#${id}`)
    },
    Event, innerWidth: 1200, innerHeight: 800,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setTimeout: () => 0, clearTimeout: () => {}, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}
  };
  sandbox.window = sandbox;
  let error;
  try {
    runInNewContext(source, sandbox, { timeout: 5000 });
    if (typeof apply === 'function') {
      apply({
        effect: (start) => { const stop = start(); return typeof stop === 'function' ? stop : undefined; },
        slots: { entriesOfSlot: () => [], entries: () => [], subscribe: () => () => {}, register: () => () => {}, inject: (_n, run) => run() },
        layout: { selectPanel: () => {}, selectMainPanel: () => {} },
        locale: { t: (v) => String(v) }
      });
    }
  } catch (caught) { error = caught instanceof Error ? caught.message : String(caught); }
  if (options.triggerThrow === true) {
    const trigger = makeElement([['aria-haspopup', 'menu']], 'button', { click: () => { throw new Error('boom'); } });
    body.appendChild(trigger);
  }
  return { api: sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, body, error };
}

function makeMenu() {
  const menu = makeElement([['role', 'menu']], 'div');
  const stock = makeElement([['role', 'menuitem']], 'button');
  const outlet = makeElement([['data-slot', 'plugins.add.actions']], 'div');
  const item = makeElement([['data-slot-item', '']], 'button');
  item.textContent = '贡献项';
  outlet.appendChild(item); menu.appendChild(stock); menu.appendChild(outlet);
  return menu;
}

/** 回放真实状态机；返回 { records, failed }。 */
export function replayChecks(source) {
  const records = [];
  const record = (name, ok, detail = '') => { records.push({ name, ok: ok === true, detail }); };

  // 首帧：菜单未出现 → 不关闭
  {
    const b = boot(source);
    record('首帧装载不抛错', b.error === undefined, b.error ?? '');
    const s = b.api.snapshot();
    record('首帧 closeRequested=false', s.closeRequested === false, `closeRequested=${s.closeRequested}`);
  }
  // 菜单打开带贡献 → 不关闭且 ready
  {
    const b = boot(source);
    b.body.appendChild(makeMenu());
    const s = b.api.snapshot();
    record('菜单打开 closeRequested=false', s.closeRequested === false, `closeRequested=${s.closeRequested}`);
    record('菜单打开 ready=true', s.ready === true, `ready=${s.ready}`);
  }
  // 见过菜单后消失 → 关闭一次；重复轮询保持 true（幂等，原生 latch 只回调一次）
  {
    const b = boot(source);
    const menu = makeMenu(); b.body.appendChild(menu);
    b.api.snapshot();
    b.body.removeChild(menu);
    const s3 = b.api.snapshot();
    record('菜单消失 closeRequested=true', s3.closeRequested === true, `closeRequested=${s3.closeRequested}`);
    const s4 = b.api.snapshot();
    record('重复轮询 closeRequested 仍 true', s4.closeRequested === true, `closeRequested=${s4.closeRequested}`);
  }
  // 空槽：菜单在、出口无贡献 → 不关闭
  {
    const b = boot(source);
    const menu = makeElement([['role', 'menu']], 'div');
    menu.appendChild(makeElement([['role', 'menuitem']], 'button'));
    b.body.appendChild(menu);
    const s = b.api.snapshot();
    record('空槽 closeRequested=false', s.closeRequested === false, `closeRequested=${s.closeRequested}`);
  }
  // 失败：触发器点击抛错 → 不关闭
  {
    const b = boot(source, { triggerThrow: true });
    const s = b.api.snapshot();
    record('失败不关闭 closeRequested=false', s.closeRequested === false, `closeRequested=${s.closeRequested} error=${s.error}`);
  }
  // 重绘：菜单一直在两帧 → 不关闭
  {
    const b = boot(source);
    b.body.appendChild(makeMenu());
    b.api.snapshot();
    const s = b.api.snapshot();
    record('重绘保持打开 closeRequested=false', s.closeRequested === false, `closeRequested=${s.closeRequested}`);
  }
  // 重开：新挂载轮再次关闭 → 可再次生效
  {
    const b1 = boot(source); const m1 = makeMenu(); b1.body.appendChild(m1);
    b1.api.snapshot(); b1.body.removeChild(m1);
    const first = b1.api.snapshot().closeRequested;
    const b2 = boot(source); const m2 = makeMenu(); b2.body.appendChild(m2);
    b2.api.snapshot(); b2.body.removeChild(m2);
    const second = b2.api.snapshot().closeRequested;
    record('重开后可再次关闭', first === true && second === true, `first=${first} second=${second}`);
  }

  const failed = records.filter((r) => !r.ok).length;
  return { records, failed };
}

// ── 自检：合成变异体必须判红 ─────────────────────────────────────────────────

function selfTestMutations(sources) {
  const mutations = [];
  const push = (name, patch) => { mutations.push({ name, patch }); };

  // ① 快照关闭请求不做槽位门控：首帧就该报关闭 → 回放判红
  push('closeRequested 去掉 add.actions 槽位门控', (src) => src.replace(
    "closeRequested: state.slot === 'plugins.add.actions' && state.dismissed === true,",
    'closeRequested: true,'));

  // ② 表面去掉消费 latch：静态契约判红
  push('表面去掉关闭请求消费 latch', (src) => src.replace(
    'private managerSlotCloseFired: boolean = false;',
    'private managerSlotCloseUnused: boolean = false;'));

  // ③ 菜单丢失 viewportHeight 链路：静态契约判红
  push('添加菜单丢失 viewportHeight prop', (src) => src.replace(
    '  @Prop viewportHeight: number = 0;\n', ''));

  // ④ 宽度公式被改：静态契约判红
  push('R193 宽度公式被改动', (src) => src.replace(
    'Math.max(1, Math.min(320, this.viewportWidth - 48))',
    'Math.max(1, Math.min(360, this.viewportWidth - 32))'));

  // ⑤ 弹层丢掉 onKeyEvent 路径（只剩 pre-IME）：静态契约判红
  push('添加菜单弹层去掉 onKeyEvent 按键路径', (src) => src.replace(
    '      .onKeyEvent((event: KeyEvent): boolean => this.popupKey(event))\n', ''));

  // ⑥ 打包未接入 menuButtons 候选过滤：静态契约判红
  push('pack-core 去掉 add-menu walk 补丁调用', (src) => src.replace(
    'patchNativePluginAddMenuWalk(STAGE, log);\n', ''));

  // ⑦ 打包未接入隔离菜单首帧 autoFocus 重试点：静态契约判红
  push('pack-core 去掉 add-menu focus 补丁调用', (src) => src.replace(
    'patchNativePluginAddMenuFocus(STAGE, log);\n', ''));

  // ⑧ R445：原生边界方向键不再交给贡献区焦点桥 → 静态契约判红
  push('添加菜单原生边界方向键不转交贡献区', (src) => src.replace(
    'return this.contributionFocusBridge.focus(step);', 'return false;'));

  // ⑨ R445：Web 获焦后不聚焦首项（DOM 留在 body）→ 静态契约判红
  push('插件表面 Web onFocus 不消费待交接焦点', (src) => src.replace(
    'this.pageWebFocused = true;\n        this.consumePendingManagerSlotFocus();',
    'this.pageWebFocused = true;'));

  // ⑩ R445/R460/R469：焦点脚本不过滤隐藏 / 零尺寸贡献行 → 行为自检判红
  push('贡献区焦点脚本不过滤隐藏 / 零尺寸行', (src) => src
    .replaceAll('if(!boxed(b,false))continue;', '')
    .replaceAll('if(!boxed(b,false))return false;', ''));

  // ⑪ R445：向下边界选到末项 → 行为自检判红
  push('贡献区焦点脚本方向首末颠倒', (src) => src.replace(
    "step > 0 ? 'list[0]' : 'list[list.length-1]'",
    "step > 0 ? 'list[list.length-1]' : 'list[0]'"));

  // ⑫ R445：aboutToDisappear 忘记解绑焦点桥 → 静态契约判红
  push('插件表面 aboutToDisappear 不解绑焦点桥', (src) => src.replace(
    '    if (this.focusBridge !== undefined) { this.focusBridge.unbind(this); }\n', ''));

  // ⑬ R445：解绑不校验 owner，旧实例会清掉新 owner → 静态契约判红
  push('焦点桥解绑不校验 owner', (src) => src.replace(
    '    if (this.focusOwner !== owner) { return; }\n', ''));

  // ⑭ R445：aboutToDisappear 不清 pending / 不作废旧交接 → 静态契约判红
  push('插件表面 aboutToDisappear 未清空待交接焦点', (src) => src.replace(
    '    this.managerSlotPendingFocusStep = 0;\n    this.managerSlotFocusSerial += 1;\n    this.resetManagerSlotAddMenuKeyState();\n    this.alive = false;',
    '    this.resetManagerSlotAddMenuKeyState();\n    this.alive = false;'));

  // ⑮ R445/R460/R469：焦点脚本不再限定可见菜单（零尺寸 / 隐藏 / 嵌套菜单也参与）→ 静态契约 / 行为自检判红
  push('贡献区焦点脚本不再限定可见菜单', (src) => src.replaceAll(
    'if(!m||m.isConnected===false||!boxed(m,false)||nested(m))continue;',
    'if(!m||m.isConnected===false)continue;'));

  // ⑯ R445/R460：焦点脚本从整张菜单取按钮而不是插件出口 → 静态契约判红
  push('贡献区焦点脚本从整张菜单取按钮', (src) => src.replaceAll(
    "raw=outlet.querySelectorAll('button:not(:disabled)')",
    "raw=menu.querySelectorAll('button:not(:disabled)')"));

  // ⑰ R445/R460：焦点脚本不再要求按钮属于真实贡献项 → 行为自检 / 静态契约判红
  push('贡献区焦点脚本不校验真实贡献项', (src) => src.replaceAll(
    "var item=null;try{item=typeof b.closest==='function'?b.closest('[data-slot-item]'):null}catch(_){item=null}",
    'var item={isConnected:true};'));

  // ⑱ R445：ArkWeb 的 focusable 不再接 webFocusable() → 静态契约判红
  push('ArkWeb focusable 未接 webFocusable()', (src) => src.replace(
    '.focusable(this.webFocusable())', '.focusable(true)'));

  // ⑲ R445：webFocusable() 的 managerSlot 分支被改坏 → 静态契约判红
  push('webFocusable managerSlot 分支缺失', (src) => src.replace(
    'if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }\n    if (this.shellSlotMode()) { return this.bodyReady; }\n    // 原位通道：',
    'if (this.managerSlotMode()) { return false; }\n    if (this.shellSlotMode()) { return this.bodyReady; }\n    // 原位通道：'));

  // ⑳ R453：贡献区归还首末方向颠倒 → 行为回放判红
  push('贡献区归还方向首末颠倒', (src) => src.replace(
    'edge === DESKTOP_MANAGER_SLOT_HANDOFF_LAST ? ids[ids.length - 1] : ids[0]',
    'edge === DESKTOP_MANAGER_SLOT_HANDOFF_LAST ? ids[0] : ids[ids.length - 1]'));

  // ㉑ R453：贡献区归还不校验关闭 / 不可用 → 行为回放判红
  push('贡献区归还不校验弹层关闭或不可用', (src) => src.replace(
    '  private focusNativeRowFromContribution(edge: number): boolean {\n    if (!this.open || !this.canAdd) { return false; }\n',
    '  private focusNativeRowFromContribution(edge: number): boolean {\n'));

  // ㉒ R453：禁用创作者行仍被当作可聚焦原生行 → 行为回放判红
  push('禁用创作者行仍参与原生行与归还落点', (src) => src.replace(
    "if (this.creator === DesktopPluginCreatorState.AVAILABLE) { ids.push('desktopPluginAddCreator'); }",
    "ids.push('desktopPluginAddCreator');"));

  // ㉓ R453：归还处理器未绑定也返回成功 → 行为回放判红
  push('归还处理器未绑定也返回成功', (src) => src.replace(
    'if (this.handoffHandler === undefined) { return false; }',
    'if (this.handoffHandler === undefined) { return true; }'));

  // ㉔ R453：归还处理器解绑不校验 owner → 行为回放判红
  push('归还处理器解绑不校验 owner', (src) => src.replace(
    'if (this.handoffOwner !== owner) { return; }\n', ''));

  // ㉕ R453：添加菜单生命周期不绑定归还处理器 → 静态契约判红
  push('添加菜单未绑定贡献区归还处理器', (src) => src.replace(
    'this.contributionFocusBridge.bindHandoff(this, (edge: number): boolean => this.focusNativeRowFromContribution(edge));', ''));

  // ㉖ R460：不再校验 getBoundingClientRect 非零宽高（零尺寸菜单 / 按钮会被误当可见）→ 静态契约 / 行为自检判红
  push('R460 非零布局盒校验被去掉', (src) => src.replaceAll(
    'if(!r||!(r.width>0)||!(r.height>0))return false',
    'if(false)return false'));

  // ㉗ R460：outlet display:contents 不再放行 → 静态契约 / 行为自检判红
  push('R460 outlet 不再允许 display:contents', (src) => src.replaceAll(
    'if(allowContents===true&&contents===true)return true;', ''));

  // ㉘ R460：不再按最近 menu / outlet 判定（退化为首个 menu）→ 静态契约 / 行为自检判红
  push('R460 不再按最近 menu 判定归属', (src) => src.replaceAll(
    "var menuOf=function(el){try{return typeof el.closest==='function'?el.closest('[role=\"menu\"]'):null}catch(_){return null}};",
    "var menuOf=function(el){try{return document.querySelector('[role=\"menu\"]')}catch(_){return null}};"));

  // ㉙ R460：不再按最近 outlet 判定归属（退化为首个 outlet）→ 静态契约 / 行为自检判红
  push('R460 不再按最近 outlet 判定归属', (src) => src.replaceAll(
    "var outletOf=function(el){try{return typeof el.closest==='function'?el.closest('[data-slot=\"plugins.add.actions\"]'):null}catch(_){return null}};",
    "var outletOf=function(el){try{return document.querySelector('[data-slot=\"plugins.add.actions\"]')}catch(_){return null}};"));

  // ㉚ R469：boxed 不再排除 hidden DOM 属性 → 行为自检 / 静态契约判红
  push('R469 hidden 属性不再排除', (src) => src.replaceAll(
    'if(!el||el.nodeType!==1||el.isConnected===false||el.hidden===true)return false;',
    'if(!el||el.nodeType!==1||el.isConnected===false)return false;'));

  // ㉛ R469：boxed 不再排除祖先 [hidden] / aria-hidden → 行为自检 / 静态契约判红
  push('R469 aria-hidden 祖先不再排除', (src) => src.replaceAll(
    "try{if(typeof el.closest==='function'&&(el.closest('[hidden]')||el.closest('[aria-hidden=\"true\"]')))return false}catch(_){}",
    "try{if(typeof el.closest==='function'&&el.closest('[hidden]'))return false}catch(_){}"));

  // ㉜ R469：焦点脚本接受嵌套菜单（nearest 判定被削弱）→ 行为自检 / 静态契约判红
  push('R469 焦点脚本接受嵌套菜单', (src) => src.replaceAll(
    'if(!m||m.isConnected===false||!boxed(m,false)||nested(m))continue;',
    'if(!m||m.isConnected===false||!boxed(m,false))continue;'));

  // ㉝ R469：按键桥接受嵌套菜单 → 静态契约判红
  push('R469 按键桥接受嵌套菜单', (src) => src.replaceAll(
    'if(!m||!boxed(m,false)||nested(m))return null;',
    'if(!m||!boxed(m,false))return null;'));

  // ㉞ R469：焦点脚本出口归属不再校验最近 menu → 静态契约判红
  push('R469 焦点脚本出口归属不再校验最近 menu', (src) => src.replaceAll(
    'if(!o||menuOf(o)!==m||!boxed(o,true))continue;',
    'if(!o||o.isConnected===false||!boxed(o,true))continue;'));

  // ㉟ R469：按键桥出口归属不再校验最近 menu → 静态契约判红
  push('R469 按键桥出口归属不再校验最近 menu', (src) => src.replaceAll(
    'var o=outletOf(active);if(!o||menuOf(o)!==m||!boxed(o,true))return null;',
    'var o=outletOf(active);if(!o||o.isConnected===false||!boxed(o,true))return null;'));

  // ㊱ R469：焦点脚本贡献项不再校验菜单 / 出口归属 → 静态契约判红
  push('R469 焦点脚本贡献项不再校验归属', (src) => src.replaceAll(
    'return !!item&&item.isConnected!==false&&menuOf(item)===menu&&outletOf(item)===outlet};',
    'return !!item&&item.isConnected!==false};'));

  // ㊲ R469：按键桥贡献项不再校验菜单 / 出口归属 → 静态契约判红
  push('R469 按键桥贡献项不再校验归属', (src) => src.replaceAll(
    'if(!item||item.isConnected===false||menuOf(item)!==menu||outletOf(item)!==outlet)continue;out.push(b)}return out};',
    'if(!item||item.isConnected===false)continue;out.push(b)}return out};'));

  // ㊳ R469：重试帧不复核目标有效性（等待期间变 hidden 仍抢焦）→ 行为自检 / 静态契约判红
  push('R469 重试帧不复核目标有效性', (src) => src.replaceAll(
    'var apply=function(){if(!valid())return false;var active=document.activeElement;',
    'var apply=function(){var active=document.activeElement;'));

  const results = [];
  for (const mutation of mutations) {
    const next = { ...sources };
    for (const key of Object.keys(next)) {
      next[key] = mutation.patch(next[key]);
    }
    const problems = judge(next);
    const replay = replayChecks(next.client);
    const handoff = selfTestNativeContributionHandoff(next);
    const red = problems.length > 0 || replay.failed > 0 || handoff.problems.length > 0;
    results.push({ name: mutation.name, red, problems, replayFailed: replay.failed + handoff.problems.length, handoffFailed: handoff.problems.length });
  }
  return results;
}

/** R453 行为回放：从真实 DesktopPluginAddMenu.ets 与 FocusBridge 抽取方法，验证原生↔贡献区首尾交接及失效边界。 */
export function selfTestNativeContributionHandoff(sources) {
  const problems = [];
  let cases = 0;
  const check = (cond, name) => { cases += 1; if (!cond) problems.push(name); };
  const addMenu = sources.addMenu;
  const surface = sources.surface;
  const signatures = [
    '  private nativeRowIds(): string[] {',
    '  private requestRowFocus(id: string): boolean {',
    '  private contributionsPresent(): boolean {',
    '  private noteKeyboardNavigation(): void {',
    '  private focusRowEnter(id: string, enabled: boolean): void {',
    '  private focusRowLeave(id: string): void {',
    '  private moveNativeRowFocus(step: number): boolean {',
    '  private moveNativeRowFocusEdge(toLast: boolean): boolean {',
    '  private focusNativeRowFromContribution(edge: number): boolean {',
    '  private close(): void {'
  ];
  const methods = signatures.map((sig) => methodText(addMenu, sig).replace(/^  private\s+/gm, '  '));
  const bridgeStart = surface.indexOf('export class DesktopManagerSlotFocusBridge {');
  const bridgeEnd = bridgeStart >= 0 ? surface.indexOf('\n}', bridgeStart) : -1;
  if (methods.some((m) => m.length === 0) || bridgeEnd < 0) {
    return { cases, problems: ['原生↔贡献区交接回放无法提取真实方法 / FocusBridge'] };
  }
  const bridge = surface.slice(bridgeStart, bridgeEnd + 2).replace(/^export\s+/, '');
  const fixtureSource = [
    'const DesktopPluginCreatorState = { CHECKING: 0, AVAILABLE: 1, UNAVAILABLE: 2, MISSING: 3 };',
    'const DESKTOP_MANAGER_SLOT_HANDOFF_FIRST = 1; const DESKTOP_MANAGER_SLOT_HANDOFF_LAST = 2; const DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE = 3;',
    bridge,
    'class F {',
    '  open = true; canAdd = true; keyboard = false; revision = 0; focusTimer = -1;',
    "  hoverRow = ''; focusRow = ''; focusedRowKey = ''; lastNativeRowKey = '';",
    '  hasContributions = false; contributionsEnabled = true; creator = 1; calls = [];',
    '  contributionFocusBridge = new DesktopManagerSlotFocusBridge();',
    '  getUIContext() { return { getFocusController: () => ({ requestFocus: (id) => this.deliverFocus(id) }) }; }',
    "  deliverFocus(id) { this.calls.push(id); this.focusRowEnter(id, id === 'desktopPluginAddInstall' || this.creator === DesktopPluginCreatorState.AVAILABLE); }",
    ...methods,
    '}',
    'F;'
  ].join('\n');
  let Fixture;
  try {
    Fixture = runInNewContext(stripTypeScriptTypes(fixtureSource, { mode: 'strip' }), {});
  } catch (error) {
    return { cases, problems: ['原生↔贡献区交接回放装载失败：' + (error instanceof Error ? error.message : String(error))] };
  }
  const make = (overrides = {}) => Object.assign(new Fixture(), overrides);
  const bindFocus = (f, result = true) => {
    const steps = [];
    f.contributionFocusBridge.bind(f, (step) => { steps.push(step); return result; });
    return steps;
  };
  const bindHandoff = (f) => {
    f.contributionFocusBridge.bindHandoff(f, (edge) => f.focusNativeRowFromContribution(edge));
  };
  try {
    // 原生 → 插件：末行 ↓ 交插件首项，首行 ↑ 交插件末项。
    let f = make({ hasContributions: true, focusedRowKey: 'desktopPluginAddCreator' });
    let steps = bindFocus(f);
    check(f.moveNativeRowFocus(1) === true && steps.join() === '1' && f.calls.length === 0,
      '原生末行 ↓ 未把 +1 交给贡献区首项');
    f = make({ hasContributions: true, focusedRowKey: 'desktopPluginAddInstall' });
    steps = bindFocus(f);
    check(f.moveNativeRowFocus(-1) === true && steps.join() === '-1' && f.calls.length === 0,
      '原生首行 ↑ 未把 -1 交给贡献区末项');
    // 禁用创作者行时原生末行退化为 install，两个方向仍交贡献区。
    f = make({ hasContributions: true, creator: 0, focusedRowKey: 'desktopPluginAddInstall' });
    steps = bindFocus(f);
    const downDisabled = f.moveNativeRowFocus(1) === true && steps.join() === '1' && f.calls.length === 0;
    f = make({ hasContributions: true, creator: 0, focusedRowKey: 'desktopPluginAddInstall' });
    steps = bindFocus(f);
    check(downDisabled && f.moveNativeRowFocus(-1) === true && steps.join() === '-1' && f.calls.length === 0,
      '禁用创作者行时有贡献的边界方向键未跳过禁用行交给贡献区');
    // End 有贡献落插件末项；贡献开关关闭时不得因残留高度交接，应恢复原生环绕。
    f = make({ hasContributions: true, focusedRowKey: 'desktopPluginAddInstall' });
    steps = bindFocus(f);
    check(f.moveNativeRowFocusEdge(true) === true && steps.join() === '-1' && f.calls.length === 0,
      'End 有贡献时未交贡献区末项');
    f = make({ hasContributions: true, contributionsEnabled: false, focusedRowKey: 'desktopPluginAddCreator' });
    steps = bindFocus(f);
    check(f.moveNativeRowFocus(1) === true && steps.length === 0 && f.calls.join() === 'desktopPluginAddInstall',
      '贡献开关关闭后仍因残留高度走交接而非原生环绕');

    // 插件 → 原生：FIRST / LAST / RESTORE，禁用创作者行时末行回退 install。
    f = make({ creator: 1 }); bindHandoff(f);
    check(f.contributionFocusBridge.handoff(1) === true && f.calls.join() === 'desktopPluginAddInstall',
      '插件首项边界未归还原生首行');
    f = make({ creator: 1 }); bindHandoff(f);
    check(f.contributionFocusBridge.handoff(2) === true && f.calls.join() === 'desktopPluginAddCreator',
      '插件末项边界未归还原生末个可用行');
    f = make({ creator: 0 }); bindHandoff(f);
    check(f.contributionFocusBridge.handoff(2) === true && f.calls.join() === 'desktopPluginAddInstall',
      '禁用创作者行时插件末项归还未跳过禁用行');
    f = make({ creator: 1, focusedRowKey: 'desktopPluginAddInstall' });
    f.moveNativeRowFocus(1); f.calls.length = 0; bindHandoff(f);
    check(f.contributionFocusBridge.handoff(3) === true && f.calls.join() === 'desktopPluginAddCreator',
      'RESTORE 未退回进入贡献区前的原生行');
    f = make({ creator: 0, lastNativeRowKey: 'desktopPluginAddCreator' }); bindHandoff(f);
    check(f.contributionFocusBridge.handoff(3) === true && f.calls.join() === 'desktopPluginAddInstall',
      'RESTORE 失效原生行未跳过禁用行回退首行');

    // 失效负例：未绑定 / 关闭 / canAdd=false / 旧 owner 解绑不得回焦。
    f = make();
    check(f.contributionFocusBridge.handoff(1) === false && f.calls.length === 0,
      '归还处理器未绑定时仍返回成功');
    f = make({ creator: 1 }); bindHandoff(f); f.close();
    check(f.contributionFocusBridge.handoff(2) === false && f.contributionFocusBridge.handoff(3) === false && f.calls.length === 0,
      '关闭后贡献区归还未失效并请求焦点');
    f = make({ canAdd: false }); bindHandoff(f);
    check(f.contributionFocusBridge.handoff(1) === false && f.calls.length === 0,
      'canAdd=false 时贡献区归还未失效');
    f = make(); const ownerA = {}; const ownerB = {}; const seen = [];
    f.contributionFocusBridge.bindHandoff(ownerA, () => { seen.push('A'); return true; });
    f.contributionFocusBridge.bindHandoff(ownerB, (edge) => { seen.push('B' + edge); return true; });
    f.contributionFocusBridge.unbindHandoff(ownerA);
    const ownerKept = f.contributionFocusBridge.handoff(1) === true && seen.join(',') === 'B1';
    f.contributionFocusBridge.unbindHandoff(ownerB);
    check(ownerKept && f.contributionFocusBridge.handoff(1) === false && seen.join(',') === 'B1',
      '归还处理器解绑未按 owner 隔离或解绑后仍生效');
  } catch (error) {
    problems.push('原生↔贡献区交接回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return { cases, problems };
}

/** R445 行为自检：从真实 DesktopNativePluginSurface 提取贡献区焦点脚本，用最小 DOM 替身验证。 */
export function selfTestMixedEntryBoundary(sources) {
  const src = sources.surface;
  const sig = '  private managerSlotFocusScript(step: number): string {';
  const start = src.indexOf(sig);
  if (start < 0) throw new Error('managerSlotFocusScript missing');
  const bodyStart = src.indexOf('{', start) + 1;
  const bodyEnd = src.indexOf('\n  }\n', bodyStart);
  if (bodyEnd < 0) throw new Error('managerSlotFocusScript end missing');
  const body = src.slice(bodyStart, bodyEnd).replace('const pick: string =', 'const pick =');
  const makeScript = new Function('step', body);
  const runScript = (step) => new Function(`return ${makeScript(step)}`)();

  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSeq = globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  let cases = 0;
  const ok = (cond, name) => {
    if (!cond) throw new Error(`case failed: ${name}`);
    cases += 1;
  };
  // R460 伪 DOM：补全 getBoundingClientRect / getClientRects / 最近祖先 closest / contains / querySelectorAll 等，
  // 让真实焦点脚本在“零尺寸菜单 / 按钮、display:contents outlet、嵌套 menu / outlet”下得到与 ArkWeb 一致的结果。
  const matchesSelector = (el, selector) => {
    if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return false;
    return String(selector).split(',').some((raw) => {
      let text = raw.trim();
      if (!text) return false;
      if (text.includes(':not(:disabled)')) {
        if (el.disabled === true) return false;
        text = text.replace(':not(:disabled)', '');
      }
      const tagMatch = /^[a-zA-Z][\w-]*/.exec(text);
      if (tagMatch) {
        if (String(el.tagName ?? '').toLowerCase() !== tagMatch[0].toLowerCase()) return false;
        text = text.slice(tagMatch[0].length);
      }
      const attrRe = /\[([^\]="']+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
      let consumed = 0;
      let m;
      while ((m = attrRe.exec(text)) !== null) {
        consumed += m[0].length;
        const actual = el.getAttribute(m[1]);
        if (actual === null) return false;
        const wanted = m[2] ?? m[3] ?? m[4];
        if (wanted !== undefined && actual !== wanted) return false;
      }
      return consumed === text.length;
    });
  };
  const env = ({ visible = true, hasFocus = { value: true }, seq, menusMode = 'mixed', outletDisplay = 'block', noComputedStyle = false } = {}) => {
    const frames = [];
    const focused = [];
    const scrolled = [];
    let doc;
    const create = (tag, attrs = {}, config = {}) => {
      const map = new Map(Object.entries(attrs));
      const rect = config.rect ?? { left: 0, top: 0, width: 80, height: 24 };
      const el = {
        nodeType: 1,
        tagName: String(tag).toUpperCase(),
        children: [],
        parentElement: null,
        style: { display: config.display ?? 'block', visibility: config.visibility ?? 'visible' },
        hidden: config.hidden === true || attrs.hidden !== undefined,
        disabled: config.disabled === true,
        isContentEditable: config.isContentEditable === true,
        isConnected: config.isConnected !== false,
        key: config.key ?? '',
        textContent: '',
        getAttribute(n) { return map.has(n) ? map.get(n) : null; },
        setAttribute(n, v) { map.set(n, String(v)); },
        removeAttribute(n) { map.delete(n); },
        hasAttribute(n) { return map.has(n); },
        appendChild(child) { child.parentElement = el; el.children.push(child); return child; },
        contains(node) { let cur = node; while (cur) { if (cur === el) return true; cur = cur.parentElement; } return false; },
        matches(selector) { return matchesSelector(el, selector); },
        closest(selector) { let cur = el; while (cur) { if (matchesSelector(cur, selector)) return cur; cur = cur.parentElement; } return null; },
        querySelectorAll(selector) {
          const out = [];
          const walk = (node) => {
            for (const child of node.children) {
              if (matchesSelector(child, selector)) out.push(child);
              walk(child);
            }
          };
          walk(el);
          return out;
        },
        querySelector(selector) { return el.querySelectorAll(selector)[0] ?? null; },
        getClientRects() {
          if (typeof config.clientRects === 'function') return config.clientRects();
          if (Array.isArray(config.clientRects)) return config.clientRects;
          if (el.style.display === 'none' || el.style.visibility === 'hidden') return [];
          return rect.width > 0 && rect.height > 0 ? [rect] : [];
        },
        getBoundingClientRect() {
          return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, right: rect.left + rect.width, bottom: rect.top + rect.height };
        },
        focus() { doc.activeElement = el; focused.push(el.key); },
        scrollIntoView() { scrolled.push(el.key); },
      };
      return el;
    };
    doc = { activeElement: null, body: create('body'), hasFocus: () => hasFocus.value };
    doc.activeElement = doc.body;
    const makeButton = (key, config = {}) => {
      const shown = config.shown !== false;
      const attrs = { ...(config.attrs ?? {}) };
      if (config.hidden === true) attrs.hidden = '';
      if (config.ariaHidden === true) attrs['aria-hidden'] = 'true';
      return create('button', attrs, {
        key,
        hidden: config.hidden === true,
        disabled: config.disabled === true,
        isContentEditable: config.isContentEditable === true,
        display: config.display ?? 'block',
        visibility: config.visibility ?? 'visible',
        rect: config.rect ?? (shown ? { left: 0, top: 0, width: 64, height: 24 } : { left: 0, top: 0, width: 0, height: 0 }),
        clientRects: config.clientRects ?? (shown ? undefined : []),
      });
    };
    const mountButton = (parent, button, hasItem = true) => {
      if (hasItem) {
        const item = create('div', { 'data-slot-item': '' }, { rect: { left: 0, top: 0, width: 64, height: 24 } });
        item.appendChild(button);
        parent.appendChild(item);
      } else {
        parent.appendChild(button);
      }
      return button;
    };
    const makeOutlet = (display = outletDisplay) => {
      const lacksBox = display === 'contents' || display === 'none';
      return create('div', { 'data-slot': 'plugins.add.actions' }, {
        display,
        rect: lacksBox ? { left: 0, top: 0, width: 0, height: 0 } : { left: 0, top: 0, width: 120, height: 72 },
        clientRects: lacksBox ? [] : undefined,
      });
    };
    const makeMenu = (shown, outlet, config = {}) => {
      const attrs = { role: 'menu' };
      if (config.hidden === true) attrs.hidden = '';
      if (config.ariaHidden === true) attrs['aria-hidden'] = 'true';
      const menu = create('div', attrs, {
        hidden: config.hidden === true,
        display: config.display ?? (shown ? 'block' : 'none'),
        visibility: config.visibility ?? 'visible',
        rect: config.rect ?? (shown ? { left: 0, top: 0, width: 160, height: 200 } : { left: 0, top: 0, width: 0, height: 0 }),
        clientRects: config.clientRects ?? (shown ? undefined : []),
      });
      if (outlet) menu.appendChild(outlet);
      return menu;
    };
    const stock = makeButton('stock', { shown: false });
    const ariaDisabled = makeButton('aria-disabled-contrib', { attrs: { 'aria-disabled': 'true' } });
    const zeroRect = makeButton('zero-rect', { rect: { left: 0, top: 0, width: 0, height: 24 }, clientRects: [{}] });
    const displayNone = makeButton('display-none', { display: 'none' });
    const blocked = makeButton('disabled-contrib', { disabled: true });
    const hiddenAttr = makeButton('hidden-attr', { hidden: true });
    const ariaHidden = makeButton('aria-hidden', { ariaHidden: true });
    const stray = makeButton('stray-no-item', {});
    const first = makeButton('third-first', { shown: visible });
    const last = makeButton('third-last', { shown: visible });
    const targetOutlet = makeOutlet();
    for (const [button, hasItem] of [
      [stock, true], [ariaDisabled, true], [zeroRect, true], [displayNone, true], [blocked, true],
      [hiddenAttr, true], [ariaHidden, true], [stray, false], [first, true], [last, true],
    ]) mountButton(targetOutlet, button, hasItem);
    const targetMenu = makeMenu(true, targetOutlet);
    // 隐藏菜单保留非空 clientRects 但零宽高 bounding rect，专测 R460 的非零 rect 判定。
    const hiddenOutlet = makeOutlet();
    mountButton(hiddenOutlet, makeButton('hidden-menu-item', {}), true);
    const hiddenMenu = makeMenu(false, hiddenOutlet, { display: 'block', clientRects: [{}], rect: { left: 0, top: 0, width: 0, height: 0 } });
    const noOutletMenu = makeMenu(true, null);
    let menuList = [hiddenMenu, noOutletMenu, targetMenu];
    if (menusMode === 'noOutlet') menuList = [noOutletMenu];
    else if (menusMode === 'hiddenOutlet') menuList = [hiddenMenu, noOutletMenu];
    else if (menusMode === 'nestedHiddenOutlet') {
      // 外层菜单 / 外层 outlet 都可见，按钮落在更深一层不可见的 outlet 内：只能认最近 outlet，不得向上借用外层。
      const nestedButton = makeButton('nested-outlet-item', {});
      const innerOutlet = makeOutlet('none');
      mountButton(innerOutlet, nestedButton, true);
      const outerOutlet = makeOutlet();
      outerOutlet.appendChild(innerOutlet);
      const outerMenu = makeMenu(true, outerOutlet);
      menuList = [outerMenu];
    } else if (menusMode === 'nestedMenu') {
      // 外层菜单 / outlet 可见，按钮落在其内不可见的嵌套 menu 中：只能认最近 menu，不得归给外层。
      const innerMenu = makeMenu(false, null, { display: 'block', clientRects: [{}], rect: { left: 0, top: 0, width: 0, height: 0 } });
      mountButton(innerMenu, makeButton('nested-menu-item', {}), true);
      const outerOutlet = makeOutlet();
      outerOutlet.appendChild(innerMenu);
      const outerMenu = makeMenu(true, outerOutlet);
      menuList = [outerMenu, innerMenu];
    } else if (menusMode === 'hiddenMenuAttr') {
      // 菜单有非零布局盒但带 hidden 属性：hidden 优先，不得参与。
      const hiddenAttrOutlet = makeOutlet();
      mountButton(hiddenAttrOutlet, makeButton('hidden-attr-menu-item', {}), true);
      menuList = [makeMenu(true, hiddenAttrOutlet, { hidden: true })];
    } else if (menusMode === 'ariaHiddenMenu') {
      // 菜单有非零布局盒但带 aria-hidden="true"：同样不得参与。
      const ariaHiddenOutlet = makeOutlet();
      mountButton(ariaHiddenOutlet, makeButton('aria-hidden-menu-item', {}), true);
      menuList = [makeMenu(true, ariaHiddenOutlet, { ariaHidden: true })];
    } else if (menusMode === 'ariaHiddenOutlet') {
      // 菜单可见，但出口自身 aria-hidden：boxed(outlet,true) 不得放行。
      const ariaOutlet = makeOutlet();
      ariaOutlet.setAttribute('aria-hidden', 'true');
      mountButton(ariaOutlet, makeButton('aria-hidden-outlet-item', {}), true);
      menuList = [makeMenu(true, ariaOutlet)];
    } else if (menusMode === 'nestedVisibleMenu') {
      // 外层与嵌套子菜单都可见：子菜单嵌套不得被当成顶层菜单，外层也不得借用子菜单的 outlet / 按钮。
      const innerOutlet = makeOutlet();
      mountButton(innerOutlet, makeButton('nested-visible-item', {}), true);
      const innerMenu = makeMenu(true, innerOutlet);
      const outerOutlet = makeOutlet();
      outerOutlet.appendChild(innerMenu);
      const outerMenu = makeMenu(true, outerOutlet);
      menuList = [outerMenu, innerMenu];
    }
    for (const menu of menuList) {
      if (menu.parentElement === null) doc.body.appendChild(menu);
    }
    doc.querySelectorAll = (sel) => {
      if (sel === '[role="menu"]') return menuList;
      return doc.body.querySelectorAll(sel);
    };
    doc.querySelector = (sel) => doc.querySelectorAll(sel)[0] ?? null;
    globalThis.document = doc;
    globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
    if (noComputedStyle === true) globalThis.getComputedStyle = undefined; else globalThis.getComputedStyle = (el) => el.style;
    if (seq === undefined) delete globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__;
    else globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__ = seq;
    const flush = (limit = 40) => {
      let n = 0;
      while (frames.length > 0 && n < limit) { const fn = frames.shift(); fn(); n += 1; }
      return n;
    };
    return { doc, menu: targetMenu, stock, zeroRect, stray, first, last, frames, focused, scrolled, flush };
  };
  try {
    let e = env();
    ok(runScript(1) === true && e.doc.activeElement === e.first && e.focused.join() === 'third-first',
      '↓ 到边界只在含 plugins.add.actions 的可见菜单里聚焦首个可见真实贡献项（跳过隐藏菜单 / 零尺寸菜单 / 无出口菜单 / 隐藏或零尺寸 stock / 禁用或非贡献按钮）');
    ok(e.scrolled.join() === 'third-first', '聚焦后滚动到可见区');

    e = env();
    ok(runScript(-1) === true && e.doc.activeElement === e.last && e.focused.join() === 'third-last',
      '↑ 到边界聚焦末个可见真实贡献项（不选出口内非贡献按钮）');

    e = env({ outletDisplay: 'contents' });
    ok(runScript(1) === true && e.doc.activeElement === e.first && e.focused.join() === 'third-first',
      'outlet 为 display:contents（无自身布局盒）时仍能聚焦可见贡献项');

    e = env({ outletDisplay: 'contents', noComputedStyle: true });
    ok(runScript(1) === true && e.doc.activeElement === e.first && e.focused.join() === 'third-first',
      '无 getComputedStyle 时 display:contents outlet 仍按内联样式放行');

    e = env({ visible: false });
    ok(runScript(1) === false && e.doc.activeElement === e.doc.body && e.focused.length === 0,
      '无可聚焦真实贡献按钮时不抢焦');

    e = env({ menusMode: 'noOutlet' });
    ok(runScript(1) === false && e.focused.length === 0, '没有含 plugins.add.actions 的菜单时不聚焦');

    e = env({ menusMode: 'hiddenOutlet' });
    ok(runScript(1) === false && e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '出口只存在于零 rect / 隐藏菜单时不聚焦');

    e = env({ menusMode: 'nestedHiddenOutlet' });
    ok(runScript(1) === false && e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '嵌套 outlet 只认最近 outlet：更深层 outlet 不可见时不越级借用外层');

    e = env({ menusMode: 'nestedMenu' });
    ok(runScript(1) === false && e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '嵌套 menu 只认最近 menu：按钮属于不可见子菜单时不归给外层菜单');

    e = env({ menusMode: 'hiddenMenuAttr' });
    ok(runScript(1) === false && e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '带 hidden 属性的非零菜单不得参与聚焦');

    e = env({ menusMode: 'ariaHiddenMenu' });
    ok(runScript(1) === false && e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '带 aria-hidden 的非零菜单不得参与聚焦');

    e = env({ menusMode: 'ariaHiddenOutlet' });
    ok(runScript(1) === false && e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '出口自身 aria-hidden 时不得放行其中的贡献按钮');

    e = env({ menusMode: 'nestedVisibleMenu' });
    ok(runScript(1) === false && e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '嵌套子菜单即使可见也不得被当作顶层菜单，外层不得跨出口借用子菜单按钮');

    const hasFocus = { value: false };
    e = env({ hasFocus });
    ok(runScript(1) === 'wait' && e.focused.length === 0 && e.frames.length === 1,
      'Web 文档尚未持焦时先等待，不立即聚焦');
    hasFocus.value = true;
    e.flush();
    ok(e.doc.activeElement === e.first && e.focused.join() === 'third-first',
      '文档持焦后的下一帧落到首项');

    hasFocus.value = false;
    e = env({ hasFocus });
    runScript(1);
    e.doc.activeElement = { key: 'user-picked' };
    hasFocus.value = true;
    e.flush();
    ok(e.focused.length === 0, '等待期间用户另选焦点时不抢焦');

    e = env({ hasFocus: { value: false } });
    runScript(1);
    ok(e.flush(100) <= 13 && e.focused.length === 0 && e.frames.length === 0,
      '持续无焦点时有界重试后停手');

    hasFocus.value = false;
    e = env({ hasFocus });
    runScript(1);
    runScript(-1);
    hasFocus.value = true;
    e.flush();
    ok(e.doc.activeElement === e.last && e.focused.join() === 'third-last',
      '新边界请求使旧重试作废');

    hasFocus.value = false;
    e = env({ hasFocus });
    runScript(1);
    e.first.setAttribute('hidden', '');
    hasFocus.value = true;
    e.flush();
    ok(e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '等待期间目标按钮变为 hidden 时重试帧复核失效，不得抢焦');

    hasFocus.value = false;
    e = env({ hasFocus });
    runScript(1);
    e.menu.setAttribute('aria-hidden', 'true');
    hasFocus.value = true;
    e.flush();
    ok(e.focused.length === 0 && e.doc.activeElement === e.doc.body,
      '等待期间菜单变为 aria-hidden 时重试帧复核失效，不得抢焦');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
    if (prevGetComputedStyle === undefined) delete globalThis.getComputedStyle; else globalThis.getComputedStyle = prevGetComputedStyle;
    if (prevSeq === undefined) delete globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__;
    else globalThis.__DSHM_MANAGER_SLOT_FOCUS_SEQ__ = prevSeq;
  }
  return { cases };
}

// ── 入口 ────────────────────────────────────────────────────────────────────

const args = new Set(process.argv.slice(2));
const missing = Object.entries(FILES).filter(([, file]) => !existsSync(file)).map(([key]) => key);
if (missing.length > 0) {
  console.error(`✗ 前置源码缺失：${missing.join(', ')}`);
  process.exit(3);
}

const sources = Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, loadSource(file)]));
const problems = judge(sources);
try {
  const walk = selfTestNativePluginAddMenuWalk();
  console.log(`✓ add-menu walk 行为自检：${walk.cases} 例，负例 ${walk.negative} 条`);
} catch (error) {
  problems.push(`✗ add-menu walk 行为自检失败：${error && error.message ? error.message : error}`);
}
try {
  const focus = selfTestNativePluginAddMenuFocus();
  console.log(`✓ add-menu focus 行为自检：${focus.cases} 例，负例 ${focus.negative} 条`);
} catch (error) {
  problems.push(`✗ add-menu focus 行为自检失败：${error && error.message ? error.message : error}`);
}
try {
  const boundary = selfTestMixedEntryBoundary(sources);
  console.log(`✓ R445 原生边界→第三方焦点行为自检：${boundary.cases} 例`);
} catch (error) {
  problems.push(`✗ R445 原生边界→第三方焦点行为自检失败：${error && error.message ? error.message : error}`);
}
const handoff = selfTestNativeContributionHandoff(sources);
if (handoff.problems.length === 0) {
  console.log(`✓ R453 原生↔贡献区首尾交接行为自检：${handoff.cases} 例`);
} else {
  for (const problem of handoff.problems) problems.push(`✗ R453 原生↔贡献区首尾交接行为自检：${problem}`);
}
const replay = replayChecks(sources.client);

for (const record of replay.records) {
  if (!record.ok) console.log(`✗ ${record.name} ${record.detail}`);
}
for (const problem of problems) console.log(problem);

if (args.has('--self-test')) {
  const results = selfTestMutations(sources);
  let selfFailed = 0;
  for (const result of results) {
    if (!result.red) {
      selfFailed += 1;
      console.log(`✗ 自检变异体未判红：${result.name}`);
    } else {
      console.log(`✓ 自检变异体判红：${result.name}`);
    }
  }
  if (problems.length > 0 || replay.failed > 0 || selfFailed > 0) { process.exit(1); }
  console.log(`\nR196 门禁通过：静态 ${problems.length} 问题，回放 ${replay.records.length - replay.failed}/${replay.records.length}，自检 ${results.length} 条变异体全部判红`);
  process.exit(0);
}

if (problems.length > 0 || replay.failed > 0) { process.exit(1); }
console.log(`\nR196 门禁通过：静态 0 问题，回放 ${replay.records.length}/${replay.records.length}`);
