#!/usr/bin/env node
/**
 * R42-1 门禁：设置页面恢复 R37 overlay 的沉浸光感 / 玻璃氛围（保留可读性与 R38–41 隔离）。
 *
 * 受检矩阵：
 *   MATERIAL      platform ImmersiveMaterialKit 提供共享单源 settingsGlassMaterial(tint)：API<26 /
 *                 isImmersiveMaterialSupported()=false / MaterialState.DISABLE / 异常一律 undefined；
 *                 THICK + materialColor tint + applyShadow:true + interactive:false；platform barrel 导出。
 *   TINT          base/dark 同时新增 desktop_settings_glass_tint（#D9FFFFFF / #D92C2C2E，85% 主题同色，
 *                 不能完全透明或完全封死材质过滤）；overlay 只构造一次 panelMaterial，不在 build 内重建。
 *   MATERIAL-NODE 材质可用分支只挂 systemMaterial（不与 backgroundColor/borderWidth/shadow/backdropBlur 同点，
 *                 遵守 SDK 冲突纪律），保留圆角 / 裁切 / 动画同步 / 装饰层读屏忽略。
 *   FALLBACK      材质缺席分支：backdropBlur(DESKTOP_MENU_BLUR) + 同色半透明 tint + 0.5px 发丝描边 +
 *                 prominent 阴影，绝不无底色透明、也不回退无材质实底。
 *   NO-SOLID      overlay 不再出现 desktop_settings_surface 不透明面板实底，也不裸用 dialogMaterial()。
 *   GLASS         两条玻璃分支并存 + 同一份 buildDesktopSettingsSurface（方案 B 单 C）+ 面板尺寸/圆角/
 *                 裁切/遮罩/点击外部/Escape/DIALOG 锚点保留。
 *   ISOLATION     必须保留 R39-2 透明/停放 BLOCK_DESCENDANTS + 根 focusable(false) + 守卫 stopPropagation /
 *                 clearFocus；R39 模态底层隔离、SettingsPane 休眠双保险；不得回退 HitTestMode.None /
 *                 enabled(false) / Visibility.None。
 *   R38-41        必须保留 R38 动效与停放常量 / R40 confirmed 短延迟与 confirmed 硬门禁 /
 *                 R41 休眠 / 轮询 / STALE-SNAPSHOT / R28 45s 暖池锚点；R43 起两开关默认 false
 *                 （默认回退 bindSheet + R28 暖池，沉浸感优先），overlay / R42 玻璃代码保留在开关后，
 *                 显式置 true 时本矩阵全部约束不变（--self-test 显式启用臂全绿）。
 *
 * 只读源码断言 + `--self-test` 变异臂必须判红（旧实底无材质 / 旧完全透明无底色 / focus·hit 回退 /
 * R38–41 关键锚点回退 / 材质冲突纪律）。不改 gates.yml（由 lead 收口登记）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  overlay: 'entry/src/main/ets/desktop/DesktopSettingsOverlay.ets',
  materialKit: 'platform/src/main/ets/ui/ImmersiveMaterialKit.ets',
  index: 'platform/src/main/ets/Index.ets',
  baseColors: 'entry/src/main/resources/base/element/desktop_settings_colors.json',
  darkColors: 'entry/src/main/resources/dark/element/desktop_settings_colors.json',
  pool: 'entry/src/main/ets/desktop/DesktopSettingsSurfacePool.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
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

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function colorValue(text, name) {
  const re = new RegExp(`"name"\\s*:\\s*"${name}"\\s*,\\s*"value"\\s*:\\s*"([^"]+)"`, 'i');
  const m = re.exec(text);
  return m ? m[1].toUpperCase() : '';
}

function switchLiteral(pool, name) {
  const m = new RegExp(`export const ${name}: boolean = (true|false);`).exec(pool);
  return m ? m[1] === 'true' : null;
}

export function setOverlaySwitches(pool, value) {
  let out = pool;
  for (const name of ['DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED', 'DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED']) {
    const re = new RegExp(`(export const ${name}: boolean = )(true|false);`);
    if (!re.test(out)) throw new Error(`开关锚点未命中：${name}`);
    out = out.replace(re, `$1${value};`);
  }
  return out;
}

export function judge(data, options = {}) {
  const overlay = String(data?.overlay ?? '').replace(/\r\n/g, '\n');
  const materialKit = String(data?.materialKit ?? '').replace(/\r\n/g, '\n');
  const index = String(data?.index ?? '').replace(/\r\n/g, '\n');
  const baseColors = String(data?.baseColors ?? '').replace(/\r\n/g, '\n');
  const darkColors = String(data?.darkColors ?? '').replace(/\r\n/g, '\n');
  const pool = String(data?.pool ?? '').replace(/\r\n/g, '\n');
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const overlayCode = stripComments(overlay);
  const buildIdx = overlay.indexOf('  build() {');
  const overlayBuild = buildIdx >= 0 ? overlay.slice(buildIdx) : '';

  // ── MATERIAL：共享单源 settingsGlassMaterial ──────────────────────────────────────────
  const kitStart = materialKit.indexOf('export function settingsGlassMaterial(');
  const kitEnd = kitStart >= 0 ? materialKit.indexOf('\n}', kitStart) : -1;
  const materialFn = kitStart >= 0 && kitEnd > kitStart ? materialKit.slice(kitStart, kitEnd + 2) : '';
  need('MATERIAL', materialFn.includes('export function settingsGlassMaterial(tint: ResourceColor): uiMaterial.ImmersiveMaterial | undefined {') &&
    materialFn.includes('deviceInfo.sdkApiVersion < 26') &&
    materialFn.includes('!uiMaterial.isImmersiveMaterialSupported()') &&
    materialFn.includes('uiMaterial.getMaterialInfo().state === uiMaterial.MaterialState.DISABLE') &&
    materialFn.includes('style: uiMaterial.ImmersiveStyle.THICK') &&
    materialFn.includes('materialColor: tint') &&
    materialFn.includes('applyShadow: true') &&
    materialFn.includes('interactive: false') &&
    /try\s*\{[\s\S]*\}\s*catch\s*\([^)]*\)\s*\{[\s\S]*return undefined;/.test(materialFn),
    'settingsGlassMaterial 必须带 API/支持度/DISABLE/异常兜底 + THICK + materialColor tint + applyShadow');
  need('MATERIAL', (materialKit.match(/export function settingsGlassMaterial\(/g) ?? []).length === 1 &&
    /export \{[^}]*\bsettingsGlassMaterial\b[^}]*\}/.test(index),
    'settingsGlassMaterial 必须单源定义并由 platform barrel 导出');
  need('MATERIAL', !/new uiMaterial\.ImmersiveMaterial\(/.test(overlayCode) &&
    !/dialogMaterial\s*\(/.test(overlayCode),
    'overlay 不得就地 new ImmersiveMaterial 或裸用 dialogMaterial()（必须走共享 settingsGlassMaterial）');

  // ── TINT：主题同色半透明 tint（base/dark 配对）+ 单次缓存构造 ───────────────────────────
  const baseTint = colorValue(baseColors, 'desktop_settings_glass_tint');
  const darkTint = colorValue(darkColors, 'desktop_settings_glass_tint');
  need('TINT', baseTint === '#D9FFFFFF' && darkTint === '#D92C2C2E',
    `desktop_settings_glass_tint 必须 base #D9FFFFFF / dark #D92C2C2E（85% 主题同色半透明），实际 ${baseTint}/${darkTint}`);
  const fieldLine = "  private readonly panelMaterial = settingsGlassMaterial($r('app.color.desktop_settings_glass_tint'));";
  need('TINT', overlay.includes(fieldLine) &&
    overlay.indexOf(fieldLine) > 0 && overlay.indexOf(fieldLine) < buildIdx &&
    !overlayBuild.includes('settingsGlassMaterial('),
    'panelMaterial 必须在组件字段构造一次并缓存，不得在 build() 内每次重建材质');
  need('TINT', baseTint.length === 9 && darkTint.length === 9 &&
    [baseTint, darkTint].every((v) => {
      const a = parseInt(v.slice(1, 3), 16);
      return a >= 0xC0 && a <= 0xE6;
    }),
    '玻璃 tint alpha 必须在 75%–90%：足以压住底层文字又保留材质过滤（不可全透明/全不透明）');

  // ── MATERIAL-NODE / FALLBACK：双分支玻璃且遵守 SDK 材质冲突纪律 ─────────────────────────
  const matStart = overlayBuild.indexOf('if (this.panelMaterial !== undefined) {');
  const matElse = matStart >= 0 ? overlayBuild.indexOf('} else {', matStart) : -1;
  const matBranch = matStart >= 0 && matElse > matStart ? overlayBuild.slice(matStart, matElse) : '';
  const fallbackEnd = matElse >= 0 ? overlayBuild.indexOf('// 设置面板承载面', matElse) : -1;
  const fallbackBranch = matElse >= 0 && fallbackEnd > matElse
    ? overlayBuild.slice(matElse, fallbackEnd)
    : '';
  need('MATERIAL-NODE', matStart >= 0 && matElse > matStart &&
    matBranch.includes('.systemMaterial(this.panelMaterial)') &&
    matBranch.includes('.borderRadius(this.panelRadius())') &&
    matBranch.includes('.clip(true)') &&
    matBranch.includes('.opacity(this.appear)') &&
    matBranch.includes('.scale({ x: this.scaleValue, y: this.scaleValue })') &&
    matBranch.includes(".accessibilityLevel('no')"),
    '材质分支必须挂 systemMaterial(this.panelMaterial) + 圆角/裁切/动画/装饰读屏忽略');
  need('MATERIAL-NODE', matBranch.length > 0 &&
    !/\.backgroundColor\s*\(/.test(matBranch) &&
    !/\.border(Width|Color)?\s*\(/.test(matBranch) &&
    !/\.shadow\s*\(/.test(matBranch) &&
    !/\.backdropBlur\s*\(/.test(matBranch),
    '挂 systemMaterial 的节点不得同点设置 backgroundColor/border*/shadow/backdropBlur（SDK 材质冲突纪律）');
  need('FALLBACK', fallbackBranch.length > 0 &&
    fallbackBranch.includes(".backgroundColor($r('app.color.desktop_settings_glass_tint'))") &&
    fallbackBranch.includes('.backdropBlur(DESKTOP_MENU_BLUR)') &&
    fallbackBranch.includes(".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })") &&
    fallbackBranch.includes('.shadow({') &&
    fallbackBranch.includes(".accessibilityLevel('no')") &&
    !fallbackBranch.includes('.systemMaterial('),
    '材质缺席分支必须是 backdropBlur + 同色半透明 tint + 0.5px 发丝描边 + prominent 阴影（不得无底色透明/只留实底）');
  need('NO-SOLID', !overlayBuild.includes(".backgroundColor($r('app.color.desktop_settings_surface'))") &&
    !overlay.includes(".backgroundColor($r('app.color.desktop_settings_surface'))") &&
    overlay.includes("import { motionDuration, settingsGlassMaterial } from 'platform';") &&
    overlay.includes("import { DESKTOP_HAIRLINE_BORDER, DESKTOP_MENU_BLUR } from './DesktopSurfaceTokens';"),
    'overlay 不得回到 desktop_settings_surface 不透明实底，且必须接入 settingsGlassMaterial 与 blur/hairline token');

  // ── GLASS：双分支 + 单 C 承载 + 遮罩/面板锚点 ─────────────────────────────────────────
  need('GLASS', (overlay.match(/buildDesktopSettingsSurface\(this\.params\)/g) ?? []).length === 1 &&
    overlay.includes('Stack() {\n          buildDesktopSettingsSurface(this.params)\n        }') &&
    !/ComponentContent/.test(overlayCode) && !/DesktopNativePluginSurface/.test(overlayCode) &&
    !/\bWeb\s*\(/.test(overlayCode) &&
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    (ws.match(/wrapBuilder\(buildDesktopSettingsSurface\)/g) ?? []).length === 1,
    '方案 B 单 C / 单一 buildDesktopSettingsSurface 承载面 / 不新建第二 C 锚点回退');
  need('GLASS', overlayBuild.includes('.width(this.panelWidth)') && overlayBuild.includes('.height(this.panelHeight)') &&
    overlayBuild.includes('.borderRadius(this.panelRadius())') && overlayBuild.includes('.clip(true)') &&
    overlay.includes('return this.panelCompact ? 0 : 28;') &&
    overlayBuild.includes(".backgroundColor($r('app.color.desktop_settings_mask'))") &&
    overlayBuild.includes('.onClick((): void => {\n            this.onBackdropClose();\n          })') &&
    overlayBuild.includes('desktopDialogEscapeClose(event, (): void => {\n            this.onBackdropClose();\n          });') &&
    overlayBuild.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    overlayBuild.includes(".accessibilityText($r('app.string.desktop_workspace_settings'))"),
    '面板尺寸/圆角（compact 0 / 常规 28）/遮罩点击/Escape/DIALOG 读屏锚点缺失');
  need('GLASS', overlayBuild.includes('.opacity(this.appear)') &&
    overlayBuild.split('.scale({ x: this.scaleValue, y: this.scaleValue })').length - 1 >= 3 &&
    overlay.includes('private panelRadius(): number {'),
    '玻璃层与承载面必须同步 appear 淡入 / scale 动画（避免玻璃与内容错位）');

  // ── ISOLATION：R39-2 透明/停放 BLOCK_DESCENDANTS + 根 focusable，R37/R39 焦点/模态隔离 ──
  const blockExpr = '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)';
  const blockCount = (overlayBuild.split(blockExpr).length - 1);
  need('ISOLATION', blockCount >= 3 &&
    !overlayBuild.includes('HitTestMode.None') &&
    !/\.enabled\s*\(\s*false\s*\)/.test(overlayCode) &&
    !/\.visibility\s*\(/.test(overlayCode) &&
    !/Visibility\.(None|Hidden)/.test(overlayCode),
    '透明态根/承载面/遮罩必须保持 BLOCK_DESCENDANTS（>=3 处），不得回退 HitTestMode.None / enabled(false) / Visibility 隐藏');
  need('ISOLATION', overlayBuild.includes('.opacity(this.overlayVisible() ? 1 : 0)') &&
    overlayBuild.includes('.focusable(this.overlayVisible())') &&
    overlayBuild.includes('.tabIndex(this.overlayVisible() ? 0 : -1)') &&
    overlayBuild.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')") &&
    overlayBuild.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')\n        .onKeyEvent") &&
    (overlayBuild.split('event.stopPropagation();').length - 1) >= 2,
    'overlay 根必须保留动态 opacity / focusable / tabIndex / 读屏 + 透明态 onKeyEvent 双重 stopPropagation');
  need('ISOLATION', overlay.includes('private releaseOverlayFocus(): void {') &&
    overlay.includes('this.getUIContext().getFocusController().clearFocus();') &&
    overlay.includes('this.wasPresentedVisible = true;') &&
    overlay.includes('this.wasPresentedVisible = false;') &&
    overlay.includes('this.releaseOverlayFocus();') &&
    overlay.includes('private scheduleFocus(): void {') &&
    overlay.includes('this.focusAttempts >= 3') &&
    overlay.includes("const primaryKey: string = section.length > 0 ? 'desktopSettingsSection-' + section : 'desktopSettingsClose';") &&
    overlay.includes("this.getUIContext().getFocusController().requestFocus('desktopSettingsClose');") &&
    overlay.includes('private clearFocusTimer(): void {') &&
    overlay.includes('this.clearFocusTimer();'),
    'R37/R39 焦点入口（分区 → 关闭兜底 / 3 次重试 / 定时器清理）或可见→停放 clearFocus 回退');
  need('ISOLATION', ws.includes('private settingsVisibleOverlayModalOpen(): boolean {') &&
    ws.includes('.enabled(!this.settingsVisibleOverlayModalOpen())') &&
    ws.includes('publishSettingsOverlayDormantState') &&
    pane.includes("@StorageProp('dshSettingsOverlayDormant')") &&
    pane.includes('private overlayDormantNow(): boolean {') &&
    pane.includes('.hitTestBehavior(this.overlayDormant ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)\n      .focusable(!this.overlayDormant)'),
    'R37/R39 底层整窗隔离 / SettingsPane 透明休眠 focusable(false)+BLOCK_DESCENDANTS 双保险回退');

  // ── R38-41：预热时序 / 单 C / 停放 / 休眠 / R41 收口 / R28 暖池锚点 ───────────────────
  const requireDefaultDisabled = options.requireDefaultDisabled !== false;
  const visibleSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED');
  const prewarmSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED');
  const confirmedDelay = /export const SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS: number = (\d+);/.exec(pool);
  need('R38-41', pool.includes('export const SETTINGS_OVERLAY_MOTION_MS: number = 200;') &&
    pool.includes('export const SETTINGS_OVERLAY_CLOSE_SETTLE_MS: number = 80;') &&
    visibleSwitch !== null && prewarmSwitch !== null &&
    (!requireDefaultDisabled || (visibleSwitch === false && prewarmSwitch === false)) &&
    pool.includes('export const SETTINGS_OVERLAY_PREWARM_DELAY_MS: number = 1200;') &&
    !!confirmedDelay && Number(confirmedDelay[1]) >= 0 && Number(confirmedDelay[1]) <= 300 &&
    pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;') &&
    pool.includes("export const SETTINGS_OVERLAY_DORMANT_KEY: string = 'dshSettingsOverlayDormant';"),
    'R38–R41 / R43 动效与 confirmed 短延迟 / 45s 暖池 / 透明休眠信号键 / 两开关默认 false（显式 true 契约不变）锚点回退');
  need('R38-41', ws.includes('scheduleSettingsOverlayPrewarm') &&
    ws.includes('if (this.tryOpenVisibleSettingsOverlay()) { return; }') &&
    ws.includes("this.releaseSettingsOverlay('replaced');") &&
    ws.includes('if (!this.compatibleClientPluginsConfirmed) { return false; }') &&
    ws.includes('SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS : SETTINGS_OVERLAY_PREWARM_DELAY_MS;') &&
    (ws.match(/this\.settingsOverlayMounted = true;/g) ?? []).length === 2 &&
    ws.includes("const fresh = new ComponentContent<DesktopSettingsSurfaceParams>(ui, wrapBuilder(buildDesktopSettingsSurface),"),
    'R38–R41 预热排程 / confirmed 硬门禁与短延迟 / 回退前释放 / 单 C 建 C 点 / STALE-SNAPSHOT 锚点回退');
  need('R38-41', pane.includes('private domainPanelDormantNow(): boolean {') &&
    pane.includes('return this.overlayDormantNow() || this.settingsSurfacePoolParkingNow();') &&
    pane.includes('private pauseDomainPollingForDormancy(): void {') &&
    pane.includes('active: this.domainPanelVisible,'),
    'R41 休眠贯穿 SettingsPane / 停放期停域轮询锚点回退');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧实底无材质：回退分支改回 desktop_settings_surface 实底',
      expect: /\[NO-SOLID\]|\[FALLBACK\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "            .backgroundColor($r('app.color.desktop_settings_glass_tint'))",
        "            .backgroundColor($r('app.color.desktop_settings_surface'))") }),
    },
    {
      name: '旧完全透明无底色：回退分支删掉半透明 tint 与 backdropBlur',
      expect: /\[FALLBACK\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "            .backgroundColor($r('app.color.desktop_settings_glass_tint'))\n            .backdropBlur(DESKTOP_MENU_BLUR)\n",
        '') }),
    },
    {
      name: '旧材质冲突：挂 systemMaterial 的节点同点加 backgroundColor',
      expect: /\[MATERIAL-NODE\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '            .systemMaterial(this.panelMaterial)',
        "            .backgroundColor($r('app.color.desktop_settings_glass_tint'))\n            .systemMaterial(this.panelMaterial)") }),
    },
    {
      name: '旧 focus 隔离回退：根节点 focusable 改为常驻 true',
      expect: /\[ISOLATION\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    .focusable(this.overlayVisible())',
        '    .focusable(true)') }),
    },
    {
      name: '旧 hit 隔离回退：遮罩 hitTest 改回旧 HitTestMode.None 穿透',
      expect: /\[ISOLATION\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)',
        '.hitTestBehavior(HitTestMode.None)') }),
    },
    {
      name: 'R43 旧默认开启 overlay：默认开关改回 true（默认路径未回退 bindSheet）',
      expect: /\[R38-41\]/,
      mutate: (d) => ({ pool: setOverlaySwitches(d.pool, true) }),
    },
    {
      name: 'R43 显式启用契约：两开关 true 时 R42 玻璃 / R39 隔离 / R38–41 锚点全部保持（基线必须全绿）',
      expectGreen: true,
      options: { requireDefaultDisabled: false },
      mutate: (d) => ({ pool: setOverlaySwitches(d.pool, true) }),
    },
    {
      name: 'R43 显式启用回归：开关 true 但材质分支同点加 backgroundColor 仍必须判红（强度保留）',
      expect: /\[MATERIAL-NODE\]/,
      options: { requireDefaultDisabled: false },
      mutate: (d) => ({
        pool: setOverlaySwitches(d.pool, true),
        overlay: replaceOnce(d.overlay,
          '            .systemMaterial(this.panelMaterial)',
          "            .backgroundColor($r('app.color.desktop_settings_glass_tint'))\n            .systemMaterial(this.panelMaterial)"),
      }),
    },
    {
      name: 'R38–41 关键锚点回退：confirmed 短延迟改回固定 1.2s idle',
      expect: /\[R38-41\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        'SETTINGS_OVERLAY_CONFIRMED_PREWARM_DELAY_MS : SETTINGS_OVERLAY_PREWARM_DELAY_MS;',
        'SETTINGS_OVERLAY_PREWARM_DELAY_MS : SETTINGS_OVERLAY_PREWARM_DELAY_MS;') }),
    },
    {
      name: '旧全透明 tint：glass tint 改为不透明纯色（堵死材质过滤）',
      expect: /\[TINT\]/,
      mutate: (d) => ({ baseColors: replaceOnce(d.baseColors, '#D9FFFFFF', '#FFFFFFFF') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      const base = {
        overlay: data.overlay,
        materialKit: data.materialKit,
        index: data.index,
        baseColors: data.baseColors,
        darkColors: data.darkColors,
        pool: data.pool,
        workspace: data.workspace,
        pane: data.pane,
      };
      mutated = { ...base, ...arm.mutate(base) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated, arm.options);
    if (arm.expectGreen) {
      const green = changed && fails.length === 0;
      console.log(`  ${green ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
      if (!green) {
        bad += 1;
        if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
        else console.log('    显式启用臂竟然判红：' + fails.join(' | '));
      }
      continue;
    }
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
      console.error(`BASELINE FAIL settings-immersive-r42：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL settings-immersive-r42：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R42-1 设置 overlay 沉浸玻璃保留在开关后（R43 默认 false 回退 bindSheet：THICK tinted settingsGlassMaterial + backdropBlur/半透明 tint 回退；无实底回归；R37–R41 焦点/命中/预热隔离与方案 B 单 C 在显式启用时不变）');
  }
}