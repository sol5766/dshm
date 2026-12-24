#!/usr/bin/env node
/**
 * R31-1 门禁：在 R29 基线上拆分重做的 Workspace 安全项（不涉及任何隐藏 overlay / 预热）。
 *
 * 受检契约：
 *   #3 CACHE   刷新轮 12s 超时 / 不完整不得把 surfaceCacheValidated 置成永久已验证：
 *              撤销收口赋值 + 同 rev 有限补轮（SURFACE_ROUND_RETRY_MAX=2）→ 耗尽才降级；
 *              设置打开期间不消耗预算，关闭后 resumeSurfaceRefreshIfNeeded 重开；保留缓存命中零探针。
 *   K24-02     根槽接管后原生侧栏仅 opacity/hitTest 不够：条件 focusable / tabIndex(-1) / no-hide-descendants，
 *              且不得用 enabled(false) 冻结（根槽未就绪恢复可交互）。
 *   K24-04/F5  外部目录 / 账号引导模态期间顶层兄弟槽层与壳层一并隔离；模态自身留在隔离容器之外，
 *              保留 R23-17 焦点陷阱 / 加载期不可聚焦 / Escape / 还焦。
 *   #7         兜底放行 A 后晚到的 presence(true) 不再撤销已启动 A（保留 fallback 状态到会话结束）。
 *   #8         closeBindSheet 拒绝后面板仍在：重开共享探针窗口（beginSettingsSharedProbeWindow）。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧行为变异臂必须判红。不登记 gates.yml。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
const EXTERNAL = 'entry/src/main/ets/desktop/DesktopExternalDirectory.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  return { workspace: read(WORKSPACE), external: read(EXTERNAL) };
}

function slice(text, start, end, label) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = text.indexOf(end, a + start.length);
  if (b < 0) return '';
  return text.slice(a, b + end.length);
}

export function judge(data) {
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const ext = String(data?.external ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── #3 CACHE：超时 / 不完整不永久抑制 + 有限补轮 + 命中零探针 ─────────────────
  need('CACHE', ws.includes('const SURFACE_ROUND_RETRY_DELAY_MS: number = 1500;') &&
    ws.includes('const SURFACE_ROUND_RETRY_MAX: number = 2;'),
    '缺超时补轮延迟 / 最大次数常量（旧超时永久抑制）');
  need('CACHE', ws.includes('private surfaceRoundRetryTimer: number = -1;') &&
    ws.includes('private surfaceRoundRetryCount: number = 0;'),
    '缺补轮定时器 / 次数状态字段');
  const cancelRound = slice(ws, 'private cancelSurfaceRound(): void {', '\n  }', 'cancelSurfaceRound');
  need('CACHE', cancelRound.includes('this.cancelSurfaceRoundRetry();') &&
    slice(ws, 'private cancelSurfaceRoundRetry(): void {', '\n  }', 'cancelSurfaceRoundRetry')
      .includes('clearTimeout(this.surfaceRoundRetryTimer);'),
    '取消刷新轮时未清理补轮定时器');
  const finalizeFn = slice(ws, 'private finalizeSurfaceRound(timedOut: boolean): void {', '\n  }', 'finalizeSurfaceRound');
  const timeoutMarker = "    this.surfaceCacheValidated = true;\n    this.logSurfaceState(timedOut ? 'round-timeout' : 'round-partial');";
  need('CACHE', finalizeFn.includes(timeoutMarker),
    '刷新轮收口锚点缺失（保留 R29 门禁锚点）');
  const timeoutTail = finalizeFn.includes(timeoutMarker) ? finalizeFn.slice(finalizeFn.indexOf(timeoutMarker) + timeoutMarker.length) : '';
  need('CACHE', timeoutTail.includes('this.surfaceCacheValidated = false;') &&
    timeoutTail.includes('this.scheduleSurfaceRoundRetry();'),
    '超时 / 不完整仍把 validated 置为永久已验证（旧超时永久抑制 P）');
  const completeBranch = finalizeFn.includes("this.logSurfaceState('round-complete');") ?
    finalizeFn.slice(0, finalizeFn.indexOf("this.logSurfaceState('round-complete');")) : '';
  need('CACHE', completeBranch.includes('this.surfaceRoundRetryCount = 0;'),
    '刷新轮完成后未复位补轮次数');
  const retryFn = slice(ws, 'private scheduleSurfaceRoundRetry(): void {', '\n  }', 'scheduleSurfaceRoundRetry');
  need('CACHE', retryFn.includes('if (this.settingsOpen || this.settingsClosing) { return; }') &&
    retryFn.includes('if (this.surfaceRoundRetryCount >= SURFACE_ROUND_RETRY_MAX) {') &&
    retryFn.includes('this.surfaceCacheValidated = true;') &&
    retryFn.includes("this.logSurfaceState('round-degraded');") &&
    retryFn.includes('this.surfaceRoundRetryTimer = setTimeout((): void => {') &&
    retryFn.includes('}, SURFACE_ROUND_RETRY_DELAY_MS);') &&
    retryFn.includes('if (this.surfaceRoundId > 0 || this.surfaceCacheValidated) { return; }') &&
    retryFn.includes('if (!this.pageActive || !this.pageVisible) { return; }') &&
    retryFn.includes('this.startSurfaceRound();'),
    '补轮缺失有限次数 / 设置打开不消耗 / 降级收口 / 可见性守卫');
  const resumeFn = slice(ws, 'private resumeSurfaceRefreshIfNeeded(): void {', '\n  }', 'resumeSurfaceRefreshIfNeeded');
  need('CACHE', resumeFn.includes('if (this.surfaceRoundId > 0 || this.surfaceCacheValidated) { return; }') &&
    resumeFn.includes('this.cancelSurfaceRoundRetry();') && resumeFn.includes('this.startSurfaceRound();') &&
    ws.includes('this.resumeSurfaceRefreshIfNeeded();\n    this.earlyGeneralPage = undefined;'),
    '关设置后未重开补轮 / 未清理挂起的补轮定时器');
  const acceptFn = slice(ws, 'private acceptSurfaceManifest(manifest: DesktopSurfaceManifest, generation: number, host: string): void {',
    '\n  }', 'acceptSurfaceManifest');
  const hitBranch = slice(acceptFn, 'if (cached !== undefined && cached.domainRows !== null &&',
    'if (cached !== undefined || hostKey.length === 0)', 'cache hit');
  need('CACHE', hitBranch.includes('this.applySurfaceCacheRecord(cached);') &&
    hitBranch.includes('this.surfaceCacheValidated = true;') &&
    hitBranch.includes("this.logSurfaceState('cache-hit');") &&
    hitBranch.includes('return;') && !hitBranch.includes('startSurfaceRound'),
    '缓存命中零探针回归（命中仍开刷新轮 / 未置 validated）');
  const zeroBranch = slice(acceptFn, 'if (!manifest.hasThirdPartyClient) {', 'return;\n    }', 'manifest zero');
  need('CACHE', zeroBranch.includes('this.acceptCompatibleClientPlugins(false);') &&
    zeroBranch.includes('this.surfaceCacheValidated = true;') && !zeroBranch.includes('startSurfaceRound'),
    '零第三方硬门禁 / 清缓存路径回归');
  const suppressed = slice(ws, 'private surfaceProbeSuppressed(): boolean {', '\n  }', 'surfaceProbeSuppressed');
  need('CACHE', suppressed.includes('return this.surfaceManifestKnown && this.surfaceCacheValidated;'),
    '稳态抑制判据被改动');
  need('CACHE', acceptFn.includes('this.cancelSurfaceRoundRetry();') && acceptFn.includes('this.surfaceRoundRetryCount = 0;') &&
    slice(ws, 'private resetSurfaceCacheState(): void {', '\n  }', 'resetSurfaceCacheState').includes('this.surfaceRoundRetryCount = 0;') &&
    slice(ws, 'private invalidateSurfaceCacheForPluginChange(): void {', '\n  }', 'invalidateSurface')
      .includes('this.surfaceRoundRetryCount = 0;') &&
    slice(ws, 'private acceptLegacySurfaceFallback(): void {', '\n  }', 'acceptLegacySurfaceFallback')
      .includes('this.surfaceRoundRetryCount = 0;'),
    '清单刷新 / 换宿主 / 插件变化 / 回退旧宿主未重置补轮预算');

  // ── K24-02：原生侧栏根槽接管后的焦点 / Tab / 读屏隔离 ─────────────────────────
  const sidebarStart = ws.indexOf('private Sidebar() {');
  const sidebarBody = sidebarStart < 0 ? '' : ws.slice(sidebarStart, ws.indexOf('\n  @Builder', sidebarStart + 20) < 0 ?
    ws.length : ws.indexOf('\n  @Builder', sidebarStart + 20));
  need('SIDEBAR', sidebarBody.includes('.opacity(this.sidebarRootSlotReady ? 0 : 1)') &&
    sidebarBody.includes('.hitTestBehavior(this.sidebarRootSlotReady ? HitTestMode.None : HitTestMode.Default)'),
    '原生侧栏根槽隐藏锚点回归');
  need('SIDEBAR', sidebarBody.includes('.focusable(!this.sidebarRootSlotReady)') &&
    sidebarBody.includes('.tabIndex(this.sidebarRootSlotReady ? -1 : 0)') &&
    sidebarBody.includes(".accessibilityLevel(this.sidebarRootSlotReady ? 'no-hide-descendants' : 'auto')"),
    '原生侧栏根槽接管后未隔离 focusable/tabIndex/读屏（旧 K24-02 仅 opacity+hitTest）');
  need('SIDEBAR', !sidebarBody.includes('.enabled(!this.sidebarRootSlotReady)') &&
    !sidebarBody.includes('.enabled(this.sidebarRootSlotReady'),
    '不得用 enabled(false) 冻结原生侧栏（会冻结其中真实 ArkWeb）');
  need('SIDEBAR', sidebarBody.includes('if (this.sidebarRootSlotReady !== ready) { this.sidebarRootSlotReady = ready; }'),
    '根槽就绪回写锚点丢失（ready=false 时应恢复原生侧栏可交互）');

  // ── K24-04/F5：外部目录 / 账号引导模态期间顶层兄弟槽层与壳层隔离 ────────────────
  const buildStart = ws.indexOf('  build() {\n    // The ability color mode drives the workspace');
  const buildEnd = buildStart < 0 ? -1 : ws.indexOf("\n    }.width('100%').height('100%')", buildStart);
  const build = buildStart >= 0 && buildEnd > buildStart ? ws.slice(buildStart, buildEnd) : '';
  need('MODAL', build.length > 0, 'DesktopWorkspace build() 根 Stack 无法切片');
  const workbenchCall = build.indexOf('this.WorkbenchContent()');
  const wrapperWindow = workbenchCall < 0 ? '' : build.slice(Math.max(0, workbenchCall - 240), workbenchCall + 300);
  need('MODAL', wrapperWindow.includes('Stack() {') &&
    wrapperWindow.includes('.enabled(!this.externalDirectoryOpen())') &&
    wrapperWindow.includes(".accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')"),
    'R23-17 底层工作台隔离链回退');
  const isoClose = "      }.width('100%').height('100%')\n" +
    "        .enabled(!(this.externalDirectoryOpen() || this.accountOnboarding.visible || this.securityVisit > 0))\n" +
    "        .accessibilityLevel(this.externalDirectoryOpen() || this.accountOnboarding.visible || this.securityVisit > 0 ?\n" +
    "          'no-hide-descendants' : 'auto')";
  const isoEnd = build.indexOf(isoClose);
  need('MODAL', isoEnd >= 0,
    '缺顶层模态隔离容器（旧 K24-04：仅隔离 WorkbenchContent，顶层兄弟槽层 / 壳层未隔离）');
  const beforeWorkbench = workbenchCall > 0 ? build.slice(0, workbenchCall) : '';
  const stackOpenCount = (beforeWorkbench.match(/Stack\(\) \{/g) || []).length;
  need('MODAL', stackOpenCount >= 3,
    '顶层隔离容器未包住 WorkbenchContent 之前的槽层 / 壳层（旧 build 结构）');
  if (isoEnd >= 0) {
    const insideAnchors = [
      'this.ShellSlotRegistryProbe()',
      'this.ShellSlotProjectionLayer()',
      'this.SidebarFooterLayer()',
      'this.SidebarRowProjectionLayer()',
      'this.PluginCatalogBootstrap()',
      'this.PluginShellOverlay(',
      'DesktopRemoteFeedbackToast({',
      'DesktopTerminalCleanupOverlay({',
      'Image(this.themeFadePixel)',
    ];
    for (const anchor of insideAnchors) {
      const idx = build.indexOf(anchor);
      need('MODAL', idx >= 0 && idx < isoEnd,
        `顶层兄弟 / 壳层未置于模态隔离容器内：${anchor}`);
    }
    const onboardingIdx = build.indexOf('DesktopAccountOnboardingLayer({');
    const externalIdx = build.indexOf('DesktopExternalDirectory({');
    need('MODAL', onboardingIdx > isoEnd,
      '账号引导模态被错误包进隔离容器（模态自身必须保持可聚焦 / 可读屏）');
    need('MODAL', externalIdx > isoEnd,
      '外部目录模态被错误包进隔离容器（R23-17 焦点陷阱 / Escape 失效）');
    const externalMountAnchor = '      } else if (this.externalDirectoryOpen()) {\n' +
      '        ForEach([this.externalDirectoryVisit], (visit: number) => {\n' +
      '          DesktopExternalDirectory({ origin: this.externalDirectoryHost, visit: visit,';
    const externalMountEnd = '\n        }, (visit: number): string => visit.toString())';
    const externalMountStart = build.indexOf(externalMountAnchor);
    const externalMountTail = externalMountStart < 0 ? -1 :
      build.indexOf(externalMountEnd, externalMountStart + externalMountAnchor.length);
    const externalMount = externalMountStart < 0 || externalMountTail < 0 ? '' :
      build.slice(externalMountStart, externalMountTail + externalMountEnd.length);
    need('MODAL', build.includes('if (this.accountOnboarding.visible) {\n        DesktopAccountOnboardingLayer({') &&
      externalMount.length > 0 &&
      externalMount.includes('DesktopExternalDirectory({ origin: this.externalDirectoryHost, visit: visit,') &&
      externalMount.includes('current: (currentVisit: number): boolean => this.externalDirectoryCurrent(currentVisit),') &&
      externalMount.includes('if (closedVisit === this.externalDirectoryVisit) { this.closeExternalDirectory(); }') &&
      !externalMount.includes('visit: this.externalDirectoryVisit,') &&
      externalMount.endsWith(', (visit: number): string => visit.toString())'),
      '模态挂载条件 / 缩进锚点回退（else if(this.externalDirectoryOpen()) 内须以 ForEach([this.externalDirectoryVisit], ...) 与 visit.toString() 键按访问序精确标识新实例）');
  }
  need('MODAL', ws.includes('if (this.externalDirectoryVisit > 0) {\n        if (event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE) {') &&
    ws.includes('this.closeExternalDirectory();'),
    '外部目录模态 Escape 关闭链回退');
  need('MODAL', ext.includes('private externalDirectoryTabKey(event: KeyEvent): boolean {') &&
    ext.includes("this.getUIContext().getFocusController().requestFocus(ids[next]);") &&
    ext.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    ext.includes('.focusable(this.ready)') &&
    ext.includes("this.ready ? [EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID] :\n      [EXTERNAL_DIRECTORY_CLOSE_ID];"),
    'DesktopExternalDirectory 焦点陷阱 / 加载期不可聚焦 / DIALOG 角色回归');

  // ── #7 晚到 presence 不撤销已启动 A ─────────────────────────────────────────
  const presenceFn = slice(ws, 'private acceptSettingsSharedProbePresence(hostUrl: string, active: boolean): void {',
    '\n  }', 'acceptSettingsSharedProbePresence');
  need('PRESENCE', presenceFn.includes('const catalogFallbackReleased: boolean = this.settingsSharedProbeFallback;') &&
    presenceFn.includes('if (active) {\n      this.settingsSharedProbePresent = true;\n      this.settingsSharedProbeFallback = false;'),
    '保留 R27-1 presence 锚点 / 未记录兜底放行前态');
  const releaseBlock = slice(presenceFn, 'if (catalogFallbackReleased) {', '}', 'late presence guard');
  need('PRESENCE', releaseBlock.length > 0 &&
    releaseBlock.includes('this.settingsSharedProbeFallback = true;') && releaseBlock.includes('return;') &&
    presenceFn.indexOf('if (catalogFallbackReleased) {') < presenceFn.indexOf('this.clearSettingsSharedProbeFallbackTimer();'),
    '旧 #7：fallback 放行 A 后晚到 presence(true) 无条件撤销 fallback（A 加载中被销毁 / 反复重建）');
  need('PRESENCE', ws.includes('private settingsSharedCatalogCovered(): boolean {') &&
    ws.includes('if (this.settingsSharedProbeFallback) { return false; }'),
    'A 覆盖判据回退');

  // ── #8 closeBindSheet 拒绝后重开共享探针窗口 ─────────────────────────────────
  const dismissFn = slice(ws, 'private dismissSettingsSurface(content: ComponentContent<DesktopSettingsSurfaceParams>): void {',
    '\n  }', 'dismissSettingsSurface');
  const catchIdx = dismissFn.indexOf('.catch((): void => {');
  const reopenIdx = dismissFn.indexOf('if (this.settingsOpen && !this.settingsClosing) {');
  need('PRESENCE', catchIdx >= 0 && reopenIdx > catchIdx &&
    dismissFn.slice(reopenIdx).startsWith('if (this.settingsOpen && !this.settingsClosing) {\n          this.beginSettingsSharedProbeWindow();'),
    '旧 #8：closeBindSheet 拒绝后未重开共享探针窗口（面板仍开但兜底已清）');
  need('PRESENCE', dismissFn.slice(catchIdx, reopenIdx).includes('this.settingsSurfacePool.cancelParking();') &&
    dismissFn.slice(catchIdx, reopenIdx).includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));'),
    '拒绝后撤销停放 / 清停放信号锚点回退');
  const closeFn = slice(ws, 'private closeSettings(byUser: boolean = false): void {', '\n  }', 'closeSettings');
  need('PRESENCE', closeFn.includes('this.settingsClosingByUser = byUser;\n    // R27-1：关闭设置即取消共享设置面缺席兜底 / 掉落接管窗口（重开重新计时）。\n    this.endSettingsSharedProbeWindow();'),
    'closeSettings 既有清理锚点回退');

  return fails;
}

function replaceOnce(text, search, replacement) {
  if (!text.includes(search)) return text;
  return text.replace(search, replacement);
}

function selfTest(data) {
  const arms = [
    {
      name: '旧超时永久抑制：收口仍置 validated=true 且不排补轮',
      expect: /\[CACHE\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        '    this.surfaceCacheValidated = false;\n    this.scheduleSurfaceRoundRetry();\n', '') }),
    },
    {
      name: '旧超时无上限：补轮不设 SURFACE_ROUND_RETRY_MAX 降级',
      expect: /\[CACHE\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        'if (this.surfaceRoundRetryCount >= SURFACE_ROUND_RETRY_MAX) {', 'if (false) {') }),
    },
    {
      name: '缓存命中又开刷新轮（R29 零探针回归）',
      expect: /\[CACHE\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        "this.logSurfaceState('cache-hit');\n      return;",
        "this.logSurfaceState('cache-hit');\n      this.startSurfaceRound();\n      return;") }),
    },
    {
      name: '关设置后不重开补轮',
      expect: /\[CACHE\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        '    this.cancelSurfaceRoundRetry();\n    this.startSurfaceRound();\n  }\n\n  private onHostChanged',
        '    this.startSurfaceRound();\n  }\n\n  private onHostChanged') }),
    },
    {
      name: '旧 K24-02：侧栏仅 opacity+hitTest（去掉 focusable/tabIndex/a11y）',
      expect: /\[SIDEBAR\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        "          .focusable(!this.sidebarRootSlotReady)\n          .tabIndex(this.sidebarRootSlotReady ? -1 : 0)\n          .accessibilityLevel(this.sidebarRootSlotReady ? 'no-hide-descendants' : 'auto')\n",
        '') }),
    },
    {
      name: 'K24-02 用 enabled(false) 冻结原生侧栏',
      expect: /\[SIDEBAR\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        '.focusable(!this.sidebarRootSlotReady)', '.enabled(!this.sidebarRootSlotReady)') }),
    },
    {
      name: '旧 K24-04：去掉顶层模态隔离容器修饰符（仅 WorkbenchContent 隔离）',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        "      }.width('100%').height('100%')\n" +
        "        .enabled(!(this.externalDirectoryOpen() || this.accountOnboarding.visible || this.securityVisit > 0))\n" +
        "        .accessibilityLevel(this.externalDirectoryOpen() || this.accountOnboarding.visible || this.securityVisit > 0 ?\n" +
        "          'no-hide-descendants' : 'auto')\n",
        "      }.width('100%').height('100%')\n") }),
    },
    {
      name: '旧 K24-04：底层 WorkbenchContent 隔离链回退',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        '.enabled(!this.externalDirectoryOpen())', '.enabled(true)') }),
    },
    {
      name: '旧外部目录模态直接挂载（无 ForEach 键控新实例身份）',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        '      } else if (this.externalDirectoryOpen()) {\n' +
        '        ForEach([this.externalDirectoryVisit], (visit: number) => {\n' +
        '          DesktopExternalDirectory({ origin: this.externalDirectoryHost, visit: visit,',
        '      } else if (this.externalDirectoryOpen()) {\n' +
        '        DesktopExternalDirectory({ origin: this.externalDirectoryHost, visit: this.externalDirectoryVisit,') }),
    },
    {
      name: '旧 #7：晚到 presence(true) 清掉 fallback 撤销 A',
      expect: /\[PRESENCE\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        "      if (catalogFallbackReleased) {\n        this.settingsSharedProbeFallback = true;\n        return;\n      }\n", '') }),
    },
    {
      name: '旧 #8：closeBindSheet 拒绝后不重开共享探针窗口',
      expect: /\[PRESENCE\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        "        if (this.settingsOpen && !this.settingsClosing) {\n          this.beginSettingsSharedProbeWindow();\n        }\n", '') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    const mutated = arm.mutate(data);
    const changed = mutated.workspace !== data.workspace || mutated.external !== data.external;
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
  if (process.argv.includes('--self-test')) {
    const base = judge(data);
    if (base.length > 0) {
      for (const fail of base) console.error('FAIL ' + fail);
      console.error(`BASELINE FAIL workspace-safe-fixes-r31：${base.length} 处`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL workspace-safe-fixes-r31：${fails.length} 处`);
      process.exitCode = 1;
    } else {
      console.log('PASS R31-1 Workspace 安全项（超时有限补轮 / K24-02 侧栏焦点隔离 / K24-04 顶层模态隔离 / 晚到 presence / closeBindSheet 拒绝窗口）');
    }
  }
}