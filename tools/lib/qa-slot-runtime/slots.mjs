/**
 * 可执行的槽位运行时语义（qa-slot-runtime 的合成夹具底座）。
 *
 * 这是按官方槽位契约（`SlotMap` / `SlotFactoryMap` + `kind` / `scope`）实现的最小但**严格**的
 * 槽位服务，用来对 142 槽 + 18 工厂逐条跑运行时场景：
 *
 *   · 注册面：未声明的槽、kind 不符、会话槽缺会话 ⇒ 拒绝（不允许"注册成功但永远不显示"）；
 *   · 生效面：`entriesOfSlot` 是**每格赢家**，空渲染（`[]` / `null`）不允许遮挡原生兜底；
 *   · 作用域：`session` 槽只在同一会话内可见，跨会话不可见；`root` 槽全局可见；
 *   · 生命周期：`dispose` 幂等，撤掉后无残留，订阅通知只在真变化时发。
 *
 * 所有判定都返回结构化错误码，门禁按行汇总；`createSlotService` 的第二个参数只给
 * `--self-test` 注入"错误实现"用（空注册遮挡 / 忽略作用域 / dispose 不撤），证明判据有牙。
 */

export const RANK = { fallback: 1, builtin: 2, extension: 3 };

const KINDS = new Set(['list', 'single', 'keyed', 'chain', 'hoc', 'unknown', 'alias']);
const WINNER_KINDS = new Set(['list', 'chain']);

export class SlotError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SlotError';
    this.code = code;
  }
}

function normalizeRendered(value) {
  if (value === null || value === undefined || value === false) { return []; }
  if (Array.isArray(value)) { return value.filter((item) => item !== null && item !== undefined && item !== false); }
  return [value];
}

/**
 * @param {Map<string, {kind: string, scope: string}>} declarations
 * @param {{emptyShadows?: boolean, ignoreScope?: boolean, staleDispose?: boolean}} [faults]
 */
export function createSlotService(declarations, faults = {}) {
  const emptyShadows = faults.emptyShadows === true;
  const ignoreScope = faults.ignoreScope === true;
  const staleDispose = faults.staleDispose === true;
  const entries = new Map();
  const listeners = new Set();
  let seq = 0;
  let notifications = 0;
  let lastErrors = [];

  const notify = () => {
    notifications += 1;
    for (const listener of listeners) { listener(); }
  };

  const declarationOf = (id) => declarations.get(id);

  function register(options) {
    const id = typeof options?.id === 'string' ? options.id : '';
    const declared = declarationOf(id);
    if (declared === undefined) {
      throw new SlotError('undeclared-slot', `槽位 ${id} 不在契约声明里`);
    }
    const kind = typeof options.kind === 'string' && options.kind.length > 0 ? options.kind : declared.kind;
    if (declared.kind !== 'unknown' && declared.kind !== 'alias' && kind !== declared.kind) {
      throw new SlotError('kind-mismatch', `槽位 ${id} 声明 ${declared.kind}，注册成 ${kind}`);
    }
    if (!KINDS.has(kind)) {
      throw new SlotError('unknown-kind', `槽位 ${id} 的 kind ${kind} 不受支持`);
    }
    const scopeId = typeof options.scopeId === 'string' ? options.scopeId : '';
    if (!ignoreScope && declared.scope === 'session' && scopeId.length === 0) {
      throw new SlotError('scope-mismatch', `会话槽 ${id} 缺 scopeId（不允许注册到 root）`);
    }
    const entry = {
      id,
      kind,
      key: typeof options.key === 'string' ? options.key : '',
      priority: Number.isFinite(options.priority) ? options.priority : RANK.extension,
      scopeId,
      render: typeof options.render === 'function' ? options.render : () => [],
      seq: seq++,
      disposed: false
    };
    if (!entries.has(id)) { entries.set(id, []); }
    entries.get(id).push(entry);
    notify();

    let disposed = false;
    return function dispose() {
      if (disposed) { return; }
      disposed = true;
      if (staleDispose) { return; }
      entry.disposed = true;
      const list = entries.get(id) ?? [];
      const index = list.indexOf(entry);
      if (index >= 0) { list.splice(index, 1); }
      notify();
    };
  }

  function visible(entry, scopeId) {
    const declared = declarationOf(entry.id);
    if (declared === undefined) { return false; }
    if (declared.scope === 'session') { return entry.scopeId === scopeId; }
    return true;
  }

  function rendered(entry) {
    if (entry.disposed) { return []; }
    try {
      return normalizeRendered(entry.render());
    } catch (error) {
      lastErrors.push({ id: entry.id, error: error instanceof Error ? error.message : String(error) });
      return [];
    }
  }

  function entriesOf(id, scopeId) {
    const list = entries.get(id) ?? [];
    return list.filter((entry) => visible(entry, scopeId));
  }

  /** 每格赢家：空渲染不参与竞争（`emptyShadows` 只用于自检变异）。 */
  function entriesOfSlot(id, scopeId) {
    const declared = declarationOf(id);
    if (declared === undefined) {
      throw new SlotError('undeclared-slot', `槽位 ${id} 不在契约声明里`);
    }
    const candidates = entriesOf(id, scopeId).map((entry) => ({ entry, nodes: rendered(entry) }));
    const eligible = emptyShadows ? candidates : candidates.filter((row) => row.nodes.length > 0);

    if (WINNER_KINDS.has(declared.kind)) {
      return eligible
        .slice()
        .sort((left, right) => (right.entry.priority - left.entry.priority) || (left.entry.seq - right.entry.seq))
        .map((row) => ({ ...row.entry, nodes: row.nodes }));
    }
    const groups = new Map();
    for (const row of eligible) {
      const key = declared.kind === 'keyed' ? row.entry.key : '::single';
      const previous = groups.get(key);
      if (previous === undefined || row.entry.priority > previous.entry.priority ||
        (row.entry.priority === previous.entry.priority && row.entry.seq < previous.entry.seq)) {
        groups.set(key, row);
      }
    }
    return [...groups.values()]
      .sort((left, right) => (right.entry.priority - left.entry.priority) || (left.entry.seq - right.entry.seq))
      .map((row) => ({ ...row.entry, nodes: row.nodes }));
  }

  function countNodes(id, scopeId) {
    return entriesOfSlot(id, scopeId).reduce((sum, row) => sum + row.nodes.length, 0);
  }

  function shadowed(id, scopeId) {
    const winners = new Set(entriesOfSlot(id, scopeId).map((row) => row.seq));
    return entriesOf(id, scopeId)
      .filter((entry) => !winners.has(entry.seq) && rendered(entry).length > 0)
      .map((entry) => ({ seq: entry.seq, priority: entry.priority }));
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  function liveCount() {
    let count = 0;
    for (const list of entries.values()) {
      count += list.filter((entry) => !entry.disposed).length;
    }
    return count;
  }

  function disposeAll() {
    for (const list of entries.values()) {
      for (const entry of list.slice()) { entry.disposed = true; }
      list.length = 0;
    }
    notify();
  }

  return {
    register,
    entriesOf,
    entriesOfSlot,
    countNodes,
    shadowed,
    subscribe,
    liveCount,
    disposeAll,
    get notifications() { return notifications; },
    get errors() { return lastErrors.slice(); },
    kinds: KINDS
  };
}

/** 契约行 → 声明表（用于服务构造）；同时保留 kind / scope 供场景断言。 */
export function declarationsOf(rows) {
  const map = new Map();
  for (const row of rows) {
    if (typeof row?.id !== 'string') { continue; }
    map.set(row.id, {
      kind: typeof row.kind === 'string' && row.kind.length > 0 ? row.kind : 'unknown',
      scope: typeof row.scope === 'string' ? row.scope : ''
    });
  }
  return map;
}
