#!/usr/bin/env node
/**
 * R43-1 门禁：设置页默认回退原生 bindSheet（沉浸感优先），overlay / R42 玻璃保留在开关后。
 *
 * 受检矩阵：
 *   SWITCH       DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED=false 且
 *                DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED=false（R43 新不变量：默认 bindSheet + R28 暖池），
 *                两常量必须仍是 boolean 字面量导出（显式置 true 可启用 overlay / 预热）。
 *   BINDSHEET    默认路径仍走 settingsSheetOptions + dialogMaterial/systemMaterial + openBindSheet：
 *                openSettings → tryOpenVisibleSettingsOverlay 首行开关闸门（默认 false 直接 false）→
 *                releaseSettingsOverlay('replaced') → 暖池复用 / 新建单 C → openBindSheet(settingsSheetOptions) →
 *                markOpen / resizeSettingsSurface；tryOpen 与预热资格均以两开关为前置门禁（默认 false 不挂
 *                overlay / 不排预热，零隐藏树）。
 *   SHEET-MATERIAL settingsSheetOptions 保留 dialogMaterial() + systemMaterial: material +
 *                CENTER / width·height / radius(compact 0 : 28) / maskColor / 无材质时实底回退 / onDisappear。
 *   WARM         R28-1 45s 暖池保留：45000 / 5000 / 120000 常量、resolveSettingsSurfacePoolKeepAliveMs、
 *                closeSettings markParking + 停放信号、settingsDismissed shouldKeepDesktopSettingsSurfacePool +
 *                park(..., onSettingsSurfacePoolExpired) + 失效 dispose 链。
 *   OVERLAY-KEEP overlay / 透明预热代码保留在开关后：DesktopWorkspace build 按 settingsOverlayMounted 挂
 *                DesktopSettingsOverlay；mountSettingsOverlayPrewarm / scheduleSettingsOverlayPrewarm /
 *                tryOpenVisibleSettingsOverlay / releaseSettingsOverlay 齐备；mounted 仅两处置真。
 *   R42-GLASS    R42 材质 / guard 仍存在：settingsGlassMaterial（THICK + tint，平台导出）、overlay
 *                panelMaterial 单次构造 + systemMaterial 分支 + backdropBlur/tint 回退分支（无实底、
 *                无 dialogMaterial）、base/dark glass tint、R42-3 遮罩首击守卫（cooldown / escape bypass /
 *                install·arm·dispatch）保留。
 *   ISOLATION    R39-2 触摸 / 焦点隔离仍保留在 overlay：动态 BLOCK_DESCENDANTS >= 3 / focusable(overlayVisible) /
 *                tabIndex / no-hide-descendants / 双 stopPropagation / 无 HitTestMode.None·enabled(false)·Visibility。
 *   ENABLED      显式启用契约：两开关 true 时（--self-test 显式启用臂）本矩阵除开关默认外的全部约束保持，
 *                且改动材质 / 隔离仍判红（强度不灭）。
 *
 * 只读源码断言 + `--self-test` 逐条注入变异臂必须判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  overlay: 'entry/src/main/ets/desktop/DesktopSettingsOverlay.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  pool: 'entry/src/main/ets/desktop/DesktopSettingsSurfacePool.ets',
  materialKit: 'platform/src/main/ets/ui/ImmersiveMaterialKit.ets',
  index: 'platform/src/main/ets/Index.ets',
  baseColors: 'entry/src/main/resources/base/element/desktop_settings_colors.json',
  darkColors: 'entry/src/main/resources/dark/element/desktop_settings_colors.json',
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

function colorValue(text, name) {
  const re = new RegExp(`"name"\\s*:\\s*"${name}"\\s*,\\s*"value"\\s*:\\s*"([^"]+)"`, 'i');
  const m = re.exec(text);
  return m ? m[1].toUpperCase() : '';
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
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
  const explicitEnabled = options.explicitEnabled === true;
  const overlay = String(data?.overlay ?? '').replace(/\r\n/g, '\n');
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const pool = String(data?.pool ?? '').replace(/\r\n/g, '\n');
  const materialKit = String(data?.materialKit ?? '').replace(/\r\n/g, '\n');
  const index = String(data?.index ?? '').replace(/\r\n/g, '\n');
  const baseColors = String(data?.baseColors ?? '').replace(/\r\n/g, '\n');
  const darkColors = String(data?.darkColors ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const overlayCode = stripComments(overlay);
  const buildIdx = overlay.indexOf('  build() {');
  const overlayBuild = buildIdx >= 0 ? overlay.slice(buildIdx) : '';
  const openSettings = methodSlice(ws, "private async openSettings(section: string = ''): Promise<void> {");
  const tryOpen = methodSlice(ws, 'private tryOpenVisibleSettingsOverlay(): boolean {');
  const eligible = methodSlice(ws, 'private settingsOverlayPrewarmEligible(): boolean {');
  const sheetOptions = methodSlice(ws, 'private settingsSheetOptions(content: ComponentContent<DesktopSettingsSurfaceParams>,');
  const settingsDismissed = methodSlice(ws, 'private settingsDismissed(): void {');
  const closeSettings = methodSlice(ws, 'private closeSettings(byUser: boolean = false): void {');

  // ── SWITCH：R43 新不变量 = 默认 false（bindSheet + R28 暖池），显式启用臂要求 true ──────────
  const visibleSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED');
  const prewarmSwitch = switchLiteral(pool, 'DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED');
  need('SWITCH', visibleSwitch !== null && prewarmSwitch !== null,
    '两开关必须保留为 boolean 字面量导出（overlay / 预热保留在开关后）');
  const expected = explicitEnabled ? true : false;
  need('SWITCH', visibleSwitch === expected && prewarmSwitch === expected,
    explicitEnabled
      ? '显式启用契约：两开关置 true 时本矩阵其余约束必须全部成立'
      : 'R43 默认两开关必须为 false（默认回退 bindSheet + R28 45s 暖池，沉浸感优先）');

  // ── BINDSHEET：默认路径仍走 settingsSheetOptions + dialogMaterial/systemMaterial + R28 暖池 ──
  need('BINDSHEET', tryOpen.length > 0 &&
    tryOpen.includes('if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED) { return false; }') &&
    eligible.includes('if (!DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED || !DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED) { return false; }') &&
    ws.includes('private scheduleSettingsOverlayPrewarm(): void {\n    if (!this.settingsOverlayPrewarmEligible()) { return; }'),
    '默认 false 必须让 tryOpen 直接 false 且预热资格 / 排程早退（不挂 overlay / 不排预热）');
  need('BINDSHEET', openSettings.length > 0 &&
    openSettings.includes('if (this.tryOpenVisibleSettingsOverlay()) { return; }') &&
    openSettings.includes("this.releaseSettingsOverlay('replaced');") &&
    openSettings.includes('this.takePooledSettingsSurface(ownerEpoch)') &&
    openSettings.includes('const fresh = new ComponentContent<DesktopSettingsSurfaceParams>(ui, wrapBuilder(buildDesktopSettingsSurface),') &&
    (openSettings.match(/await ui\.openBindSheet\(content, this\.settingsSheetOptions\(content, size\)\);/g) ?? []).length === 2 &&
    openSettings.includes('this.settingsSurfacePool.markOpen();') &&
    openSettings.includes('this.resizeSettingsSurface();'),
    '默认 bindSheet 路径回退（overlay 首关 → 先释放残留 → 暖池复用 / 新建单 C → openBindSheet(settingsSheetOptions) → markOpen / resize）');

  // ── SHEET-MATERIAL：bindSheet 原生 dialogMaterial / systemMaterial + 尺寸 / 圆角 / 遮罩 / 消失回调 ──
  need('SHEET-MATERIAL', sheetOptions.length > 0 &&
    sheetOptions.includes('const material = dialogMaterial();') &&
    sheetOptions.includes('preferType: SheetType.CENTER, width: size.width, height: size.height,') &&
    sheetOptions.includes('dragBar: false, showClose: false, radius: LengthMetrics.vp(size.compact ? 0 : 28), systemMaterial: material,') &&
    sheetOptions.includes("maskColor: $r('app.color.desktop_settings_mask'),") &&
    sheetOptions.includes("backgroundColor: material === undefined ? $r('app.color.desktop_settings_surface') : undefined,") &&
    sheetOptions.includes('onDisappear: (): void => { if (this.settingsSurface === content) { this.settingsDismissed(); } }') &&
    ws.includes('dialogMaterial'),
    'settingsSheetOptions 原生 bindSheet 材质（dialogMaterial + systemMaterial）或尺寸 / 圆角 / 遮罩 / 回退实底 / 消失回调锚点回退');

  // ── WARM：R28-1 45s 暖池保留 ────────────────────────────────────────────────────────────
  need('WARM', pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;') &&
    pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MIN_MS: number = 5000;') &&
    pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MAX_MS: number = 120000;') &&
    pool.includes('export function resolveSettingsSurfacePoolKeepAliveMs(') &&
    pool.includes('export class DesktopSettingsSurfacePool {') &&
    pool.includes('takeForReuse()') &&
    pool.includes('shouldKeepDesktopSettingsSurfacePool('),
    'R28-1 45s 暖池常量 / 解析 / 状态机锚点回退');
  need('WARM', closeSettings.includes('this.settingsSurfacePool.markParking()') &&
    closeSettings.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), true));') &&
    settingsDismissed.includes('const keepAlive: boolean = content !== undefined && shouldKeepDesktopSettingsSurfacePool({') &&
    settingsDismissed.includes('leavingToWeb: this.settingsWebSection.length > 0 || this.settingsWebIntent.length > 0,') &&
    settingsDismissed.includes('poolReadyToPark: this.settingsSurfacePool.stateName() === \'parking\'') &&
    settingsDismissed.includes('parked = this.settingsSurfacePool.park(content, this.hostUrl, this.settingsOwnerEpoch,') &&
    settingsDismissed.includes('this.onSettingsSurfacePoolExpired(expired);') &&
    settingsDismissed.includes('disposeOverlayContent(content);') &&
    ws.includes('this.takePooledSettingsSurface(ownerEpoch)') &&
    ws.includes('content.update(this.settingsSurfaceParams());') &&
    ws.includes('this.confirmPooledSettingsSurfacePresented();'),
    'closeSettings 停放候选 / settingsDismissed R28 闸门 + park 45s + 过期释放 + 不满足即 dispose / 暖实例复挂锚点回退');

  // ── OVERLAY-KEEP：overlay / 透明预热代码保留在开关后（可显式启用） ─────────────────────
  need('OVERLAY-KEEP', overlay.includes('export struct DesktopSettingsOverlay') &&
    overlay.includes('private overlayVisible(): boolean {\n    return this.shown || this.closing;\n  }') &&
    overlayBuild.includes('buildDesktopSettingsSurface(this.params)') &&
    ws.includes('if (this.settingsOverlayMounted) {\n        DesktopSettingsOverlay({') &&
    ws.includes('shown: this.settingsOverlayShown,') &&
    ws.includes('closing: this.settingsOverlayClosing,') &&
    ws.includes('private mountSettingsOverlayPrewarm(): void {') &&
    ws.includes('private scheduleSettingsOverlayPrewarm(): void {') &&
    ws.includes('private tryOpenVisibleSettingsOverlay(): boolean {') &&
    ws.includes('private releaseSettingsOverlay(_reason:') &&
    (ws.match(/this\.settingsOverlayMounted = true;/g) ?? []).length === 2,
    'overlay / 透明预热代码必须保留在开关后（build 挂载 / prewarm / tryOpen / release / mounted 仅两处置真）');

  // ── R42-GLASS：R42 材质 / 遮罩守卫仍存在（开关 true 时契约不灭） ─────────────────────────
  need('R42-GLASS', materialKit.includes('export function settingsGlassMaterial(tint: ResourceColor): uiMaterial.ImmersiveMaterial | undefined {') &&
    materialKit.includes('deviceInfo.sdkApiVersion < 26') &&
    materialKit.includes('!uiMaterial.isImmersiveMaterialSupported()') &&
    materialKit.includes('uiMaterial.getMaterialInfo().state === uiMaterial.MaterialState.DISABLE') &&
    materialKit.includes('style: uiMaterial.ImmersiveStyle.THICK') &&
    materialKit.includes('materialColor: tint') &&
    materialKit.includes('applyShadow: true') &&
    /export \{[^}]*\bsettingsGlassMaterial\b[^}]*\}/.test(index),
    'R42 settingsGlassMaterial（THICK + tint + 能力兜底 + barrel 导出）锚点回退');
  need('R42-GLASS', overlay.includes("private readonly panelMaterial = settingsGlassMaterial($r('app.color.desktop_settings_glass_tint'));") &&
    overlayBuild.includes('if (this.panelMaterial !== undefined) {') &&
    overlayBuild.includes('.systemMaterial(this.panelMaterial)') &&
    overlayBuild.includes(".backgroundColor($r('app.color.desktop_settings_glass_tint'))") &&
    overlayBuild.includes('.backdropBlur(DESKTOP_MENU_BLUR)') &&
    !overlay.includes(".backgroundColor($r('app.color.desktop_settings_surface'))") &&
    !/dialogMaterial\s*\(/.test(overlayCode) &&
    colorValue(baseColors, 'desktop_settings_glass_tint') === '#D9FFFFFF' &&
    colorValue(darkColors, 'desktop_settings_glass_tint') === '#D92C2C2E',
    'R42 玻璃双分支（systemMaterial 材质分支 + backdropBlur/tint 回退分支，无实底 / 无裸 dialogMaterial）+ base/dark tint 锚点回退');
  need('R42-GLASS', overlay.includes('const SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS: number = 300;') &&
    overlay.includes('const SETTINGS_OVERLAY_ESCAPE_BYPASS_MS: number = 150;') &&
    overlay.includes('private installBackdropCloseGuard(): void {') &&
    overlay.includes('private armBackdropCloseGuard(): void {') &&
    overlay.includes('private dispatchBackdropClose(): void {') &&
    overlay.includes('this.backdropGuardArmedAt = Date.now();') &&
    overlay.includes('this.escapeKeyBypassAt'),
    'R42-3 遮罩首击守卫（300ms 冷却 / Escape 旁路 / install·arm·dispatch）锚点回退');

  // ── ISOLATION：R39-2 透明 / 停放隔离保留（显式启用时约束不变） ──────────────────────────
  const blockExpr = '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)';
  need('ISOLATION', (overlayBuild.split(blockExpr).length - 1) >= 3 &&
    !overlayBuild.includes('HitTestMode.None') &&
    !/\.enabled\s*\(\s*false\s*\)/.test(overlayCode) &&
    !/\.visibility\s*\(/.test(overlayCode) &&
    !/Visibility\.(None|Hidden)/.test(overlayCode) &&
    overlayBuild.includes('.opacity(this.overlayVisible() ? 1 : 0)') &&
    overlayBuild.includes('.focusable(this.overlayVisible())') &&
    overlayBuild.includes('.tabIndex(this.overlayVisible() ? 0 : -1)') &&
    overlayBuild.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')") &&
    (overlayBuild.split('event.stopPropagation();').length - 1) >= 2,
    'R39-2 透明 / 停放触摸 BLOCK_DESCENDANTS（>=3）+ 根 focusable / tabIndex / 读屏 + onKeyEvent stopPropagation 隔离回退');

  return fails;
}

function selfTest(data) {
  const enabledBase = (d) => ({ ...d, pool: setOverlaySwitches(d.pool, true) });
  const arms = [
    {
      name: '旧默认开启 overlay：VISIBLE 开关改回 true（默认路径未回退 bindSheet）',
      expect: /\[SWITCH\]/,
      mutate: (d) => ({ pool: replaceOnce(d.pool,
        'export const DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED: boolean = false;',
        'export const DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED: boolean = true;') }),
    },
    {
      name: '旧默认开启预热：PREWARM 开关改回 true（默认路径未回退 bindSheet）',
      expect: /\[SWITCH\]/,
      mutate: (d) => ({ pool: replaceOnce(d.pool,
        'export const DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED: boolean = false;',
        'export const DESKTOP_SETTINGS_OVERLAY_PREWARM_ENABLED: boolean = true;') }),
    },
    {
      name: '默认 bindSheet 材质回退：settingsSheetOptions 去掉 dialogMaterial / systemMaterial',
      expect: /\[SHEET-MATERIAL\]|\[BINDSHEET\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        '    const material = dialogMaterial();\n    return {\n      preferType: SheetType.CENTER',
        '    const material = undefined;\n    return {\n      preferType: SheetType.CENTER') }),
    },
    {
      name: '默认 bindSheet 路径断裂：openSettings 不再调用 openBindSheet(settingsSheetOptions)',
      expect: /\[BINDSHEET\]/,
      mutate: (d) => ({ workspace: d.workspace
        .split('await ui.openBindSheet(').join('await ui.fakeBindSheet(') }),
    },
    {
      name: '默认暖池回退：45s 暖池 TTL 改短（45000 → 30000）',
      expect: /\[WARM\]/,
      mutate: (d) => ({ pool: replaceOnce(d.pool,
        'export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;',
        'export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 30000;') }),
    },
    {
      name: '暖池停放闸门回退：settingsDismissed 不再走 shouldKeepDesktopSettingsSurfacePool',
      expect: /\[WARM\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        'const keepAlive: boolean = content !== undefined && shouldKeepDesktopSettingsSurfacePool({',
        'const keepAlive: boolean = content !== undefined && Boolean({') }),
    },
    {
      name: 'overlay 代码被删：workspace build 不再挂 DesktopSettingsOverlay（显式启用失效）',
      expect: /\[OVERLAY-KEEP\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace,
        'if (this.settingsOverlayMounted) {\n        DesktopSettingsOverlay({',
        'if (false) {\n        DesktopSettingsOverlay({') }),
    },
    {
      name: 'R42 材质保留失效：overlay 回退分支改回 desktop_settings_surface 实底',
      expect: /\[R42-GLASS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "            .backgroundColor($r('app.color.desktop_settings_glass_tint'))",
        "            .backgroundColor($r('app.color.desktop_settings_surface'))") }),
    },
    {
      name: 'R42 guard 被删：overlay 去掉遮罩首击守卫 arm 时间戳',
      expect: /\[R42-GLASS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        'this.backdropGuardArmedAt = Date.now();',
        'this.backdropGuardArmedAt = 0;') }),
    },
    {
      name: 'R39 隔离保留失效：overlay 根 focusable 改回常驻 true',
      expect: /\[ISOLATION\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    .focusable(this.overlayVisible())',
        '    .focusable(true)') }),
    },
    {
      name: 'R43 显式启用契约：两开关 true 时 bindSheet 默认断言让位，但 overlay / R42 玻璃 / 隔离约束全部保持（基线必须全绿）',
      expectGreen: true,
      options: { explicitEnabled: true },
      mutate: (d) => ({ ...enabledBase(d) }),
    },
    {
      name: 'R43 显式启用回归：开关 true 但遮罩 hitTest 改回 HitTestMode.None 仍必须判红（强度保留）',
      expect: /\[ISOLATION\]/,
      options: { explicitEnabled: true },
      mutate: (d) => ({
        ...enabledBase(d),
        overlay: d.overlay.split('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)')
          .join('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.None)'),
      }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      const base = {
        overlay: data.overlay, workspace: data.workspace, pool: data.pool, materialKit: data.materialKit,
        index: data.index, baseColors: data.baseColors, darkColors: data.darkColors,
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
      else console.log('    标签不符预期：' + fails.join(' | '));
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
      console.error(`BASELINE FAIL settings-bindsheet-default-r43：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL settings-bindsheet-default-r43：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R43-1 设置页默认回退 bindSheet（两开关默认 false / settingsSheetOptions + dialogMaterial·systemMaterial / R28 45s 暖池 / overlay·R42 玻璃·R39 隔离保留在开关后 / 显式启用契约不灭）');
  }
}