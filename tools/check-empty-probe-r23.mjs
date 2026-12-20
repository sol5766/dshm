#!/usr/bin/env node
/**
 * 门禁 R23-13（空贡献 / 0 贡献 probeOnly 探针不卸载直耗 45s，R22-3 引入 P2）：
 *
 * 1. 确认无贡献（empty）时探针必须在有界宽限后静默收起并卸载 1vp WebView：
 *    · 宿主快照把 probeOnly 的 `plugin-manager-slot-empty` 回调给槽位（不再被软态吞掉）；
 *    · 槽位按 `PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS` 宽限后置 `probeSettledEpoch = epoch`，
 *      `mounted()` 排除已收起探针 → `probeSurface()` 不再挂载（整页 ArkWeb 销毁、轮询停止）；
 *    · 不是 error 态：不落 `error` / 失败卡，也不再用 45s 槽位超时兜底。
 * 2. pending / 加载超时也算「确认无贡献」：probeOnly 用更短的
 *    `PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS` 超时后静默收起（不落 `plugin-manager-slot-timeout`）；
 *    真实槽位仍保留 45s `PLUGIN_MANAGER_SLOT_TIMEOUT_MS` + 超时错误 / 兜底。
 * 3. 不锁死：静默收代号只在等于当前 `epoch` 时生效，`requestChanged` / `pluginEpochChanged`
 *    的 `epoch += 1` 自动复活重探；Pane 的目录签名 / `invalidateContributionProbes` /
 *    探针 ForEach epoch 键继续在插件启用、升级、参数变化时重新探测。
 * 4. 保留 R22-3 softProbe（empty / pending / detail-missing 不落 error）、R23-1
 *    `hasThirdPartyBundles()` 收紧（零第三方 / 无可用槽不挂 WebView）、R23-2 心跳退避常量。
 *
 * 不改现有 gate / gates.yml；用法：node tools/check-empty-probe-r23.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

function intConst(text, name) {
  const match = new RegExp('const\\s+' + name + '\\s*:\\s*number\\s*=\\s*(\\d+)\\s*;').exec(text);
  return match === null ? NaN : Number(match[1]);
}

/** 纯判定：t = { slot, surface, pane }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const slot = (t.slot ?? '').replace(/\r\n/g, '\n');
  const surface = (t.surface ?? '').replace(/\r\n/g, '\n');
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  need(slot.length > 0, '✗ 缺少 DesktopPluginManagerSlot.ets');
  need(surface.length > 0, '✗ 缺少 DesktopNativePluginSurface.ets');
  need(pane.length > 0, '✗ 缺少 DesktopPluginsPane.ets');

  // ── 1. 槽位：确认无贡献 → 有界宽限后静默收起并卸载探针（非错误态） ─────────
  {
    need(slot.includes('@State private probeSettledEpoch: number = -1;'),
      '✗ slot：缺少探针静默收代号 probeSettledEpoch（旧实现 empty 后探针保持挂载直耗 45s）');

    const settledFn = slice(slot, 'private probeSettled(): boolean {', ['/** 确认探针无贡献']);
    need(settledFn !== undefined, '✗ slot：缺少 probeSettled()');
    if (settledFn !== undefined) {
      need(settledFn.includes('return this.probeOnly && this.probeSettledEpoch === this.epoch;'),
        '✗ slot：静默收代号未按当前 epoch 判定（旧 empty 锁死：epoch 变化不会复活探针）');
      need(!settledFn.includes('this.error'), '✗ slot：探针收起状态仍挂在 error 上（旧空探针锁死）');
    }

    const mounted = slice(slot, 'private mounted(): boolean {', ['private acceptHeight(']);
    need(mounted !== undefined, '✗ slot：缺少 mounted()');
    if (mounted !== undefined) {
      need(mounted.includes('!this.probeSettled()'),
        '✗ slot：mounted() 未排除已静默收起的探针（旧空探针不卸载）');
    }

    const probeBranch = slice(slot, '} else if (this.probeOnly) {', ['} else if (this.optional) {']);
    need(probeBranch !== undefined && probeBranch.includes('if (this.mounted()) { this.probeSurface() }'),
      '✗ slot：probeOnly 分支未按 mounted() 条件渲染 1vp 探针（旧空探针常驻 WebView）');

    const settleFn = slice(slot, 'private settleProbeEmpty(): void {', ['/**\n   * 探针 empty 宽限']);
    need(settleFn !== undefined, '✗ slot：缺少 settleProbeEmpty()（确认无贡献时静默收起探针）');
    if (settleFn !== undefined) {
      need(settleFn.includes('this.probeSettledEpoch = this.epoch;'),
        '✗ slot：settleProbeEmpty 未按当前 epoch 记录静默收起');
      need(settleFn.includes('this.clearTimeout();'),
        '✗ slot：settleProbeEmpty 未清掉槽位 / 宽限定时器');
      need(!settleFn.includes("this.error = 'plugin-manager-slot-") && !settleFn.includes('this.error = reason'),
        '✗ slot：探针静默收起被当作错误落 error（旧 empty 锁死）');
    }

    const scheduleFn = slice(slot, 'private scheduleProbeSettle(): void {', ['/** 槽位 / 目标 / 地址都合法']);
    need(scheduleFn !== undefined, '✗ slot：缺少 scheduleProbeSettle()（empty 后不安排收起）');
    if (scheduleFn !== undefined) {
      need(scheduleFn.includes('this.epoch !== epoch') && scheduleFn.includes('this.slotHeight > 0'),
        '✗ slot：宽限回调未校验 epoch / 已量到高度');
      need(scheduleFn.includes('this.settleProbeEmpty();'),
        '✗ slot：宽限到期后未静默收起探针');
      need(scheduleFn.includes('PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS'),
        '✗ slot：宽限时长未用有界常量 PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS');
    }

    const deadline = slice(slot, 'private armTimeout(): void {', ['/** 探针是否已确认无贡献并静默收起']);
    need(deadline !== undefined, '✗ slot：缺少 armTimeout()');
    if (deadline !== undefined) {
      need(deadline.includes('const delay: number = this.probeOnly ? PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS : PLUGIN_MANAGER_SLOT_TIMEOUT_MS;'),
        '✗ slot：probeOnly 未使用独立的更短超时（旧空探针常驻到 45s 槽位超时）');
      need(deadline.includes('if (this.probeOnly) {') && deadline.includes('this.settleProbeEmpty();'),
        '✗ slot：probeOnly 超时未静默收起探针（pending 超时仍落错误 / 常驻）');
      const probeAt = deadline.indexOf('if (this.probeOnly) {');
      const errorAt = deadline.indexOf("this.error = 'plugin-manager-slot-timeout';");
      need(probeAt >= 0 && errorAt > probeAt && deadline.slice(probeAt, errorAt).includes('return;'),
        '✗ slot：超时分支顺序错误（probeOnly 仍会落到 plugin-manager-slot-timeout 错误）');
    }

    need(slot.includes('const PLUGIN_MANAGER_SLOT_TIMEOUT_MS: number = 45000;'),
      '✗ slot：真实槽位 45s 超时常量被改动');
    need(slot.includes("this.error = 'plugin-manager-slot-timeout';"),
      '✗ slot：真实槽位超时错误 / 兜底丢失');
    const grace = intConst(slot, 'PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS');
    need(Number.isFinite(grace) && grace > 0 && grace <= 3000,
      `✗ slot：探针 empty 宽限常量异常（${grace}ms；应 <= 3000ms，旧行为留到 45s）`);
    const probeTimeout = intConst(slot, 'PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS');
    need(Number.isFinite(probeTimeout) && probeTimeout > 0 && probeTimeout < 45000 && probeTimeout <= 20000,
      `✗ slot：探针超时常量异常（${probeTimeout}ms；应 <= 20000ms 且短于 45s 槽位兜底）`);

    // acceptFailure：empty 仍走 softProbe（不落 error），但要安排有界收起；pending / detail-missing 不落错。
    const acceptFailure = slice(slot, 'private acceptFailure(reason: string): void {', ['/** 探测期先显示原生兜底']);
    need(acceptFailure !== undefined, '✗ slot：缺少 acceptFailure()');
    if (acceptFailure !== undefined) {
      need(acceptFailure.includes('const softProbe: boolean = this.probeOnly &&') &&
        acceptFailure.includes("reason === 'plugin-manager-slot-empty'") &&
        acceptFailure.includes("reason === 'plugin-manager-slot-pending'") &&
        acceptFailure.includes("reason === 'plugin-manager-slot-detail-missing'"),
        '✗ slot：R22-3 softProbe（empty / pending / detail-missing 软态）被回退');
      need(acceptFailure.includes('if (softProbe) {') && acceptFailure.includes('return;'),
        '✗ slot：softProbe 未提前返回（空探针会被当作失败卸载 / 锁死）');
      const softBlock = slice(acceptFailure, 'if (softProbe) {', ['if (reason.length > 0)']);
      need(softBlock !== undefined && softBlock.includes('this.scheduleProbeSettle();'),
        '✗ slot：empty 软态未安排探针静默收起（旧空探针不卸载，直耗 45s）');
      need(softBlock !== undefined && !softBlock.includes('this.error = '),
        '✗ slot：softProbe 块内落 error（旧 empty 锁死）');
      need(acceptFailure.includes("(reason === 'plugin-manager-slot-empty' && !this.fallbackOnEmpty)"),
        '✗ slot：非探针 empty 兜底判定被削弱');
      need(acceptFailure.includes("this.error !== reason") && acceptFailure.includes('this.error = reason;'),
        '✗ slot：真实失败不再落 error / 兜底');
      // empty 后收到 pending：撤销空态宽限定时器，但保留探针总超时 timeoutTimer。
      const pendingBranch = slice(acceptFailure, "} else if (reason === 'plugin-manager-slot-pending') {", ['return;']);
      need(pendingBranch !== undefined && pendingBranch.includes('this.probeSettleTimer !== -1') &&
        pendingBranch.includes('clearTimeout(this.probeSettleTimer);') &&
        pendingBranch.includes('this.probeSettleTimer = -1;'),
        '✗ slot：pending 回调未清掉空态宽限定时器 probeSettleTimer（empty 倒计时残留会在 pending 后仍静默收起探针）');
      need(pendingBranch !== undefined && !pendingBranch.includes('this.clearTimeout()') &&
        !pendingBranch.includes('this.timeoutTimer') && !pendingBranch.includes('settleProbeEmpty'),
        '✗ slot：pending 清宽限时误清探针总超时（探针失去有界总超时兜底）');
    }

    // 复活路径：requestChanged / pluginEpochChanged 递增 epoch，静默收起自动失效；定时器一并清理。
    const requestChanged = slice(slot, 'private requestChanged(): void {', ['/** 插件清单 / 贡献变化']);
    need(requestChanged !== undefined && requestChanged.includes('this.epoch += 1;'),
      '✗ slot：requestChanged 未递增 epoch（请求 / 参数变化后探针无法重探）');
    const epochChanged = slice(slot, 'private pluginEpochChanged(): void {', ['/** 上一次已上报的探针结论']);
    need(epochChanged !== undefined && epochChanged.includes('this.epoch += 1;') &&
      epochChanged.includes('this.armTimeout();') && epochChanged.includes('this.reportContribution(false);'),
      '✗ slot：pluginEpochChanged 未作废 / 复活探针状态（空探针无法随插件启用 / 升级重探）');
    const clearFn = slice(slot, 'private clearTimeout(): void {', ['private armTimeout(): void {']);
    need(clearFn !== undefined && clearFn.includes('this.probeSettleTimer !== -1') &&
      clearFn.includes('clearTimeout(this.probeSettleTimer);'),
      '✗ slot：clearTimeout 未清理 empty 宽限定时器（卸载 / 重载后可能迟到收起新探针）');

    // R41-2：隐藏保活停表；从隐藏恢复可见时，已收起的探针仅在真实隐藏→可见时经 requestChanged 重启一轮。
    const visibleChanged = slice(slot, 'private slotVisibleChanged(): void {', ['@Builder\n  noFallback()']);
    need(visibleChanged !== undefined, '✗ slot：缺少 slotVisibleChanged()（隐藏 / 恢复路径丢失）');
    if (visibleChanged !== undefined) {
      need(visibleChanged.includes('if (!this.slotVisible) {\n      this.slotWasHidden = true;\n      this.clearTimeout();\n      return;\n    }'),
        '✗ slot：隐藏时未记录隐藏前态 / 停超时表（恢复可见无法区分首次进入与隐藏→可见，已收起探针不重探或超时表泄漏）');
      need(visibleChanged.includes('const resumedFromHidden: boolean = this.slotWasHidden;') &&
        visibleChanged.includes('this.slotWasHidden = false;'),
        '✗ slot：恢复可见未取用并复位 slotWasHidden（隐藏→可见判定失效）');
      need(visibleChanged.includes('if (resumedFromHidden && this.probeOnly && this.probeSettled() && this.lifecycleActive &&\n      this.mountConditionsMet()) {\n      this.requestChanged();\n      return;\n    }'),
        '✗ slot：隐藏→可见恢复已收起探针未走 requestChanged 重启（恢复后已收起探针不再重探）');
      need(visibleChanged.includes('if (this.slotHeight === 0 && this.error.length === 0 && !this.probeSettled()) {\n      this.armTimeout();\n    }'),
        '✗ slot：恢复可见未对未收起探针重新武装超时（恢复后可能丢失超时兜底）');
    }
  }

  // ── 2. 宿主快照：probeOnly 的 empty 必须通知槽位；pending / detail-missing 保持软态 ──
  {
    const apply = slice(surface, 'private applyManagerSlotSnapshot(snapshot: DesktopNativePluginSnapshot): void {',
      ['private fileActionsMode(): boolean {']);
    need(apply !== undefined, '✗ surface：缺少 applyManagerSlotSnapshot()');
    if (apply !== undefined) {
      need(apply.includes("if (this.managerSlotProbe && reason === 'plugin-manager-slot-empty' &&\n        reason !== this.managerSlotLastError) {") &&
        apply.includes('this.onManagerSlotFailure(reason);'),
        '✗ surface：probeOnly empty 未回调宿主槽位（旧空探针不卸载，直耗 45s）');
      // 限定在 const softProbe 声明区域：empty 后转回 pending / detail-missing 的同名条件不算软态声明。
      const softProbeDecl = slice(apply, 'const softProbe: boolean = this.managerSlotProbe &&', [';']);
      need(softProbeDecl !== undefined &&
        softProbeDecl.includes("reason === 'plugin-manager-slot-pending'") &&
        softProbeDecl.includes("reason === 'plugin-manager-slot-detail-missing'"),
        '✗ surface：探针 pending / detail-missing 加载软态被回退（加载期误判失败锁死）');
      need(apply.includes("reason.indexOf('plugin-manager-slot-') === 0 && !softProbe &&\n        reason !== 'plugin-manager-slot-pending' && reason !== this.managerSlotLastError"),
        '✗ surface：真实失败 / 软态判定被削弱（不可隔离等真实失败不再回调兜底）');
      need(apply.includes("reason.length > 0 && reason !== 'plugin-manager-slot-empty' &&\n      !(this.managerSlotProbe && reason === 'plugin-manager-slot-detail-missing') &&"),
        '✗ surface：ready 分支软态 / 真实失败判定被回退');
      need(apply.includes("if (this.managerSlotLastError.length > 0) { this.managerSlotLastError = ''; }"),
        '✗ surface：量到真实高度后未清掉 lastError 去重（贡献消失后的 empty 不会再通知收起）');

      // R23-13：探针先上报 empty，页面随后转回 pending / detail-missing 时补报一次 pending 撤销空态倒计时。
      const applyNorm = apply.replace(/\s+/g, ' ');
      need(applyNorm.includes("this.managerSlotProbe && (reason === 'plugin-manager-slot-pending' || reason === 'plugin-manager-slot-detail-missing') && this.managerSlotLastError === 'plugin-manager-slot-empty'"),
        '✗ surface：empty 后 pending / detail-missing 未按 lastError=empty 转回 pending（Slot 空态倒计时不会撤销）');
      need(applyNorm.includes("this.managerSlotLastError = 'plugin-manager-slot-pending';") &&
        applyNorm.includes("this.onManagerSlotFailure('plugin-manager-slot-pending');"),
        '✗ surface：empty 后转 pending 未通知槽位撤销空态收起倒计时');
    }
    // 加载中的空 / 缺详情按 pending 折算：仅真实探针识别 data-dshm-client-syncing 同步标记。
    const loading = slice(surface, 'var loadingPanel = null;', ['// 注册探针没有']);
    need(loading !== undefined, '✗ surface：缺少槽位加载期同步标记检测');
    if (loading !== undefined) {
      const loadingNorm = loading.replace(/\s+/g, ' ');
      need(loadingNorm.includes("managerPanels[0].closest('[inert]')") &&
        loadingNorm.includes('requestProbe && managerPanels[0].querySelector(') &&
        loadingNorm.includes('[data-dshm-client-syncing="true"]'),
        '✗ surface：探针加载期未检测 data-dshm-client-syncing 同步标记（加载中空态被误判为空贡献）');
      need(loadingNorm.includes("if (loadingPanel) { value.ready = false; value.error = 'plugin-manager-slot-pending'; value.contentHeight = 0; }"),
        '✗ surface：同步标记命中未把加载中空态折算回 pending');
    }
    // R23-2 心跳 / R22-3 加载期重载保留（避免本轮最小修复交叉回退）。
    need(surface.includes('const POLL_IDLE_MS: number = 4000;') && surface.includes('const POLL_STABLE_ROUNDS: number = 3;'),
      '✗ surface：R23-2 稳态心跳退避常量（4000ms / 3 轮）回退');
    need(surface.includes('const delay: number = this.pollIdleMode === true ? POLL_IDLE_MS : POLL_MS;'),
      '✗ surface：R23-2 轮询退避定时器重排回退');
    need(surface.includes('private managerSlotReloadPending: boolean = false;'),
      '✗ surface：R22-3 槽位加载期 epoch 重载标记回退');
  }

  // ── 3. Pane：零第三方不挂探针；清单变化重探（R23-1 / R22-3 交叉核对） ──────
  {
    const helper = slice(pane, 'private hasThirdPartyBundles(): boolean {', ['private itemContributionScope']);
    need(helper !== undefined && helper.includes('!row.official && row.enabled') &&
      helper.includes("row.availability !== 'missing'"),
      '✗ pane：R23-1 hasThirdPartyBundles 收紧回退（停用 / 缺失第三方仍触发空探针）');
    need(pane.includes('slotEnabled: this.hasThirdPartyBundles(),\n              slotVisible: this.itemDetailVisible(request.scope),\n              optional: true,\n              probeOnly: true,'),
      '✗ pane：item 探针未按 hasThirdPartyBundles / slotVisible 收起（零第三方或不可见时仍挂隐藏 WebView）');
    need(pane.includes('slotEnabled: this.hasThirdPartyBundles(),') &&
      pane.includes('slotVisible: this.itemDetailVisible(request.scope),') &&
      pane.includes('probeOnly: true'),
      '✗ pane：探针 / 贡献位缺少 slotEnabled / slotVisible 门控');
    const invalidate = slice(pane, 'private invalidateContributionProbes(): void {', ['private syncSlotPluginEpoch()']);
    need(invalidate !== undefined && invalidate.includes('this.itemContributionEpoch += 1;') &&
      invalidate.includes('this.bundleContributionEpoch += 1;') &&
      invalidate.includes("this.itemContributionScope = '';") &&
      invalidate.includes("this.bundleContributionScope = '';"),
      '✗ pane：目录变化未作废探针结论 / 推进 epoch（空探针不会重探）');
    const sync = slice(pane, 'private syncSlotPluginEpoch(): void {', ['private showingMore()']);
    need(sync !== undefined && sync.includes('this.slotPluginEpoch += 1;') &&
      sync.includes('this.invalidateContributionProbes();'),
      '✗ pane：目录签名变化未推进槽位 epoch / 作废探针');
    need(pane.includes("request.scope + '#' + request.epoch") &&
      pane.includes("'bundle#' + request.scope + '#' + request.epoch"),
      '✗ pane：探针 ForEach 键未含请求 epoch（目录变化 / 参数变化后探针不重挂）');
  }

  return problems;
}

function readAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const path = join(ROOT, rel);
    if (!existsSync(path)) throw new Error('缺少前置文件：' + path);
    out[key] = readFileSync(path, 'utf8');
  }
  return out;
}

function main() {
  let files;
  try { files = readAll(); } catch (error) { console.error('❌ ' + error.message); process.exit(3); }
  const errors = judge(files);

  if (process.argv.includes('--self-test')) {
    const failures = [];
    let mutationCount = 0;
    if (errors.length > 0) failures.push(...errors);
    const clone = () => ({
      slot: files.slot.replace(/\r\n/g, '\n'),
      surface: files.surface.replace(/\r\n/g, '\n'),
      pane: files.pane.replace(/\r\n/g, '\n'),
    });
    const rep = (value, from, to) => value.split(from).join(to);
    const expectFail = (name, mutated) => {
      mutationCount++;
      const found = judge(mutated);
      if (found.length === 0) {
        failures.push(name);
        console.log(`  FAIL  变异体未被判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${found[0]}`);
      }
    };

    // 旧空探针不卸载：empty 后 1vp 探针仍挂载（R23 前 / R22-3 软态直耗 45s）
    const probeStays = clone();
    probeStays.slot = rep(probeStays.slot,
      'return this.mountConditionsMet() && !this.probeSettled();',
      'return this.mountConditionsMet();');
    expectFail('旧空探针不卸载：mounted() 未排除已收起探针', probeStays);

    const settledNever = clone();
    settledNever.slot = rep(settledNever.slot,
      'return this.probeOnly && this.probeSettledEpoch === this.epoch;', 'return false;');
    expectFail('旧空探针不卸载：probeSettled() 恒 false', settledNever);

    const noSchedule = clone();
    noSchedule.slot = rep(noSchedule.slot,
      "if (reason === 'plugin-manager-slot-empty') {\n        this.reportContribution(false);\n        this.scheduleProbeSettle();\n      }",
      "if (reason === 'plugin-manager-slot-empty') {\n        this.reportContribution(false);\n      }");
    expectFail('旧 45s 常驻：empty 不再安排静默收起', noSchedule);

    const longGrace = clone();
    longGrace.slot = rep(longGrace.slot,
      'const PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS: number = 1800;',
      'const PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS: number = 45000;');
    expectFail('旧 45s 常驻：empty 宽限拉长到 45s', longGrace);

    const longProbeTimeout = clone();
    longProbeTimeout.slot = rep(longProbeTimeout.slot,
      'const PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS: number = 15000;',
      'const PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS: number = 45000;');
    expectFail('旧 45s 常驻：探针仍用 45s 超时', longProbeTimeout);

    const sharedTimeout = clone();
    sharedTimeout.slot = rep(sharedTimeout.slot,
      'const delay: number = this.probeOnly ? PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS : PLUGIN_MANAGER_SLOT_TIMEOUT_MS;',
      'const delay: number = PLUGIN_MANAGER_SLOT_TIMEOUT_MS;');
    expectFail('旧 45s 常驻：探针与真实槽位共用 45s 超时', sharedTimeout);

    const timeoutError = clone();
    timeoutError.slot = rep(timeoutError.slot,
      '      if (this.probeOnly) {\n        // R23-13：探针 pending',
      '      if (false) {\n        // R23-13：探针 pending');
    expectFail('旧超时落错误：probeOnly 超时仍写 plugin-manager-slot-timeout', timeoutError);

    // 旧 empty 锁死：按错误卸载 / 永久静默，epoch 变化也不复活
    const errorSettle = clone();
    errorSettle.slot = rep(errorSettle.slot,
      "if (reason === 'plugin-manager-slot-empty') {\n        this.reportContribution(false);\n        this.scheduleProbeSettle();\n      }",
      "if (reason === 'plugin-manager-slot-empty') {\n        this.reportContribution(false);\n        this.scheduleProbeSettle();\n        this.error = reason;\n      }");
    expectFail('旧 empty 锁死：empty 落 error 后被当作失败卸载', errorSettle);

    const permanentLock = clone();
    permanentLock.slot = rep(permanentLock.slot,
      'return this.probeOnly && this.probeSettledEpoch === this.epoch;',
      'return this.probeOnly && this.probeSettledEpoch !== -1;');
    expectFail('旧 empty 锁死：静默收代号不随 epoch 复活', permanentLock);

    const epochNoBump = clone();
    epochNoBump.slot = epochNoBump.slot.replace(
      `  private pluginEpochChanged(): void {
    this.clearTimeout();
    this.slotHeight = 0;
    this.error = '';
    this.epoch += 1;
    this.reportedMask = 0;
    this.reportContribution(false);
    this.armTimeout();
  }`,
      `  private pluginEpochChanged(): void {
    this.clearTimeout();
    this.slotHeight = 0;
    this.error = '';
    this.reportedMask = 0;
    this.reportContribution(false);
    this.armTimeout();
  }`);
    expectFail('旧 empty 锁死：pluginEpochChanged 不递增 epoch（启用 / 升级后不重探）', epochNoBump);

    const requestNoBump = clone();
    requestNoBump.slot = requestNoBump.slot.replace(
      `  private requestChanged(): void {
    this.clearTimeout();
    this.slotHeight = 0;
    this.error = '';
    this.epoch += 1;
    this.reportedMask = 0;
    this.reportContribution(false);
    this.armTimeout();
  }`,
      `  private requestChanged(): void {
    this.clearTimeout();
    this.slotHeight = 0;
    this.error = '';
    this.reportedMask = 0;
    this.reportContribution(false);
    this.armTimeout();
  }`);
    expectFail('旧 empty 锁死：requestChanged 不递增 epoch（参数变化后不重探）', requestNoBump);

    const settleTimerLeak = clone();
    settleTimerLeak.slot = rep(settleTimerLeak.slot,
      '    if (this.probeSettleTimer !== -1) {\n      clearTimeout(this.probeSettleTimer);\n      this.probeSettleTimer = -1;\n    }\n', '');
    expectFail('定时器泄漏：clearTimeout 未清理 empty 宽限定时器', settleTimerLeak);

    // 宿主快照：旧实现空探针软态吞掉 empty、不通知宿主 → 不卸载直耗 45s
    const silentEmpty = clone();
    silentEmpty.surface = rep(silentEmpty.surface,
      "if (this.managerSlotProbe && reason === 'plugin-manager-slot-empty' &&\n        reason !== this.managerSlotLastError) {",
      "if (false && reason === 'plugin-manager-slot-empty' &&\n        reason !== this.managerSlotLastError) {");
    expectFail('旧空探针不卸载：surface 未把 probeOnly empty 回调宿主', silentEmpty);

    const keepLastError = clone();
    keepLastError.surface = rep(keepLastError.surface,
      "if (this.managerSlotLastError.length > 0) { this.managerSlotLastError = ''; }\n", '');
    expectFail('贡献消失后的 empty 被 lastError 去重吞掉（不重新收起）', keepLastError);

    const pendingNotSoft = clone();
    pendingNotSoft.surface = rep(pendingNotSoft.surface,
      "reason === 'plugin-manager-slot-pending' ||\n          reason === 'plugin-manager-slot-detail-missing'",
      "reason === 'plugin-manager-slot-unknown'");
    expectFail('R22-3 回退：pending / detail-missing 加载软态丢失', pendingNotSoft);

    // R23-13：pending 撤销空态宽限但保留总超时；empty 后转 pending 补报；加载期同步标记折算 pending
    const pendingKeepsTimer = clone();
    pendingKeepsTimer.slot = rep(pendingKeepsTimer.slot,
      '        if (this.probeSettleTimer !== -1) {\n          clearTimeout(this.probeSettleTimer);\n          this.probeSettleTimer = -1;\n        }\n', '');
    expectFail('empty 后 pending 未清空态宽限定时器（倒计时残留仍收起探针）', pendingKeepsTimer);

    const pendingClearsTotal = clone();
    pendingClearsTotal.slot = rep(pendingClearsTotal.slot,
      '          clearTimeout(this.probeSettleTimer);\n          this.probeSettleTimer = -1;\n',
      '          this.clearTimeout();\n');
    expectFail('empty 后 pending 误清探针总超时（失去 15s 上限）', pendingClearsTotal);

    const pendingReviveLost = clone();
    pendingReviveLost.surface = rep(pendingReviveLost.surface,
      "this.onManagerSlotFailure('plugin-manager-slot-pending');", '');
    expectFail('empty 后转 pending 未通知槽位（空态倒计时不撤销）', pendingReviveLost);

    const pendingOnlyAfterEmpty = clone();
    pendingOnlyAfterEmpty.surface = rep(pendingOnlyAfterEmpty.surface,
      "this.managerSlotLastError === 'plugin-manager-slot-empty'", 'true');
    expectFail('初始 / 重复 pending 也回调槽位（未限定仅 empty 后转回）', pendingOnlyAfterEmpty);

    const syncingLost = clone();
    syncingLost.surface = rep(syncingLost.surface,
      "requestProbe && managerPanels[0].querySelector('[data-dshm-client-syncing=\"true\"]')",
      'requestProbe && null');
    expectFail('探针加载期缺少 data-dshm-client-syncing 检测（加载中空态误判为空）', syncingLost);

    // R23-1 / R23-2 / R22-3 交叉回退
    const thirdPartyLoose = clone();
    thirdPartyLoose.pane = rep(thirdPartyLoose.pane,
      "!row.official && row.enabled &&\n      row.availability !== 'missing'", '!row.official');
    expectFail('R23-1 回退：hasThirdPartyBundles 重新计入停用 / 缺失第三方', thirdPartyLoose);

    const probeGateLost = clone();
    probeGateLost.pane = rep(probeGateLost.pane,
      'slotEnabled: this.hasThirdPartyBundles(),\n              slotVisible: this.itemDetailVisible(request.scope),\n              optional: true,\n              probeOnly: true,',
      'slotVisible: this.itemDetailVisible(request.scope),\n              optional: true,\n              probeOnly: true,');
    expectFail('R20/R23-1 回退：item 探针无第三方仍挂隐藏 WebView', probeGateLost);

    const probeVisibleLost = clone();
    probeVisibleLost.pane = rep(probeVisibleLost.pane,
      'slotEnabled: this.hasThirdPartyBundles(),\n              slotVisible: this.itemDetailVisible(request.scope),\n              optional: true,\n              probeOnly: true,',
      'slotEnabled: this.hasThirdPartyBundles(),\n              optional: true,\n              probeOnly: true,');
    expectFail('item 探针缺少 slotVisible 门控（隐藏保活 / 恢复已收起探针未按真实可见性判定）', probeVisibleLost);

    // 隐藏保活 → 恢复可见：已收起探针仅真实隐藏→可见时重启一轮
    const reviveLost = clone();
    reviveLost.slot = rep(reviveLost.slot,
      'if (resumedFromHidden && this.probeOnly && this.probeSettled() && this.lifecycleActive &&\n      this.mountConditionsMet()) {\n      this.requestChanged();\n      return;\n    }',
      'if (resumedFromHidden && this.probeOnly && this.probeSettled() && this.lifecycleActive &&\n      this.mountConditionsMet()) {\n      return;\n    }');
    expectFail('隐藏后恢复已收起探针未重探：resume 分支未走 requestChanged', reviveLost);

    const hiddenFlagLost = clone();
    hiddenFlagLost.slot = rep(hiddenFlagLost.slot,
      '      this.slotWasHidden = true;\n      this.clearTimeout();\n      return;',
      '      this.clearTimeout();\n      return;');
    expectFail('隐藏后恢复已收起探针判定失效：隐藏时未记录 slotWasHidden', hiddenFlagLost);

    const reviveEveryShow = clone();
    reviveEveryShow.slot = rep(reviveEveryShow.slot,
      'if (resumedFromHidden && this.probeOnly && this.probeSettled() && this.lifecycleActive &&',
      'if (this.probeOnly && this.probeSettled() && this.lifecycleActive &&');
    expectFail('隐藏后恢复逻辑退化：未限定仅隐藏→可见时重启已收起探针', reviveEveryShow);

    const heartbeatLost = clone();
    heartbeatLost.surface = rep(heartbeatLost.surface,
      'const POLL_IDLE_MS: number = 4000;', 'const POLL_IDLE_MS: number = 900;');
    expectFail('R23-2 回退：稳态心跳退避被改回 900ms', heartbeatLost);

    const epochReloadLost = clone();
    epochReloadLost.surface = rep(epochReloadLost.surface,
      'private managerSlotReloadPending: boolean = false;', '');
    expectFail('R22-3 回退：槽位加载期 epoch 重载标记丢失', epochReloadLost);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（旧空探针不卸载 / 旧 45s 常驻 / 旧 empty 锁死 / 软态与 R23 交叉回退）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ 空贡献探针卸载 / 重探 ${errors.length} 项不成立`);
    process.exit(1);
  }
  console.log('✅ 空贡献 / 0 贡献探针有界宽限后静默卸载（非错误态、epoch 可重探）+ R22-3 softProbe / R23-1 门控 / R23-2 心跳保留均通过');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-empty-probe-r23.mjs')) { main(); }