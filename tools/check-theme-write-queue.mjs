#!/usr/bin/env node
/**
 * 离线回放门禁：外观/字号/字体写入队列。
 *
 * 回放的是**真实方法**：
 *   - `appstate/src/main/ets/store/SettingsWriteQueue.ets` 的整个队列类；
 *   - `entry/src/main/ets/desktop/DesktopThemeSettings.ets` 里的
 *     `canWrite / pendingText / setPending / clearPending / reconcilePending /
 *      write / step / appearanceValue / commitDraft / flushDrafts /
 *      aboutToDisappear` 与字体行的 `syncDraft / syncConfirmed / changeDraft /
 *      commit / submit`。
 *
 * 覆盖：快速连续改字号、同字段反向、跨字段、失败、修订冲突、Host/账号切换、
 * 页面关闭、closed-while-reverting 字体草稿、关闭期失败恢复、字体 blur 草稿、
 * 共享入口按命名空间分道。所有场景都不启动 ArkUI、不连 Host、不构建。
 *
 * 运行：
 *   node tools/check-theme-write-queue.mjs
 *   node tools/check-theme-write-queue.mjs --self-test
 *
 * `--self-test` 会逐个注入变异体（去掉世代围栏、去掉串行、去掉冲突停止、
 * 恢复整块锁、步进忽略 pending、恢复无条件草稿覆盖、页面关闭不 flush、
 * 去掉 Host/账号世代递增、写后不检查回读、关闭时把同值一律当空操作、
 * 关闭期失败不记录、共享入口退回单队列），并断言门禁必须失败。
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QUEUE_FILE = path.join(ROOT, 'appstate/src/main/ets/store/SettingsWriteQueue.ets');
const THEME_FILE = path.join(ROOT, 'entry/src/main/ets/desktop/DesktopThemeSettings.ets');
const COPY_FILE = path.join(ROOT, 'entry/src/main/ets/desktop/DesktopThemeCopy.ets');
const HUB_FILE = path.join(ROOT, 'appstate/src/main/ets/store/SessionHub.ets');
const WORKSPACE_FILE = path.join(ROOT, 'entry/src/main/ets/pages/DesktopWorkspace.ets');
const INDEX_FILE = path.join(ROOT, 'entry/src/main/ets/pages/IndexContent.ets');
const PHONE_DIR = path.join(ROOT, 'phone/src/main/ets');

const OUTCOME = { OK: 'ok', CONFLICT: 'conflict', REJECTED: 'rejected', FAILED: 'failed' };

const TEXT_SIZE = { field: 'fontSize', minimum: 10, maximum: 22, defaultValue: 14 };
const CODE_SIZE = { field: 'codeFontSize', minimum: 10, maximum: 16, defaultValue: 11 };
const TERMINAL_SIZE = { field: 'terminalFontSize', minimum: 10, maximum: 20, defaultValue: 13 };
const THEME_NS = 'ui-theme';

/** 字体行真实方法注入的权威 SessionHub 世代；每个场景按 Hub 当前世代设置。 */
const ROW_AUTHORITY = {
  generation: 1,
  shared() { return this; },
  settingWriteGeneration() { return this.generation; }
};

const fontSource = fs.readFileSync(path.join(path.dirname(THEME_FILE), 'DesktopTheme.ets'), 'utf8');
const { desktopFontInputValue, desktopFontDocumentValue } = new Function(stripTypeScriptTypes(
  fontSource.slice(fontSource.indexOf('const GENERIC_FONTS:'), fontSource.indexOf('export function desktopFontSize('))
    .replaceAll('export function ', 'function ')) + '\nreturn { desktopFontInputValue, desktopFontDocumentValue };')();

function desktopFontSize(value, spec) {
  return Number.isInteger(value) && value >= spec.minimum && value <= spec.maximum ? value : spec.defaultValue;
}

function desktopAppearance(value) {
  return value === 'light' || value === 'dark' ? value : 'system';
}

function stripImports(source) {
  return source.replace(/^import\s[^;]*;\r?\n/gm, '');
}

function strip(source) {
  return stripTypeScriptTypes(stripImports(source).replace(/^export /gm, ''));
}

/** 真跑 DesktopThemeCopy.ets 的本地化解析，而不是在门禁里另抄一份提示文案。 */
function buildHostChangeCopyApi() {
  const code = strip(fs.readFileSync(COPY_FILE, 'utf8'));
  return new Function(`${code}\nreturn desktopThemeHostChangeCopy;`)();
}

const desktopThemeHostChangeCopy = buildHostChangeCopyApi();
const desktopThemeCopy = new Function(strip(fs.readFileSync(COPY_FILE, 'utf8')) + '\nreturn desktopThemeCopy;')();

function loadSources() {
  return {
    queue: fs.readFileSync(QUEUE_FILE, 'utf8'),
    theme: fs.readFileSync(THEME_FILE, 'utf8'),
    hub: fs.readFileSync(HUB_FILE, 'utf8'),
    workspace: fs.readFileSync(WORKSPACE_FILE, 'utf8'),
    index: fs.readFileSync(INDEX_FILE, 'utf8'),
    phone: readEtsTree(PHONE_DIR)
  };
}

function readEtsTree(dir) {
  if (!fs.existsSync(dir)) { return ''; }
  let text = '';
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { text += readEtsTree(full); } else if (entry.name.endsWith('.ets')) {
      text += fs.readFileSync(full, 'utf8');
    }
  }
  return text;
}

function slice(source, start, end) {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `源码缺少片段起点：${start}`);
  const stop = source.indexOf(end, at + start.length);
  assert.ok(stop > at, `源码缺少片段终点：${end}`);
  return source.slice(at, stop);
}

function asFunction(text) {
  return text.replace(/^\s*private async /, 'async function ')
    .replace(/^\s*private /, 'function ')
    .replace(/^\s*aboutToAppear\(/, 'function aboutToAppear(')
    .replace(/^\s*aboutToDisappear\(/, 'function aboutToDisappear(')
    .replace(/^\s*noteSettingAccountBoundary\(/, 'function noteSettingAccountBoundary(')
    .replace(/^\s*noteSettingWriteRecovery\(/, 'function noteSettingWriteRecovery(')
    .replace(/^\s*takeSettingWriteRecoveries\(/, 'function takeSettingWriteRecoveries(');
}

const THEME_METHODS = {
  aboutToAppear: ['  aboutToAppear(): void {\n    this.hostGeneration = SessionHub.shared().settingWriteGeneration();', '  aboutToDisappear(): void {'],
  aboutToDisappear: ['  aboutToDisappear(): void {\n    // 页面关闭时 queue 还在 SessionHub 里', '  private surfaceRecoveries(): void {'],
  surfaceRecoveries: ['  private surfaceRecoveries(): void {', '  private copy(): DesktopThemeCopy {'],
  canWrite: ['  private canWrite(field: string): boolean {', '  private pendingText(field: string): string {'],
  pendingText: ['  private pendingText(field: string): string {', '  private setPending(field: string, value: string): void {'],
  setPending: ['  private setPending(field: string, value: string): void {', '  private clearPending(field: string, value: string): void {'],
  clearPending: ['  private clearPending(field: string, value: string): void {', '  private reconcilePending(): void {'],
  reconcilePending: ['  private reconcilePending(): void {', '  private fieldTitle(field: string): string {'],
  fieldTitle: ['  private fieldTitle(field: string): string {', '  private showProblem(field: string, message: string): void {'],
  showProblem: ['  private showProblem(field: string, message: string): void {', '  private noteDraft(field: string, value: string, generation: number = -1): void {'],
  noteDraft: ['  private noteDraft(field: string, value: string, generation: number = -1): void {', '  /**\n   * 输入框已经接受 Host 值'],
  clearDraft: ['  private clearDraft(field: string, generation: number = -1): void {', '  private notifyFontFocusReset(field: string, generation: number = -1): void {'],
  notifyFontFocusReset: ['  private notifyFontFocusReset(field: string, generation: number = -1): void {', '  private commitDraft(field: string, value: string, generation: number = -1): void {'],
  commitDraft: ['  private commitDraft(field: string, value: string, generation: number = -1): void {', '  private flushDrafts(): void {'],
  flushDrafts: ['  private flushDrafts(): void {', '  private currentSize(spec: DesktopFontSizeSpec): number {'],
  currentSize: ['  private currentSize(spec: DesktopFontSizeSpec): number {', '  private async write(field: string, value: string | number): Promise<void> {'],
  dismissEditing: ['  private dismissEditing(): void {', '  private async write(field: string, value: string | number): Promise<void> {'],
  write: ['  private async write(field: string, value: string | number): Promise<void> {', '  private step(spec: DesktopFontSizeSpec, delta: number): void {'],
  step: ['  private step(spec: DesktopFontSizeSpec, delta: number): void {', '  private appearanceValue(): string {'],
  appearanceValue: ['  private appearanceValue(): string {', '  @Builder']
};

const ROW_METHODS = {
  aboutToAppear: ['  aboutToAppear(): void {', '  private onGenerationChange(): void {'],
  onGenerationChange: ['  private onGenerationChange(): void {', '  private releaseStaleFocus(): void {'],
  releaseStaleFocus: ['  private releaseStaleFocus(): void {', '  private onFontInputFocus(): void {'],
  onFontInputFocus: ['  private onFontInputFocus(): void {', '  private onFontInputBlur(): void {'],
  onFontInputBlur: ['  private onFontInputBlur(): void {', '  private inputArmed(): boolean {'],
  inputArmed: ['  private inputArmed(): boolean {', '  private syncDraft(): void {'],
  syncDraft: ['  private syncDraft(): void {', '  private syncConfirmed(): void {'],
  syncConfirmed: ['  private syncConfirmed(): void {', '  private changeDraft(value: string, preview?: PreviewText): void {'],
  changeDraft: ['  private changeDraft(value: string, preview?: PreviewText): void {', '  private shown(): string {'],
  shown: ['  private shown(): string {', '  private commit(): void {'],
  commit: ['  private commit(): void {', '  private submit(event: SubmitEvent): void {'],
  submit: ['  private submit(event: SubmitEvent): void {', '  aboutToDisappear(): void {'],
  aboutToDisappear: ['  aboutToDisappear(): void {', '  build() {']
};

function buildQueueModule(queueSource) {
  const code = strip(queueSource);
  assert.match(code, /class SettingsWriteQueue/, '队列类没有被剥离出来');
  assert.match(code, /class SettingsWriteLanes/, '命名空间分道入口没有被剥离出来');
  return new Function('SettingsWriteOutcome',
    `${code}\nreturn { SettingsWriteQueue, SettingsWriteLanes, SettingsDescribeOrder };`)(OUTCOME);
}

function buildAccountBoundary(hubSource) {
  const code = asFunction(slice(hubSource, '  noteSettingAccountBoundary(): void {',
    '  noteSettingWriteRecovery(ns: string,'));
  return new Function(`${stripTypeScriptTypes(code)}\nreturn noteSettingAccountBoundary;`)();
}

function buildRecoveryApi(hubSource) {
  const note = asFunction(slice(hubSource, '  noteSettingWriteRecovery(ns: string,',
    '  /** 取走当前世代'));
  const take = asFunction(slice(hubSource, '  takeSettingWriteRecoveries(ns: string): SettingsWriteRecovery[] {',
    '  private settingWriteFence(): SettingsWriteFence {'));
  const body = stripTypeScriptTypes(`${note}\n\n${take}`);
  return new Function('SessionHub',
    `${body}\nreturn { noteSettingWriteRecovery, takeSettingWriteRecoveries };`)({
    MAX_SETTING_WRITE_RECOVERIES: 12
  });
}

// Other methods can appear between neighboring anchors. Only extract the
// requested class member, including its closing brace.
function themeMethod(source, start, end) {
  const fragment = slice(source, start, end);
  const close = fragment.indexOf('\n  }');
  assert.ok(close >= 0, '缺少方法结束位置：' + start);
  return asFunction(fragment.slice(0, close + 4));
}

function buildThemeApi(themeSource, SessionHub) {
  let code = '';
  for (const key of Object.keys(THEME_METHODS)) {
    const [start, end] = THEME_METHODS[key];
    code += `${themeMethod(themeSource, start, end)}\n\n`;
  }
  const body = stripTypeScriptTypes(code);
  const names = Object.keys(THEME_METHODS).join(', ');
  return new Function('publishDesktopAppearance', 'SettingsWriteOutcome', 'SessionHub', 'desktopFontSize', 'desktopAppearance',
    'desktopFontDocumentValue', 'DESKTOP_TEXT_SIZE', 'DESKTOP_CODE_SIZE', 'DESKTOP_TERMINAL_SIZE',
    'DESKTOP_THEME_NS', 'desktopThemeHostChangeCopy',
    `${body}\nreturn { ${names} };`)(() => {}, OUTCOME, SessionHub, desktopFontSize, desktopAppearance,
    desktopFontDocumentValue, TEXT_SIZE, CODE_SIZE, TERMINAL_SIZE, THEME_NS, desktopThemeHostChangeCopy);
}

function buildRowApi(themeSource) {
  let code = '';
  for (const key of Object.keys(ROW_METHODS)) {
    const [start, end] = ROW_METHODS[key];
    code += `${themeMethod(themeSource, start, end)}\n\n`;
  }
  const body = stripTypeScriptTypes(code);
  const names = Object.keys(ROW_METHODS).join(', ');
  return new Function('desktopFontInputValue', 'desktopFontDocumentValue', 'SessionHub',
    `${body}\nreturn { ${names} };`)(desktopFontInputValue, desktopFontDocumentValue, ROW_AUTHORITY);
}

function makeItem(field, textValue, extra = {}) {
  return {
    key: `${THEME_NS}.${field}`, label: field, hint: '', kind: 'TEXT', boolValue: false,
    textValue, options: [], choices: [], readOnly: false, hostWritable: true, appliesLive: true,
    origin: 'host', userSet: false, credentialRef: false, valueType: 'STRING', ...extra
  };
}

function makeThemeUi(api, hub, items, pending = new Map(), locale = 'en') {
  const ui = {
    items, locale, pending, pendingGeneration: new Map(), hostGeneration: 1,
    problem: '', problemField: '', drafts: new Map(),
    draftGeneration: new Map(), disposed: false, recoveriesRead: false, focusClears: [],
    item(field) { return this.items.find((entry) => entry.key === `${THEME_NS}.${field}`); },
    captureSurfaceSnapshot() { return undefined; },
    copy() { return desktopThemeCopy(this.locale); },
    getUIContext() {
      return {
        getFocusController: () => ({
          clearFocus: () => { this.focusClears.push('clearFocus'); }
        })
      };
    }
  };
  Object.assign(ui, api);
  return ui;
}

function makeRow(api) {
  const row = {
    current: '', draft: '', composing: false, edited: false, confirmed: true, locked: false,
    generation: 1, seedGeneration: -1, editGeneration: -1,
    focused: true, armedGeneration: 1, focusResetGeneration: -1,
    syncedOnce: false, suppressDraftClear: false, commits: [], commitGenerations: [],
    drafts: [], draftGenerations: [], draftClears: [], focusResets: [], focusClears: [],
    onCommit(value, generation) { this.commits.push(value); this.commitGenerations.push(generation); },
    onDraft(value, generation) { this.drafts.push(value); this.draftGenerations.push(generation); },
    onDraftClear(generation) { this.draftClears.push(generation); },
    onGenerationFocusReset(generation) { this.focusResets.push(generation); },
    getUIContext() {
      return {
        getFocusController: () => ({
          clearFocus: () => { this.focusClears.push('clearFocus'); }
        })
      };
    }
  };
  Object.assign(row, api);
  return row;
}

function makeQueue(QueueClass, executor) {
  const state = {
    fence: { epoch: 1, authority: 'host-a' },
    calls: [],
    resolvers: []
  };
  const defaultExecutor = (ns, path, value) => {
    state.calls.push({ ns, path: path.join('.'), value });
    return Promise.resolve(ok(true));
  };
  const run = executor === undefined ? defaultExecutor : executor;
  const queue = new QueueClass((ns, path, value, fence) => run(ns, path, value, fence),
    () => state.fence);
  const hub = {
    generation: 1,
    recoveries: [],
    writeSettingPath(ns, path, value) { return queue.enqueue(ns, path, value); },
    settingWriteGeneration() { return this.generation; },
    noteSettingWriteRecovery(ns, path, value, message, generation) {
      if (generation !== this.generation) { return; }
      this.recoveries.push({ ns, path: path.slice(), value, message, generation });
    },
    takeSettingWriteRecoveries(ns) {
      const taken = this.recoveries.filter((entry) => entry.ns === ns && entry.generation === this.generation);
      this.recoveries = this.recoveries.filter((entry) => entry.ns !== ns || entry.generation !== this.generation);
      return taken;
    }
  };
  return { queue, hub, state };
}

function controlled() {
  const calls = [];
  const resolvers = [];
  return {
    calls,
    resolvers,
    executor(ns, path, value, fence) {
      return new Promise((resolve) => {
        calls.push({ ns, path: path.join('.'), value, fence });
        resolvers.push(resolve);
      });
    }
  };
}

function ok(confirmed = true) {
  return { outcome: OUTCOME.OK, actualRevision: 1, message: 'ok', confirmed };
}

function failed(message = 'failed') {
  return { outcome: OUTCOME.FAILED, actualRevision: -1, message };
}

function conflict(message = 'conflict') {
  return { outcome: OUTCOME.CONFLICT, actualRevision: 2, message };
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function runAll(sources) {
  ROW_AUTHORITY.generation = 1;
  checkStatic(sources);
  const QueueModule = buildQueueModule(sources.queue);
  const QueueClass = QueueModule.SettingsWriteQueue;
  const LanesClass = QueueModule.SettingsWriteLanes;
  const accountBoundary = buildAccountBoundary(sources.hub);
  const recoveryApi = buildRecoveryApi(sources.hub);
  const rowApi = buildRowApi(sources.theme);
  const themeApiFor = (hub) => buildThemeApi(sources.theme, { shared: () => hub });

  // 1) 写请求在飞时界面仍可点；连续两次步进不能被吞。
  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'dark'), makeItem('fontSize', '13')]);

    ui.step(TEXT_SIZE, 1);
    assert.equal(ctl.calls.length, 1, '第一下步进应立即下发');
    assert.equal(ctl.calls[0].value, 14);
    assert.equal(ui.pending.get('fontSize'), '14');
    assert.equal(ui.canWrite('preference'), true, '字号在飞时外观必须仍可写');

    ui.step(TEXT_SIZE, 1);
    assert.equal(ui.pending.get('fontSize'), '15', '第二下必须基于 pending 的 14 算到 15');
    assert.equal(ctl.calls.length, 1, '同一命名空间只能有一条在飞；第二下必须排队');

    ctl.resolvers[0](ok(true));
    await flush();
    assert.equal(ctl.calls.length, 2, '第一下回来后第二下才下发');
    assert.equal(ctl.calls[1].value, 15, '排队下发的是 15，不是重复的 14');
    ctl.resolvers[1](ok(true));
    await queue.whenIdle();
    assert.equal(ui.pending.get('fontSize'), '15', '快照未回来前保留用户最后意图');
  }

  // 2) 同字段反向：light → dark，最终是最后一次意图。
  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'dark'), makeItem('fontSize', '13')]);

    ui.write('preference', 'light');
    ui.write('preference', 'dark');
    assert.equal(ui.pending.get('preference'), 'dark');
    assert.equal(ctl.calls.length, 1, '反向点击也必须串行');
    ctl.resolvers[0](ok(true));
    await flush();
    assert.equal(ctl.calls.length, 2);
    assert.equal(ctl.calls[1].value, 'dark');
    ctl.resolvers[1](ok(true));
    await queue.whenIdle();
    assert.equal(ui.appearanceValue(), 'dark', '最终外观必须是用户最后点的 dark');
  }

  // 3) 跨字段顺序与 revision 递进。
  {
    let revision = 4;
    const calls = [];
    const executor = (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value, revision });
      revision += 1;
      return Promise.resolve(ok(true));
    };
    const { queue, hub } = makeQueue(QueueClass, executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'dark'), makeItem('fontSize', '13'),
      makeItem('textFontFamily', '')]);

    ui.write('preference', 'light');
    ui.write('fontSize', 15);
    ui.write('textFontFamily', '"Inter"');
    await flush();
    await queue.whenIdle();
    assert.deepEqual(calls.map((call) => `${call.ns}:${call.path}=${call.value}`),
      ['ui-theme:preference=light', 'ui-theme:fontSize=15', 'ui-theme:textFontFamily="Inter"'],
      '跨字段必须按用户顺序一条条下发');
    assert.deepEqual(calls.map((call) => call.revision), [4, 5, 6],
      '每条都应在上一轮回读后再取新 revision');
  }

  // 3b) 同一字段的第二次步进夹在别的字段后面：可以合并也不能跳过中间字段。
  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'dark'), makeItem('fontSize', '13')]);
    ui.write('fontSize', 14);
    ui.write('preference', 'light');
    ui.write('fontSize', 15);
    assert.equal(ctl.calls.length, 1);
    ctl.resolvers[0](ok(true));
    await flush();
    assert.equal(ctl.calls.length, 2);
    assert.equal(ctl.calls[1].value, 'light', '中间的外观不能被后面的字号步进顶掉');
    ctl.resolvers[1](ok(true));
    await flush();
    assert.equal(ctl.calls.length, 3);
    assert.equal(ctl.calls[2].value, 15, '字号最终步进仍要下发');
    ctl.resolvers[2](ok(true));
    await queue.whenIdle();
  }

  // 4) 失败：停止该世代后续写入，不能假装成功。
  {
    const calls = [];
    const executor = (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(failed('连接断开了'));
    };
    const { queue } = makeQueue(QueueClass, executor);
    const first = queue.enqueue('ui-theme', ['fontSize'], 14);
    const second = queue.enqueue('ui-theme', ['fontSize'], 15);
    const third = queue.enqueue('llm-pi-ai', ['providers'], 'x');
    const results = await Promise.all([first, second, third]);
    assert.equal(calls.length, 1, '失败后不得继续在未知状态上写');
    assert.ok(results.every((result) => result.outcome !== OUTCOME.OK), '失败不得被当成成功');
    assert.match(results[1].message, /后续改动已暂停/, '后续意图必须收到明确停止原因');
  }

  // 5) 修订冲突：只停同一命名空间，别的命名空间继续。
  {
    const calls = [];
    const executor = (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      if (ns === 'ui-theme' && calls.length === 1) { return Promise.resolve(conflict('已被其他客户端改过')); }
      return Promise.resolve(ok(true));
    };
    const { queue } = makeQueue(QueueClass, executor);
    const first = queue.enqueue('ui-theme', ['preference'], 'light');
    const second = queue.enqueue('ui-theme', ['preference'], 'dark');
    const other = queue.enqueue('llm-pi-ai', ['providers'], 'x');
    const [r1, r2, r3] = await Promise.all([first, second, other]);
    assert.equal(calls.length, 2, '冲突后同命名空间不应再下发');
    assert.equal(calls[1].ns, 'llm-pi-ai', '其他命名空间应继续');
    assert.notEqual(r1.outcome, OUTCOME.OK);
    assert.notEqual(r2.outcome, OUTCOME.OK);
    assert.match(r2.message, /同一命名空间/, '被停止的意图必须说清原因');
    assert.equal(r3.outcome, OUTCOME.OK);
  }

  // 5b) 共享入口按命名空间分道：一个 ns 的载体失败/在飞不能误伤另一个 ns。
  {
    const calls = [];
    const lanes = new LanesClass(
      (ns, path, value) => {
        calls.push({ ns, path: path.join('.'), value });
        return Promise.resolve(ns === 'ui-theme' ? failed('主题传输失败') : ok(true));
      },
      () => ({ epoch: 1, authority: 'host-a' }));
    const themeFirst = lanes.enqueue('ui-theme', ['preference'], 'light');
    const themeSecond = lanes.enqueue('ui-theme', ['preference'], 'dark');
    const pi = lanes.enqueue('llm-pi-ai', ['providers'], 'x');
    const [t1, t2, p] = await Promise.all([themeFirst, themeSecond, pi]);
    assert.notEqual(t1.outcome, OUTCOME.OK);
    assert.notEqual(t2.outcome, OUTCOME.OK);
    assert.equal(p.outcome, OUTCOME.OK, '主题命名空间失败不得连带 pi-ai 失败');
    assert.equal(calls.filter((call) => call.ns === 'llm-pi-ai').length, 1,
      '另一个命名空间必须照常下发');
  }
  {
    const ctl = controlled();
    const lanes = new LanesClass((ns, path, value) => ctl.executor(ns, path, value),
      () => ({ epoch: 1, authority: 'host-a' }));
    const theme = lanes.enqueue('ui-theme', ['fontSize'], 14);
    const pi = lanes.enqueue('llm-pi-ai', ['providers'], 'x');
    await flush();
    assert.equal(ctl.calls.length, 2, '不同命名空间可以各有一条在飞，不被彼此阻塞');
    ctl.resolvers[0](ok(true));
    ctl.resolvers[1](ok(true));
    assert.equal((await theme).outcome, OUTCOME.OK);
    assert.equal((await pi).outcome, OUTCOME.OK);
  }
  {
    const ctl = controlled();
    const state = { fence: { epoch: 1, authority: 'host-a' } };
    const lanes = new LanesClass((ns, path, value) => ctl.executor(ns, path, value),
      () => state.fence);
    const old = lanes.enqueue('ui-theme', ['preference'], 'light');
    await flush();
    assert.equal(ctl.calls.length, 1, '旧世代请求在飞');
    state.fence = { epoch: 2, authority: 'host-b' };
    lanes.reset();
    const fresh = lanes.enqueue('ui-theme', ['preference'], 'dark');
    await flush();
    assert.equal(ctl.calls.length, 2, '换代后新表的写不被旧在飞请求阻塞');
    ctl.resolvers[1](ok(true));
    assert.equal((await fresh).outcome, OUTCOME.OK);
    ctl.resolvers[0](ok(true));
    const stale = await old;
    assert.notEqual(stale.outcome, OUTCOME.OK, '旧表在飞回包仍按旧 fence 判失败');
    assert.match(stale.message, /宿主或账号已切换/);
  }


  {
    const ctl = controlled();
    const { queue, hub, state } = makeQueue(QueueClass, ctl.executor);
    const first = queue.enqueue('ui-theme', ['preference'], 'light');
    const second = queue.enqueue('ui-theme', ['preference'], 'dark');
    state.fence = { epoch: 2, authority: 'host-b' };
    hub.generation = 2;
    ctl.resolvers[0](ok(true));
    const r1 = await first;
    const r2 = await second;
    assert.equal(ctl.calls.length, 1, '旧宿主排队项不得发送到新宿主');
    assert.notEqual(r1.outcome, OUTCOME.OK, '切换后在飞回包不能声称成功');
    assert.match(r1.message, /宿主或账号已切换/);
    assert.notEqual(r2.outcome, OUTCOME.OK);
    assert.match(r2.message, /宿主或账号已切换/);

    const next = queue.enqueue('ui-theme', ['preference'], 'system');
    await flush();
    assert.equal(ctl.calls.length, 2, '新世代的新意图应正常下发');
    assert.deepEqual(ctl.calls[1].fence, { epoch: 2, authority: 'host-b' });
    ctl.resolvers[1](ok(true));
    assert.equal((await next).outcome, OUTCOME.OK);
    await queue.whenIdle();
  }

  // 6b) 同一 Host 换账号：不是 configure/disconnect，但权威身份边界必须让旧队列/草稿 fail closed；
  // 新账号的新意图仍能写。
  {
    const ctl = controlled();
    const fake = {
      hostEpoch: 1, notified: 0, resets: 0,
      notify() { this.notified += 1; },
      settingWrites: { resets: 0, reset() { this.resets += 1; } },
      settingsDescribes: { resets: 0, reset() { this.resets += 1; } }
    };
    const queue = new QueueClass(ctl.executor,
      () => ({ epoch: fake.hostEpoch, authority: 'host-a' }));
    const hub = {
      recoveries: [],
      writeSettingPath(ns, path, value) { return queue.enqueue(ns, path, value); },
      settingWriteGeneration() { return fake.hostEpoch; },
      noteSettingWriteRecovery(ns, path, value, message, generation) {
        if (generation !== fake.hostEpoch) { return; }
        this.recoveries.push({ ns, path: path.slice(), value, message, generation });
      },
      takeSettingWriteRecoveries(ns) {
        const taken = this.recoveries.filter((entry) => entry.ns === ns && entry.generation === fake.hostEpoch);
        this.recoveries = this.recoveries.filter((entry) => entry.ns !== ns || entry.generation !== fake.hostEpoch);
        return taken;
      }
    };
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '"old"')]);
    ui.write('textFontFamily', '"new"');
    await flush();
    assert.equal(ctl.calls.length, 1, '旧身份的写在飞');
    ui.noteDraft('textFontFamily', 'old', 1);
    accountBoundary.call(fake);
    assert.equal(fake.hostEpoch, 2, '权威账号边界必须递增同一世代号');
    assert.equal(fake.notified, 1, '账号边界必须通知界面重新对账');
    assert.equal(fake.settingWrites.resets, 1, '账号边界必须换掉旧分道表，避免旧请求阻塞新身份');
    assert.equal(fake.settingsDescribes.resets, 1, '账号边界必须换掉旧快照顺序表，旧快照不得覆盖新账号');
    // 新账号的快照到了：旧账号 pending 与字体草稿都必须撤掉，不能继续展示/提交。
    ui.reconcilePending();
    assert.equal(ui.pending.has('textFontFamily'), false, '旧账号 pending 必须撤掉');
    assert.equal(ui.drafts.has('textFontFamily'), false, '旧账号草稿必须撤掉');
    ui.aboutToDisappear();
    assert.equal(ctl.calls.length, 1, '旧账号草稿不得在关闭时重放到新身份');
    ctl.resolvers[0](ok(true));
    await flush();
    await queue.whenIdle();
    assert.equal(ctl.calls.length, 1, '旧账号在飞回包不能触发新写');
    assert.equal(hub.recoveries.length, 0, '旧账号的失败不能冒充新账号的关闭期失败');
    // 新账号：同样字段可以正常写，且围栏已经是 epoch 2。
    const fresh = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '"old"')]);
    fresh.write('textFontFamily', '"fresh"');
    await flush();
    assert.equal(ctl.calls.length, 2, '新身份的新意图应正常下发');
    assert.deepEqual(ctl.calls[1].fence, { epoch: 2, authority: 'host-a' });
    ctl.resolvers[1](ok(true));
    await queue.whenIdle();

    // unknown/late 身份：没有确认边界就不递增，旧写入照常完成。
    const unknownFake = { hostEpoch: 1, notified: 0, notify() { this.notified += 1; } };
    const unknownQueue = new QueueClass(() => Promise.resolve(ok(true)),
      () => ({ epoch: unknownFake.hostEpoch, authority: 'host-a' }));
    const unknownResult = await unknownQueue.enqueue('ui-theme', ['preference'], 'light');
    assert.equal(unknownResult.outcome, OUTCOME.OK, '未知/迟到身份不得误伤合法写入');
    assert.equal(unknownFake.hostEpoch, 1, '未知身份不得自行递增世代');
  }


  {
    const row = makeRow(rowApi);
    row.syncDraft();
    const fakeHub = { generation: 1, settingWriteGeneration() { return this.generation; } };
    const themeApi = themeApiFor(fakeHub);
    const ui = makeThemeUi(themeApi, fakeHub, [makeItem('fontSize', '13'),
      makeItem('textFontFamily', '')], new Map([['fontSize', '14']]));
    assert.equal(ui.canWrite('textFontFamily'), true, '别的字段 pending 不能锁住字体输入');
    row.locked = !ui.canWrite('textFontFamily');

    row.changeDraft('987654321');
    assert.equal(row.drafts[row.drafts.length - 1], '987654321', '输入过程要镜像草稿');
    row.commit();
    assert.deepEqual(row.commits, ['"987654321"'], 'blur 必须提交正在输入的字体草稿');

    row.current = '"987654321"';
    row.syncDraft();
    assert.equal(row.draft, '987654321', '成功后接受 Host 值');
    row.changeDraft('New Font');
    row.current = '"987654321"';
    row.syncDraft();
    assert.equal(row.draft, 'New Font', 'Host 旧快照不能冲掉用户后来输入的新草稿');
    row.current = '';
    row.syncDraft();
    assert.equal(row.draft, 'New Font', '写失败回退旧值时也必须保留可恢复草稿');
    row.composing = true;
    row.current = 'external';
    row.syncDraft();
    assert.equal(row.draft, 'New Font', 'IME 组合过程中不得改写草稿');

    // 乐观 pending 阶段：current 已是用户值但 Host 未确认，不能把 edited 清掉；
    // 否则失败回退旧值时会冲掉刚提交的草稿。
    const optimistic = makeRow(rowApi);
    optimistic.syncDraft();
    optimistic.changeDraft('PendingDraft');
    optimistic.commit();
    optimistic.confirmed = false;
    optimistic.current = '"PendingDraft"';
    optimistic.syncDraft();
    assert.equal(optimistic.draft, 'PendingDraft');
    assert.equal(optimistic.edited, true, 'pending 未确认时不能把草稿标成已确认');
    optimistic.commit();
    assert.equal(optimistic.edited, true, 'pending 未确认时重复 blur 也不能清除草稿状态');
    optimistic.confirmed = true;
    optimistic.current = '';
    optimistic.syncDraft();
    optimistic.syncConfirmed();
    await flush();
    assert.equal(optimistic.draft, 'PendingDraft', '失败回退后仍要保留草稿');
  }

  // Review 回归：Host 还是 old，在飞的写是 new；用户改回 old 后关闭页面。
  // 关闭时 old 与 Host 当前值相同，但 pending 里有一个不同的 new 未确认，
  // 所以 old 不是空操作，必须追加到队列，最终覆盖在飞的 new。
  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '"old"')]);
    ui.write('textFontFamily', '"new"');
    await flush();
    assert.equal(ctl.calls.length, 1);
    assert.equal(ctl.calls[0].value, '"new"', '先发出的必须是用户当时的 new');
    ui.noteDraft('textFontFamily', 'old', 1);
    ui.aboutToDisappear();
    ctl.resolvers[0](ok(true));
    await flush();
    assert.equal(ctl.calls.length, 2,
      'closing a reverted font draft must enqueue the old value after an in-flight new value');
    assert.equal(ctl.calls[1].value, '"old"', '关闭时排队的必须是用户最后的 old');
    ctl.resolvers[1](ok(true));
    await queue.whenIdle();
    assert.equal(ctl.calls[ctl.calls.length - 1].value, '"old"', '最终生效的必须是最后意图 old');
  }


  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '')]);
    ui.noteDraft('textFontFamily', '987654321', 1);
    ui.aboutToDisappear();
    assert.equal(ui.disposed, true, '关闭后组件应标记销毁');
    assert.equal(ui.pending.get('textFontFamily'), '"987654321"', '关闭时保留最小 pending 记录，便于旧观测/诊断');
    assert.equal(ctl.calls.length, 1, '关闭前要把草稿排进队列');
    assert.equal(ctl.calls[0].value, '"987654321"');
    ctl.resolvers[0](ok(true));
    await flush();
    assert.equal(ui.problem, '', '组件销毁后的回包不得再改界面状态');
    await queue.whenIdle();

    const switchQueue = makeQueue(QueueClass, () => Promise.resolve(ok(true)));
    const switchedApi = themeApiFor(switchQueue.hub);
    const switched = makeThemeUi(switchedApi, switchQueue.hub, [makeItem('textFontFamily', '')]);
    switched.noteDraft('textFontFamily', 'OldHostDraft', 1);
    switchQueue.hub.generation = 2;
    switched.aboutToDisappear();
    assert.equal(switched.pending.has('textFontFamily'), false, '旧宿主草稿不得在页面关闭时重放到新宿主');
  }

  // 8b) 关闭页面后失败：结果不能在界面消失中丢掉，重新打开时补提示；已被 Host 兑现则不吓用户。
  {
    const rec = { hostEpoch: 1, settingWriteRecoveries: [] };
    recoveryApi.noteSettingWriteRecovery.call(rec, 'ui-theme', ['textFontFamily'], '"new"', 'close failed', 1);
    recoveryApi.noteSettingWriteRecovery.call(rec, 'ui-theme', ['textFontFamily'], '"newer"', 'close failed again', 1);
    assert.equal(rec.settingWriteRecoveries.length, 1, '同一字段同世代只保留最后一条');
    rec.hostEpoch = 2;
    assert.deepEqual(recoveryApi.takeSettingWriteRecoveries.call(rec, 'ui-theme'), [],
      '旧世代的关闭期失败必须丢弃，不能冒充新身份');
    recoveryApi.noteSettingWriteRecovery.call(rec, 'ui-theme', ['preference'], 'light', 'theme fail', 2);
    recoveryApi.noteSettingWriteRecovery.call(rec, 'llm-pi-ai', ['providers'], 'x', 'pi fail', 2);
    assert.equal(recoveryApi.takeSettingWriteRecoveries.call(rec, 'ui-theme').length, 1,
      '不同命名空间的记忆必须分开消费');
    assert.equal(recoveryApi.takeSettingWriteRecoveries.call(rec, 'llm-pi-ai').length, 1,
      'pi-ai 的记录不能被主题消费掉');

    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '"old"')]);
    ui.noteDraft('textFontFamily', 'new', 1);
    ui.aboutToDisappear();
    ctl.resolvers[0](failed('关闭时连接断开了'));
    await flush();
    assert.equal(hub.recoveries.length, 1, '关闭期失败必须落到 app 级恢复记录');
    // R16 LOC15-07：恢复提示跟随 locale；中文场景保留原断言（zh 字典），另设英文场景断言英文文案。
    const reopened = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '"old"')], new Map(), 'zh');
    reopened.aboutToAppear();
    assert.match(reopened.problem, /上次关闭设置时这项改动未确认/, '重新打开必须提示关闭期失败');
    assert.match(reopened.problem, /连接断开/, '提示必须带原始可执行原因');
    assert.equal(hub.recoveries.length, 0, '恢复提示只能消费一次');
    await queue.whenIdle();

    // 英文 locale：同一条关闭期失败必须用英文播报（LOC15-07 / a11y F8）。
    const ctlEn = controlled();
    const { queue: queueEn, hub: hubEn } = makeQueue(QueueClass, ctlEn.executor);
    const themeApiEn = themeApiFor(hubEn);
    const uiEn = makeThemeUi(themeApiEn, hubEn, [makeItem('textFontFamily', '"old"')], new Map(), 'en');
    uiEn.noteDraft('textFontFamily', 'new', 1);
    uiEn.aboutToDisappear();
    ctlEn.resolvers[0](failed('close socket closed'));
    await flush();
    const reopenedEn = makeThemeUi(themeApiEn, hubEn, [makeItem('textFontFamily', '"old"')], new Map(), 'en');
    reopenedEn.aboutToAppear();
    assert.match(reopenedEn.problem, /This change was not confirmed when settings closed/,
      '英文 locale 必须播报英文恢复提示');
    assert.match(reopenedEn.problem, /close socket closed/, '英文恢复提示仍带原始原因');
    assert.ok(!/[\u4e00-\u9fff]/.test(reopenedEn.problem), '英文 locale 提示不得混入中文');
    await queueEn.whenIdle();

    const caught = controlled();
    const caughtHub = makeQueue(QueueClass, caught.executor).hub;
    const caughtApi = themeApiFor(caughtHub);
    const caughtUi = makeThemeUi(caughtApi, caughtHub, [makeItem('textFontFamily', '"old"')]);
    caughtUi.noteDraft('textFontFamily', 'new', 1);
    caughtUi.aboutToDisappear();
    caught.resolvers[0]({ outcome: OUTCOME.OK, actualRevision: 1, message: '回读失败', confirmed: false });
    await flush();
    const caughtReopened = makeThemeUi(caughtApi, caughtHub, [makeItem('textFontFamily', '"new"')]);
    caughtReopened.aboutToAppear();
    assert.equal(caughtReopened.problem, '', 'Host 快照已经显示目标值时，关闭期提示应自动撤掉');
  }

  // 8c) 关闭时还有外观/字号 pending 在飞：失败同样要留下恢复提示。
  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'dark')]);
    ui.write('preference', 'light');
    ui.aboutToDisappear();
    ctl.resolvers[0](failed('写入时连接断开了'));
    await flush();
    assert.equal(hub.recoveries.length, 1, '在飞失败在页面关闭后也要有恢复记录');
    const reopened = makeThemeUi(themeApi, hub, [makeItem('preference', 'dark')], new Map(), 'zh');
    reopened.aboutToAppear();
    assert.match(reopened.problem, /上次关闭设置时这项改动未确认/);
    await queue.whenIdle();
  }

  // 9) 写成功但回读失败：保留 Host 收下的值，但必须明确说"界面未确认"。
  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'dark')]);
    ui.write('preference', 'light');
    ctl.resolvers[0]({ outcome: OUTCOME.OK, actualRevision: 1,
      message: 'Host 已接受写入，但重新读取设置失败；界面可能仍显示旧值。', confirmed: false });
    await flush();
    assert.equal(ui.pending.get('preference'), 'light', 'Host 已接受的值应保留');
    assert.match(ui.problem, /重新读取设置失败/, '回读失败不能静默声称已同步');
    ui.items = [makeItem('preference', 'light')];
    ui.reconcilePending();
    assert.equal(ui.pending.has('preference'), false);
    assert.equal(ui.problem, '', '后续快照兑现后撤掉提示');
    await queue.whenIdle();
  }

  // 10) 字体草稿在宿主切换后 blur：提示并保留草稿，不往新宿主写。
  {
    const calls = [];
    const executor = (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    };
    const { hub } = makeQueue(QueueClass, executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '')]);
    ui.locale = 'zh';
    ui.noteDraft('textFontFamily', 'OldDraft', 1);
    hub.generation = 2;
    ui.commitDraft('textFontFamily', '"OldDraft"');
    assert.equal(calls.length, 0, '旧宿主草稿不得提交到新宿主');
    assert.match(ui.problem, /宿主或账号已切换/);
    assert.equal(ui.drafts.get('textFontFamily'), 'OldDraft', '旧草稿必须保留给用户确认');
  }

  // 11) Host 切换后旧宿主的 pending 不能继续盖在新宿主界面上；新世代意图要保留。
  {
    const ctl = controlled();
    const { queue, hub } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'system'), makeItem('fontSize', '13')]);

    ui.write('preference', 'dark');
    assert.equal(ui.pending.get('preference'), 'dark', '旧宿主意图先产生');
    hub.generation = 2;
    // 切换后的新意图：它属于新世代，哪怕界面还没收到新快照也不能被撤掉。
    ui.write('fontSize', 15);
    assert.equal(ui.pending.get('fontSize'), '15');

    ui.items = [makeItem('preference', 'light'), makeItem('fontSize', '13')];
    ui.reconcilePending();
    assert.equal(ui.pending.has('preference'), false, '旧宿主 pending 必须撤掉');
    assert.equal(ui.pending.get('fontSize'), '15', '新宿主上刚产生的意图不能被当成旧值清掉');

    ctl.resolvers[0](ok(true));
    await flush();
    assert.equal(ui.pending.get('fontSize'), '15', '旧宿主回包不能清掉新世代 pending');
    ctl.resolvers[1](ok(true));
    await queue.whenIdle();
  }

  // 12) 输入框接受 Host 新值后，关闭兜底草稿必须撤掉，不能用旧草稿覆盖新值。
  {
    const { hub } = makeQueue(QueueClass);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', 'NewHost')]);
    const row = makeRow(rowApi);
    row.current = 'NewHost';
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.onDraftClear = (generation) => { ui.clearDraft('textFontFamily', generation); };
    row.syncDraft();

    row.changeDraft('OldDraft');
    assert.equal(ui.drafts.get('textFontFamily'), 'OldDraft');
    row.current = 'OldDraft';
    row.syncDraft();
    assert.equal(ui.drafts.has('textFontFamily'), false, '接受 Host 值后兜底草稿应撤掉');
  }

  // 13) 跨世代同字段同值：旧世代写还在飞，换代 + 对账撤掉旧 pending 后，
  //     新世代对同一字段写回同一个值；旧回包按旧 fence 失败，不能清新 pending、
  //     也不能把“宿主已切换”的过期错误挂到新身份界面上。
  {
    const ctl = controlled();
    const { queue, hub, state } = makeQueue(QueueClass, ctl.executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('preference', 'system')]);
    ui.write('preference', 'dark');
    assert.equal(ui.pending.get('preference'), 'dark');
    assert.equal(ctl.calls.length, 1, '旧世代写先在飞');

    hub.generation = 2;
    state.fence = { epoch: 2, authority: 'host-b' };
    ui.items = [makeItem('preference', 'system')];
    ui.reconcilePending();
    assert.equal(ui.pending.has('preference'), false, '旧世代 pending 应被对账撤掉');

    ui.write('preference', 'dark');
    assert.equal(ui.pending.get('preference'), 'dark', '新世代同字段同值重新 pending');

    ctl.resolvers[0](ok(true));
    await flush();
    assert.equal(ui.pending.get('preference'), 'dark', '旧世代迟到失败不得清掉新世代同值 pending');
    assert.equal(ui.problem, '', '旧世代迟到失败不得显示过期错误');
    assert.equal(ctl.calls.length, 2, '新世代写应在旧请求结算后下发');
    assert.equal(ctl.calls[1].value, 'dark');
    ctl.resolvers[1](ok(true));
    await queue.whenIdle();
    assert.equal(ui.pending.get('preference'), 'dark', '快照未回来前保留新世代意图');
    ui.items = [makeItem('preference', 'dark')];
    ui.reconcilePending();
    assert.equal(ui.pending.has('preference'), false, '新世代回读兑现后撤掉 pending');
  }

  // 地方便下面三条用“手动回包”的 Hub：不经过队列围栏，专门让旧世代的
  // 成功/失败/异常在换代之后才到，验证 UI 自己的 generation fence。
  function makeManualHub(generation) {
    const state = { generation, calls: [], resolvers: [], recoveries: [] };
    const hub = {
      state,
      writeSettingPath(ns, path, value) {
        state.calls.push({ ns, path: path.join('.'), value });
        return new Promise((resolve, reject) => { state.resolvers.push({ resolve, reject }); });
      },
      settingWriteGeneration() { return state.generation; },
      noteSettingWriteRecovery(ns, path, value, message, gen) {
        if (gen !== state.generation) { return; }
        state.recoveries.push({ ns, path: path.slice(), value, message, generation: gen });
      },
      takeSettingWriteRecoveries(ns) {
        const taken = state.recoveries.filter((entry) => entry.ns === ns && entry.generation === state.generation);
        state.recoveries = state.recoveries.filter((entry) => entry.ns !== ns || entry.generation !== state.generation);
        return taken;
      }
    };
    return { hub, state };
  }

  // 14) 旧世代迟到**成功**：新世代已经显示“Host 接受但回读未确认”时，
  //     旧成功不能把这句新世代提示清掉，也不能撤掉新 pending。
  {
    const manual = makeManualHub(1);
    const themeApi = themeApiFor(manual.hub);
    const ui = makeThemeUi(themeApi, manual.hub, [makeItem('preference', 'system')]);
    ui.write('preference', 'dark');
    assert.equal(manual.state.calls.length, 1);

    manual.state.generation = 2;
    ui.items = [makeItem('preference', 'system')];
    ui.reconcilePending();
    ui.write('preference', 'dark');
    assert.equal(ui.pending.get('preference'), 'dark');

    manual.state.resolvers[1].resolve({ outcome: OUTCOME.OK, actualRevision: 1,
      message: '新世代回读失败', confirmed: false });
    await flush();
    assert.match(ui.problem, /新世代回读失败/, '当前世代的回读失败必须显示');

    manual.state.resolvers[0].resolve(ok(true));
    await flush();
    assert.match(ui.problem, /新世代回读失败/, '旧世代迟到成功不得清掉新世代的错误提示');
    assert.equal(ui.pending.get('preference'), 'dark', '旧世代迟到成功不得撤掉新世代 pending');
  }

  // 15) 旧世代迟到**异常**：不能清新 pending，也不能显示过期错误；
  //     同一世代自己的异常仍必须清 pending 并显示可执行原因。
  {
    const manual = makeManualHub(1);
    const themeApi = themeApiFor(manual.hub);
    const ui = makeThemeUi(themeApi, manual.hub, [makeItem('preference', 'system')], new Map(), 'zh');
    ui.write('preference', 'dark');
    manual.state.generation = 2;
    ui.items = [makeItem('preference', 'system')];
    ui.reconcilePending();
    ui.write('preference', 'dark');
    assert.equal(ui.pending.get('preference'), 'dark');

    manual.state.resolvers[0].reject(new Error('old socket closed'));
    await flush();
    assert.equal(ui.pending.get('preference'), 'dark', '旧世代迟到异常不得清掉新世代 pending');
    assert.equal(ui.problem, '', '旧世代迟到异常不得显示过期错误');

    manual.state.resolvers[1].reject(new Error('current socket closed'));
    await flush();
    assert.equal(ui.pending.has('preference'), false, '当前世代异常仍要清掉自己的 pending');
    assert.match(ui.problem, /连接层返回了异常/, '当前世代异常仍要显示可执行原因');
  }

  // 16) 当前世代的普通失败仍必须清 pending 并展示原始原因（围栏不能吞掉正常错误）。
  {
    const manual = makeManualHub(1);
    const themeApi = themeApiFor(manual.hub);
    const ui = makeThemeUi(themeApi, manual.hub, [makeItem('preference', 'system')]);
    ui.write('preference', 'light');
    manual.state.resolvers[0].resolve(failed('当前世代连接断开'));
    await flush();
    assert.equal(ui.pending.has('preference'), false, '当前世代失败仍要清 pending');
    assert.match(ui.problem, /当前世代连接断开/, '当前世代失败必须展示原始原因');
  }

  // 17) G1 在字体输入框里编辑草稿；G2 发生 Host/账号切换，父组件 reconcile 删掉
  //     drafts/draftGeneration。旧子行仍显示旧草稿时 blur 迟到：绝不能写进新 Host。
  //     子行收到新 generation 后必须同步作废旧输入；但在新世代里显式重新编辑可以提交。
  {
    const calls = [];
    const executor = (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    };
    const { hub } = makeQueue(QueueClass, executor);
    const themeApi = themeApiFor(hub);
    const ui = makeThemeUi(themeApi, hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.onDraftClear = (generation) => { ui.clearDraft('textFontFamily', generation); };
    row.syncDraft();
    row.changeDraft('OldUserDraft');
    assert.equal(row.editGeneration, 1, 'G1 输入必须携带起始世代');
    assert.equal(ui.drafts.get('textFontFamily'), 'OldUserDraft');
    assert.equal(ui.draftGeneration.get('textFontFamily'), 1);

    hub.generation = 2;
    ui.items = [makeItem('textFontFamily', '"hostNew"')];
    ui.reconcilePending();
    assert.equal(ui.drafts.has('textFontFamily'), false, 'G2 对账必须删掉旧世代草稿记录');
    assert.equal(row.draft, 'OldUserDraft', '反证：子行此时仍显示旧草稿');
    assert.equal(row.edited, true, '反证：子行 edited 仍为真');

    // 子行还没收到新 generation prop，blur 迟到：仍带 G1，父组件必须拒绝。
    row.commit();
    assert.equal(calls.length, 0, 'G1 草稿的迟到 blur 不得写进新 Host');
    assert.match(ui.problem, /host or account changed/i, '旧世代迟到提交要给出可执行提示');

    // 新 generation 到达：@Watch 安全作废旧输入，显示当前 Host 值。
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    assert.equal(row.draft, 'hostNew', '换代后不得继续展示旧草稿');
    assert.equal(row.edited, false, '换代后旧输入必须作废');
    assert.equal(row.editGeneration, -1, '作废后不得把旧输入重绑到新世代');
    assert.equal(ui.drafts.has('textFontFamily'), false, '作废后父组件不得保留这份旧草稿');

    // 新世代用户显式重新编辑：必须先失焦再聚焦，握手后才允许重新绑定。
    row.onFontInputBlur();
    row.onFontInputFocus();
    row.changeDraft('NewDraft');
    assert.equal(row.editGeneration, 2, '新世代真实输入才重新绑定');
    assert.equal(ui.draftGeneration.get('textFontFamily'), 2);
    // 同世代数据回读：current 变化不能冲掉正在编辑的草稿。
    row.current = '"ExternalNew"';
    row.syncDraft();
    assert.equal(row.draft, 'NewDraft', '同世代回读不得丢失用户草稿');
    row.commit();
    assert.equal(calls.length, 1, '新世代显式重新编辑可以提交');
    assert.equal(calls[0].value, '"NewDraft"');
  }

  // 18) 换代作废后，旧 IME submit 迟到：不得先 onDraft 把旧文本按当前世代重新盖章。
  {
    const calls = [];
    const { hub } = makeQueue(QueueClass, (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    });
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.syncDraft();
    row.changeDraft('OldUserDraft');
    hub.generation = 2;
    ui.items = [makeItem('textFontFamily', '"hostNew"')];
    ui.reconcilePending();
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();

    const draftMirrors = row.draftGenerations.length;
    row.submit({ text: 'OldUserDraft', keepEditableState() {} });
    assert.equal(row.draftGenerations.length, draftMirrors,
      '作废后的迟到 submit 不得把旧文本重新镜像给父组件');
    assert.equal(calls.length, 0, '作废后的迟到 submit 不得写入新 Host');
    assert.equal(ui.problem, '', '未触发提交时不该展示过期错误');
    assert.equal(ui.draftGeneration.has('textFontFamily'), false, '不得留下当前世代的伪草稿');
  }

  // 19) 子行连新 generation prop 都没收到时，旧 blur/submit 也必须被父组件按旧号拒绝。
  {
    const calls = [];
    const { hub } = makeQueue(QueueClass, (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    });
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.syncDraft();
    row.changeDraft('OldUserDraft');
    hub.generation = 2;
    ui.items = [makeItem('textFontFamily', '"hostNew"')];
    ui.reconcilePending();

    row.submit({ text: 'OldUserDraft', keepEditableState() {} });
    assert.equal(calls.length, 0, '旧世代 submit 不得写进新 Host');
    assert.equal(ui.draftGeneration.has('textFontFamily'), false,
      '旧世代 submit 不得把旧文本记成当前世代草稿');
    assert.notEqual(ui.draftGeneration.get('textFontFamily'), hub.generation);
  }

  // 20) 重新挂载：父组件同一世代保存的未 blur 草稿必须恢复，并且可以正常提交；
  //     旧世代种子则不得展示/继承。
  {
    const calls = [];
    const { hub } = makeQueue(QueueClass, (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    });
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    hub.generation = 2;
    ui.noteDraft('textFontFamily', 'SeedDraft', 2);
    const row = makeRow(rowApi);
    row.current = '"hostNew"';
    row.generation = 2;
    row.seedGeneration = 2;
    row.draftSeed = 'SeedDraft';
    row.hasDraftSeed = true;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.aboutToAppear();
    assert.equal(row.draft, 'SeedDraft', '同世代未 blur 草稿必须恢复');
    assert.equal(row.edited, true);
    assert.equal(row.editGeneration, 2);
    row.commit();
    assert.equal(calls.length, 1, '恢复的同世代草稿可以正常提交');

    const stale = makeRow(rowApi);
    stale.current = '"hostNew"';
    stale.generation = 2;
    stale.seedGeneration = 1;
    stale.draftSeed = 'OldSeed';
    stale.hasDraftSeed = true;
    stale.onDraftClear = (generation) => { ui.clearDraft('textFontFamily', generation); };
    stale.aboutToAppear();
    assert.equal(stale.draft, 'hostNew', '旧世代种子不得展示');
    assert.equal(stale.edited, false);
    assert.equal(stale.editGeneration, -1);
  }

  // 21) G1 正在输入法组合（preview 非空）时 G2 到达：reset 后旧 IME 才发最终
  //     onChange(value, undefined)，随后 blur；不得把旧组合值盖成 G2 或写入。
  {
    const calls = [];
    const { hub } = makeQueue(QueueClass, (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    });
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.syncDraft();
    row.changeDraft('OldComposing', { value: 'OldComposing' });
    assert.equal(row.composing, true, 'G1 旧组合应在进行中');
    assert.equal(row.editGeneration, 1, '组合暂存必须绑定原世代');
    assert.equal(row.compositionDraft, 'OldComposing');
    assert.equal(row.draft, 'hostOld');

    hub.generation = 2;
    ui.items = [makeItem('textFontFamily', '"hostNew"')];
    ui.reconcilePending();
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    assert.equal(row.composing, false, '换代必须清掉旧组合状态');
    assert.equal(row.armedGeneration, -1, '换代后旧焦点不得保持武装');
    assert.equal(row.draft, 'hostNew', '组合中的旧值必须回到新 Host 值');

    // 旧 IME 的最终 onChange（preview 为空）迟到：未重新聚焦，不能当新输入。
    row.changeDraft('OldComposingValue', undefined);
    assert.equal(row.draft, 'hostNew', '迟到的旧 onChange 不得改写新世代草稿');
    assert.equal(row.editGeneration, -1, '迟到的旧 onChange 不得重新绑定世代');
    assert.equal(ui.draftGeneration.has('textFontFamily'), false, '不得产生当前世代伪草稿');

    // 同一迟到序列后 blur，也不能提交。
    row.onFontInputBlur();
    assert.equal(calls.length, 0, '旧 IME 迟到 onChange + blur 不得写入新 Host');
    assert.equal(ui.drafts.has('textFontFamily'), false);

    // 旧 submit 迟到同样不能写。
    row.submit({ text: 'OldComposingValue', keepEditableState() {} });
    assert.equal(calls.length, 0, '旧 IME 迟到 submit 不得写入新 Host');
  }

  // 22) 换代后经显式失焦/重新聚焦，再用正常 IME 组合输入：必须能提交；
  //     同世代回读不丢草稿，组合中的中间态保留起始世代但不改写显示草稿。
  {
    const calls = [];
    const { hub } = makeQueue(QueueClass, (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    });
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.syncDraft();

    hub.generation = 2;
    ui.items = [makeItem('textFontFamily', '"hostNew"')];
    ui.reconcilePending();
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    row.onFontInputBlur();
    row.onFontInputFocus();
    assert.equal(row.armedGeneration, 2, '显式重新聚焦必须绑定新世代');

    row.changeDraft('NewCompose', { value: 'NewCompose' });
    assert.equal(row.composing, true, '正常 IME 组合应进入组合态');
    assert.equal(row.editGeneration, 2, '组合中间态必须归属当前世代');
    row.changeDraft('NewCompose', undefined);
    assert.equal(row.editGeneration, 2, '组合结束的真实输入应绑定当前世代');
    assert.equal(row.draft, 'NewCompose');

    // 同世代数据回读不能冲掉输入中的草稿。
    row.current = '"External"';
    row.syncDraft();
    assert.equal(row.draft, 'NewCompose', '同世代回读不得丢失草稿');

    row.onFontInputBlur();
    assert.equal(calls.length, 1, '重新聚焦后的新世代 IME 输入必须可以提交');
    assert.equal(calls[0].value, '"NewCompose"');
  }

  // 23) 未聚焦字段收到 change 事件：不能凭事件本身认为用户开始了新输入。
  {
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    const row = makeRow(rowApi);
    row.current = '"hostNew"';
    row.generation = 2;
    row.focused = false;
    row.armedGeneration = -1;
    row.syncDraft();
    row.changeDraft('NotFocusedTyping');
    assert.equal(row.draft, 'hostNew', '未聚焦的 change 不得算作用户输入');
    assert.equal(row.editGeneration, -1);
  }

  // 24) 新 generation prop 已到、但 @Watch 尚未执行（事件顺序竞争）时旧 blur 迟到：
  //     提交仍必须携带输入起始世代，不能偷换成当前世代。
  {
    const calls = [];
    const { hub } = makeQueue(QueueClass, (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    });
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.syncDraft();
    row.changeDraft('OldUserDraft');
    hub.generation = 2;
    ui.items = [makeItem('textFontFamily', '"hostNew"')];
    ui.reconcilePending();
    row.current = '"hostNew"';
    row.generation = 2;

    row.commit();
    assert.equal(row.editGeneration, 1, '未重置前仍保留输入起始世代');
    assert.equal(calls.length, 0, '旧 blur 不得借当前 generation 写进新 Host');
  }

  // 25) 旧世代字段确实聚焦：换代时真实 clearFocus 一次、按主题语言提示一次；
  //     清焦触发的 blur 是空操作，迟到的旧 change/submit 不写；重新聚焦后可输入。
  {
    ROW_AUTHORITY.generation = 2;
    const calls = [];
    const { hub } = makeQueue(QueueClass, (ns, path, value) => {
      calls.push({ ns, path: path.join('.'), value });
      return Promise.resolve(ok(true));
    });
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.onCommit = (value, generation) => { ui.commitDraft('textFontFamily', value, generation); };
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.onDraftClear = (generation) => { ui.clearDraft('textFontFamily', generation); };
    // 模拟真实 clearFocus：组件清焦成功后，输入框收到 onBlur。
    row.getUIContext = () => ({
      getFocusController: () => ({
        clearFocus: () => { row.focusClears.push('clearFocus'); row.onFontInputBlur(); }
      })
    });
    row.onGenerationFocusReset = (generation) => {
      row.focusResets.push(generation);
      ui.notifyFontFocusReset('textFontFamily', 2);
    };
    row.syncDraft();
    row.changeDraft('OldDraft');
    assert.equal(row.editGeneration, 1);
    assert.equal(ui.drafts.get('textFontFamily'), 'OldDraft');

    hub.generation = 2;
    ui.items = [makeItem('textFontFamily', '"hostNew"')];
    ui.reconcilePending();
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    await flush();

    assert.equal(row.focusClears.length, 1, '聚焦中的旧世代字段必须真实 clearFocus 一次');
    assert.equal(row.focusResets.length, 1);
    assert.equal(row.focused, false, 'clearFocus 后子行必须退出聚焦态');
    assert.equal(row.armedGeneration, -1, '清焦后不得保持武装');
    assert.equal(row.draft, 'hostNew', '旧草稿失效后显示新 Host 值');
    assert.match(ui.problem, /host or account changed/i, '提示必须跟随英文主题语言');
    assert.equal(ui.drafts.has('textFontFamily'), false, '旧草稿不得留在关闭兜底');

    // 同一世代重复触发 @Watch 不得二次清焦/二次提示。
    row.focused = true;
    row.onGenerationChange();
    await flush();
    assert.equal(row.focusResets.length, 1, '同一世代只允许一次清焦请求');
    assert.equal(row.focusClears.length, 1, '同一世代只允许一次 clearFocus');
    row.focused = false;

    // 迟到旧事件（清焦后可能由 IME 队列投递）不得写入。
    row.changeDraft('OldLate', undefined);
    row.submit({ text: 'OldLate', keepEditableState() {} });
    row.onFontInputBlur();
    assert.equal(calls.length, 0, '清焦后的旧 change/submit/blur 不得写入');
    assert.equal(ui.drafts.has('textFontFamily'), false);

    // 重新聚焦 + 正常输入恢复。
    row.onFontInputFocus();
    assert.equal(row.armedGeneration, 2);
    row.changeDraft('NewDraft');
    assert.equal(row.editGeneration, 2);
    row.onFontInputBlur();
    assert.equal(calls.length, 1, '重新聚焦后的新世代输入必须可以提交');
    assert.equal(calls[0].value, '"NewDraft"');
  }

  // 26) 未聚焦字段换代：不得抢焦点、不得提示，也不得调用 clearFocus。
  {
    ROW_AUTHORITY.generation = 2;
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostOld"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.focused = false;
    row.armedGeneration = -1;
    row.syncDraft();
    hub.generation = 2;
    row.current = '"hostNew"';
    row.generation = 2;
    row.onGenerationChange();
    await flush();
    assert.equal(row.focusClears.length, 0, '未聚焦字段不得调用 clearFocus');
    assert.equal(row.focusResets.length, 0, '未聚焦字段不得请求清焦');
    assert.equal(ui.problem, '', '未聚焦字段不得展示清焦提示');
  }

  // 27) 同世代普通输入：不触发清焦/提示，IME 与草稿行为不变。
  {
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"host"')]);
    const row = makeRow(rowApi);
    row.current = '"host"';
    row.onDraft = (value, generation) => { ui.noteDraft('textFontFamily', value, generation); };
    row.syncDraft();
    row.changeDraft('SameGenerationDraft');
    assert.equal(row.focusClears.length, 0, '同世代输入不得清焦');
    assert.equal(row.focusResets.length, 0);
    assert.equal(ui.drafts.get('textFontFamily'), 'SameGenerationDraft');
  }

  // 28) noteDraft 不接受无来源/旧世代事件：-1 不得回退成当前世代。
  {
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    hub.generation = 2;
    ui.noteDraft('textFontFamily', 'NoSource', -1);
    assert.equal(ui.drafts.has('textFontFamily'), false, '无来源事件不得被当前世代洗白');
    ui.noteDraft('textFontFamily', 'OldGeneration', 1);
    assert.equal(ui.drafts.has('textFontFamily'), false, '旧世代事件不得写入当前草稿');
    ui.noteDraft('textFontFamily', 'CurrentGeneration', 2);
    assert.equal(ui.drafts.get('textFontFamily'), 'CurrentGeneration');
  }

  // 29) 旧子行 onDraftClear 只能撤掉来源世代匹配的草稿，不能清掉新世代重录。
  {
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    hub.generation = 2;
    ui.noteDraft('textFontFamily', 'NewGenerationDraft', 2);
    ui.clearDraft('textFontFamily', 1);
    assert.equal(ui.drafts.get('textFontFamily'), 'NewGenerationDraft', '旧子行不得清新世代草稿');
    const staleRow = makeRow(rowApi);
    staleRow.current = '"hostNew"';
    staleRow.draft = '"hostNew"';
    staleRow.generation = 1;
    staleRow.syncedOnce = true;
    staleRow.onDraftClear = (generation) => { ui.clearDraft('textFontFamily', generation); };
    staleRow.syncDraft();
    assert.equal(ui.drafts.get('textFontFamily'), 'NewGenerationDraft',
      '旧世代 syncDraft 的 onDraftClear 不得清掉新世代草稿');
    ui.clearDraft('textFontFamily', 2);
    assert.equal(ui.drafts.has('textFontFamily'), false, '匹配世代仍可正常清理');
  }

  // 30) FocusController 能力不可用时：提示仍出现、组件不崩，事件仍被 disarm 拦住。
  {
    ROW_AUTHORITY.generation = 2;
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.focused = true;
    row.getUIContext = () => { throw new Error('ui context unavailable'); };
    row.onGenerationFocusReset = () => { ui.notifyFontFocusReset('textFontFamily', 2); };
    row.syncDraft();
    hub.generation = 2;
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    await flush();
    assert.equal(row.focusClears.length, 0, '能力不可用时不应假装清焦成功');
    assert.equal(row.armedGeneration, -1, '能力不可用时仍必须 disarm');
    assert.match(ui.problem, /host or account changed/i, '清焦失败也必须提示重新聚焦');
  }

  // 31) 清焦延期期间用户已经把焦点移到别处：不得再全局 clearFocus 抢回焦点。
  {
    ROW_AUTHORITY.generation = 2;
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.focused = true;
    row.onGenerationFocusReset = () => { ui.notifyFontFocusReset('textFontFamily', 2); };
    row.syncDraft();
    hub.generation = 2;
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    // 模拟用户在 clearFocus 定时器触发前点了别的字段。
    row.focused = false;
    await flush();
    assert.equal(row.focusClears.length, 0, '用户已移走焦点时不得再 clearFocus');
    assert.match(ui.problem, /host or account changed/i, '提示仍应保留');
  }

  // 32) 字体区收起/组件被移除：可见焦点已不存在，延期清焦不得误伤其它字段。
  {
    ROW_AUTHORITY.generation = 2;
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.focused = true;
    row.onGenerationFocusReset = () => { ui.notifyFontFocusReset('textFontFamily', 2); };
    row.syncDraft();
    hub.generation = 2;
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    row.aboutToDisappear();
    await flush();
    assert.equal(row.focusClears.length, 0, '组件已移除时不得再 clearFocus');
    assert.equal(row.focused, false);
    assert.equal(row.armedGeneration, -1);
  }

  // 33) 延期清焦期间又换代：旧世代的清焦定时器必须自行作废，不能误清新世代的焦点。
  {
    ROW_AUTHORITY.generation = 2;
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.focused = true;
    row.onGenerationFocusReset = () => { ui.notifyFontFocusReset('textFontFamily', 2); };
    row.syncDraft();
    hub.generation = 2;
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    // 定时器触发前又进入 G3；旧定时器不得再清焦。
    row.generation = 3;
    await flush();
    assert.equal(row.focusClears.length, 0, '过期世代的清焦定时器必须作废');
  }

  // 34) G2 调度清焦 → 用户 blur 后又重新 focus 同一字段（世代未变）：
  //     旧定时器只属于上一个焦点事件，不得清掉刚建立的新焦点；新焦点可正常输入。
  {
    ROW_AUTHORITY.generation = 2;
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.focused = true;
    row.onGenerationFocusReset = () => { ui.notifyFontFocusReset('textFontFamily', 2); };
    row.syncDraft();
    hub.generation = 2;
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    // 定时器触发前：先失焦，再重新点回同一字段；世代仍是 G2。
    row.onFontInputBlur();
    row.onFontInputFocus();
    assert.equal(row.focused, true);
    assert.equal(row.armedGeneration, 2);
    await flush();
    assert.equal(row.focusClears.length, 0, '重新聚焦后的新焦点不得被旧焦点事件的定时器清掉');
    row.changeDraft('AfterRefocus');
    assert.equal(row.editGeneration, 2, '重新聚焦后的输入必须属于 G2 并可提交');
  }

  // 35) 子行 prop 停在 G2、SessionHub 已到 G3：旧定时器不得清当前焦点，
  //     旧组件也不得发布过期提示；权威世代一致前不请求清焦。
  {
    ROW_AUTHORITY.generation = 2;
    const { hub } = makeQueue(QueueClass);
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    const row = makeRow(rowApi);
    row.current = '"hostOld"';
    row.generation = 1;
    row.focused = true;
    row.onGenerationFocusReset = () => { ui.notifyFontFocusReset('textFontFamily', 2); };
    row.syncDraft();
    hub.generation = 2;
    row.generation = 2;
    row.current = '"hostNew"';
    row.onGenerationChange();
    // Hub 已升到 G3，但组件 prop 还没收到 G3（仍是 G2）。
    ROW_AUTHORITY.generation = 3;
    await flush();
    assert.equal(row.focusClears.length, 0, '权威世代已前进时，旧 G2 定时器不得清当前焦点');

    // 旧 G2 组件此后才收到 watch：权威已是 G3，不得发布 G2 的过期提示。
    const staleRow = makeRow(rowApi);
    staleRow.current = '"hostNew"';
    staleRow.generation = 2;
    staleRow.focused = true;
    const staleResets = [];
    staleRow.onGenerationFocusReset = (generation) => {
      staleResets.push(generation);
      ui.notifyFontFocusReset('textFontFamily', generation);
    };
    ui.problem = '';
    staleRow.onGenerationChange();
    await flush();
    assert.equal(staleResets.length, 0, '权威世代不符的旧组件不得请求清焦提示');
    assert.equal(staleRow.focusClears.length, 0, '权威世代不符的旧组件不得清焦');
    assert.equal(ui.problem, '', '旧 G2 组件不得把过期提示发布到 G3 界面');
  }

  // 36) 父组件通知入口必须按权威世代拒绝过期回调；当前世代仍正常提示。
  {
    const { hub } = makeQueue(QueueClass);
    hub.generation = 3;
    const ui = makeThemeUi(themeApiFor(hub), hub, [makeItem('textFontFamily', '"hostNew"')]);
    ui.notifyFontFocusReset('textFontFamily', 2);
    assert.equal(ui.problem, '', '父组件不得接受旧世代回调');
    ui.notifyFontFocusReset('textFontFamily', 3);
    assert.match(ui.problem, /host or account changed/i, '权威世代一致时提示仍应正常发布');
  }
}

function checkStatic(sources) {
  assert.match(sources.hub, /new SettingsWriteLanes\(/, 'SessionHub 必须持有按命名空间分道的队列');
  assert.match(sources.queue, /export class SettingsWriteLanes/, '必须有命名空间分道入口');
  assert.match(sources.queue, /this\.lanes\.get\(ns\)/, '分道入口必须按 ns 取独立队列');
  assert.match(sources.hub, /this\.settingWrites\.enqueue\(/, 'writeSettingPath 必须走分道队列');
  assert.ok((sources.hub.match(/this\.hostEpoch \+= 1;/g) || []).length >= 3,
    'configure、disconnect 与权威账号边界都必须递增世代');
  const idempotentGuard = 'if (this.phase === HubPhase.LIVE && this.conn.isSameAuthenticatedTarget(address)) {';
  const branchAt = sources.hub.indexOf(idempotentGuard);
  assert.ok(branchAt >= 0, '同目标幂等分支必须由 LIVE 与 isSameAuthenticatedTarget 双重守门');
  const branchReturn = sources.hub.indexOf('return true;', branchAt);
  assert.ok(branchReturn > branchAt, '幂等分支必须真的返回成功');
  const idempotentBranch = sources.hub.slice(branchAt, branchReturn + 'return true;'.length);
  assert.doesNotMatch(idempotentBranch,
    /this\.hostEpoch \+= 1;|this\.settingWrites\.reset\(\);|this\.settingsDescribes\.reset\(\);/,
    '幂等分支不得换代或重置写队列/快照，否则就是绕过 generation 安全');
  assert.match(sources.hub, /noteSettingAccountBoundary\(\): void \{/, '必须有账号边界入口');
  assert.match(sources.hub, /noteSettingAccountBoundary\(\): void \{\s*this\.hostEpoch \+= 1;/,
    '账号边界必须真的递增同一世代号，不能只改文案');
  assert.equal((sources.workspace.match(/SessionHub\.shared\(\)\.noteSettingAccountBoundary\(\)/g) || []).length, 2,
    '换号与确认退出两条权威路径都必须接入账号边界');
  const workspaceBoundary = sources.workspace.indexOf('private noteDraftAccountBoundary');
  const workspaceCall = sources.workspace.indexOf('SessionHub.shared().noteSettingAccountBoundary()');
  assert.ok(workspaceBoundary >= 0 && workspaceCall > workspaceBoundary,
    '账号边界调用必须位于 noteDraftAccountBoundary 内');
  assert.ok(sources.workspace.indexOf('if (!this.draftStore().noteAccount(', workspaceBoundary) < workspaceCall,
    '只有 noteAccount 确认边界之后才能递增设置世代（迟到/未知身份不得误伤）');
  assert.match(sources.hub, /confirmed: confirmed/, '写成功必须如实回报回读是否成功');
  assert.match(sources.hub, /const refreshed: boolean = await this\.refreshSettings\(\);/,
    '写成功后必须真的重新读取设置，不能用常量冒充回读');
  assert.equal((sources.hub.match(/const refreshed: boolean = await this\.refreshSettings\(\);/g) || []).length, 3,
    '成功、冲突、拒绝三条回包都必须真的重新读取设置');
  assert.match(sources.hub, /private async executeSettingPathWrite\(\s*ns: string, path: string\[\], value: Object,\s*fence: SettingsWriteFence\)/,
    '执行器必须绑定世代围栏');
  assert.match(sources.hub, /async refreshSettings\(\): Promise<boolean> \{[\s\S]*?const snapshot: SettingsDescribeToken = this\.settingsDescribes\.begin\(this\.settingWriteFence\(\)\);[\s\S]*?if \(!this\.settingFenceMatches\(snapshot\.fence\)\) \{[\s\S]*?return false;[\s\S]*?this\.applySettingsDescribe\(snapshot, described\.value\)/,
    'refreshSettings 必须拒绝旧宿主/账号的快照，并按发起令牌合并快照');
  assert.match(sources.queue, /if \(!this\.sameFence\(entry\.fence, current\)\)/,
    '入队项在下发前必须校验世代');
  assert.match(sources.queue, /if \(!this\.sameFence\(entry\.fence, after\)\)/,
    '写入回包后必须再次校验世代，不能把旧宿主 ok 当成功');
  // 2026-12-24 手机模型设置页合法复用共享分道队列写 pi-ai（模型提供方配置），
  // 与桌面外观/字号队列按 ns 分道；手机端只允许 PIAI_SETTINGS_NS，禁止触碰 ui-theme 等桌面命名空间。
  const phoneWriteSettingPaths = [...sources.phone.matchAll(/writeSettingPath\(\s*([^,)]+)/g)]
    .map((match) => match[1].trim());
  assert.ok(phoneWriteSettingPaths.length > 0 && phoneWriteSettingPaths.every((ns) => ns === 'PIAI_SETTINGS_NS'),
    '手机端仅允许经共享分道队列写 PIAI_SETTINGS_NS（pi-ai 模型配置），不得触碰桌面外观写入口');
  assert.ok(sources.phone.length > 0, '手机端源码必须真的被读到（不能空树通过）');
  assert.equal((sources.index.match(/hub\.writeSettingPath\(\s*PIAI_SETTINGS_NS/g) || []).length, 3,
    '另一命名空间（pi-ai）的 3 个调用点必须仍是共享入口的受测对象');
  assert.match(sources.queue, /export class SettingsWriteLanes/,
    '共享入口必须按 ns 分道，不能靠“联系少”假装没有影响');
  assert.doesNotMatch(sources.theme, /@State private writing/, '面板不得再保留 writing 状态字段');
  assert.doesNotMatch(sources.theme, /&& !this\.writing/, '可写判断不得再受全局 writing 锁影响');
  assert.match(sources.theme, /private canWrite\(field: string\): boolean \{\s*const item = this\.item\(field\);\s*return item !== undefined && item\.hostWritable && !item\.readOnly;\s*\}/,
    'canWrite 只能看字段本身是否可写');
  assert.match(sources.theme, /private flushDrafts\(\): void \{/, '页面关闭必须有草稿兜底');
  assert.match(sources.theme, /getUIContext\(\)\.getFocusController\(\)\.clearFocus\(\)/,
    '旧世代聚焦字段必须通过 UIContext FocusController 真实释放焦点');
  assert.match(sources.theme, /desktopThemeHostChangeCopy\(this\.locale\)\.refocusAfterHostChange/,
    '宿主变更提示必须跟随应用内主题语言，不能硬编码中文');
  assert.match(sources.theme,
    /if \(hadFocus && this\.focusResetGeneration !== this\.generation &&\s*authorityGeneration === this\.generation\) \{/,
    '只有确实聚焦且权威世代一致的旧世代字段才请求清焦，且同世代只提示一次');
  assert.match(sources.theme, /private focusEpoch: number = 0;/,
    '聚焦会话必须有单调序号，不能只看 focused 布尔');
  assert.match(sources.theme, /this\.focusEpoch !== targetFocusEpoch/,
    '延期清焦必须确认仍是调度时那次焦点事件');
  assert.match(sources.theme, /SessionHub\.shared\(\)\.settingWriteGeneration\(\) !== targetGeneration/,
    '延期清焦前必须复查权威 SessionHub 世代');
  assert.match(sources.theme, /private surfaceRecoveries\(\): void \{/, '关闭期失败必须有重新打开时的恢复提示');
  assert.match(sources.theme, /noteSettingWriteRecovery\(DESKTOP_THEME_NS/, '关闭期失败必须交给 SessionHub 记录');
  assert.match(sources.theme, /pendingFresh && pendingValue !== normalized/,
    '关闭草稿时只有“没有不同 pending”才是空操作');
  assert.match(sources.theme, /@Prop @Watch\('reconcilePending'\) items/, '快照回来必须对账 pending');
}

const MUTANTS = [
  {
    name: '世代围栏恒真',
    file: 'queue',
    from: '    return left.epoch === right.epoch && left.authority === right.authority;',
    to: '    return true;'
  },
  {
    name: '去掉队列串行',
    file: 'queue',
    from: '    if (this.draining) {\n      return;\n    }',
    to: '    if (false) {\n      return;\n    }'
  },
  {
    name: '去掉冲突停止',
    file: 'queue',
    from: '        } else if (result.outcome === SettingsWriteOutcome.CONFLICT) {',
    to: '        } else if (false) {'
  },
  {
    name: '恢复整块 pending 锁',
    file: 'theme',
    from: '    return item !== undefined && item.hostWritable && !item.readOnly;',
    to: '    return item !== undefined && item.hostWritable && !item.readOnly && this.pending.size === 0;'
  },
  {
    name: '步进忽略 pending',
    file: 'theme',
    from: '    if (pending !== undefined &&\n      this.pendingGeneration.get(field) === SessionHub.shared().settingWriteGeneration()) {',
    to: '    if (false) {'
  },
  {
    name: '恢复无条件草稿覆盖',
    file: 'theme',
    from: '    if (this.composing) { return; }\n    if (this.edited) {',
    to: '    if (this.composing) { return; }\n    if (false) {'
  },
  {
    name: '页面关闭不兜底草稿',
    file: 'theme',
    from: '    this.flushDrafts();\n    this.disposed = true;',
    to: '    this.disposed = true;'
  },
  {
    name: '去掉 Host 世代递增',
    file: 'hub',
    from: '    this.hostEpoch += 1;\n    // 旧表在飞的请求会按旧 fence 结算失败；新表的写不再排在它后面等网络超时。\n    this.settingWrites.reset();\n    this.settingsDescribes.reset();\n    this.credentialReadClock = 0;\n    this.credentialAppliedClock = -1;\n    this.accountCallbackOrigin = `${cfg.scheme}://${cfg.authority}`;\n    this.lastError',
    to: '    this.settingWrites.reset();\n    this.settingsDescribes.reset();\n    this.credentialReadClock = 0;\n    this.credentialAppliedClock = -1;\n    this.accountCallbackOrigin = `${cfg.scheme}://${cfg.authority}`;\n    this.lastError'
  },
  {
    name: '写后不检查回读',
    file: 'hub',
    from: '      const refreshed: boolean = await this.refreshSettings();',
    to: '      const refreshed: boolean = true;'
  },
  {
    name: '撤掉新宿主 pending',
    file: 'theme',
    from: '        if (nextGeneration.get(field) !== generation) {',
    to: '        if (true) {'
  },
  {
    name: '接受 Host 值不清兜底草稿',
    file: 'theme',
    from: '      this.onDraftClear(this.generation);\n      return;',
    to: '      return;'
  },
  {
    name: '关闭时把 Host 同值一律当空操作',
    file: 'theme',
    from: 'if (item.textValue === normalized && !(pendingFresh && pendingValue !== normalized)) { return; }',
    to: 'if (item.textValue === normalized) { return; }'
  },
  {
    name: '账号边界不递增世代',
    file: 'hub',
    from: '  noteSettingAccountBoundary(): void {\n    this.hostEpoch += 1;',
    to: '  noteSettingAccountBoundary(): void {'
  },
  {
    name: '账号边界未接入工作区',
    file: 'workspace',
    from: '    SessionHub.shared().noteSettingAccountBoundary();\n    this.revokeDraftsForGeneration(host);',
    to: '    this.revokeDraftsForGeneration(host);'
  },
  {
    name: '共享入口退回单队列',
    file: 'queue',
    from: '    return this.lane(ns).enqueue(ns, path, value);',
    to: '    return this.lane(\'shared\').enqueue(ns, path, value);'
  },
  {
    name: '关闭期失败不记录',
    file: 'theme',
    from: '          if (result.outcome !== SettingsWriteOutcome.OK) {\n            SessionHub.shared().noteSettingWriteRecovery(DESKTOP_THEME_NS, [field], normalized,\n              result.message, generation);',
    to: '          if (result.outcome !== SettingsWriteOutcome.OK) {\n            void 0;'
  },
  {
    name: '账号边界不换旧分道表',
    file: 'hub',
    from: '    this.hostEpoch += 1;\n    // 旧身份的排队写/在飞请求仍按旧 fence 失败；新身份不再排在它们后面。\n    this.settingWrites.reset();\n    this.settingsDescribes.reset();\n    this.credentialReadClock = 0;\n    this.credentialAppliedClock = -1;\n    this.notify();',
    to: '    this.hostEpoch += 1;\n    // 旧身份的排队写/在飞请求仍按旧 fence 失败；新身份不再排在它们后面。\n    this.settingsDescribes.reset();\n    this.credentialReadClock = 0;\n    this.credentialAppliedClock = -1;\n    this.notify();'
  },
  {
    name: '账号切换不清旧草稿',
    file: 'theme',
    from: '      this.drafts.forEach((_value: string, field: string): void => {\n        if (this.draftGeneration.get(field) !== generation) {\n          this.drafts.delete(field);\n          this.draftGeneration.delete(field);\n        }\n      });',
    to: ''
  },
  {
    name: '去掉跨世代回包围栏',
    file: 'theme',
    from: '      if (generation !== currentGeneration) { return; }',
    to: '      if (false) { return; }'
  },
  {
    name: '去掉异常跨世代围栏',
    file: 'theme',
    from: '      if (generation !== recoveredGeneration) { return; }',
    to: '      if (false) { return; }'
  },
  {
    name: '子行提交改用当前世代',
    file: 'theme',
    from: '      this.onCommit(next, this.editGeneration);',
    to: '      this.onCommit(next, this.generation);'
  },
  {
    name: '换代不作废子行旧输入',
    file: 'theme',
    from: '    if (this.edited) {\n      this.edited = false;\n    }',
    to: '    if (false) {\n      this.edited = false;\n    }'
  },
  {
    name: '父组件提交不校验子行世代',
    file: 'theme',
    from: '    if (startGeneration < 0 || startGeneration !== currentGeneration) {',
    to: '    if (false) {'
  },
  {
    name: '子行 change 不校验聚焦握手',
    file: 'theme',
    from: '    if (!this.inputArmed()) { return; }',
    to: '    if (false) { return; }'
  },
  {
    name: '重新聚焦不绑定当前世代',
    file: 'theme',
    from: '  private onFontInputFocus(): void {\n    this.focused = true;\n    this.focusEpoch += 1;\n    this.armedGeneration = this.generation;',
    to: '  private onFontInputFocus(): void {\n    this.focused = true;\n    this.focusEpoch += 1;\n    this.armedGeneration = -1;'
  },
  {
    name: '真实新输入不绑定世代',
    file: 'theme',
    from: '    if (!this.edited || this.editGeneration < 0 || this.editGeneration !== this.generation) {\n      this.editGeneration = this.generation;\n    }',
    to: '    if (false) {\n      this.editGeneration = this.generation;\n    }'
  },
  {
    name: '换代聚焦不请求清焦提示',
    file: 'theme',
    from: '    if (hadFocus && this.focusResetGeneration !== this.generation &&\n      authorityGeneration === this.generation) {',
    to: '    if (false) {'
  },
  {
    name: '未聚焦字段也抢焦点',
    file: 'theme',
    from: '    if (hadFocus && this.focusResetGeneration !== this.generation &&\n      authorityGeneration === this.generation) {',
    to: '    if (this.focusResetGeneration !== this.generation &&\n      authorityGeneration === this.generation) {'
  },
  {
    name: '同世代重复清焦提示',
    file: 'theme',
    from: '    if (hadFocus && this.focusResetGeneration !== this.generation &&\n      authorityGeneration === this.generation) {',
    to: '    if (hadFocus) {'
  },
  {
    name: '清焦提示硬编码中文',
    file: 'theme',
    from: '  private notifyFontFocusReset(field: string, generation: number = -1): void {\n    // 子行 prop 可能滞后于权威 Hub：过期回调不得把提示发布到新世代界面。\n    if (generation !== SessionHub.shared().settingWriteGeneration()) { return; }\n    this.showProblem(field, desktopThemeHostChangeCopy(this.locale).refocusAfterHostChange);',
    to: '  private notifyFontFocusReset(field: string, generation: number = -1): void {\n    this.showProblem(field, \'宿主或账号已切换\');'
  },
  {
    name: '延期清焦不复查当前焦点',
    file: 'theme',
    from: '      if (!this.focused || this.focusEpoch !== targetFocusEpoch ||\n        this.generation !== targetGeneration ||\n        SessionHub.shared().settingWriteGeneration() !== targetGeneration) { return; }',
    to: '      if (this.focusEpoch !== targetFocusEpoch ||\n        this.generation !== targetGeneration ||\n        SessionHub.shared().settingWriteGeneration() !== targetGeneration) { return; }'
  },
  {
    name: '延期清焦不校验目标世代',
    file: 'theme',
    from: '      if (!this.focused || this.focusEpoch !== targetFocusEpoch ||\n        this.generation !== targetGeneration ||\n        SessionHub.shared().settingWriteGeneration() !== targetGeneration) { return; }',
    to: '      if (!this.focused) { return; }'
  },
  {
    name: '组件移除不撤销聚焦态',
    file: 'theme',
    from: '  aboutToDisappear(): void {\n    this.focused = false;',
    to: '  aboutToDisappear(): void {\n    this.focused = true;'
  },
  {
    name: 'noteDraft 无来源回退当前世代',
    file: 'theme',
    from: '    if (generation < 0 || generation !== currentGeneration) { return; }',
    to: '    if (generation !== currentGeneration && generation >= 0) { return; }\n    generation = currentGeneration;'
  },
  {
    name: 'clearDraft 不校验来源世代',
    file: 'theme',
    from: '    if (this.draftGeneration.get(field) !== generation) { return; }',
    to: '    if (false) { return; }'
  },
  {
    name: '延期清焦忽略焦点会话序号',
    file: 'theme',
    from: '      if (!this.focused || this.focusEpoch !== targetFocusEpoch ||\n        this.generation !== targetGeneration ||\n        SessionHub.shared().settingWriteGeneration() !== targetGeneration) { return; }',
    to: '      if (!this.focused ||\n        this.generation !== targetGeneration ||\n        SessionHub.shared().settingWriteGeneration() !== targetGeneration) { return; }'
  },
  {
    name: '延期清焦不查权威世代',
    file: 'theme',
    from: '      if (!this.focused || this.focusEpoch !== targetFocusEpoch ||\n        this.generation !== targetGeneration ||\n        SessionHub.shared().settingWriteGeneration() !== targetGeneration) { return; }',
    to: '      if (!this.focused || this.focusEpoch !== targetFocusEpoch ||\n        this.generation !== targetGeneration) { return; }'
  },
  {
    name: '旧组件按行内世代发布提示',
    file: 'theme',
    from: '    if (hadFocus && this.focusResetGeneration !== this.generation &&\n      authorityGeneration === this.generation) {',
    to: '    if (hadFocus && this.focusResetGeneration !== this.generation) {'
  },
  {
    name: '父通知不校验权威世代',
    file: 'theme',
    from: '    if (generation !== SessionHub.shared().settingWriteGeneration()) { return; }',
    to: '    if (false) { return; }'
  },
  {
    name: '幂等分支不判 LIVE',
    file: 'hub',
    from: '    if (this.phase === HubPhase.LIVE && this.conn.isSameAuthenticatedTarget(address)) {',
    to: '    if (this.conn.isSameAuthenticatedTarget(address)) {'
  },
  {
    name: '手机端误写桌面外观命名空间',
    file: 'phone',
    from: 'writeSettingPath(PIAI_SETTINGS_NS',
    to: 'writeSettingPath(THEME_NS'
  }
];

function guard(promise, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`回放超时：${label}`)), 3000);
    promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function selfTest(sources) {
  await guard(runAll(sources), '基线');
  console.log('基线：真实方法离线回放通过。');
  for (const mutant of MUTANTS) {
    const mutated = { ...sources };
    const before = mutated[mutant.file];
    assert.ok(before.includes(mutant.from), `变异体锚点不存在：${mutant.name}`);
    mutated[mutant.file] = before.replace(mutant.from, mutant.to);
    assert.notEqual(mutated[mutant.file], before, `变异体没有生效：${mutant.name}`);
    let failedAsExpected = false;
    try {
      await guard(runAll(mutated), mutant.name);
    } catch (error) {
      failedAsExpected = true;
    }
    assert.ok(failedAsExpected, `变异体未被门禁发现：${mutant.name}`);
    console.log(`变异体被拦截：${mutant.name}`);
  }
  console.log(`自测通过：${MUTANTS.length} 个变异体全部被拦截。`);
}

const sources = loadSources();
if (process.argv.includes('--self-test')) {
  await selfTest(sources);
} else {
  await runAll(sources);
  console.log('外观/字号/字体写队列离线回放通过：连续步进、反向、跨字段、失败、冲突、宿主/账号切换、页面关闭、关闭期失败恢复、草稿 blur、跨命名空间分道。');
}
