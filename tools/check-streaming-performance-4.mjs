#!/usr/bin/env node
/**
 * 门禁：第八轮任务 3 —— 完整快照窄状态、tail-follow 节流/取消安全、transcript 增量/cell 缓存（R8 性能深化）。
 *
 * 全部钉行为等价：
 *   · DesktopConversation：流式高频字段（partial / liveAttempt / liveAssistantCommit / preparingTool）与结构字段分离；
 *     desktopConversationStructureChanged 覆盖快照除 live 字段外的全部字段（仅 live 字段变化必须判未变）。
 *   · DesktopWorkspace：结构未变时只更新窄 @State chatLive（同值不写），不重写 @State chat、不重跑结构副作用；
 *     workbenchSeedOwns 读取窄通道的流式段；面板同时收到 snapshot 与 live。
 *   · DesktopConversationPane：窄 @Prop @Watch('onLiveSnapshotChanged') live 合并到 live 读取路径（回退快照），
 *     onLiveSnapshotChanged 等价刷新 live 块/partial/preparing/attempt 切换/消息揭示/尾部跟随且不重复播报 notice；
 *     结构快照回调在 refreshTranscript 后兑现窄通道暂存的 reasoning 保留请求。
 *   · tail-follow：16ms tick 合并调度；两次实际 scrollEdge 至少间隔 TAIL_FOLLOW_MIN_INTERVAL_MS；
 *     挂起期间新内容不丢最后一段；暂停/换会话/导航取消安全，恢复立即执行。
 *   · DesktopTranscriptPresentation：稳定前缀 item / turn / disclosure 复用同一 row 对象与 disclosure 对象；
 *     任意输入（flags / disclosure / policy / override）变化不得复用陈旧行；process.steps 开放判定按 item+process 缓存。
 *   · DesktopConversationPane.refreshTranscript：同会话同前缀同 row 对象复用 cell（键字符串不重拼），换会话/前缀/行即失效。
 *   · DesktopTranscriptListSource.replace：引用相同的 cell 前缀短路且不改变 ADD/DELETE/CHANGE/RELOAD 语义。
 *
 * 用法：
 *   node tools/check-streaming-performance-4.mjs
 *   node tools/check-streaming-performance-4.mjs --self-test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const FILES = {
  conversation: 'entry/src/main/ets/desktop/DesktopConversation.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  presentation: 'entry/src/main/ets/desktop/DesktopTranscriptPresentation.ets',
  list: 'entry/src/main/ets/desktop/DesktopTranscriptListSource.ets'
};

const LIVE_KEYS = ['partial', 'liveAttempt', 'liveAssistantCommit', 'preparingTool'];

function readText(file) {
  return readFileSync(new URL('../' + FILES[file], import.meta.url), 'utf8').replaceAll('\r', '');
}

function braceBlock(text, prefix) {
  const start = text.indexOf(prefix);
  if (start < 0) { return ''; }
  let i = text.indexOf('{', start);
  if (i < 0) { return ''; }
  let depth = 0;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') { i++; }
        i++;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') { i++; }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) { break; }
      i = end + 1;
      continue;
    }
    if (ch === '{') { depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return '';
}

function sliceMethod(text, prefix) {
  const start = text.indexOf(prefix);
  assert.ok(start >= 0, '找不到方法：' + prefix);
  const block = braceBlock(text.slice(start), prefix);
  assert.ok(block.length > 0, '方法未闭合：' + prefix);
  return block.replace(/^\s*private /, '');
}

function compileClass(methods, context = {}) {
  const source = stripTypeScriptTypes('class Probe {\n' + methods.join('\n') + '\n}\nProbe');
  return runInNewContext(source, context);
}

/* ── #1 完整快照窄状态拆分 ──────────────────────────────────────── */

function snapshotFixture() {
  const fnA = () => Promise.resolve(true);
  const fnB = () => [];
  return {
    coldPaint: false, sessionId: 's1', workingDirectory: '/w', todos: [], contextPressure: undefined,
    contextBreakdown: undefined, hostHome: '/h', transcript: [], turnOutline: [], chatUsage: {}, compactUsage: false,
    stopSequenceMs: 0, transcriptPolicy: {}, transcriptTurns: [], submissionEchoes: [], inboxSteering: undefined,
    promptSending: false, loadTurnHistory: fnA, readTrajectory: fnB, readApprovalCommand: undefined,
    readQuestionHistory: undefined, trajectoryRevision: 1, trajectoryHasEarlier: false, wasPartialHistory: false,
    historyPaging: false, historyError: '', historyRepair: undefined, retryHistoryRepair: undefined,
    partial: '', liveAttempt: undefined, liveAssistantCommit: undefined, preparingTool: '', loading: false,
    hasEarlier: false, running: false, runningPaused: false, runningHolding: false, runningStartedAt: undefined,
    continuationSequence: -1, historyLoaded: true, timeline: undefined, timelineTree: undefined,
    timelineLinkLost: false, timelineCommandOpen: 0, receivedTurn: 0, waitingForInput: false, models: [],
    modelsLoading: false, modelCatalog: undefined, modelError: '', permissions: [], permission: 'ask',
    permissionCatalogVersion: 0, permissionCatalogLoading: false, permissionCatalogError: '',
    loadPermissionCatalog: undefined, planMode: undefined, goal: undefined, selection: undefined, error: '',
    commands: undefined, commandLoading: false, commandError: '', skills: undefined, skillsLoading: false,
    skillError: false, feedbackRows: [], feedbackLoadFailed: undefined, actionCards: new Map(), team: undefined,
    teamModelReady: false, teamModelUsed: false, queue: [], busyEnterSteers: false, subagent: undefined,
    subagents: []
  };
}

function changedValue(key, value) {
  if (typeof value === 'boolean') { return !value; }
  if (typeof value === 'number') { return value + 1; }
  if (typeof value === 'string') { return value + 'x'; }
  if (typeof value === 'function') { return () => Promise.resolve(false); }
  if (value instanceof Map) { return new Map([[1, {}]]); }
  if (Array.isArray(value)) { return [{}]; }
  if (value === undefined) { return { changed: true }; }
  return { changed: true };
}

function loadConversationSplit(conversation) {
  const start = conversation.indexOf('export interface DesktopConversationLiveSnapshot');
  const end = conversation.indexOf('interface DraftRequest {');
  assert.ok(start >= 0 && end > start, '找不到窄状态接口 / 结构比较函数区段');
  const block = conversation.slice(start, end).replace(/^export /gm, '');
  const code = stripTypeScriptTypes(block +
    '\n;({ desktopConversationLiveSnapshot, sameDesktopConversationLiveSnapshot, desktopConversationStructureChanged })');
  return runInNewContext(code, {});
}

function checkStateSplit(conversation, pane, workspace) {
  assert.ok(conversation.includes('export interface DesktopConversationLiveSnapshot {'), '缺少流式窄状态接口');
  assert.ok(conversation.includes('export function desktopConversationLiveSnapshot('), '缺少窄状态提取函数');
  assert.ok(conversation.includes('export function sameDesktopConversationLiveSnapshot('), '缺少窄状态同值比较');
  assert.ok(conversation.includes('export function desktopConversationStructureChanged('), '缺少结构变化分类函数');
  const mod = loadConversationSplit(conversation);
  const base = snapshotFixture();
  const attempt = { attemptId: 'a1', blocks: [] };
  const commit = { attemptId: 'a1', sequence: 9 };
  const withLive = { ...base, partial: 'abc', liveAttempt: attempt, liveAssistantCommit: commit, preparingTool: 'skill' };
  const live = mod.desktopConversationLiveSnapshot(withLive);
  assert.deepEqual(Object.keys(live).sort(), [...LIVE_KEYS, 'sessionId'].sort(), '窄状态只能携带 live 字段与 sessionId');
  assert.equal(live.partial, 'abc');
  assert.equal(live.liveAttempt, attempt);
  assert.equal(live.liveAssistantCommit, commit);
  assert.equal(live.preparingTool, 'skill');
  assert.equal(mod.sameDesktopConversationLiveSnapshot(undefined, undefined), true);
  assert.equal(mod.sameDesktopConversationLiveSnapshot(undefined, live), false);
  assert.equal(mod.sameDesktopConversationLiveSnapshot(live, { ...live }), true);
  assert.equal(mod.sameDesktopConversationLiveSnapshot(live, { ...live, partial: 'abcd' }), false);
  assert.equal(mod.sameDesktopConversationLiveSnapshot(live, { ...live, liveAttempt: { attemptId: 'a2', blocks: [] } }), false);
  assert.equal(mod.sameDesktopConversationLiveSnapshot(live, { ...live, preparingTool: '' }), false);
  assert.equal(mod.sameDesktopConversationLiveSnapshot(live, { ...live, liveAssistantCommit: undefined }), false);
  assert.equal(mod.sameDesktopConversationLiveSnapshot(live, { ...live, sessionId: 'other' }), false);

  assert.equal(mod.desktopConversationStructureChanged(undefined, base), true, '无基线必须视为结构变化');
  assert.equal(mod.desktopConversationStructureChanged(base, { ...base }), false, '同引用快照不得视为结构变化');
  for (const key of LIVE_KEYS) {
    const next = { ...base, [key]: changedValue(key, base[key]) };
    if (key === 'partial') { next.partial = 'streamed text'; }
    if (key === 'liveAttempt') { next.liveAttempt = { attemptId: 'live', blocks: [] }; }
    if (key === 'liveAssistantCommit') { next.liveAssistantCommit = { attemptId: 'live', sequence: 1 }; }
    if (key === 'preparingTool') { next.preparingTool = 'tool'; }
    assert.equal(mod.desktopConversationStructureChanged(base, next), false, '仅 ' + key + ' 变化的流式 tick 必须判结构未变');
  }
  for (const key of Object.keys(base)) {
    if (LIVE_KEYS.includes(key)) { continue; }
    const next = { ...base, [key]: changedValue(key, base[key]) };
    assert.equal(mod.desktopConversationStructureChanged(base, next), true, '字段 ' + key + ' 变化必须触发结构刷新');
  }
  assert.equal(mod.desktopConversationStructureChanged(base, { ...base, models: [] }), false, '空 models 数组身份变化不得触发结构刷新');
  assert.equal(mod.desktopConversationStructureChanged(base, { ...base, permissions: [] }), false,
    '空 permissions 数组身份变化不得触发结构刷新');

  // Pane：窄 @Prop 与读取路径回退快照。
  assert.ok(pane.includes("@Prop @Watch('onLiveSnapshotChanged') live: DesktopConversationLiveSnapshot | undefined = undefined;"),
    '面板缺少窄 live @Prop @Watch');
  const helper = sliceMethod(pane, 'private liveSnapshotCurrent(): DesktopConversationLiveSnapshot | undefined {');
  assert.ok(helper.includes('live.sessionId === snapshot.sessionId'), '窄通道必须校验会话一致');
  const Probe = compileClass([
    sliceMethod(pane, 'private liveSnapshotCurrent(): DesktopConversationLiveSnapshot | undefined {'),
    sliceMethod(pane, 'private currentPartial(): string {'),
    sliceMethod(pane, 'private currentLiveAttempt(): DesktopLiveAssistantAttempt | undefined {'),
    sliceMethod(pane, 'private currentPreparingTool(): string {'),
    sliceMethod(pane, 'private currentLiveAssistantCommit(): DesktopLiveAssistantCommit | undefined {')
  ]);
  const p = new Probe();
  p.snapshot = { sessionId: 's', partial: 'snap', liveAttempt: { attemptId: 'sa', blocks: [] }, preparingTool: 'sp',
    liveAssistantCommit: { attemptId: 'sa', sequence: 1 } };
  p.live = { sessionId: 's', partial: 'live', liveAttempt: { attemptId: 'la', blocks: [] }, preparingTool: 'lp',
    liveAssistantCommit: { attemptId: 'la', sequence: 2 } };
  assert.equal(p.currentPartial(), 'live', '同会话窄通道必须优先');
  assert.equal(p.currentLiveAttempt().attemptId, 'la');
  assert.equal(p.currentPreparingTool(), 'lp');
  assert.equal(p.currentLiveAssistantCommit().sequence, 2);
  p.live = { sessionId: 'other', partial: 'x', liveAttempt: undefined, preparingTool: 'y', liveAssistantCommit: undefined };
  assert.equal(p.currentPartial(), 'snap', '会话不一致必须回退结构快照');
  assert.equal(p.currentLiveAttempt().attemptId, 'sa');
  assert.equal(p.currentPreparingTool(), 'sp');
  assert.equal(p.currentLiveAssistantCommit().sequence, 1);
  p.live = undefined;
  assert.equal(p.currentPartial(), 'snap', '无窄通道宿主（嵌入/右坞直传）必须回退结构快照');
  p.snapshot = undefined;
  assert.equal(p.currentPartial(), '');
  assert.equal(p.currentLiveAttempt(), undefined);
  assert.equal(p.currentPreparingTool(), '');
  assert.equal(p.currentLiveAssistantCommit(), undefined);

  // Workspace：页面 @State chat 只在结构变化时重写，窄 live 同值不写。
  assert.ok(workspace.includes('@State private chatLive: DesktopConversationLiveSnapshot | undefined = undefined;'),
    'Workspace 缺少窄 live 状态');
  assert.ok(workspace.includes('if (!sameDesktopConversationLiveSnapshot(this.chatLive, live)) { this.chatLive = live; }'),
    '窄 live 状态缺少同值守卫');
  assert.ok(workspace.includes('if (sameSession && !desktopConversationStructureChanged(previousChat, snapshot)) {'),
    '快照回调缺少结构未变 early-out');
  const callbackStart = workspace.indexOf('}, (snapshot: DesktopConversationSnapshot): void => {');
  const callbackEnd = workspace.indexOf('}, (items: DesktopInteraction[]): void => {', callbackStart);
  assert.ok(callbackStart >= 0 && callbackEnd > callbackStart, '找不到快照回调');
  const callback = workspace.slice(callbackStart, callbackEnd);
  const early = callback.indexOf('if (sameSession && !desktopConversationStructureChanged(previousChat, snapshot)) {');
  const chatAssign = callback.indexOf('this.chat = snapshot;');
  assert.ok(early > 0 && chatAssign > early, 'this.chat = snapshot 必须在结构变化分支内（live-only tick 不得重写页面 @State）');
  assert.equal(callback.split('this.chat = snapshot;').length - 1, 1, 'this.chat 只允许在结构变化分支写一次');
  assert.ok(callback.includes('this.syncDraftSend();\n        return;'), 'live-only 分支必须保留草稿发送协调器同步');
  assert.ok(workspace.includes('live: this.chatLive,'), '面板未接入窄 live 通道');
  assert.ok(workspace.includes('this.chat = undefined;\n    this.chatLive = undefined;'), '重置会话状态时必须清空窄通道');
  const seedOwns = sliceMethod(workspace, 'private workbenchSeedOwns(sessionId: string): boolean {');
  assert.ok(seedOwns.includes('this.chatLive?.sessionId === sessionId'), 'workbenchSeedOwns 必须读取窄通道流式段');
  assert.ok(seedOwns.includes('live.partial.length > 0'), 'workbenchSeedOwns 未识别窄通道 partial');
}

/* ── #1b 面板窄通道回调行为 ─────────────────────────────────────── */

function checkPaneLiveCallback(pane) {
  const snapshotChanged = sliceMethod(pane, 'private onSnapshotChanged(): void {');
  assert.ok(snapshotChanged.includes('this.reconcileStartupHistory(newSubmission);\n    this.refreshTranscript(!sameSession);'),
    'reconcileStartupHistory 与 refreshTranscript 相邻契约被破坏');
  assert.ok(snapshotChanged.includes('this.pendingLiveRetention !== undefined'), '结构刷新未兑现窄通道暂存的 reasoning 保留');
  assert.ok(snapshotChanged.includes('this.pendingLiveRetention = undefined;\n      this.retainLiveReasoning(retained.sequence, retained.indices);'),
    '兑现暂存保留后必须清空 pendingLiveRetention，避免重复保留');
  const flushAt = snapshotChanged.indexOf('this.retainLiveReasoning(retained.sequence, retained.indices);');
  const refreshAt = snapshotChanged.indexOf('this.refreshTranscript(!sameSession);');
  assert.ok(flushAt > refreshAt && refreshAt > 0, 'reasoning 保留必须在 refreshTranscript 之后兑现');
  assert.ok(snapshotChanged.includes('const commit = this.currentLiveAssistantCommit();'), '结构回调未走窄通道读取 commit');

  const liveMethod = sliceMethod(pane, 'private onLiveSnapshotChanged(): void {');
  assert.ok(liveMethod.includes('this.refreshMessageReveal();'), '窄通道回调必须刷新消息揭示');
  assert.ok(liveMethod.includes('this.scheduleTailFollow();'), '窄通道回调必须触发尾部跟随');
  assert.ok(!liveMethod.includes('composerNoticeChanged'), '窄通道回调不得重复动态播报');
  assert.ok(!liveMethod.includes('refreshTranscript'), '窄通道回调不得重复全量转录投影');

  const Probe = compileClass([
    sliceMethod(pane, 'private liveSnapshotCurrent(): DesktopConversationLiveSnapshot | undefined {'),
    sliceMethod(pane, 'private onLiveSnapshotChanged(): void {'),
    sliceMethod(pane, 'private liveBlockByIndex(index: number): DesktopLiveAssistantBlock | undefined {'),
    sliceMethod(pane, 'private liveBlockText(index: number): string {'),
    sliceMethod(pane, 'private liveBlockRunning(index: number): boolean {')
  ]);
  let reveals = 0;
  let follows = 0;
  const make = () => {
    const p = new Probe();
    Object.assign(p, {
      snapshot: { sessionId: 's' }, sessionId: 's', liveBlockSource: undefined, liveBlocks: [],
      liveBlockCache: new Map(), liveBlockCacheSource: undefined,
      partial: '', preparing: '', liveAttemptId: '', expandedLiveReasoning: [], pendingLiveRetention: undefined,
      refreshMessageReveal() { reveals++; }, scheduleTailFollow() { follows++; }
    });
    p.live = { sessionId: 's', partial: '', liveAttempt: undefined, preparingTool: '', liveAssistantCommit: undefined };
    return p;
  };
  let p = make();
  p.live = { sessionId: 's', partial: 'he', liveAttempt: { attemptId: 'a', blocks: [{ kind: 'text', index: 0, text: 'he' }] },
    preparingTool: 'skill', liveAssistantCommit: undefined };
  p.onLiveSnapshotChanged();
  assert.equal(p.partial, 'he', '窄通道 partial 未同步');
  assert.equal(p.preparing, 'skill', '窄通道 preparingTool 未同步');
  assert.equal(p.liveBlocks.length, 1, '窄通道 live 块未同步');
  assert.equal(p.liveAttemptId, 'a', '窄通道 attemptId 未同步');
  assert.equal(follows, 1, '窄通道更新必须触发尾部跟随');
  assert.equal(reveals, 1);
  assert.equal(p.liveBlockText(0), 'he', '窄通道 live 块必须经真实缓存读取');
  assert.equal(p.liveBlockRunning(0), false);
  assert.equal(p.liveBlockCacheSource, p.liveBlocks, '首次读取必须绑定当前 liveBlocks 源');
  const cachedBlock = p.liveBlockByIndex(0);
  assert.equal(p.liveBlockByIndex(0), cachedBlock, '同源重复读取必须复用缓存块对象');
  follows = 0;
  p.onLiveSnapshotChanged();
  assert.equal(follows, 0, '同值窄通道 tick 不得重复调度尾部跟随');
  assert.equal(reveals, 2, '同值窄通道 tick 仍刷新揭示（内部按签名去重）');
  assert.equal(p.liveBlockByIndex(0), cachedBlock, '同源 tick 不得失效 live 块缓存');
  p.live = { sessionId: 's', partial: 'hi', liveAttempt: { attemptId: 'a', blocks: [{ kind: 'text', index: 0, text: 'hi' }] },
    preparingTool: '', liveAssistantCommit: undefined };
  p.onLiveSnapshotChanged();
  assert.equal(p.partial, 'hi');
  assert.equal(follows, 1);
  assert.equal(p.liveBlockCache.size, 0, 'live 块源变化必须清空缓存');
  assert.equal(p.liveBlockCacheSource, undefined, 'live 块源变化必须重置缓存源');
  assert.equal(p.liveBlockText(0), 'hi', 'live 块源变化后必须重建缓存（不得返回陈旧文本）');
  assert.notEqual(p.liveBlockByIndex(0), cachedBlock, 'live 块源变化后不得复用旧 block 对象');

  // attempt 切换：重置展开态；结算 commit 命中上一 attempt 时把保留请求暂存给结构快照刷新。
  p = make();
  p.expandedLiveReasoning = [0];
  p.liveAttemptId = 'a1';
  p.live = { sessionId: 's', partial: '', liveAttempt: { attemptId: 'a2', blocks: [] }, preparingTool: '',
    liveAssistantCommit: { attemptId: 'a1', sequence: 12 } };
  p.onLiveSnapshotChanged();
  assert.equal(p.expandedLiveReasoning.length, 0, 'attempt 切换必须清空 live reasoning 展开态');
  assert.equal(p.liveAttemptId, 'a2');
  assert.ok(p.pendingLiveRetention !== undefined, '结算 commit 命中时必须暂存 reasoning 保留');
  assert.equal(p.pendingLiveRetention.sequence, 12, '暂存保留必须带结算 commit 的 sequence');
  assert.equal(JSON.stringify(p.pendingLiveRetention.indices), '[0]', '暂存保留必须带上一 attempt 的展开索引');
  // 会话不匹配：完全忽略（结构回调负责）。
  const before = follows;
  p.live = { sessionId: 'other', partial: 'zzz', liveAttempt: undefined, preparingTool: 'q', liveAssistantCommit: undefined };
  p.onLiveSnapshotChanged();
  assert.equal(p.partial, '', '会话不一致的窄通道不得写入当前会话状态');
  assert.equal(follows, before);
  assert.equal(p.liveSnapshotCurrent(), undefined);
}

/* ── #2 tail-follow 节流 / 取消安全 ─────────────────────────────── */

function makeClock() {
  let now = 1000;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = nextId++;
      timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0), seq: id });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let pick = null;
        for (const [id, timer] of timers) {
          if (timer.at <= target && (pick === null || timer.at < pick.timer.at ||
            (timer.at === pick.timer.at && timer.seq < pick.timer.seq))) {
            pick = { id, timer };
          }
        }
        if (pick === null) { break; }
        timers.delete(pick.id);
        now = pick.timer.at;
        pick.timer.fn();
      }
      now = target;
    },
    pendingCount: () => timers.size
  };
}

function checkTailFollow(pane) {
  const schedule = sliceMethod(pane, 'private scheduleTailFollow(): void {');
  const flush = sliceMethod(pane, 'private flushTailFollow(owner: string): void {');
  assert.ok(pane.includes('const TAIL_FOLLOW_DELAY_MS: number = 30;'), '缺少尾部跟随合并延迟常量');
  assert.ok(pane.includes('const TAIL_FOLLOW_MIN_INTERVAL_MS: number = 80;'), '缺少尾部跟随最小间隔常量');
  assert.ok(flush.includes('TAIL_FOLLOW_MIN_INTERVAL_MS - (now - this.tailFollowAt)'), '尾部跟随缺少最小间隔节流');
  assert.ok(flush.includes('this.scroller.scrollEdge(Edge.Bottom);'), '尾部跟随滚到底被移除');
  assert.ok(schedule.includes('this.tailFollowPending = true;'), '尾部跟随缺少挂起合并标记');
  assert.ok(pane.includes('this.tailFollowPending = false;\n      this.following = false;'), '用户上滑让出尾部时必须清挂起标记');
  assert.ok(pane.includes('this.tailFollowAt = 0;\n    this.tailFollowPending = false;\n    this.scrollTimer = setTimeout('),
    'returnToTail 必须重置节流基准并立即跟随');
  assert.ok(pane.includes('this.tailFollowPending = false;\n    this.tailFollowAt = 0;\n  }'),
    'aboutToDisappear 必须清节流状态');

  const clock = makeClock();
  const Probe = compileClass([schedule, flush], {
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    Date: { now: clock.now }, Edge: { Bottom: 'bottom' },
    TAIL_FOLLOW_DELAY_MS: 30, TAIL_FOLLOW_MIN_INTERVAL_MS: 80
  });
  const scrolls = [];
  const make = () => {
    const p = new Probe();
    Object.assign(p, {
      sessionId: 's', following: true, startupHistory: undefined, outlineBusyTurn: -1, scrollTimer: -1,
      tailFollowAt: 0, tailFollowPending: false,
      snapshot: { sessionId: 's', coldPaint: false },
      scroller: { scrollEdge(edge) { scrolls.push({ edge, at: clock.now() }); } }
    });
    return p;
  };
  let p = make();
  p.scheduleTailFollow();
  assert.equal(clock.pendingCount(), 1, '首次调度应只挂一个计时器');
  clock.advance(10);
  p.scheduleTailFollow();
  assert.equal(clock.pendingCount(), 1, '挂起期间再次调度必须合并（不得叠计时器）');
  assert.equal(p.tailFollowPending, true);
  clock.advance(20);
  assert.deepEqual(scrolls, [{ edge: 'bottom', at: 1030 }], '首次滚动应在合并延迟 30ms 后执行');

  // 节流：滚到底后立即再调度，必须等满最小间隔 80ms。
  clock.advance(0);
  p.scheduleTailFollow();
  assert.equal(clock.pendingCount(), 1);
  clock.advance(40);
  assert.equal(scrolls.length, 1, '最小间隔内不得提前滚动');
  p.scheduleTailFollow();
  clock.advance(39);
  assert.equal(scrolls.length, 1, '挂起期新内容不得打破最小间隔');
  clock.advance(1);
  assert.deepEqual(scrolls.map((row) => row.at), [1030, 1110], '挂起期间的新内容必须在间隔到点后收尾滚动（不丢最后一段）');
  assert.equal(p.tailFollowPending, false);

  // 连续 16ms tick：节流到 ~80ms 一次，且最后一段不丢。
  const before = scrolls.length;
  for (let tick = 0; tick < 10; tick++) {
    clock.advance(16);
    p.scheduleTailFollow();
  }
  clock.advance(100);
  assert.ok(scrolls.length - before <= 3 && scrolls.length - before >= 1, '16ms tick 必须被节流合并');
  const lastTickAt = clock.now() - 100;
  assert.ok(scrolls[scrolls.length - 1].at >= lastTickAt, '最后一段更新后必须再滚到底一次');

  // 暂停：following=false 时回调不得滚动；恢复后立即按节流执行。
  const pausedBaseline = scrolls.length;
  p = make();
  p.scheduleTailFollow();
  p.following = false;
  clock.advance(100);
  assert.equal(scrolls.length, pausedBaseline, '暂停尾部跟随后不得滚动');
  assert.equal(p.tailFollowPending, false, '取消后必须清挂起标记');
  p.following = true;
  p.scheduleTailFollow();
  clock.advance(30);
  assert.equal(scrolls.length, pausedBaseline + 1, '恢复跟随后必须正常滚动');

  // 换会话：旧计时器不得滚到新会话。
  p = make();
  p.sessionId = 'old';
  p.scheduleTailFollow();
  p.sessionId = 'new';
  p.snapshot = { sessionId: 'new', coldPaint: false };
  clock.advance(100);
  assert.equal(scrolls.length, pausedBaseline + 1, '换会话后的旧计时器不得滚动');
  assert.equal(p.tailFollowPending, false);

  // outlineBusyTurn（大纲跳转中）/ 冷启动预览未完成：不调度。
  p = make();
  p.outlineBusyTurn = 1;
  p.scheduleTailFollow();
  assert.equal(clock.pendingCount(), 0, '大纲跳转中不得调度尾部跟随');
  p = make();
  p.startupHistory = {};
  p.snapshot = { sessionId: 's', coldPaint: false };
  p.scheduleTailFollow();
  assert.equal(clock.pendingCount(), 0, '冷启动预览未交接时不得调度尾部跟随');

  // 提前触发 flush：必须按最小间隔补齐再滚，不得立刻滚动。
  p = make();
  p.tailFollowAt = clock.now();
  p.tailFollowPending = true;
  p.flushTailFollow('s');
  clock.advance(10);
  assert.equal(scrolls.length, pausedBaseline + 1, '非节流到点的 flush 不得立刻滚动');
  clock.advance(70);
  assert.equal(scrolls.length, pausedBaseline + 2, '补齐最小间隔后必须滚动');
}

/* ── #3 transcript 增量 / 行缓存 / cell / 列表前缀 ───────────────── */

function loadPresentation(presentation) {
  const slice = presentation.slice(presentation.indexOf('function itemTurn(')).replace(/^export /gm, '');
  const code = stripTypeScriptTypes(slice +
    '\n;({ desktopTranscriptRows, desktopTranscriptItemHasReasoningBlocks, desktopTranscriptItemIsResponse })');
  return runInNewContext(code, {
    Speaker: { USER: 'user', ASSISTANT: 'assistant' },
    TrajectoryKind: { ERROR: 'error', REASONING: 'reasoning' },
    ToolState: { PENDING: 'pending', RUNNING: 'running', FAILED: 'failed', REJECTED: 'rejected' }
  });
}

function transcriptFixture() {
  const turn1 = { turn: 1, startSequence: 1, endSequence: 5, startTime: 1000, endTime: 4000, endReason: 'completed',
    inputSequences: [1], latestStep: 1, assistantSequence: 4, answerSequence: 4 };
  const turn2 = { turn: 2, startSequence: 6, endSequence: -1, startTime: 5000, endTime: -1, endReason: '',
    inputSequences: [6], latestStep: 0, assistantSequence: -1, answerSequence: -1 };
  const items = [
    { id: 'u1', sequence: 1, message: { id: 'u1', speaker: 'user', body: 'hi' } },
    { id: 'a3', sequence: 3, turn: 1, assistantBlocks: [{ kind: 'reasoning', index: 0, text: 'think' },
      { kind: 'text', index: 1, text: 'older answer' }], message: { id: 'a3', speaker: 'assistant', body: 'older answer' } },
    { id: 'a4', sequence: 4, turn: 1, assistantBlocks: [{ kind: 'reasoning', index: 0, text: 'think2' },
      { kind: 'text', index: 1, text: 'answer' }], message: { id: 'a4', speaker: 'assistant', body: 'answer' } },
    { id: 't5', sequence: 5, turn: 1, replyTail: { turn: 1, messageId: 'a4', endSeq: 5, text: 'answer' } },
    { id: 'u6', sequence: 6, message: { id: 'u6', speaker: 'user', body: 'again' } },
    { id: 'a7', sequence: 7, turn: 2, message: { id: 'a7', speaker: 'assistant', body: 'stream' } }
  ];
  const policy = { displayMode: 'standard', collapseTiming: 'next-input', foldedReplies: 'final',
    stepGrouping: 'collapsed', liveProcessDetail: true, settledReasoningPreview: true, foldCompletedTurns: true };
  return { turn1, turn2, items, policy };
}

const shapeRows = (rows) => Array.from(rows, (row) => ({
  k: row.key, item: row.item?.id, proc: row.process?.turn, open: row.process?.open, can: row.process?.canToggle,
  status: row.process?.status, elapsed: row.process?.elapsedMs, anchor: row.process?.anchorSequence,
  show: row.showReasoning, prev: row.previewReasoning, grp: row.groupProcess, det: row.liveProcessDetail
}));

function checkPresentationIncremental(presentation) {
  assert.ok(presentation.includes('const transcriptItemRowCache = new WeakMap<DesktopTranscriptItem, TranscriptItemRowMemo>();'),
    '缺少逐 item 行缓存');
  assert.ok(presentation.includes('const transcriptDisclosureCache = new WeakMap<DesktopTranscriptTurn, DesktopTranscriptDisclosure>();'),
    '缺少 disclosure 对象复用缓存');
  assert.ok(presentation.includes('const transcriptDisclosureRows = new WeakMap<DesktopTranscriptDisclosure, DesktopTranscriptRow>();'),
    '缺少 disclosure 行复用缓存');
  assert.ok(presentation.includes('const transcriptProcessOpenItems = new WeakMap<DesktopTranscriptItem, TranscriptProcessOpenMemo>();'),
    '缺少 process.steps 开放判定缓存');
  const mod = loadPresentation(presentation);
  const { turn1, turn2, items, policy } = transcriptFixture();
  const first = mod.desktopTranscriptRows(items, [turn1, turn2], policy, new Map(), false);
  const second = mod.desktopTranscriptRows(items, [turn1, turn2], policy, new Map(), false);
  assert.equal(first.length, second.length);
  for (let index = 0; index < first.length; index++) {
    assert.equal(first[index], second[index], '同输入重投影必须复用同一 row 对象（索引 ' + index + '）');
  }
  const disclosureRow = first.find((row) => row.process?.turn === 1);
  assert.ok(disclosureRow !== undefined, '缺少折叠披露行');
  const firstAgain = mod.desktopTranscriptRows(items, [turn1, turn2], policy, new Map(), false);
  assert.equal(disclosureRow.process, firstAgain.find((row) => row.process?.turn === 1).process,
    '同输入必须复用同一 disclosure 对象');

  // 尾部追加：稳定前缀行对象全部复用，只新增尾行。
  const tail = { id: 'a8', sequence: 8, turn: 2, message: { id: 'a8', speaker: 'assistant', body: 'more' } };
  const grown = items.concat([tail]);
  const appended = mod.desktopTranscriptRows(grown, [turn1, turn2], policy, new Map(), false);
  assert.equal(appended.length, first.length + 1, '追加项只应新增一行');
  for (let index = 0; index < first.length; index++) {
    assert.equal(appended[index], first[index], '追加时稳定前缀 row 对象必须复用（索引 ' + index + '）');
  }

  // 折叠覆盖切换：影响到的轮次行必须更新，未受影响轮次继续复用。
  const opened = mod.desktopTranscriptRows(items, [turn1, turn2], policy, new Map([[1, true]]), false);
  const openedDisclosure = opened.find((row) => row.process?.turn === 1);
  assert.notEqual(openedDisclosure.process, disclosureRow.process, '覆盖切换必须生成新的 disclosure');
  assert.equal(openedDisclosure.process.open, true);
  assert.equal(opened.find((row) => row.item?.id === 'u6'), first.find((row) => row.item?.id === 'u6'),
    '未受影响轮次的 row 应继续复用');
  assert.equal(opened.find((row) => row.item?.id === 'a7'), first.find((row) => row.item?.id === 'a7'));
  assert.notEqual(opened.find((row) => row.item?.id === 'u1'), first.find((row) => row.item?.id === 'u1'),
    '被展开轮次的行必须重建');

  // 新 item 实例（缓存未命中）与缓存命中形状必须一致。
  const cloned = items.map((item) => ({ ...item }));
  assert.deepEqual(shapeRows(mod.desktopTranscriptRows(cloned, [turn1, turn2], policy, new Map(), false)),
    shapeRows(first), '全新 item 实例与缓存命中投影形状必须一致');
  // 乱序 turns 输入形状一致。
  assert.deepEqual(shapeRows(mod.desktopTranscriptRows(items, [turn2, turn1], policy, new Map(), false)),
    shapeRows(first), '乱序 turns 输入必须得到同一投影');
  // policy 档位变化（verbose）不得复用折叠行。
  const verbose = { ...policy, displayMode: 'verbose', foldCompletedTurns: false, stepGrouping: 'none' };
  const verboseRows = mod.desktopTranscriptRows(items, [turn1, turn2], verbose, new Map(), false);
  assert.deepEqual(Array.from(verboseRows, (row) => row.item?.id ?? ('p' + row.process?.turn)),
    ['u1', 'p1', 'a3', 'a4', 't5', 'u6', 'a7'], 'verbose 档不得折叠任何行');

  // process.steps 开放判定缓存：同 item 换 process 实例必须重算。
  const proc = (state) => ({ steps: [{ interrupted: false, error: '', item: { toolState: state, toolName: 'shell' }, id: 's1' }] });
  const toolItem = { id: 'tool1', sequence: 3, turn: 1, process: proc('running'),
    message: { id: 'tool1', speaker: 'assistant', body: '', reasoning: '' } };
  const toolTurn = { turn: 1, startSequence: 1, endSequence: 3, startTime: 1000, endTime: 2000,
    endReason: 'completed', inputSequences: [1], latestStep: 1, assistantSequence: -1, answerSequence: -1 };
  const toolFirst = mod.desktopTranscriptRows([toolItem], [toolTurn], policy, new Map(), false);
  const toolDisclosureFirst = toolFirst.find((row) => row.process?.turn === 1);
  assert.equal(toolDisclosureFirst.process.canToggle, false, '运行中工具步骤必须保持展开（不可折叠）');
  // 同一 item 实例上 process 被替换（流式步骤结算）：必须重算开放判定。
  toolItem.process = proc('success');
  const toolSecond = mod.desktopTranscriptRows([toolItem], [toolTurn], policy, new Map(), false);
  const toolDisclosureSecond = toolSecond.find((row) => row.process?.turn === 1);
  assert.ok(toolDisclosureSecond !== undefined, '结算后仍应有折叠披露行');
  assert.equal(toolDisclosureSecond.process.canToggle, true, '结算后 process 实例变化必须重算开放判定（不得命中陈旧 process 缓存）');
  assert.notEqual(toolDisclosureSecond.process, toolDisclosureFirst.process,
    'process 实例变化后披露必须重算（不得命中陈旧 process 缓存）');
}

function checkCellCache(pane) {
  const method = sliceMethod(pane, 'private refreshTranscript(force: boolean): void {');
  assert.ok(method.includes('const cachedCell = this.transcriptCellCache?.get(row);'), 'refreshTranscript 缺少 cell 缓存读取');
  assert.ok(method.includes('cachedCell.sessionId === this.sessionId'), 'cell 缓存必须校验会话');
  assert.ok(method.includes('cachedCell.prefix === previewPrefix'), 'cell 缓存必须校验预览前缀');
  assert.ok(method.includes('cachedCell.row === row'), 'cell 缓存必须校验 row 身份');
  assert.ok(method.includes('this.transcriptCellCache?.set(row,'), 'cell 缓存缺少写回');

  let rowCalls = 0;
  let keyCalls = 0;
  const rowObjs = [
    { key: 'r0', item: { id: 'a' }, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false },
    { key: 'r1', item: { id: 'b' }, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false }
  ];
  let currentRows = rowObjs;
  const Probe = compileClass([method, sliceMethod(pane, 'private reconcileCommandNodeRects(staleCommandKeys: Set<string>): void {')], {
    desktopTranscriptRowsIncremental: () => { rowCalls++; return { rows: currentRows }; },
    desktopTranscriptItemHasReasoningBlocks: () => false
  });
  let replaceCalls = 0;
  const transcriptList = {
    items: [],
    replace(items, reset) { replaceCalls++; this.items = items; this.lastReset = reset; }
  };
  const p = new Probe();
  Object.assign(p, {
    sessionId: 's', transcriptList, transcriptOverrides: new Map(), expandedReasoning: new Map(),
    nodeSeatRects: new Map(), nodeSeatSession: 's',
    assistantReasoningFlags: new Map(), developerTools: false, transcriptListSession: 's',
    transcriptCellCache: new WeakMap(),
    refreshMessageReveal() {}, historyRowOffset() { return 0; },
    transcriptRowKey(row) { keyCalls++; return this.sessionId + ':' + row.key; }
  });
  const policy = { displayMode: 'standard', collapseTiming: 'next-input', foldedReplies: 'final',
    stepGrouping: 'collapsed', liveProcessDetail: true, settledReasoningPreview: true, foldCompletedTurns: true };
  const snapshot = { sessionId: 's', transcript: [{}, {}], transcriptTurns: [], transcriptPolicy: policy,
    submissionEchoes: [], coldPaint: false, wasPartialHistory: false };
  p.snapshot = snapshot;
  p.refreshTranscript(true);
  assert.equal(rowCalls, 1);
  assert.equal(keyCalls, 2, '首次投影每行拼一次键');
  const firstCells = transcriptList.items.slice();
  assert.equal(firstCells[0].key, 's:r0');

  // 强制重投影但行对象稳定：键不重拼、cell 复用同一对象。
  p.refreshTranscript(true);
  assert.equal(rowCalls, 2, '强制刷新必须重跑投影');
  assert.equal(keyCalls, 2, '同会话同前缀同 row 对象不得重拼键');
  assert.equal(transcriptList.items[0], firstCells[0], '稳定行必须复用同一 cell 对象');
  assert.equal(transcriptList.items[1], firstCells[1]);

  // 切换到预览前缀：每行只保留一份 cell 缓存，前缀变化必须重拼键并换 cell。
  p.snapshot = { ...snapshot, coldPaint: true };
  p.refreshTranscript(true);
  assert.equal(keyCalls, 4, '预览前缀变化必须重算键');
  assert.equal(transcriptList.items[0].key, 'seed:s:r0');
  assert.notEqual(transcriptList.items[0], firstCells[0]);
  const seedCells = transcriptList.items.slice();
  // 同一预览前缀下再次强制投影：稳定行仍命中缓存。
  p.refreshTranscript(true);
  assert.equal(keyCalls, 4, '同一预览前缀下稳定行不得重拼键');
  assert.equal(transcriptList.items[0], seedCells[0]);

  // 换会话：键必须带新会话并换 cell。
  p.sessionId = 't';
  p.refreshTranscript(true);
  assert.equal(keyCalls, 6, '换会话必须重算键');
  assert.equal(transcriptList.items[0].key, 'seed:t:r0');
  assert.notEqual(transcriptList.items[0], seedCells[0]);

  // 新 row 对象（无缓存）：重拼键。
  p.sessionId = 's';
  currentRows = rowObjs.map((row) => ({ ...row }));
  p.refreshTranscript(true);
  assert.equal(keyCalls, 8, '新 row 对象必须重算键');
  assert.equal(transcriptList.items[0].key, 'seed:s:r0');

  {
    // R145：命令节点矩形对账只按失效键集合清理，不重扫 cells。
    const reconcileMethod = sliceMethod(pane, 'private reconcileCommandNodeRects(staleCommandKeys: Set<string>): void {');
    assert.ok(!reconcileMethod.includes('transcriptList.items'), '命令节点对账不得重新全量扫描 cells');
    const commandRows = [
      { key: 'cmd-live-row', item: { id: 'cmd-live-row', command: { id: 'cmd-live' } }, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false },
      { key: 'tool-row', item: { id: 'tool-row' }, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false }
    ];
    const ReconcileProbe = compileClass([
      method,
      reconcileMethod,
      sliceMethod(pane, 'private chatNodeKey(kind: string, id: string): string {')
    ], {
      desktopTranscriptRowsIncremental: () => ({ rows: commandRows }),
      desktopTranscriptItemHasReasoningBlocks: () => false
    });
    const liveSeatKey = '7:commandcmd-live';
    const staleSeatKey = '7:commandcmd-stale';
    const toolSeatKey = '9:tool-calltool-1';
    const seatRect = {};
    const reconcileList = {
      items: [],
      replace(items, reset) { this.items = items; this.lastReset = reset; }
    };
    let publishCalls = 0;
    const rp = new ReconcileProbe();
    Object.assign(rp, {
      sessionId: 's', transcriptList: reconcileList, transcriptOverrides: new Map(), expandedReasoning: new Map(),
      nodeSeatRects: new Map([[liveSeatKey, seatRect], [staleSeatKey, seatRect], [toolSeatKey, seatRect]]),
      nodeSeatSession: 's', assistantReasoningFlags: new Map(), developerTools: false,
      transcriptListSession: 's', transcriptCellCache: new WeakMap(),
      refreshMessageReveal() {}, historyRowOffset() { return 0; },
      transcriptRowKey(row) { return this.sessionId + ':' + row.key; },
      queueNodeLanePublish() { publishCalls++; }
    });
    rp.snapshot = { sessionId: 's', transcript: [{}, {}], transcriptTurns: [], transcriptPolicy: policy,
      submissionEchoes: [], coldPaint: false, wasPartialHistory: false };
    rp.refreshTranscript(true);
    assert.equal(rp.nodeSeatRects.has(liveSeatKey), true, '当前已测命令键不得误删');
    assert.equal(rp.nodeSeatRects.has(staleSeatKey), false, '失效命令键必须移除');
    assert.equal(rp.nodeSeatRects.has(toolSeatKey), true, '无关工具节点不得受影响');
    assert.equal(publishCalls, 1, '对账删除生效后必须恰好触发一次节点泳道发布');
  }
}

function checkListReuse(listText) {
  const code = stripTypeScriptTypes(listText.slice(listText.indexOf('export class DesktopTranscriptListSource')).replace(/^export /, ''));
  const cls = runInNewContext(code + '\n;DesktopTranscriptListSource', {
    DataOperationType: { RELOAD: 'reload', ADD: 'add', DELETE: 'delete', CHANGE: 'change' }
  });
  const source = new cls();
  const events = [];
  source.registerDataChangeListener({ onDatasetChange(operations) { events.push(...operations); } });
  const cell = (key) => ({ key, row: { key, showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false } });
  const a = cell('a');
  const b = cell('b');
  const c = cell('c');
  source.replace([a, b], false);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'add', index: 0, count: 2 }]));

  // 复用相同 cell 实例的新数组：引用前缀短路，无事件。
  source.replace([a, b], false);
  assert.equal(events.length, 0, '引用相同的 cell 前缀必须 no-op');
  // 复用前缀 + 追加新 cell：只从首个新 cell 起发 ADD。
  source.replace([a, b, c], false);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'add', index: 2, count: 1 }]),
    '复用前缀后追加必须只发尾部 ADD');
  // 键相同的新 cell 对象：仍无事件。
  source.replace([cell('a'), cell('b'), cell('c')], false);
  assert.equal(events.length, 0, '键相同的全新 cell 数组不得发事件');
  // 中间换键：单行 CHANGE。
  const x = cell('x');
  source.replace([a, x, c], false);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'change', index: 1, key: 'x' }]));
  // reset=true 仍发 RELOAD。
  source.replace([a, x, c], true);
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'reload' }]));

  // 复用相同 cell 引用的前缀必须短路键比较（不读取 key）。
  let keyReads = 0;
  const counted = (key) => ({ get key() { keyReads++; return key; }, row: cell(key).row });
  const ga = counted('a');
  const gb = counted('b');
  const gc = counted('c');
  source.replace([ga, gb], false);
  events.splice(0);
  keyReads = 0;
  source.replace([ga, gb, gc], false);
  assert.equal(keyReads, 0, '相同 cell 引用的前缀不得再读取 key 比较');
  assert.equal(JSON.stringify(events.splice(0)), JSON.stringify([{ type: 'add', index: 2, count: 1 }]));
}

function judge(texts) {
  const problems = [];
  const run = (label, check) => {
    try { check(); } catch (error) { problems.push(label + '：' + (error && error.message ? error.message : String(error))); }
  };
  run('完整快照窄状态拆分', () => checkStateSplit(texts.conversation, texts.pane, texts.workspace));
  run('面板窄通道回调', () => checkPaneLiveCallback(texts.pane));
  run('tail-follow 节流/取消安全', () => checkTailFollow(texts.pane));
  run('transcript 行/披露/进程缓存', () => checkPresentationIncremental(texts.presentation));
  run('refreshTranscript cell 缓存', () => checkCellCache(texts.pane));
  run('列表源引用前缀复用', () => checkListReuse(texts.list));
  return problems;
}

function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) { texts[key] = readText(key); }
  return texts;
}

function mutate(texts, file, target, replacement) {
  assert.ok(texts[file].includes(target), `变异锚点不存在：${FILES[file]} :: ${target.slice(0, 80)}`);
  return { ...texts, [file]: texts[file].replace(target, replacement) };
}

function selfTest(texts) {
  const baseline = judge(texts);
  if (baseline.length > 0) {
    console.error('self-test 基线应为绿，实际：');
    for (const problem of baseline) { console.error('  ' + problem); }
    process.exit(1);
  }
  const mutants = [
    ['结构分类漏掉 transcript 字段', (t) => mutate(t, 'conversation',
      'previous.transcript !== next.transcript ||', 'false ||')],
    ['结构分类把 live 字段当结构', (t) => mutate(t, 'conversation',
      'previous.coldPaint !== next.coldPaint || previous.sessionId !== next.sessionId ||',
      'previous.partial !== next.partial || previous.coldPaint !== next.coldPaint || previous.sessionId !== next.sessionId ||')],
    ['Workspace 忽略 live 同值守卫', (t) => {
      const guard = 'if (!sameDesktopConversationLiveSnapshot(this.chatLive, live)) { this.chatLive = live; }';
      assert.ok(t.workspace.includes(guard), '变异锚点不存在：chatLive 同值守卫');
      // R26-3：结构路径与 seed 翻转路径各有一处同值守卫，全部摘掉才算丢守卫。
      return { ...t, workspace: t.workspace.replaceAll(guard, '{ this.chatLive = live; }') };
    }],
    ['Workspace 结构回调丢失 early-out', (t) => mutate(t, 'workspace',
      'if (sameSession && !desktopConversationStructureChanged(previousChat, snapshot)) {', 'if (false) {')],
    ['Workspace 未给面板接窄通道', (t) => mutate(t, 'workspace', 'live: this.chatLive,\n', '')],
    ['面板窄通道忽略会话校验', (t) => mutate(t, 'pane',
      'live.sessionId === snapshot.sessionId) {\n      result = live;', 'true) {\n      result = live;')],
    ['面板实时读取忽略窄通道', (t) => mutate(t, 'pane',
      "return live !== undefined ? live.partial : (this.snapshot?.partial ?? '');",
      "return this.snapshot?.partial ?? '';")],
    ['面板窄通道回调不刷新揭示', (t) => mutate(t, 'pane',
      '    this.refreshMessageReveal();\n    if (!liveChanged && partial === this.partial && preparing === this.preparing) { return; }',
      '    if (!liveChanged && partial === this.partial && preparing === this.preparing) { return; }')],
    ['面板窄通道回调不失效 live 块缓存', (t) => mutate(t, 'pane',
      '    if (liveChanged) {\n      this.liveBlockSource = live?.blocks;\n      this.liveBlocks = live?.blocks ?? [];\n      this.liveBlockCacheSource = undefined;\n      this.liveBlockCache.clear();\n    }',
      '    if (liveChanged) {\n      this.liveBlockSource = live?.blocks;\n      this.liveBlocks = live?.blocks ?? [];\n    }')],
    ['面板结构回调丢弃暂存保留', (t) => mutate(t, 'pane',
      '      this.pendingLiveRetention = undefined;\n      this.retainLiveReasoning(retained.sequence, retained.indices);',
      '      this.retainLiveReasoning(retained.sequence, retained.indices);')],
    ['tail-follow 恢复跟随不重置基准', (t) => mutate(t, 'pane',
      'this.tailFollowAt = 0;\n    this.tailFollowPending = false;\n    this.scrollTimer = setTimeout(',
      'this.scrollTimer = setTimeout(')],
    ['tail-follow 暂停后仍滚动', (t) => mutate(t, 'pane',
      'if (!this.following || this.outlineBusyTurn >= 0 || this.sessionId !== owner || this.snapshot?.sessionId !== owner) {',
      'if (this.outlineBusyTurn >= 0 || this.sessionId !== owner || this.snapshot?.sessionId !== owner) {')],
    ['tail-follow 提前触发不补齐间隔', (t) => mutate(t, 'pane',
      'const wait = TAIL_FOLLOW_MIN_INTERVAL_MS - (now - this.tailFollowAt);\n    if (wait > 0) {',
      'const wait = TAIL_FOLLOW_MIN_INTERVAL_MS - (now - this.tailFollowAt);\n    if (false) {')],
    ['tail-follow 挂起期叠计时器', (t) => mutate(t, 'pane',
      'if (this.scrollTimer !== -1) {\n      this.tailFollowPending = true;\n      return;\n    }',
      'if (false) {\n      this.tailFollowPending = true;\n      return;\n    }')],
    ['行缓存禁用复用', (t) => mutate(t, 'presentation',
      'if (cachedRow !== undefined && cachedRow.closed === closed',
      'if (false && cachedRow !== undefined && cachedRow.closed === closed')],
    ['披露缓存忽略 override 切换', (t) => mutate(t, 'presentation',
      'cachedDisclosure.open === nextDisclosure.open && cachedDisclosure.canToggle === nextDisclosure.canToggle',
      'true')],
    ['进程开放缓存不校验 process 实例', (t) => mutate(t, 'presentation',
      'if (cached !== undefined && cached.process === process) { return cached.open; }',
      'if (cached !== undefined) { return cached.open; }')],
    ['cell 缓存忽略预览前缀', (t) => mutate(t, 'pane',
      'cachedCell.prefix === previewPrefix && cachedCell.row === row', 'cachedCell.row === row')],
    ['cell 缓存忽略会话', (t) => mutate(t, 'pane',
      'cachedCell !== undefined && cachedCell.sessionId === this.sessionId &&',
      'cachedCell !== undefined &&')],
    ['cell 引用前缀短路失效', (t) => mutate(t, 'list',
      'while (first < oldEnd && first < newEnd && previous[first] === items[first]) { first++; }',
      'while (false && previous[first] === items[first]) { first++; }')]
  ];
  for (const [label, build] of mutants) {
    const changed = build(texts);
    const problems = judge(changed);
    assert.ok(problems.length > 0, 'self-test 未拒绝变异：' + label);
  }
  console.log('PASS', mutants.length, 'R8 窄状态/节流/增量缓存回退被拒绝');
}

const texts = load();
const problems = judge(texts);
if (problems.length > 0) {
  console.error('check-streaming-performance-4 失败：');
  for (const problem of problems) { console.error('  ' + problem); }
  process.exit(1);
}
if (process.argv.includes('--self-test')) { selfTest(texts); }
console.log('check-streaming-performance-4 OK：完整快照窄状态、tail-follow 节流/取消安全、transcript 前缀/键/cell 增量行为等价。');