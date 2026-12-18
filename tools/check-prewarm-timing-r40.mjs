#!/usr/bin/env node
/**
 * R40-1 门禁：预热时序可观测 + confirmed 后尽早预热。
 *
 * 受检矩阵：
 *   TIMING    confirmed 后走短延迟（SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS，不再重复 1.2s idle）；
 *             SETTINGS_OVERLAY_PREWARM_DELAY_MS 保留为未确认兜底 / R38 回归锚点。
 *   OBS       bounded 时序日志（tag DshSettingsPrewarm，固定事件名 + 数值/固定状态，无 URL/token/凭据/用户数据）：
 *             workspaceReady / manifest request start·ok·confirmed / prewarm arm·fire·mount /
 *             overlay open·close·park·release / C warm（SettingsPane c.prewarm.arm + c.warm.mount）。
 *   CONFIRMED R39-2 真实清单 confirmed 硬门禁与 fail-closed 保留：资格首查 confirmed、schedule 先查资格、
 *             accept 保留 unconfirmed release；禁止硬编码 confirmed=true 或绕过资格直接挂载。
 *   SCHEDULE  预热排程不漏：链路未就绪不提前打 RPC（manifest.defer，link-ready 补查）、在途清单 RPC 复用、
 *             ready / 可见 / area resize / 更高模态关闭后都补排；timer 串行号 + 幂等保护保留。
 *   ISOLATION R39-2 透明态隔离不回退：overlay 根 BLOCK_DESCENDANTS + focusable(visible)，
 *             SettingsPane 根 dormant 时 BLOCK_DESCENDANTS + focusable(false)；禁止 HitTestMode.None / enabled(false)。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧实现变异臂必须判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  overlay: 'entry/src/main/ets/desktop/DesktopSettingsOverlay.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  pool: 'entry/src/main/ets/desktop/DesktopSettingsSurfacePool.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
};

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  const out = {};
  for (const [k, rel] of Object.entries(FILES)) out[k] = read(rel);
  return out;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function methodSlice(text, head) {
  const a = text.indexOf(head);
  if (a < 0) return '';
  const b = text.indexOf('\n  }', a + head.length);
  if (b < 0) return '';
  return text.slice(a, b + 4);
}

function after(text, head, len) {
  const a = text.indexOf(head);
  return a < 0 ? '' : text.slice(a, a + len);
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

const SENSITIVE_DETAIL = /hostUrl|launchUrl|token|password|passwd|credential|secret|authorization|userName|userId|openId|sessionId|accountName|email|phone/i;

export function judge(data) {
  const overlay = String(data?.overlay ?? '').replace(/\r\n/g, '\n');
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const pool = String(data?.pool ?? '').replace(/\r\n/g, '\n');
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const overlayCode = stripComments(overlay);
  const wsCode = stripComments(ws);
  const paneCode = stripComments(pane);

  const scheduleFn = methodSlice(ws, 'private scheduleSettingsOverlayPrewarm(): void {');
  const eligibleFn = methodSlice(ws, 'private settingsOverlayPrewarmEligible(): boolean {');
  const acceptFn = methodSlice(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {');
  const refreshFn = methodSlice(ws, 'private refreshCompatibleClientPlugins(): void {');
  const releaseFn = methodSlice(ws, 'private releaseSettingsOverlay(_reason:');
  const readyFn = methodSlice(ws, 'private onPluginShellHostReadyChanged(): void {');
  const timingFn = methodSlice(ws, 'private prewarmTimingLog(event: string, detail: string = \'\'): void {');
  const paneTimingFn = methodSlice(pane, 'private prewarmTimingLog(event: string, detail: string = \'\'): void {');

  // ── TIMING：confirmed 后短延时，不再叠加完整 1.2s idle ──────────────────────────────────
  const shortConst = /export const SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS: number = (\d+);/.exec(pool);
  need('TIMING', !!shortConst && Number(shortConst[1]) >= 0 && Number(shortConst[1]) <= 300,
    'pool 缺少 confirmed 后短延时常量（0–300ms）');
  need('TIMING', pool.includes('export const SETTINGS_OVERLAY_PREWARM_DELAY_MS: number = 1200;'),
    'R38 的 SETTINGS_OVERLAY_PREWARM_DELAY_MS=1200 兜底常量不得删除');
  need('TIMING', ws.includes('SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS,'),
    'workspace 未导入 SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS');
  need('TIMING', /const delayMs: number = this\.compatibleClientPluginsConfirmed \?\s*\n\s*SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS : SETTINGS_OVERLAY_PREWARM_DELAY_MS;/.test(scheduleFn),
    'schedule 必须在 confirmed 为真时选用短延迟（不得 confirmed 后仍重复完整 1.2s idle）');
  need('TIMING', !scheduleFn.includes('}, SETTINGS_OVERLAY_PREWARM_DELAY_MS);'),
    'schedule 回调不得再固定使用 SETTINGS_OVERLAY_PREWARM_DELAY_MS=1200 排程');
  need('TIMING', scheduleFn.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }') &&
    scheduleFn.includes('if (this.settingsOverlayPrewarmTimer !== -1) { return; }') &&
    scheduleFn.includes('this.settingsOverlayPrewarmSerial++;') &&
    scheduleFn.includes('if (serial !== this.settingsOverlayPrewarmSerial) { return; }') &&
    scheduleFn.includes('this.mountSettingsOverlayPrewarm();'),
    'schedule 资格 / 幂等 / 串行号 / 挂载锚点被破坏');
  need('TIMING', scheduleFn.indexOf('settingsOverlayPrewarmEligible()') >= 0 &&
    scheduleFn.indexOf('settingsOverlayPrewarmEligible()') < scheduleFn.indexOf('setTimeout('),
    'schedule 必须先过资格硬门禁再创建 timer');

  // ── OBS：bounded 时序日志 ────────────────────────────────────────────────────────────
  need('OBSERVABILITY', timingFn.includes("hilog.info(0x0D5A, 'DshSettingsPrewarm'") &&
    timingFn.includes('R40-1 t=%{public}d event=%{public}s %{public}s'),
    'workspace 缺少 bounded 预热时序日志 helper（hilog tag DshSettingsPrewarm）');
  const wsEvents = [
    'workspaceReady', 'hostReady', 'manifest.start', 'manifest.ok', 'manifest.confirmed',
    'manifest.defer', 'manifest.reuse', 'manifest.legacy', 'manifest.timeout',
    'prewarm.arm', 'prewarm.fire', 'prewarm.mount', 'prewarm.opportunity',
    'overlay.open', 'overlay.close', 'overlay.park', 'overlay.release',
  ];
  for (const event of wsEvents) {
    need('OBSERVABILITY', ws.includes(`this.prewarmTimingLog('${event}'`),
      `workspace 缺少时序 marker：${event}`);
  }
  need('OBSERVABILITY', paneTimingFn.includes("hilog.info(0x0D5A, 'DshSettingsPrewarm'") &&
    pane.includes('@kit.PerformanceAnalysisKit'),
    'SettingsPane 缺少 bounded C 预热时序日志 helper / hilog 导入');
  need('OBSERVABILITY', pane.includes("this.prewarmTimingLog('c.prewarm.arm'") &&
    pane.includes("this.prewarmTimingLog('c.warm.mount'"),
    'SettingsPane 缺少 C 预热回调时序 marker（c.prewarm.arm / c.warm.mount）');
  const wsLogCalls = [...ws.matchAll(/this\.prewarmTimingLog\(([\s\S]{0,240}?)\);/g)].map((m) => m[1]);
  const paneLogCalls = [...pane.matchAll(/this\.prewarmTimingLog\(([\s\S]{0,240}?)\);/g)].map((m) => m[1]);
  need('OBSERVABILITY', wsLogCalls.length >= wsEvents.length && !wsLogCalls.some((call) => SENSITIVE_DETAIL.test(call)),
    'workspace 时序日志可能携带 URL / token / 凭据 / 用户数据（必须 bounded）');
  need('OBSERVABILITY', paneLogCalls.length >= 2 && !paneLogCalls.some((call) => SENSITIVE_DETAIL.test(call)),
    'SettingsPane 时序日志可能携带 URL / token / 凭据 / 用户数据（必须 bounded）');
  need('OBSERVABILITY', wsLogCalls.every((call) => /'[a-zA-Z0-9._-]+'/.test(call)),
    'workspace 时序日志事件名必须固定字面量');

  // ── CONFIRMED：R39-2 真实清单 confirmed 硬门禁 + fail-closed 保留 ────────────────────────
  need('CONFIRMED', eligibleFn.includes('if (!this.compatibleClientPluginsConfirmed) { return false; }'),
    'settingsOverlayPrewarmEligible 必须保留 compatibleClientPluginsConfirmed 硬门禁');
  need('CONFIRMED', !/compatibleClientPluginsConfirmed\s*=\s*true/.test(wsCode),
    '不得硬编码 compatibleClientPluginsConfirmed=true（必须由真实清单 / legacy ok 结果赋值）');
  need('CONFIRMED', acceptFn.includes('const confirmed: boolean = this.compatibleAcceptConfirmed && next;') &&
    acceptFn.includes('AppStorage.setOrCreate<boolean>(PLUGIN_COMPATIBLE_CONFIRMED_KEY, confirmed);') &&
    acceptFn.includes('this.compatibleClientPluginsConfirmed = confirmed;') &&
    acceptFn.includes('if (next) { this.scheduleSettingsOverlayPrewarm(); }') &&
    acceptFn.includes("if (next && !confirmed) { this.releaseSettingsOverlay('not-eligible'); }"),
    'acceptCompatibleClientPlugins 的 confirmed 口径 / AppStorage / 排程 / unconfirmed 释放锚点被破坏');
  need('CONFIRMED', after(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {', 1000)
    .includes('if (next) { this.scheduleSettingsOverlayPrewarm(); }'),
    'confirmed 后必须仍由 accept 路径排程（1000 字符内锚点）');
  need('CONFIRMED', refreshFn.includes("this.compatibleAcceptConfirmed = false;\n        this.acceptCompatibleClientPlugins(true);"),
    'legacy 失败 fail-open 必须仍以 compatibleAcceptConfirmed=false 调用 accept（仅放行 UI，不预热隐藏 C）');
  need('CONFIRMED', ws.includes('compatibleClientPlugins: this.compatibleClientPlugins && this.compatibleClientPluginsConfirmed,'),
    '设置面参数 compatibleClientPlugins 必须仍与 confirmed 合取');

  // ── SCHEDULE：不漏排程 / 不提前打无链路 RPC / 在途复用 ─────────────────────────────────
  const manifestCallIdx = refreshFn.indexOf('data.actions.call(SURFACE_MANIFEST_ENDPOINT)');
  const deferIdx = refreshFn.indexOf('if (!data.linkAvailable()) {');
  need('SCHEDULE', deferIdx >= 0 && manifestCallIdx > deferIdx &&
    refreshFn.includes("this.prewarmTimingLog('manifest.defer', 'link=0');"),
    'manifest 请求必须先在 linkAvailable 未就绪时 defer（避免启动早期失败耗尽重试 / 延后确认）');
  need('SCHEDULE', refreshFn.includes('this.compatibleManifestRequestPending && this.compatibleManifestRequestData === data &&') &&
    refreshFn.includes("this.prewarmTimingLog('manifest.reuse', 'inflight=1');") &&
    refreshFn.includes('this.compatibleManifestRequestPending = false;'),
    '同一宿主在途 manifest RPC 必须复用且 settle 后清理 pending');
  need('SCHEDULE', ws.includes('this.compatibleManifestRequestPending = false;\n    this.compatibleManifestRequestData = undefined;\n    this.compatibleManifestRequestHost = \'\';'),
    'resetCompatibleClientPlugins 必须清空在途 manifest 请求状态');
  need('SCHEDULE', ws.includes("this.prewarmTimingLog('linkReady', 'manifest=0');\n          this.refreshCompatibleClientPlugins();"),
    'link-ready 回调必须补查尚未确认的真实清单');
  need('SCHEDULE', readyFn.includes("this.prewarmTimingLog('hostReady'") &&
    readyFn.includes('this.scheduleSettingsOverlayPrewarm();'),
    'ready 翻真（onPluginShellHostReadyChanged）必须保留预热排程');
  need('SCHEDULE', ws.includes("this.prewarmTimingLog('prewarm.opportunity', 'reason=onboarding-closed');\n      this.scheduleSettingsOverlayPrewarm();") &&
    ws.includes("this.prewarmTimingLog('prewarm.opportunity', 'reason=external-dir-closed');\n      this.scheduleSettingsOverlayPrewarm();") &&
    ws.includes("this.prewarmTimingLog('prewarm.opportunity', 'reason=plugin-shell-closed');\n    this.scheduleSettingsOverlayPrewarm();"),
    '更高模态关闭后（账号引导 / 外部目录 / 插件壳）必须补排预热，避免 timer 被资格拒绝后漏排');
  need('SCHEDULE', ws.includes("this.prewarmTimingLog('workspaceReady'") &&
    ws.includes("this.prewarmTimingLog('manifest.start'") &&
    ws.includes('this.acceptSurfaceManifest(manifest, generation, host);'),
    'workspaceReady / manifest.start / manifest 接受路径缺失');

  // ── ISOLATION：R39-2 透明态触摸 / 焦点隔离不回退 ───────────────────────────────────────
  need('ISOLATION', overlay.includes('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)') &&
    overlay.includes('.focusable(this.overlayVisible())') &&
    !/HitTestMode\.None/.test(overlayCode) && !/\.enabled\s*\(/.test(overlayCode),
    'overlay 透明态必须保留 BLOCK_DESCENDANTS / focusable(visible)，不得回退 HitTestMode.None / enabled(false)');
  need('ISOLATION', pane.includes('.hitTestBehavior(this.overlayDormant ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)') &&
    pane.includes('.focusable(!this.overlayDormant)') &&
    !/\.hitTestBehavior\(this\.overlayDormant \? HitTestMode\.None/.test(paneCode),
    'SettingsPane 根必须保留 dormant 时 BLOCK_DESCENDANTS + focusable(false)');
  need('ISOLATION', releaseFn.includes('this.clearSettingsOverlayPrewarmTimer();') &&
    releaseFn.includes('this.prewarmTimingLog(\'overlay.release\''),
    'releaseSettingsOverlay 必须保留清 table timer 与 release 时序 marker');
  need('ISOLATION', pane.includes("this.pluginPrewarmTimer = setTimeout((): void => {\n      this.pluginPrewarmTimer = -1;\n      if (!this.pluginCompatible) { return; }") &&
    pane.includes('if (!this.pluginCompatibleConfirmed) { return; }'),
    'SettingsPane C 预热回调必须保留零第三方 + confirmed 双重门禁');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧 confirmed 后仍重复完整 1.2s idle 延迟',
      expect: /\[TIMING\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    const delayMs: number = this.compatibleClientPluginsConfirmed ?\n      SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS : SETTINGS_OVERLAY_PREWARM_DELAY_MS;",
        "    const delayMs: number = SETTINGS_OVERLAY_PREWARM_DELAY_MS;") }),
    },
    {
      name: '旧无日志：workspace 时序日志 helper 被移除',
      expect: /\[OBSERVABILITY\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "hilog.info(0x0D5A, 'DshSettingsPrewarm', 'R40-1 t=%{public}d event=%{public}s %{public}s', elapsedMs, event, detail);",
        'void elapsedMs; void event; void detail;') }),
    },
    {
      name: '旧无日志：SettingsPane C 预热回调不记 c.warm.mount',
      expect: /\[OBSERVABILITY\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        "this.prewarmTimingLog('c.warm.mount', 'rows=' + this.pluginSectionRows().length +\n        ' shared=' + (this.pluginSectionRows().length === 0 ? 1 : 0));",
        'void 0;') }),
    },
    {
      name: '旧漏排程：更高模态（账号引导）关闭后不补排预热',
      expect: /\[SCHEDULE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    if (previous && !view.visible) {\n      // R40-1：更高模态（账号引导）关闭后补排空闲预热，避免 timer 被资格拒绝后漏排。\n      this.prewarmTimingLog('prewarm.opportunity', 'reason=onboarding-closed');\n      this.scheduleSettingsOverlayPrewarm();\n    }\n",
        '') }),
    },
    {
      name: '旧漏排程：链路未就绪仍提前打 manifest RPC（耗尽重试 / 延后确认）',
      expect: /\[SCHEDULE\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        "    if (!data.linkAvailable()) {\n      this.prewarmTimingLog('manifest.defer', 'link=0');\n      return;\n    }\n",
        '') }),
    },
    {
      name: '旧 unconfirmed 预热：去掉 confirmed 硬门禁',
      expect: /\[CONFIRMED\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '    if (!this.compatibleClientPluginsConfirmed) { return false; }\n',
        '') }),
    },
    {
      name: '旧隔离回退：overlay 透明态退回 HitTestMode.None',
      expect: /\[ISOLATION\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)',
        '.hitTestBehavior(HitTestMode.None)') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      const base = { overlay: data.overlay, workspace: data.workspace, pool: data.pool, pane: data.pane };
      mutated = { ...base, ...arm.mutate(base) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = mutated.overlay !== data.overlay || mutated.workspace !== data.workspace ||
      mutated.pool !== data.pool || mutated.pane !== data.pane;
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  const fails = judge(data);
  if (process.argv.includes('--self-test')) {
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`BASELINE FAIL prewarm-timing-r40：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL prewarm-timing-r40：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R40-1 预热时序可观测 + confirmed 后尽早预热（bounded hilog marker / 短延迟排程 / link-ready 补查 / 在途复用 / confirmed 硬门禁 / 隔离不回退）');
  }
}