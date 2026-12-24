#!/usr/bin/env node
/**
 * 门禁：WebUI 全局触控滚动条垫片（WEB_TOUCH_SCROLLBAR_SHIM_JS）。
 *
 * 这是按「资源全局替换」做的：只注入一条 document-start CSS + document 捕获委托，
 * 不枚举滚动容器、不依赖官方类名，所以之后新增的滚动条（思考过程、表格、代码块、
 * 插件页面）自动生效。本门禁把垫片真跑在最小 DOM 桩里，验证：
 *   · 静止沿用官方细条，活动态通过 data 属性把横/纵滚动条加粗到 14px（!important 压过
 *     各组件自己的 ::-webkit-scrollbar 宽度）；
 *   · 滚动（含程序滚动、惯性滚动）会激活目标，停止 IDLE_MS 后自动缩回；
 *   · 按住滚动条（pointerdown 命中边缘槽）立即加粗，按住期间计时器不缩回，松开才缩回；
 *   · 拖动滑块真实更新 scrollTop/scrollLeft（含抓取偏移、轨道空白居中、上下/左右限幅、pointerId 隔离）；
 *   · 嵌套滚动容器按命中点选最内层真正可滚的那个；横/竖两个方向都识别；
 *   · 三个壳（entry/tablet/phone）都登记进 javaScriptOnDocumentStart 垫片清单。
 *
 * `--self-test` 的变异（宽度退回 5px / 去掉 !important / 删除 scroll 委托 / 松开不排计时）
 * 必须各自判红。
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const FILE = 'platform/src/main/ets/system/WebClipboard.ets';
const SHIM = 'WEB_TOUCH_SCROLLBAR_SHIM_JS';
const SHELLS = ['entry', 'tablet', 'phone'];
const ATTR = 'data-dshm-scrollbar-active';

function extractLiteral(source, name) {
  const head = 'export const ' + name + ': string = `';
  const at = source.indexOf(head);
  if (at < 0) throw new Error('找不到 ' + name);
  const start = at + head.length;
  let out = '';
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') { out += ch + (source[i + 1] || ''); i += 1; continue; }
    if (ch === '`') return out;
    out += ch;
  }
  throw new Error(name + ' 模板字面量未闭合');
}

function makeEnvironment() {
  const listeners = new Map();
  const styles = [];
  const allElements = [];
  const observers = [];
  const winListeners = new Map();
  const intervalCallbacks = [];
  let queryAllCalls = 0;
  let nextTimer = 1;
  const timers = new Map();
  class FakeElement {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.attrs = new Map();
      this.scrollHeight = 0;
      this.scrollWidth = 0;
      this.clientHeight = 0;
      this.clientWidth = 0;
      this.offsetHeight = 0;
      this.offsetWidth = 0;
      this.rect = { left: 0, top: 0, width: 0, height: 0 };
      this.border = { left: 0, right: 0, top: 0, bottom: 0 };
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.style = {};
      this.parentElement = null;
      this.isConnected = true;
      this.listeners = new Map();
      allElements.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    fire(type, event) {
      for (const fn of this.listeners.get(type) || []) fn(event);
    }
    appendChild(el) {
      this.children = this.children || [];
      this.children.push(el);
      el.parentElement = this;
      el.isConnected = true;
      return el;
    }
    removeChild(el) {
      if (this.children) this.children = this.children.filter((x) => x !== el);
      el.parentElement = null;
      el.isConnected = false;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    removeAttribute(k) { this.attrs.delete(k); }
    getBoundingClientRect() { return this.rect; }
  }
  const head = { appendChild(el) { if (el && el.tagName === 'STYLE') styles.push(el); } };
  const documentElement = new FakeElement('html');
  const document = {
    documentElement,
    head,
    body: documentElement,
    querySelectorAll() { queryAllCalls += 1; return allElements.slice(); },
    elementFromPointResult: null,
    elementFromPoint() { return this.elementFromPointResult; },
    createElement(tag) { return new FakeElement(tag); },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, capture: opts === true || !!(opts && opts.capture) });
    },
    getElementById(id) { return styles.find((s) => s.id === id) || null; }
  };
  class FakeResizeObserver {
    constructor(cb) { this.cb = cb; this.targets = []; observers.push(this); }
    observe(target) { if (!this.targets.includes(target)) this.targets.push(target); }
    unobserve(target) { this.targets = this.targets.filter((x) => x !== target); }
    disconnect() { this.targets = []; }
  }
  const window = {
    innerWidth: 1100,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    fire(type, event = {}) { for (const fn of winListeners.get(type) || []) fn(event); }
  };
  const context = vm.createContext({
    document, window, __DSHM_BRIDGES__: { platformViewWidth: () => 1100 }, ResizeObserver: FakeResizeObserver,
    console: { info() {}, warn() {}, error() {}, log() {} },
    setTimeout(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) { intervalCallbacks.push({ fn, ms }); return intervalCallbacks.length; },
    clearInterval() { /* 周期回调由桩持有 */ },
    getComputedStyle(el) {
      return {
        borderLeftWidth: (el.border.left || 0) + 'px',
        borderRightWidth: (el.border.right || 0) + 'px',
        borderTopWidth: (el.border.top || 0) + 'px',
        borderBottomWidth: (el.border.bottom || 0) + 'px',
        overflowY: el.overflowY || 'visible',
        overflowX: el.overflowX || 'visible'
      };
    }
  });
  function emit(type, event) {
    for (const entry of listeners.get(type) || []) entry.fn(event);
  }
  function runTimers() {
    while (timers.size > 0) {
      const [id, t] = timers.entries().next().value;
      timers.delete(id);
      t.fn();
    }
  }
  function fireInterval() { for (const entry of intervalCallbacks) entry.fn(); }
  return { context, document, documentElement, emit, runTimers, timers, styles, FakeElement, observers, window,
    intervalCallbacks, fireInterval, getQueryAllCalls: () => queryAllCalls };
}

function makeScroll(FakeElement, kind) {
  const el = new FakeElement('div');
  el.rect = { left: 10, top: 20, width: 100, height: 100 };
  if (kind === 'vertical') {
    el.offsetWidth = 100; el.offsetHeight = 100;
    el.clientWidth = 95; el.clientHeight = 100;
    el.scrollWidth = 95; el.scrollHeight = 500;
    el.overflowY = 'auto'; el.overflowX = 'hidden';
  } else if (kind === 'horizontal') {
    el.offsetWidth = 100; el.offsetHeight = 100;
    el.clientWidth = 100; el.clientHeight = 95;
    el.scrollWidth = 700; el.scrollHeight = 95;
    el.overflowY = 'hidden'; el.overflowX = 'auto';
  }
  return el;
}

function runShim(body) {
  const env = makeEnvironment();
  vm.runInContext(body, env.context, { filename: 'web-touch-scrollbar-shim.js' });
  return env;
}

function checkRegistration(sources) {
  for (const [shell, src] of Object.entries(sources)) {
    assert(src.includes("{ script: WEB_TOUCH_SCROLLBAR_SHIM_JS, scriptRules: ['*'] },"),
      shell + ' 壳没有把 WEB_TOUCH_SCROLLBAR_SHIM_JS 登记进 pickerShimScripts');
  }
}

function exercise(body, options = {}) {
  const env = runShim(body);
  const api = env.context.__DSHM_TOUCH_SCROLLBAR__;
  assert(api && typeof api.active === 'function', '缺少 __DSHM_TOUCH_SCROLLBAR__.active 诊断口');
  assert.equal(api.active(), 'none', '未滚动时不应激活任何元素');
  const style = env.styles.find((s) => s.id === 'dshm-touch-scrollbar-style');
  assert(style, '缺少 style#dshm-touch-scrollbar-style');
  assert(style.textContent.includes('[' + ATTR + ']::-webkit-scrollbar'), '活动态必须用属性选择器命中任意滚动元素');
  assert(style.textContent.includes('width:14px !important') && style.textContent.includes('height:14px !important'),
    '横纵滚动条都要加粗到 14px 且 !important 压过组件自带宽度');
  assert(style.textContent.includes('::-webkit-scrollbar-thumb'), '活动态滑块样式缺失');
  assert(style.textContent.includes('::-webkit-scrollbar{width:0 !important;height:0 !important;display:none !important}'),
    '必须隐藏会抢先消费指针的原生滚动条，由自绘 thumb 统一负责视觉与命中');
  assert(body.includes('data-dshm-scroll-hit') && body.includes('function refreshOverlays()'),
    '缺少覆盖原生滚动条的透明命中层/刷新逻辑');

  const vertical = makeScroll(env.FakeElement, 'vertical');
  const horizontal = makeScroll(env.FakeElement, 'horizontal');

  // 0) 静止周期节拍只回收断连覆盖层，不遍历 DOM；滚动 / 悬停置脏后下一节拍才全量扫描。
  assert(body.includes('function periodicTick()') && body.includes('function engaged()')
    && body.includes('FULL_SCAN_EVERY'), '周期节拍 / 交互态判定 / 兜底扫描节拍缺失');
  env.fireInterval();
  assert.equal(env.getQueryAllCalls(), 0, '静止周期节拍不应调用 querySelectorAll');
  env.emit('scroll', { target: vertical });
  env.fireInterval();
  assert(env.getQueryAllCalls() > 0, '滚动事件后周期节拍应解锁全量扫描');

  // 1) 动态插入的容器：仅靠文档级 scroll 捕获即可激活，静止后自动缩回。
  env.emit('scroll', { target: vertical });
  assert.equal(vertical.getAttribute(ATTR), '1', '滚动容器没有在活动时被标记');
  assert.equal(api.active(), 'DIV');
  assert(env.timers.size > 0, '滚动后必须排空闲计时器');
  env.runTimers();
  assert.equal(vertical.getAttribute(ATTR), null, '停止滚动后必须缩回');
  assert.equal(api.active(), 'none');

  // 2) 横向滚动（代码块、宽表格）同样生效，且切目标时旧元素立即缩回。
  env.emit('scroll', { target: horizontal });
  assert.equal(horizontal.getAttribute(ATTR), '1', '横向滚动条未激活');
  env.emit('scroll', { target: vertical });
  assert.equal(vertical.getAttribute(ATTR), '1', '切到新滚动目标时未激活');
  assert.equal(horizontal.getAttribute(ATTR), null, '切换滚动目标后旧滚动条未立即缩回');
  env.runTimers();
  assert.equal(vertical.getAttribute(ATTR), null);

  // 3) 按住竖向滚动条上的滑块：立即加粗，拖动时真的按比例改 scrollTop；按住期间不缩回。
  // 竖轨 rect.top=20, clientHeight=100, scrollHeight=500 → maxScroll=400；初始 thumb=24, travel=76。
  const down = {
    pointerType: 'touch', button: 0, pointerId: 7, clientX: 10 + 97, clientY: 20 + 10,
    composedPath: () => [vertical]
  };
  // 先有一次滚动（已有空闲计时器在等），在计时器到点前按住滚动条：
  // 原实现必须让「按住」压过这次空闲缩回。
  env.emit('scroll', { target: vertical });
  assert(env.timers.size > 0);
  env.emit('pointerdown', down);
  assert.equal(api.pressed(), true, '命中竖向滚动条槽位时 pressed 应为 true');
  assert.equal(vertical.getAttribute(ATTR), '1', '按住滚动条未立即加粗');
  assert.equal(vertical.scrollTop, 0, '按下滑块本身不应跳位置');
  env.runTimers();
  assert.equal(vertical.getAttribute(ATTR), '1', '手指还按着时被空闲计时器缩回了');

  let moveEvent = {
    pointerType: 'touch', pointerId: 7, clientX: 10 + 97, clientY: 20 + 50, cancelable: true,
    defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }
  };
  env.emit('pointermove', moveEvent);
  assert.ok(Math.abs(vertical.scrollTop - (40 / 76) * 400) < 0.001,
    '拖动竖向滑块没有按抓取偏移/轨道可移动距离更新 scrollTop');
  assert.equal(moveEvent.defaultPrevented, true, '拖动滚动条时 pointermove 未 preventDefault');
  moveEvent = { pointerType: 'touch', pointerId: 7, clientX: 10 + 97, clientY: 20 + 90, cancelable: true };
  env.emit('pointermove', moveEvent);
  assert.equal(vertical.scrollTop, 400, '拖到竖轨底部应滚到最大 scrollTop');
  env.emit('pointermove', { pointerType: 'touch', pointerId: 7, clientX: 10 + 97, clientY: 20 + 2 });
  assert.equal(vertical.scrollTop, 0, '拖回竖轨顶部应回到 scrollTop=0');
  env.emit('pointermove', { pointerType: 'touch', pointerId: 99, clientX: 10 + 97, clientY: 20 + 90 });
  assert.equal(vertical.scrollTop, 0, '其它 pointerId 的 move 不应抢当前拖动');
  env.emit('pointerup', { pointerType: 'touch', pointerId: 99 });
  assert.equal(api.pressed(), true, '其它 pointerId 的松手不应结束当前拖动');
  env.emit('pointerup', { pointerType: 'touch', pointerId: 7, clientX: 10 + 97, clientY: 20 + 50 });
  assert.ok(Math.abs(vertical.scrollTop - (40 / 76) * 400) < 0.001, '松手应停在最后拖动位置');
  assert.equal(api.pressed(), false);
  assert(env.timers.size > 0, '松开后应排缩回计时');
  env.runTimers();
  assert.equal(vertical.getAttribute(ATTR), null, '松开并停止后滚动条未缩回');
  // 轨道空白处按下（不是 thumb）应把 thumb 中心对到指针，再随拖动走。
  vertical.scrollTop = 0;
  env.emit('pointerdown', {
    pointerType: 'touch', button: 0, pointerId: 8, clientX: 10 + 97, clientY: 20 + 60,
    composedPath: () => [vertical]
  });
  env.emit('pointermove', { pointerType: 'touch', pointerId: 8, clientX: 10 + 97, clientY: 20 + 70 });
  assert.ok(Math.abs(vertical.scrollTop - (58 / 76) * 400) < 0.001, '点击竖轨空白后拖动没有把滑块中心移到指针下');
  env.emit('pointerup', { pointerType: 'touch', pointerId: 8 });
  env.runTimers();

  // 4) 点在内容区不能误判成滚动条；点更深层的非滚动子节点则命中祖先滚动条（嵌套按命中点选）。
  const inner = new env.FakeElement('span');
  const contentDown = { pointerType: 'mouse', button: 0, clientX: 50, clientY: 60, composedPath: () => [vertical] };
  env.emit('pointerdown', contentDown);
  assert.equal(api.pressed(), false, '点在内容区不应进入按住滚动条状态');
  env.emit('pointerdown', {
    pointerType: 'mouse', button: 0, clientX: 10 + 97, clientY: 20 + 50,
    composedPath: () => [inner, vertical]
  });
  assert.equal(api.pressed(), true, '嵌套子节点上的滚动条边缘点击应命中祖先滚动容器');
  env.emit('pointercancel', {});
  env.runTimers();
  assert.equal(vertical.getAttribute(ATTR), null);

  // 5) 横向滚动条底边同样可用：拖 thumb 真正更新 scrollLeft（edge 命中 + 按比例映射）。
  horizontal.scrollLeft = 0;
  env.emit('pointerdown', {
    pointerType: 'mouse', button: 0, pointerId: 9, clientX: 10 + 10, clientY: 20 + 97,
    composedPath: () => [horizontal]
  });
  assert.equal(api.pressed(), true, '横向滚动条底边命中失败');
  assert.equal(horizontal.getAttribute(ATTR), '1', '按住横向滚动条未立即加粗');
  env.runTimers();
  assert.equal(horizontal.getAttribute(ATTR), '1', '按住横向滚动条期间被缩回');
  // 横轨 left=10, clientWidth=100, scrollWidth=700 → maxScroll=600；初始 thumb=24, travel=76。
  env.emit('pointermove', { pointerType: 'mouse', pointerId: 9, clientX: 10 + 50, clientY: 20 + 97 });
  assert.ok(Math.abs(horizontal.scrollLeft - (40 / 76) * 600) < 0.001, '拖动横向滑块没有更新 scrollLeft');
  env.emit('pointermove', { pointerType: 'mouse', pointerId: 9, clientX: 10 + 90, clientY: 20 + 97 });
  assert.equal(horizontal.scrollLeft, 600, '拖到横轨最右应滚到最大 scrollLeft');
  env.emit('pointermove', { pointerType: 'mouse', pointerId: 9, clientX: 10 + 2, clientY: 20 + 97 });
  assert.equal(horizontal.scrollLeft, 0, '拖回横轨最左应回到 scrollLeft=0');
  env.emit('pointerup', { pointerType: 'mouse', pointerId: 9, clientX: 10 + 50, clientY: 20 + 97 });
  assert.ok(Math.abs(horizontal.scrollLeft - (40 / 76) * 600) < 0.001, '横向松手位置不对');
  env.runTimers();
  assert.equal(horizontal.getAttribute(ATTR), null, '松开横向滚动条后未缩回');

  // 6) ArkWeb 悬浮滚动条：offsetWidth-clientWidth=0（没有占位槽），仍须在右缘有真实抓取区。
  const overlay = new env.FakeElement('div');
  overlay.rect = { left: 10, top: 20, width: 100, height: 100 };
  overlay.offsetWidth = 100; overlay.offsetHeight = 100;
  overlay.clientWidth = 100; overlay.clientHeight = 100;
  overlay.scrollWidth = 100; overlay.scrollHeight = 500;
  env.emit('scroll', { target: overlay });
  env.runTimers();
  env.emit('pointerdown', {
    pointerType: 'touch', button: 0, pointerId: 10, clientX: 10 + 98, clientY: 20 + 10,
    composedPath: () => [overlay]
  });
  assert.equal(api.pressed(), true, '悬浮滚动条无布局槽宽时右缘命中失败');
  assert.equal(overlay.getAttribute(ATTR), '1', '悬浮滚动条按下未激活');
  env.emit('pointermove', { pointerType: 'touch', pointerId: 10, clientX: 10 + 98, clientY: 20 + 50 });
  assert.ok(Math.abs(overlay.scrollTop - (40 / 76) * 400) < 0.001, '悬浮滚动条拖动未更新 scrollTop');
  env.emit('pointerup', { pointerType: 'touch', pointerId: 10 });
  env.runTimers();
  assert.equal(overlay.getAttribute(ATTR), null);

  // 7) 原生滚动条被隐藏，由命中层里的自绘 thumb 同时负责视觉和拖动；DOM 目标是命中层也能抓到宿主。
  const vOverlay = vertical.__dshmScrollOverlayY;
  assert(vOverlay, '可滚动容器未创建竖向透明命中层');
  assert.equal(vOverlay.style.display, 'block');
  assert.equal(vOverlay.style.left, '86px', '竖向命中层应覆盖右侧 24px 抓取带');
  assert.equal(vOverlay.style.width, '24px');
  assert.equal(vOverlay.style.height, '100px');
  assert(horizontal.__dshmScrollOverlayX, '横向可滚容器未创建命中层');
  const vThumb = vOverlay.__dshmScrollThumb;
  const hThumb = horizontal.__dshmScrollOverlayX.__dshmScrollThumb;
  assert(vThumb && hThumb, '命中层缺少自绘 thumb');
  vertical.scrollTop = 0;
  env.emit('scroll', { target: vertical });
  env.runTimers();
  assert.equal(vThumb.style.width, '8px', '静止时竖条应显示 8px thumb');
  assert.equal(vThumb.style.right, '0px', '竖条 thumb 应锚定命中层右缘（宽度动画不漂移）');
  assert.equal(vThumb.style.left, 'auto');
  assert.equal(vThumb.style.height, '24px', '竖条 thumb 长度应按视口/内容比并保持最小 24px');
  assert.equal(vThumb.style.top, '0px');
  assert.equal(hThumb.style.height, '8px', '静止时横条应显示 8px thumb');
  assert.equal(hThumb.style.width, '24px', '横条 thumb 长度应按视口/内容比并保持最小 24px');
  assert.equal(hThumb.style.bottom, '0px', '横条 thumb 应锚定命中层底缘');
  assert(vThumb.style.cssText.includes('transition:width .22s cubic-bezier(.22,.61,.36,1)') &&
    vThumb.style.cssText.includes('height .22s cubic-bezier(.22,.61,.36,1)'),
  '自绘 thumb 的变宽/变窄缺少平滑缓动过渡');
  const overlayDown = {
    pointerType: 'mouse', button: 0, pointerId: 11, clientX: 10 + 97, clientY: 20 + 10,
    cancelable: true, defaultPrevented: false,
    composedPath: () => [vOverlay], preventDefault() { this.defaultPrevented = true; }
  };
  env.emit('pointerdown', overlayDown);
  assert.equal(api.pressed(), true, '命中透明层按下未进入滚动条拖动');
  assert.equal(overlayDown.defaultPrevented, true, '命中透明层按下未阻止默认焦点/选择');
  assert.equal(vThumb.style.width, '12px', '按住/滚动活动态自绘 thumb 未加宽到 12px');
  env.emit('pointermove', { pointerType: 'mouse', pointerId: 11, clientX: 10 + 97, clientY: 20 + 50 });
  assert.ok(Math.abs(vertical.scrollTop - (40 / 76) * 400) < 0.001, '从透明层拖动未更新宿主 scrollTop actual=' + vertical.scrollTop);
  assert.equal(vThumb.style.top, '40px', '拖动时自绘 thumb 位置未跟随 scrollTop');
  env.emit('pointerup', { pointerType: 'mouse', pointerId: 11, clientX: 10 + 97, clientY: 20 + 50 });
  env.runTimers();
  assert.equal(vThumb.style.width, '8px', '空闲缩回后自绘 thumb 未恢复静止宽度');

  // 8) 鼠标悬停在命中层/自绘滚动条上立刻变宽，移出平滑缩回；触摸不改变 hover 状态。
  vOverlay.fire('pointerenter', { pointerType: 'mouse' });
  assert.equal(vThumb.style.width, '12px', '鼠标悬停滚动条时未立即变宽');
  assert.equal(vThumb.style.right, '0px', '悬停变宽时仍应保持右缘锚定');
  env.runTimers();
  assert.equal(vThumb.style.width, '12px', '鼠标仍悬停时不应被空闲计时器缩回');
  vOverlay.fire('pointerleave', { pointerType: 'mouse' });
  assert.equal(vThumb.style.width, '8px', '鼠标移出滚动条后未恢复细条');
  vOverlay.fire('pointerenter', { pointerType: 'touch' });
  assert.equal(vThumb.style.width, '8px', '触摸 pointerenter 不应伪造鼠标悬停态');
  const hOverlay = horizontal.__dshmScrollOverlayX;
  hOverlay.fire('pointerenter', { pointerType: 'mouse' });
  assert.equal(hThumb.style.height, '12px', '鼠标悬停横向滚动条时未立即变宽');
  assert.equal(hThumb.style.bottom, '0px');
  hOverlay.fire('pointerleave', { pointerType: 'mouse' });
  assert.equal(hThumb.style.height, '8px', '横向滚动条移出后未恢复细条');

  // 9) 模型输出的宽表格：默认 .md-table-wide 靠 :hover 才把 overflow-x 从 hidden 切到 scroll。
  //    鼠标一进入表格候选区就必须立刻建横向命中层，不能等 900ms 周期扫描。
  const tableScroll = new env.FakeElement('div');
  tableScroll.className = 'tableScroll md-table-wide';
  tableScroll.rect = { left: 50, top: 200, width: 200, height: 100 };
  tableScroll.offsetWidth = 200; tableScroll.offsetHeight = 100;
  tableScroll.clientWidth = 200; tableScroll.clientHeight = 100;
  tableScroll.scrollWidth = 700; tableScroll.scrollHeight = 100;
  tableScroll.overflowX = 'hidden'; tableScroll.overflowY = 'visible';
  const tableChild = new env.FakeElement('table');
  tableChild.parentElement = tableScroll;
  env.emit('pointerover', { pointerType: 'mouse', target: tableChild });
  const tableOverlay = tableScroll.__dshmScrollOverlayX;
  assert(tableOverlay, '宽表格 hover 后未立即创建横向命中层');
  assert.equal(tableOverlay.style.display, 'block');
  assert.equal(tableOverlay.style.left, '50px');
  assert.equal(tableOverlay.style.top, '276px', '横向命中层应覆盖表格底部 24px 抓取带');
  assert.equal(tableOverlay.style.width, '200px');
  assert.equal(tableOverlay.style.height, '24px');
  const tableThumb = tableOverlay.__dshmScrollThumb;
  assert.ok(tableThumb && Math.abs(parseFloat(tableThumb.style.width) - (200 / 700) * 200) < 0.01,
    '宽表格横向 thumb 长度未按视口/表格宽度比例计算');
  tableOverlay.fire('pointerenter', { pointerType: 'mouse' });
  assert.equal(tableThumb.style.height, '12px', '悬停宽表格横向滚动条时未加宽');
  env.emit('scroll', { target: tableScroll });
  env.runTimers();
  assert.equal(tableOverlay.style.display, 'block', '命中层处于 hover/活动态时被 overflow:hidden 周期扫描误隐藏');
  tableOverlay.fire('pointerleave', { pointerType: 'mouse' });
  env.runTimers();
  assert.equal(tableOverlay.style.display, 'none', '离开宽表格后横向命中层未收起');
  const touchTable = new env.FakeElement('div');
  touchTable.className = 'tableScroll md-table-wide';
  touchTable.overflowX = 'hidden'; touchTable.scrollWidth = 700; touchTable.clientWidth = 200;
  env.emit('pointerover', { pointerType: 'touch', target: touchTable });
  assert(!touchTable.__dshmScrollOverlayX, '触摸 pointerover 不应按鼠标 hover 提前展开宽表格滚动条');

  // 10) 窗口布局改变时实时跟随：ResizeObserver 回调立即按新 rect/新尺寸重排覆盖层，不等待周期扫描。
  const sizeObserver = env.observers.find((o) => o.targets.includes(vertical));
  assert(sizeObserver, '竖向滚动宿主未注册 ResizeObserver（布局改变无法实时跟随）');
  assert(sizeObserver.targets.includes(env.document.documentElement), '文档根未观察，窗口尺寸变化无法即时刷新全部覆盖层');
  assert(sizeObserver.targets.includes(horizontal) && sizeObserver.targets.includes(tableScroll),
    '横向滚动宿主/宽表格宿主未注册 ResizeObserver');
  vertical.rect = { left: 130, top: 70, width: 160, height: 220 };
  vertical.offsetWidth = 160; vertical.offsetHeight = 220;
  vertical.clientWidth = 155; vertical.clientHeight = 220;
  const beforeThumbTop = parseFloat(vThumb.style.top);
  sizeObserver.cb([{ target: vertical }]);
  assert.equal(vOverlay.style.left, '266px', 'ResizeObserver 回调后竖条命中层未立即跟随宿主新左缘');
  assert.equal(vOverlay.style.top, '70px', 'ResizeObserver 回调后竖条命中层未立即跟随宿主新顶缘');
  assert.equal(vOverlay.style.height, '220px', 'ResizeObserver 回调后竖条命中层未立即跟随宿主新高度');
  assert.ok(parseFloat(vThumb.style.top) > beforeThumbTop, '宿主变高后自绘 thumb 位置/长度未立即重算');
  horizontal.rect = { left: 60, top: 40, width: 300, height: 150 };
  horizontal.offsetWidth = 300; horizontal.offsetHeight = 150;
  horizontal.clientWidth = 300; horizontal.clientHeight = 145;
  env.window.fire('resize');
  assert.equal(horizontal.__dshmScrollOverlayX.style.left, '60px', 'window.resize 后横条命中层未立即跟随宿主新左缘');
  assert.equal(horizontal.__dshmScrollOverlayX.style.top, '166px', 'window.resize 后横条命中层未立即跟随宿主新底缘');
  assert.equal(horizontal.__dshmScrollOverlayX.style.width, '300px', 'window.resize 后横条命中层未立即跟随宿主新宽度');

  if (!options.skipRegistration) {
    const sources = {};
    for (const shell of SHELLS) sources[shell] = readFileSync(shell + '/src/main/ets/pages/WebApp.ets', 'utf8');
    checkRegistration(sources);
  }
  return env;
}

const source = readFileSync(FILE, 'utf8');
const body = extractLiteral(source, SHIM);
assert(!body.includes('`'), '垫片体内不得再有反引号（会截断 ArkTS 模板字面量）');
exercise(body);

if (process.argv.includes('--self-test')) {
  const noMovePrevent = body.replace(/  function onPointerMove\(e\) \{[\s\S]*?\n  \}/, (fn) =>
    fn.replace("    if (e.cancelable !== false && typeof e.preventDefault === 'function') { e.preventDefault(); }\n", ''));
  const mutations = [
    ['加粗宽度退回 5px', body.replace("var ACTIVE_WIDTH = '14px';", "var ACTIVE_WIDTH = '5px';")],
    ['去掉 width 的 !important', body.replace("' !important;height:'", "';height:'")],
    ['删除 scroll 捕获注册', body.replace("document.addEventListener('scroll', onScroll, { capture: true, passive: true });", '')],
    ['空闲计时忽略按住状态', body.replace('if (!pressed) { clearActive(); }', 'clearActive();')],
    ['去掉 pointerdown 命中处理', body.replace('pressed = true;\n        activate(hit.el);\n        startScrollDrag(hit, e);', '')],
    ['删 pointermove 拖动监听', body.replace("  document.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });\n", '')],
    ['竖向拖动不更新 scrollTop', body.replace('drag.el.scrollTop = next;', 'drag.el.scrollTop = drag.el.scrollTop;')],
    ['横向拖动不更新 scrollLeft', body.replace('drag.el.scrollLeft = next;', 'drag.el.scrollLeft = drag.el.scrollLeft;')],
    ['拖动滚动条不阻止默认动作', noMovePrevent],
    ['悬浮滚动条最小抓取宽度退回 0', body.replace('var HIT_SLOP = 24;', 'var HIT_SLOP = 0;')],
    ['透明命中层不映射回滚动宿主', body.replace('      if (hit === null && path[i] && path[i].__dshmScrollHost) {\n        hit = hitScrollbar(path[i].__dshmScrollHost, e.clientX, e.clientY);\n      }\n', '')],
    ['原生滚动条未隐藏（仍抢命中）', body.replace('::-webkit-scrollbar{width:0 !important;height:0 !important;display:none !important}', '')],
    ['自绘 thumb 不跟随滚动位置', body.replace("vt.top = vPos + 'px';", "vt.top = '0px';")],
    ['自绘 thumb 活动态不加宽', body.replace('var vWidth = (active === el || hovered === el) ? 12 : 8;', 'var vWidth = 8;')],
    ['鼠标悬停不触发动效', body.replace("        hovered = el;\n        updateOverlayVisual(el);\n", '')],
    ['自绘 thumb 缺丝滑过渡缓动', body.replace('width .22s cubic-bezier(.22,.61,.36,1)', 'width 0s linear')],
    ['宽表 hover 不即时建横向层', body.replace("            ensureOverlay(el, 'x');\n", '')],
    ['滚动宿主不注册 ResizeObserver', body.replace('    observeLayout(el);\n    placeOverlay(el, node, axis);', '    placeOverlay(el, node, axis);')],
    ['window.resize 不立即刷新覆盖层', body.replace("      window.addEventListener('resize', function () { refreshOverlays(); });\n", '')],
    ['静止节拍仍全量遍历 DOM（门控被去掉）', body.replace(
      'if (engaged() || layoutDirty || idleScanTicks >= FULL_SCAN_EVERY) {',
      'if (true) {')],
    ['周期节拍绕过 periodicTick 直连全量扫描', body.replace(
      'setInterval(periodicTick, 900);', 'setInterval(refreshOverlays, 900);')]
  ];
  for (const [name, mutated] of mutations) {
    assert.notEqual(mutated, body, '变异体没有生效：' + name);
    let threw = false;
    try { exercise(mutated, { skipRegistration: true }); } catch (err) { threw = true; }
    assert.equal(threw, true, '自检变异体未被检出：' + name);
  }
  const sourceWithoutInject = readFileSync(SHELLS[1] + '/src/main/ets/pages/WebApp.ets', 'utf8')
    .replace("{ script: WEB_TOUCH_SCROLLBAR_SHIM_JS, scriptRules: ['*'] },", '');
  assert(!sourceWithoutInject.includes("{ script: WEB_TOUCH_SCROLLBAR_SHIM_JS, scriptRules: ['*'] },"));
  assert.throws(() => checkRegistration({ tablet: sourceWithoutInject }), '缺少注入登记的变异体未被检出');
}

console.log('PASS web touch scrollbar: global CSS, scroll activity, real vertical/horizontal thumb dragging, press-to-widen, release-to-shrink, nested, all shells');
