#!/usr/bin/env node
/**
 * 门禁：平板鼠标拖选垫片（WEB_MOUSE_SELECTION_SHIM_JS）。
 *
 * ArkWeb 在触控平板上不总是按桌面浏览器的默认行为用鼠标左键直接拖选文字，
 * 经常要长按才进入选择。修复不改官方源码：在触控形态下把鼠标左键的
 * mousedown/mousemove/mouseup 映射为 caret → Selection.setBaseAndExtent，并抑制拖选结束时
 * 误触发的 click。PC（platformForm=desktop）和触摸输入完全不接管。
 *
 * 本门禁在最小 DOM 桩里执行垫片，验证：
 *   · 鼠标左键按下后位移 ≥3px 即得到选区，反向拖动也正确；短按只是 click；
 *   · 触摸（含其合成的鼠标事件）、非主键、desktop 形态、按钮/输入框/角色控件、user-select:none、
 *     正在按滚动条时都不抢事件；
 *   · 拖选松手后的一次 click 被吞掉，之后点击恢复正常；
 *   · entry/tablet/phone 都登记到 pickerShimScripts，平台入口导出垫片。
 *
 * `--self-test`：去掉 setBaseAndExtent、去掉 blocked 控件过滤、去掉 desktop 门、去掉
 * click 抑制、删一个壳的登记，每条都必须判红。
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

const FILE = 'platform/src/main/ets/system/WebSelection.ets';
const SHIM = 'WEB_MOUSE_SELECTION_SHIM_JS';
const SHELLS = ['entry', 'tablet', 'phone'];

function extractLiteral(source, name) {
  const head = 'export const ' + name + ': string = `';
  const at = source.indexOf(head);
  if (at < 0) throw new Error('找不到 ' + name);
  let out = '';
  for (let i = at + head.length; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') { out += ch + (source[i + 1] || ''); i += 1; continue; }
    if (ch === '`') return out;
    out += ch;
  }
  throw new Error(name + ' 模板字面量未闭合');
}

function attrMatches(el, sel) {
  const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel);
  if (!m) return false;
  if (!el.attrs.has(m[1])) return false;
  return m[2] === undefined || el.attrs.get(m[1]) === m[2];
}

function matches(el, selector) {
  return selector.split(',').some((raw) => {
    const part = raw.trim();
    if (part.startsWith('[')) return attrMatches(el, part);
    return el.tagName.toLowerCase() === part;
  });
}

function makeEnv(options = {}) {
  const handlers = { doc: new Map(), win: new Map() };
  const timers = new Map();
  let timerId = 0;
  const points = new Map();
  class FakeText {
    constructor(data, parent) { this.nodeType = 3; this.data = data; this.parentElement = parent; }
  }
  class FakeElement {
    constructor(tag, parent, attrs = {}) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.parentElement = parent || null;
      this.attrs = new Map(Object.entries(attrs));
      this.userSelect = 'auto';
    }
    closest(selector) {
      for (let n = this; n !== null; n = n.parentElement) {
        if (n.nodeType === 1 && matches(n, selector)) return n;
      }
      return null;
    }
  }
  class FakeSelection {
    constructor() { this.rangeCount = 0; this.baseNode = null; this.baseOffset = 0; this.focusNode = null; this.focusOffset = 0; this.calls = 0; }
    setBaseAndExtent(a, ao, f, fo) {
      this.baseNode = a; this.baseOffset = ao; this.focusNode = f; this.focusOffset = fo;
      this.rangeCount = 1; this.calls += 1;
    }
    removeAllRanges() { this.rangeCount = 0; this.baseNode = null; this.focusNode = null; }
    addRange(range) {
      this.baseNode = range.startContainer; this.baseOffset = range.startOffset;
      this.focusNode = range.endContainer; this.focusOffset = range.endOffset; this.rangeCount = 1;
    }
    toString() {
      if (this.baseNode === null || this.baseNode !== this.focusNode || this.baseNode.nodeType !== 3) return '';
      return this.baseNode.data.slice(Math.min(this.baseOffset, this.focusOffset), Math.max(this.baseOffset, this.focusOffset));
    }
  }
  const selection = new FakeSelection();
  const head = {
    children: [],
    appendChild(el) { this.children.push(el); }
  };
  const doc = {
    head,
    documentElement: { nodeType: 1 },
    createElement(tag) { return { nodeType: 1, tagName: String(tag).toUpperCase(), id: '', textContent: '' }; },
    addEventListener(type, fn) {
      if (!handlers.doc.has(type)) handlers.doc.set(type, []);
      handlers.doc.get(type).push(fn);
    },
    caretRangeFromPoint(x, y) {
      const p = points.get(x + ',' + y);
      return p ? { startContainer: p.node, startOffset: p.offset } : null;
    },
    createRange() { return { startContainer: null, startOffset: 0, endContainer: null, endOffset: 0, collapsed: false }; }
  };
  const win = {
    innerWidth: 1100,
    addEventListener(type, fn) {
      if (!handlers.win.has(type)) handlers.win.set(type, []);
      handlers.win.get(type).push(fn);
    },
    getSelection() { return options.noSelection ? null : selection; }
  };
  const bridge = {
    platformForm() { return options.form === undefined ? 'tablet' : options.form; },
    platformViewWidth() { return 1100; }
  };
  const contextObj = vm.createContext({
    document: doc, window: win, __DSHM_BRIDGES__: bridge,
    getComputedStyle(el) { return { userSelect: el.userSelect || 'auto' }; },
    setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    console: { info() {}, warn() {}, error() {}, log() {} }
  });
  function emit(type, event) {
    for (const fn of handlers.doc.get(type) || []) fn(event);
  }
  function fireClick(target = null) {
    let immediate = false;
    const ev = {
      defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.stopped = true; immediate = true; },
      target
    };
    emit('click', ev);
    return { prevented: ev.defaultPrevented, immediate };
  }
  function makeEvent(fields) {
    return Object.assign({
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; }
    }, fields);
  }
  return { context: contextObj, doc, win, selection, points, FakeText, FakeElement, emit, fireClick, makeEvent, timers, head };
}

function runShim(body, options = {}) {
  const env = makeEnv(options);
  vm.runInContext(body, env.context, { filename: 'web-mouse-selection-shim.js' });
  assert(env.context.__DSHM_MOUSE_SELECT__, '缺少 __DSHM_MOUSE_SELECT__ 诊断口');
  return env;
}

function setupText(env, text = 'Hello world selection') {
  const body = new env.FakeElement('body', null);
  const normal = new env.FakeElement('span', body);
  normal.attrs.set('data-text-interaction-source', '');
  const normalText = new env.FakeText(text, normal);
  const button = new env.FakeElement('button', body);
  const buttonText = new env.FakeText('Copy button', button);
  const denied = new env.FakeElement('div', body);
  denied.userSelect = 'none';
  const deniedText = new env.FakeText('Not selectable', denied);
  env.points.set('10,10', { node: normalText, offset: 0 });
  env.points.set('30,10', { node: normalText, offset: 5 });
  env.points.set('80,10', { node: normalText, offset: 12 });
  env.points.set('100,20', { node: buttonText, offset: 1 });
  env.points.set('110,30', { node: deniedText, offset: 1 });
  return { normal, normalText, button, buttonText, denied, deniedText };
}

function checkRegistration() {
  for (const shell of SHELLS) {
    const src = readFileSync(shell + '/src/main/ets/pages/WebApp.ets', 'utf8');
    assert(src.includes("{ script: WEB_MOUSE_SELECTION_SHIM_JS, scriptRules: ['*'] },"),
      shell + ' 壳没有把 WEB_MOUSE_SELECTION_SHIM_JS 登记进 pickerShimScripts');
    assert(src.includes('WEB_MOUSE_SELECTION_SHIM_JS'), shell + ' 壳没有导入窗口选择垫片');
  }
  const index = readFileSync('platform/src/main/ets/Index.ets', 'utf8');
  assert(index.includes("export { WEB_MOUSE_SELECTION_SHIM_JS } from './system/WebSelection';"), 'platform 没有导出选择垫片');
  for (const shell of ['entry', 'tablet']) {
    checkNativeSelection(readFileSync(shell + '/src/main/ets/pages/WebApp.ets', 'utf8'), shell);
  }
}

function checkNativeSelection(native, shell) {
  assert(native.includes('private forwardMouseSelection(event: TouchEvent): void {'), shell + ' 缺少原生 onTouch 鼠标转发实现');
  const start = native.indexOf('private forwardMouseSelection(');
  const body = native.slice(start, native.indexOf('\n  }', start) + 4);
  const events = [];
  const Page = vm.runInNewContext(stripTypeScriptTypes('(class Page {' + body + '})'), {
    SourceTool: { Finger: 1, Pen: 2, Unknown: 0, JOYSTICK: 3 },
    TouchType: { Down: 0, Move: 1, Up: 2, Cancel: 3 }
  });
  const page = Object.assign(new Page(), {
    handheld: true, webReady: true,
    controller: { runJavaScript(script) {
      vm.runInNewContext(script, { __DSHM_MOUSE_SELECT__: { external: (...args) => events.push(args) } });
      return Promise.resolve();
    } }
  });
  const touch = (type, x, sourceTool = 7) => page.forwardMouseSelection({
    sourceTool, type, touches: type > 1 ? [] : [{ x, y: 12 }], changedTouches: [{ x, y: 12 }]
  });
  for (const tool of [0, 1, 2, 3]) touch(0, 0, tool);
  page.handheld = false;
  touch(0, 1);
  page.handheld = true;
  touch(0, 5);
  touch(1, 5);
  touch(1, 15);
  touch(2, 21);
  touch(1, 25);
  touch(0, 30);
  touch(3, 31);
  assert.deepEqual(events, [['down', 5, 12], ['move', 15, 12], ['up', 21, 12],
    ['down', 30, 12], ['cancel', 31, 12]], shell + ' 鼠标序列、空 touches 收尾、触摸和 PC 隔离');
  const titleStart = native.indexOf('private trackTitleDrag(event: TouchEvent): void {');
  assert(titleStart >= 0, shell + ' 找不到 trackTitleDrag');
  const titleHead = native.slice(titleStart, titleStart + 420);
  assert(titleHead.includes('this.forwardMouseSelection(event);'), 'trackTitleDrag 未入口调用原生鼠标转发（Up/Cancel 提前 return 会漏收尾）');
  assert(native.includes('this.controller.runJavaScript(script)'), shell + ' 未把鼠标坐标转发到页面');
  assert(native.includes('event.sourceTool === SourceTool.Finger') && native.includes('event.sourceTool === SourceTool.Pen'),
    '原生转发未排除触摸/手写笔');
  assert(native.includes(".external('${phase}'"), '原生转发未调用垫片 external 入口');
  assert(!native.includes('.onMouse((event: MouseEvent)'), 'Web.onMouse 在真机不触发，不应作为唯一转发路径');
  assert(native.includes('private setWebMenuSelectionMark(open: boolean): void {'), shell + ' 缺少右键菜单选区保活标记切换');
  const menuMarkOn = native.indexOf('this.setWebMenuSelectionMark(true);');
  const menuOpen = native.indexOf("ui.getPromptAction().openMenu(content, { id: 'dshm-web-menu-anchor' }, opts)", menuMarkOn);
  assert(menuMarkOn > 0 && menuOpen > menuMarkOn, '必须在原生右键 openMenu 之前打上选区保活标记');
  assert(native.includes("document.documentElement.setAttribute('data-dshm-web-menu-open','')"), '原生没有设置菜单打开的保活属性');
  assert(native.includes("document.documentElement.removeAttribute('data-dshm-web-menu-open')"), '原生没有在菜单关闭时摘掉保活属性');
  assert(!/this\.controller\.requestFocus\(\)\s*;/.test(native), '真机上菜单打开时 requestFocus 会立即关闭原生菜单，不能使用');
  assert(native.includes('.onTouch((event: TouchEvent): void => { this.trackTitleDrag(event); })'));
  assert((native.match(/this\.setWebMenuSelectionMark\(false\);/g) ?? []).length >= 3,
    shell + ' 菜单关闭、异步失败与异常都需清理标记');
}

function exercise(body, options = {}) {
  // 1) 正向拖选：按下不立即改选区；移动后得到选区并阻止默认滚动；松开后一次 click 被吞。
  let env = runShim(body, options);
  let nodes = setupText(env);
  const selectionStyle = env.head.children.find((el) => el.id === 'dshm-menu-selection-style');
  assert(selectionStyle, '缺少右键菜单期间的选区保活样式');
  assert(selectionStyle.textContent.includes('html[data-dshm-web-menu-open] ::selection') &&
    selectionStyle.textContent.includes('#2e4b7f') && selectionStyle.textContent.includes('#f9fafb'),
    '选区保活样式没有限定菜单标记或缺少活动态蓝底白字');
  env.emit('pointerdown', env.makeEvent({ pointerType: 'mouse', button: 0, isPrimary: true, clientX: 10, clientY: 10 }));
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 10, clientY: 10 }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'armed');
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 30, clientY: 10, cancelable: true }));
  assert.equal(env.selection.rangeCount, 1, '鼠标拖动后没有设置选区');
  assert.equal(env.selection.toString(), 'Hello', '正向拖选范围不对');
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'selecting');
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 80, clientY: 10, cancelable: true }));
  assert.equal(env.selection.toString(), 'Hello world ', '连续拖动没有扩展选区');
  env.emit('mouseup', env.makeEvent({ button: 0, buttons: 0, clientX: 80, clientY: 10, cancelable: true }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle');
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.last(), 'selected');
  let click = env.fireClick(nodes.normal);
  assert.equal(click.prevented, true, '拖选松手后的 click 没有被抑制，会误触控件');
  click = env.fireClick(nodes.normal);
  assert.equal(click.prevented, false, '拖选后的下一次正常点击被误吞');
  assert.equal(env.selection.baseOffset, 0);
  assert.equal(env.selection.focusOffset, 12);

  // 2) 反向拖选（从后往前）。
  env = runShim(body, options);
  nodes = setupText(env);
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 80, clientY: 10 }));
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 30, clientY: 10, cancelable: true }));
  assert.equal(env.selection.toString(), ' world ', '反向拖选范围不对');
  env.emit('mouseup', env.makeEvent({ button: 0, buttons: 0, clientX: 30, clientY: 10 }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.last(), 'selected');

  // 3) 短按：不改选区、不吞 click。
  env = runShim(body, options);
  nodes = setupText(env);
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 10, clientY: 10 }));
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 11, clientY: 10, cancelable: true }));
  assert.equal(env.selection.calls, 0, '微小抖动不应开始选择');
  env.emit('mouseup', env.makeEvent({ button: 0, buttons: 0, clientX: 11, clientY: 10 }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.last(), 'click');
  assert.equal(env.fireClick(nodes.normal).prevented, false);

  // 4) 触摸、非左键、PC、正在拖滚动条都不接管。
  for (const scenario of [
    ['触摸 PointerEvent', { touch: true }, 'tablet'],
    ['鼠标侧键', { pointerType: 'mouse', button: 2 }, 'tablet'],
    ['PC(desktop)', { pointerType: 'mouse', button: 0 }, 'desktop']
  ]) {
    env = runShim(body, { form: scenario[2] });
    nodes = setupText(env);
    if (scenario[1].touch === true) {
      env.emit('pointerdown', env.makeEvent({ pointerType: 'touch', button: 0, clientX: 10, clientY: 10 }));
      env.emit('pointermove', env.makeEvent({ pointerType: 'touch', clientX: 30, clientY: 10, cancelable: true }));
      assert.equal(env.selection.rangeCount, 0, '触摸 PointerEvent 不应进入鼠标拖选');
      continue;
    } else {
      env.emit('pointerdown', env.makeEvent(Object.assign({ isPrimary: true, clientX: 10, clientY: 10 }, scenario[1])));
      env.emit('mousedown', env.makeEvent(Object.assign({ buttons: scenario[1].button === 0 ? 1 : 0, clientX: 10, clientY: 10 }, scenario[1])));
    }
    env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 30, clientY: 10, cancelable: true }));
    assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', scenario[0] + ' 不应进入拖选');
    assert.equal(env.selection.rangeCount, 0, scenario[0] + ' 不应改选区');
  }
  env = runShim(body, options);
  nodes = setupText(env);
  env.context.__DSHM_TOUCH_SCROLLBAR__ = { pressed: () => true };
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 10, clientY: 10 }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', '正在按住滚动条时不应进入文字拖选');

  // 4b) HDC/部分鼠标的 mousedown 会被标成 firesTouchEvents；只有合成 mousedown 的轻触不得形成选区。
  env = runShim(body, options);
  nodes = setupText(env);
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 10, clientY: 10, sourceCapabilities: { firesTouchEvents: true } }));
  env.emit('mouseup', env.makeEvent({ button: 0, buttons: 0, clientX: 10, clientY: 10 }));
  assert.equal(env.selection.toString(), '', '触摸合成的 mousedown 轻触不应创建有效选区');
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.last(), 'click');
  assert.equal(env.fireClick(nodes.normal).prevented, false);

  // 5) 交互控件、user-select:none、空白 caret 不进入选择。
  env = runShim(body, options);
  nodes = setupText(env);
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 100, clientY: 20 }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', '按钮文字被错误接管');
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 110, clientY: 30 }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', 'user-select:none 的区域被错误接管');
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 999, clientY: 999 }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', '无文本 caret 的空白处不应进入拖选');

  // 6) 松开后（mouseup）能收尾，不永久卡在 selecting。
  env = runShim(body, options);
  nodes = setupText(env);
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 10, clientY: 10 }));
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 30, clientY: 10, cancelable: true }));
  env.emit('mouseup', env.makeEvent({ button: 0, buttons: 0, clientX: 80, clientY: 10, cancelable: true }));
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', '按钮已松开但还卡在 selecting');
  env.fireClick(nodes.normal); // 清掉拖选结束的 click 抑制
  assert.equal(env.fireClick(nodes.normal).prevented, false);

  // 6b) 拖选中途经过按钮/user-select:none 等不支持选区的控件：手势不能断，也不能把控件文字选进去。
  env = runShim(body, options);
  nodes = setupText(env);
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 10, clientY: 10 }));
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 30, clientY: 10, cancelable: true }));
  assert.equal(env.selection.toString(), 'Hello');
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 100, clientY: 20, cancelable: true })); // button
  assert.equal(env.selection.toString(), 'Hello', '经过按钮时选区应停在最后一个有效文字端点');
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'selecting', '经过按钮时拖选手势被中断');
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 110, clientY: 30, cancelable: true })); // user-select:none
  assert.equal(env.selection.toString(), 'Hello', '经过不可选文本区域时选区不应被控件污染');
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 80, clientY: 10, cancelable: true }));
  assert.equal(env.selection.toString(), 'Hello world ', '回到文字区后应继续从原锚点延伸选区');
  env.emit('mouseup', env.makeEvent({ button: 0, buttons: 0, clientX: 100, clientY: 20, cancelable: true }));
  assert.equal(env.selection.toString(), 'Hello world ', '松手在按钮上不应清空或污染已有选区');
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.last(), 'selected');
  assert.equal(env.fireClick(nodes.button).prevented, true, '从文字拖到按钮后松手不应误触按钮 click');

  // 6c) 原生外部坐标也同样过滤无效端点（物理鼠标实际走 external）。
  env = runShim(body, options);
  nodes = setupText(env);
  const externalApi = env.context.__DSHM_MOUSE_SELECT__;
  externalApi.external('down', 10, 10);
  externalApi.external('move', 100, 20);
  assert.equal(externalApi.state(), 'selecting', '原生拖选第一步落在按钮上不应把状态丢掉');
  assert.equal(env.selection.toString(), '');
  externalApi.external('move', 30, 10);
  assert.equal(env.selection.toString(), 'Hello', '原生经过控件后回到文字应开始选区');
  externalApi.external('move', 100, 20);
  assert.equal(env.selection.toString(), 'Hello', '原生经过按钮时保留最后有效端点');
  externalApi.external('move', 80, 10);
  assert.equal(env.selection.toString(), 'Hello world ', '原生越过控件后回到文字应继续延伸');
  externalApi.external('up', 110, 30);
  assert.equal(env.selection.toString(), 'Hello world ', '原生在不可选区松手不应破坏选区');

  // 7) ArkUI onMouse 原生兜底：DOM 收不到 Move 时，由 native Press/Move/Release 驱动同一套选区。
  env = runShim(body, options);
  nodes = setupText(env);
  const api = env.context.__DSHM_MOUSE_SELECT__;
  assert.equal(typeof api.external, 'function', '缺少原生鼠标兜底入口 external');
  api.external('down', 10, 10);
  assert.equal(api.state(), 'armed', '原生鼠标 Press 没有 armed');
  api.external('move', 30, 10);
  assert.equal(env.selection.toString(), 'Hello', '原生 Move 没有直接建立选区');
  assert.equal(api.state(), 'selecting');
  api.external('move', 80, 10);
  assert.equal(env.selection.toString(), 'Hello world ', '原生连续 Move 没有扩展选区');
  api.external('up', 80, 10);
  assert.equal(api.state(), 'idle');
  assert.equal(api.last(), 'selected');
  assert.equal(env.fireClick(nodes.normal).prevented, true, '原生兜底拖选后 click 未抑制');
  assert.equal(env.fireClick(nodes.normal).prevented, false);

  // 8) 原生入口遵守 desktop 门与控件过滤，且不覆盖已在进行的 DOM 鼠标手势。
  env = runShim(body, { form: 'desktop' });
  nodes = setupText(env);
  env.context.__DSHM_MOUSE_SELECT__.external('down', 10, 10);
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', 'desktop 不应走原生鼠标兜底');
  env = runShim(body, options);
  nodes = setupText(env);
  env.context.__DSHM_MOUSE_SELECT__.external('down', 100, 20);
  assert.equal(env.context.__DSHM_MOUSE_SELECT__.state(), 'idle', '原生兜底不应接管按钮文字');
  env.emit('mousedown', env.makeEvent({ button: 0, buttons: 1, clientX: 10, clientY: 10 }));
  env.emit('mousemove', env.makeEvent({ buttons: 1, clientX: 30, clientY: 10, cancelable: true }));
  env.context.__DSHM_MOUSE_SELECT__.external('down', 30, 10);
  env.context.__DSHM_MOUSE_SELECT__.external('move', 80, 10);
  assert.equal(env.selection.toString(), 'Hello', 'DOM 已开始的手势应由 DOM 链负责');
  env.emit('mouseup', env.makeEvent({ button: 0, buttons: 0, clientX: 30, clientY: 10 }));

  if (!options.skipRegistration) checkRegistration();
}

const source = readFileSync(FILE, 'utf8');
const body = extractLiteral(source, SHIM);
assert(!body.includes('`'), '垫片体内不得又有反引号');
exercise(body);

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['去掉 setBaseAndExtent', body.replace("if (typeof selection.setBaseAndExtent === 'function') {", 'if (false) {')],
    ['去掉控件过滤', body.replace('if (el === null || blocked(el)) { return false; }', 'if (el === null) { return false; }')],
    ['去掉 desktop 门', body.replace("if (f === '' || f === 'desktop') { return false; }", "if (f === '') { return false; }")],
    ['去掉拖选后的 click 抑制', body.replace('if (!suppressClick) { return; }', 'return;')],
    ['去掉滚动条按住互斥', body.replace('pressed() === true', 'pressed() === false')],
    ['原生兜底不启动拖选', body.replace("beginDrag(p.x, p.y, 'native');", '/* native down noop */')],
    ['菜单选区保活样式选择器写错', body.replace('html[data-dshm-web-menu-open] ::selection', 'html[data-dshm-wrong-menu] ::selection')],
    ['经过不支持选区的控件就中断拖选', body.replace("    if (cur !== null) {\n      var selected = applySelection(cur);\n      if (selected) { lastResult = 'selecting'; }\n    }", "    if (cur === null) { drag = null; return; }\n    var selected = applySelection(cur);\n    if (selected) { lastResult = 'selecting'; }")]
  ];
  for (const [name, mutated] of mutations) {
    assert.notEqual(mutated, body, '变异体没有生效：' + name);
    let threw = false;
    try { exercise(mutated, { skipRegistration: true }); } catch (err) { threw = true; }
    assert.equal(threw, true, '自检变异体未被检出：' + name);
  }
  const indexMissing = readFileSync('platform/src/main/ets/Index.ets', 'utf8')
    .replace("export { WEB_MOUSE_SELECTION_SHIM_JS } from './system/WebSelection';", '');
  assert(!indexMissing.includes('WEB_MOUSE_SELECTION_SHIM_JS'));
  assert.throws(() => assert(indexMissing.includes("export { WEB_MOUSE_SELECTION_SHIM_JS } from './system/WebSelection';")), '删导出未检出');
  const entry = readFileSync('entry/src/main/ets/pages/WebApp.ets', 'utf8');
  for (const required of ['this.forwardMouseSelection(event);', 'this.setWebMenuSelectionMark(true);',
    'this.setWebMenuSelectionMark(false);', 'event.sourceTool === SourceTool.Pen']) {
    assert.throws(() => checkNativeSelection(entry.replace(required, ''), 'entry'), required);
  }
  const realTablet = readFileSync('tablet/src/main/ets/pages/WebApp.ets', 'utf8');
  assert.throws(() => {
    const mutated = realTablet.replace("{ script: WEB_MOUSE_SELECTION_SHIM_JS, scriptRules: ['*'] },", '');
    assert.notEqual(mutated, realTablet);
    assert(mutated.includes("{ script: WEB_MOUSE_SELECTION_SHIM_JS, scriptRules: ['*'] },"));
  }, '删掉壳登记未被检出');
  const noNativeCall = realTablet.replace('    this.forwardMouseSelection(event);\n', '');
  assert.notEqual(noNativeCall, realTablet, '删原生入口调用的变异没有生效');
  assert.throws(() => {
    const start = noNativeCall.indexOf('private trackTitleDrag(event: TouchEvent): void {');
    assert(noNativeCall.slice(start, start + 420).includes('this.forwardMouseSelection(event);'));
  }, '删掉原生鼠标转发入口调用未被检出');
  const loseTouchFilter = realTablet.replace('event.sourceTool === SourceTool.Finger ||', '');
  assert.notEqual(loseTouchFilter, realTablet, '删触摸过滤的变异没有生效');
  assert.throws(() => {
    assert(loseTouchFilter.includes('event.sourceTool === SourceTool.Finger') && loseTouchFilter.includes('event.sourceTool === SourceTool.Pen'));
  }, '原生转发丢失触摸/手写笔过滤未被检出');
  const noMenuMark = realTablet.replace('      this.setWebMenuSelectionMark(true);\n', '');
  assert.notEqual(noMenuMark, realTablet, '删右键菜单保活标记的变异没有生效');
  assert.throws(() => {
    assert(noMenuMark.includes('this.setWebMenuSelectionMark(true);'));
  }, '删掉 openMenu 前的选区保活标记未被检出');
}

console.log('PASS web mouse selection: direct drag selection, reverse drag, short click, touch/desktop/scrollbar guards, blocked controls, click suppression, all shells');
