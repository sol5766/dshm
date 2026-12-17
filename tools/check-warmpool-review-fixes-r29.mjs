#!/usr/bin/env node
/**
 * R29-3 门禁：修复 R29 只读复核 P1/P2 —
 *   P1 未访问插件分区的预热 C 在停放关闭阶段保持同一实例（不被 suspend 销毁），
 *      复挂时若 C 已非原实例则清 sharedDomainRegistryLive 并重新 arm 12s 域预检兜底；
 *   P2 Timeline syncTaskList 结构变更 reset 时为每个新 proxy 预填最终 keys[index]，
 *      使 LazyForEach keyGenerator 与数据源 keys 逐项一致（进度 tick → 结构变更循环）；
 *   P2 暖池复用失败回退新建整页时重新 beginSettingsSharedProbeWindow（清 present/fallback/reported
 *      并 arm 2s 缺席兜底），且仅暖实例实际复挂成功后才标记 reported。
 *
 * 覆盖：源码锚点 + 3 组最小状态机模型（旧/新对照）。
 * `--self-test` 注入旧未访问 suspend / 旧残留 live / 旧 key 不一致 / 旧 catch 未复位 / 旧提前 reported 等变异，全部必须判红。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PANE = 'entry/src/main/ets/view/SettingsPane.ets';
const WORKSPACE = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
const TIMELINE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function methodSlice(text, start, endNeedle) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  if (endNeedle !== undefined) {
    const end = text.indexOf(endNeedle, at + start.length);
    if (end < 0) { return ''; }
    return text.slice(at, end);
  }
  const close = text.indexOf('\n  }', at + start.length);
  if (close < 0) { return ''; }
  return text.slice(at, close + 4);
}

/** 模型 A：未访问预热 C → 报告 → 关闭停放（visibility false）→ 45s 内复用重开。 */
function modelWarmpoolUnvisited(modern) {
  const s = {
    cMounts: 0, cAttach: 0, cAlive: false, mounted: false, suspended: false, visited: false,
    parked: false, reported: false, live: false, instanceSerial: 0, registrySerial: -1,
    fallbackArmed: false
  };
  const mountC = () => {
    // SettingsPane.pluginOriginalSection 在 !pluginPrewarmSuspended && pluginCompatible 时挂载 C；
    // R29-3 P1：每次（重新）挂载递增实例代次（schedulePluginSurfacePrewarm / notePluginSectionSelected）。
    if (s.mounted && !s.suspended) { return; }
    s.mounted = true;
    s.suspended = false;
    s.instanceSerial += 1;
    s.cMounts += 1;
    s.cAttach += 1;
    s.cAlive = true;
  };
  const prewarm = () => { mountC(); };
  const report = () => {
    s.reported = true;
    s.live = true;
    s.registrySerial = s.instanceSerial;
  };
  const closeParking = () => { s.parked = true; };
  const visibilityFalse = () => {
    // suspendUnusedPrewarmSurface：R29-3 P1 在停放信号存在时早退，不撤销未访问的 C
    if (modern && s.parked) { return; }
    if (s.mounted && !s.visited && !s.suspended) {
      s.suspended = true;
      s.cAlive = false;
    }
  };
  const reconcile = () => {
    if (!modern) { return; }
    if (!s.live) { return; }
    if (s.registrySerial === s.instanceSerial) { return; }
    s.live = false;
    s.registrySerial = -1;
    s.fallbackArmed = true; // 在场时 syncSharedSettingsProbePresence → scheduleSharedDomainFallback(12s)
  };
  const reopenReuse = () => {
    s.parked = false;
    // 复挂同一 ComponentContent：builder 依据 pluginPrewarmSuspended 决定是否重建 C
    if (!s.mounted || s.suspended) { mountC(); }
    reconcile();
  };

  prewarm();
  report();
  closeParking();
  visibilityFalse();
  reopenReuse();
  return {
    cMounts: s.cMounts, cAttach: s.cAttach, cAlive: s.cAlive, suspended: s.suspended,
    live: s.live, fallbackArmed: s.fallbackArmed,
    instanceSerial: s.instanceSerial, registrySerial: s.registrySerial
  };
}

/** 模型 A2：C 在停放前已被撤销（非原实例），复用重开必须清 live 并重新 arm 兜底。 */
function modelWarmpoolStaleInstance(modern) {
  const s = {
    cMounts: 0, cAttach: 0, mounted: true, suspended: true, instanceSerial: 1,
    live: true, registrySerial: 1, fallbackArmed: false
  };
  const mountC = () => {
    if (s.mounted && !s.suspended) { return; }
    s.mounted = true;
    s.suspended = false;
    s.instanceSerial += 1;
    s.cMounts += 1;
    s.cAttach += 1;
  };
  const reopenReuse = () => {
    mountC();
    if (modern && s.live && s.registrySerial !== s.instanceSerial) {
      s.live = false;
      s.fallbackArmed = true;
    }
  };
  reopenReuse();
  return { cMounts: s.cMounts, live: s.live, fallbackArmed: s.fallbackArmed };
}

/** 模型 B：进度 tick（不 reset）→ 结构变更（reset）循环下的 keyGenerator vs 数据源 keys。 */
function modelTimelineKeyCycle(modern) {
  const keyOf = (treeId, task) => treeId + ':' + task.id + ':' + task.status + ':' + task.progress + ':' +
    task.title + ':' + task.note + ':' + task.priority + ':' + task.depth + ':' + task.children;
  const structureOf = (task) => [task.id, task.title, task.note, task.priority, task.depth, task.children].join('\u0001');
  let source = { rows: [], keys: [] };
  const cache = new WeakMap();
  const rowKeys = new Map();
  const rowStructures = new Map();
  let signature = null;
  let priorKey = null;
  let mismatch = false;

  const sync = (visible) => {
    const sig = 'tree-1\u0002' + visible.map(structureOf).join('\u0002');
    if (signature === sig) { return; } // 进度 tick：不 reset、不换 key
    signature = sig;
    const rows = visible.map((raw) => {
      const proxy = {
        id: raw.id, title: raw.title, note: raw.note, priority: raw.priority, depth: raw.depth,
        children: raw.children, status: raw.status, progress: raw.progress
      };
      return proxy;
    });
    const keys = [];
    for (let index = 0; index < visible.length; index++) {
      const raw = visible[index];
      const rowId = 'tree-1\u0000' + raw.id;
      const structure = structureOf(raw);
      if (rowKeys.has(rowId) && rowStructures.get(rowId) === structure) {
        keys.push(rowKeys.get(rowId));
      } else {
        const proxy = rows[index];
        let key = cache.get(proxy);
        if (key === undefined) {
          key = keyOf('tree-1', proxy);
          cache.set(proxy, key);
        }
        rowKeys.set(rowId, key);
        rowStructures.set(rowId, structure);
        keys.push(key);
      }
    }
    if (modern) {
      // R29-3 P2：为每个新 proxy 预填最终 keys[index]
      for (let index = 0; index < rows.length; index++) { cache.set(rows[index], keys[index]); }
    }
    source = { rows, keys };
  };
  const keyGenerator = (row) => {
    const cached = cache.get(row);
    if (cached !== undefined) { return cached; }
    const key = keyOf('tree-1', row);
    cache.set(row, key);
    return key;
  };

  const taskA = { id: 'a', title: 'T1', note: '', priority: 1, depth: 0, children: 0, status: 'running', progress: 10 };
  sync([taskA]);
  priorKey = source.keys[0];
  // 多个进度 tick（含状态切换）：结构签名未变 → sync 早退，数据源仍持旧 proxy / 旧 key
  sync([{ ...taskA, status: 'done', progress: 55 }]);
  sync([{ ...taskA, status: 'done', progress: 82 }]);
  // 结构变更：新增任务 B 触发 reset；任务 A 结构未变沿用 priorKey，但新 proxy 携带 progress=82/status=done
  const taskB = { id: 'b', title: 'T2', note: '', priority: 1, depth: 0, children: 0, status: 'queued', progress: 0 };
  sync([{ ...taskA, status: 'done', progress: 82 }, taskB]);
  for (let index = 0; index < source.rows.length; index++) {
    if (keyGenerator(source.rows[index]) !== source.keys[index]) { mismatch = true; }
  }
  return { mismatch, priorKey, generatorKey0: keyGenerator(source.rows[0]), sourceKey0: source.keys[0] };
}

/** 模型 C：复用 take 恢复在场 → openBindSheet 抛错回退新建整页（新 C 不上报）→ A 是否接管。 */
function modelReuseFailurePresence(modern) {
  const s = { present: false, fallback: false, reported: false, fallbackTimer: -1 };
  const arm = (delay) => { s.fallbackTimer = delay; };
  const beginWindow = () => {
    s.fallbackTimer = -1;
    s.present = false;
    s.fallback = false;
    s.reported = false;
    arm(2000);
  };
  const acceptActive = () => {
    s.present = true;
    s.fallback = false;
    s.fallbackTimer = -1;
    if (!s.reported) { arm(8000); }
  };
  const noteReported = () => {
    s.reported = true;
    s.fallbackTimer = -1;
  };
  const covered = () => s.present || !s.fallback; // settingsOpen && compatible && ready

  beginWindow();
  acceptActive();
  if (!modern) { noteReported(); } // 旧：take 内提前标记 reported（并清掉 2s/8s 定时器）
  // content.update / openBindSheet 抛错
  if (modern) {
    beginWindow();
  } else {
    s.reported = false;
  }
  // 新建整页的 C 未及时上报 / 未挂载：等原 2s 窗口到点
  const timer = s.fallbackTimer;
  if (timer === 2000) {
    s.fallbackTimer = -1;
    if (!s.present) { s.fallback = true; }
  }
  return { covered: covered(), fallback: s.fallback, timerAtCatch: timer, reported: s.reported };

  // note: 旧实现 catch 后 fallbackTimer=-1 / present=true / fallback=false ⇒ covered 恒 true，
  // 目录自举面 A 永不接管；新实现 catch 重开窗口 ⇒ 2s 到点 fallback=true ⇒ covered=false ⇒ A 接管。
}

function verify(sources) {
  const errors = [];
  const need = (cond, message) => { if (!cond) { errors.push(message); } };
  const pane = sources[PANE];
  const ws = sources[WORKSPACE];
  const timeline = sources[TIMELINE];

  // ---------- P1 SettingsPane：停放期间不撤销 C + 实例代次失效 ----------
  need(pane.includes('SETTINGS_SURFACE_POOL_PARKED_KEY') &&
    pane.includes("from '../desktop/DesktopSettingsSurfacePool'"),
    'P1: SettingsPane 未接入实时停放信号键');
  const parkingNow = methodSlice(pane, 'private settingsSurfacePoolParkingNow(): boolean {');
  need(parkingNow.length > 0 &&
    parkingNow.includes('AppStorage.get<string>(SETTINGS_SURFACE_POOL_PARKED_KEY)') &&
    parkingNow.includes('settingsSurfacePoolParkedForOwner(signal, this.settingsPoolOwner())'),
    'P1: settingsSurfacePoolParkingNow 需实时读取 AppStorage 停放信号（@Watch 未送达也生效）');

  const suspend = methodSlice(pane, 'private suspendUnusedPrewarmSurface(): void {');
  const suspendGuard = 'if (this.settingsSurfacePoolParkingNow()) { return; }';
  need(suspend.length > 0 && suspend.includes(suspendGuard),
    'P1: 未访问预热的 C 在保活停放（关闭保活）阶段不得被 suspendUnusedPrewarmSurface 撤销');
  const guardIdx = suspend.indexOf(suspendGuard);
  const suspendIdx = suspend.indexOf('if (!this.pluginPrewarmSuspended) {');
  need(guardIdx >= 0 && suspendIdx > guardIdx,
    'P1: 停放保护必须位于 suspendUnusedPrewarmSurface 的撤销赋值（pluginPrewarmSuspended = true）之前');
  need(suspend.includes('if (!this.pluginSurfaceMounted) { return; }\n    if (this.pluginSurfaceVisited) { return; }') &&
    suspend.includes('if (!this.pluginPrewarmSuspended) { this.pluginPrewarmSuspended = true; }'),
    'P1/R26 兼容：suspendUnusedPrewarmSurface 需保留 R26 门禁的 visited 早退与单行撤销锚点');

  const scheduler = methodSlice(pane, 'private schedulePluginSurfacePrewarm(): void {', '\n  /** R26-1：取消');
  need(scheduler.includes('this.sharedProbeInstanceSerial++;\n      this.pluginPrewarmSuspended = false;\n      if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }'),
    'P1: 预热挂载新 C 时必须递增 sharedProbeInstanceSerial（并保留 R26/R27 挂载锚点）');
  const noteSelected = methodSlice(pane, 'private notePluginSectionSelected(sectionId: string): void {');
  need(noteSelected.includes('if (this.pluginPrewarmSuspended || !this.pluginSurfaceMounted) { this.sharedProbeInstanceSerial++; }') &&
    noteSelected.indexOf('this.sharedProbeInstanceSerial++;') < noteSelected.indexOf('this.clearPluginPrewarmSuspension();'),
    'P1: 进入插件分区重建 C（撤销中 / 未挂载）时必须递增 sharedProbeInstanceSerial');

  const syncPresence = methodSlice(pane, 'private syncSharedSettingsProbePresence(): void {');
  need(syncPresence.length > 0 && syncPresence.includes('this.reconcileSharedDomainRegistryInstance();') &&
    syncPresence.indexOf('this.reconcileSharedDomainRegistryInstance();') <
    syncPresence.indexOf('const host: string = this.desktopPluginSurfaceUrl;'),
    'P1: syncSharedSettingsProbePresence 需在登记/恢复在场前核对域注册表结论所属 C 实例');

  const reconcile = methodSlice(pane, 'private reconcileSharedDomainRegistryInstance(): void {');
  need(reconcile.length > 0 &&
    reconcile.includes('if (!this.sharedDomainRegistryLive) { return; }') &&
    reconcile.includes('if (this.sharedDomainRegistrySerial === this.sharedProbeInstanceSerial) { return; }') &&
    reconcile.includes('this.sharedDomainRegistryLive = false;') &&
    reconcile.includes('this.sharedDomainRegistrySerial = -1;') &&
    reconcile.includes('this.cancelSharedDomainFallback();'),
    'P1: C 非原实例时必须清 sharedDomainRegistryLive 并取消旧兜底计时（随后在场重新 arm）');

  const acceptReg = methodSlice(pane, 'private acceptSharedDomainRegistry(rows: DesktopNativeDomainRegistrySlot[], available: boolean): void {');
  need(acceptReg.includes('this.sharedDomainRegistryLive = true;\n    this.sharedDomainRegistrySerial = this.sharedProbeInstanceSerial;'),
    'P1: 接受 C 域注册表时必须记录当前 C 实例代次');

  const disposeProbe = methodSlice(pane, 'private disposeSharedSettingsProbe(): void {');
  need(disposeProbe.includes('if (!this.poolParkedNow()) {') &&
    disposeProbe.includes('if (!this.settingsSurfacePoolParkingNow()) {') &&
    disposeProbe.includes('this.sharedDomainRegistryLive = false;'),
    'P1: 关闭销毁复位需同时尊重实时停放信号，避免停放信号尚未送达 @Watch 时误清同一 C 结论');

  need(pane.includes('if (!this.pluginPrewarmSuspended) {') && pane.includes('sharedSettingsProbe: true,') &&
    pane.includes('poolParked: this.poolParkedNow(),'),
    'P1: pluginOriginalSection 仍需保持 C 挂载锚点（!pluginPrewarmSuspended / sharedSettingsProbe / poolParked）');

  // ---------- P2 Workspace：复用失败回退重新开窗 + 仅成功呈现后标记 reported ----------
  const takeBody = methodSlice(ws, 'private takePooledSettingsSurface(ownerEpoch: number)',
    'private confirmPooledSettingsSurfacePresented');
  need(takeBody.length > 0 && takeBody.includes('this.acceptSettingsSharedProbePresence(this.hostUrl, true);'),
    'P2: takePooledSettingsSurface 需恢复共享探针在场');
  need(!takeBody.includes('this.noteSettingsSharedProbeReported();'),
    'P2: takePooledSettingsSurface 不得在 openBindSheet 成功前提前标记 reported');
  const confirm = methodSlice(ws, 'private confirmPooledSettingsSurfacePresented(): void {');
  need(confirm.length > 0 && confirm.includes('this.noteSettingsSharedProbeReported();'),
    'P2: 需提供仅复挂成功后调用的 confirmPooledSettingsSurfacePresented() 标记 reported');

  const open = methodSlice(ws, 'private async openSettings(section: string = \'\'): Promise<void> {',
    'private closeSettings(byUser: boolean = false): void {');
  const takeCallIdx = open.indexOf('this.takePooledSettingsSurface(ownerEpoch)');
  need(takeCallIdx >= 0, 'P2: openSettings 缺少暖池复用调用');
  const reuseAwaitIdx = open.indexOf('await ui.openBindSheet(content, this.settingsSheetOptions(content, size));', takeCallIdx);
  const reuseCatchIdx = open.indexOf('} catch (_) {', reuseAwaitIdx);
  need(reuseAwaitIdx > takeCallIdx && reuseCatchIdx > reuseAwaitIdx, 'P2: openSettings 复用 try/catch 结构缺失');
  const tryTail = open.slice(reuseAwaitIdx, reuseCatchIdx);
  need(tryTail.includes('this.confirmPooledSettingsSurfacePresented();'),
    'P2: 仅在暖实例 openBindSheet 复挂成功后才 confirm/标记 reported');
  const catchBlock = open.slice(reuseCatchIdx, open.indexOf('if (content === undefined) {', reuseCatchIdx));
  need(catchBlock.length > 0 && catchBlock.includes('this.beginSettingsSharedProbeWindow();'),
    'P2: 复用失败 catch 必须重新 beginSettingsSharedProbeWindow()（清 present/fallback/reported + arm 2s）');
  need(!catchBlock.includes('this.settingsSharedProbeReported = false;'),
    'P2: 旧 catch 仅清 reported 的实现不得保留（present/fallback/2s 定时器未复位）');

  // ---------- P2 Timeline：新 proxy 预填 taskKeyCache ----------
  const syncTask = methodSlice(timeline, 'private syncTaskList(): void {', '  /** 子报告行稳定 key');
  const prefill = 'this.taskKeyCache.set(rows[index], keys[index]);';
  need(syncTask.length > 0 && syncTask.includes('for (let index = 0; index < rows.length; index++) {') &&
    syncTask.includes(prefill),
    'P2: syncTaskList reset 前必须为每个新 proxy 预填 taskKeyCache = 最终 keys[index]');
  const prefillIdx = syncTask.indexOf(prefill);
  const resetIdx = syncTask.indexOf('this.taskListSource.reset(rows, keys);');
  need(prefillIdx >= 0 && resetIdx > prefillIdx,
    'P2: taskKeyCache 预填必须位于 taskListSource.reset(rows, keys) 之前');
  need(syncTask.indexOf('this.taskRowKeys.get(rowId)') < prefillIdx,
    'P2: 预填必须基于最终 keys 计算之后执行（覆盖沿用旧 key 与新建 key 的全部行）');

  // ---------- 模型：旧/新对照 ----------
  const warmNew = modelWarmpoolUnvisited(true);
  const warmOld = modelWarmpoolUnvisited(false);
  need(warmNew.cMounts === 1 && warmNew.cAttach === 1 && warmNew.cAlive && !warmNew.suspended &&
    warmNew.live && warmNew.registrySerial === warmNew.instanceSerial && !warmNew.fallbackArmed,
    'P1 model: 未访问预热→停放→复用重开应复用同一 C（mount/attach=1，实例与 live 保持）');
  need(warmOld.cMounts === 2 && warmOld.cAttach === 2 &&
    warmOld.registrySerial !== warmOld.instanceSerial && !warmOld.fallbackArmed,
    'P1 model: 旧行为对照应为新整页 + 残留 live（门禁自身模型错误）');

  const staleNew = modelWarmpoolStaleInstance(true);
  const staleOld = modelWarmpoolStaleInstance(false);
  need(staleNew.cMounts === 1 && !staleNew.live && staleNew.fallbackArmed,
    'P1 model: C 非原实例复挂必须清 live 并重新 arm 12s 兜底');
  need(staleOld.live && !staleOld.fallbackArmed,
    'P1 model: 旧行为对照应为残留 live 且兜底未 arm（门禁自身模型错误）');

  const keyNew = modelTimelineKeyCycle(true);
  const keyOld = modelTimelineKeyCycle(false);
  need(!keyNew.mismatch && keyNew.generatorKey0 === keyNew.sourceKey0 && keyNew.sourceKey0 === keyNew.priorKey,
    'P2 model: 进度 tick→结构变更后 keyGenerator 必须与数据源 keys 逐项一致（未变结构行沿用 priorKey）');
  need(keyOld.mismatch && keyOld.generatorKey0 !== keyOld.sourceKey0,
    'P2 model: 旧行为对照应为 keyGenerator 以新 proxy 现算与 keys 不一致（门禁自身模型错误）');

  const failNew = modelReuseFailurePresence(true);
  const failOld = modelReuseFailurePresence(false);
  need(!failNew.covered && failNew.fallback && failNew.timerAtCatch === 2000 && !failNew.reported,
    'P2 model: 复用失败 catch 重开首开窗口后 2s 应由 A 接管（present=false/fallback=true/covered=false）');
  need(failOld.covered && failOld.timerAtCatch === -1,
    'P2 model: 旧行为对照应为 present 残留且无 2s 定时器，A 永不接管（门禁自身模型错误）');

  return errors;
}

function loadSources() {
  return {
    [PANE]: read(PANE),
    [WORKSPACE]: read(WORKSPACE),
    [TIMELINE]: read(TIMELINE)
  };
}

function replaceOnce(src, from, to) {
  const at = src.indexOf(from);
  if (at < 0) { throw new Error('mutation target missing: ' + from.slice(0, 70)); }
  return src.slice(0, at) + to + src.slice(at + from.length);
}

function selfTest() {
  const real = loadSources();
  const realErrors = verify(real);
  if (realErrors.length > 0) {
    console.error('R29-3 gate failed on current sources:');
    for (const e of realErrors) { console.error('  - ' + e); }
    process.exit(1);
  }
  const mutations = [
    {
      name: '旧未访问 suspend：停放期间仍撤销未访问预热 C',
      run: () => ({ ...real, [PANE]: replaceOnce(real[PANE],
        '    if (this.settingsSurfacePoolParkingNow()) { return; }\n', '') })
    },
    {
      name: '旧未访问 suspend：预热挂载新 C 未递增实例代次',
      run: () => ({ ...real, [PANE]: replaceOnce(real[PANE],
        '      this.sharedProbeInstanceSerial++;\n      this.pluginPrewarmSuspended = false;',
        '      this.pluginPrewarmSuspended = false;') })
    },
    {
      name: '旧残留 live：复挂不再核对 C 实例',
      run: () => ({ ...real, [PANE]: replaceOnce(real[PANE],
        '    // R29-3 P1：复挂 / 恢复服务前先核对域注册表结论是否仍属当前 C 实例。\n    this.reconcileSharedDomainRegistryInstance();\n',
        '') })
    },
    {
      name: '旧残留 live：reconcile 不清 live / 不取消旧计时',
      run: () => ({ ...real, [PANE]: replaceOnce(real[PANE],
        'this.sharedDomainRegistryLive = false;\n    this.sharedDomainRegistrySerial = -1;\n    this.cancelSharedDomainFallback();',
        'this.sharedDomainRegistrySerial = this.sharedProbeInstanceSerial;') })
    },
    {
      name: '旧残留 live：关闭销毁不识别实时停放信号',
      run: () => ({ ...real, [PANE]: replaceOnce(real[PANE],
        '    if (!this.poolParkedNow()) {\n      if (!this.settingsSurfacePoolParkingNow()) {\n        this.sharedDomainRegistryLive = false;\n        this.sharedDomainRegistrySerial = -1;\n        this.sharedDomainRegistryMissing = false;\n      }\n    }',
        '    if (!this.poolParkedNow()) {\n      this.sharedDomainRegistryLive = false;\n      this.sharedDomainRegistryMissing = false;\n    }') })
    },
    {
      name: '旧 key 不一致：reset 前不预填 taskKeyCache',
      run: () => ({ ...real, [TIMELINE]: replaceOnce(real[TIMELINE],
        '    for (let index = 0; index < rows.length; index++) {\n      this.taskKeyCache.set(rows[index], keys[index]);\n    }\n', '') })
    },
    {
      name: '旧 key 不一致：预填放在 reset 之后',
      run: () => ({ ...real, [TIMELINE]: replaceOnce(real[TIMELINE],
        '    for (let index = 0; index < rows.length; index++) {\n      this.taskKeyCache.set(rows[index], keys[index]);\n    }\n    this.taskListSource.reset(rows, keys);',
        '    this.taskListSource.reset(rows, keys);\n    for (let index = 0; index < rows.length; index++) {\n      this.taskKeyCache.set(rows[index], keys[index]);\n    }') })
    },
    {
      name: '旧 catch 未复位：仅清 reported，不重开首开窗口',
      run: () => ({ ...real, [WORKSPACE]: replaceOnce(real[WORKSPACE],
        '          // R29-3 P2：复用预先恢复的在场标记一并撤销，并重新打开共享探针首开窗口\n          // （清 present / fallback / reported 并按第三方重新 arm 2s 缺席兜底），\n          // 新建整页的 C 未及时上报时目录自举面 A 仍能接管。\n          this.beginSettingsSharedProbeWindow();',
        '          this.settingsSharedProbeReported = false;') })
    },
    {
      name: '旧提前 reported：take 内 openBindSheet 成功前即标记 reported',
      run: () => ({ ...real, [WORKSPACE]: replaceOnce(real[WORKSPACE],
        '    this.acceptSettingsSharedProbePresence(this.hostUrl, true);\n    return content;',
        '    this.acceptSettingsSharedProbePresence(this.hostUrl, true);\n    this.noteSettingsSharedProbeReported();\n    return content;') })
    },
    {
      name: '旧复挂未成功即确认：openBindSheet 后不调用 confirm',
      run: () => ({ ...real, [WORKSPACE]: replaceOnce(real[WORKSPACE],
        '          // R29-3 P2：暖实例真正复挂呈现后才恢复「C 已回报」标记。\n          this.confirmPooledSettingsSurfacePresented();\n', '') })
    }
  ];
  let allRed = true;
  for (const m of mutations) {
    let errs = [];
    try {
      errs = verify(m.run());
    } catch (e) {
      errs = ['mutation error: ' + e.message];
    }
    if (errs.length === 0) {
      allRed = false;
      console.error('  [FAIL] mutation stayed green: ' + m.name);
    } else {
      console.log('  [red ok] ' + m.name + ' -> ' + errs[0]);
    }
  }
  if (!allRed) {
    console.error('self-test failed: at least one mutation was not rejected');
    process.exit(1);
  }
  console.log('self-test passed: current sources green, ' + mutations.length + ' mutations all red');
}

function main() {
  if (process.argv.includes('--self-test')) {
    selfTest();
    return;
  }
  const errors = verify(loadSources());
  if (errors.length > 0) {
    console.error('R29-3 warmpool review fixes gate failed:');
    for (const e of errors) { console.error('  - ' + e); }
    process.exit(1);
  }
  const warmNew = modelWarmpoolUnvisited(true);
  const keyNew = modelTimelineKeyCycle(true);
  const failNew = modelReuseFailurePresence(true);
  console.log('PASS R29-3 warmpool review fixes：未访问预热 C 停放保活同一实例（旧挂载 2→新 1）' +
    ' + 非原实例清 live/重 arm 兜底 + Timeline reset 预填 key（tick→结构变更 keyGenerator==keys）' +
    ' + 复用失败 catch 重开首开窗口（2s 后 A 可接管）。');
  console.log('  模型：未访问停放复挂 C mount=' + warmNew.cMounts + ' attach=' + warmNew.cAttach +
    ' live=' + warmNew.live + '；tick→结构变更 key 一致=' + !keyNew.mismatch +
    '（key=' + keyNew.generatorKey0 + '）；复用失败 fallback=' + failNew.fallback + ' covered=' + failNew.covered + '。');
}

main();