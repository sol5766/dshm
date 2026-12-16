#!/usr/bin/env node
/**
 * 门禁：第六轮剩余热路径性能（SettingsGeneral / DesktopWorkspace / DesktopProcessPane / DesktopQueueDock）。
 *
 * 只钉行为等价的安全优化，不回退第 5 轮已落地的 MarkdownRenderer / ProcessPane 行拆分 / 缓存等：
 *   · SettingsGeneral：`otherGroups()` / `themeItems()` / `languageItems()` 按
 *     groups 引用 + desktopShortcuts + codingTools.available 失效的派生缓存（不再每次 build 全量 flatMap/filter）。
 *   · DesktopWorkspace：`sidebarSections()` 按 visibleGroups 引用 + 分组模式 + expandedIds 引用 + 搜索态缓存；
 *     `sessionRowReveal()` 增加行级基底缓存（pinned/pending/授权 epoch 失效），保留既有单条 reveal 缓存；
 *     chrome/session/workspace hover 同值写入短路。
 *   · DesktopProcessPane：`groupShimmer()` 非同值短路 + 同输入渐变对象缓存；断点直接按升序拼装（不再 sort）。
 *   · DesktopQueueDock：`renderedRows()` 按 rows 引用 + editing 缓存；键不再 JSON.stringify、不含 index，
 *     删除前面的行时后续行键保持稳定。
 *
 * 用法：
 *   node tools/check-remaining-performance.mjs
 *   node tools/check-remaining-performance.mjs --self-test
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'entry/src/main/ets/view/SettingsGeneral.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  process: 'entry/src/main/ets/desktop/DesktopProcessPane.ets',
  queue: 'entry/src/main/ets/desktop/DesktopQueueDock.ets',
};

/** 从 `marker` 处开始，按花括号配对截出整段方法（跳过字符串与注释）。 */
function methodBlock(text, marker) {
  const start = text.indexOf(marker);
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

/* ── SettingsGeneral ─────────────────────────────────────────────── */

function stripSettingsMethods(text) {
  const names = ['syncCuratedGroups', 'themeItems', 'languageItems', 'otherGroups'];
  return names.map((name) => {
    const block = methodBlock(text, `private ${name}(`);
    return block
      .replace(/^private (\w+)\(\): [\w[\]]+ \{/, '$1() {')
      .replace(/: SettingGroup\[\]/g, '')
      .replace(/: SettingItem\[\]/g, '')
      .replace(/: SettingGroup/g, '')
      .replace(/: SettingItem/g, '')
      .replace(/: boolean/g, '')
      .replace(/: void/g, '');
  }).join('\n');
}

function checkSettings(text) {
  const sync = methodBlock(text, 'private syncCuratedGroups(');
  assert.ok(sync.length > 0, 'SettingsGeneral 缺少 syncCuratedGroups 缓存同步方法');
  assert.ok(sync.includes('this.curatedSource === this.groups'), '策展缓存未按 groups 引用失效');
  assert.ok(sync.includes('this.curatedShortcuts === this.desktopShortcuts'), '策展缓存未按 desktopShortcuts 失效');
  assert.ok(sync.includes('this.curatedCodingTools === this.codingTools.available'),
    '策展缓存未按 codingTools.available 失效');
  assert.ok(/this\.curatedOtherGroups = this\.groups;/.test(sync), '无过滤快路径仍需直接复用 groups');
  const other = methodBlock(text, 'private otherGroups(');
  assert.ok(other.includes('this.syncCuratedGroups();'), 'otherGroups 未走策展缓存');
  assert.ok(other.includes('return this.curatedOtherGroups;'), 'otherGroups 未返回缓存结果');
  assert.ok(!other.includes('this.groups.map('), 'otherGroups 每次调用仍在全量 map');
  const theme = methodBlock(text, 'private themeItems(');
  assert.ok(theme.includes('this.syncCuratedGroups();') && theme.includes('return this.curatedThemeItems;'),
    'themeItems 未走策展缓存');
  const language = methodBlock(text, 'private languageItems(');
  assert.ok(language.includes('this.syncCuratedGroups();') && language.includes('return this.curatedLanguageItems;'),
    'languageItems 未走策展缓存');
  const chat = methodBlock(text, 'private chatPreferenceItems(');
  assert.ok(chat.includes('this.otherGroups().find(') && chat.includes('this.usesTranscriptRows(candidate)'),
    'chatPreferenceItems 不再校验整组是否被排除');

  const Probe = new Function(
    'DESKTOP_THEME_NS', 'isDesktopLanguagePreference', 'hasDesktopLanguagePreference',
    'DESKTOP_LANGUAGE_PREFERENCE_KEY', 'RECOMMENDATIONS_KEY',
    'return class {\n' + stripSettingsMethods(text) + '\n}',
  )('theme', (key) => key === 'locale.preference', (items) => items.length > 0,
    'locale.preference', 'ui-chat.recommendations');
  const host = new Probe();
  host.curatedValid = false;
  host.curatedShortcuts = false;
  host.curatedCodingTools = false;
  host.curatedOtherGroups = [];
  host.curatedThemeItems = [];
  host.curatedLanguageItems = [];
  const makeGroups = () => ([
    { title: 'appearance', items: [
      { key: 'theme.mode' }, { key: 'local.themeMode' }, { key: 'locale.preference' },
      { key: 'ui-settings.enabled' }, { key: 'permission.defaultPreset' },
      { key: 'session-log-deepseek.enabled' }, { key: 'ui-chat.recommendations' }, { key: 'plain' },
    ] },
    { title: 'empty-after-filter', items: [{ key: 'theme.font' }] },
  ]);
  let groupReads = 0;
  const proxied = (groups) => new Proxy(groups, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) { groupReads++; }
      return target[key];
    },
  });
  host.groups = proxied(makeGroups());
  host.desktopShortcuts = true;
  host.codingTools = { available: false };

  const themeItems = host.themeItems();
  const languageItems = host.languageItems();
  assert.deepEqual(themeItems.map((item) => item.key), ['theme.mode', 'theme.font'], 'themeItems 过滤结果改变');
  assert.deepEqual(languageItems.map((item) => item.key), ['locale.preference'], 'languageItems 过滤结果改变');
  assert.ok(groupReads > 0, '首次策展应读取 groups');
  groupReads = 0;
  assert.equal(host.themeItems(), themeItems, 'themeItems 应复用缓存数组');
  assert.equal(host.languageItems(), languageItems, 'languageItems 应复用缓存数组');
  const curated = host.otherGroups();
  assert.equal(host.otherGroups(), curated, 'otherGroups 同快照应复用缓存数组');
  assert.equal(groupReads, 0, '同快照重复调用不得再扫描 groups');
  assert.deepEqual(curated.map((group) => group.title), ['appearance'], '策展分组应丢弃空组');
  assert.deepEqual(curated[0].items.map((item) => item.key), ['ui-settings.enabled', 'plain'],
    'codingTools 关闭时策展行集改变');

  host.codingTools = { available: true };
  groupReads = 0;
  const withCoding = host.otherGroups();
  assert.notEqual(withCoding, curated, 'codingTools.available 变化必须重建缓存');
  assert.deepEqual(withCoding[0].items.map((item) => item.key), ['plain'], 'codingTools 开启应隐藏 ui-settings.enabled');

  host.desktopShortcuts = false;
  assert.deepEqual(host.themeItems(), [], 'desktopShortcuts 关闭后 themeItems 应为空');
  assert.deepEqual(host.languageItems(), [], 'desktopShortcuts 关闭后 languageItems 应为空');
  const plain = host.otherGroups();
  assert.deepEqual(plain.map((group) => group.title), ['appearance', 'empty-after-filter'],
    'desktopShortcuts 关闭后不应按主题/语言过滤');

  host.desktopShortcuts = true;
  groupReads = 0;
  host.otherGroups();
  assert.ok(groupReads > 0, 'desktopShortcuts 恢复后应重建缓存');
  assert.equal(host.otherGroups(), host.curatedOtherGroups, '重建后再次命中缓存');
  groupReads = 0;
  host.groups = proxied(makeGroups());
  const beforeFresh = host.curatedOtherGroups;
  const fresh = host.otherGroups();
  assert.notEqual(fresh, beforeFresh, 'groups 引用变化必须重建');
  assert.ok(groupReads > 0, 'groups 引用变化后应重新读取');
  groupReads = 0;
  assert.equal(host.otherGroups(), fresh, '新快照再次命中缓存');
  assert.equal(groupReads, 0, '新快照重复调用不得再扫描 groups');
}

/* ── DesktopWorkspace ────────────────────────────────────────────── */

function stripSidebarSections(block) {
  return block
    .replace(/private sidebarSections\(\): DesktopSidebarSection\[\] \{/, 'sidebarSections() {')
    .replace(/: boolean/g, '')
    .replace(/: DesktopSidebarSection\[\]/g, '');
}

function stripReveal(block) {
  return block
    .replace(/private sessionRowReveal\(session: SessionListItem, archived: boolean\): DesktopSidebarRowReveal \{/,
      'sessionRowReveal(session, archived) {')
    .replace(/: DesktopSidebarRowReveal \| undefined/g, '')
    .replace(/: Map<string, DesktopWorkspaceRevealBase> \| undefined/g, '')
    .replace(/: DesktopWorkspaceRevealBase \| undefined/g, '')
    .replace(/: DesktopWorkspaceRevealBase/g, '')
    .replace(/: string/g, '');
}

function checkWorkspace(text) {
  const sectionsBlock = methodBlock(text, 'private sidebarSections(');
  assert.ok(sectionsBlock.length > 0, 'DesktopWorkspace 缺少 sidebarSections');
  assert.ok(sectionsBlock.includes('this.sidebarSectionsSource === this.visibleGroups'), 'sidebarSections 未按 visibleGroups 失效');
  assert.ok(sectionsBlock.includes('this.sidebarSectionsGrouping === this.sidebarGrouping'), 'sidebarSections 未按分组模式失效');
  assert.ok(sectionsBlock.includes('this.sidebarSectionsExpanded === this.expandedIds'), 'sidebarSections 未按 expandedIds 失效');
  assert.ok(sectionsBlock.includes('this.sidebarSectionsSearch === searching'), 'sidebarSections 未按搜索态失效');
  assert.ok(sectionsBlock.includes('return this.sidebarSectionsCache;'), 'sidebarSections 未复用缓存结果');
  assert.ok(sectionsBlock.includes('desktopSidebarSections(this.visibleGroups, this.sidebarGrouping, this.expandedIds, searching)'),
    'sidebarSections 未把真实输入交给 desktopSidebarSections');
  assert.ok(!sectionsBlock.includes('this.query.trim() &&'), 'sidebarSections 搜索态判定漂移');

  const SectionsProbe = new Function('desktopSidebarSections',
    'return class {\n' + stripSidebarSections(sectionsBlock) + '\n}')((...args) => {
    SectionsProbe.calls++;
    SectionsProbe.lastArgs = args;
    return [{ mark: SectionsProbe.calls }];
  });
  SectionsProbe.calls = 0;
  SectionsProbe.lastArgs = undefined;
  const sp = new SectionsProbe();
  sp.visibleGroups = [];
  sp.sidebarGrouping = 'workspace';
  sp.expandedIds = [];
  sp.query = '';
  sp.sidebarSectionsValid = false;
  sp.sidebarSectionsCache = [];
  sp.sidebarSectionsSearch = false;
  sp.sidebarSectionsGrouping = 'workspace';
  const first = sp.sidebarSections();
  assert.equal(SectionsProbe.calls, 1, '首次 sidebarSections 应计算一次');
  assert.equal(SectionsProbe.lastArgs[3], false, '空查询搜索态应为 false');
  const second = sp.sidebarSections();
  assert.equal(second, first, '同输入应复用分区数组');
  assert.equal(SectionsProbe.calls, 1, '同输入不得重复计算分区');
  sp.query = '   ';
  sp.sidebarSections();
  assert.equal(SectionsProbe.calls, 1, '纯空白查询不改变搜索态');
  sp.query = 'abc';
  const searched = sp.sidebarSections();
  assert.equal(SectionsProbe.calls, 2, '查询进入搜索态应重建分区');
  assert.notEqual(searched, first, '搜索态变化应返回新数组');
  assert.equal(SectionsProbe.lastArgs[3], true, '搜索态应传给 desktopSidebarSections');
  sp.query = 'abcd';
  sp.sidebarSections();
  assert.equal(SectionsProbe.calls, 2, '搜索态不变的查询内容变化不应重建分区');
  sp.visibleGroups = [];
  sp.sidebarSections();
  assert.equal(SectionsProbe.calls, 3, 'visibleGroups 引用变化应重建');
  sp.expandedIds = [];
  sp.sidebarSections();
  assert.equal(SectionsProbe.calls, 4, 'expandedIds 引用变化应重建');
  sp.sidebarGrouping = 'tree';
  sp.sidebarSections();
  assert.equal(SectionsProbe.calls, 5, '分组模式变化应重建');
  assert.equal(SectionsProbe.lastArgs[1], 'tree', '分组模式应传给 desktopSidebarSections');

  const revealBlock = methodBlock(text, 'private sessionRowReveal(');
  assert.ok(revealBlock.includes('const cached: DesktopSidebarRowReveal | undefined = this.revealCacheValue;'),
    'sessionRowReveal 单条结果缓存被移除');
  assert.ok(revealBlock.includes('if (cached !== undefined && this.revealCacheId === session.id'),
    'sessionRowReveal 缓存命中条件被改动');
  assert.ok(revealBlock.includes('const baseCache: Map<string, DesktopWorkspaceRevealBase> | undefined = this.revealBaseCache;'),
    'sessionRowReveal 缺少行级基底缓存');
  assert.ok(revealBlock.includes('if (baseCache !== undefined) {'), 'sessionRowReveal 基底缓存未做可选保护（探针兼容）');
  assert.ok(revealBlock.includes('baseCache.clear();'), 'sessionRowReveal 基底缓存缺失失效清空');
  assert.ok(revealBlock.includes('this.revealBaseAccess !== this.archivedAccessRevision'),
    'sessionRowReveal 基底缓存未按授权版本失效');
  assert.ok(revealBlock.includes('this.revealBasePinned !== pinned'), 'sessionRowReveal 基底缓存未按 pinned 引用失效');
  assert.ok(revealBlock.includes('this.revealBasePending !== pending'), 'sessionRowReveal 基底缓存未按 pending 引用失效');
  assert.ok(revealBlock.includes('const resolved: DesktopWorkspaceRevealBase = base;'), 'sessionRowReveal 基底类型收窄缺失');
  assert.ok(revealBlock.includes('baseCache.set(baseKey, base)'), 'sessionRowReveal 未写入行级基底缓存');

  const RevealProbe = new Function('desktopSidebarRowReveal', 'WORKSPACE_ARCHIVE_SESSION_ENDPOINT',
    'WORKSPACE_UNARCHIVE_SESSION_ENDPOINT', 'return class {\n' + stripReveal(revealBlock) + '\n}')(
    (input) => ({ ...input }), 'archive', 'unarchive');
  const makeRevealHost = (withBaseCache) => {
    const host = new RevealProbe();
    host.hoverPointer = true;
    host.hoveredSessionRow = '';
    host.keyboardModality = false;
    host.focusedSessionRow = '';
    host.menuSessionRow = '';
    host.pinned = ['p1'];
    host.sidebarPending = new Map([['s1', 'approval']]);
    host.archivedAccessRevision = 1;
    host.revealCacheValue = undefined;
    host.revealCacheId = '';
    host.revealCacheArchived = false;
    host.revealCacheBlank = false;
    host.revealCacheHoverPointer = false;
    host.revealCacheHovered = '';
    host.revealCacheFocused = '';
    host.revealCacheKeyboard = false;
    host.revealCacheMenu = '';
    host.revealCachePinned = undefined;
    host.revealCachePending = undefined;
    host.revealCacheAccess = -1;
    host.actionCalls = 0;
    host.sessionRowPinEndpoint = () => 'pin';
    host.sessionRowActionAllowed = (id, endpoint) => {
      host.actionCalls++;
      return endpoint !== 'unarchive' || id === 's1';
    };
    if (withBaseCache) {
      host.revealBaseCache = new Map();
      host.revealBaseValid = false;
      host.revealBasePinned = undefined;
      host.revealBasePending = undefined;
      host.revealBaseAccess = -1;
      host.revealBaseHoverPointer = false;
    }
    return host;
  };

  // 兼容旧探针：宿主没有 revealBaseCache 字段时仍走直接计算路径。
  const legacy = makeRevealHost(false);
  const legacyFirst = legacy.sessionRowReveal({ id: 's1', blank: false }, false);
  assert.equal(legacy.sessionRowReveal({ id: 's1', blank: false }, false), legacyFirst,
    '无基底缓存的宿主仍应复用单条 reveal 缓存');

  const host = makeRevealHost(true);
  const s1 = { id: 's1', blank: false };
  const s2 = { id: 's2', blank: false };
  const r1 = host.sessionRowReveal(s1, false);
  assert.equal(host.actionCalls, 3, '首次 reveal 应查 3 个授权端点');
  assert.equal(host.sessionRowReveal(s1, false), r1, '同轮重复调用应命中单条缓存');
  assert.equal(host.actionCalls, 3, '单条缓存命中不得重查授权');
  host.hoveredSessionRow = 's1';
  const hovered = host.sessionRowReveal(s1, false);
  assert.notEqual(hovered, r1, 'hover 变化必须重算 reveal');
  assert.equal(hovered.hovered, true, 'hover 结果应反映当前行');
  assert.equal(host.actionCalls, 3, 'hover 变化应复用行级基底缓存，不重查授权');
  host.hoveredSessionRow = '';
  host.sessionRowReveal(s2, false);
  assert.equal(host.actionCalls, 6, '新会话首次 reveal 才查授权');
  host.hoveredSessionRow = 's2';
  host.sessionRowReveal(s2, false);
  assert.equal(host.actionCalls, 6, '第二行 hover 变化复用已缓存基底');
  host.archivedAccessRevision = 2;
  host.hoveredSessionRow = '';
  host.sessionRowReveal(s1, false);
  assert.equal(host.actionCalls, 9, '授权版本变化必须清空基底缓存并重查');
  host.pinned = ['p1'];
  host.sessionRowReveal(s1, false);
  assert.equal(host.actionCalls, 12, 'pinned 引用变化必须清空基底缓存');
  host.sidebarPending = new Map([['s1', 'approval']]);
  host.sessionRowReveal(s1, false);
  assert.equal(host.actionCalls, 15, 'pending 引用变化必须清空基底缓存');
  host.hoverPointer = false;
  host.sessionRowReveal(s1, false);
  assert.equal(host.actionCalls, 18, 'hoverPointer 变化必须清空基底缓存');
  host.hoverPointer = true;
  host.sessionRowReveal(s1, false);
  assert.equal(host.actionCalls, 21, 'hoverPointer 恢复后也应清空并重查');
  const archivedReveal = host.sessionRowReveal(s1, true);
  assert.equal(archivedReveal.archived, true, 'archived 分行缓存不得串用');
  assert.equal(host.actionCalls, 24, 'archived 变化应重算基底');
  const blankReveal = host.sessionRowReveal({ id: 's1', blank: true }, false);
  assert.equal(blankReveal.blank, true, 'blank 变化的 reveal 必须刷新');
  assert.equal(host.actionCalls, 27, 'blank 变化应重算基底');

  const chrome = methodBlock(text, 'private chromeHover(');
  assert.ok(chrome.includes('if (this.hoveredChromeButton !== next) { this.hoveredChromeButton = next; }'),
    'chromeHover 缺少同值写入短路');
  assert.ok(methodBlock(text, 'private sessionRowHover(').includes('if (this.hoveredSessionRow !== id) { this.hoveredSessionRow = id; }'),
    'sessionRowHover 缺少同值写入短路');
  assert.ok(methodBlock(text, 'private workspaceRowHover(').includes('if (this.hoveredWorkspaceRow !== id) { this.hoveredWorkspaceRow = id; }'),
    'workspaceRowHover 缺少同值写入短路');
}

/* ── DesktopProcessPane ──────────────────────────────────────────── */

function stripGroupShimmer(block) {
  return block
    .replace(/private groupShimmer\(\): ShaderStyle \{/, 'groupShimmer() {')
    .replace(/: ShaderStyle \| undefined/g, '')
    .replace(/: Array<\[ResourceColor, number\]>/g, '')
    .replace(/: number\[\]/g, '')
    .replace(/: boolean/g, '')
    .replace(/: number/g, '')
    .replace(/: ShaderStyle/g, '')
    .replace(/: LinearGradientOptions/g, '');
}

function expectedPositions(width, step) {
  const band = width * (2 * step / 32 - 1);
  const positions = [0, 1];
  for (const edge of [0, 0.4, 0.6, 1]) {
    const stop = (band + width * edge) / width;
    if (stop > 0 && stop < 1) { positions.push(stop); }
  }
  positions.sort((a, b) => a - b);
  return positions;
}

function checkProcess(text) {
  const block = methodBlock(text, 'private groupShimmer(');
  assert.ok(block.length > 0, 'DesktopProcessPane 缺少 groupShimmer');
  assert.ok(!block.includes('.sort('), 'groupShimmer 仍在每次步进 sort 断点');
  assert.ok(block.includes('return cachedStyle;'), 'groupShimmer 未复用同输入渐变对象');
  assert.ok(block.includes('const cachedStyle: ShaderStyle | undefined = this.shimmerCacheStyle;'),
    'groupShimmer 缓存读取方式漂移');
  assert.ok(block.includes('this.shimmerCacheWidth === width'), 'groupShimmer 缓存未校验宽度');
  assert.ok(block.includes('this.shimmerCacheStep === step'), 'groupShimmer 缓存未校验步进');
  assert.ok(block.includes('this.shimmerCacheInk === ink'), 'groupShimmer 缓存未校验墨色');
  assert.ok(block.includes('this.shimmerCacheDark === dark'), 'groupShimmer 缓存未校验暗色');
  assert.ok(block.includes('positions.push(1);'), 'groupShimmer 断点未按升序收尾');

  let gradients = 0;
  let colorStubs = 0;
  class GradientStub {
    constructor(options) { this.options = options; gradients++; }
  }
  class ColorStub {
    constructor(ink) { this.ink = ink; colorStubs++; }
  }
  const mixedInk = (base, dark, shimmer, fade) =>
    ((base + Math.round(shimmer * 255) + (dark ? 0x100 : 0) + Math.round(fade * 7)) >>> 0);
  const intensity = (point, start, width) =>
    Math.max(0, 1 - Math.abs(point - (start + width / 2)) / width);
  const ProcessProbe = new Function('PROCESS_SHIMMER_TRAVEL_STEPS', 'ColorShaderStyle', 'LinearGradientStyle',
    'desktopProcessMixedInk', 'desktopProcessShimmerIntensity',
    'return class {\n' + stripGroupShimmer(block) + '\n}')(32, ColorStub, GradientStub, mixedInk, intensity);
  const makeHost = (width, step) => {
    const host = new ProcessProbe();
    host.groupLabelWidth = width;
    host.shimmerStep = step;
    host.shimmerDark = false;
    host.groupHovered = false;
    host.active = true;
    host.groupShimmerActive = () => host.active;
    host.processInkNumber = () => (host.groupHovered ? 0x222222ff : 0x111111ff);
    return host;
  };
  const expectedColors = (width, step, ink, dark) => expectedPositions(width, step).map((position) => {
    const band = width * (2 * step / 32 - 1);
    const color = mixedInk(ink, dark, intensity(width * position, band, width), 1);
    return '#' + color.toString(16).padStart(8, '0');
  });

  const host = makeHost(120, 5);
  const first = host.groupShimmer();
  assert.equal(gradients, 1, '首次 groupShimmer 应构建渐变');
  const positions = first.options.colors.map((entry) => entry[1]);
  assert.deepEqual(positions, expectedPositions(120, 5), '升序拼装断点必须与原排序结果完全一致');
  assert.deepEqual(first.options.colors.map((entry) => entry[0]), expectedColors(120, 5, 0x111111ff, false),
    '渐变颜色必须与逐断点混色一致');
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i] > positions[i - 1], '断点必须严格递增');
  }
  assert.equal(host.groupShimmer(), first, '同输入应复用渐变对象');
  assert.equal(gradients, 1, '同输入不得重建渐变');

  host.shimmerStep = 6;
  const stepped = host.groupShimmer();
  assert.notEqual(stepped, first, '步进变化必须重建渐变');
  assert.equal(gradients, 2, '步进变化应重建一次');
  assert.deepEqual(stepped.options.colors.map((entry) => entry[1]), expectedPositions(120, 6),
    '步进变化后的断点仍须与原算法一致');
  host.groupHovered = true;
  const hovered = host.groupShimmer();
  assert.notEqual(hovered, stepped, '墨色变化必须重建渐变');
  assert.equal(gradients, 3, '墨色变化应重建一次');
  host.shimmerDark = true;
  host.groupShimmer();
  assert.equal(gradients, 4, '暗色切换应重建一次');
  host.groupLabelWidth = 140;
  host.groupShimmer();
  assert.equal(gradients, 5, '宽度变化应重建一次');
  host.active = false;
  const stopped = host.groupShimmer();
  assert.ok(stopped instanceof ColorStub, '非活动/非步进态应回落纯色着色器');
  assert.equal(colorStubs, 1, '纯色着色器应走 ColorShaderStyle');
  assert.equal(gradients, 5, '非活动态不得构建渐变');

  for (const width of [88, 120, 168]) {
    for (let step = 0; step < 32; step++) {
      const probe = makeHost(width, step);
      const style = probe.groupShimmer();
      assert.deepEqual(style.options.colors.map((entry) => entry[1]), expectedPositions(width, step),
        `宽度 ${width} 步进 ${step} 的断点必须与原算法一致`);
    }
  }
}

/* ── DesktopQueueDock ────────────────────────────────────────────── */

function stripRenderedRows(block) {
  return block
    .replace(/private renderedRows\(\): DesktopQueueDockRow\[\] \{/, 'renderedRows() {')
    .replace(/: DesktopQueueDockRow\[\]/g, '')
    .replace(/: DesktopQueueDockRow/g, '')
    .replace(/: DesktopQueuedPrompt\[\]/g, '')
    .replace(/: DesktopQueuedPrompt/g, '')
    .replace(/: string/g, '');
}

function checkQueue(text) {
  const block = methodBlock(text, 'private renderedRows(');
  assert.ok(block.length > 0, 'DesktopQueueDock 缺少 renderedRows');
  const codeOnly = block.replace(/\/\/[^\n]*/g, '');
  assert.ok(!codeOnly.includes('JSON.stringify'), 'renderedRows 仍在 JSON.stringify 生成键');
  assert.ok(/if \(this\.renderedSource === this\.rows && this\.renderedEditing === this\.editing\)/.test(codeOnly),
    'renderedRows 缺少 rows 引用 + editing 缓存');
  assert.ok(codeOnly.includes('return this.renderedCache;'), 'renderedRows 未复用缓存结果');
  assert.ok(codeOnly.includes('this.renderedCache = rows;'), 'renderedRows 未写回缓存');
  assert.ok(!/\bindex\b/.test(codeOnly.replace(/this\.renderedEditing/g, '')), 'renderedRows 键仍依赖 index（删除前面的行会连带重建后续行）');

  const QueueProbe = new Function('return class {\n' + stripRenderedRows(block) + '\n}')();
  const host = new QueueProbe();
  host.renderedSource = undefined;
  host.renderedEditing = '';
  host.renderedCache = [];
  host.editing = '';
  const rowA = { id: 'a', preview: 'Alpha', sending: false };
  const rowB = { id: 'b', preview: 'Beta', sending: false };
  host.rows = [rowA, rowB];
  const rows1 = host.renderedRows();
  assert.equal(rows1.length, 2, 'renderedRows 行数不符');
  const keyA = rows1[0].key;
  const keyB = rows1[1].key;
  assert.notEqual(keyA, keyB, '不同行键不得冲突');
  assert.equal(host.renderedRows(), rows1, '同 rows 引用 + editing 应复用数组');
  assert.equal(host.renderedRows()[1].key, keyB, '重复渲染键应稳定');

  host.rows = [rowB];
  const afterRemove = host.renderedRows();
  assert.notEqual(afterRemove, rows1, 'rows 引用变化应重建');
  assert.equal(afterRemove[0].key, keyB, '删除前面的行后，后续行键必须保持稳定');

  host.rows = [rowA, rowB];
  host.editing = '';
  const stable = host.renderedRows();
  host.editing = 'a';
  const editA = host.renderedRows();
  assert.notEqual(editA, stable, 'editing 变化必须重建 renderedRows');
  assert.notEqual(editA[0].key, stable[0].key, '编辑行键必须随 editing 刷新');
  host.rows = [rowA, rowB];
  host.editing = 'b';
  const editingRows = host.renderedRows();
  const editKeyB = editingRows[1].key;
  assert.notEqual(editKeyB, keyB, '进入编辑态应换键以挂载编辑器');
  assert.equal(editingRows[0].key, keyA, '非编辑行键不因别的行进入编辑态而变化');
  host.rows = [rowB];
  assert.equal(host.renderedRows()[0].key, editKeyB, '编辑行键不随前面行删除而改变');
  host.rows = [rowB, rowA];
  assert.equal(host.renderedRows()[0].key, editKeyB, '编辑行键不随 index 改变');

  host.editing = '';
  host.rows = [rowA, { id: 'b', preview: 'Beta2', sending: false }];
  const previewChanged = host.renderedRows();
  assert.notEqual(previewChanged[1].key, keyB, '预览文本变化必须刷新非编辑行键');
  host.rows = [rowA, { id: 'b', preview: 'Beta', sending: true }];
  const sendingChanged = host.renderedRows();
  assert.notEqual(sendingChanged[1].key, keyB, 'sending 变化必须刷新非编辑行键');

  host.rows = [{ id: 'a', preview: 'bc', sending: false }, { id: 'ab', preview: 'c', sending: false }];
  const tricky = host.renderedRows();
  assert.notEqual(tricky[0].key, tricky[1].key, 'id 互为前缀且预览错位时键仍须唯一');
}

/* ── 入口 ────────────────────────────────────────────────────────── */

function judge(texts) {
  const problems = [];
  try { checkSettings(texts.settings); } catch (error) { problems.push('SettingsGeneral：' + error.message); }
  try { checkWorkspace(texts.workspace); } catch (error) { problems.push('DesktopWorkspace：' + error.message); }
  try { checkProcess(texts.process); } catch (error) { problems.push('DesktopProcessPane：' + error.message); }
  try { checkQueue(texts.queue); } catch (error) { problems.push('DesktopQueueDock：' + error.message); }
  return problems;
}

function load() {
  return {
    settings: readFileSync(join(ROOT, FILES.settings), 'utf8'),
    workspace: readFileSync(join(ROOT, FILES.workspace), 'utf8'),
    process: readFileSync(join(ROOT, FILES.process), 'utf8'),
    queue: readFileSync(join(ROOT, FILES.queue), 'utf8'),
  };
}

function mutate(texts, file, target, replacement) {
  assert.ok(texts[file].includes(target), `变异锚点不存在：${FILES[file]} :: ${target}`);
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
    ['SettingsGeneral groups 失效条件失效', (t) => mutate(t, 'settings',
      'this.curatedValid && this.curatedSource === this.groups &&', 'this.curatedValid && true &&')],
    ['SettingsGeneral codingTools 失效条件失效', (t) => mutate(t, 'settings',
      'this.curatedCodingTools === this.codingTools.available) {', 'true) {')],
    ['SettingsGeneral themeItems 绕过缓存', (t) => mutate(t, 'settings',
      'return this.curatedThemeItems;',
      'return this.groups.flatMap((group: SettingGroup): SettingItem[] => group.items.filter((item: SettingItem): boolean => item.key.startsWith(DESKTOP_THEME_NS + \'.\')));')],
    ['Workspace sidebarSections groups 失效条件失效', (t) => mutate(t, 'workspace',
      'this.sidebarSectionsSource === this.visibleGroups &&', 'true &&')],
    ['Workspace sidebarSections 搜索态失效条件失效', (t) => mutate(t, 'workspace',
      'this.sidebarSectionsSearch === searching) {', 'true) {')],
    ['Workspace sidebarSections 传错搜索态', (t) => mutate(t, 'workspace',
      'desktopSidebarSections(this.visibleGroups, this.sidebarGrouping, this.expandedIds, searching)',
      'desktopSidebarSections(this.visibleGroups, this.sidebarGrouping, this.expandedIds, false)')],
    ['Workspace reveal 基底缓存不按授权版本失效', (t) => mutate(t, 'workspace',
      'this.revealBaseAccess !== this.archivedAccessRevision || this.revealBaseHoverPointer !== this.hoverPointer) {',
      'false || this.revealBaseHoverPointer !== this.hoverPointer) {')],
    ['Workspace reveal 基底缓存去掉可选保护', (t) => mutate(t, 'workspace',
      'const baseCache: Map<string, DesktopWorkspaceRevealBase> | undefined = this.revealBaseCache;\n    if (baseCache !== undefined) {',
      'const baseCache: Map<string, DesktopWorkspaceRevealBase> | undefined = this.revealBaseCache;\n    if (true) {')],
    ['Workspace chromeHover 取消同值写入短路', (t) => mutate(t, 'workspace',
      'if (this.hoveredChromeButton !== next) { this.hoveredChromeButton = next; }',
      'this.hoveredChromeButton = next;')],
    ['ProcessPane shimmer 同输入不命中缓存', (t) => mutate(t, 'process',
      'this.shimmerCacheStep === step && this.shimmerCacheInk === ink && this.shimmerCacheDark === dark) {',
      'this.shimmerCacheStep === step && this.shimmerCacheInk === ink && true) {')],
    ['ProcessPane shimmer 步进变化误命中缓存', (t) => mutate(t, 'process',
      'const cachedStyle: ShaderStyle | undefined = this.shimmerCacheStyle;\n    if (cachedStyle !== undefined && this.shimmerCacheWidth === width &&\n      this.shimmerCacheStep === step',
      'const cachedStyle: ShaderStyle | undefined = this.shimmerCacheStyle;\n    if (cachedStyle !== undefined && this.shimmerCacheWidth === width &&\n      true')],
    ['ProcessPane shimmer 断点顺序破坏', (t) => mutate(t, 'process',
      'positions.push(1);', 'positions.unshift(1);')],
    ['ProcessPane shimmer 重新引入 sort', (t) => mutate(t, 'process',
      'positions.push(1);',
      'positions.push(1); positions.sort((a: number, b: number): number => a - b);')],
    ['QueueDock renderedRows 缓存忽略 editing', (t) => mutate(t, 'queue',
      'if (this.renderedSource === this.rows && this.renderedEditing === this.editing) {',
      'if (this.renderedSource === this.rows) {')],
    ['QueueDock renderedRows 键回退为 JSON.stringify', (t) => mutate(t, 'queue',
      "const key = row.id === editing ? 'e:' + row.id.length + ':' + row.id :",
      "const key = row.id === editing ? JSON.stringify([row.id, 'edit']) :")],
    ['QueueDock renderedRows 键重新依赖 index', (t) => mutate(t, 'queue',
      "'p:' + row.id.length + ':' + row.id",
      "'p:' + this.rows.length + ':' + row.id")],
    ['QueueDock renderedRows 键不再随预览刷新', (t) => mutate(t, 'queue',
      "(row.sending === true ? ':s:' : ':n:') + row.preview;",
      "(row.sending === true ? ':s:' : ':n:');")],
    ['QueueDock renderedRows 键忽略 sending', (t) => mutate(t, 'queue',
      "(row.sending === true ? ':s:' : ':n:') + row.preview;",
      "':n:' + row.preview;")],
  ];
  let failures = 0;
  for (const [name, run] of mutants) {
    let mutated;
    try {
      mutated = run(texts);
    } catch (error) {
      console.error(`self-test 变异体【${name}】构造失败：${error.message}`);
      failures++;
      continue;
    }
    const problems = judge(mutated);
    if (problems.length === 0) {
      console.error(`self-test 变异体【${name}】未被判红`);
      failures++;
    }
  }
  if (failures > 0) {
    console.error(`self-test 失败：${failures}/${mutants.length}`);
    process.exit(1);
  }
  console.log(`check-remaining-performance self-test OK（${mutants.length} 个变异体全部判红）`);
}

const texts = load();
if (process.argv.includes('--self-test')) {
  selfTest(texts);
} else {
  const problems = judge(texts);
  if (problems.length > 0) {
    for (const problem of problems) { console.error('✗ ' + problem); }
    process.exit(1);
  }
  console.log('check-remaining-performance OK：四条路径的派生缓存/同值短路/键稳定化均未回退。');
}