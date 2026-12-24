/**
 * R25-3 NativePluginSurface 性能门禁（静态 + 行为契约）。
 *
 * 约束来源：20261218-r25-plugin-surface-performance-audit / settings-plugin-performance-audit。
 * 1. 设置分区切换 / 原生选择成功后下一帧立即补拍一次（页面 ready 且同页 select，zero-loadUrl），
 *    确认稳定后直接回 POLL_IDLE_MS 稳态心跳，不再等 900ms 定时器 / 不再无条件 3×900ms 长轮。
 * 2. 所有可见 surface（含 shell-slots / shell-* / input-overlay / conversation-node）在快照
 *    连续 POLL_STABLE_ROUNDS 拍一致后退避到 POLL_IDLE_MS；内容变化立即回 POLL_MS。
 * 3. 不可见 / 被插件壳浮层遮挡（shellBarPaused）/ 非活动时停止 snapshotScript；
 *    恢复可见 / 解除遮挡立即补拍并复位稳态计数。
 * 4. 每拍不做无变化的 @State 重写；忙时补拍合并；stop() 撤销即时补拍定时器并作废旧回调。
 *
 * 用法：node tools/check-native-plugin-surface-perf-r25.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const surfacePath = fileURLToPath(new URL('../entry/src/main/ets/desktop/DesktopNativePluginSurface.ets', import.meta.url));

function methodBody(source, header) {
  const start = source.indexOf(header);
  if (start < 0) { return ''; }
  const close = source.indexOf('\n  }', start);
  if (close < 0) { return ''; }
  return source.slice(start, close + 4);
}

function need(errors, condition, message) {
  if (!condition) { errors.push(message); }
}

export function inspectSurface(surface) {
  const errors = [];
  const body = (header) => methodBody(surface, header);
  const constNumber = (name) => {
    const match = surface.match(new RegExp('const ' + name + ': number = (\\d+);'));
    return match ? Number(match[1]) : NaN;
  };

  const pollMs = constNumber('POLL_MS');
  const idleMs = constNumber('POLL_IDLE_MS');
  const stableRounds = constNumber('POLL_STABLE_ROUNDS');
  const frameMs = constNumber('POLL_SWITCH_FRAME_MS');
  const confirmMs = constNumber('POLL_CONFIRM_MS');
  need(errors, pollMs === 900, 'POLL_MS 必须保持 900ms 快拍周期');
  need(errors, idleMs === 4000, 'POLL_IDLE_MS 必须保持 4000ms 稳态心跳');
  need(errors, stableRounds === 3, 'POLL_STABLE_ROUNDS 必须保持 3 拍稳定阈值');
  need(errors, Number.isFinite(frameMs) && frameMs > 0 && frameMs <= 50,
    '缺少下一帧即时补拍节拍 POLL_SWITCH_FRAME_MS（1..50ms）');
  need(errors, Number.isFinite(confirmMs) && confirmMs >= frameMs && confirmMs <= 400,
    '缺少切换后的确认拍 POLL_CONFIRM_MS（≤400ms）');

  // 1. 设置分区切换 / 选择成功：下一帧立即补拍、同页 select、zero-loadUrl、稳定后直接回 4s。
  const preset = body('private applyPresetSection(): void {');
  need(errors, preset.includes('return api.select(${JSON.stringify(target)})===true}'),
    'applyPresetSection 必须仍在同页调用 api.select（zero-loadUrl）');
  need(errors, !preset.includes('loadUrl') && !preset.includes('restart(') && !preset.includes('loadSurface('),
    'applyPresetSection 切换不得重载页面（同页 ready 只 select）');
  const presetSuccessAt = preset.indexOf("if (result === 'true') {");
  const presetSuccess = presetSuccessAt >= 0 ? preset.slice(presetSuccessAt) : '';
  need(errors, presetSuccess.includes('this.refreshSurfaceNow();'),
    'applyPresetSection 成功分支必须下一帧立即补拍（旧等 900ms 轮询才看到新分区）');
  need(errors, presetSuccess.includes('this.pollIdleMode = false;') &&
    presetSuccess.includes('this.pollStableRounds = 0;') && presetSuccess.includes("this.lastPollText = '';"),
    'applyPresetSection 成功必须复位稳态计数，按切换状态重新测量');

  const choose = body('private choose(id: string');
  need(errors, choose.length > 0, '缺少 choose() 方法');
  need(errors, !choose.includes('loadUrl') && !choose.includes('restart('),
    'choose 选择成功不得重载页面（同页 select）');
  const chooseSuccessAt = choose.indexOf('this.selected = id;');
  const chooseSuccess = chooseSuccessAt >= 0 ? choose.slice(chooseSuccessAt) : '';
  need(errors, chooseSuccess.includes('this.refreshSurfaceNow();'),
    'choose 成功分支必须下一帧立即补拍（旧等 900ms 轮询）');

  const refresh = body('private refreshSurfaceNow(): void {');
  need(errors, refresh.length > 0, '缺少 refreshSurfaceNow() 即时补拍方法');
  need(errors, refresh.includes('setTimeout(') && refresh.includes('POLL_SWITCH_FRAME_MS'),
    'refreshSurfaceNow 必须按 POLL_SWITCH_FRAME_MS 在下一帧排补拍');
  need(errors, refresh.includes('this.poll()'),
    'refreshSurfaceNow 必须真的调用 poll() 读取 snapshotScript');
  need(errors, refresh.includes('POLL_CONFIRM_MS'),
    'refreshSurfaceNow 必须安排一次 POLL_CONFIRM_MS 确认拍覆盖异步提交后的高度');
  need(errors, refresh.includes('!this.readyDoc') && refresh.includes('canMeasureDocument()'),
    'refreshSurfaceNow 必须在未 ready / 不可测量时跳过 runJavaScript');
  need(errors, refresh.includes('generation !== this.refreshGeneration'),
    'refreshSurfaceNow 必须用世代号作废过期 / 串目标回调');
  need(errors, refresh.includes('this.refreshPending = true'),
    'refreshSurfaceNow 在上一拍仍在飞时必须合并补拍而非并发 runJavaScript');
  need(errors, refresh.includes('this.pollStableRounds = POLL_STABLE_ROUNDS;') &&
    refresh.includes('this.pollIdleMode = true;'),
    '切换确认稳定后必须直接进入稳态心跳，避免回到 3×900ms 无条件长轮');

  // 2. 自适应轮询：所有模式按稳定性退避，变化回快拍，隐藏 / 遮挡停止。
  const poll = body('private async poll(): Promise<void> {');
  need(errors, poll.length > 0, '缺少 poll() 方法');
  need(errors, poll.includes("const steadySurface: boolean = (this.mode === 'plugin-manager-slot' || this.mode === 'settings' ||"),
    '必须保留 R23 steadySurface 白名单判据');
  need(errors, poll.includes('const idleEligible: boolean = steadySurface || this.surfaceState !== STATE_FAILED;'),
    'poll 必须把白名单外模式（shell-slots / shell-* / input-overlay / conversation-node 等）纳入稳态退避（旧所有模式 900ms）');
  need(errors, poll.includes('if (idleEligible) {'),
    'poll 必须按 idleEligible 判定稳态（旧实现仅 steadySurface 才退避）');
  need(errors, poll.includes('if (this.lastPollText !== sample) {') && poll.includes('this.pollIdleMode = false;'),
    '快照内容变化必须复位稳态计数并回到 POLL_MS');
  need(errors, poll.includes('if (this.pollStableRounds >= POLL_STABLE_ROUNDS) { this.pollIdleMode = true; }'),
    '连续稳定必须进入 POLL_IDLE_MS 低频心跳');
  need(errors, poll.includes("text.replace(/\"revision\":-?\\d+/g, '\"revision\":0')"),
    '稳态比较必须归一 revision 易变字段');
  need(errors, poll.includes('this.refreshPending === true') && poll.includes('this.refreshPending = false;'),
    'poll finally 必须消费忙时合并的即时补拍（调度去重）');
  const start = body('private startPolling(): void {');
  need(errors, start.includes('const delay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;'),
    'startPolling 必须按稳态切换到 POLL_IDLE_MS（4000ms）');
  need(errors, start.includes('if (currentDelay !== delay) { this.startPolling(); }'),
    'startPolling 回调必须按当前目标周期重排定时器');

  const can = body('private canMeasureDocument(): boolean {');
  need(errors, can.length > 0, '缺少 canMeasureDocument() 方法');
  need(errors, can.includes("if (this.shellBarPaused && (this.shellBarMode() || this.mode === 'shell-slots')) { return false; }"),
    '被插件壳浮层遮挡（shellBarPaused）的壳槽面必须停止 snapshotScript');
  need(errors, !can.includes("if (this.mode === 'shell-slots' && this.controllerAttached) { return true; }"),
    '旧隐藏继续轮询：canMeasureDocument 仍在隐藏时强制 shell-slots 测量');
  need(errors, !can.includes('if (this.shellBarPaused && this.shellBarMode() && this.controllerAttached) { return true; }'),
    '旧隐藏继续轮询：canMeasureDocument 仍在遮挡 / 不可见时强制 shellBar 测量');
  need(errors, can.includes('if (this.managerCardsMode() && !this.bodyReady && this.controllerAttached) { return true; }'),
    '首拍探针测量不得被误删（R22 / R23 保留）');
  need(errors, can.includes('DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS && !this.bodyReady'),
    'user-actions 首拍测量必须保留（R22 / R23 保留）');

  const pause = body('private shellPauseChanged(): void {');
  need(errors, pause.length > 0, '缺少 shellPauseChanged() 方法');
  need(errors, pause.includes('if (this.shellBarPaused || !this.canMeasureDocument()) {') && pause.includes('this.stop();'),
    '遮挡发生时 shellPauseChanged 必须 stop() 停止 snapshotScript');
  need(errors, pause.includes('this.startPolling();') && pause.includes('this.poll()'),
    '解除遮挡必须立即恢复轮询并补拍一拍');

  const vis = surface.slice(surface.indexOf('.onVisibleAreaChange([0.0, 1.0]'));
  need(errors, vis.length > 0, '缺少 onVisibleAreaChange 可见性回调');
  need(errors, vis.includes('this.stop();'),
    '不可见分支必须 stop() 停止 snapshotScript（旧隐藏继续轮询）');
  need(errors, (vis.match(/this\.pollIdleMode = false;/g) ?? []).length >= 2,
    '可见性恢复 / 隐藏分支必须复位稳态计数');
  need(errors, vis.includes('this.refreshPending = true'),
    '可见性恢复时若上一拍仍在飞必须合并补拍，不丢立即刷新');

  const stop = body('private stop(): void {');
  need(errors, stop.includes('clearTimeout(this.refreshTimer)') && stop.includes('this.refreshGeneration++'),
    'stop() 必须撤销即时补拍定时器并按世代号作废旧回调');
  need(errors, stop.includes('this.refreshPending = false'),
    'stop() 必须清掉忙时待补拍标记');

  // 3. 每拍成本：同值不重写 @State；高频模式不重复赋新数组。
  const consume = body('private consume(text: string, moveAck: number = 0): void {');
  need(errors, consume.length > 0, '缺少 consume() 方法');
  need(errors, !/(^|\n)\s*this\.surfaceState = STATE_READY;/.test(consume),
    '旧每拍写状态：consume 仍无条件写 @State surfaceState（无变化也触发重排）');
  need(errors, !/(^|\n)\s*this\.catalogReady = true;/.test(consume),
    '旧每拍写状态：consume 仍无条件写 @State catalogReady');
  need(errors, consume.includes('if (this.catalogReady !== true) { this.catalogReady = true; }'),
    '通用就绪路径必须同值判断后才写 @State catalogReady');
  need(errors, consume.includes('if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }'),
    '通用就绪路径必须同值判断后才写 @State surfaceState');
  need(errors, consume.includes('if (this.bodyReady !== (snapshot.ready === true)) { this.bodyReady = snapshot.ready === true; }'),
    'shell 槽 bodyReady 必须同值判断后才写 @State');
  need(errors, consume.includes('if (this.bodyReady !== exact) { this.bodyReady = exact; }'),
    'input-overlay bodyReady 必须同值判断后才写 @State');
  need(errors, consume.includes('const nextInputOverlayState: string = exact ? STATE_READY : STATE_LOADING;') &&
    consume.includes('if (this.surfaceState !== nextInputOverlayState) { this.surfaceState = nextInputOverlayState; }'),
    'input-overlay surfaceState 必须同值判断后才写 @State');

  const assistant = body('private applyAssistantActionsSnapshot(snapshot: DesktopNativePluginSnapshot): void {');
  need(errors, assistant.includes('if (!seatNodesSame) { this.seatNodes = snapshot.seatNodes; }'),
    'conversation-node 必须同值不重写 @State seatNodes（旧每拍赋新数组触发重绘）');
  need(errors, assistant.includes('if (!seatSlotsSame) { this.seatSlotNames = snapshot.seatSlotNames; }'),
    'conversation-node 必须同值不重写 @State seatSlotNames');
  const manager = body('private applyManagerSlotSnapshot(snapshot: DesktopNativePluginSnapshot): void {');
  need(errors, manager.includes('if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }'),
    'manager-slot 快照必须同值不重写 @State surfaceState');
  const inline = body('private applyGeneralInlineSnapshot(snapshot: DesktopNativePluginSnapshot): void {');
  need(errors, inline.includes('if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }') &&
    inline.includes('if (this.catalogReady !== true) { this.catalogReady = true; }'),
    'generalInline 快照必须同值不重写 @State');
  const shellBar = body('private consumeShellBar(text: string): void {');
  need(errors, shellBar.includes('if (this.bodyReady !== true) { this.bodyReady = true; }') &&
    shellBar.includes('if (this.surfaceState !== STATE_READY) { this.surfaceState = STATE_READY; }'),
    'shell 壳槽 (shell-leading / shell-bottom) 快照必须同值不重写 @State');

  // 4. 安全边界：不新增 JS 页面桥 / 跨源读取（仅保留既有输入浮层桥）。
  need(errors, (surface.match(/\.javaScriptProxy\(/g) ?? []).length === 1 &&
    !surface.includes('javaScriptProxy({ object: this.refresh'), '不得为刷新引入新的 Java 桥 / JS proxy');
  need(errors, !surface.includes('allowUniversalAccessFromFileURLs'),
    '不得引入跨源读取开关');

  return errors;
}

function mustReplace(source, from, to) {
  if (!source.includes(from)) {
    throw new Error('self-test mutation anchor not found: ' + from.slice(0, 80).replace(/\n/g, '\\n'));
  }
  return source.replace(from, to);
}

// Replay real selection callbacks with responses deliberately held across section and document changes.
async function replayPreset(surface) {
  const methods = ['current', 'resolvedPresetSection', 'presetSectionChanged', 'applyPresetSection']
    .map(name => methodBody(surface, 'private ' + name + '(')).join('\n');
  const Pane = runInNewContext(stripTypeScriptTypes('(class Pane { ' + methods + ' })'), {
    DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS: 'settings', DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION: '@first', $r: key => key
  });
  const commands = [];
  let refreshes = 0;
  const pane = Object.assign(new Pane(), {
    mode: 'settings', revision: 1, documentEpoch: 1, alive: true, readyDoc: true, controllerAttached: true,
    sections: [{ id: 'a' }, { id: 'b' }], presetSectionSent: '', presetSectionSerial: 0, notice: '',
    origin: 'https://example.invalid', text: value => value, refreshSurfaceNow: () => { refreshes++; },
    controller: { runJavaScript: script => new Promise((resolve, reject) => commands.push({ script, resolve, reject })) }
  });
  const select = id => {
    pane.presetSection = id;
    pane.presetSectionChanged();
    const command = commands.at(-1);
    assert.ok(command.script.includes('api.select(' + JSON.stringify(id) + ')'));
    return command;
  };
  const drain = () => new Promise(resolve => setImmediate(resolve));
  const first = select('a');
  const second = select('b');
  const latest = select('a');
  assert.equal(commands.length, 3);
  latest.resolve('true');
  await drain();
  assert.equal(refreshes, 1);
  first.reject(Error('late A'));
  second.resolve('false');
  await drain();
  assert.equal(pane.presetSectionSent, 'a', 'late failure must not reset a newer A');
  assert.equal(pane.notice, '', 'late selection must not replace a newer notice');
  pane.applyPresetSection();
  assert.equal(commands.length, 3, 'no duplicate selection after stale rejection');
  const previous = select('b');
  select('a');
  previous.resolve('true');
  await drain();
  assert.equal(refreshes, 1, 'late success must not refresh a different section');
  const oldDocument = commands.at(-1);
  pane.documentEpoch++;
  oldDocument.reject(Error('navigation'));
  await drain();
  assert.equal(pane.notice, '', 'retired document must not publish an error');
  const waiting = select('b');
  pane.presetSection = 'pending-entry';
  pane.presetSectionChanged();
  waiting.resolve('false');
  await drain();
  assert.equal(pane.notice, '', 'waiting for a new catalog must invalidate previous selection');
  for (const rejected of [true, false]) {
    const request = select('b');
    if (rejected) request.reject(Error('transport'));
    else request.resolve('false');
    await drain();
    assert.equal(pane.presetSectionSent, '', 'current failure must unlock retry');
    assert.equal(pane.notice, 'app.string.desktop_native_plugin_surface_select_failed');
    const count = commands.length;
    pane.applyPresetSection();
    pane.applyPresetSection();
    assert.equal(commands.length, count + 1, 'retry exactly once');
    commands.at(-1).resolve('true');
    await drain();
    assert.equal(pane.notice, '', 'successful retry must clear prior selection error');
  }
  assert.equal(refreshes, 3);
  const different = select('a');
  pane.notice = 'unrelated warning';
  different.resolve('true');
  await drain();
  assert.equal(pane.notice, 'unrelated warning', 'selection must only clear its own error');
}

async function selfTest(surface) {
  const baseline = inspectSurface(surface);
  if (baseline.length > 0) {
    console.error('基线未通过，无法自检：');
    for (const error of baseline) { console.error('  ✗ ' + error); }
    process.exit(1);
  }
  const mutations = [
    ['旧等 900ms：applyPresetSection 成功不即时补拍',
      (s) => mustReplace(s,
        '        try {\n          this.refreshSurfaceNow();',
        '        try {\n          void 0;')],
    ['旧等 900ms：choose 成功不即时补拍',
      (s) => mustReplace(s,
        "        this.lastPollText = '';\n        this.refreshSurfaceNow();\n      }",
        "        this.lastPollText = '';\n      }")],
    ['旧等 900ms：refreshSurfaceNow 不调用 poll',
      (s) => {
        if (!s.includes('this.poll().then(')) { throw new Error('self-test mutation anchor missing: poll'); }
        return s.split('this.poll().then(').join('Promise.resolve().then(');
      }],
    ['旧全模式 900ms：白名单外模式不参与稳态退避',
      (s) => mustReplace(s,
        'const idleEligible: boolean = steadySurface || this.surfaceState !== STATE_FAILED;',
        'const idleEligible: boolean = steadySurface;')],
    ['旧全模式 900ms：只按 steadySurface 白名单判定',
      (s) => mustReplace(s,
        '      if (idleEligible) {\n        const sample',
        '      if (steadySurface) {\n        const sample')],
    ['旧隐藏继续轮询：canMeasureDocument 强制 shell-slots 测量',
      (s) => mustReplace(s,
        'if (this.hostVisible || this.inlineMode()) { return true; }',
        "if (this.mode === 'shell-slots' && this.controllerAttached) { return true; }\n    if (this.hostVisible || this.inlineMode()) { return true; }")],
    ['旧隐藏继续轮询：canMeasureDocument 遮挡时仍强制 shellBar 测量',
      (s) => mustReplace(s,
        'if (this.hostVisible || this.inlineMode()) { return true; }',
        'if (this.shellBarPaused && this.shellBarMode() && this.controllerAttached) { return true; }\n    if (this.hostVisible || this.inlineMode()) { return true; }')],
    ['旧隐藏继续轮询：遮挡（shellBarPaused）不停止轮询',
      (s) => mustReplace(s,
        '      if (this.shellBarPaused || !this.canMeasureDocument()) {\n        this.stop();\n      } else {',
        '      if (false) {\n        this.stop();\n      } else {')],
    ['旧隐藏继续轮询：不可见分支不 stop',
      (s) => mustReplace(s,
        '        this.stop();\n      }\n    })',
        '      }\n    })')],
    ['旧每拍写状态：catalogReady 无条件写',
      (s) => mustReplace(s,
        'if (this.catalogReady !== true) { this.catalogReady = true; }',
        'this.catalogReady = true;')],
    ['旧每拍写状态：conversation-node seatNodes 无条件重写',
      (s) => mustReplace(s,
        'if (!seatNodesSame) { this.seatNodes = snapshot.seatNodes; }',
        'this.seatNodes = snapshot.seatNodes;')],
    ['旧清理缺失：stop 不撤销即时补拍定时器',
      (s) => mustReplace(s,
        '      if (this.refreshTimer !== -1) { clearTimeout(this.refreshTimer); }\n',
        '')],
  ];

  console.log('native-plugin-surface-perf-r25 --self-test');
  await assert.rejects(replayPreset(mustReplace(surface, 'this.presetSectionSerial === serial &&', '')),
    /late failure must not reset/);
  await assert.rejects(replayPreset(mustReplace(surface, 'this.current(run, epoch) && this.presetSectionSerial',
    'this.presetSectionSerial')), /retired document/);
  console.log('  ok    stale selection and retired document mutations rejected');
  for (const [name, mutate] of mutations) {
    const mutated = mutate(surface);
    const errors = inspectSurface(mutated);
    if (errors.length === 0) {
      console.error(`  ✗ 未判红：${name}`);
      process.exit(1);
    }
    console.log(`  ok    判红：${name} → ${errors[0]}`);
  }
  console.log(`自检通过：${mutations.length} 个旧行为变异体全部判红（旧等 900ms / 旧所有模式 900ms / 旧隐藏继续轮询 / 旧每拍重写）`);
}

const source = readFileSync(surfacePath, 'utf8').replaceAll('\r\n', '\n');
await replayPreset(source);
if (process.argv.includes('--self-test')) {
  await selfTest(source);
  process.exit(0);
}
const errors = inspectSurface(source);
if (errors.length > 0) {
  console.error('✗ native-plugin-surface-perf-r25 未通过：');
  for (const error of errors) { console.error('  - ' + error); }
  process.exit(1);
}
console.log('PASS native-plugin-surface-perf-r25（切换下一帧即时刷新 + 全模式稳态 4s 退避 + 隐藏/遮挡停止轮询 + 同值不写 @State + 忙时补拍合并；zero-loadUrl / R22-3/R23-2/R24 保留）');
