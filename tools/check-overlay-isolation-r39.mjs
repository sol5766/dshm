#!/usr/bin/env node
/**
 * R39-2 门禁：R38 透明预热 / 停放 overlay 的触摸与键盘焦点隔离 + 释放 / 兜底缺口修复。
 *
 * 覆盖 P1：
 *  1) 透明态触摸隔离：overlay 根 / 面板 / 遮罩全部动态 `HitTestMode.BLOCK_DESCENDANTS`
 *     （API 20+：自身与全部后代不参与触摸测试、不影响底层兄弟），不再允许旧 `HitTestMode.None`
 *     （ArkUI None 不阻止子节点命中）；不允许 enabled(false) / Visibility 隐藏；
 *     可见 open/closing 恢复 Default / onClick 关闭 / DIALOG Escape。
 *  2) 透明态键盘焦点 / Tab 隔离：overlay 根（内置 Stack）动态 focusable(false)
 *     + SettingsPane 根 Column 按透明休眠信号 focusable(false) / BLOCK_DESCENDANTS；
 *     ArkUI FocusHub.IsFocusableWholePath 校验全部祖先 IsFocusableNode（SDK 150002 祖先不可获焦），
 *     后代不进 Tab 走焦链、不可被 requestFocus、Enter 不会触发隐藏按钮；隐藏转停放时 clearFocus；
 *     可见态 R37 焦点 / 3 次重试 / Escape / DIALOG / a11y 锚点保留。
 * 覆盖 P2：
 *  - bindSheet 回退前 releaseSettingsOverlay('replaced')（避免双设置树 / 双 C）；
 *  - 域槽位 active 接入 domainSlotActive()（含停放 / overlay 透明休眠）停 800ms / 4s / 1s 轮询；
 *  - overlay 挂载顺序在隔离容器外、账号引导 / 外部目录更高模态之前（不盖过更高模态），资格同步排除；
 *  - 停放 45s 超时释放后重新排队空闲预热；
 *  - legacy RPC 失败 fail-open（next=true, confirmed=false）只放行功能 UI，不得预热隐藏 C：
 *    预热资格 / SettingsPane 预热均以真实清单确认（compatibleClientPluginsConfirmed）为硬门禁。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  overlay: 'entry/src/main/ets/desktop/DesktopSettingsOverlay.ets',
  pool: 'entry/src/main/ets/desktop/DesktopSettingsSurfacePool.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
};

function load() {
  const d = {};
  for (const [k, rel] of Object.entries(FILES)) {
    d[k] = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  }
  return d;
}

function replaceOnce(src, needle, replacement) {
  const i = src.indexOf(needle);
  if (i < 0) { throw new Error('replaceOnce 未命中: ' + needle.slice(0, 80)); }
  return src.slice(0, i) + replacement + src.slice(i + needle.length);
}

function after(src, marker, len = 2400) {
  const i = src.indexOf(marker);
  if (i < 0) { return ''; }
  return src.slice(i, i + len);
}

function methodSlice(src, head) {
  const i = src.indexOf(head);
  if (i < 0) { return ''; }
  const end = src.indexOf('\n  }\n', i);
  if (end < 0) { return src.slice(i, i + 4000); }
  return src.slice(i, end + 4);
}

function switchLiteral(pool, name) {
  const m = new RegExp(`export const ${name}: boolean = (true|false);`).exec(pool);
  return m ? m[1] === 'true' : null;
}

export function setOverlaySwitches(pool, value) {
  let out = pool;
  for (const name of ['DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED', 'DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED']) {
    const re = new RegExp(`(export const ${name}: boolean = )(true|false);`);
    if (!re.test(out)) throw new Error('switch anchor missing: ' + name);
    out = out.replace(re, `$1${value};`);
  }
  return out;
}

export function judge(d, options = {}) {
  const fails = [];
  const need = (tag, ok, msg) => { if (!ok) { fails.push(`[${tag}] ${msg}`); } };
  const { overlay, pool, workspace: ws, pane } = d;

  const overlayBuild = after(overlay, '  build() {', 9000);
  const overlayCode = overlay.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*\n/g, '\n');

  // ── R43 默认 false = bindSheet；overlay/R39 隔离代码保留在开关后，显式启用时约束不变 ──
  const requireDefaultDisabled = options.requireDefaultDisabled !== false;
  const visibleSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED');
  const prewarmSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED');
  need('SWITCH', visibleSwitch !== null && prewarmSwitch !== null &&
    (!requireDefaultDisabled || (visibleSwitch === false && prewarmSwitch === false)),
    'R43 默认两开关必须为 false（默认回退 bindSheet + R28 暖池，沉浸感优先；overlay 隔离代码保留在开关后，显式 true 时约束不变）');

  // ── P1-1 触摸隔离 ──────────────────────────────────────────────
  const blockExpr = '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)';
  const blockCount = (overlayBuild.split(blockExpr).length - 1);
  need('TOUCH', blockCount >= 3 &&
    !overlayBuild.includes('HitTestMode.None') &&
    !/\.hitTestBehavior\s*\(\s*HitTestMode\.None\s*\)/.test(overlayBuild),
    '透明态根 / 面板 / 遮罩必须全部动态 BLOCK_DESCENDANTS（阻断全部后代命中且不阻塞底层兄弟），不得残留旧 HitTestMode.None 穿透');
  need('TOUCH', !/\.enabled\s*\(\s*false\s*\)/.test(overlayCode) &&
    !/\.visibility\s*\(/.test(overlayCode) &&
    !/Visibility\.(None|Hidden)/.test(overlayCode),
    '不得用 enabled(false) 冻结 ArkWeb 或用 Visibility.None/Hidden 隐藏根');
  need('TOUCH', overlayBuild.includes('.opacity(this.overlayVisible() ? 1 : 0)') &&
    overlayBuild.includes('.onClick((): void => {\n            this.onBackdropClose();\n          })') &&
    overlayBuild.includes('desktopDialogEscapeClose(event, (): void => {\n            this.onBackdropClose();\n          });') &&
    overlayBuild.includes(".accessibilityRole(AccessibilityRoleType.DIALOG)") &&
    overlayBuild.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')"),
    '可见 open/closing 必须恢复 R37 遮罩关闭 / 面板交互 / DIALOG Escape / 读屏');

  // ── P1-2 键盘焦点 / Tab 隔离 ───────────────────────────────────
  need('FOCUS', overlayBuild.includes('.focusable(this.overlayVisible())') &&
    overlayBuild.includes('.tabIndex(this.overlayVisible() ? 0 : -1)'),
    'overlay 根（内置 Stack）必须动态 focusable(false)（祖先不可获焦拦截全部后代 Tab/requestFocus）');
  need('FOCUS', (overlayBuild.split('event.stopPropagation();').length - 1) >= 2,
    '透明态 overlay 根 / 面板 onKeyEvent 必须守卫 stopPropagation（Enter / Tab 不触发隐藏树）');
  need('FOCUS', overlay.includes('private releaseOverlayFocus(): void {') &&
    overlay.includes('this.getUIContext().getFocusController().clearFocus();') &&
    overlay.includes('this.wasPresentedVisible = true;') &&
    overlay.includes('this.wasPresentedVisible = false;') &&
    overlay.includes('this.releaseOverlayFocus();'),
    '可见 → 透明停放时必须 clearFocus 把焦点交还页面根容器');
  need('FOCUS', overlay.includes('this.focusAttempts >= 3') &&
    overlay.includes('this.getUIContext().getFocusController().requestFocus(primaryKey);') &&
    overlay.includes("this.getUIContext().getFocusController().requestFocus('desktopSettingsClose');") &&
    overlay.includes('private clearFocusTimer(): void {'),
    '可见态 R37 焦点入口 / 3 次重试 / 定时器清理必须保留');
  need('FOCUS', pane.includes('@StorageProp(\'dshSettingsOverlayDormant\') @Watch(\'onOverlayDormantChanged\')') &&
    pane.includes('private overlayDormantNow(): boolean {') &&
    pane.includes('settingsOverlayDormantForOwner(this.overlayDormantSignal, owner)') &&
    pane.includes('AppStorage.get<string>(SETTINGS_OVERLAY_DORMANT_KEY)'),
    'SettingsPane 必须订阅 overlay 透明休眠信号（含 AppStorage 实时兜底读）');
  need('FOCUS', pane.includes('.hitTestBehavior(this.overlayDormant ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)\n      .focusable(!this.overlayDormant)'),
    'SettingsPane 根 Column 必须在透明休眠期祖先 focusable(false) + BLOCK_DESCENDANTS（第二道子树隔离，可见态恢复）');
  need('FOCUS', ws.includes('private publishSettingsOverlayDormantState(dormant: boolean): void {') &&
    ws.includes('publishSettingsOverlayDormant(encodeSettingsOverlayDormantSignal(this.settingsPoolOwner(), dormant));') &&
    ws.includes('this.publishSettingsOverlayDormantState(true);') &&
    ws.includes('this.publishSettingsOverlayDormantState(false);'),
    '工作台必须发布 / 收回 overlay 透明休眠信号（预挂 / 停放为 true，可见 / 释放 / 卸载为 false）');
  need('FOCUS', pool.includes("export const SETTINGS_OVERLAY_DORMANT_KEY: string = 'dshSettingsOverlayDormant';") &&
    pool.includes('export function encodeSettingsOverlayDormantSignal(owner: string, dormant: boolean): string {') &&
    pool.includes('export function settingsOverlayDormantForOwner(signal: string, owner: string): boolean {') &&
    pool.includes('export function publishSettingsOverlayDormant(signal: string): void {'),
    'pool 必须提供透明休眠信号编解码 / 发布 / 归属判定导出');

  // ── P2-1 bindSheet 回退前释放残留 overlay ──────────────────────
  const openSettings = methodSlice(ws, 'private async openSettings(section: string = \'\'): Promise<void> {');
  const tryIdx = openSettings.indexOf('if (this.tryOpenVisibleSettingsOverlay()) { return; }');
  const relIdx = openSettings.indexOf("this.releaseSettingsOverlay('replaced');");
  const setOpenIdx = openSettings.indexOf('this.settingsOpen = true;');
  need('FALLBACK', tryIdx >= 0 && relIdx > tryIdx && setOpenIdx > relIdx,
    'openSettings 的 bindSheet 回退前必须先 releaseSettingsOverlay(\'replaced\')，避免双设置树 / 双 C');

  // ── P2-2 域槽位停放期停轮询（接入停放信号）────────────────────
  const parkedFn = methodSlice(pane, 'private onPoolParkedChanged(): void {');
  const parkedBranch = parkedFn.slice(0, parkedFn.indexOf('return;'));
  need('POLL', (pane.split('active: this.domainPanelVisible,').length - 1) >= 7 &&
    !pane.includes('active: this.domainSlotActive(),') &&
    parkedBranch.includes('if (this.domainPanelVisible) { this.domainPanelVisible = false; }') &&
    parkedFn.includes('if (!this.domainPanelVisible && this.domainPanelEverVisible) { this.domainPanelVisible = true; }'),
    '停放信号必须把域槽活动信号 domainPanelVisible 置 false 停 4s 心跳 / 1s 预检，恢复时还原（active 仍保留字面量接线）');
  need('POLL', overlay.includes('this.wasPresentedVisible = false;\n      this.releaseOverlayFocus();'),
    '隐藏转停放时清理聚焦与暂停标记路径完整');

  // ── P2-3 z-order 不盖过更高模态 + 资格排除 ────────────────────
  const wsBuildIdx = ws.lastIndexOf("    }.width('100%').height('100%')\n    .onKeyEvent");
  const wsBuild = wsBuildIdx > 0 ? ws.slice(Math.max(0, wsBuildIdx - 12000), wsBuildIdx) : ws;
  const isoIdx = wsBuild.indexOf('.enabled(!this.settingsVisibleOverlayModalOpen())');
  const overlayIdx = wsBuild.indexOf('if (this.settingsOverlayMounted) {');
  const onboardIdx = wsBuild.indexOf('DesktopAccountOnboardingLayer({');
  const extIdx = wsBuild.indexOf('DesktopExternalDirectory({');
  need('ZORDER', isoIdx > 0 && overlayIdx > isoIdx && onboardIdx > overlayIdx && extIdx > overlayIdx,
    'overlay 必须挂在隔离容器之外、账号引导 / 外部目录更高模态之前（透明预挂不得盖过更高模态）');
  const eligible = methodSlice(ws, 'private settingsOverlayPrewarmEligible(): boolean {');
  need('ZORDER', eligible.includes('if (this.accountOnboarding.visible || this.externalDirectoryOpen() || this.pluginShellVisible()) { return false; }'),
    '预热资格必须排除账号引导 / 外部目录 / 插件壳浮层等更高模态');

  // ── P2-4 停放超时后空闲重新预热 ────────────────────────────────
  const parkExpiry = methodSlice(ws, 'private scheduleSettingsOverlayParkExpiry(): void {');
  need('REPREWARM', parkExpiry.includes("this.releaseSettingsOverlay('timeout');") &&
    parkExpiry.indexOf('this.scheduleSettingsOverlayPrewarm();') > parkExpiry.indexOf("this.releaseSettingsOverlay('timeout');"),
    '停放 45s 超时释放卸载后必须重新排队空闲预热（资格不满足时自动拒绝）');

  // ── P2-5 legacy fail-open 不预热隐藏 C ─────────────────────────
  need('CONFIRMED', pool.includes("export const PLUGIN_COMPATIBLE_CONFIRMED_KEY: string = 'dshPluginCompatibleConfirmed';"),
    'pool 必须导出真实清单确认信号键');
  need('CONFIRMED', eligible.includes('if (!this.compatibleClientPluginsConfirmed) { return false; }'),
    'overlay 预热资格必须有真实清单确认硬门禁（fail-open 不得预热隐藏 C）');
  const accept = methodSlice(ws, 'private acceptCompatibleClientPlugins(next: boolean): void {');
  const scheduleOverlay = methodSlice(ws, 'private scheduleSettingsOverlayPrewarm(): void {');
  need('CONFIRMED', accept.includes('const confirmed: boolean = this.compatibleAcceptConfirmed && next;') &&
    accept.includes('AppStorage.setOrCreate<boolean>(PLUGIN_COMPATIBLE_CONFIRMED_KEY, confirmed);') &&
    accept.includes('this.compatibleClientPluginsConfirmed = confirmed;') &&
    accept.includes('if (next) { this.scheduleSettingsOverlayPrewarm(); }') &&
    accept.includes("if (next && !confirmed) { this.releaseSettingsOverlay('not-eligible'); }") &&
    scheduleOverlay.includes('if (!this.settingsOverlayPrewarmEligible()) { return; }'),
    'acceptCompatibleClientPlugins 必须区分 UI 放行（next）与真实清单确认（confirmed）：仅 both 才预热，未确认释放隐藏树');
  need('CONFIRMED', ws.includes('this.compatibleAcceptConfirmed = result.ok;\n        this.acceptCompatibleClientPlugins(result.ok ? this.compatibleClientPluginsFrom(result) : true);') &&
    ws.includes('this.compatibleAcceptConfirmed = false;\n        this.acceptCompatibleClientPlugins(true);') &&
    ws.includes('this.acceptCompatibleClientPlugins(false);') &&
    ws.includes('this.acceptCompatibleClientPlugins(true);\n    const hostKey: string = this.surfaceCacheHostKey();'),
    'legacy 成功 = confirmed，失败 / 异常 fail-open = (true, confirmed=false)，manifest 权威 = (false/true, confirmed=true)');
  need('CONFIRMED', ws.includes('AppStorage.setOrCreate<boolean>(PLUGIN_COMPATIBLE_CONFIRMED_KEY, false);') &&
    ws.includes('compatibleClientPlugins: this.compatibleClientPlugins && this.compatibleClientPluginsConfirmed,'),
    'reset 与透明停放闸门同样以真实清单确认为前提');
  const scheduleFn = methodSlice(pane, 'private schedulePluginSurfacePrewarm(): void {');
  need('CONFIRMED', scheduleFn.includes('if (!this.pluginCompatibleConfirmed) { return; }') &&
    scheduleFn.includes('if (!this.pluginCompatibleConfirmed) { return; }'),
    'SettingsPane 空闲预热调度必须校验真实清单确认');
  need('CONFIRMED', after(pane, 'this.pluginPrewarmTimer = setTimeout((): void => {', 500)
      .includes('if (!this.pluginCompatibleConfirmed) { return; }') &&
    after(pane, 'private canPrewarmSharedSettingsSurface(): boolean {', 400)
      .includes('if (!this.pluginCompatibleConfirmed) { return false; }') &&
    pane.includes("@StorageProp('dshPluginCompatibleConfirmed') @Watch('onPluginCompatibleConfirmedChanged')"),
    'SettingsPane 预热定时器 / canPrewarmSharedSettingsSurface / confirmed watcher 必须接入真实清单确认');

  return fails;
}

function runSelfTest(base) {
  const arms = [
    {
      name: '旧触摸穿透：overlay 根 / 面板 / 遮罩退回 HitTestMode.None（透明态吞底层点击 / 子节点仍命中）',
      mutate: (d) => ({ ...d, overlay: d.overlay.split('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)')
        .join('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.None)') }),
    },
    {
      name: '旧子节点可 Tab：overlay 根 focusable 常驻 true（隐藏子树仍进入走焦链）',
      mutate: (d) => ({ ...d, overlay: replaceOnce(d.overlay,
        '.focusable(this.overlayVisible())', '.focusable(true)') }),
    },
    {
      name: '旧子节点可 Tab：SettingsPane 根 focusable 常驻 true（面板子树不退出 Tab）',
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '.focusable(!this.overlayDormant)', '.focusable(true)') }),
    },
    {
      name: '旧 fallback 双 C：bindSheet 回退前不再释放残留透明 overlay',
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        "    // R39-2：bindSheet 回退前先释放残留的透明预热 / 停放 overlay，避免双设置树 / 双 C。\n    this.releaseSettingsOverlay('replaced');\n", '') }),
    },
    {
      name: '旧停放轮询：停放信号不再把域槽 active 置 false（停放期 4s 心跳继续跑）',
      mutate: (d) => ({ ...d, pane: (() => {
        const needle = '      if (this.domainPanelVisible) { this.domainPanelVisible = false; }\n';
        const first = d.pane.indexOf(needle);
        if (first < 0) return d.pane;
        return d.pane.slice(0, first) + d.pane.slice(first + needle.length);
      })() }),
    },
    {
      name: '旧 zero-thirdparty 误预热：预热资格去掉真实清单确认硬门禁',
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        '    // R39-2：预热隐藏 C 必须真实清单确认第三方（legacy fail-open 仅放行功能 UI，不预热）。\n    if (!this.compatibleClientPluginsConfirmed) { return false; }\n', '') }),
    },
    {
      name: '旧 legacy fail-open 预热：RPC 失败也把 confirmed 置真（真实零第三方误起隐藏 C）',
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        '        this.compatibleAcceptConfirmed = false;\n        this.acceptCompatibleClientPlugins(true);',
        '        this.compatibleAcceptConfirmed = true;\n        this.acceptCompatibleClientPlugins(true);') }),
    },
    {
      name: '旧 legacy 成功不确认：result.ok 也给 confirmed=false（真实第三方无法预热）',
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        'this.compatibleAcceptConfirmed = result.ok;', 'this.compatibleAcceptConfirmed = false;') }),
    },
    {
      name: '旧停放超时不再预热：45s 释放卸载后不重新排队空闲预热',
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        "      this.releaseSettingsOverlay('timeout');\n      // R39-2：超时卸载后回到 idle，可再次进入 1.2s 空闲预热（后台 / 零第三方 / 缺失确认时资格自动拒绝）。\n      this.scheduleSettingsOverlayPrewarm();",
        "      this.releaseSettingsOverlay('timeout');") }),
    },
    {
      name: '旧更高模态被盖：账号引导层不再位于 overlay 之后（z-order 越级）',
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace,
        'DesktopAccountOnboardingLayer({', 'RemovedOnboardingLayerCall({') }),
    },
    {
      name: 'R43 旧默认开启：默认开关改回 true（默认路径未回退 bindSheet）',
      expect: /\[SWITCH\]/,
      mutate: (d) => ({ ...d, pool: setOverlaySwitches(d.pool, true) }),
    },
    {
      name: 'R43 显式启用契约：两开关 true 时触摸 / 焦点 / 释放 / 轮询隔离全部保持（基线必须全绿）',
      expectGreen: true,
      options: { requireDefaultDisabled: false },
      mutate: (d) => ({ ...d, pool: setOverlaySwitches(d.pool, true) }),
    },
    {
      name: 'R43 显式启用回归：开关 true 但遮罩 hitTest 改回 HitTestMode.None 仍必须判红',
      expect: /\[TOUCH\]/,
      options: { requireDefaultDisabled: false },
      mutate: (d) => ({
        ...d,
        pool: setOverlaySwitches(d.pool, true),
        overlay: d.overlay.split('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)')
          .join('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.None)'),
      }),
    },
  ];
  let passed = 0;
  for (const arm of arms) {
    let mutated;
    try { mutated = arm.mutate(base); } catch (e) {
      console.log(`  FAIL 自检（变异抛错）：${arm.name} — ${String(e && e.message ? e.message : e)}`);
      continue;
    }
    const fails = judge(mutated, arm.options);
    if (arm.expectGreen) {
      const green = fails.length === 0;
      if (green) {
        passed++;
        console.log(`  PASS 自检：${arm.name}`);
      } else {
        console.log(`  FAIL 自检（显式启用臂判红）：${arm.name} — ${fails[0].slice(0, 80)}`);
      }
      continue;
    }
    const red = fails.length > 0 && (!arm.expect || arm.expect.test(fails[0]) || fails.some((f) => arm.expect.test(f)));
    const detail = fails.length > 0 ? fails[0].slice(0, 60) : '';
    if (red) {
      passed++;
      console.log(`  PASS 自检：${arm.name}`);
    } else {
      console.log(`  FAIL 自检（未判红）：${arm.name}${detail ? ' — ' + detail : ''}`);
    }
  }
  console.log(`自检：${passed}/${arms.length} 条变异臂判红`);
  return passed === arms.length ? 0 : 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  if (process.argv.includes('--self-test')) {
    process.exit(runSelfTest(data));
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const f of fails) { console.log('FAIL ' + f); }
    console.log(`FAIL overlay-isolation-r39：${fails.length} 条`);
    process.exit(1);
  }
  console.log('PASS R39-2 透明预热/停放 overlay 触摸 + 键盘焦点隔离与释放/兜底（R43 默认 false 回退 bindSheet；overlay 隔离代码保留，显式启用时 BLOCK_DESCENDANTS / 祖先 focusable(false) / 休眠信号停域槽轮询 / 回退先释放 / z-order 不盖更高模态 / 超时重预热 / fail-open 不预热隐藏 C）');
}