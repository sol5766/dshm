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
 * 假 DOM 只提供 `documentElement / head / createElement / querySelector(All)`，
 * `ctx.effect` 立即执行并收回清理函数。区别是这里的 `ctx.slots` 是记录型台账，
 * 断言读的是宿主快照而不是本工具自己模拟的逻辑 ⇒ 排除"只测自己"的假阳性。
 * 盘上源码原样装载；只有自检变异和打包态用例按文档锚点在内存里替换，不写回文件。
 *
 * 【自检】`--self-test` 除跑正式断言外，还会：
 *   ① 在内存中把真实源码的 `entriesOfSlot(name)` 读数掐掉（合成变异体），必须判红；
 *   ② 给每条族用例追加一个不存在的期望槽名，必须判红；
 *   ③ 把几何精确命中放宽成尾段模糊命中，共享通道的命中快照必须判红。
 * 三条都判红才算自检有牙；正式断言必须全绿。
 *
 * 【用法】
 *   node tools/qa-slot-dom-integration.mjs             # 检查
 *   node tools/qa-slot-dom-integration.mjs --json      # 机器可读结果
 *   node tools/qa-slot-dom-integration.mjs --self-test # 真实断言 + 两个合成变异体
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
  const row = (name) => ({ module: moduleId, options: { id: name, label: () => name } });
  const read = (api, name) => {
    calls.push(`${api}:${name}`);
    return names.has(name) ? [row(name)] : [];
  };
  return {
    calls,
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
 * 纯属性选择器解析：只接受 `[name]` 与 `[name="value"]`（可串联、可用逗号分组）。
 * 假 DOM 只服务节点族选座 / 几何这几条真实选择器；含类名、伪类、层级的一律判为
 * 不可匹配（返回 null），绝不把"看不懂的选择器"当成"匹配全部"。
 */
function parseAttrSelector(selector) {
  const groups = [];
  for (const raw of String(selector).split(',')) {
    const text = raw.trim();
    if (text.length === 0) continue;
    const conditions = [];
    const pattern = /\[([^\]="']+)(?:="([^"]*)")?\]/g;
    let rest = text;
    let match = pattern.exec(rest);
    while (match !== null) {
      conditions.push({ name: match[1], value: match[2] });
      rest = rest.replace(match[0], '');
      match = pattern.exec(text);
    }
    if (rest.trim().length !== 0 || conditions.length === 0) return null;
    groups.push(conditions);
  }
  return groups.length === 0 ? null : groups;
}

/** 一条假 seat：带 `data-chat-flow-kind` / `data-chat-node-key` 与可写内联样式。 */
function makeSeatNode(kind, key) {
  const attributes = new Map([['data-chat-flow-kind', kind], ['data-chat-node-key', key]]);
  const styleProps = new Map();
  return {
    attributes,
    styleProps,
    style: {
      setProperty: (name, value) => { styleProps.set(name, String(value)); },
      removeProperty: (name) => { styleProps.delete(name); },
      getPropertyValue: (name) => (styleProps.has(name) ? styleProps.get(name) : '')
    },
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    setAttribute: (name, value) => { attributes.set(name, String(value)); },
    removeAttribute: (name) => { attributes.delete(name); },
    hasAttribute: (name) => attributes.has(name)
  };
}

/** 只有 seat 的假 DOM：`querySelector(All)` 按上面的纯属性选择器逐条匹配。 */
function makeDom(specs) {
  const nodes = specs.map((spec) => makeSeatNode(spec.kind, spec.key));
  const select = (selector) => {
    const groups = parseAttrSelector(selector);
    if (groups === null) return [];
    return nodes.filter((node) => groups.some((conditions) => conditions.every((condition) =>
      node.hasAttribute(condition.name) &&
      (condition.value === undefined || node.getAttribute(condition.name) === condition.value))));
  };
  return {
    nodes,
    querySelectorAll: (selector) => select(selector),
    querySelector: (selector) => { const list = select(selector); return list.length > 0 ? list[0] : null; }
  };
}

/** 沿用 check-native-plugin-surface 的装载法：真实源码 + 假 DOM + 记录型槽位。 */
function boot(source, mode, registered, options = {}) {
  const attributes = new Map();
  const root = {
    setAttribute: (key, value) => { attributes.set(key, String(value)); },
    removeAttribute: (key) => { attributes.delete(key); },
    getAttribute: (key) => (attributes.has(key) ? attributes.get(key) : null),
    hasAttribute: (key) => attributes.has(key)
  };
  const registry = makeSlots(registered, options.module);
  const dom = makeDom(options.seats ?? []);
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
    __DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__: options.sessionId !== undefined ? options.sessionId : 'qa-session',
    document: {
      documentElement: root,
      head: { appendChild: () => {}, removeChild: () => {} },
      body: null,
      createElement: () => ({ dataset: {} }),
      querySelector: dom.querySelector,
      querySelectorAll: dom.querySelectorAll
    },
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
  return { api: sandbox.__DSHM_NATIVE_PLUGIN_SURFACE__, registry, root, dom, error };
}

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
        record(`${label}：两族 seat 都挂可见标记`,
          toolSeat !== undefined && commandSeat !== undefined && orphanSeat !== undefined &&
          toolSeat.getAttribute('data-dshm-native-seat-visible') === 'tool-node' &&
          orphanSeat.getAttribute('data-dshm-native-seat-visible') === 'tool-node' &&
          commandSeat.getAttribute('data-dshm-native-seat-visible') === 'command-view',
          JSON.stringify(booted.dom.nodes.map((node) => node.getAttribute('data-dshm-native-seat-visible'))));
      }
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
    const fuzzy = inputs.source.replace(
      'if (rects.has(key)) { rect = rects.get(key); usedKey = key; break; }',
      "const tail = key.slice(key.indexOf(':') + 1); " +
        'if (rects.has(tail)) { rect = rects.get(tail); usedKey = tail; break; } ' +
        'if (rects.has(key)) { rect = rects.get(key); usedKey = key; break; }'
    );
    if (fuzzy === inputs.source) {
      failures.push('变异体锚点未命中（几何精确命中结构已变，更新自检）');
    } else {
      const mutated = runChecks(fuzzy, inputs.contract);
      if (mutated.failures.length === 0) { failures.push('尾段模糊命中后仍未判红'); }
      else { console.log(`  ok    变异体：尾段模糊命中 → ${mutated.failures.length} 项判红`); }
    }

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      for (const line of failures) { console.error(`  · ${line}`); }
      return 1;
    }
    console.log(`自检通过：正式断言 ${result.checks.length} 项全绿 + 三个合成变异体均判红`);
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
