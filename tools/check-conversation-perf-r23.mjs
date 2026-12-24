#!/usr/bin/env node
/**
 * 门禁 R23-5（R22-7 / R22-8 流式发布快照与右坞 live 重 build 收敛）：
 *
 * 1. DesktopConversation.ets
 *    · publish() 等值短路：结构字段与 4 个 live 字段都未变时不调用 listener、不新建快照/数组；
 *    · 仅 live 变化：复用同一 publishedSnapshot 引用并原位更新 partial/liveAttempt/
 *      liveAssistantCommit/preparingTool 后通知（消费者按引用比较不误判结构变化）；
 *    · 结构变化才新建整份快照（唯一一次对象字面量），空 models/permissions 复用常量数组，
 *      queue / inboxSteering 按输入引用缓存复用，不再每 16ms 分配新数组；
 *    · desktopConversationLiveSnapshot() 对同一快照的等值 live 字段复用上次包装对象。
 * 2. DesktopDockChatPane.ets
 *    · 右坞外壳 DesktopDockChatPane 不再持有 @State live，快照回调只把结构快照写入自身
 *      @State snapshot，live 经 DesktopDockLiveChannel 推给会话面板宿主；
 *    · 会话面板宿主 DesktopDockConversationHost 持唯一 @State live，同值不写；其 build 仅传
 *      稳定引用（无常量级内联箭头闭包、menuOptions 缓存、无附件 filter/重建分配），
 *      结构/输入 @Prop 仍驱动面板刷新，桥接对象只创建一次并保留原回调语义；
 *    · release/syncVisibility 清理通道 live；attach/detach 生命周期完整。
 *
 * 用法：
 *   node tools/check-conversation-perf-r23.mjs
 *   node tools/check-conversation-perf-r23.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  conversation: 'entry/src/main/ets/desktop/DesktopConversation.ets',
  dock: 'entry/src/main/ets/desktop/DesktopDockChatPane.ets'
};

function readText(rel) {
  return readFileSync(resolve(ROOT, rel), 'utf8').replaceAll('\r\n', '\n');
}

/** 取 prefix 起第一个 `{` 的配对块（含花括号），跳过字符串与注释。 */
function braceBlock(text, prefix) {
  const start = text.indexOf(prefix);
  if (start < 0) return '';
  let i = text.indexOf('{', start);
  if (i < 0) return '';
  const from = i;
  let depth = 0;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i++;
        i++;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(from, i + 1);
    }
  }
  return '';
}

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

/** 与 check-streaming-performance-4 相同的窄 live 切片（接口 + 纯函数），用于运行时等值复用校验。 */
function loadLiveFunctions(conversationText) {
  const from = conversationText.indexOf('export interface DesktopConversationLiveSnapshot');
  const to = conversationText.indexOf('interface DraftRequest {');
  if (from < 0 || to <= from) throw new Error('找不到 live 快照切片');
  const code = stripTypeScriptTypes(conversationText.slice(from, to).replace(/\bexport\s+/g, ''), { mode: 'strip' });
  return runInNewContext(code + '\n({ desktopConversationLiveSnapshot, sameDesktopConversationLiveSnapshot, desktopConversationStructureChanged });', {});
}

/** 提取真实 publish/publishQueue/publishInboxSteering 方法，在 mock this 上运行（无类型、无 Harmony 依赖）。 */
function loadPublishHarness(conversationText) {
  const helperStart = conversationText.indexOf('private publishQueue(echoes: DesktopSubmissionEcho[]');
  const publishBlock = braceBlock(conversationText, 'private publish(): void {');
  if (helperStart < 0 || !publishBlock) throw new Error('找不到 publish 方法');
  const publishEnd = conversationText.indexOf(publishBlock) + publishBlock.length;
  const methods = conversationText.slice(helperStart, publishEnd);
  const code = stripTypeScriptTypes('class Harness {\n' + methods + '\n}', { mode: 'strip' });
  const calls = { queue: 0, merge: 0 };
  const sandbox = {
    clearTimeout: () => {},
    ConnectionState: { CONNECTING: 0, DISCONNECTED: 1 },
    EMPTY_MODEL_OPTIONS: [],
    EMPTY_PERMISSION_OPTIONS: [],
    desktopVisiblePromptQueue: (rows, echoes, sending) => {
      calls.queue++;
      return rows.slice();
    },
    desktopMergeInboxSteering: (pending, echoes) => {
      calls.merge++;
      return pending.length === 0 ? undefined : pending.concat(echoes);
    }
  };
  const Harness = runInNewContext(code + '\n; Harness;', sandbox);
  return { Harness, calls };
}

function createConversation(harness) {
  const h = new harness.Harness();
  const notified = [];
  const stable = () => {};
  const transcriptTurns = [];
  const submissionEchoes = [];
  const permissionEntries = [];
  const chatUsageStats = { inputTokens: 0 };
  const state = {
    transcript: [],
    partial: '',
    liveAttempt: { blocks: [] },
    modelCatalog: undefined,
    model: undefined,
    submissionEchoes,
    transcriptTurns,
    permissions: permissionEntries
  };
  Object.assign(h, {
    sessionId: 's1',
    closed: false,
    streamPresentationTimer: 9,
    hostHome: '',
    sending: new Map(),
    nextStepSteering: [],
    queue: { rows: [] },
    echoes: { forSession: () => state.submissionEchoes },
    transcriptTimeline: { turns: () => state.transcriptTurns },
    connection: { getState: () => 9, getHostHome: () => '/home/u' },
    sessionDirectory: { value: () => '/work' },
    partialActionCardFilter: { filter: (text) => text },
    activeAssistantPresentation: () => state.liveAttempt,
    chatUsage: { stats: () => chatUsageStats },
    trajectory: { version: () => 1 },
    pendingPromptSubmissions: { has: () => false },
    composerProjection: { todos: undefined, pressure: undefined, breakdown: undefined },
    goals: { goal: undefined },
    feedback: { rows: [], loadFailed: false },
    actionCards: { cards: [] },
    team: { view: undefined, modelReady: false, lastModelUsed: undefined },
    canContinue: () => false,
    listener: (snapshot) => notified.push(snapshot),
    loadTurnHistory: stable,
    readTrajectory: stable,
    readApprovalCommand: stable,
    readQuestionHistory: stable,
    retryHistoryRepair: stable,
    loadPermissionCatalog: stable,
    transcript: state.transcript,
    partial: state.partial,
    liveAssistantCommit: undefined,
    preparingTool: '',
    turnOutline: [],
    compactUsage: false,
    stopSequenceMs: 0,
    transcriptPolicy: undefined,
    promptSending: false,
    trajectoryRevision: 1,
    trajectoryHasEarlier: false,
    wasPartialHistory: false,
    historyPaging: false,
    historyError: undefined,
    historyGaps: [],
    loading: false,
    hasEarlier: false,
    running: false,
    waitingForInput: false,
    runningPaused: false,
    continuationSequence: -1,
    historyLoaded: true,
    timeline: undefined,
    timelineTree: undefined,
    timelineLinkLost: false,
    timelineCommandOpen: 0,
    receivedTurn: 0,
    modelsLoading: false,
    modelCatalog: undefined,
    model: undefined,
    modelError: '',
    error: '',
    permission: '',
    permissions: state.permissions,
    permissionCatalogVersion: 0,
    permissionCatalogLoading: false,
    permissionCatalogError: '',
    planMode: 'default',
    commands: [],
    commandTask: undefined,
    commandError: '',
    skills: [],
    skillsTask: undefined,
    skillError: '',
    busyEnterSteers: false,
    subagent: undefined,
    subagents: [],
    publishedSnapshot: undefined,
    queueCacheRows: undefined,
    queueCacheEchoes: undefined,
    queueCacheSending: undefined,
    queueCache: undefined,
    steeringCachePending: undefined,
    steeringCacheEchoes: undefined,
    steeringCache: undefined
  });
  return { h, notified, state };
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const conv = (t[FILES.conversation] ?? '').replaceAll('\r\n', '\n');
  const dockFile = (t[FILES.dock] ?? '').replaceAll('\r\n', '\n');

  // ── 1. DesktopConversation.ets：publish 等值短路 / 引用复用 / 缓存 ──
  {
    const publish = braceBlock(conv, 'private publish(): void {');
    need(publish.length > 0, '✗ conversation：找不到 publish()');
    if (publish.length > 0) {
      need(!/this\.listener\(\s*\{/.test(publish),
        '✗ conversation：publish 仍每次分配整份快照对象字面量传给 listener（旧每次分配）');
      need(publish.includes('const next: DesktopConversationSnapshot = {') &&
        publish.includes('this.publishedSnapshot = next;') && publish.includes('this.listener(next);'),
        '✗ conversation：结构变化路径未复用 publishedSnapshot 记录新快照');
      need((publish.match(/this\.listener\(/g) ?? []).length === 2 &&
        publish.includes('this.listener(previous);') && publish.includes('previous.partial = partial;') &&
        publish.includes('previous.liveAttempt = liveAttempt;') &&
        publish.includes('previous.liveAssistantCommit = this.liveAssistantCommit;') &&
        publish.includes('previous.preparingTool = this.preparingTool;'),
        '✗ conversation：仅 live 变化时未复用同一快照引用（旧每次分配新快照）');
      need(publish.includes('if (previous !== undefined && previous.coldPaint === undefined && previous.sessionId === this.sessionId &&'),
        '✗ conversation：publish 缺少与上次快照的结构等值比较（旧等值不短路）');
      need(/if \(previous\.partial === partial && previous\.liveAttempt === liveAttempt &&\s*previous\.liveAssistantCommit === this\.liveAssistantCommit && previous\.preparingTool === this\.preparingTool\) \{[\s\S]{0,220}?return;/.test(publish),
        '✗ conversation：live 字段等值未短路返回（旧等值不短路，仍通知/分配）');
      const liveBranch = slice(publish, '// 仅 live 字段变化', ['this.listener(previous);']);
      need(liveBranch.length > 0 && liveBranch.includes('return;') === false &&
        liveBranch.includes('previous.partial = partial;'),
        '✗ conversation：live-only 分支结构异常（应原位更新 live 字段后通知同一引用）');
      need(!/:\s*\[\]/.test(publish) && !/\?\?\s*\[\]/.test(publish),
        '✗ conversation：publish 仍每拍新建空数组字面量（旧每次分配）');
      need(publish.includes('const models = this.modelCatalog?.models ?? EMPTY_MODEL_OPTIONS;') &&
        publish.includes('const permissions = this.permission.length > 0 ? this.permissions : EMPTY_PERMISSION_OPTIONS;'),
        '✗ conversation：空 models/permissions 未复用常量数组（旧每次分配）');
      need(publish.includes('const queue = this.publishQueue(submissionEchoes, sending);') &&
        publish.includes('const inboxSteering = this.publishInboxSteering(submissionEchoes);'),
        '✗ conversation：queue/inboxSteering 未走缓存复用');
    }
    const queueFn = braceBlock(conv, 'private publishQueue(echoes: DesktopSubmissionEcho[]');
    need(queueFn.includes('this.queueCacheRows === rows') && queueFn.includes('this.queueCacheEchoes === echoes') &&
      queueFn.includes('this.queueCacheSending === sending') && queueFn.includes('return cached;'),
      '✗ conversation：publishQueue 缺少按输入引用的缓存短路（每拍重建数组）');
    const steeringFn = braceBlock(conv, 'private publishInboxSteering(echoes: DesktopSubmissionEcho[]');
    need(steeringFn.includes('if (this.nextStepSteering.length === 0)') && steeringFn.includes('this.steeringCachePending === this.nextStepSteering') &&
      steeringFn.includes('this.steeringCacheEchoes === echoes'),
      '✗ conversation：publishInboxSteering 缺少空/同输入短路缓存');
    const liveFn = braceBlock(conv, 'export function desktopConversationLiveSnapshot(');
    need(liveFn.includes('desktopLiveSnapshotCache.get(snapshot)') && liveFn.includes('return cached;') &&
      liveFn.includes('desktopLiveSnapshotCache.set(snapshot, next);'),
      '✗ conversation：desktopConversationLiveSnapshot 缺少等值包装复用缓存（每帧新建包装）');
    need(conv.includes('this.publishedSnapshot = undefined;') && conv.includes('this.queueCache = undefined;'),
      '✗ conversation：open() 换会话时未清理发布缓存');
  }

  // ── 2. 运行时：真实 publish / live 包装函数 ──
  {
    try {
      const live = loadLiveFunctions(conv);
      const snap = { sessionId: 's1', partial: 'a', liveAttempt: undefined, liveAssistantCommit: undefined, preparingTool: '' };
      const first = live.desktopConversationLiveSnapshot(snap);
      const again = live.desktopConversationLiveSnapshot(snap);
      need(first === again, '✗ runtime：desktopConversationLiveSnapshot 等值未复用同一包装（每帧新建）');
      snap.partial = 'ab';
      const changed = live.desktopConversationLiveSnapshot(snap);
      need(changed !== first && changed.partial === 'ab',
        '✗ runtime：desktopConversationLiveSnapshot 内容变化未返回新包装');
      need(live.desktopConversationLiveSnapshot(snap) === changed,
        '✗ runtime：desktopConversationLiveSnapshot 变化后再次读取未复用新包装');
    } catch (error) {
      need(false, `✗ runtime：live 快照函数无法装载：${error.message}`);
    }

    try {
      const harness = loadPublishHarness(conv);
      const { h, notified, state } = createConversation(harness);
      h.publish();
      need(notified.length === 1, `✗ runtime：首次 publish 未通知（${notified.length}）`);
      const firstSnapshot = notified[0];
      need(firstSnapshot !== undefined && firstSnapshot.models.length === 0 && firstSnapshot.permissions.length === 0,
        '✗ runtime：首次快照字段异常');
      const queueCallsAfterFirst = harness.calls.queue;

      // 等值短路：无任何变化再发布
      h.publish();
      need(notified.length === 1, '✗ runtime：内容未变的 publish 仍通知 listener（旧等值不短路）');
      need(harness.calls.queue === queueCallsAfterFirst,
        '✗ runtime：内容未变仍重建 queue 数组（缓存未命中）');

      // 仅 live 变化：同一快照引用原位更新 live 字段
      h.partial = 'hello';
      state.liveAttempt = { blocks: [{ text: 'hello' }] };
      h.publish();
      need(notified.length === 2, '✗ runtime：live 变化未通知 listener');
      need(notified[1] === firstSnapshot, '✗ runtime：live-only 变化新建了快照对象（未复用同一引用）');
      need(firstSnapshot.partial === 'hello' && firstSnapshot.liveAttempt === state.liveAttempt,
        '✗ runtime：live-only 变化未更新快照上的 live 字段');
      need(harness.calls.queue === queueCallsAfterFirst,
        '✗ runtime：live-only 发布仍重建 queue 数组');
      need(firstSnapshot.models === firstSnapshot.models && firstSnapshot.permissions.length === 0,
        '✗ runtime：live-only 发布破坏空数组语义');

      // 再次等值：相同 live 内容不通知
      h.publish();
      need(notified.length === 2, '✗ runtime：live 内容未变仍通知 listener（旧等值不短路）');

      // 结构变化：新建快照引用，但复用的空数组 / queue / turns / echoes 引用保持
      state.transcript = [{ id: 'row-1' }];
      h.transcript = state.transcript;
      h.publish();
      need(notified.length === 3, '✗ runtime：结构变化未通知 listener');
      const secondSnapshot = notified[2];
      need(secondSnapshot !== firstSnapshot, '✗ runtime：结构变化未新建快照对象');
      need(secondSnapshot.transcript === state.transcript, '✗ runtime：新快照未携带新 transcript');
      need(secondSnapshot.models === firstSnapshot.models && secondSnapshot.permissions === firstSnapshot.permissions,
        '✗ runtime：空 models/permissions 未复用常量数组（旧每次分配）');
      need(secondSnapshot.queue === firstSnapshot.queue, '✗ runtime：queue 输入未变却新建数组（缓存未复用）');
      need(secondSnapshot.transcriptTurns === firstSnapshot.transcriptTurns &&
        secondSnapshot.submissionEchoes === firstSnapshot.submissionEchoes,
        '✗ runtime：未变化派生数组引用被刷新');
      need(secondSnapshot.inboxSteering === undefined, '✗ runtime：空 inboxSteering 语义回归');
      need(harness.calls.queue === queueCallsAfterFirst,
        '✗ runtime：结构变化但 queue 输入未变仍重建数组');

      // 非空 models 变化必须触发新快照
      const modelsA = [{ id: 'm1' }];
      state.modelCatalog = { defaultModel: 'm1', models: modelsA };
      h.modelCatalog = state.modelCatalog;
      h.publish();
      need(notified.length === 4, '✗ runtime：models 变化未通知');
      const thirdSnapshot = notified[3];
      need(thirdSnapshot !== secondSnapshot && thirdSnapshot.models === modelsA,
        '✗ runtime：models 变化未刷新快照');
      const modelsB = [{ id: 'm2' }];
      state.modelCatalog = { defaultModel: 'm2', models: modelsB };
      h.modelCatalog = state.modelCatalog;
      h.publish();
      need(notified.length === 5 && notified[4] !== thirdSnapshot && notified[4].models === modelsB,
        '✗ runtime：models 引用变化未被判为结构变化');
    } catch (error) {
      need(false, `✗ runtime：publish 桩执行失败：${error.message}`);
    }
  }

  // ── 3. DesktopDockChatPane.ets：live 响应式单元与 Dock 外壳隔离 ──
  {
    const hostStart = dockFile.indexOf('struct DesktopDockConversationHost ');
    const dockStart = dockFile.indexOf('export struct DesktopDockChatPane ');
    need(hostStart >= 0 && dockStart > hostStart, '✗ dock：找不到会话面板宿主或 Dock 外壳结构');
    if (hostStart >= 0 && dockStart > hostStart) {
      const host = dockFile.slice(hostStart, dockStart);
      const dock = dockFile.slice(dockStart);
      const channel = slice(dockFile, 'class DesktopDockLiveChannel {', ['@Component']);
      need(channel.includes('attach(') && channel.includes('detach(') && channel.includes('push('),
        '✗ dock：缺少 live 通道 attach/detach/push');

      // Dock 外壳：不再有 @State live，build 不直接构建 Pane
      need(!/@State[^\n]*\blive\b/.test(dock),
        '✗ dock：Dock 外壳仍持有 @State live（旧每 16ms 触发整棵 Dock build）');
      const dockCallback = slice(dock, 'this.binding = this.data?.createDockConversation(', ['(items: DesktopInteraction[])']);
      need(dockCallback.includes('this.liveChannel.push(desktopConversationLiveSnapshot(snapshot));'),
        '✗ dock：快照回调未把 live 推给通道（旧总触发 build 或回退）');
      need(!/this\.live\s*=/.test(dockCallback) && !/this\.live\b(?!Channel)/.test(dock),
        '✗ dock：Dock 外壳快照回调仍写 this.live（旧总触发 build）');
      need((dock.match(/this\.liveChannel\.push\(undefined\);/g) ?? []).length >= 2,
        '✗ dock：release/syncVisibility 未清理通道 live');
      const dockBuild = braceBlock(dock, 'build() {');
      need(dockBuild.includes('DesktopDockConversationHost({') &&
        dockBuild.includes('bridge: this.paneBridge(), liveChannel: this.liveChannel'),
        '✗ dock：Dock build 未把会话面板交给 live 宿主子组件');
      need(!dockBuild.includes('DesktopConversationPane('),
        '✗ dock：Dock build 直接构建 DesktopConversationPane（旧整棵 Dock build）');
      need(dock.includes('private readonly liveChannel: DesktopDockLiveChannel = new DesktopDockLiveChannel();') &&
        dock.includes('const cached = this.paneBridgeCache;\n    if (cached !== undefined) { return cached; }'),
        '✗ dock：live 通道/桥未在 Dock 实例级复用');
      need(dock.includes('private removeAttachment(receipt: string): void {') &&
        dock.includes('this.attachments = this.attachments.filter('),
        '✗ dock：附件移除行为未保留在 Dock 方法内');

      // 宿主组件：唯一 @State live + 同值短路 + 稳定回调 + build 零闭包分配
      need(host.includes('@State private live?: DesktopConversationLiveSnapshot = undefined;'),
        '✗ dock：Host 缺少唯一 @State live 局部响应式单元');
      need(host.includes("this.liveChannel?.attach(this.receiveLive);") &&
        host.includes("this.liveChannel?.detach(this.receiveLive);"),
        '✗ dock：Host 未在 aboutToAppear/Disappear 绑定/解绑 live 通道');
      const receiveLive = braceBlock(host, 'private readonly receiveLive = ');
      need(receiveLive.includes('sameDesktopConversationLiveSnapshot(this.live, live)') &&
        receiveLive.includes('live.sessionId !== snapshot.sessionId'),
        '✗ dock：Host live 写入缺少同值短路/会话隔离（每帧写 @State）');
      const hostBuild = braceBlock(host, 'build() {');
      need(hostBuild.includes('DesktopConversationPane({') && hostBuild.includes('embedded: true') &&
        hostBuild.includes('live: this.live') && hostBuild.includes('snapshot: this.paneSnapshot()'),
        '✗ dock：Host build 未按原契约渲染 DesktopConversationPane（snapshot+live）');
      need(!hostBuild.includes('=>'),
        '✗ dock：Host build 仍内联箭头回调（每帧重建闭包，未收敛）');
      need(!hostBuild.includes('desktopMenuOptions(') && hostBuild.includes('menuOptions: this.menuOptions,'),
        '✗ dock：Host build 每帧重建 menuOptions（未缓存）');
      need(!hostBuild.includes('.filter('),
        '✗ dock：Host build 仍每帧 filter（附件移除逻辑应在 Dock 方法内）');
      need(host.includes('private readonly menuOptions: MenuOptions = desktopMenuOptions(Placement.BottomLeft);'),
        '✗ dock：Host 未缓存 menuOptions');
      const stableCallbacks = ['openMain', 'onSend', 'onStop', 'onContinue', 'onEarlier', 'onAddAttachment',
        'onDropAttachments', 'onPasteAttachments', 'onRemoveAttachment', 'onOpenImage', 'onReferenceFileAction',
        'onPlanPreview', 'onPlanReviewMounted', 'onOpenCompaction', 'onDecision', 'onAnswer', 'onQuestionProgress',
        'onPlanDecision', 'onExitPlanMode', 'onTeamMode', 'onGoalAction', 'onQueueAction', 'onSteerQueue',
        'onLoadModels', 'onPluginDetails', 'onWeb', 'onCordisWeb', 'onLoadCommands', 'onLoadSkills', 'onCommand',
        'onSelectModel', 'onPermission', 'onSlashPermission', 'onCopyTranscript', 'onExportLog', 'onSessionFeedback',
        'onWarmFeedback', 'onReplyRating', 'onFork'];
      for (const name of stableCallbacks) {
        need(host.includes(`private readonly ${name} = (`),
          `✗ dock：Host 回调 ${name} 不是实例级稳定箭头（每帧重建闭包）`);
      }
      for (const helper of ['paneSnapshot', 'paneInteractions', 'paneDraft', 'paneAttachments',
        'paneReferenceOffer', 'paneTypography', 'paneSessionTitleActions', 'paneSessionOpenInApp', 'paneSummaries']) {
        need(host.includes(`private ${helper}():`), `✗ dock：Host 缺少 ${helper}() 原始引用桥接/依赖读取`);
      }
      for (const trigger of ['snapshot', 'interactions', 'draft', 'attachments', 'referenceOffer', 'summaries',
        'typography', 'sessionTitleActions', 'sessionOpenInApp', 'target', 'title', 'directory', 'appearance',
        'locale', 'busy', 'stopping', 'forking', 'replyForkAllowed', 'exportingLog', 'problem']) {
        need(new RegExp(`@Prop ${trigger}[:?]`).test(host), `✗ dock：Host 缺少 @Prop ${trigger} 刷新触发源`);
      }
      const bridgeFn = slice(dock, 'private paneBridge(): DesktopDockPaneBridge {', ['build() {']);
      need(bridgeFn.includes('snapshot: (): DesktopConversationSnapshot | undefined => this.snapshot') &&
        bridgeFn.includes('run: (operation:') && bridgeFn.includes('binding: (): DesktopDockConversation | undefined => this.binding'),
        '✗ dock：桥接对象缺少关键原始状态/回调映射');
      need(hostBuild.includes('onSettledKeyboardLink: this.bridge?.settledKeyboardLink(),'),
        '✗ dock：Host build 未按每个渲染轮次取键盘链接回调（焦点语义）');
    }
  }

  return problems;
}

async function judgeAll(texts) {
  return judge(texts);
}

function mutate(texts, file, from, to) {
  const src = texts[file];
  if (typeof src !== 'string') return undefined;
  const at = src.indexOf(from);
  if (at < 0) return undefined;
  if (src.indexOf(from, at + from.length) >= 0) return undefined;
  const next = { ...texts };
  next[file] = src.slice(0, at) + to + src.slice(at + from.length);
  return next;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) texts[rel] = readText(rel);
  const problems = await judgeAll(texts);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error(`\nFAIL conversation-perf-r23：${problems.length} 项问题`);
    process.exit(1);
  }
  console.log('PASS conversation-perf-r23（publish 等值短路/快照与数组复用/包装缓存；右坞 live 下沉宿主避免整棵 Dock build 且 build 零闭包分配）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['旧每次分配：空 models 改回 [] 字面量', FILES.conversation,
        'const models = this.modelCatalog?.models ?? EMPTY_MODEL_OPTIONS;',
        'const models = this.modelCatalog?.models ?? [];', /每次分配|空数组|EMPTY_MODEL_OPTIONS|models/],
      ['旧每次分配：空 permissions 改回 [] 字面量', FILES.conversation,
        'const permissions = this.permission.length > 0 ? this.permissions : EMPTY_PERMISSION_OPTIONS;',
        'const permissions = this.permission.length > 0 ? this.permissions : [];', /每次分配|空数组|permissions|EMPTY_PERMISSION_OPTIONS/],
      ['旧每次分配：live-only 通知仍新建快照对象', FILES.conversation,
        '      this.listener(previous);',
        '      this.listener({ ...previous });', /同一快照|live-only|复用|每次分配/],
      ['旧每次分配：queue 缓存短路失效', FILES.conversation,
        `    const cached = this.queueCache;
    if (cached !== undefined && this.queueCacheRows === rows && this.queueCacheEchoes === echoes &&
      this.queueCacheSending === sending) {
      return cached;
    }`,
        `    const cached = this.queueCache;
    if (cached !== undefined && false) {
      return cached;
    }`, /queue|缓存|复用/],
      ['旧等值不短路：live 字段等值仍继续通知', FILES.conversation,
        `      if (previous.partial === partial && previous.liveAttempt === liveAttempt &&
        previous.liveAssistantCommit === this.liveAssistantCommit && previous.preparingTool === this.preparingTool) {
        // R23-5：等值短路——不新建快照/包装，不通知 listener（避免无意义重绘与分配）。
        return;
      }`,
        `      if (false) {
        return;
      }`, /短路|未通知|listener/],
      ['旧等值不短路：结构等值比较被绕过（每拍新建快照）', FILES.conversation,
        'if (previous !== undefined && previous.coldPaint === undefined && previous.sessionId === this.sessionId &&',
        'if (false && previous !== undefined && previous.coldPaint === undefined && previous.sessionId === this.sessionId &&',
        /结构|等值|同一快照|复用|new|新建/],
      ['旧等值不短路：live 包装缓存失效', FILES.conversation,
        `  const cached = desktopLiveSnapshotCache.get(snapshot);
  if (cached !== undefined && cached.sessionId === snapshot.sessionId && cached.partial === snapshot.partial &&
    cached.liveAttempt === snapshot.liveAttempt && cached.liveAssistantCommit === snapshot.liveAssistantCommit &&
    cached.preparingTool === snapshot.preparingTool) {
    return cached;
  }`,
        '', /live|包装|复用|等值/],
      ['旧总触发 build：Dock 外壳恢复 @State live', FILES.dock,
        '@State private snapshot?: DesktopConversationSnapshot = undefined;',
        '@State private snapshot?: DesktopConversationSnapshot = undefined;\n  @State private live?: DesktopConversationLiveSnapshot = undefined;',
        /Dock|@State live|整棵/],
      ['旧总触发 build：快照回调仍写 Dock 的 this.live', FILES.dock,
        'this.liveChannel.push(desktopConversationLiveSnapshot(snapshot));',
        'this.live = desktopConversationLiveSnapshot(snapshot);', /liveChannel|this\\.live|Dock/],
      ['旧总触发 build：Dock build 直接构建 ConversationPane', FILES.dock,
        'DesktopDockConversationHost({\n          bridge: this.paneBridge(), liveChannel: this.liveChannel,',
        'DesktopConversationPane({\n          snapshot: this.snapshot, live: undefined, embedded: true,',
        /Host|子组件|Dock/],
      ['未收敛：Host build 恢复内联箭头闭包', FILES.dock,
        '      onLink: this.onLink,',
        '      onLink: (href: string): void => { this.bridge?.actions()?.openLink(href); },',
        /闭包|箭头|Host build/],
      ['未收敛：Host build 每帧重建 menuOptions', FILES.dock,
        'menuOptions: this.menuOptions,',
        'menuOptions: desktopMenuOptions(Placement.BottomLeft),', /menuOptions|缓存/],
      ['Host live 写入缺少同值短路', FILES.dock,
        'if (!sameDesktopConversationLiveSnapshot(this.live, live)) { this.live = live; }',
        'this.live = live;', /同值|sameDesktopConversationLiveSnapshot|Host/],
      ['Host 未绑定 live 通道', FILES.dock,
        '    this.liveChannel?.attach(this.receiveLive);',
        '', /attach|通道|Host/],
      ['焦点轮次语义回退：键盘链接回调被静态缓存', FILES.dock,
        'onSettledKeyboardLink: this.bridge?.settledKeyboardLink(),',
        'onSettledKeyboardLink: this.settledKeyboardLinkStable,', /settledKeyboardLink|键盘链接|焦点/]
    ];
    let bad = 0;
    for (const [name, file, from, to, expect] of mutations) {
      const next = mutate(texts, file, from, to);
      if (next === undefined) {
        console.log(`  FAIL 自检变异未命中：${name}`);
        bad++;
        continue;
      }
      const hit = await judgeAll(next);
      if (hit.length === 0 || !hit.some((p) => expect.test(p))) {
        console.log(`  FAIL 自检未判红：${name}（${hit.join('；') || '无问题'}）`);
        bad++;
      } else {
        console.log(`  ok   ${name}`);
      }
    }
    if (bad > 0) {
      console.error(`✗ 自检失败：${bad} / ${mutations.length}`);
      process.exit(1);
    }
    console.log(`自检通过（${mutations.length} 个变异体全部判红）`);
  }
}