/**
 * 逐槽**合成**场景：对契约里的每一条（142 槽 + 18 工厂）同时跑
 *
 *   ① 静态源码接线（文本扫描，不装载前端）：mode 是否进宿主 `apply()` 分派、
 *      处理函数是否空壳、ArkUI 是否有真实 `DesktopNativePluginSurface` 挂载点；
 *   ② 作用域（合成槽位服务）：会话槽的注册闸门与跨会话隔离；root 槽全局可见；
 *   ③ 空注册遮挡（合成槽位服务）：高优先级但空渲染的注册不能顶掉原生/原版兜底；
 *   ④ 生命周期（合成挂载驱动）：三次挂载/卸载后零残留、二次卸载幂等、重复挂载必须拒绝；
 *   ⑤ Host 写回（合成挂载驱动）：挂载写一次、卸载复位一次、快照只读不写。
 *
 * 返回值统一为 `{ checks, gaps }`；`gaps` 的 key 是 `槽位|mode|类`，
 * 与 `baseline.json` 精确对账（不允许多、不允许少）。
 */
import { createSlotService, RANK } from './slots.mjs';
import { SurfaceMount } from './mount-driver.mjs';
import {
  contribution,
  emptyContribution,
  keyFor,
  stockFallback,
  throwingContribution
} from './fixtures.mjs';

const SESSION = 'session-1';
const LIST_KINDS = new Set(['list', 'chain']);

function record(checks, id, condition, detail = '') {
  checks.push({ id, ok: condition === true, detail: condition === true ? '' : detail });
  return condition === true;
}

function safeRun(fn) {
  try {
    fn();
    return '';
  } catch (error) {
    return error instanceof Error ? `${error.code ?? 'error'}:${error.message}` : String(error);
  }
}

/** list/chain 里 stock 与插件并列可见；其余 kind 插件覆盖 stock。 */
function fullNodesOf(kind) {
  return LIST_KINDS.has(kind) ? 2 : 1;
}

function stockFor(row, key) {
  return { ...stockFallback(1), key };
}

function mountFor(row, service, options = {}) {
  const scopeId = options.scopeId ?? (row.scope === 'session' ? SESSION : '');
  return new SurfaceMount(service, {
    slot: row.id,
    mode: row.mode ?? '',
    kind: row.kind,
    scope: row.scope,
    scopeId,
    stock: options.stock ?? null,
    contributions: options.contributions ?? [],
    faults: options.faults ?? {}
  });
}

/** ① 静态源码接线（文本扫描，不装载前端）。 */
function checkWiring(row, facts, checks, gaps) {
  if (row.surface !== 'native') { return; }
  const mode = typeof row.mode === 'string' ? row.mode : '';
  if (!record(checks, 'mode-declared', mode.length > 0, 'native 行没有 mode')) {
    gaps.push({ class: 'mode-missing', mode: '', detail: 'native 行没有 mode' });
    return;
  }
  const dispatch = facts.host.dispatch.get(mode);
  if (!record(checks, 'host-dispatch', dispatch !== undefined, `宿主 apply() 没有 mode ${mode} 的分派`)) {
    gaps.push({ class: 'mode-not-dispatched', mode, detail: '宿主 apply() 没有该 mode 的分派' });
  }
  if (dispatch !== undefined) {
    const handler = facts.host.handlers.get(dispatch.handler);
    const usable = handler !== undefined && handler.found === true && handler.empty !== true;
    if (!record(checks, 'host-handler', usable, `处理函数 ${dispatch.handler} 缺失或空壳`)) {
      gaps.push({ class: 'handler-no-effect', mode, detail: `处理函数 ${dispatch.handler} 缺失或空壳` });
    }
  }
  const mount = facts.arkui.mountByMode.get(mode);
  if (!record(checks, 'arkui-mount', mount !== undefined, `ArkUI 没有 DesktopNativePluginSurface 以 mode=${mode} 挂载`)) {
    gaps.push({ class: 'mode-not-mounted', mode, detail: 'ArkUI 没有真实挂载点（只有常量 / 解析）' });
  }
  if (row.scope === 'session') {
    const wired = (mount !== undefined && mount.sessionId === true) ||
      (dispatch !== undefined && facts.host.handlers.get(dispatch.handler)?.readsSessionId === true);
    if (!record(checks, 'session-wiring', wired, '会话槽的挂载点没传 sessionId，处理函数也不读注入会话')) {
      gaps.push({ class: 'scope-unwired', mode, detail: '会话槽缺会话接线' });
    }
  }
}

/** ②③ 注册 / 空遮挡 / 作用域。 */
function checkService(row, declarations, faults, checks) {
  const scopeId = row.scope === 'session' ? SESSION : '';
  const key = keyFor(row.kind);
  const expected = fullNodesOf(row.kind);

  // 完整贡献：按 kind 判定插件与兜底的赢家关系。
  {
    const service = createSlotService(declarations, faults.service);
    const mount = mountFor(row, service, {
      scopeId,
      stock: stockFor(row, key),
      contributions: [{ ...contribution('plugin', 1), key }]
    });
    const failure = safeRun(() => {
      const nodes = mount.mount(scopeId);
      const fallbackUsed = mount.fallbackUsed();
      const wantFallback = LIST_KINDS.has(row.kind);
      record(checks, 'model-full',
        nodes === expected && fallbackUsed === wantFallback,
        `完整贡献赢家：nodes=${nodes}/${expected}, fallback=${fallbackUsed}/${wantFallback}`);
      mount.unmount();
      const audit = mount.audit();
      record(checks, 'model-full-audit', audit.length === 0, audit.join('；'));
    });
    if (failure.length > 0) { record(checks, 'model-full', false, failure); }
  }

  // 空注册遮挡：空 + 抛错的高优先级贡献都不能顶掉兜底。
  {
    const service = createSlotService(declarations, faults.service);
    const mount = mountFor(row, service, {
      scopeId,
      stock: stockFor(row, key),
      contributions: [
        { ...emptyContribution(), key },
        { ...throwingContribution(), key }
      ]
    });
    const failure = safeRun(() => {
      const nodes = mount.mount(scopeId);
      record(checks, 'model-empty', nodes === 1 && mount.fallbackUsed() === true,
        `空注册遮挡：nodes=${nodes}/1, fallback=${mount.fallbackUsed()}`);
      mount.unmount();
    });
    if (failure.length > 0) { record(checks, 'model-empty', false, failure); }
  }

  // 作用域：会话槽缺 scopeId 必须拒绝；跨会话不可见；root 槽全局可见。
  {
    const service = createSlotService(declarations, faults.service);
    const failure = safeRun(() => {
      if (row.scope === 'session') {
        let rejected = false;
        try {
          service.register({ id: row.id, kind: row.kind, key, priority: RANK.extension, render: () => ['x'] });
        } catch (error) {
          rejected = error?.code === 'scope-mismatch';
        }
        record(checks, 'model-scope-gate', rejected, '会话槽在 root 注册没有被拒绝');
        const s1 = service.register({ id: row.id, kind: row.kind, key, scopeId: 's1', render: () => ['a'] });
        const s2 = service.register({ id: row.id, kind: row.kind, key, scopeId: 's2', render: () => ['b'] });
        record(checks, 'model-scope-isolation',
          service.countNodes(row.id, 's1') === 1 && service.countNodes(row.id, 's2') === 1 &&
          service.countNodes(row.id, 's3') === 0,
          '跨会话泄漏或目标会话不可见');
        s1(); s2();
        record(checks, 'model-scope-cleanup', service.liveCount() === 0, '作用域登记未撤干净');
      } else {
        const dispose = service.register({
          id: row.id, kind: row.kind, key, scopeId: 'session-9', render: () => ['g']
        });
        record(checks, 'model-scope-gate',
          service.countNodes(row.id, 'another-session') === 1,
          'root 槽注册在会话里却只在该会话可见');
        dispose();
        record(checks, 'model-scope-cleanup', service.liveCount() === 0, 'root 槽登记未撤干净');
      }
    });
    if (failure.length > 0) { record(checks, 'model-scope-gate', false, failure); }
  }
}

/** ④⑤ 生命周期与 Host 写回。 */
function checkLifecycle(row, declarations, faults, checks) {
  const scopeId = row.scope === 'session' ? SESSION : '';
  const key = keyFor(row.kind);
  const expected = fullNodesOf(row.kind);
  const service = createSlotService(declarations, faults.service);
  const mount = mountFor(row, service, {
    scopeId,
    stock: stockFor(row, key),
    contributions: [{ ...contribution('plugin', 1), key }],
    faults: faults.mount
  });
  const failure = safeRun(() => {
    let duplicateRejected = false;
    for (let cycle = 0; cycle < 3; cycle += 1) {
      mount.mount(scopeId);
      if (cycle === 0) {
        try { mount.mount(scopeId); } catch (_error) { duplicateRejected = true; }
      }
      mount.unmount();
      mount.unmount();
    }
    record(checks, 'model-remount-guard', duplicateRejected, '同一 surface 重复 mount 没有被拒绝');
    const audit = mount.audit();
    record(checks, 'model-lifecycle', audit.length === 0 && service.liveCount() === 0,
      `三次挂载/卸载后残留：${audit.join('；') || 'liveCount>0'}`);

    const mountWrites = mount.writes.filter((item) => item.mounted);
    const resetWrites = mount.writes.filter((item) => !item.mounted);
    record(checks, 'model-writeback',
      mountWrites.length === 3 && resetWrites.length === 3,
      `写回次数：mount=${mountWrites.length}/3, reset=${resetWrites.length}/3`);
    const sample = mountWrites[0];
    const reset = resetWrites[0];
    const exact = sample !== undefined && reset !== undefined &&
      Object.keys(sample).sort().join(',') === 'contentHeight,mode,mounted,nodes,sessionId,slot' &&
      sample.nodes === expected && sample.contentHeight === expected * 32 && sample.mounted === true &&
      sample.sessionId === scopeId &&
      reset.nodes === 0 && reset.contentHeight === 0 && reset.sessionId === '' && reset.mounted === false;
    record(checks, 'model-writeback-shape', exact, '写回字段/数值不符（多写、漏写或未复位）');

    const before = mount.writes.length;
    mount.snapshot(); mount.snapshot();
    record(checks, 'model-snapshot-readonly', mount.writes.length === before, '读快照产生了写回');
    mount.unmount();
    record(checks, 'model-writeback-after-unmount', mount.writes.length === before, '卸载后仍在写回');
  });
  if (failure.length > 0) { record(checks, 'model-lifecycle', false, failure); }
}

/** 回退行的运行时：原版壳必须仍在空注册时画出 stock 内容。 */
function checkFallback(row, declarations, faults, checks) {
  const key = keyFor(row.kind);
  const scopeId = row.scope === 'session' ? SESSION : '';
  const service = createSlotService(declarations, faults.service);
  const mount = mountFor(row, service, {
    scopeId,
    stock: stockFor(row, key),
    contributions: [{ ...emptyContribution(), key }],
    faults: faults.mount
  });
  const failure = safeRun(() => {
    const nodes = mount.mount(scopeId);
    record(checks, 'fallback-empty-keeps-stock', nodes === 1 && mount.fallbackUsed() === true,
      `回退壳被空注册遮成空白：nodes=${nodes}, fallback=${mount.fallbackUsed()}`);
    mount.unmount();
    record(checks, 'fallback-audit', mount.audit().length === 0, mount.audit().join('；'));
  });
  if (failure.length > 0) { record(checks, 'fallback-empty-keeps-stock', false, failure); }
}

/** 任一失败检查都必须落成缺口（未被具体类覆盖时用 runtime:<检查名>）。 */
const GAP_CLASS = new Map([
  ['mode-declared', 'mode-missing'],
  ['host-dispatch', 'mode-not-dispatched'],
  ['host-handler', 'handler-no-effect'],
  ['arkui-mount', 'mode-not-mounted'],
  ['session-wiring', 'scope-unwired'],
  ['model-empty', 'empty-shadow'],
  ['model-full', 'runtime-full-contribution'],
  ['model-full-audit', 'lifecycle-leak'],
  ['model-lifecycle', 'lifecycle-leak'],
  ['model-remount-guard', 'lifecycle-leak'],
  ['model-scope-gate', 'scope-error'],
  ['model-scope-isolation', 'scope-error'],
  ['model-scope-cleanup', 'scope-error'],
  ['model-writeback', 'writeback-broken'],
  ['model-writeback-shape', 'writeback-broken'],
  ['model-writeback-after-unmount', 'writeback-broken'],
  ['model-snapshot-readonly', 'writeback-broken'],
  ['fallback-empty-keeps-stock', 'fallback-blank'],
  ['fallback-audit', 'fallback-blank']
]);

/** 检查项 → 缺口类；门禁据此判断"这条失败是否被基线登记覆盖"。 */
export function gapClassOf(checkId) {
  return GAP_CLASS.get(checkId) ?? `runtime:${checkId}`;
}

/**
 * 跑一条契约行。
 * @param {object} row 契约行
 * @param {'slots'|'factories'} group
 * @param {{facts: object, declarations: Map, faults?: object}} context
 */
export function runRow(row, group, context) {
  const checks = [];
  const gaps = [];
  const faults = context.faults ?? {};
  const declared = context.declarations.get(row.id);
  // 契约对工厂行不写 kind；有核心树时用核心声明补，缺省按"未知（单值面）"验收。
  const target = {
    ...row,
    kind: (typeof row.kind === 'string' && row.kind.length > 0 ? row.kind : (declared?.kind ?? '')).toString(),
    scope: (typeof row.scope === 'string' && row.scope.length > 0 ? row.scope : (declared?.scope ?? '')).toString()
  };
  if (target.surface === 'native') {
    checkWiring(target, context.facts, checks, gaps);
  }
  if (target.surface === 'native' || target.surface === 'host-only') {
    checkService(target, context.declarations, faults, checks);
    checkLifecycle(target, context.declarations, faults, checks);
  } else {
    checkFallback(target, context.declarations, faults, checks);
  }
  for (const check of checks) {
    if (check.ok === true) { continue; }
    const cls = gapClassOf(check.id);
    if (!gaps.some((gap) => gap.class === cls)) {
      gaps.push({ class: cls, mode: target.mode ?? '', detail: check.detail || check.id });
    }
  }
  const failed = checks.filter((check) => check.ok !== true);
  return {
    group,
    id: target.id,
    surface: target.surface,
    mode: target.mode ?? '',
    scope: target.scope ?? '',
    kind: target.kind ?? '',
    checks,
    gaps: gaps.map((gap) => ({ ...gap, slot: target.id, group })),
    failed: failed.length
  };
}
