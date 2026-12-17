// R26-3 主区流式 live 重建/闭包收敛门禁（不改现有 gate / gates.yml）。
// 验证：Workspace live-only 拍不写页面 @State / 不跑静态派生 / 不每拍 syncDraftSend；
// Host build 无内联箭头闭包与每拍菜单分配；结构 props 仍经 @Prop + 缓存原始引用刷新；等值 live 不触发 build。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const workspacePath = path.join(root, 'entry/src/main/ets/pages/DesktopWorkspace.ets');
const panePath = path.join(root, 'entry/src/main/ets/desktop/DesktopConversationPane.ets');
const workspace = fs.readFileSync(workspacePath, 'utf8');
const pane = fs.readFileSync(panePath, 'utf8');

function braceBlock(text, prefix) {
  const start = text.indexOf(prefix);
  assert.ok(start >= 0, '找不到片段：' + prefix);
  const open = text.indexOf('{', start + prefix.length - 1);
  assert.ok(open >= 0, '片段缺少 {：' + prefix);
  let depth = 0;
  let i = open;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') { i++; }
        i++;
      }
      i++;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') { i++; }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      assert.ok(end > i, '注释未闭合');
      i = end + 1;
      continue;
    }
    if (ch === '{') { depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
    i++;
  }
  assert.fail('花括号未闭合：' + prefix);
}

function methodBlock(text, prefix) {
  return braceBlock(text, prefix);
}

function structBlock(text, prefix) {
  return braceBlock(text, prefix);
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function validateWorkspaceLiveCallback(ws) {
  const callback = sliceCallback(ws);
  const earlyStart = callback.indexOf('if (sameSession && !desktopConversationStructureChanged(previousChat, snapshot)) {');
  assert.ok(earlyStart >= 0, '缺少结构未变 early-out');
  const early = braceBlock(callback.slice(earlyStart), 'if (sameSession && !desktopConversationStructureChanged(previousChat, snapshot)) ');
  assert.ok(early.includes('this.mainPaneLiveChannel.push(live);'), 'live-only 拍必须走窄 live 通道直推 Host');
  assert.ok(early.includes('this.mainPaneSeedOwnershipChanged(previousLive, live)'),
    'live-only 拍必须只在种子所有权可能翻转时回结构路径');
  const seedStart = early.indexOf('if (seedOwnershipChanged) {');
  assert.ok(seedStart >= 0, '缺少种子所有权翻转守卫');
  const seedGuard = braceBlock(early.slice(seedStart), 'if (seedOwnershipChanged) ');
  assert.ok(seedGuard.includes('this.chatLive = live;'), '种子所有权翻转时必须写结构镜像触发一次刷新');
  assert.ok(seedGuard.includes('this.syncDraftSend();'), '种子所有权翻转时必须同步草稿发送协调器');
  const normal = early.replace(seedGuard, '');
  const stripped = stripComments(normal);
  assert.ok(!/this\.chatLive\s*=/.test(stripped), '普通 live-only 拍不得写页面 @State chatLive');
  assert.ok(!/this\.chat\s*=/.test(stripped), 'live-only 拍不得重写结构快照 @State chat');
  assert.ok(!/this\.syncDraftSend\(\)/.test(stripped), '普通 live-only 拍不得每拍 syncDraftSend');
  const forbidden = [
    /this\.workbenchSnapshot\(/, /this\.workbenchSessionTitleActions\(/, /this\.workbenchSessionOpenInApp\(/,
    /this\.workbenchHeroOptionsAvailable\(/, /this\.workbenchAssistantActionsAvailable\(/,
    /this\.workbenchTitle\(/, /this\.workbenchDraft\(/, /desktopMenuOptions\(/,
    /this\.mainPaneHandlers\(/, /this\.mainPaneBridge\(/
  ];
  for (const pattern of forbidden) {
    assert.ok(!pattern.test(stripped), '普通 live-only 拍仍运行静态派生/菜单：' + pattern);
  }
  const beforeEarly = callback.slice(0, earlyStart);
  assert.ok(/this\.latestChatLive\s*=\s*live;/.test(beforeEarly), 'latestChatLive 必须在 early-out 之前更新');
  const seedOwns = methodBlock(ws, 'private workbenchSeedOwns(sessionId: string): boolean {');
  assert.ok(seedOwns.includes('this.chatLive?.sessionId === sessionId'), 'workbenchSeedOwns 保留结构镜像回退');
  assert.ok(seedOwns.includes('this.latestChatLive?.sessionId === sessionId'), 'workbenchSeedOwns 必须读取最新窄 live');
  assert.ok(seedOwns.includes('live.partial.length > 0'), 'workbenchSeedOwns 必须识别窄 live partial');
}

function sliceCallback(ws) {
  const start = ws.indexOf('}, (snapshot: DesktopConversationSnapshot): void => {');
  assert.ok(start >= 0, '找不到快照回调');
  const end = ws.indexOf('}, (items: DesktopInteraction[]): void => {', start);
  assert.ok(end > start, '找不到快照回调结束');
  return ws.slice(start, end);
}

function validateWorkspaceHostBuilding(ws) {
  const sessionStart = ws.indexOf('private SessionContent() {');
  assert.ok(sessionStart >= 0, '缺少 SessionContent');
  const start = ws.indexOf('DesktopMainConversationHost({', sessionStart);
  assert.ok(start >= 0, 'SessionContent 未挂载主区 Host');
  const end = ws.indexOf('\n          })', start);
  assert.ok(end > start, 'SessionContent Host 调用未闭合');
  const call = ws.slice(start, end);
  for (const fragment of [
    'handlers: this.mainPaneHandlers(),', 'bridge: this.mainPaneBridge(),', 'liveChannel: this.mainPaneLiveChannel,',
    'snapshot: this.mainPaneSnapshot(),', 'live: this.chatLive,',
    'sessionTitleActions: this.mainPaneSessionTitleActions(),',
    'sessionOpenInApp: this.mainPaneSessionOpenInApp(),', 'draft: this.mainPaneDraft(),',
    'heroOptionsAvailable: this.workbenchHeroOptionsAvailable(),'
  ]) {
    assert.ok(call.includes(fragment), 'SessionContent Host 参数缺少：' + fragment);
  }
  assert.ok(!call.includes('=>'), 'SessionContent 的 Host 参数不得含内联箭头闭包');
  for (const forbidden of ['desktopMenuOptions(', 'workbenchDraftWriter(', 'mainComposerActionGuard(']) {
    assert.ok(!call.includes(forbidden), 'SessionContent 不得每拍重建：' + forbidden);
  }

  const handlers = methodBlock(ws, 'private mainPaneHandlers(): DesktopMainPaneHandlers {');
  assert.ok(handlers.includes('const cached = this.mainPaneHandlersCache;'), 'handlers 必须检查实例缓存');
  assert.ok(handlers.includes('if (cached !== undefined) { return cached; }'), 'handlers 必须复用同一实例');
  assert.ok(handlers.includes('this.mainPaneHandlersCache = handlers;'), 'handlers 必须写回实例缓存');
  for (const key of ['onStop:', 'onSend:', 'onDraft:', 'composerActionAllowed:', 'onRemoveAttachment:']) {
    assert.ok(handlers.includes(key), 'handlers 缺少回调：' + key);
  }
  assert.ok(handlers.includes('onSessionPanelBackChanged: (dismiss: (() => void) | undefined): void => { this.sessionPanelBack = dismiss; },'),
    '会话面板返回回调契约被破坏');

  const bridge = methodBlock(ws, 'private mainPaneBridge(): DesktopMainPaneBridge {');
  assert.ok(bridge.includes('if (cached !== undefined) { return cached; }'), 'bridge 必须实例级复用');
  assert.ok(!/workbench[A-Z]/.test(bridge), 'bridge 不得在 live 拍运行 Workspace 派生函数');
  assert.ok(!/desktopMenuOptions\(/.test(bridge), 'bridge 不得重建菜单选项');
  assert.ok(!/workbenchDraft\(/.test(bridge), 'bridge 不得重建草稿');
  assert.ok(!/\.some\(|\.filter\(|\.map\(|\.find\(/.test(bridge), 'bridge 不得每拍遍历数组');
  for (const fragment of [
    'snapshot: (): DesktopConversationSnapshot | undefined => this.mainPaneSnapshotCache,',
    'sessionTitleActions: (): MenuElement[] => this.mainPaneTitleActionsCache,',
    'draft: (): DesktopComposerDraft => this.mainPaneDraftCache,'
  ]) {
    assert.ok(bridge.includes(fragment), 'bridge 必须只返回构建期缓存：' + fragment);
  }
  for (const [name, field] of [
    ['mainPaneSnapshot', 'this.mainPaneSnapshotCache = value;'],
    ['mainPaneTitle', 'this.mainPaneTitleCache = value;'],
    ['mainPaneSessionTitleActions', 'this.mainPaneTitleActionsCache = value;'],
    ['mainPaneSessionOpenInApp', 'this.mainPaneOpenInAppCache = value;'],
    ['mainPaneDraft', 'this.mainPaneDraftCache = value;']
  ]) {
    const block = methodBlock(ws, 'private ' + name + '(');
    assert.ok(block.includes(field), name + ' 必须把结构派生写入桥缓存');
  }
}

function validateHost(ws) {
  const hostStart = ws.indexOf('struct DesktopMainConversationHost {');
  assert.ok(hostStart >= 0, '缺少主区 Host 组件');
  const host = structBlock(ws.slice(hostStart), 'struct DesktopMainConversationHost ');
  const buildStart = host.indexOf('build() {');
  assert.ok(buildStart >= 0, 'Host 缺少 build()');
  const build = braceBlock(host.slice(buildStart), 'build() ');
  assert.ok(host.includes("@Prop @Watch('onLiveMirrorChanged') live: DesktopConversationLiveSnapshot | undefined = undefined;"),
    'Host 缺少结构 live 镜像 @Prop');
  assert.ok(host.includes('@State private liveState: DesktopConversationLiveSnapshot | undefined = undefined;'),
    'Host 必须持唯一高频 @State liveState');
  assert.ok(host.includes('this.liveChannel?.attach(this.receiveLive);'), 'Host 挂载时必须接入窄通道');
  assert.ok(host.includes('this.liveChannel?.detach(this.receiveLive);'), 'Host 卸载时必须摘除窄通道');
  assert.ok(host.includes('sameDesktopConversationLiveSnapshot(current, live)'), 'Host 窄通道必须等值短路');
  assert.ok(host.includes('private onLiveMirrorChanged(): void {'), 'Host 必须监听结构 live 镜像变化');
  assert.ok(build.includes('snapshot: this.paneSnapshot(),'), 'Host build 必须传原始结构快照引用');
  assert.ok(build.includes('live: this.paneLive(),'), 'Host build 只把窄 live 切片交给 Pane');
  assert.ok(build.includes('menuOptions: this.menuOptions,'), 'Host menuOptions 必须复用实例级常量');
  assert.ok(build.includes('onStop: this.handlers.onStop,'), 'Host 回调必须复用稳定 handlers');
  assert.ok(build.includes('onDraft: this.handlers.onDraft,'), 'Host 草稿写回必须复用稳定 handler');
  assert.ok(build.includes('composerActionAllowed: this.handlers.composerActionAllowed,'),
    'Host 发送守卫必须复用稳定 handler');
  assert.ok(!build.includes('=>'), 'Host build 内不得创建内联箭头闭包');
  assert.ok(!build.includes('function '), 'Host build 内不得新建函数');
  assert.ok(!/desktopMenuOptions\(/.test(build), 'Host build 不得每拍重建菜单选项');
  assert.ok(!/workbench[A-Z]/.test(build), 'Host build 不得运行 Workspace 静态派生');
  assert.ok(!/new\s+/.test(build), 'Host build 不得每拍 new 对象');
  assert.ok(!/\.filter\(|\.map\(|\.find\(|\.some\(/.test(build), 'Host build 不得每拍遍历/分配数组');
  assert.equal((host.match(/private readonly menuOptions: MenuOptions = desktopMenuOptions\(Placement\.TopLeft\);/g) ?? []).length, 1,
    'Host 菜单选项必须实例字段只创建一次');
  const paneSnapshot = methodBlock(host, 'private paneSnapshot(): DesktopConversationSnapshot | undefined {');
  assert.ok(paneSnapshot.includes('const local = this.snapshot;'), 'Host paneSnapshot 必须先读 @Prop 登记依赖');
  assert.ok(paneSnapshot.includes('return this.bridge?.snapshot() ?? local;'), 'Host paneSnapshot 再返回缓存原始引用');
}

function validatePane(pn) {
  assert.ok(pn.includes("@Prop @Watch('onLiveSnapshotChanged') live: DesktopConversationLiveSnapshot | undefined = undefined;"),
    'Pane 缺少窄 live @Prop @Watch');
  const liveCurrent = methodBlock(pn, 'private liveSnapshotCurrent(): DesktopConversationLiveSnapshot | undefined {');
  assert.ok(liveCurrent.includes('live.sessionId === snapshot.sessionId'), 'Pane 窄 live 会话校验被破坏');
  const onLive = methodBlock(pn, 'private onLiveSnapshotChanged(): void {');
  assert.ok(onLive.includes('const liveState = this.liveSnapshotCurrent();'), 'Pane live 回调必须读取窄 live');
  assert.ok(onLive.includes('if (!liveChanged && partial === this.partial && preparing === this.preparing)'),
    'Pane live 回调等值短路契约被破坏');
  const onSnap = methodBlock(pn, 'private onSnapshotChanged(): void {');
  assert.ok(onSnap.includes('const commit = this.currentLiveAssistantCommit();'), 'Pane 结构刷新仍须读取窄通道 commit');
}

function validateRuntime(ws) {
  const channel = methodBlock(ws, 'class DesktopMainLiveChannel {');
  const streamingStart = ws.indexOf('function desktopMainLiveStreaming(');
  assert.ok(streamingStart >= 0, '缺少 desktopMainLiveStreaming');
  const streaming = braceBlock(ws.slice(streamingStart), 'function desktopMainLiveStreaming(');
  const source = stripTypeScriptTypes(channel + '\n' + streaming +
    '\n;({ DesktopMainLiveChannel, desktopMainLiveStreaming })', { mode: 'strip' });
  const mod = vm.runInNewContext(source, {});
  const seen = [];
  const a = (live) => { seen.push(['a', live]); };
  const b = (live) => { seen.push(['b', live]); };
  const channelMod = new mod.DesktopMainLiveChannel();
  channelMod.push({ sessionId: 's', partial: 'x' });
  assert.equal(seen.length, 0, '无订阅者时 push 不得执行任何回调');
  channelMod.attach(a);
  const live = { sessionId: 's', partial: 'a' };
  channelMod.push(live);
  assert.deepEqual(seen, [['a', live]]);
  channelMod.attach(b);
  channelMod.push(undefined);
  assert.equal(seen.length, 2, '重挂后只应通知最新 sink');
  assert.equal(seen[1][0], 'b');
  channelMod.detach(a);
  channelMod.push(live);
  assert.equal(seen.length, 3, '旧 sink detach 不得摘掉新 sink');
  channelMod.detach(b);
  channelMod.push(live);
  assert.equal(seen.length, 3, 'detach 后不得再通知');
  assert.equal(mod.desktopMainLiveStreaming(undefined, 's'), false);
  assert.equal(mod.desktopMainLiveStreaming({ sessionId: 'o', partial: 'x' }, 's'), false);
  assert.equal(mod.desktopMainLiveStreaming({ sessionId: 's', partial: '' }, 's'), false);
  assert.equal(mod.desktopMainLiveStreaming({ sessionId: 's', partial: 't' }, 's'), true);
  assert.equal(mod.desktopMainLiveStreaming({ sessionId: 's', partial: '', liveAttempt: { blocks: [{ text: 'b' }] } }, 's'), true);
}

function checkAll(ws, pn) {
  validateWorkspaceLiveCallback(ws);
  validateWorkspaceHostBuilding(ws);
  validateHost(ws);
  validatePane(pn);
  validateRuntime(ws);
}

function selfTest() {
  const cases = [
    ['Host build 每拍重建闭包', (ws) => ws.replace('onStop: this.handlers.onStop,', 'onStop: (): void => { this.handlers.onStop(); },')],
    ['SessionContent 每拍重建闭包', (ws) => ws.replace('handlers: this.mainPaneHandlers(),',
      'onStop: (): void => {}, handlers: this.mainPaneHandlers(),')],
    ['live-only 仍跑静态派生', (ws) => ws.replace('this.mainPaneLiveChannel.push(live);',
      'this.mainPaneLiveChannel.push(live); const keep = this.workbenchSessionTitleActions(); void keep;')],
    ['live-only 仍每拍 syncDraftSend', (ws) => ws.replace('this.mainPaneLiveChannel.push(live);',
      'this.mainPaneLiveChannel.push(live); this.syncDraftSend();')],
    ['live-only 仍每拍写 chatLive @State', (ws) => ws.replace('this.mainPaneLiveChannel.push(live);',
      'this.chatLive = live; this.mainPaneLiveChannel.push(live);')],
    ['bridge getter 每拍派生快照', (ws) => ws.replace('snapshot: (): DesktopConversationSnapshot | undefined => this.mainPaneSnapshotCache,',
      'snapshot: (): DesktopConversationSnapshot | undefined => this.workbenchSnapshot(),')],
    ['Host 每拍重建 menuOptions', (ws) => ws.replace('menuOptions: this.menuOptions,',
      'menuOptions: desktopMenuOptions(Placement.TopLeft),')],
    ['handlers 不再实例级复用', (ws) => ws.replace('const cached = this.mainPaneHandlersCache;\n    if (cached !== undefined) { return cached; }', '')],
    ['Host 窄通道去掉等值短路', (ws) => ws.replace('if (!sameDesktopConversationLiveSnapshot(current, live)) { this.liveState = live; }',
      'this.liveState = live;')],
    ['Pane live 回调去掉等值短路', (ws, pn) => [ws, pn.replace(
      'if (!liveChanged && partial === this.partial && preparing === this.preparing) { return; }',
      'if (false) { return; }')]]
  ];
  for (const [name, mutate] of cases) {
    let nextWs = workspace;
    let nextPane = pane;
    const out = mutate(workspace, pane);
    if (Array.isArray(out)) { [nextWs, nextPane] = out; } else { nextWs = out; }
    assert.notEqual(nextWs + nextPane, workspace + pane, '自测变异未生效：' + name);
    let failed = false;
    try {
      checkAll(nextWs, nextPane);
    } catch (_err) {
      failed = true;
    }
    assert.ok(failed, '自测应判红：' + name);
  }
  console.log('check-main-live-rebuild-r26 self-test passed (' + cases.length + ' mutations rejected)');
}

if (process.argv.includes('--self-test')) {
  selfTest();
} else {
  checkAll(workspace, pane);
  console.log('check-main-live-rebuild-r26 passed');
}
