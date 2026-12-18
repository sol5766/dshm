#!/usr/bin/env node
// R31-3 门禁：Timeline 派生缓存（taskRowKeys/taskRowKeyStructures/reportRowKeys/reportRowKeyStructures/reportViews）
// 随任务/报告增删只增不删（R30-2 审计 #9）——按当前视图清理已不存在 id，同时不得破坏 R27-2 稳定 key/live 代理、
// R29-3 reset 前预填 taskKeyCache、LazyForEach keyGenerator 与 keys 一致、报告详情/折叠/焦点。
//
// 覆盖：
//   A. 清理方法与调用点：pruneTimelineCaches() 只按 !taskById.has / !reportById.has 守卫逐个删除五个缓存；
//      accept() 重建索引后、详情指纹/列表同步前调用；readBaseline 空视图 reset 后同样调用；不得整体 clear()。
//   B. 进度 tick 不清 live 代理/key：accept 不得整体清空缓存；syncTaskList/syncReportList 结构签名未变直接返回；
//      report() 复用 reportViews 中的 live 代理；reportRowKey 结构未变复用旧 key。
//   C. key 一致性：syncTaskList 保留 R29-3 在 reset 前为每个新 proxy 预填 taskKeyCache=最终 keys[index]。
//   D. 行为模型（旧/新对照）：只增不删历史膨胀；进度 tick 清空导致 proxy/ key 变化、行重建；
//      reset 清空全部 key 导致换 key/焦点丢失；缺预填导致 keyGenerator 与数据源 keys 不一致。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PANE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';
const CACHE_MAPS = ['taskRowKeys', 'taskRowKeyStructures', 'reportRowKeys', 'reportRowKeyStructures', 'reportViews'];

function methodSlice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) { to = next; }
  }
  return text.slice(at, to);
}

/** 模型 1：连续 30 轮视图推进（保留 r0/t0，其余报告/任务不断增删），比较只增不删与按当前视图清理的缓存规模。 */
function modelCleanup(mode) {
  const state = {
    taskById: new Map(), reportById: new Map(),
    taskRowKeys: new Map(), taskRowKeyStructures: new Map(),
    reportRowKeys: new Map(), reportRowKeyStructures: new Map(),
    reportViews: new Map(),
    maxTaskRowKeys: 0, maxReportRowKeys: 0, maxReportViews: 0,
  };
  const makeTask = (id, progress) => ({ id, title: 't' + id, depth: 0, children: 0, progress });
  const makeReport = (id, progress) => ({ id, level: 0, start: 1, source: 'x', progress: [String(progress)] });
  const push = (tasks, reports) => {
    state.taskById = new Map(tasks.map((t) => ['tree\0' + t.id, t]));
    state.reportById = new Map(reports.map((r) => [r.id, r]));
    if (mode === 'dead-only') {
      for (const key of [...state.taskRowKeys.keys()]) {
        if (!state.taskById.has(key)) { state.taskRowKeys.delete(key); state.taskRowKeyStructures.delete(key); }
      }
      for (const key of [...state.taskRowKeyStructures.keys()]) {
        if (!state.taskById.has(key)) { state.taskRowKeyStructures.delete(key); }
      }
      for (const key of [...state.reportRowKeys.keys()]) {
        if (!state.reportById.has(key)) { state.reportRowKeys.delete(key); state.reportRowKeyStructures.delete(key); }
      }
      for (const key of [...state.reportRowKeyStructures.keys()]) {
        if (!state.reportById.has(key)) { state.reportRowKeyStructures.delete(key); }
      }
      for (const key of [...state.reportViews.keys()]) {
        if (!state.reportById.has(key)) { state.reportViews.delete(key); }
      }
    } else if (mode === 'clear-all') {
      state.taskRowKeys.clear(); state.taskRowKeyStructures.clear();
      state.reportRowKeys.clear(); state.reportRowKeyStructures.clear();
      state.reportViews.clear();
    }
    for (const task of tasks) {
      const rowId = 'tree\0' + task.id;
      if (!state.taskRowKeys.has(rowId)) {
        state.taskRowKeys.set(rowId, 'K:' + rowId + ':' + task.progress);
        state.taskRowKeyStructures.set(rowId, task.id + '|' + task.title);
      }
    }
    for (const report of reports) {
      const structure = [report.id, report.level, report.start, report.source].join('|');
      if (!state.reportRowKeys.has(report.id) || state.reportRowKeyStructures.get(report.id) !== structure) {
        state.reportRowKeys.set(report.id, report.id + ':' + report.progress[0]);
        state.reportRowKeyStructures.set(report.id, structure);
      }
      if (!state.reportViews.has(report.id)) state.reportViews.set(report.id, { id: report.id });
    }
    state.maxTaskRowKeys = Math.max(state.maxTaskRowKeys, state.taskRowKeys.size);
    state.maxReportRowKeys = Math.max(state.maxReportRowKeys, state.reportRowKeys.size);
    state.maxReportViews = Math.max(state.maxReportViews, state.reportViews.size);
  };
  push([makeTask('t0', 0)], [makeReport('r0', 0)]);
  for (let cycle = 1; cycle <= 30; cycle++) {
    push([makeTask('t0', cycle), makeTask('t' + cycle, cycle)], [makeReport('r0', cycle), makeReport('r' + cycle, cycle)]);
  }
  return {
    taskRowKeys: state.taskRowKeys.size, reportRowKeys: state.reportRowKeys.size, reportViews: state.reportViews.size,
    maxTaskRowKeys: state.maxTaskRowKeys, maxReportRowKeys: state.maxReportRowKeys, maxReportViews: state.maxReportViews,
    liveTasks: 2, liveReports: 2,
  };
}

/** 模型 2：进度 tick（同 id、progress 10→55→80）时，按视图清理仍保留 live 代理与行 key。 */
function modelTickProxy(preserveLive) {
  const beforeProxy = { id: 'r1' };
  const state = {
    reportById: new Map([['r1', { id: 'r1', progress: ['10'] }], ['r2', { id: 'r2', progress: ['20'] }]]),
    reportViews: new Map([['r1', beforeProxy], ['r2', { id: 'r2' }]]),
    reportRowKeys: new Map([['r1', 'r1:10'], ['r2', 'r2:20']]),
    reportRowKeyStructures: new Map([['r1', 's1'], ['r2', 's2']]),
  };
  const beforeKey = state.reportRowKeys.get('r1');
  const tick = [{ id: 'r1', progress: ['55'] }, { id: 'r2', progress: ['80'] }];
  state.reportById = new Map(tick.map((r) => [r.id, r]));
  if (preserveLive) {
    for (const key of [...state.reportViews.keys()]) if (!state.reportById.has(key)) state.reportViews.delete(key);
    for (const key of [...state.reportRowKeys.keys()]) {
      if (!state.reportById.has(key)) { state.reportRowKeys.delete(key); state.reportRowKeyStructures.delete(key); }
    }
  } else {
    state.reportViews.clear();
    state.reportRowKeys.clear();
    state.reportRowKeyStructures.clear();
  }
  for (const report of tick) {
    if (!state.reportViews.has(report.id)) state.reportViews.set(report.id, { id: report.id });
    if (!state.reportRowKeys.has(report.id)) {
      state.reportRowKeys.set(report.id, report.id + ':' + report.progress[0]);
      state.reportRowKeyStructures.set(report.id, 's' + report.id.slice(1));
    }
  }
  return {
    proxyKept: state.reportViews.get('r1') === beforeProxy,
    keyKept: state.reportRowKeys.get('r1') === beforeKey,
  };
}

/** 模型 3：t1 tick(10→82) 后结构变更（新增 t2）触发 reset，校验 R29-3 预填与 keyGenerator/keys 一致性。 */
function modelKeyConsistency(prefill, pruneDeadOnly) {
  const keyOf = (task) => 'K:' + task.id + ':' + task.status + ':' + task.progress;
  const rowKeys = new Map([['t1', 'K:t1:running:10']]);
  const structures = new Map([['t1', 'struct:t1']]);
  const newRows = [
    { id: 't1', status: 'done', progress: 82 },
    { id: 't2', status: 'pending', progress: 0 },
  ];
  if (pruneDeadOnly) {
    const live = new Set(newRows.map((row) => row.id));
    for (const key of [...rowKeys.keys()]) {
      if (!live.has(key)) { rowKeys.delete(key); structures.delete(key); }
    }
  } else {
    rowKeys.clear(); structures.clear();
  }
  const keys = [];
  for (const row of newRows) {
    const prior = rowKeys.get(row.id);
    if (prior !== undefined && structures.get(row.id) === 'struct:' + row.id) {
      keys.push(prior);
    } else {
      const key = keyOf(row);
      rowKeys.set(row.id, key);
      structures.set(row.id, 'struct:' + row.id);
      keys.push(key);
    }
  }
  const taskKeyCache = new Map();
  if (prefill) {
    for (let index = 0; index < newRows.length; index++) taskKeyCache.set(newRows[index], keys[index]);
  }
  const generatorKeys = newRows.map((row) => taskKeyCache.has(row) ? taskKeyCache.get(row) : keyOf(row));
  return {
    keys, generatorKeys,
    mismatch: generatorKeys.some((key, index) => key !== keys[index]),
    firstKeyKept: keys[0] === 'K:t1:running:10',
  };
}

/** 模型 4：结构变更 reset 时，若清空全部行 key 会换 key 导致聚焦行被 replace；只删已不存在 id 则保持。 */
function modelFocus(clearAllOnReset) {
  const priorKey = 'K:t1:running:10';
  const cache = new Map([['t1', priorKey]]);
  if (clearAllOnReset) cache.clear();
  const tick = { id: 't1', status: 'done', progress: 82 };
  const key = cache.get('t1') ?? ('K:' + tick.id + ':' + tick.status + ':' + tick.progress);
  return {
    keyKept: key === priorKey,
    focusLost: key !== priorKey,
  };
}

export function judge(paneText) {
  const p = (paneText ?? '').replace(/\r\n/g, '\n');
  const problems = [];
  const need = (ok, msg) => { if (!ok) problems.push(msg); };

  // ---------- A. 清理方法与调用点 ----------
  const prune = methodSlice(p, 'private pruneTimelineCaches(): void {', ['\n  }']);
  need(prune.length > 0, 'R31-3：缺少 pruneTimelineCaches() 缓存清理方法（旧只增不删）');
  need(prune.length > 0 && !prune.includes('.clear()'),
    'R31-3：pruneTimelineCaches 不得整体 clear()（旧进度 tick 清空 live 代理/key 导致重建）');
  for (const mapName of CACHE_MAPS) {
    need(prune.includes(`this.${mapName}.delete(`),
      `R31-3：pruneTimelineCaches 需清理已不存在 id 的 ${mapName} 条目（旧只增不删）`);
  }
  let guardOk = prune.length > 0;
  let lastGuard = '';
  for (const line of prune.split('\n')) {
    if (line.includes('if (')) { lastGuard = line; }
    const match = line.match(/this\.(taskRowKeys|taskRowKeyStructures|reportRowKeys|reportRowKeyStructures|reportViews)\.delete\(/);
    if (!match) { continue; }
    const taskDomain = match[1].startsWith('task');
    const guarded = taskDomain ? lastGuard.includes('!this.taskById.has(') : lastGuard.includes('!this.reportById.has(');
    if (!guarded) guardOk = false;
  }
  need(guardOk, 'R31-3：缓存删除必须按 !taskById.has / !reportById.has 守卫逐个清理（不得无条件删除 live key/proxy）');

  const accept = methodSlice(p, 'private accept(source: DesktopTimelineSource): void {', ['\n  private ']);
  need(accept.includes('this.pruneTimelineCaches();'),
    'R31-3：accept() 重建 taskById/reportById 后需调用 pruneTimelineCaches()（旧只增不删）');
  const rebuildIdx = accept.indexOf('this.taskById.clear();');
  const pruneIdx = accept.indexOf('this.pruneTimelineCaches();');
  const fpIdx = accept.indexOf('const nextDetailFingerprint = this.detailContentFingerprint();');
  const syncTsIdx = accept.indexOf('this.syncTaskList();');
  need(rebuildIdx >= 0 && pruneIdx > rebuildIdx && pruneIdx < fpIdx && syncTsIdx > pruneIdx,
    'R31-3：pruneTimelineCaches() 必须在 taskById/reportById 重建之后、详情指纹与列表同步之前调用');
  need(!new RegExp(`this\\.(${CACHE_MAPS.join('|')})\\.clear\\(\\)`).test(accept),
    'R31-3：accept() 不得整体 clear() 行 key/实时报告视图缓存（进度 tick 清掉 live 代理/key 导致行/详情重建、焦点丢失）');

  const baseline = methodSlice(p, 'private async readBaseline(', ['\n  private publishTaskRoot']);
  const emptyClearIdx = baseline.indexOf('this.taskById.clear();');
  const baselinePruneIdx = baseline.indexOf('this.pruneTimelineCaches();');
  const baselineSyncIdx = baseline.indexOf('this.syncTaskList();');
  need(baseline.length > 0 && emptyClearIdx >= 0 && baselinePruneIdx > emptyClearIdx && baselinePruneIdx < baselineSyncIdx,
    'R31-3：readBaseline 空视图 reset 清空索引后需调用 pruneTimelineCaches() 清理旧 key/proxy（旧旧条目残留）');

  // ---------- B. 进度 tick 不清 live 代理/key ----------
  const syncTask = methodSlice(p, 'private syncTaskList(): void {', ['\n  /** 子报告行稳定 key']);
  const sigIdx = syncTask.indexOf('if (this.taskListSignature === signature) { return; }');
  const priorKeyIdx = syncTask.indexOf('this.taskRowKeys.get(rowId)');
  const prefillLoopIdx = syncTask.indexOf('for (let index = 0; index < rows.length; index++) {');
  const prefillIdx = syncTask.indexOf('this.taskKeyCache.set(rows[index], keys[index]);');
  const resetIdx = syncTask.indexOf('this.taskListSource.reset(rows, keys);');
  need(sigIdx >= 0 && sigIdx < priorKeyIdx,
    'R31-3/R27-2：syncTaskList 需在结构签名未变时直接 return（进度 tick 不重建数据源/不换 key）');
  need(!syncTask.includes('pruneTimelineCaches'),
    'R31-3：syncTaskList 不得在进度 tick 路径清理缓存（只允许在视图索引重建后清理）');

  const syncReport = methodSlice(p, 'private syncReportList(): void {', ['\n  private liveReportRecord']);
  need(syncReport.includes('if (this.reportListSignature === signature) { return; }'),
    'R31-3/R27-2：syncReportList 需在结构签名未变时直接 return（进度 tick 不重建子报告列表/不换 key）');
  need(syncReport.includes('this.reportRowKeys.set(id, this.reportRowKey(id))') &&
    syncReport.includes('this.reportRowKeyStructures.set(id, structure)'),
    'R31-3/R27-2：子报告列表结构变化 reset 时需复用结构未变行的旧 key');
  need(syncReport.includes('this.reportListSource.reset(ids, ids.map((id: string): string => this.reportRowKey(id)));'),
    'R31-3/R27-2：子报告 lazy 数据源 reset 契约保留');
  need(!syncReport.includes('.clear('),
    'R31-3：syncReportList 不得整体 clear() 行 key/实时报告视图缓存（进度 tick 清掉 live 代理/key）');

  const reportRowKey = methodSlice(p, 'private reportRowKey(id: string): string {', ['\n  }']);
  need(reportRowKey.includes('this.reportRowKeys.get(id)') &&
    reportRowKey.includes('this.reportRowKeyStructures.get(id) === this.reportRowStructureKey(report)'),
    'R31-3/R27-2：reportRowKey 需对结构未变行复用旧 key（清理不得清掉 live key）');
  const reportMethod = methodSlice(p, 'private report(id: string): DesktopTimelineReport | undefined {', ['\n  private task(']);
  need(reportMethod.includes('this.reportViews.get(id)') && reportMethod.includes('new TimelineReportLive(') &&
    reportMethod.includes('this.reportViews.set(id, view)'),
    'R31-3/R27-2：report() 需复用 reportViews 缓存的 live 代理（旧进度 tick 清掉 live 代理导致重建）');

  // ---------- C. R29-3 reset 前预填 taskKeyCache ----------
  need(syncTask.includes('if (priorKey !== undefined && this.taskRowKeyStructures.get(rowId) === structure) {'),
    'R31-3/R27-2：任务行结构未变时需复用旧 key（清理不得破坏结构校验）');
  need(sigIdx >= 0 && prefillLoopIdx > priorKeyIdx && prefillIdx > prefillLoopIdx && resetIdx > prefillIdx,
    'R31-3/R29-3：syncTaskList 必须在 taskListSource.reset(rows, keys) 之前为每个新 proxy 预填 taskKeyCache=最终 keys[index]（旧 keyGenerator 与 keys 不一致）');

  // ---------- D. 行为模型（新/旧对照） ----------
  const cleanNew = modelCleanup('dead-only');
  const cleanOld = modelCleanup('none');
  need(cleanNew.taskRowKeys <= cleanNew.liveTasks && cleanNew.reportRowKeys <= cleanNew.liveReports &&
    cleanNew.reportViews <= cleanNew.liveReports &&
    cleanNew.maxTaskRowKeys <= cleanNew.liveTasks && cleanNew.maxReportRowKeys <= cleanNew.liveReports &&
    cleanNew.maxReportViews <= cleanNew.liveReports,
    'R31-3 model：按当前视图清理后缓存条目应始终有界（<= 当前视图任务/报告数）');
  need(cleanOld.maxTaskRowKeys > cleanOld.liveTasks && cleanOld.maxReportRowKeys > cleanOld.liveReports &&
    cleanOld.maxReportViews > cleanOld.liveReports,
    'R31-3 model：旧只增不删对照应随历史增删膨胀（门禁模型错误）');

  const tickNew = modelTickProxy(true);
  const tickOld = modelTickProxy(false);
  need(tickNew.proxyKept && tickNew.keyKept,
    'R31-3 model：进度 tick 按当前视图清理必须保留 live 代理与行 key（不得重建）');
  need(!tickOld.proxyKept && !tickOld.keyKept,
    'R31-3 model：旧进度 tick 清空对照应丢失 live 代理与行 key（门禁模型错误）');

  const keyNew = modelKeyConsistency(true, true);
  const keyOld = modelKeyConsistency(false, true);
  need(!keyNew.mismatch && keyNew.firstKeyKept && !keyNew.generatorKeys.some((key, index) => key !== keyNew.keys[index]),
    'R31-3/R29-3 model：清理只删已不存在 id，未变结构行沿用 priorKey 且 keyGenerator 与 keys 逐项一致');
  need(keyOld.mismatch && keyOld.generatorKeys[0] !== keyOld.keys[0],
    'R31-3 model：旧不预填 taskKeyCache 对照应 keyGenerator 与 keys 不一致（门禁模型错误）');

  const focusNew = modelFocus(false);
  const focusOld = modelFocus(true);
  need(focusNew.keyKept && !focusNew.focusLost,
    'R31-3 model：结构变更 reset 时只删已不存在 id，聚焦行 key 保持、焦点不丢');
  need(focusOld.focusLost && !focusOld.keyKept,
    'R31-3 model：旧 reset 清空全部 key 对照应换 key/焦点丢失（门禁模型错误）');

  return problems;
}

function replaceOnce(src, from, to) {
  const at = src.indexOf(from);
  if (at < 0) { throw new Error('mutation target missing: ' + from.slice(0, 70)); }
  return src.slice(0, at) + to + src.slice(at + from.length);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const abs = join(ROOT, PANE);
  if (!existsSync(abs)) {
    console.error(`✗ 缺少受检文件：${PANE}`);
    process.exit(1);
  }
  const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  const problems = judge(text);
  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    console.error(`✗ timeline-map-cleanup-r31 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS R31-3 Timeline 派生缓存按当前视图清理：taskRowKeys/taskRowKeyStructures/reportRowKeys/reportRowKeyStructures/reportViews 仅删已不存在 id；进度 tick 保留 live 代理/key；R27-2 稳定 key/live 与 R29-3 预填一致；报告详情/折叠/焦点保持');

  if (process.argv.includes('--self-test')) {
    const acceptPruneBlock = '    // R31-3（R30-2 审计 #9）：按当前视图重建后的 taskById / reportById 清理已不存在 id 的缓存条目。\n    this.pruneTimelineCaches();\n';
    const baselinePruneBlock = '      // R31-3：空视图 reset 同样清掉已不存在的行 key / live 报告视图缓存。\n      this.pruneTimelineCaches();\n';
    const prefillBlock = '    for (let index = 0; index < rows.length; index++) {\n      this.taskKeyCache.set(rows[index], keys[index]);\n    }\n';
    const mutations = [
      ['旧只增不删：accept 重建索引后不调用 pruneTimelineCaches()', (t) => replaceOnce(t, acceptPruneBlock, ''),
        /只增不删|pruneTimelineCaches/],
      ['旧只增不删：readBaseline 空视图 reset 不清理旧 key/proxy', (t) => replaceOnce(t, baselinePruneBlock, ''),
        /readBaseline|空视图|pruneTimelineCaches/],
      ['旧只增不删：prune 缺少 reportViews 清理（live 代理泄漏）', (t) => replaceOnce(t,
        '    for (const id of this.reportViews.keys()) {\n      if (!this.reportById.has(id)) { this.reportViews.delete(id); }\n    }\n', ''),
        /reportViews/],
      ['旧只增不删：prune 缺少 taskRowKeyStructures 清理', (t) => t.replaceAll('this.taskRowKeyStructures.delete(rowId);', ''),
        /taskRowKeyStructures/],
      ['旧进度 tick 清 proxy：accept 无条件 reportViews.clear()', (t) => replaceOnce(t, acceptPruneBlock,
        acceptPruneBlock + '    this.reportViews.clear();\n'),
        /clear\(\)|live 代理|焦点/],
      ['旧进度 tick 清 key：prune 整体 taskRowKeys.clear()', (t) => replaceOnce(t,
        '  private pruneTimelineCaches(): void {\n', '  private pruneTimelineCaches(): void {\n    this.taskRowKeys.clear();\n'),
        /clear\(\)|整体|live 代理/],
      ['旧无条件删除：prune 删除不再按 taskById/reportById 守卫', (t) => replaceOnce(t,
        '      if (!this.taskById.has(rowId)) {\n        this.taskRowKeys.delete(rowId);',
        '      if (rowId.length >= 0) {\n        this.taskRowKeys.delete(rowId);'),
        /守卫|无条件/],
      ['旧 key 不一致：reset 前不预填 taskKeyCache（R29-3 回归）', (t) => replaceOnce(t, prefillBlock, ''),
        /预填|keyGenerator|keys/],
      ['旧焦点破坏：进度 tick 重建数据源（移除结构签名 gating）', (t) => replaceOnce(t,
        '    if (this.taskListSignature === signature) { return; }', '    if (false) { return; }'),
        /进度 tick|结构签名|重建/],
      ['旧焦点破坏：accept 清空 taskRowKeys/reportRowKeys', (t) => replaceOnce(t, acceptPruneBlock,
        acceptPruneBlock + '    this.taskRowKeys.clear();\n    this.reportRowKeys.clear();\n'),
        /clear\(\)|焦点/],
      ['旧 proxy 重建：report() 不复用 reportViews 缓存', (t) => replaceOnce(t,
        '    let view = this.reportViews.get(id);', '    let view: DesktopTimelineReport | undefined = undefined;'),
        /live 代理|reportViews/],
      ['旧清理时机错误：prune 移到详情指纹之后', (t) => replaceOnce(t,
        '    // R31-3（R30-2 审计 #9）：按当前视图重建后的 taskById / reportById 清理已不存在 id 的缓存条目。\n    this.pruneTimelineCaches();\n    // R23-6：只在当前打开的详情可见内容（正文/讨论）实际变化时递增重建键，无关子树推送不重建详情 ListItem。\n    const nextDetailFingerprint = this.detailContentFingerprint();',
        '    // R23-6：只在当前打开的详情可见内容（正文/讨论）实际变化时递增重建键，无关子树推送不重建详情 ListItem。\n    const nextDetailFingerprint = this.detailContentFingerprint();\n    this.pruneTimelineCaches();'),
        /重建之后|详情指纹|列表同步之前/],
    ];
    let missed = 0;
    for (const [label, mutate, expect] of mutations) {
      let next = text;
      try {
        next = mutate(text);
      } catch (error) {
        console.error(`✗ 自检：变异锚点未命中（${label}：${error.message}）`);
        missed += 1;
        continue;
      }
      if (next === text) {
        console.error(`✗ 自检：变异未改变源码（${label}）`);
        missed += 1;
        continue;
      }
      const found = judge(next).some((problem) => expect.test(problem));
      if (!found) {
        console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红（旧只增不删、旧进度 tick 清 proxy/key、旧 key 不一致、旧焦点破坏、旧清理时机错误）。`);
  }
}