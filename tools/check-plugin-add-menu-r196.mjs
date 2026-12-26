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
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  client: join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js'),
  surface: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopNativePluginSurface.ets'),
  slot: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginManagerSlot.ets'),
  addMenu: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginAddMenu.ets'),
  pane: join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopPluginsPane.ets'),
  workspace: join(ROOT, 'entry', 'src', 'main', 'ets', 'pages', 'DesktopWorkspace.ets')
};

function loadSource(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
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

  const results = [];
  for (const mutation of mutations) {
    const next = { ...sources };
    for (const key of Object.keys(next)) {
      next[key] = mutation.patch(next[key]);
    }
    const problems = judge(next);
    const replay = replayChecks(next.client);
    const red = problems.length > 0 || replay.failed > 0;
    results.push({ name: mutation.name, red, problems, replayFailed: replay.failed });
  }
  return results;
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
