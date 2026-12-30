#!/usr/bin/env node
/** 手机会话分组、分页展开、置顶/归档左滑菜单、搜索与首页紧凑布局。用实际 ArkTS 方法和可控时钟验证，不访问 Host。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../phone/src/main/ets/mobile/' + file + '.ets', import.meta.url), 'utf8');
const shell = read('MobileShell');
const helpers = read('MobileHelpers');
const models = read('MobileModels');

function block(source, first, end) {
  const i = source.indexOf(first);
  const j = source.indexOf(end, i);
  assert(i >= 0 && j > i, '找不到 ' + first);
  return source.slice(i, j + end.length);
}

function checkView(page) {
  const list = block(page, '  SessionsTab() {', '\n  }');
  assert.match(list, /LazyForEach\(this\.sessionGroupSource,/);
  assert.match(list, /ListItemGroup\(\{ space: 0 \}\)/, '文件夹与会话必须作为整张非吸顶卡片渲染');
  assert.equal(list.includes('ListItemGroup({ header:'), false, '文件夹头不得使用吸顶 header 参数');
  assert.equal(list.includes('.sticky(StickyStyle.Header)'), false, '会话列表不得启用吸顶分组头');
  assert.match(list, /this\.SessionGroupHeader\(group\)/);
  assert.match(list, /if \(!this\.isGroupCollapsed\(group\) && group\.sessions\.length > 0\)\s*\{\s*LazyForEach\(group\.rows,/);
  assert.match(list, /\.transition\(sessionFolderChildTransition\(\)\)/);
  assert.match(list, /\.overlay\(this\.SessionRowDivider\(\), \{ align: Alignment\.Top \}\)/);
  assert.match(list, /\.swipeAction\(this\.sessionSwipeAction\(item\)\)/);
  assert.match(list, /this\.sessionItemLazyKey\(item\)/);
  assert.match(list, /if \(this\.groupHasFooter\(group\)\)[\s\S]*?this\.SessionGroupFooterRow\(group\)/);

  const header = block(page, '  SessionGroupHeader(group: SessionGroup) {', '\n  }');
  assert.match(header, /curves\.springMotion\(0\.32, 0\.92\)/, '文件夹箭头使用随行鸭弹簧曲线');

  const footer = block(page, '  SessionGroupFooterRow(group: SessionGroup) {', '\n  }');
  assert.match(footer, /sessionGroupMoreLabel/);
  assert.match(footer, /sessionGroupCanShowLess/);
  assert.match(footer, /sessionGroupLessLabel/);
  assert.match(footer, /展开全部/);
  assert.match(footer, /收起/);

  const swipe = block(page, '  SessionSwipeActions(item: SessionListItem) {', '\n  }');
  assert.match(swipe, /Row\(\{ space: 16 \}\)/, '左滑菜单按钮间距对齐卡片到屏幕边界距离 16vp');
  assert.match(swipe, /\.padding\(\{ left: 16, right: 16 \}\)/, '左滑菜单左右边距对齐卡片边距 16vp');
  assert.match(swipe, /togglePinSession/);
  assert.match(swipe, /archiveSessionFromList/);
  assert.match(swipe, /unarchiveSessionFromList/);

  const spring = block(page, '  private runSessionSpring(', '\n  }');
  assert.match(spring, /curves\.springMotion\(0\.34, 0\.90\)/, '文件夹展开与分页复用随行鸭弹簧动画');

  assert.match(block(page, '  aboutToDisappear(): void {', '\n  }'), /this\.cancelSessionSearchTimers\(\)/);
  assert.match(block(page, '  private onChromeLayoutChanged(', '\n  }'), /this\.cancelSessionSearchTimers\(\)/);
  assert.match(page, /this\.sessionSearchOpen = false;\s*this\.cancelSessionSearchTimers\(\)/);
  assert.match(page, /\.onSubmit\(\(\): void => \{ this\.onSessionQueryChanged\(true\); \}\)/);
  assert.match(page, /if \(!this\.compactHome\(\)\) \{[\s\S]*?greetingForHour/);
  assert.match(page, /homeComposerTopY\(Number\(newArea\.position\.y\)\)/);
  assert.match(page, /\.barHeight\(this\.homeComposerBarHeight\(\)\)/);
  assert.match(page, /\.height\(this\.compactHome\(\) \? 52 : 88\)/);
}

function checkLogic(page) {
  const functions = ['sessionListBlankFlag', 'sessionHasStartedEvidence', 'sessionIsBlankNotStarted',
    'sessionVisibleInMobileList', 'pathKey', 'workspaceTail', 'isSubagentSession', 'sessionTitle',
    'compactHomeViewport', 'homeComposerTopY', 'sessionGroupPage', 'sessionGroupHasFooter',
    'sessionGroupCanShowLess', 'sessionGroupMoreLabel', 'sessionGroupLessLabel',
    'sessionGroupNextLimit'].map(name => block(helpers, 'function ' + name + '(', '\n}'));
  const methods = ['sessionLocallyStarted', 'sessionLocalDraftExists', 'workspaceTitleFor', 'findOrCreateGroup',
    'effectivePinnedOrder', 'isSessionPinned', 'sortGroupSessionsWithPins', 'rebuildGroups',
    'sameSessionGroupRow', 'syncSessionGroupRows', 'sessionGroupLazyKey', 'sessionItemLazyKey',
    'sessionGroupKey', 'groupLimitByKey', 'groupLimitOf', 'groupPageOf', 'groupHasFooter',
    'isGroupCollapsed', 'folderLightHaptic', 'runSessionSpring', 'expandSessionGroup',
    'toggleGroupCollapsed', 'setShowArchived', 'cancelSessionSearchTimers', 'applySessionQuery',
    'onSessionQueryChanged', 'compactHome', 'homeComposerAttachmentExtra', 'homeComposerChipExtra',
    'homeComposerBlockHeight', 'homeComposerBarHeight'].map(name => block(page, '  private ' + name + '(', '\n  }'));
  const source = [...functions, block(models, 'class SessionGroupDataSource ', '\n}'),
    block(models, 'class RowListDataSource<', '\n}'), 'class Shell {', ...methods, '}',
    '({ shell: new Shell(), groups: new SessionGroupDataSource(), homeComposerTopY, compactHomeViewport, sessionGroupPage, sessionGroupHasFooter, sessionGroupCanShowLess, sessionGroupMoreLabel, sessionGroupLessLabel, sessionGroupNextLimit })'];
  const timers = new Map();
  let serial = 0;
  const clock = {
    getRecord: (obj, key) => obj?.[key], getBoolean: (obj, key) => obj?.[key],
    TAB_SESSIONS: 'sessions',
    SESSION_PAGE_SIZE: 5,
    SESSION_SHOW_ALL: -1,
    DataOperationType: { ADD: 'add', DELETE: 'delete', CHANGE: 'change', RELOAD: 'reload' },
    setTimeout(fn) { timers.set(++serial, fn); return serial; },
    clearTimeout(id) { timers.delete(id); }
  };
  const {
    shell: state, groups, homeComposerTopY, compactHomeViewport,
    sessionGroupPage, sessionGroupHasFooter, sessionGroupCanShowLess,
    sessionGroupMoreLabel, sessionGroupLessLabel, sessionGroupNextLimit
  } = runInNewContext(stripTypeScriptTypes(source.join('\n')), clock);
  const row = (id, cwd, title) => ({ id, cwd, title, origin: '', parentSessionId: '', updatedAt: 1 });
  const sessions = [row('a', '/A', 'Alpha'), row('b', '/A/', 'Beta'), row('c', '/C', 'Gamma'),
    { ...row('child', '/A', 'Gamma'), parentSessionId: 'b' }];
  const workspaceRows = [{ path: '/A/', title: 'first' }, { path: '/A', title: 'duplicate' },
    { path: '/empty', title: 'empty' }];
  const archived = ['a', 'b'];
  const hubCalls = { revision: 0, attachment: 0 };
  Object.assign(state, {
    composerHost: '', sessionDrafts: new Map(), locallyStartedSessions: [],
    tab: 'sessions', detailOpen: false, sessionSearchOpen: true, sessionQueryTimer: -1, sessionFocusTimer: -1,
    sessionQuery: '', appliedSessionQuery: '', groupsVersion: 0, sessionGroups: [], archivedGroups: [],
    showArchived: false, collapsedGroupKeys: [], groupLimits: [],
    pendingArchivedIds: ['b'], pendingUnarchivedIds: ['a', 'b'],
    pendingPinnedIds: [], pendingUnpinnedIds: [],
    sessionGroupSource: groups, snap: { workspaceRows, sessions, archivedSessionIds: archived, pinnedSessionIds: [] },
    shortHomeViewport: false, keyboardOpen: false, homeInput: { files: [], plan: false, goal: '' },
    hub: {
      hasMobileAttachmentDraft: () => { hubCalls.attachment++; return false; },
      mobileAttachmentDraftRevision: () => { hubCalls.revision++; return 0; }
    }
  });
  const rebuildBody = block(page, '  private rebuildGroups(', '\n  }');
  assert.match(rebuildBody, /mobileAttachmentDraftRevision\(\)/, '分组重建缓存键使用 Hub 附件草稿世代');
  assert.equal(rebuildBody.includes('hasMobileAttachmentDraft('), false, '分组重建不得逐会话查询附件草稿');
  const refresh = () => state.rebuildGroups(state.snap.sessions, archived);
  refresh();
  assert.ok(hubCalls.revision > 0, '重建缓存键读取 Hub 附件草稿世代');
  assert.equal(groups.totalCount(), 3, '保留空工作区并合并重复路径');
  assert.equal(groups.getData(0).label, 'first');
  assert.equal(groups.getData(1).rows.totalCount(), 0);
  assert.equal(groups.getData(2).rows.getData(0).id, 'c');
  assert.equal(state.activeSessionCountValue, 2);
  assert.equal(state.archivedSessionCountValue, 1);
  const first = groups.getData(0);
  const key = state.sessionGroupLazyKey(first);
  const itemKey = state.sessionItemLazyKey(first.rows.getData(0));
  let reloads = 0;
  let ops = [];
  first.rows.registerDataChangeListener({
    onDataReloaded() { reloads++; },
    onDatasetChange(list) { ops.push(...list); }
  });
  state.snap.sessions = sessions.map(s => ({ ...s }));
  refresh();
  assert.equal(reloads, 0, '无关快照不能重建组内列表');
  state.snap.sessions = [{ ...sessions[0], title: 'Alpha-2' }, ...sessions.slice(1)];
  refresh();
  assert.equal(groups.getData(0).rows, first.rows);
  assert.equal(reloads, 1);
  assert.equal(state.sessionGroupLazyKey(groups.getData(0)), key);
  assert.notEqual(state.sessionItemLazyKey(first.rows.getData(0)), itemKey);

  // 折叠切换不破坏外层分组键（保证箭头与子行弹簧过渡动画不被整组重建打断）
  state.toggleGroupCollapsed(first);
  assert.equal(state.isGroupCollapsed(first), true);
  assert.equal(state.sessionGroupLazyKey(first), key, '折叠切换不得重建整组卡片');
  state.setShowArchived(true);
  assert.equal(groups.getData(0).rows.getData(0).id, 'b');
  assert.equal(state.isGroupCollapsed(groups.getData(0)), false);
  state.setShowArchived(false);
  assert.equal(state.isGroupCollapsed(groups.getData(0)), true);
  state.toggleGroupCollapsed(first);
  assert.equal(state.isGroupCollapsed(first), false);

  // 置顶排序与单行置顶键更新
  state.snap.sessions = [row('a1', '/A', 'One'), row('a2', '/A', 'Two'), row('a3', '/A', 'Three')];
  state.snap.pinnedSessionIds = ['a3'];
  refresh();
  const pinnedGroup = groups.getData(0);
  assert.equal(pinnedGroup.rows.getData(0).id, 'a3', '置顶会话排在分组最前面');
  assert.equal(state.isSessionPinned('a3'), true);
  assert.equal(state.isSessionPinned('a1'), false);
  state.pendingPinnedIds = ['a2'];
  refresh();
  assert.equal(groups.getData(0).rows.getData(0).id, 'a2', '乐观置顶立即提到顶部');
  assert.equal(groups.getData(0).rows.getData(1).id, 'a3');
  state.pendingPinnedIds = [];
  state.snap.pinnedSessionIds = [];
  refresh();

  // 搜索防抖与清空恢复
  state.snap.sessions = sessions;
  refresh();
  const type = query => { state.sessionQuery = query; state.onSessionQueryChanged(); };
  type('G');
  type('Ga');
  type('  GAMMA ');
  assert.equal(timers.size, 1, '连续输入仅保留最后一次筛选');
  state.snap.sessions = state.snap.sessions.slice();
  refresh();
  assert.equal(groups.totalCount(), 3, '等待期间快照不得提前套用输入框的查询');
  for (const [id, fn] of timers) { timers.delete(id); fn(); }
  assert.equal(groups.totalCount(), 1);
  assert.equal(groups.getData(0).rows.getData(0).id, 'c');
  type('b');
  type('');
  assert.equal(timers.size, 0);
  assert.equal(groups.totalCount(), 3, '清空即时恢复');
  type('/A');
  state.onSessionQueryChanged(true);
  assert.equal(timers.size, 0);
  assert.equal(groups.totalCount(), 1, '提交搜索立即生效');
  type('c');
  state.sessionFocusTimer = clock.setTimeout(() => assert.fail('退出后抢焦点'));
  state.cancelSessionSearchTimers();
  assert.equal(timers.size, 0);

  // 分页逻辑（5 条默认、+5 / -5 / 展开全部 / 收起、折叠重置与 5000 条大分组）
  assert.deepEqual({ ...sessionGroupPage(12, 5) }, { visible: 5, remaining: 7 });
  assert.equal(sessionGroupHasFooter({ visible: 5, remaining: 0 }), false);
  assert.equal(sessionGroupHasFooter({ visible: 5, remaining: 7 }), true);
  assert.equal(sessionGroupCanShowLess({ visible: 5, remaining: 7 }), false);
  assert.equal(sessionGroupCanShowLess({ visible: 10, remaining: 2 }), true);
  assert.equal(sessionGroupCanShowLess({ visible: 10, remaining: 0 }), false, '剩余 0 且仅多出 5 条时不与“收起”重复');
  assert.equal(sessionGroupCanShowLess({ visible: 12, remaining: 0 }), true);
  assert.equal(sessionGroupMoreLabel(7), '再显示 5 条');
  assert.equal(sessionGroupMoreLabel(2), '再显示 2 条');
  assert.equal(sessionGroupLessLabel(12), '少显示 5 条');
  assert.equal(sessionGroupLessLabel(7), '少显示 2 条');
  assert.equal(sessionGroupNextLimit(12, 5, 'more'), 10);
  assert.equal(sessionGroupNextLimit(12, 10, 'more'), -1);
  assert.equal(sessionGroupNextLimit(12, -1, 'less'), 7);
  assert.equal(sessionGroupNextLimit(12, 7, 'less'), 5);
  assert.equal(sessionGroupNextLimit(12, 5, 'all'), -1);
  assert.equal(sessionGroupNextLimit(12, -1, 'reset'), 5);

  type('');
  state.snap.sessions = Array.from({ length: 5000 }, (_, i) => row(String(i), '/large', 'row ' + i));
  refresh();
  const large = groups.getData(2);
  assert.equal(large.sessions.length, 5000);
  assert.equal(large.rows.totalCount(), 5, '大分组默认仅展示前 5 条');
  ops = [];
  large.rows.registerDataChangeListener({
    onDataReloaded() {},
    onDatasetChange(list) { ops.push(...list); }
  });
  state.expandSessionGroup(large, 'more');
  assert.equal(large.rows.totalCount(), 10, '点击再显示 5 条后展示 10 条');
  assert.deepEqual({ ...ops[ops.length - 1] }, { type: 'add', index: 5, count: 5 }, '增量追加仅通知新增 5 行');
  state.expandSessionGroup(large, 'less');
  assert.equal(large.rows.totalCount(), 5, '点击少显示 5 条后回到 5 条');
  assert.deepEqual({ ...ops[ops.length - 1] }, { type: 'delete', index: 5, count: 5 }, '增量收缩仅通知退出 5 行');
  state.expandSessionGroup(large, 'all');
  assert.equal(large.rows.totalCount(), 5000, '点击展开全部后懒加载全部 5000 条');
  assert.equal(large.rows.getData(4999).id, '4999');
  state.toggleGroupCollapsed(large);
  assert.equal(state.groupLimitOf(large), 5, '折叠文件夹自动重置回默认 5 条');
  assert.equal(large.rows.totalCount(), 5);
  assert(state.sessionGroupLazyKey(large).length < 100, '外层键不得串接全部标题');

  assert.equal(compactHomeViewport(360, false), true);
  assert.equal(compactHomeViewport(805, false), false);
  assert.equal(state.homeComposerBlockHeight(), 244);
  state.keyboardOpen = true;
  assert.equal(state.compactHome(), true);
  assert.equal(state.homeComposerBlockHeight(), 198);
  state.homeInput.plan = true;
  assert.equal(state.homeComposerBlockHeight(), 244);
  assert.equal(state.homeComposerBarHeight(), 274);
  state.homeInput.files = [{ name: 'a' }];
  assert.equal(state.homeComposerBlockHeight(), 346, '附件预览条增加 102vp');
  assert.equal(state.homeComposerBarHeight(), 376);
  state.keyboardOpen = false;
  assert.equal(state.homeComposerBlockHeight(), 392);
  assert.equal(state.homeComposerBarHeight(), 442, '非紧凑输入卡也计入附件条');
  state.homeInput.plan = false;
  state.homeInput.files = [];
  state.homeInput.goal = '目标';
  assert.equal(state.homeComposerBlockHeight(), 290, '计划或目标条增加 46vp');
  assert.equal(state.homeComposerBarHeight(), 340);
  for (const top of [18, 193, 270]) assert.equal(homeComposerTopY(top) + 15, top);
}

checkView(shell);
checkLogic(shell);
if (process.argv.includes('--self-test')) {
  const mutations = [
    [checkView, 'LazyForEach(group.rows,', 'ForEach(group.sessions,'],
    [checkView, 'ListItemGroup({ space: 0 })', 'ListItemGroup({ header: this.SessionGroupHeader(group) })'],
    [checkView, 'Row({ space: 16 })', 'Row({ space: 0 })'],
    [checkView, ".height('100%')\n    .padding({ left: 16, right: 16 })\n    .alignItems(VerticalAlign.Center)", ".height('100%')\n    .alignItems(VerticalAlign.Center)"],
    [checkView, 'Number(newArea.position.y)', '491'],
    [checkLogic, 'archived.delete(this.pendingUnarchivedIds[i])', 'archived.add(this.pendingUnarchivedIds[i])'],
    [checkLogic, 'this.sortGroupSessionsWithPins(g.sessions, pinOrder);', ''],
    [checkLogic, 'query: string = this.appliedSessionQuery;', 'query: string = this.sessionQuery;'],
    [checkLogic, 'this.shortHomeViewport || this.keyboardOpen', 'this.shortHomeViewport'],
    [checkLogic, 'this.homeInput.files.length > 0 ? 102 : 0', 'this.homeInput.files.length > 0 ? 46 : 0'],
    [checkLogic, 'this.homeInput.plan || this.homeInput.goal.length > 0 ? 46 : 0', 'this.homeInput.plan ? 46 : 0'],
    [checkLogic, 'attachHub.mobileAttachmentDraftRevision()', '0']
  ];
  for (const [check, before, after] of mutations) {
    const mutant = shell.replace(before, after);
    assert.notEqual(mutant, shell, '变异未生效 ' + before);
    assert.throws(() => check(mutant), '未检出回归 ' + before);
  }
}
console.log('通过手机会话分页展开、置顶/归档左滑菜单、搜索与折叠、组内懒加载、紧凑输入卡检查');
