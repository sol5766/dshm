#!/usr/bin/env node
/**
 * 门禁：真实 `client.js` 装载下的槽位接线 DOM 集成测试（qa-slot-dom-integration）。
 *
 * 【为什么另开一条】`qa-slot-runtime` 只做静态文本扫描 + 合成槽位服务，它证明不了
 * "宿主真的会按 mode 去读真实槽位台账"。本工具把仓内真实
 * `hostcore/plugins/dshm-native-plugin-surface/lib/client.js` 原样放进 `node:vm`
 * 执行（同一份源码，不复制、不改写），用记录型槽位服务冒充宿主注入的 `ctx.slots`，
 * 再读宿主自己产出的 `__DSHM_NATIVE_PLUGIN_SURFACE__.snapshot()`：
 *
 *   · **实际注册**：家族槽里真的存在第三方注册时，快照必须逐字报出该槽名；
 *   · **未注册不遮挡**：台账为空时快照必须是空清单（不凭空造内容，也不拿别的族顶替）；
 *   · **目标隔离**：跨族注册只出现在它自己的 kind 下，不会串进当前 mode 的族；
 *   · **契约一致**：真实客户端报出的槽名必须在契约里登记为 native 且 mode 相同；
 *   · **内置隔离**：打包态（按 pack-core 同一锚点填入随包模块）里官方模块的注册不算第三方；
 *   · **目标同构**：这些 mode 下宿主会同时注入精确 assistant 目标，夹具必须同构注入；
 *   · **共享通道**：`tool-node` / `command-view` 的契约挂载 mode 已是 `node-lane` —— 一条
 *     文档同时承载命令 / 工具两族（含 `tool.view.cordis`）。原子 mode 用例逐族保留，
 *     另外补共享通道自己的族间 / 跨会话目标隔离；
 *   · **命中快照**：只锚定「精确 node key + 同会话 + 同模式」的原生矩形；尾段同名 key、
 *     越界坐标、非正尺寸、跨会话 / 跨模式载荷一律不入账；
 *   · **非模式零副作用**：缺省 / 未声明 mode 时不建桥、不读台账、不写根属性。
 *
 * 【构造方式】沿用 `tools/check-native-plugin-surface.mjs` 的装载法：
 * `window.__ModuleLoader__.load({factory})` → `factory(require)` 拿到 `apply`，
 * 假 DOM 还原 `html > body > #root` 宿主树与真实父子关系，节点带
 * `parentElement / matches / closest / querySelector(All)` 与计算样式（hidden 属性按 UA
 * 规则折成 display:none），seat 默认嵌在目标会话根内；`ctx.effect` 立即执行并收回清理函数。
 * 断言读的是宿主快照而不是本工具自己模拟的逻辑 ⇒ 排除"只测自己"的假阳性。
 * 盘上源码原样装载；只有自检变异和打包态用例按文档锚点在内存里替换，不写回文件。
 *
 * 【自检】`--self-test` 除跑正式断言外，还会：
 *   ① 在内存中把真实源码的 `entriesOfSlot(name)` 读数掐掉（合成变异体），必须判红；
 *   ② 给每条族用例追加一个不存在的期望槽名，必须判红；
 *   ③ 把几何精确命中放宽成尾段模糊命中，共享通道的命中快照必须判红；
 *   ④ 把 `boundConversationSessionRoot` 退化成只信注入 ID（不核对真实正文根），必须判红；
 *   ⑤ 放宽唯一目标根要求（严格检查失败后首根匹配即放行），重复目标根必须判红；
 *   ⑥ 忽略正文根归属（根属于别的会话也放行），错根 / 切换必须判红。
 *   ⑦ 恢复无几何的旧标记，或绕过前置链来源、会话、初测或空内容闸门，必须分别判红。
 * 根判据兼容真实并存：只让唯一可用的目标会话根参与，另一个不同会话的可见根不阻断；
 * 0 个 / 重复目标根（含嵌套重复）拒绝；祖先 hidden / aria-hidden / display:none 排除，
 * 但宿主自己隐藏 body / #root 兼容；座位扫描、可见标记与几何都限定在目标根且用
 * `closest('[data-conversation-content]')` 排除嵌套子会话。
 *
 * 【用法】
 *   node tools/qa-slot-dom-integration.mjs             # 检查
 *   node tools/qa-slot-dom-integration.mjs --json      # 机器可读结果
 *   node tools/qa-slot-dom-integration.mjs --self-test # 真实断言 + 合成变异
 *
 * 退出码：0 通过；1 判红；3 前置缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = join(ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js');
const CONTRACT = join(ROOT, 'tools', 'lib', 'webui-slot-contract.json');
const ARGS = new Set(process.argv.slice(2));
const MODE_ATTR = 'data-dshm-native-plugin-surface';
/** 命令族白名单槽（client.js CHAT_NODE_SEAT_SLOTS['command-view']）。 */
const COMMAND_VIEW_SLOTS = ['conversation.chat.commandview'];
/**
 * 工具族白名单槽（client.js CHAT_NODE_SEAT_SLOTS['tool-node']）。
 * `tool.view.cordis` 是工具卡行内的 keyed 业务子槽（CordisRunRow 的 renderSlot），
 * 随父工具卡 seat 一起在 node-lane 原位承载，不新增 kind。
 */
const TOOL_NODE_SLOTS = ['tool.call.toolview', 'tool.call.images', 'tool.view.cordis'];

/**
 * 逐 mode 用例：真实客户端按 kind 读这些白名单槽（见 client.js
 * `CHAT_NODE_SEAT_SLOTS` / `ASSISTANT_RENDER_CHAT_BODY_SLOTS`）。
 * `seats` 按 kind 断言，`body` 按正文槽名断言，`foreign` 用来证明跨族隔离。
 *
 * `contractMode`：该族在契约里登记的**挂载 mode**。命令 / 工具两族的 ArkUI 侧真实挂载
 * mode 已统一成 `node-lane`（一条透明正文宿主同时承载两族），原子 mode 只是宿主
 * `CHAT_NODE_SEAT_KINDS` 里的座位 kind，因此原子用例仍然保留（证明单族选座 / 隔离），
 * 但契约一致性必须按 `contractMode` 断言。
 *
 * `lane: true` 的用例是**共享通道**：一条 node-lane 文档同时承载命令 / 工具两族，
 * 用来证明「族间不顶替 / 跨会话不串目标 / 正文槽不串族」。
 */
const CASES = [
  {
    mode: 'tool-node',
    contractMode: 'node-lane',
    seats: { 'tool-node': TOOL_NODE_SLOTS },
    body: [],
    foreign: { kind: 'command-view', name: 'conversation.chat.commandview' }
  },
  {
    mode: 'command-view',
    contractMode: 'node-lane',
    seats: { 'command-view': COMMAND_VIEW_SLOTS },
    body: [],
    foreign: { kind: 'tool-node', name: 'tool.call.toolview' }
  },
  {
    mode: 'trajectory-node',
    seats: { 'trajectory-node': ['conversation.trajectory.images'] },
    body: [],
    foreign: { kind: 'command-view', name: 'conversation.chat.commandview' }
  },
  {
    mode: 'assistant-render',
    seats: {},
    body: ['conversation.chat.reasoning.body', 'conversation.chat.message.images'],
    foreign: { kind: 'tool-node', name: 'tool.call.toolview' }
  },
  {
    mode: 'node-lane',
    lane: true,
    seats: { 'command-view': COMMAND_VIEW_SLOTS, 'tool-node': TOOL_NODE_SLOTS },
    body: [],
    foreign: { kind: 'trajectory-node', name: 'conversation.trajectory.images' }
  }
];

/** 打包时由 tools/pack-core.mjs 填入真实随包模块名的唯一占位锚点。 */
const BUNDLED_ANCHOR = '/* DSHM_BUNDLED_WEB_MODULES */ []';
/** 打包态确实出现在 `BUNDLED_WEB_MODULES` 里的官方 WebUI 模块（pack-core 同一口径）。 */
const BUNDLED_MODULE = '@deepseek-ai/dsh-client-ui-chat';
/** 真实第三方模块：不在随包集合内，必须被当成外部注册。 */
const THIRD_PARTY_MODULE = '@acme/dsh-qa-widgets';
/** 走 `applyAssistantActionsMode` 的 mode：真实宿主会同时注入 assistant 目标。 */
const SEAT_MODES = new Set(CASES.map((testCase) => testCase.mode));

/** 记录型槽位台账：只回答"有没有注册"，并把每次读取记下来。 */
function makeSlots(registered, moduleId = THIRD_PARTY_MODULE) {
  const names = new Set(registered);
  const calls = [];
  const row = (name) => ({ module: moduleId, options: { id: name, label: () => name },
    ...(name === 'conversation.chat.user.before' ? { select: () => { calls.push('select:' + name); } } : {}) });
  const read = (api, name) => {
    calls.push(`${api}:${name}`);
    return names.has(name) ? [row(name)] : [];
  };
  return {
    calls, names,
    slots: {
      entriesOfSlot: (name) => read('entriesOfSlot', name),
      entries: (name) => read('entries', name),
      subscribe: (name) => { calls.push(`subscribe:${name}`); return () => {}; },
      register: (entry) => { calls.push(`register:${entry?.name ?? ''}`); return () => {}; },
      inject: (name, run) => { calls.push(`inject:${name}`); return run(); }
    }
  };
}

/**
 * 轻量 DOM 选择器解析：支持标签、#id、.class 与 `[name]` / `[name="value"]`
 * （可串联、可用逗号分组）。假 DOM 只服务真实客户端用到的简单选择器；含层级 / 伪类
 * 的一律判为不可匹配（返回 null），绝不把"看不懂的选择器"当成"匹配全部"。
 */
function parseSelector(selector) {
  const groups = [];
  for (const raw of String(selector).split(',')) {
    const text = raw.trim();
    if (text.length === 0) continue;
    const conditions = { tag: null, id: null, classes: [], attrs: [] };
    let index = 0;
    let valid = true;
    let matched = false;
    while (index < text.length) {
      const ch = text[index];
      const rest = text.slice(index);
      let match;
      if (ch === '[') {
        match = /^\[([^\]="']+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
        if (!match) { valid = false; break; }
        const value = match[2] !== undefined ? match[2] : (match[3] !== undefined ? match[3] : match[4]);
        conditions.attrs.push({ name: match[1], value });
        index += match[0].length;
        matched = true;
        continue;
      }
      if (ch === '#') {
        match = /^#([\w-]+)/.exec(rest);
        if (!match) { valid = false; break; }
        conditions.id = match[1];
        index += match[0].length;
        matched = true;
        continue;
      }
      if (ch === '.') {
        match = /^\.([\w-]+)/.exec(rest);
        if (!match) { valid = false; break; }
        conditions.classes.push(match[1]);
        index += match[0].length;
        matched = true;
        continue;
      }
      if (/^[a-zA-Z]/.test(ch)) {
        match = /^([a-zA-Z][\w-]*)/.exec(rest);
        conditions.tag = match[1].toLowerCase();
        index += match[0].length;
        matched = true;
        continue;
      }
      valid = false;
      break;
    }
    if (!valid || !matched) return null;
    groups.push(conditions);
  }
  return groups.length === 0 ? null : groups;
}

/** 单元素是否命中已解析的选择器组。 */
function elementMatches(node, groups) {
  if (node === null || node === undefined || typeof node.getAttribute !== 'function') return false;
  const tag = String(node.tagName ?? '').toLowerCase();
  const read = (name) => {
    try { return node.getAttribute(name); } catch (error) { return null; }
  };
  return groups.some((group) => {
    if (group.tag !== null && tag !== group.tag) return false;
    if (group.id !== null && read('id') !== group.id) return false;
    if (group.classes.length > 0) {
      const names = String(read('class') ?? '').split(/\s+/);
      if (!group.classes.every((name) => names.includes(name))) return false;
    }
    return group.attrs.every((condition) => read(condition.name) !== null &&
      (condition.value === undefined || read(condition.name) === condition.value));
  });
}

/** 计算样式：内联 display 优先，其次 `__computedStyle`，hidden 属性按 UA 规则折成 display:none。 */
function computedStyleOf(node) {
  if (node === null || node === undefined || typeof node !== 'object') {
    return { display: 'block', visibility: 'visible' };
  }
  const props = node.styleProps;
  const inlineDisplay = props && typeof props.get === 'function' && props.has('display') ? props.get('display') : '';
  const base = node.__computedStyle ?? {};
  let display = inlineDisplay.length > 0 ? inlineDisplay : (base.display ?? 'block');
  if (inlineDisplay.length === 0 && typeof node.hasAttribute === 'function') {
    let hidden = false;
    try { hidden = node.hasAttribute('hidden'); } catch (error) { hidden = false; }
    if (hidden) display = 'none';
  }
  return { display, visibility: base.visibility ?? 'visible' };
}

/** 通用假元素：属性表 + 可写内联样式 + 计算样式 + 真实父子关系与 DOM 查询方法。 */
function makeElementNode(entries, computedStyle = { display: 'block' }, spec = {}) {
  const attributes = new Map(entries);
  const styleProps = new Map();
  const style = {
    setProperty: (name, value) => { styleProps.set(name, String(value)); },
    removeProperty: (name) => {
      // CSSOM 删除 inset 简写时也会删除其四个长属性。
      if (name === 'inset') for (const side of ['left', 'right', 'top', 'bottom']) styleProps.delete(side);
      styleProps.delete(name);
      return '';
    },
    getPropertyValue: (name) => (styleProps.has(name) ? styleProps.get(name) : '')
  };
  for (const prop of ['display', 'visibility']) {
    Object.defineProperty(style, prop, {
      get: () => (styleProps.has(prop) ? styleProps.get(prop) : ''),
      set: (value) => { styleProps.set(prop, String(value)); },
      enumerable: true,
      configurable: true
    });
  }
  const node = {
    nodeType: 1,
    dispatchEvent() {},
    toggleAttribute(name, enabled) { if (enabled) attributes.set(name, ''); else attributes.delete(name); },
    tagName: String(spec.tag ?? 'div').toUpperCase(),
    attributes,
    styleProps,
    __computedStyle: computedStyle,
    dataset: {},
    children: [],
    parentElement: null,
    parentNode: null,
    style,
    get id() { return attributes.has('id') ? attributes.get('id') : ''; },
    set id(value) { attributes.set('id', String(value)); },
    get hidden() { return attributes.has('hidden'); },
    set hidden(value) { if (value) attributes.set('hidden', ''); else attributes.delete('hidden'); },
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    setAttribute: (name, value) => { attributes.set(name, String(value)); },
    removeAttribute: (name) => { attributes.delete(name); },
    hasAttribute: (name) => attributes.has(name),
    appendChild: (child) => {
      if (child === null || child === undefined) return child;
      if (child.parentElement !== null && child.parentElement !== undefined &&
        child.parentElement !== node && Array.isArray(child.parentElement.children)) {
        child.parentElement.children = child.parentElement.children.filter((entry) => entry !== child);
      }
      if (!node.children.includes(child)) node.children.push(child);
      child.parentElement = node;
      child.parentNode = node;
      return child;
    },
    removeChild: (child) => {
      node.children = node.children.filter((entry) => entry !== child);
      if (child !== null && child !== undefined) {
        child.parentElement = null;
        child.parentNode = null;
      }
      return child;
    },
    contains: (target) => {
      let current = target;
      while (current !== null && current !== undefined) {
        if (current === node) return true;
        current = current.parentElement ?? null;
      }
      return false;
    },
    matches: (selector) => {
      const groups = parseSelector(selector);
      return groups === null ? false : elementMatches(node, groups);
    },
    closest: (selector) => {
      const groups = parseSelector(selector);
      if (groups === null) return null;
      let current = node;
      while (current !== null && current !== undefined) {
        if (elementMatches(current, groups)) return current;
        current = current.parentElement ?? null;
      }
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector.startsWith(':scope > ')) return node.children.filter(child => child.matches(selector.slice(9)));
      const groups = parseSelector(selector);
      if (groups === null) return [];
      const out = [];
      const walk = (element) => {
        for (const child of element.children ?? []) {
          if (elementMatches(child, groups)) out.push(child);
          walk(child);
        }
      };
      walk(node);
      return out;
    },
    querySelector: (selector) => {
      const list = node.querySelectorAll(selector);
      return list.length > 0 ? list[0] : null;
    }
  };
  return node;
}

/** 一条假 seat：带 `data-chat-flow-kind` / `data-chat-node-key` 与可写内联样式。 */
function makeSeatNode(kind, key, spec = {}) {
  const seat = makeElementNode([['data-chat-flow-kind', kind], ['data-chat-node-key', key]], { display: 'block' }, spec);
  // stock 的获胜槽使用 display:contents 包装，空包装、同族别的插件和未注册槽均不应接管。
  const slot = kind === 'command' ? COMMAND_VIEW_SLOTS[0] : kind === 'tool-call' ? TOOL_NODE_SLOTS[0] : '';
  if (slot && !spec.stock) {
    const owner = makeElementNode([['data-slot', slot], ['data-plugin', spec.plugin ?? THIRD_PARTY_MODULE]],
      { display: 'contents' });
    owner.textContent = spec.empty ? '' : 'fixture';
    if (spec.contentHeight !== undefined) {
      const bounds = (height) => {
        const left = parseFloat(seat.styleProps.get('left'));
        const top = parseFloat(seat.styleProps.get('top'));
        const width = parseFloat(seat.styleProps.get('width'));
        return { left, top, width, height, bottom: top + height, right: left + width };
      };
      seat.getBoundingClientRect = () => bounds(parseFloat(seat.styleProps.get('height')));
      const child = makeElementNode([], { display: 'inline-flex' }, { tag: 'button' });
      child.getBoundingClientRect = () => bounds(spec.contentHeight);
      child.checkVisibility = () => spec.painted !== false;
      child.computedStyleMap = () => new Map([['height', spec.heightRule ?? spec.contentHeight + 'px']]);
      owner.appendChild(child);
      owner.childNodes = owner.children;
      owner.querySelectorAll = selector => selector === '*' ? owner.children : [];
    }
    seat.appendChild(owner);
  }
  return seat;
}

/** 真实会话正文根：`[data-conversation-content]` + 归属会话 `data-conversation-session`。 */
function makeConversationNode(spec = {}) {
  const entries = [['data-conversation-content', '']];
  if (spec.session !== undefined && spec.session !== null) {
    entries.push(['data-conversation-session', String(spec.session)]);
  }
  if (spec.ariaHidden !== undefined) entries.push(['aria-hidden', String(spec.ariaHidden)]);
  if (spec.hidden !== undefined) entries.push(['hidden', spec.hidden === true ? '' : String(spec.hidden)]);
  if (spec.id !== undefined) entries.push(['id', String(spec.id)]);
  const node = makeElementNode(entries, { display: spec.display ?? 'block', visibility: 'visible' }, { tag: 'div' });
  if (spec.display !== undefined) node.styleProps.set('display', String(spec.display));
  return node;
}

/**
 * 假 DOM：真实 html > body > #root 宿主树 + 会话根（可嵌套 / 可带祖先包装）+ 归属于自己的
 * seat 节点。所有节点共享真实 parentElement / closest / matches / querySelector(All) 语义。
 *
 * `specs` 是默认 seat 清单：挂到首个归属目标会话的根里（没有则首个根，无根则挂宿主 #root），
 * 用于验「正文座位 / 可见标记 / 几何只作用于目标根」。根规格自带 `seats` / `children` 可构造
 * 嵌套子会话与其它会话的并行根；`ancestors` 提供非宿主祖先（hidden / aria-hidden / display:none）。
 */
function makeDom(specs, rootSpecs = [], options = {}) {
  const html = makeElementNode([], { display: 'block', visibility: 'visible' }, { tag: 'html' });
  const body = makeElementNode([], { display: 'block', visibility: 'visible' }, { tag: 'body' });
  const appRoot = makeElementNode([['id', 'root']], { display: 'block', visibility: 'visible' }, { tag: 'div' });
  html.appendChild(body);
  body.appendChild(appRoot);
  const targetSession = options.targetSession !== undefined ? options.targetSession : 'qa-session';
  let allSeats = [];
  let roots = [];
  let defaultSeats = [];
  const makeSeat = (spec) => {
    const seat = makeSeatNode(spec.kind, spec.key, spec);
    allSeats.push(seat);
    return seat;
  };
  const buildRoot = (spec, parentNode) => {
    const node = makeConversationNode(spec);
    roots.push(node);
    let holder = parentNode;
    for (const ancestorSpec of spec.ancestors ?? []) {
      const entries = [];
      if (ancestorSpec.ariaHidden !== undefined) entries.push(['aria-hidden', String(ancestorSpec.ariaHidden)]);
      if (ancestorSpec.hidden !== undefined) entries.push(['hidden', ancestorSpec.hidden === true ? '' : String(ancestorSpec.hidden)]);
      if (ancestorSpec.id !== undefined) entries.push(['id', String(ancestorSpec.id)]);
      const display = ancestorSpec.display ?? 'block';
      const wrapper = makeElementNode(entries, { display, visibility: 'visible' }, { tag: ancestorSpec.tag ?? 'div' });
      if (ancestorSpec.display !== undefined) wrapper.styleProps.set('display', String(ancestorSpec.display));
      holder.appendChild(wrapper);
      holder = wrapper;
    }
    holder.appendChild(node);
    for (const seatSpec of spec.seats ?? []) node.appendChild(makeSeat(seatSpec));
    for (const childSpec of spec.children ?? []) buildRoot(childSpec, node);
    return node;
  };
  const attachDefaultSeats = () => {
    if (defaultSeats.length === 0) return;
    const host = roots.find((node) => node.getAttribute('data-conversation-session') === targetSession)
      ?? roots[0] ?? appRoot;
    for (const seat of defaultSeats) {
      if (seat.parentElement !== null && seat.parentElement !== undefined) seat.parentElement.removeChild(seat);
      host.appendChild(seat);
    }
  };
  const rebuild = (nextSpecs) => {
    for (const child of appRoot.children.slice()) appRoot.removeChild(child);
    allSeats = [];
    roots = [];
    for (const spec of nextSpecs ?? []) buildRoot(spec, appRoot);
    defaultSeats = (specs ?? []).map((spec) => makeSeat(spec));
    attachDefaultSeats();
  };
  const applyHostState = (node, state) => {
    if (state === 'display') {
      node.__computedStyle = { display: 'none', visibility: 'visible' };
      node.styleProps.set('display', 'none');
    } else if (state === 'hidden') {
      node.setAttribute('hidden', '');
    } else if (state === 'aria-hidden') {
      node.setAttribute('aria-hidden', 'true');
    }
  };
  applyHostState(body, options.hostHidden?.body);
  applyHostState(appRoot, options.hostHidden?.root);
  rebuild(rootSpecs);
  return {
    documentElement: html,
    body,
    appRoot,
    get nodes() { return allSeats; },
    get conversationRoots() { return roots.slice(); },
    setConversationRoots: (next) => { rebuild(next ?? []); },
    getComputedStyle: (node) => computedStyleOf(node),
    querySelectorAll: (selector) => html.querySelectorAll(selector),
    querySelector: (selector) => html.querySelector(selector),
    getElementById: (id) => {
      const walk = (element) => {
        for (const child of element.children ?? []) {
          if (child.getAttribute('id') === id) return child;
          const found = walk(child);
          if (found !== null) return found;
        }
        return null;
      };
      return walk(html);
    }
  };
}

/** 沿用 check-native-plugin-surface 的装载法：真实源码 + 假 DOM + 记录型槽位。 */
function boot(source, mode, registered, options = {}) {
  const registry = makeSlots(registered, options.module);
  const sessionId = options.sessionId !== undefined ? options.sessionId : 'qa-session';
  // 夹具同构真实 WebUI：html > body > #root 宿主树里挂真实会话正文根，seat 嵌在根内，
  // 归属与注入会话逐字一致。负例通过 `conversationRoots` 显式给空 / 错 / 多 / 隐藏 / 嵌套 /
  // 无根，`hostHidden` 模拟宿主自己隐藏 body / #root，`seats` 为默认根内 seat。
  const conversationRoots = options.conversationRoots !== undefined
    ? options.conversationRoots
    : (sessionId.length > 0 ? [{ session: sessionId }] : []);
  const dom = makeDom(options.seats ?? [], conversationRoots, {
    targetSession: sessionId,
    hostHidden: options.hostHidden
  });
  let apply;
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useReducer: () => [0, () => {}],
    useEffect: (effect) => effect(),
    useCallback: (callback) => callback
  };
  const ctx = {
    effect: (start) => {
      const stop = start();
      return typeof stop === 'function' ? stop : undefined;
    },
    slots: registry.slots,
    layout: { selectPanel: () => {} },
    locale: { t: (value) => String(value) }
  };
  const sandbox = {
    __ModuleLoader__: { load: (item) => { apply = item.factory(() => react).apply; } },
    // 精确会话闸门：传空串即模拟"原生没有注入会话"，用来证明目标隔离。
    __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: sessionId,
    document: {
      documentElement: dom.documentElement,
      head: { appendChild: () => {}, removeChild: () => {} },
      body: dom.body,
      createElement: (tag) => makeElementNode([], { display: 'block', visibility: 'visible' }, { tag: tag ?? 'div' }),
      querySelector: dom.querySelector,
      querySelectorAll: dom.querySelectorAll,
      getElementById: dom.getElementById
    },
    Event, innerWidth: 1200, innerHeight: 800,
    getComputedStyle: (node) => dom.getComputedStyle(node),
    setTimeout: () => 0,
    clearTimeout: () => {}
  };
  if (mode !== undefined) { sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode; }
  // 原生实测节点矩形（与 ArkUI 侧同一个全局名）：只有带了它才谈得上"原位命中"。
  if (options.geometry !== undefined) { sandbox.__DSHM_NATIVE_PLUGIN_NODE_GEOMETRY__ = options.geometry; }
  // 真实宿主在这些 mode 下同时注入精确 assistant 目标；缺了它客户端会按
  // `assistant-actions-target-invalid` 把注册清单隔离成空，夹具必须同构补上。
  if (SEAT_MODES.has(mode)) {
    sandbox.__DSHM_NATIVE_PLUGIN_ASSISTANT_TARGET__ = { messageId: 'qa-message', turn: 0, seq: 0 };
  }
  sandbox.window = sandbox;
  let error;
  try {
    runInNewContext(source, sandbox, { timeout: 5000 });
    if (typeof apply === 'function') { apply(ctx); }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }
  return { api: sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, registry, root: dom.documentElement, dom, error };
}

const QA_SESSION = 'qa-session';
const sorted = (values) => [...values].sort();
const namesOfKind = (snapshot, kind) => sorted(
  (snapshot.seatSlotNames ?? []).filter((entry) => entry?.kind === kind).map((entry) => entry.name)
);

/**
 * 把源码里的空占位锚点替换成**真实打包态**的随包模块清单。
 * 与 `tools/pack-core.mjs` 同一点位、同一 JSON 形态：仓库里检查的是未打包源码，
 * 而真实产物会在该锚点写入随包模块名。缺锚点即前置失效，不静默跳过。
 */
function packBundled(source) {
  const parts = source.split(BUNDLED_ANCHOR);
  if (parts.length !== 2) {
    return { error: `打包锚点不唯一：${BUNDLED_ANCHOR} 命中 ${parts.length - 1} 次` };
  }
  return { source: parts.join(JSON.stringify([BUNDLED_MODULE])) };
}

/** 跑全部断言；`extra` 只给 --self-test 注入错误期望（必须判红）。 */
function runChecks(source, contract, extra = {}) {
  const checks = [];
  const failures = [];
  const record = (name, ok, detail = '') => {
    checks.push({ name, ok: ok === true });
    if (ok !== true) { failures.push(`${name}${detail.length > 0 ? `：${detail}` : ''}`); }
  };
  const contractRow = (id) => contract.slots.find((row) => row.id === id);
  const extraSeat = extra.extraSeat ?? '';
  const expectFullSignals = (testCase, snapshot, name) => {
    for (const [kind, expected] of Object.entries(testCase.seats)) {
      record(`${name}：${kind} 族可读全量`,
        JSON.stringify(namesOfKind(snapshot, kind)) === JSON.stringify(sorted(expected)),
        `${JSON.stringify(namesOfKind(snapshot, kind))} ≠ ${JSON.stringify(sorted(expected))}`);
    }
    record(`${name}：正文槽可读全量`,
      JSON.stringify(sorted(snapshot.chatBodySlotNames ?? [])) === JSON.stringify(sorted(testCase.body)),
      JSON.stringify(snapshot.chatBodySlotNames));
  };
  const expectNoSignalLeak = (snapshot, name) => {
    record(`${name}：不泄漏座位注册信号`, (snapshot.seatSlotNames ?? []).length === 0,
      JSON.stringify(snapshot.seatSlotNames));
    record(`${name}：不泄漏正文注册信号`, (snapshot.chatBodySlotNames ?? []).length === 0,
      JSON.stringify(snapshot.chatBodySlotNames));
    record(`${name}：不泄漏座位扫描节点`, (snapshot.seatNodes ?? []).length === 0,
      JSON.stringify(snapshot.seatNodes));
    record(`${name}：不泄漏逐族计数`, Object.keys(snapshot.seatKindCounts ?? {}).length === 0,
      JSON.stringify(snapshot.seatKindCounts));
  };
  const packed = packBundled(source);
  record('打包锚点：可定位内置模块清单', packed.error === undefined, packed.error ?? '');

  // 1. 非模式：不建桥、不读台账、不写根属性（未注册不遮挡）。
  for (const mode of [undefined, 'no-such-mode']) {
    const label = mode === undefined ? '缺省 mode' : `未声明 mode ${mode}`;
    const booted = boot(source, mode, []);
    record(`${label}：装载不抛错`, booted.error === undefined, booted.error ?? '');
    record(`${label}：不建宿主桥`, booted.api === undefined);
    record(`${label}：零槽位读数`, booted.registry.calls.length === 0, booted.registry.calls.join(','));
    record(`${label}：不写模式根属性`, booted.root.getAttribute(MODE_ATTR) === null);
  }

  for (const testCase of CASES) {
    const ownSeats = Object.values(testCase.seats).flat();
    const familyNames = [...ownSeats, ...testCase.body];
    const label = testCase.mode;

    // 2. 空台账：快照必须空（不凭空造内容，也不拿别的族顶替）。
    {
      const booted = boot(source, testCase.mode, []);
      record(`${label}：真实 client.js 装载不抛错`, booted.error === undefined, booted.error ?? '');
      record(`${label}：真实 client.js 产出宿主桥`, booted.api !== undefined && typeof booted.api.snapshot === 'function');
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        record(`${label}：空台账时座位清单为空`, (snapshot.seatSlotNames ?? []).length === 0,
          JSON.stringify(snapshot.seatSlotNames));
        record(`${label}：空台账时正文清单为空`, (snapshot.chatBodySlotNames ?? []).length === 0,
          JSON.stringify(snapshot.chatBodySlotNames));
        record(`${label}：空台账时不判 ready`, snapshot.ready !== true);
      }
    }

    // 3. 本族 + 跨族注册：本族逐字报出，跨族只出现在自己的 kind 下。
    {
      const booted = boot(source, testCase.mode, [...familyNames, testCase.foreign.name]);
      record(`${label}：真实分支读到槽位台账`, booted.registry.calls.length > 0, '没有任何槽位读数');
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        record(`${label}：宿主桥 mode 与挂载 mode 一致`, snapshot.mode === testCase.mode, String(snapshot.mode));
        for (const [kind, expected] of Object.entries(testCase.seats)) {
          record(`${label}：${kind} 族按实际注册报出`,
            JSON.stringify(namesOfKind(snapshot, kind)) === JSON.stringify(sorted([...expected, ...(extraSeat ? [extraSeat] : [])])),
            `${JSON.stringify(namesOfKind(snapshot, kind))} ≠ ${JSON.stringify(sorted(expected))}`);
        }
        record(`${label}：正文槽按实际注册报出`,
          JSON.stringify(sorted(snapshot.chatBodySlotNames ?? [])) ===
            JSON.stringify(sorted([...testCase.body, ...(extraSeat ? [extraSeat] : [])])),
          JSON.stringify(snapshot.chatBodySlotNames));
        record(`${label}：跨族注册留在自己的 kind 下`,
          namesOfKind(snapshot, testCase.foreign.kind).includes(testCase.foreign.name) &&
          !Object.keys(testCase.seats).some((kind) => namesOfKind(snapshot, kind).includes(testCase.foreign.name)),
          `${testCase.foreign.kind}=${JSON.stringify(namesOfKind(snapshot, testCase.foreign.kind))}`);
        for (const name of familyNames) {
          const call = `entriesOfSlot:${name}`;
          record(`${label}：真实客户端读取 ${name}`, booted.registry.calls.includes(call), '台账没有收到读取');
        }
      }
    }

    // 4. 只有跨族注册：本族必须空（别的族不许被当成本族内容）。
    {
      const booted = boot(source, testCase.mode, [testCase.foreign.name]);
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        for (const kind of Object.keys(testCase.seats)) {
          record(`${label}：只有跨族注册时 ${kind} 族为空`,
            namesOfKind(snapshot, kind).length === 0, JSON.stringify(namesOfKind(snapshot, kind)));
        }
        record(`${label}：只有跨族注册时正文清单为空`,
          (snapshot.chatBodySlotNames ?? []).length === 0, JSON.stringify(snapshot.chatBodySlotNames));
      }
    }

    // 4.5 真实会话根绑定闸门：只让**唯一可用的目标会话根**参与 —— 未隐藏（自身及非宿主
    //     祖先无 hidden / aria-hidden=true / display:none）、归属逐字等于注入会话的
    //     `[data-conversation-content]` 必须恰好一个；别的会话的可见根正常并存不阻断，
    //     0 个或重复目标根（含嵌套重复）必须拒绝；宿主自己隐藏 body / #root 仍兼容。
    {
      const variants = [
        ['正确唯一根', [{ session: QA_SESSION }], true, {}],
        ['无根', [], false, {}],
        ['空归属根', [{ session: '' }], false, {}],
        ['缺归属属性根', [{}], false, {}],
        ['错会话根', [{ session: 'other-session' }], false, {}],
        ['另一个会话根并存（首根匹配）', [{ session: QA_SESSION }, { session: 'other-session' }], true, {}],
        ['另一个会话根并存（首根是别的会话）', [{ session: 'other-session' }, { session: QA_SESSION }], true, {}],
        ['重复目标根（两根都匹配）', [{ session: QA_SESSION }, { session: QA_SESSION }], false, {}],
        ['重复目标根（中间夹别的会话）', [{ session: QA_SESSION }, { session: 'other-session' }, { session: QA_SESSION }], false, {}],
        ['嵌套重复目标根', [{ session: QA_SESSION, children: [{ session: QA_SESSION }] }], false, {}],
        ['aria-hidden 根', [{ session: QA_SESSION, ariaHidden: true }], false, {}],
        ['display:none 根', [{ session: QA_SESSION, display: 'none' }], false, {}],
        ['hidden 属性根', [{ session: QA_SESSION, hidden: true }], false, {}],
        ['祖先 aria-hidden 根', [{ session: QA_SESSION, ancestors: [{ ariaHidden: true }] }], false, {}],
        ['祖先 hidden 根', [{ session: QA_SESSION, ancestors: [{ hidden: true }] }], false, {}],
        ['祖先 display:none 根', [{ session: QA_SESSION, ancestors: [{ display: 'none' }] }], false, {}],
        ['不可见的别的会话根不阻断', [{ session: QA_SESSION }, { session: 'other-session', display: 'none' }], true, {}],
        ['不可见的重复目标根不参与', [{ session: QA_SESSION }, { session: QA_SESSION, ariaHidden: true }], true, {}],
        ['隐藏祖先下的重复目标根不参与', [{ session: QA_SESSION }, { session: QA_SESSION, ancestors: [{ display: 'none' }] }], true, {}],
        ['宿主隐藏 body（display:none）仍绑定', [{ session: QA_SESSION }], true, { hostHidden: { body: 'display' } }],
        ['宿主隐藏 body（hidden 属性）仍绑定', [{ session: QA_SESSION }], true, { hostHidden: { body: 'hidden' } }],
        ['宿主隐藏 #root（display:none）仍绑定', [{ session: QA_SESSION }], true, { hostHidden: { root: 'display' } }],
        ['宿主隐藏 #root（aria-hidden）仍绑定', [{ session: QA_SESSION }], true, { hostHidden: { root: 'aria-hidden' } }],
        ['注入会话为空但根存在', [{ session: QA_SESSION }], false, { sessionId: '' }]
      ];
      for (const [why, roots, bound, extraOptions] of variants) {
        const booted = boot(source, testCase.mode, familyNames, {
          ...extraOptions,
          conversationRoots: roots
        });
        record(`${label}：${why}夹具装载不抛错`, booted.error === undefined, booted.error ?? '');
        if (booted.api !== undefined) {
          const snapshot = booted.api.snapshot();
          if (bound) expectFullSignals(testCase, snapshot, `${label}：${why}`);
          else expectNoSignalLeak(snapshot, `${label}：${why}`);
        }
      }
    }

    // 4.6 会话根切换：现读不缓存，切走 / 旧根消失 / 重复目标根都立即撤回整份信号；
    //     切回目标会话或与别的会话根并存时立即恢复。
    {
      const booted = boot(source, testCase.mode, familyNames, {
        conversationRoots: [{ session: QA_SESSION }]
      });
      record(`${label}：切换夹具装载不抛错`, booted.error === undefined, booted.error ?? '');
      if (booted.api !== undefined) {
        expectFullSignals(testCase, booted.api.snapshot(), `${label}：初始正确根`);
        booted.dom.setConversationRoots([{ session: 'other-session' }]);
        expectNoSignalLeak(booted.api.snapshot(), `${label}：切到别的会话后`);
        booted.dom.setConversationRoots([]);
        expectNoSignalLeak(booted.api.snapshot(), `${label}：切换后无根`);
        booted.dom.setConversationRoots([{ session: QA_SESSION }]);
        expectFullSignals(testCase, booted.api.snapshot(), `${label}：切回目标会话`);
        booted.dom.setConversationRoots([{ session: QA_SESSION }, { session: QA_SESSION }]);
        expectNoSignalLeak(booted.api.snapshot(), `${label}：切到重复目标根`);
        booted.dom.setConversationRoots([{ session: QA_SESSION }, { session: 'other-session' }]);
        expectFullSignals(testCase, booted.api.snapshot(), `${label}：切到与别的会话并存`);
        booted.dom.setConversationRoots([{ session: 'other-session' }, { session: QA_SESSION }]);
        expectFullSignals(testCase, booted.api.snapshot(), `${label}：别的会话根在前仍恢复`);
      }
    }

    // 4.7 嵌套隔离与根内定位：另一个会话的并行 / 嵌套正文根不得阻断目标根，但正文座位
    //     扫描、可见标记与几何只能作用于目标根自身（closest 判定排除嵌套子会话的 seat）。
    {
      const flowKinds = testCase.mode === 'node-lane'
        ? ['tool-call', 'command']
        : (testCase.mode === 'tool-node' ? ['tool-call']
          : (testCase.mode === 'command-view' ? ['command']
            : (testCase.mode === 'trajectory-node' ? ['trajectory'] : [])));
      const canonical = { 'tool-call': 'tool-node', command: 'command-view', trajectory: 'trajectory-node' };
      const keyPrefix = (flow) => (flow === 'command' ? '7:command' : (flow === 'tool-call' ? '9:tool-call' : '9:trajectory'));
      const targetSpecs = flowKinds.map((flow) => ({ kind: flow, key: keyPrefix(flow) + 'TARGET' }));
      const nestedSpecs = flowKinds.map((flow) => ({ kind: flow, key: keyPrefix(flow) + 'NESTED' }));
      const siblingSpecs = flowKinds.map((flow) => ({ kind: flow, key: keyPrefix(flow) + 'SIBLING' }));
      const roots = [
        { session: QA_SESSION, seats: targetSpecs, children: [
          { session: 'other-session', seats: nestedSpecs }
        ] },
        { session: 'other-session', seats: siblingSpecs }
      ];
      const rects = [];
      for (const [entries, base] of [[targetSpecs, 10], [nestedSpecs, 110], [siblingSpecs, 210]]) {
        let offset = 0;
        for (const spec of entries) {
          rects.push({ key: spec.key, x: base, y: base + offset, width: 200, height: 32 });
          offset += 40;
        }
      }
      const needsGeometry = flowKinds.length > 0;
      const booted = boot(source, testCase.mode, familyNames, {
        conversationRoots: roots,
        geometry: needsGeometry
          ? { sessionId: QA_SESSION, mode: testCase.mode, version: 'qa-nested-1', rects }
          : undefined
      });
      record(`${label}：嵌套隔离夹具装载不抛错`, booted.error === undefined, booted.error ?? '');
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        expectFullSignals(testCase, snapshot, `${label}：嵌套隔离`);
        if (needsGeometry) {
          const targetKeys = targetSpecs.map((spec) => spec.key);
          const nestedKeys = nestedSpecs.map((spec) => spec.key);
          const siblingKeys = siblingSpecs.map((spec) => spec.key);
          const seatKeys = sorted((snapshot.seatNodes ?? []).map((entry) => entry?.nodeKey));
          record(`${label}：选座清单只含目标根 seat`,
            JSON.stringify(seatKeys) === JSON.stringify(sorted(targetKeys)), JSON.stringify(seatKeys));
          const anchored = sorted((snapshot.nodeAnchors ?? []).map((row) => row?.key));
          record(`${label}：几何只锚定目标根 seat`,
            JSON.stringify(anchored) === JSON.stringify(sorted(targetKeys)), JSON.stringify(anchored));
          record(`${label}：嵌套 / 并行会话根 seat 不入账`,
            nestedKeys.concat(siblingKeys).every((key) => !anchored.includes(key)) &&
            nestedKeys.concat(siblingKeys).every((key) => !seatKeys.includes(key)),
            JSON.stringify({ anchored, seatKeys }));
          const nodeByKey = (key) => booted.dom.nodes.find((node) => node.getAttribute('data-chat-node-key') === key);
          record(`${label}：可见标记只挂目标根 seat`,
            targetSpecs.every((spec) => nodeByKey(spec.key)?.getAttribute('data-dshm-native-seat-visible') === canonical[spec.kind]) &&
            nestedSpecs.concat(siblingSpecs).every((spec) => !nodeByKey(spec.key)?.hasAttribute('data-dshm-native-seat-visible')),
            JSON.stringify(booted.dom.nodes.map((node) => [node.getAttribute('data-chat-node-key'), node.getAttribute('data-dshm-native-seat-visible')])));
          record(`${label}：几何只写入目标根 seat`,
            targetSpecs.every((spec) => nodeByKey(spec.key)?.hasAttribute('data-dshm-native-seat-geometry')) &&
            nestedSpecs.concat(siblingSpecs).every((spec) => {
              const node = nodeByKey(spec.key);
              return node !== undefined && !node.hasAttribute('data-dshm-native-seat-geometry') && node.styleProps.size === 0;
            }),
            JSON.stringify(booted.dom.nodes.map((node) => [node.getAttribute('data-chat-node-key'), node.styleProps.size])));
        }
      }
    }

    // 5. 契约一致：真实客户端报出的槽名必须登记为 native 且 mode 相同。
    for (const name of familyNames) {
      const row = contractRow(name);
      record(`${label}：契约登记 ${name}`, row !== undefined, '契约缺该槽');
      if (row !== undefined) {
        record(`${label}：契约 ${name} 为 native`, row.surface === 'native', String(row.surface));
        // 契约登记的是**挂载 mode**（命令 / 工具两族已统一 node-lane），原子 mode 只是座位 kind。
        const expectedMode = testCase.contractMode ?? testCase.mode;
        record(`${label}：契约 ${name} 的 mode 为 ${expectedMode}`, row.mode === expectedMode,
          `契约登记 ${String(row.mode)}，期望 ${expectedMode}`);
      }
    }

    // 6. 打包态：官方随包模块的注册不算第三方；真实第三方仍按实际注册逐字报出。
    if (packed.error === undefined) {
      const builtin = boot(packed.source, testCase.mode, familyNames, { module: BUNDLED_MODULE });
      record(`${label}：打包态装载不抛错`, builtin.error === undefined, builtin.error ?? '');
      if (builtin.api !== undefined) {
        const snapshot = builtin.api.snapshot();
        record(`${label}：内置模块注册不算第三方座位`,
          (snapshot.seatSlotNames ?? []).length === 0, JSON.stringify(snapshot.seatSlotNames));
        record(`${label}：内置模块注册不算第三方正文`,
          (snapshot.chatBodySlotNames ?? []).length === 0, JSON.stringify(snapshot.chatBodySlotNames));
      }
      const external = boot(packed.source, testCase.mode, familyNames, { module: THIRD_PARTY_MODULE });
      if (external.api !== undefined) {
        const snapshot = external.api.snapshot();
        const expectedBody = [...testCase.body, ...(extraSeat ? [extraSeat] : [])];
        for (const [kind, expected] of Object.entries(testCase.seats)) {
          const expectedNames = [...expected, ...(extraSeat ? [extraSeat] : [])];
          record(`${label}：打包态真实第三方 ${kind} 族逐字报出`,
            JSON.stringify(namesOfKind(snapshot, kind)) === JSON.stringify(sorted(expectedNames)),
            JSON.stringify(namesOfKind(snapshot, kind)));
        }
        record(`${label}：打包态真实第三方正文逐字报出`,
          JSON.stringify(sorted(snapshot.chatBodySlotNames ?? [])) === JSON.stringify(sorted(expectedBody)),
          JSON.stringify(snapshot.chatBodySlotNames));
      }
    }
  }

  // 7. 共享 node-lane：一条文档同时承载命令 / 工具两族。原子 mode 用例证明不了
  //    「两族互不顶替 / 跨会话不串目标 / 只锚定精确命中」，这里单独取证。
  const lane = CASES.filter((testCase) => testCase.lane === true)[0];
  if (lane !== undefined) {
    const label = 'node-lane';
    const commandNames = lane.seats['command-view'] ?? [];
    const toolNames = lane.seats['tool-node'] ?? [];
    const allNames = [...commandNames, ...toolNames];
    const TOOL_KEY = '9:tool-callQA1';
    const COMMAND_KEY = '7:commandQA1';
    const ORPHAN_KEY = '9:tool-callQA2';
    // 原生矩形载荷：后四条分别是「没有 seat 的 key」「只有尾段的 key」「非正尺寸」「越界坐标」，
    // 都必须判为未命中 —— 否则页面会拿别人的矩形去拦指针。
    const geometryOf = (over = {}) => Object.assign({
      sessionId: 'qa-session',
      mode: lane.mode,
      version: 'qa-lane-1',
      rects: [
        { key: TOOL_KEY, x: 12, y: 24, width: 320, height: 48 },
        { key: COMMAND_KEY, x: 40, y: 60, width: 300, height: 44 },
        { key: ORPHAN_KEY, x: 0, y: 0, width: -5, height: 20 },
        { key: 'tool-callQA1', x: 0, y: 0, width: 100, height: 20 },
        { key: TOOL_KEY, x: 0, y: 0, width: 0, height: 20 },
        { key: COMMAND_KEY, x: 100000, y: 0, width: 100, height: 20 },
        'not-a-row'
      ]
    }, over);
    const seatSpecs = [
      { kind: 'tool-call', key: TOOL_KEY },
      { kind: 'command', key: COMMAND_KEY },
      { kind: 'tool-call', key: ORPHAN_KEY }
    ];
    const seenKinds = (snapshot) => sorted([...new Set((snapshot.seatSlotNames ?? []).map((entry) => entry?.kind))]);
    const nodeOf = (booted, key) =>
      booted.dom.nodes.filter((node) => node.getAttribute('data-chat-node-key') === key)[0];

    // 7.1 跨会话目标隔离：原生没注入精确会话 ⇒ 不建清单、不判 ready（台账有注册也不行）。
    {
      const booted = boot(source, lane.mode, allNames, { sessionId: '' });
      record(`${label}：缺精确会话时装载不抛错`, booted.error === undefined, booted.error ?? '');
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        record(`${label}：缺精确会话时座位清单为空`, (snapshot.seatSlotNames ?? []).length === 0,
          JSON.stringify(snapshot.seatSlotNames));
        record(`${label}：缺精确会话时不判 ready`, snapshot.ready !== true);
        record(`${label}：缺精确会话时目标是显式无效`, snapshot.error === 'assistant-actions-target-invalid',
          String(snapshot.error));
      }
    }

    // 7.2 族间目标隔离：只注册一族时另一族必须空（命令 / 工具不许互相顶替）。
    {
      const onlyCommand = boot(source, lane.mode, commandNames, { seats: seatSpecs, geometry: geometryOf() });
      const commandSnapshot = onlyCommand.api !== undefined ? onlyCommand.api.snapshot() : null;
      if (commandSnapshot !== null) {
        record(`${label}：只有命令族注册时报出命令族`,
          JSON.stringify(namesOfKind(commandSnapshot, 'command-view')) === JSON.stringify(sorted(commandNames)),
          JSON.stringify(namesOfKind(commandSnapshot, 'command-view')));
        record(`${label}：只有命令族注册时工具族为空`, namesOfKind(commandSnapshot, 'tool-node').length === 0,
          JSON.stringify(namesOfKind(commandSnapshot, 'tool-node')));
        record(`${label}：只有命令族注册时族集合唯一`,
          JSON.stringify(seenKinds(commandSnapshot)) === JSON.stringify(['command-view']),
          JSON.stringify(seenKinds(commandSnapshot)));
        record(`${label}：只有命令族注册时通道即 ready`, commandSnapshot.ready === true, String(commandSnapshot.ready));
        record(`${label}：只有命令族注册时正文清单仍空`, (commandSnapshot.chatBodySlotNames ?? []).length === 0,
          JSON.stringify(commandSnapshot.chatBodySlotNames));
      }
      const onlyTool = boot(source, lane.mode, toolNames, { seats: seatSpecs, geometry: geometryOf() });
      const toolSnapshot = onlyTool.api !== undefined ? onlyTool.api.snapshot() : null;
      if (toolSnapshot !== null) {
        record(`${label}：只有工具族注册时报出工具族`,
          JSON.stringify(namesOfKind(toolSnapshot, 'tool-node')) === JSON.stringify(sorted(toolNames)),
          JSON.stringify(namesOfKind(toolSnapshot, 'tool-node')));
        record(`${label}：只有工具族注册时命令族为空`, namesOfKind(toolSnapshot, 'command-view').length === 0,
          JSON.stringify(namesOfKind(toolSnapshot, 'command-view')));
        record(`${label}：只有工具族注册时族集合唯一`,
          JSON.stringify(seenKinds(toolSnapshot)) === JSON.stringify(['tool-node']),
          JSON.stringify(seenKinds(toolSnapshot)));
      }
    }

    for (const [names, expected] of [[toolNames, TOOL_KEY], [commandNames, COMMAND_KEY]]) {
      const probe = boot(source, lane.mode, names, { seats: seatSpecs, geometry: geometryOf() });
      const anchors = probe.api?.snapshot().nodeAnchors ?? [];
      record(label + '：仅投影已注册族 ' + expected, anchors.length === 1 && anchors[0].key === expected,
        JSON.stringify(anchors));
    }
    for (const variant of [{ stock: true }, { plugin: 'other' }, { empty: true }]) {
      const seats = seatSpecs.map(spec => spec.kind === 'tool-call' ? { ...spec, ...variant } : spec);
      const probe = boot(source, lane.mode, allNames, { seats, geometry: geometryOf() });
      const anchors = probe.api?.snapshot().nodeAnchors ?? [];
      record(label + '：工具行回退 ' + JSON.stringify(variant), anchors.length === 1 && anchors[0].key === COMMAND_KEY &&
        !nodeOf(probe, TOOL_KEY)?.hasAttribute('data-dshm-native-seat-visible'), JSON.stringify(anchors));
    }

    // 自然高度只从插件内容读，不能把测量结果覆盖回宿主版本绑定的命中高度。
    for (const [spec, expected] of [
      [{ contentHeight: 28 }, 28], [{ contentHeight: 28.2 }, 29], [{ contentHeight: 935 }, 720],
      [{ contentHeight: 24, heightRule: '100%' }, undefined], [{ contentHeight: 28, painted: false }, null]
    ]) {
      const seats = [{ kind: 'tool-call', key: TOOL_KEY, ...spec }];
      const probe = boot(source, lane.mode, toolNames, { seats });
      for (const height of [24, 28, 28]) {
        const rect = { key: TOOL_KEY, x: 12, y: 24, width: 320, height };
        const pushed = probe.api?.setNodeGeometry(geometryOf({ rects: [rect] }), 'qa-natural-' + height);
        const anchors = probe.api?.snapshot().nodeAnchors ?? [];
        const ok = expected === null ? anchors.length === 0 : anchors.length === 1 &&
          anchors[0].height === height && anchors[0].contentHeight === expected;
        record(label + '：命中高度与内容高度独立 ' + JSON.stringify(spec) + ' / ' + height,
          pushed === true && ok, JSON.stringify(anchors));
      }
    }

    // 一次推送只测量一次，回执与当次命中绑定；合法空帧也必须清晰标识版本。
    {
      const seats = [{ kind: 'tool-call', key: TOOL_KEY, contentHeight: 28 }];
      const probe = boot(source, lane.mode, toolNames, { seats });
      const seat = nodeOf(probe, TOOL_KEY);
      const bounds = seat.getBoundingClientRect;
      let reads = 0;
      seat.getBoundingClientRect = () => { reads++; return bounds(); };
      const push = (over, version) => probe.api?.setNodeGeometryAndSnapshot?.(geometryOf(over), version);
      const first = push({}, 'immediate-1');
      record(label + '：轻量回执只做一次测量', reads === 1 && first?.ready && first.error === '' &&
        first.mode === lane.mode && first.sessionId === 'qa-session' && first.nodeAnchorSessionId === 'qa-session' &&
        first.nodeGeometryVersion === 'immediate-1' && first.nodeAnchors.length === 1 &&
        first.nodeAnchors[0].key === TOOL_KEY && first.nodeAnchors[0].contentHeight === 28 &&
        first.seatSlotNames.length > 0 && !('seatNodes' in first), JSON.stringify(first));
      for (const [over, version] of [[{ sessionId: 'wrong' }, 'v'], [{ mode: 'tool-node' }, 'v'],
        [{}, ''], [{}, 'x'.repeat(65)]]) {
        record(label + '：拒绝错目标或无效版本，不复用旧回执 ' + JSON.stringify(over) + version,
          push(over, version) === null && reads === 1);
      }
      const clear = push({ rects: [] }, 'immediate-2');
      record(label + '：空命中也回报当次会话和版本', clear?.nodeAnchors.length === 0 &&
        clear.nodeGeometryVersion === 'immediate-2' && clear.nodeAnchorSessionId === 'qa-session' &&
        !seat.hasAttribute('data-dshm-native-seat-geometry'), JSON.stringify(clear));
      probe.registry.slots.entriesOfSlot = () => [];
      const withdrawn = push({}, 'immediate-3');
      record(label + '：即时回执现查撤销注册', withdrawn?.ready === false && withdrawn.nodeAnchors.length === 0 &&
        withdrawn.seatSlotNames.length === 0 && withdrawn.nodeGeometryVersion === 'immediate-3', JSON.stringify(withdrawn));
      probe.dom.setConversationRoots([]);
      record(label + '：根失效不回报旧版本', push({}, 'immediate-3') === null);
      const atomic = boot(source, 'tool-node', toolNames, { seats });
      record(label + '：轻量接口仅在共享通道暴露', atomic.api?.setNodeGeometryAndSnapshot === undefined);
    }

    // 7.3 命中快照：只锚定「精确 node key + 同会话 + 同模式」的矩形，别的矩形一律不入账。
    {
      const booted = boot(source, lane.mode, allNames, { seats: seatSpecs, geometry: geometryOf() });
      record(`${label}：命中快照装载不抛错`, booted.error === undefined, booted.error ?? '');
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        const anchored = sorted((snapshot.nodeAnchors ?? []).map((row) => row?.key));
        record(`${label}：只锚定精确命中的 seat key`,
          JSON.stringify(anchored) === JSON.stringify(sorted([COMMAND_KEY, TOOL_KEY])), JSON.stringify(anchored));
        record(`${label}：无 seat 的矩形不入账`,
          !anchored.includes(ORPHAN_KEY) && !anchored.includes('tool-callQA1'), JSON.stringify(anchored));
        record(`${label}：锚定会话与注入会话一致`, snapshot.nodeAnchorSessionId === 'qa-session',
          String(snapshot.nodeAnchorSessionId));
        record(`${label}：锚定版本原样回报`, snapshot.nodeGeometryVersion === 'qa-lane-1',
          String(snapshot.nodeGeometryVersion));
        record(`${label}：锚定条数与命中矩形一致`, snapshot.seatAnchored === 2, String(snapshot.seatAnchored));
        record(`${label}：命中 seat 计数按族归并`,
          (snapshot.seatKindCounts ?? {})['tool-node'] === 2 && (snapshot.seatKindCounts ?? {})['command-view'] === 1,
          JSON.stringify(snapshot.seatKindCounts));
        const toolSeat = nodeOf(booted, TOOL_KEY);
        const commandSeat = nodeOf(booted, COMMAND_KEY);
        const orphanSeat = nodeOf(booted, ORPHAN_KEY);
        record(`${label}：命中 seat 写入原位几何`,
          toolSeat !== undefined && commandSeat !== undefined &&
          toolSeat.hasAttribute('data-dshm-native-seat-geometry') &&
          commandSeat.hasAttribute('data-dshm-native-seat-geometry') &&
          toolSeat.style.getPropertyValue('position') === 'fixed' &&
          commandSeat.style.getPropertyValue('left') === '40px',
          JSON.stringify([toolSeat?.styleProps ? [...toolSeat.styleProps.keys()] : [],
            commandSeat?.styleProps ? [...commandSeat.styleProps.keys()] : []]));
        record(`${label}：未命中 seat 不写几何`,
          orphanSeat !== undefined && !orphanSeat.hasAttribute('data-dshm-native-seat-geometry') &&
          orphanSeat.styleProps.size === 0, JSON.stringify(orphanSeat?.styleProps ? [...orphanSeat.styleProps.keys()] : []));
        // 可见标记写的是**规范 kind**（tool-node / command-view），不是 DOM 的 flow-kind。
        record(`${label}：两族命中 seat 挂可见标记，未命中行不挂标记`,
          toolSeat !== undefined && commandSeat !== undefined && orphanSeat !== undefined &&
          toolSeat.getAttribute('data-dshm-native-seat-visible') === 'tool-node' &&
          !orphanSeat.hasAttribute('data-dshm-native-seat-visible') &&
          commandSeat.getAttribute('data-dshm-native-seat-visible') === 'command-view',
          JSON.stringify(booted.dom.nodes.map((node) => node.getAttribute('data-dshm-native-seat-visible'))));
        // 原位通道按当前有效几何选座。未入屏的同族行必须等到自己的首个有效矩形。
        const incoming = { key: ORPHAN_KEY, x: 30, y: 140, width: 224, height: 32 };
        const enter = booted.api.setNodeGeometryAndSnapshot(geometryOf({ rects: [incoming] }), 'qa-enter');
        record(label + '：移入视口才接管第三条，原两条同步退出',
          enter?.nodeGeometryVersion === 'qa-enter' && enter.nodeAnchors.length === 1 &&
          JSON.stringify(enter.nodeAnchors[0]) === JSON.stringify(incoming) &&
          orphanSeat.getAttribute('data-dshm-native-seat-visible') === 'tool-node' &&
          orphanSeat.hasAttribute('data-dshm-native-seat-geometry') && orphanSeat.style.getPropertyValue('top') === '140px' &&
          [commandSeat, toolSeat].every(seat => !seat.hasAttribute('data-dshm-native-seat-visible') &&
            !seat.hasAttribute('data-dshm-native-seat-geometry') && seat.styleProps.size === 0));
        const back = booted.api.setNodeGeometryAndSnapshot(geometryOf(), 'qa-back');
        record(label + '：回滚恢复两条原命中且第三条不再占位',
          back?.nodeGeometryVersion === 'qa-back' &&
          JSON.stringify(sorted(back.nodeAnchors.map(r => r.key))) === JSON.stringify(sorted([TOOL_KEY, COMMAND_KEY])) &&
          !orphanSeat.hasAttribute('data-dshm-native-seat-visible') &&
          !orphanSeat.hasAttribute('data-dshm-native-seat-geometry') && orphanSeat.styleProps.size === 0);
      }
    }

    // 7.3b 真实前置链的槽包装层。尺寸来自渲染盒，只有后续精确回执可接管命中。
    {
      const slot = 'conversation.chat.user.before';
      const key = '13:input-messageQA3';
      const probe = boot(source, lane.mode, [...allNames, slot], { seats: [...seatSpecs, { kind: 'user', key }] });
      record(label + '：前置链契约与共享通道一致', contractRow(slot)?.mode === lane.mode && !!probe.api);
      const seat = nodeOf(probe, key);
      seat.setAttribute('data-chat-turn', '2');
      const marker = seat.appendChild(makeElementNode([['data-dshm-native-before-row', ''],
        ['data-dshm-before-seq', '7'], ['data-dshm-native-plugin-session', QA_SESSION]]));
      const owner = marker.appendChild(makeElementNode([['data-slot', slot], ['data-plugin', THIRD_PARTY_MODULE]],
        { display: 'contents' }));
      const action = owner.appendChild(makeElementNode([], { display: 'inline-flex' }, { tag: 'button' }));
      Object.defineProperty(owner, 'childNodes', { get: () => owner.children });
      action.childNodes = action.children;
      marker.getBoundingClientRect = () => ({ left: parseFloat(marker.style.getPropertyValue('left')),
        top: parseFloat(marker.style.getPropertyValue('top')), width: 72.3, height: 25.6 });
      action.getBoundingClientRect = marker.getBoundingClientRect;
      const row = { key, turn: 2, seq: 7, x: 40, y: 140, width: 73, height: 26, maxWidth: 300, measureOnly: false };
      const base = geometryOf().rects.slice(0, 2);
      let version = 0;
      const push = (...rows) => probe.api?.setNodeGeometryAndSnapshot(geometryOf({ rects: [...base, ...rows] }),
        'qa-before-' + ++version);
      const originalOnly = ack => !!ack && JSON.stringify(sorted(ack.nodeAnchors.map(r => r.key))) ===
        JSON.stringify(sorted([TOOL_KEY, COMMAND_KEY])) && !marker.hasAttribute('data-dshm-before-confirmed');
      const measured = push({ ...row, width: 300, height: 1, measureOnly: true });
      record(label + '：前置链初测只回自然尺寸且不占命中', originalOnly(measured) && marker.hasAttribute('inert') &&
        namesOfKind(measured, 'user-node').join() === slot &&
        JSON.stringify(measured.nodeBeforeSizes) === JSON.stringify([{ key, turn: 2, seq: 7, width: 73, height: 26 }]));
      const visible = push(row);
      const hit = visible?.nodeAnchors.find(r => r.key === key);
      record(label + '：三族共存且前置链真实命中', visible?.nodeAnchors.length === 3 && hit?.turn === 2 &&
        hit.seq === 7 && hit.width === 73 && hit.height === 26 && hit.x === 40 && hit.y === 140 &&
        marker.getAttribute('data-dshm-native-seat-visible') === 'user-before' &&
        marker.hasAttribute('data-dshm-before-confirmed') && !marker.hasAttribute('inert'));
      for (const patch of [{ turn: 3 }, { seq: 8 }, { y: 801 }, { key: 'QA3' }, { width: 72 }]) {
        record(label + '：前置链拒绝错目标或错位置 ' + JSON.stringify(patch), originalOnly(push({ ...row, ...patch })));
      }
      record(label + '：前置链拒绝重复矩形', originalOnly(push(row, row)));
      marker.setAttribute('data-dshm-native-plugin-session', 'other');
      record(label + '：前置链拒绝跨会话标记', originalOnly(push(row)));
      marker.setAttribute('data-dshm-native-plugin-session', QA_SESSION);
      owner.setAttribute('data-plugin', 'other-owner');
      record(label + '：前置链拒绝错来源', originalOnly(push(row)));
      owner.setAttribute('data-plugin', THIRD_PARTY_MODULE);
      action.hidden = true;
      record(label + '：前置链隐藏按钮不占位', originalOnly(push(row)) && marker.hasAttribute('inert'));
      action.hidden = false;
      owner.removeChild(action);
      record(label + '：前置链空包装不占位', originalOnly(push(row)));
      owner.appendChild(action);
      record(label + '：前置链迟到内容恢复', push(row)?.nodeAnchors.length === 3);
      probe.registry.names.delete(slot);
      record(label + '：前置链撤销只影响本族', originalOnly(push(row)) && !marker.hasAttribute('data-dshm-native-seat-visible'));
      record(label + '：前置链注册探针不执行业务', !probe.registry.calls.includes('select:' + slot));
    }

    // 7.4 载荷闸门：跨会话 / 跨模式 / 空几何都必须整份不认，绝不拿旧坐标继续拦截指针。
    for (const [why, over] of [
      ['跨会话几何', { sessionId: 'other-session' }],
      ['跨模式几何', { mode: 'tool-node' }],
      ['空几何载荷', { rects: [] }]
    ]) {
      const booted = boot(source, lane.mode, allNames, { seats: seatSpecs, geometry: geometryOf(over) });
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        record(`${label}：${why}不锚定`,
          (snapshot.nodeAnchors ?? []).length === 0 && snapshot.seatAnchored === 0 &&
          snapshot.nodeAnchorSessionId === '', JSON.stringify(snapshot.nodeAnchors));
      }
    }

    // 7.5 未注册不遮挡：有 seat、有几何，但台账没有任何被承载族的注册 ⇒ 不 ready、不回报命中。
    {
      const booted = boot(source, lane.mode, [], { seats: seatSpecs, geometry: geometryOf() });
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        record(`${label}：未注册时不判 ready`, snapshot.ready !== true, String(snapshot.ready));
        record(`${label}：未注册时不回报命中`,
          (snapshot.nodeAnchors ?? []).length === 0 && snapshot.nodeAnchorSessionId === '',
          JSON.stringify(snapshot.nodeAnchors));
        record(`${label}：未注册时不挂可见标记`,
          booted.dom.nodes.every((node) => !node.hasAttribute('data-dshm-native-seat-visible')));
      }
    }

    // 7.6 原子 mode 与共享通道各自隔离：原子 tool-node 不接受 node-lane 的几何载荷。
    {
      const booted = boot(source, 'tool-node', toolNames, { seats: seatSpecs, geometry: geometryOf() });
      if (booted.api !== undefined) {
        const snapshot = booted.api.snapshot();
        record('tool-node：原子模式不接受 node-lane 几何', (snapshot.nodeAnchors ?? []).length === 0,
          JSON.stringify(snapshot.nodeAnchors));
      }
    }
  }
  return { checks, failures };
}

/** 找到从 `open` 处左花括号开始配对的函数体结束位置（跳过字符串 / 模板 / 注释）。 */
function findFunctionEnd(source, open) {
  if (open < 0) return -1;
  let depth = 0;
  let quote = '';
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote.length > 0) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') {
      const nl = source.indexOf('\n', i);
      if (nl === -1) return -1;
      i = nl;
      continue;
    }
    if (ch === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close === -1) return -1;
      i = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** 把 `function <name>(...)` 整段替换成同签名的新函数体（body 含花括号）。 */
function replaceBoundFunction(source, name, body) {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) return null;
  const open = source.indexOf('{', start);
  const end = findFunctionEnd(source, open);
  if (open === -1 || end === -1) return null;
  const signature = source.slice(start, open);
  return source.slice(0, start) + signature + body + source.slice(end);
}

/** 保留原函数为 __orig<name>，在原位置后追加同名包装函数（用于语义变异）。 */
function wrapBoundFunction(source, name, wrapper) {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) return null;
  const open = source.indexOf('{', start);
  const end = findFunctionEnd(source, open);
  if (open === -1 || end === -1) return null;
  const original = source.slice(start, end).replace(`function ${name}(`, `function __orig_${name}(`);
  return source.slice(0, start) + original + '\n' + wrapper + source.slice(end);
}

function loadInputs() {
  for (const [label, file] of [['真实宿主 client.js', CLIENT], ['槽位契约', CONTRACT]]) {
    if (!existsSync(file)) { return { error: `缺少前置：${label}（${file}）` }; }
  }
  let contract;
  try {
    contract = JSON.parse(readFileSync(CONTRACT, 'utf8'));
  } catch (error) {
    return { error: `契约不是合法 JSON：${error.message}` };
  }
  if (!Array.isArray(contract.slots)) { return { error: '契约缺少 slots 数组' }; }
  return { source: readFileSync(CLIENT, 'utf8'), contract };
}

function main() {
  const inputs = loadInputs();
  if (inputs.error !== undefined) {
    console.error(`❌ ${inputs.error}`);
    return 3;
  }
  const result = runChecks(inputs.source, inputs.contract);

  if (ARGS.has('--self-test')) {
    const failures = [];
    // ① 正式断言必须先全绿，否则变异体判红也没有意义。
    for (const line of result.failures) { console.error(`  FAIL  ${line}`); }
    if (result.failures.length > 0) { failures.push('正式断言未通过'); }
    // ② 合成变异体：掐掉真实 client.js 的台账读数，族清单必须变空 ⇒ 断言必须判红。
    const muted = inputs.source.replace(
      'const winners = slots.entriesOfSlot(name);',
      'const winners = [];'
    );
    if (muted === inputs.source) {
      failures.push('变异体锚点未命中（真实源码结构已变，更新自检）');
    } else {
      const mutated = runChecks(muted, inputs.contract);
      if (mutated.failures.length === 0) { failures.push('掐掉台账读数后仍未判红'); }
      else { console.log(`  ok    变异体：掐掉 entriesOfSlot 读数 → ${mutated.failures.length} 项判红`); }
    }
    // ③ 合成变异体：期望里塞一个不存在的槽名，必须判红。
    const shifted = runChecks(inputs.source, inputs.contract, { extraSeat: 'synthetic.missing.slot' });
    if (shifted.failures.length === 0) { failures.push('错误期望未被判红'); }
    else { console.log(`  ok    变异体：错误期望 → ${shifted.failures.length} 项判红`); }
    // ④ 合成变异体：把几何精确命中放宽成尾段模糊命中（不同节点 / 不同前缀的 key 互相串），
    //    共享通道的命中快照必须判红。
    const fuzzyReplacement = "const tail = key.slice(key.indexOf(':') + 1); " +
      'if (rects.has(tail)) { rect = rects.get(tail); usedKey = tail; break; } ' +
      'if (rects.has(key)) { rect = rects.get(key); usedKey = key; break; }';
    let fuzzy = inputs.source.replace(
      'if (rects.has(key)) { rect = rects.get(key); usedKey = key; break; }',
      fuzzyReplacement
    );
    if (fuzzy === inputs.source) {
      const fuzzyPattern = /if \(rects\.has\(key\)\) \{[ \t]*rect = rects\.get\(key\);[ \t]*usedKey = key;[ \t]*break;[ \t]*\}/;
      if (fuzzyPattern.test(inputs.source)) fuzzy = inputs.source.replace(fuzzyPattern, fuzzyReplacement);
    }
    if (fuzzy === inputs.source) {
      failures.push('变异体锚点未命中（几何精确命中结构已变，更新自检）');
    } else {
      const mutated = runChecks(fuzzy, inputs.contract);
      if (mutated.failures.length === 0) { failures.push('尾段模糊命中后仍未判红'); }
      else { console.log(`  ok    变异体：尾段模糊命中 → ${mutated.failures.length} 项判红`); }
    }
    // ⑤ 合成变异体：把真实会话根检查退化成「只信注入 ID」，空 / 错 / 重复目标 / 无根
    //    都必须因信号泄漏判红（旧夹具只注入 ID，正是这条变异体要拦住的假通过）。
    const injectedOnly = replaceBoundFunction(inputs.source, 'boundConversationSessionRoot',
      '{ return { injectedSession: sessionId }; }');
    if (injectedOnly === null || injectedOnly === inputs.source) {
      failures.push('变异体锚点未命中（真实会话根函数结构已变，更新自检）');
    } else {
      const mutated = runChecks(injectedOnly, inputs.contract);
      if (mutated.failures.length === 0) { failures.push('只信注入 ID 后仍未判红'); }
      else { console.log(`  ok    变异体：只信注入 ID → ${mutated.failures.length} 项判红`); }
    }
    // ⑥ 合成变异体：放宽唯一目标根要求（严格检查失败后按首根匹配即放行），
    //    重复目标根（含嵌套重复）必须判红。
    const lenientRoot = wrapBoundFunction(inputs.source, 'boundConversationSessionRoot',
      `function boundConversationSessionRoot(sessionId) {
  const strict = __orig_boundConversationSessionRoot(sessionId);
  if (strict !== null && strict !== undefined) return strict;
  if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
  let list = [];
  try { list = document.querySelectorAll('[data-conversation-content]'); } catch (error) { return null; }
  for (const node of list) {
    if (node === null || node === undefined || typeof node.getAttribute !== 'function') continue;
    let owner = null;
    try { owner = node.getAttribute('data-conversation-session'); } catch (error) { owner = null; }
    if (typeof owner !== 'string' || owner.length === 0 || owner !== sessionId) continue;
    let ariaHidden = null;
    try { ariaHidden = node.getAttribute('aria-hidden'); } catch (error) { ariaHidden = null; }
    if (ariaHidden === 'true') continue;
    let display = 'block';
    try {
      const view = typeof window !== 'undefined' && window !== null ? window : globalThis;
      const style = view !== null && view !== undefined && typeof view.getComputedStyle === 'function'
        ? view.getComputedStyle(node) : null;
      if (style !== null && style !== undefined && style.display === 'none') continue;
    } catch (error) { /* 属性判定兜底 */ }
    return node;
  }
  return null;
}`);
    if (lenientRoot === null || lenientRoot === inputs.source) {
      failures.push('变异体锚点未命中（真实会话根函数结构已变，更新自检）');
    } else {
      const mutated = runChecks(lenientRoot, inputs.contract);
      if (mutated.failures.length === 0) { failures.push('允许重复目标根后仍未判红'); }
      else { console.log(`  ok    变异体：允许重复目标根 → ${mutated.failures.length} 项判红`); }
    }
    // ⑦ 合成变异体：忽略正文根归属（根属于别的会话也放行），错根 / 切换必须判红。
    const ownerBlind = wrapBoundFunction(inputs.source, 'boundConversationSessionRoot',
      `function boundConversationSessionRoot(sessionId) {
  const strict = __orig_boundConversationSessionRoot(sessionId);
  if (strict !== null && strict !== undefined) return strict;
  if (typeof sessionId !== 'string' || sessionId.length === 0) return null;
  let list = [];
  try { list = document.querySelectorAll('[data-conversation-content]'); } catch (error) { return null; }
  for (const node of list) {
    if (node === null || node === undefined || typeof node.getAttribute !== 'function') continue;
    let ariaHidden = null;
    try { ariaHidden = node.getAttribute('aria-hidden'); } catch (error) { ariaHidden = null; }
    if (ariaHidden === 'true') continue;
    let display = 'block';
    try {
      const view = typeof window !== 'undefined' && window !== null ? window : globalThis;
      const style = view !== null && view !== undefined && typeof view.getComputedStyle === 'function'
        ? view.getComputedStyle(node) : null;
      if (style !== null && style !== undefined && style.display === 'none') continue;
    } catch (error) { /* 属性判定兜底 */ }
    return node;
  }
  return null;
}`);
    if (ownerBlind === null || ownerBlind === inputs.source) {
      failures.push('变异体锚点未命中（真实会话根函数结构已变，更新自检）');
    } else {
      const mutated = runChecks(ownerBlind, inputs.contract);
      if (mutated.failures.length === 0) { failures.push('忽略正文根归属后仍未判红'); }
      else { console.log(`  ok    变异体：忽略正文根归属 → ${mutated.failures.length} 项判红`); }
    }

    // 每个绕过都必须击中指定判据，不能靠其它用例意外报错算通过。
    const laneMutants = [
      ['if (!keys) return queryConversationRoot(root, selector);', 'return queryConversationRoot(root, selector);',
        '未命中行不挂标记'],
      ["!modules.has(outlet.getAttribute('data-plugin')) ||", '', '前置链拒绝错来源'],
      ['node.getAttribute(USER_BEFORE_SESSION_ATTR) !== sessionId ||', '', '前置链拒绝跨会话标记'],
      ['row.measureOnly || row.width !== width || row.height !== height ||', '', '前置链初测只回自然尺寸'],
      ['!userTextNodeHasContent(outlet)) continue;', 'false) continue;', '前置链空包装不占位'],
    ];
    for (const [guard, replacement, reason] of laneMutants) {
      const changed = inputs.source.replace(guard, replacement);
      if (changed === inputs.source || !runChecks(changed, inputs.contract).failures.some(line => line.includes(reason))) {
        failures.push('变异未命中指定判据 ' + reason);
      } else console.log('  ok    变异体：' + reason + ' → 判红');
    }

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      for (const line of failures) { console.error(`  · ${line}`); }
      return 1;
    }
    console.log(`自检通过：正式断言 ${result.checks.length} 项全绿 + ${6 + laneMutants.length} 个合成变异体均判红`);
    return 0;
  }

  if (ARGS.has('--json')) {
    console.log(JSON.stringify({
      checks: result.checks.length,
      failed: result.failures.length,
      failures: result.failures,
      cases: CASES.map((testCase) => ({
        mode: testCase.mode,
        contractMode: testCase.contractMode ?? testCase.mode,
        lane: testCase.lane === true,
        seats: testCase.seats,
        body: testCase.body,
        foreign: testCase.foreign
      }))
    }, null, 2));
    return result.failures.length === 0 ? 0 : 1;
  }

  if (result.failures.length > 0) {
    console.error(`❌ qa-slot-dom-integration 判红：${result.failures.length}/${result.checks.length} 项失败`);
    for (const line of result.failures.slice(0, 40)) { console.error(`  · ${line}`); }
    return 1;
  }
  console.log(`✅ qa-slot-dom-integration 通过：真实 client.js 装载下 ${CASES.length} 个 mode / ` +
    `${result.checks.length} 项断言成立（原子族 / 共享 node-lane / 目标隔离 / 命中快照 / 契约一致）`);
  return 0;
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('qa-slot-dom-integration.mjs')) {
  process.exitCode = main();
}

export { CASES, boot, runChecks };
