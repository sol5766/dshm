#!/usr/bin/env node
/**
 * 门禁：手机端会话列表隐藏未开始的空白会话（2026-12-27 真机优化）。
 *
 * 覆盖：
 *   1. 协议证据：显式 blank（顶层 / projections.values.sessionListMetadata.blank）、
 *      活动状态 running；字段缺失/未知状态保留，真实会话不按标题误伤；
 *   2. 本地保留：草稿、创建进入、首发后立即出现（本地首发标记与 Host 确认回收）；
 *   3. 列表一致性：搜索、归档、分组计数统一消费过滤后的会话；
 *
 * Usage: node tools/check-mobile-started-sessions.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
function block(source, first, end) {
  const i = source.indexOf(first);
  const j = source.indexOf(end, i);
  assert(i >= 0 && j > i, '找不到片段 ' + first);
  return source.slice(i, j + end.length);
}

function method(source, name) {
  const plain = '  private ' + name + '(';
  const asyncDecl = '  private async ' + name + '(';
  return block(source, source.includes(plain) ? plain : asyncDecl, '\n  }');
}

/** 与 connection/protocol/JsonValue.ets 一致的布尔/对象安全取值。 */
const JSON_HELPERS = `
function isRecord(value) {
  if (value === null || value === undefined) return false;
  if (typeof value !== 'object') return false;
  return !Array.isArray(value);
}
function getBoolean(source, key) {
  if (!isRecord(source)) return undefined;
  const value = source[key];
  return typeof value === 'boolean' ? value : undefined;
}
function getRecord(source, key) {
  if (!isRecord(source)) return undefined;
  const value = source[key];
  return isRecord(value) ? value : undefined;
}
`;

function helperApi(helpersSource) {
  const funcs = ['sessionListBlankFlag', 'sessionHasStartedEvidence', 'sessionIsBlankNotStarted', 'sessionVisibleInMobileList']
    .map((name) => block(helpersSource, 'function ' + name + '(', '\n}'));
  const source = [JSON_HELPERS, ...funcs,
    '({ sessionHasStartedEvidence, sessionIsBlankNotStarted, sessionVisibleInMobileList })'].join('\n');
  return runInNewContext(stripTypeScriptTypes(source), {});
}

function makeItem(id, title, blank, raw, running = false) {
  return {
    id, title, cwd: '/workspace/proj', updatedAt: 100, createdAt: 90,
    running, blank, raw, parentSessionId: '', origin: ''
  };
}

function checkProtocolEvidence(helpersSource) {
  const api = helperApi(helpersSource);
  const visible = (item, locallyStarted = false, hasLocalDraft = false, selectedRunning = false) =>
    api.sessionVisibleInMobileList(item, locallyStarted, hasLocalDraft, selectedRunning);

  // 真实会话：显式非空白；标题为空/回退「新会话」/工作区名都不能误伤
  assert.equal(visible(makeItem('real', '新会话', false, { blank: false, title: '新会话' })), true, '显式非空白真会话必须保留');
  assert.equal(visible(makeItem('proj', 'Alpha', false, { blank: false })), true, '有标题真会话必须保留');
  assert.equal(visible(makeItem('meta-started', '新会话', false,
    { projections: { values: { sessionListMetadata: { blank: false } } } })), true, '只在投影元数据里显式非空白的会话必须保留');
  assert.equal(visible(makeItem('conflict', 'Alpha', true,
    { blank: true, projections: { values: { sessionListMetadata: { blank: false } } } })), true,
    '任一处显式非空白/消息证据优先，不得误伤');

  // 未知状态：字段缺失/类型异常一律保留
  assert.equal(visible(makeItem('unknown', '新会话', false, {})), true, '缺 blank 字段的未知状态必须保留');
  assert.equal(visible(makeItem('unknown-title', 'Alpha', undefined, {})), true, '投影未知且无 raw 证据必须保留');
  assert.equal(visible(makeItem('malformed', 'Alpha', false, { blank: 'yes' })), true, '非布尔 blank 视为未知并保留');
  assert.equal(visible(makeItem('null-meta', 'Alpha', false, { projections: { values: { sessionListMetadata: null } } })), true,
    '空元数据视为未知并保留');

  // 未开始空白：协议显式 blank=true 才隐藏，绝不按标题判断
  assert.equal(visible(makeItem('blank-top', 'Alpha', true, { blank: true, title: 'Alpha' })), false, '顶层 blank 未开始会话必须隐藏');
  assert.equal(visible(makeItem('blank-meta', '新会话', false,
    { projections: { values: { sessionListMetadata: { blank: true } } } })), false, '仅投影元数据 blank 的未开始会话必须隐藏');
  assert.equal(visible(makeItem('blank-title-trap', '真实项目', true, { blank: true })), false, '标题像真实项目也不能保留未开始空白会话');

  // 活动/本地证据覆盖空白
  assert.equal(visible(makeItem('running', 'Alpha', true, { blank: true }, true)), true, 'running 会话必须保留');
  assert.equal(visible(makeItem('raw-running', 'Alpha', true, { blank: true, running: true })), true, 'raw 中活动状态必须保留');
  assert.equal(visible(makeItem('blank-top', 'Alpha', true, { blank: true }), true), true, '刚首发本地标记必须立即保留');
  assert.equal(visible(makeItem('blank-top', 'Alpha', true, { blank: true }), false, true), true, '带本地草稿的空白会话必须保留');
  assert.equal(visible(makeItem('blank-top', 'Alpha', true, { blank: true }), false, false, true), true, '选中运行态空白会话必须保留');

  // 标题不参与判据（辅助函数源码不得读取 title）
  const visibleBody = block(helpersSource, 'function sessionVisibleInMobileList(', '\n}');
  const blankBody = block(helpersSource, 'function sessionIsBlankNotStarted(', '\n}');
  const flagBody = block(helpersSource, 'function sessionListBlankFlag(', '\n}');
  for (const body of [visibleBody, blankBody, flagBody]) {
    assert.equal(body.includes('.title'), false, '可见性判断不得读取标题');
  }
}

function buildShell(shellSource, helpersSource, modelsSource) {
  const helperFuncs = [
    'sessionListBlankFlag', 'sessionHasStartedEvidence', 'sessionIsBlankNotStarted', 'sessionVisibleInMobileList',
    'pathKey', 'workspaceTail', 'isSubagentSession', 'sessionTitle', 'sessionGroupPage'
  ].map((name) => block(helpersSource, 'function ' + name + '(', '\n}'));
  const methods = [
    'workspaceTitleFor', 'findOrCreateGroup', 'effectivePinnedOrder', 'sortGroupSessionsWithPins',
    'groupLimitByKey', 'sessionLocallyStarted', 'sessionLocalDraftExists',
    'rebuildGroups', 'sameSessionGroupRow', 'syncSessionGroupRows'
  ].map((name) => method(shellSource, name));
  const source = [
    JSON_HELPERS,
    ...helperFuncs,
    block(modelsSource, 'class SessionGroupDataSource ', '\n}'),
    block(modelsSource, 'class RowListDataSource<', '\n}'),
    'class Shell {',
    ...methods,
    '}',
    '({ shell: new Shell(), groups: new SessionGroupDataSource() })'
  ].join('\n');
  return runInNewContext(stripTypeScriptTypes(source), {
    SESSION_PAGE_SIZE: 5,
    SESSION_SHOW_ALL: -1,
    DataOperationType: { ADD: 'add', DELETE: 'delete', CHANGE: 'change', RELOAD: 'reload' }
  });
}

function createFixture(shellSource, helpersSource, modelsSource) {
  const runtime = buildShell(shellSource, helpersSource, modelsSource);
  const state = runtime.shell;
  const groups = runtime.groups;
  const sessions = [
    makeItem('real', '新会话', false, { blank: false, title: '新会话' }),
    makeItem('proj', 'Alpha', false, { blank: false }),
    makeItem('unknown', '新会话', false, {}),
    makeItem('blankTop', 'Alpha', true, { blank: true, title: 'Alpha' }),
    makeItem('blankMeta', '新会话', false, { projections: { values: { sessionListMetadata: { blank: true } } } }),
    makeItem('runningBlank', 'Running', true, { blank: true }, true),
    makeItem('archivedBlank', 'Archived', true, { blank: true }),
    {
      ...makeItem('child', 'Gamma', false, { blank: false }),
      parentSessionId: 'real'
    }
  ];
  const workspaceRows = [{ path: '/workspace/proj', title: 'Proj' }];
  const archived = ['archivedBlank'];
  Object.assign(state, {
    tab: 'sessions', detailOpen: false, sessionSearchOpen: true, sessionQueryTimer: -1, sessionFocusTimer: -1,
    sessionQuery: '', appliedSessionQuery: '', groupsVersion: 0, sessionGroups: [], archivedGroups: [],
    showArchived: false, collapsedGroupKeys: [], pendingArchivedIds: [], pendingUnarchivedIds: [],
    sessionGroupSource: groups, groupsVersion: 0, openedGroupCwd: '', openedGroupArchived: false,
    openedGroupCacheKey: '', openedGroupCache: [],
    activeSessionCountValue: 0, archivedSessionCountValue: 0,
    snap: { workspaceRows, sessions, archivedSessionIds: archived, selectedSessionId: '', running: false },
    sessionDrafts: new Map(), composerHost: '', composerSession: '', sessionInput: { text: '' }, sessionHasText: false,
    keyboardOpen: false,
    hub: {
      attachmentDrafts: new Set(),
      attachmentRevision: 0,
      hasMobileAttachmentDraft(id) { return this.attachmentDrafts.has(id); },
      mobileAttachmentDraftRevision() { return this.attachmentRevision; }
    },
    locallyStartedSessions: [],
    lastGroupsSessions: undefined, lastGroupsArchived: undefined, lastGroupsWorkspace: undefined,
    lastGroupsQuery: undefined, lastGroupsOverride: undefined, lastGroupsArchivedKey: undefined, lastGroupsLocalKey: undefined
  });
  const rebuild = () => state.rebuildGroups(state.snap.sessions, state.snap.archivedSessionIds);
  const activeIds = () => {
    const out = [];
    for (let i = 0; i < groups.totalCount(); i++) {
      const group = groups.getData(i);
      for (let j = 0; j < group.rows.totalCount(); j++) out.push(group.rows.getData(j).id);
    }
    return out;
  };
  const archivedIds = () => {
    const out = [];
    for (let i = 0; i < state.archivedGroups.length; i++) {
      const group = state.archivedGroups[i];
      for (let j = 0; j < group.rows.totalCount(); j++) out.push(group.rows.getData(j).id);
    }
    return out;
  };
  return { state, runtime, sessions, archived, rebuild, activeIds, archivedIds };
}

function checkShellIntegration(shellSource, helpersSource, modelsSource) {
  const f = createFixture(shellSource, helpersSource, modelsSource);
  const { state, sessions, archived, rebuild, activeIds, archivedIds } = f;

  // 1) 基础过滤：真会话/未知/running 保留，显式空白隐藏；不按标题误伤，子会话与归档旧规则不变
  rebuild();
  assert.deepEqual(activeIds(), ['real', 'proj', 'unknown', 'runningBlank'], '只隐藏显式未开始的空白会话');
  assert.equal(state.activeSessionCountValue, 4, '活跃计数与可见行一致');
  assert.equal(state.archivedSessionCountValue, 0, '归档里的未开始空白会话也隐藏且计数一致');
  assert.deepEqual(archivedIds(), [], '归档列表不显示未开始空白会话');
  assert.equal(sessions.length, 8, '过滤不修改 Hub 原始会话数组，创建进入/按 id 选择不受影响');
  assert.ok(sessions.some((item) => item.id === 'blankTop'), '空白会话仍保留在快照中可被选中进入');

  // 2) 搜索一致性：命中标题的空白会话不出现，搜索词不泄露隐藏行
  state.appliedSessionQuery = 'alpha';
  rebuild();
  assert.deepEqual(activeIds(), ['proj'], '搜索只返回真会话，不命中标题相同的空白会话');
  assert.equal(state.activeSessionCountValue, 1, '搜索计数一致');
  state.appliedSessionQuery = '新会话';
  rebuild();
  assert.deepEqual(activeIds(), ['real', 'unknown', 'runningBlank'],
    '搜索「新会话」保留真实/未知/运行中会话，不展示未开始空白会话');
  state.appliedSessionQuery = '';
  rebuild();
  assert.deepEqual(activeIds(), ['real', 'proj', 'unknown', 'runningBlank'], '清空搜索恢复同一可见集合');

  // 3) 草稿保留：其他会话的非空草稿让空白行可见，清空后隐藏且草稿 Map 不被改动
  const draftKey = '0::blankTop';
  const draft = { text: '未发送草稿' };
  state.sessionDrafts.set(draftKey, draft);
  rebuild();
  assert.ok(activeIds().includes('blankTop'), '带草稿的空白会话重新出现在列表');
  assert.equal(activeIds().filter((id) => id === 'blankTop').length, 1, '同会话不重复');
  assert.equal(state.sessionDrafts.get(draftKey), draft, '过滤不移动/窃取草稿对象');
  assert.equal(draft.text, '未发送草稿', '过滤不改写草稿内容');
  state.sessionDrafts.get(draftKey).text = '   ';
  rebuild();
  assert.equal(activeIds().includes('blankTop'), false, '纯空白草稿不能长期占位');
  state.sessionDrafts.get(draftKey).text = '恢复草稿';
  rebuild();
  assert.ok(activeIds().includes('blankTop'), '草稿恢复后再次可见');
  state.sessionDrafts.delete(draftKey);
  rebuild();
  assert.equal(activeIds().includes('blankTop'), false, '草稿发送/清空且无其它证据时隐藏');

  // 3b) 附件草稿：仅附件草稿的空白会话也保留；Hub 附件草稿世代进入缓存键，世代推进后同一快照即时重建
  state.hub.attachmentDrafts.add('blankTop');
  state.hub.attachmentRevision = 1;
  rebuild();
  assert.ok(activeIds().includes('blankTop'), '仅附件草稿的空白会话必须可见');
  assert.equal(activeIds().filter((id) => id === 'blankTop').length, 1, '附件草稿会话不重复');
  const attachmentSessions = state.snap.sessions;
  state.hub.attachmentDrafts.delete('blankTop');
  state.hub.attachmentRevision = 2;
  rebuild();
  assert.equal(state.snap.sessions, attachmentSessions, '附件草稿世代变化不改写快照数组');
  assert.equal(activeIds().includes('blankTop'), false, '附件草稿清空且世代推进后重新隐藏');

  // 4) 当前输入框草稿（尚未切走会话）：同一 sessions 数组也必须即时重建
  state.composerSession = 'blankMeta';
  state.sessionInput.text = '输入中的草稿';
  state.sessionHasText = true;
  rebuild();
  assert.ok(activeIds().includes('blankMeta'), '当前会话输入框有草稿时必须可见（缓存键含草稿）');
  state.sessionInput.text = ' ';
  state.sessionHasText = false;
  rebuild();
  assert.equal(activeIds().includes('blankMeta'), false, '草稿清空后隐藏');

  // 5) 选中运行态：首发请求已被接受但列表尚未刷新时也保留
  state.snap.selectedSessionId = 'blankMeta';
  state.snap.running = true;
  rebuild();
  assert.ok(activeIds().includes('blankMeta'), '选中会话运行中必须可见');
  state.snap.running = false;
  state.snap.selectedSessionId = '';
  rebuild();
  assert.equal(activeIds().includes('blankMeta'), false, '非运行非草稿空白会话恢复隐藏');

  // 6) 首发后立即出现：本地首发标记在 Host 列表刷新前立即显示；Host 确认后回收标记，失败回滚后重新隐藏
  state.locallyStartedSessions.push('blankTop');
  rebuild();
  assert.ok(activeIds().includes('blankTop'), '首发后 Host 列表尚未刷新，本地证据必须立即显示');
  const confirmed = sessions.map((item) =>
    item.id === 'blankTop' ? makeItem('blankTop', 'Alpha', false, { blank: false }, false) : item);
  state.snap.sessions = confirmed;
  rebuild();
  assert.ok(activeIds().includes('blankTop'), 'Host 刷新后仍显示');
  assert.equal(state.locallyStartedSessions.length, 0, 'Host 已确认已开始后回收本地标记');
  const rolledBack = confirmed.map((item) =>
    item.id === 'blankTop' ? makeItem('blankTop', 'Alpha', true, { blank: true }, false) : item);
  state.snap.sessions = rolledBack;
  rebuild();
  assert.equal(activeIds().includes('blankTop'), false, 'Host 回滚为空白后重新隐藏，不残留本地标记');
  assert.equal(rolledBack.length, 8, '回滚场景同样不修改快照数组');
  // 恢复会话数组给后续断言
  state.snap.sessions = sessions;
  rebuild();

  // 7) 本地标记与草稿共存、搜索时仍一致
  state.locallyStartedSessions.push('blankTop');
  state.appliedSessionQuery = '新会话';
  rebuild();
  assert.deepEqual(activeIds(), ['real', 'unknown', 'blankTop', 'runningBlank'],
    '已首发会话与真会话/未知/运行中会话一起参与搜索，隐藏空白不出现');
  state.appliedSessionQuery = '';
  state.locallyStartedSessions.length = 0;
  rebuild();
  assert.deepEqual(activeIds(), ['real', 'proj', 'unknown', 'runningBlank'], '清理本地证据后回到稳定集合');

  // 8) 归档列表一致性：带草稿的空白会话归档后只在归档页出现
  state.sessionDrafts.set('0::archivedBlank', { text: '归档草稿' });
  state.snap.archivedSessionIds = archived;
  rebuild();
  assert.deepEqual(archivedIds(), ['archivedBlank'], '归档带草稿会话在归档列表可见');
  assert.equal(state.archivedSessionCountValue, 1, '归档计数一致');
  state.snap.archivedSessionIds = archived;
  state.sessionDrafts.delete('0::archivedBlank');
}

function checkWiring(shellSource) {
  const rebuildBody = method(shellSource, 'rebuildGroups');
  const visibleAt = rebuildBody.indexOf('sessionVisibleInMobileList(');
  const queryAt = rebuildBody.indexOf('if (query.length > 0 &&');
  assert.ok(visibleAt >= 0, 'rebuildGroups 必须调用 sessionVisibleInMobileList');
  assert.ok(queryAt > visibleAt, '先过滤会话可见性再套用搜索/归档分组');
  assert.ok(rebuildBody.includes('lastGroupsLocalKey === localKey'), '重建缓存键包含本地草稿/首发/选中运行证据');
  assert.ok(rebuildBody.includes('mobileAttachmentDraftRevision()'), '重建缓存键使用 Hub 附件草稿世代，避免逐会话遍历');
  assert.equal(rebuildBody.includes('hasMobileAttachmentDraft('), false, '分组重建不得逐会话查询附件草稿');
  assert.ok(rebuildBody.includes('sessionHasStartedEvidence(candidate)'), 'Host 确认已开始后回收本地首发标记');
  assert.ok(method(shellSource, 'sessionLocalDraftExists').includes('this.sessionDrafts.get('), '草稿判定复用 sessionDrafts 键');
  assert.ok(method(shellSource, 'sessionLocalDraftExists').includes('hasMobileAttachmentDraft('), '会话本地草稿判定包含 Hub 附件草稿');
  assert.ok(method(shellSource, 'sessionLocallyStarted').includes('this.locallyStartedSessions'), '本地首发判定复用 locallyStartedSessions');
  const sendDraft = method(shellSource, 'sendDraft');
  assert.ok(sendDraft.includes('this.locallyStartedSessions.push(sid)'), '会话内首发成功后记录本地首发');
  assert.ok(sendDraft.includes('this.hub.promptWasQueuedOffline()'), '离线待发也视为已发出首条消息');
  const submitHome = method(shellSource, 'submitHome');
  assert.ok(submitHome.includes('this.locallyStartedSessions.push(id)'), '首页新建首发成功后记录本地首发');
  assert.ok(method(shellSource, 'bindComposerHost').includes('this.locallyStartedSessions = []'), '切换主机清空本地首发缓存');
  assert.ok(method(shellSource, 'closeDetail').includes('this.rebuildGroups('), '返回列表时刷新草稿/首发可见性');
  assert.ok(method(shellSource, 'switchTab').includes('this.rebuildGroups('), '切回会话页时刷新可见性');
}

function verify(shellSource, helpersSource, modelsSource) {
  checkProtocolEvidence(helpersSource);
  checkShellIntegration(shellSource, helpersSource, modelsSource);
  checkWiring(shellSource);
}

const shellSource = read('phone/src/main/ets/mobile/MobileShell.ets');
const helpersSource = read('phone/src/main/ets/mobile/MobileHelpers.ets');
const modelsSource = read('phone/src/main/ets/mobile/MobileModels.ets');
verify(shellSource, helpersSource, modelsSource);

if (process.argv.includes('--self-test')) {
  const mutants = [
    ['本地保留被短路', helpersSource, 'if (locallyStarted || hasLocalDraft || selectedRunning) {', 'if (false) {'],
    ['显式非空白证据被忽略', helpersSource, 'if (topLevel === false || metadata === false) {', 'if (false) {'],
    ['按标题误伤真实会话', helpersSource,
      'return !sessionIsBlankNotStarted(item);', "return item.title !== '新会话' && !sessionIsBlankNotStarted(item);"],
    ['选中运行证据丢失', shellSource, 'selectedId === item.id && selectedRunning', 'false'],
    ['草稿证据丢失', shellSource, 'this.sessionLocalDraftExists(item.id)', 'false'],
    ['本地证据未进入缓存键', shellSource, '&& this.lastGroupsLocalKey === localKey', '&& this.lastGroupsLocalKey === this.lastGroupsLocalKey'],
    ['附件草稿世代未进入缓存键', shellSource,
      'attachHub !== undefined ? attachHub.mobileAttachmentDraftRevision() : 0', '0'],
    ['附件草稿证据丢失', shellSource, 'return hub.hasMobileAttachmentDraft(id);', 'return false;']
  ];
  for (const [label, source, before, after] of mutants) {
    assert.ok(source.includes(before), '自测变异点缺失：' + label);
    const mutated = source.replace(before, after);
    assert.notEqual(mutated, source, '自测变异未生效：' + label);
    let failed = false;
    try {
      if (source === helpersSource) {
        verify(shellSource, mutated, modelsSource);
      } else {
        verify(mutated, helpersSource, modelsSource);
      }
    } catch (err) {
      failed = true;
    }
    assert.equal(failed, true, '自测未检出回归：' + label);
  }
  console.log(`OK：self-test 通过（${mutants.length} 个变异全部检出）`);
}

console.log('PASS 手机会话列表隐藏未开始空白会话：协议证据/未知保留/草稿/首发即时出现/搜索分组归档一致');