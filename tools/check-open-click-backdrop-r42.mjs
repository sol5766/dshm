#!/usr/bin/env node
/**
 * R42-3 门禁：打开设置 overlay 的同一次指针事件不得被新挂载的全屏遮罩误当点击外部关闭。
 *
 * 受检矩阵：
 *   COOLDOWN    遮罩点击冷却常量 250–350ms（有限、非永久禁用）；Escape 键盘旁路窗口存在且短暂。
 *   OPEN-GUARD  组件内接管 onBackdropClose（保留遮罩 / Escape 共用的 this.onBackdropClose() 调用锚点）；
 *               每次 shown 打开（首挂 aboutToAppear / @Prop shown watch / scheduleFocus onAppear / 暂停复用）
 *               重新武装并刷新时间戳，shown 转假立即撤防；dispatch 对遮罩指针点击要求已武装 + shown + 非 closing +
 *               距本次打开 ≥ 冷却期，冷却结束后照常回调工作台；未武装 / 冷却期内直接吞掉 opening click。
 *   ESCAPE      两个 onKeyEvent 仍在无修饰 Escape 命中时标记键盘旁路并走 desktopDialogEscapeClose →
 *               onBackdropClose；dispatch 旁路优先于遮罩冷却，Escape 不被冷却阻塞。
 *   PANEL       面板承载面仍是遮罩 Row 的同级兄弟，不在遮罩 onClick 区域、不额外挂 onClick 关闭；
 *              设置面板自身关闭钮仍经 workspace params.close → closeSettings(true)，不受遮罩守卫影响。
 *   MATERIAL    R42-1 可见材质层（systemMaterial THICK tint）与 backdropBlur/半透明 tint 回退完整保留，
 *               不回到 opaque desktop_settings_surface 实底。
 *   TOUCH-FOCUS R39-2 透明预热 / 停放隔离保留（3 处动态 BLOCK_DESCENDANTS、focusable(overlayVisible)、
 *               tabIndex、a11y、stopPropagation；无 HitTestMode.None / enabled(false) / Visibility / 常驻 opacity(0)）。
 *   SINGLE      方案 B 单 C 承载不变（单一 buildDesktopSettingsSurface，不新建 ComponentContent / 第二 C）。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧实现变异臂必须判红：
 *   旧 opening click 即 close / 旧 backdrop always ignore / 旧 Escape / 面板点关闭坏 /
 *   旧材质回退 / 旧触摸焦点回退 / 旧复用不刷新时间 / 旧关闭不撤防 / 旧冷却过长。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  overlay: 'entry/src/main/ets/desktop/DesktopSettingsOverlay.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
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

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

export function judge(data) {
  const overlay = String(data?.overlay ?? '').replace(/\r\n/g, '\n');
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const overlayCode = stripComments(overlay);
  const buildIdx = overlay.indexOf('  build() {');
  const overlayBuild = buildIdx >= 0 ? overlay.slice(buildIdx) : '';

  const cooldownMatch = /const SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS: number = (\d+);/.exec(overlay);
  const escapeMsMatch = /const SETTINGS_OVERLAY_ESCAPE_BYPASS_MS: number = (\d+);/.exec(overlay);
  const cooldownMs = cooldownMatch ? Number(cooldownMatch[1]) : NaN;
  const escapeMs = escapeMsMatch ? Number(escapeMsMatch[1]) : NaN;

  // ── COOLDOWN：有限 250–350ms 冷却 + 短暂 Escape 旁路窗口 ────────────────────────────────
  need('COOLDOWN', !!cooldownMatch && cooldownMs >= 250 && cooldownMs <= 350,
    `遮罩点击冷却常量必须在 250–350ms（实际 ${cooldownMatch ? cooldownMs : '缺失'}；不得永久禁用或过短）`);
  need('COOLDOWN', !!escapeMsMatch && escapeMs > 0 && escapeMs <= 300,
    `Escape 键盘旁路窗口必须存在且短暂（实际 ${escapeMsMatch ? escapeMs : '缺失'}）`);

  // ── OPEN-GUARD：shown 武装 / 撤防 / 每次复用刷新 / 冷却后才回调 ──────────────────────────
  need('OPEN-GUARD', overlay.includes('private backdropGuardArmed: boolean = false;') &&
    overlay.includes('private backdropGuardArmedAt: number = 0;') &&
    overlay.includes('private backdropCloseRaw: (() => void) | undefined = undefined;') &&
    overlay.includes('private escapeKeyBypassAt: number = 0;'),
    '遮罩点击守卫状态字段缺失（armed / armedAt / raw / escapeBypassAt）');

  const appear = methodSlice(overlay, 'aboutToAppear(): void {');
  need('OPEN-GUARD', appear.includes('this.installBackdropCloseGuard();') &&
    appear.includes('if (this.shown) {\n      this.armBackdropCloseGuard();\n    } else {\n      this.backdropGuardArmed = false;\n    }'),
    'aboutToAppear 必须安装遮罩守卫并按首帧 shown 武装 / 撤防');

  const shownChanged = methodSlice(overlay, 'private onShownChanged(): void {');
  need('OPEN-GUARD', shownChanged.includes('if (this.shown) {\n      this.armBackdropCloseGuard();\n    } else {\n      this.backdropGuardArmed = false;\n    }\n    this.applyPresentation();'),
    'onShownChanged 必须在 shown 翻真武装（含预热 / 停放复用）、翻假立即撤防后再 applyPresentation');

  const scheduleFocus = methodSlice(overlay, 'private scheduleFocus(): void {');
  need('OPEN-GUARD', scheduleFocus.includes('this.wasPresentedVisible = true;') &&
    scheduleFocus.includes('this.armBackdropCloseGuard();') &&
    scheduleFocus.indexOf('this.armBackdropCloseGuard();') < scheduleFocus.indexOf('this.focusAttempts = 0;'),
    'scheduleFocus 必须刷新遮罩冷却起点（首挂 onAppear / @Prop shown 复用同路径）');

  const install = methodSlice(overlay, 'private installBackdropCloseGuard(): void {');
  need('OPEN-GUARD', install.includes('if (this.backdropCloseRaw !== undefined) { return; }') &&
    install.includes('const raw: () => void = this.onBackdropClose;') &&
    install.includes('this.backdropCloseRaw = raw;') &&
    install.includes('this.onBackdropClose = (): void => {\n      this.dispatchBackdropClose();\n    };'),
    '必须幂等接管 onBackdropClose 为守卫分发（保留原始回调；不能丢弃工作台关闭回调）');

  const arm = methodSlice(overlay, 'private armBackdropCloseGuard(): void {');
  need('OPEN-GUARD', arm.includes('this.backdropGuardArmed = true;') &&
    arm.includes('this.backdropGuardArmedAt = Date.now();'),
    '武装必须置 armed=true 并刷新 Date.now() 时间戳（复用旧实例也要刷新）');

  const dispatch = methodSlice(overlay, 'private dispatchBackdropClose(): void {');
  const escapeBranchAt = dispatch.indexOf('this.escapeKeyBypassAt');
  const armedCheckAt = dispatch.indexOf('if (!this.backdropGuardArmed || !this.shown || this.closing) { return; }');
  const cooldownCheckAt = dispatch.indexOf('if (now - this.backdropGuardArmedAt < SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS) { return; }');
  const finalRawAt = dispatch.lastIndexOf('    raw();\n  }');
  need('OPEN-GUARD', dispatch.includes('const raw: (() => void) | undefined = this.backdropCloseRaw;') &&
    dispatch.includes('if (raw === undefined) { return; }') &&
    dispatch.includes('this.escapeKeyBypassAt > 0 && now - this.escapeKeyBypassAt <= SETTINGS_OVERLAY_ESCAPE_BYPASS_MS') &&
    dispatch.includes('this.escapeKeyBypassAt = 0;') &&
    armedCheckAt > 0 && cooldownCheckAt > armedCheckAt &&
    finalRawAt > cooldownCheckAt &&
    dispatch.slice(cooldownCheckAt, finalRawAt).includes('SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS'),
    '遮罩守卫顺序必须为：原回调判空 → 键盘旁路 → 已武装/可见/非 closing → 冷却期 → 冷却后照常 raw()（不得开局即关或永久忽略）');
  need('OPEN-GUARD', escapeBranchAt > 0 && armedCheckAt > escapeBranchAt &&
    /this\.escapeKeyBypassAt > 0 && now - this\.escapeKeyBypassAt <= SETTINGS_OVERLAY_ESCAPE_BYPASS_MS\) \{\n\s*this\.escapeKeyBypassAt = 0;\n\s*raw\(\);\n\s*return;\n\s*\}/.test(dispatch),
    'Escape 旁路必须在遮罩冷却判断之前直接回调 raw()（Escape 不受遮罩守卫影响）');

  // ── ESCAPE：两个 key 入口仍走 desktopDialogEscapeClose → onBackdropClose 并标旁路 ─────
  need('ESCAPE', overlay.includes("import { desktopDialogEscapeClose, desktopDialogPlainEscape } from './DesktopDialogKeyboard';") &&
    (overlayBuild.match(/if \(desktopDialogPlainEscape\(event\)\) \{\s*this\.escapeKeyBypassAt = Date\.now\(\);\s*\}\s*desktopDialogEscapeClose\(event, \(\): void => \{\s*this\.onBackdropClose\(\);\s*\}\);/g) ?? []).length >= 2 &&
    overlayBuild.includes('desktopDialogEscapeClose(event, (): void => {\n            this.onBackdropClose();\n          });'),
    'overlay 根 / 面板 Escape 必须在无修饰 Escape 命中时标记键盘旁路并保持 desktopDialogEscapeClose → onBackdropClose 锚点');

  // ── PANEL：遮罩只包 Blank；面板承载面是同级兄弟且不挂遮罩 onClick；面板关闭钮仍直连 closeSettings ──
  const maskStart = overlayBuild.indexOf('Row() {\n          Blank()\n        }');
  const panelGlassAt = overlayBuild.indexOf('// R42-1：设置面板底层玻璃');
  const maskBlock = maskStart >= 0 && panelGlassAt > maskStart ? overlayBuild.slice(maskStart, panelGlassAt) : '';
  need('PANEL', maskBlock.includes('.backgroundColor($r(\'app.color.desktop_settings_mask\'))') &&
    maskBlock.includes('.onClick((): void => {\n            this.onBackdropClose();\n          })') &&
    maskBlock.includes(".accessibilityLevel('no')") &&
    !maskBlock.includes('buildDesktopSettingsSurface'),
    '遮罩层必须保留全屏 mask + onClick 关闭锚点，且不得包住设置面板承载面（面板点击不得触发遮罩关闭）');
  const panelStackAt = overlayBuild.indexOf('Stack() {\n          buildDesktopSettingsSurface(this.params)\n        }');
  const panelOnKeyAt = panelStackAt >= 0 ? overlayBuild.indexOf('.onKeyEvent((event: KeyEvent): void => {', panelStackAt) : -1;
  const panelBlock = panelStackAt >= 0 && panelOnKeyAt > panelStackAt ? overlayBuild.slice(panelStackAt, panelOnKeyAt) : '';
  need('PANEL', panelBlock.length > 0 &&
    panelBlock.includes('.width(this.panelWidth)') &&
    panelBlock.includes('.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)') &&
    panelBlock.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    !panelBlock.includes('.onClick('),
    '面板承载面必须保持遮罩同级兄弟且不挂 onClick（面板内点击 / 关闭钮不能被遮罩守卫拦截）');
  need('PANEL', ws.includes('close: (): void => { this.closeSettings(true); },') &&
    ws.includes('onBackdropClose: (): void => { this.closeSettings(true); }') &&
    overlay.includes('buildDesktopSettingsSurface(this.params)') &&
    overlay.includes('onKeyEvent'),
    '面板自身关闭钮（params.close → closeSettings(true)）与工作台 onBackdropClose 接线必须保留，守卫只作用于遮罩 / Escape 入口');

  // ── MATERIAL：R42-1 双分支玻璃保留，不得回退 opaque 实底 ─────────────────────────────
  const matStart = overlayBuild.indexOf('if (this.panelMaterial !== undefined) {');
  const matElse = matStart >= 0 ? overlayBuild.indexOf('} else {', matStart) : -1;
  const matBranch = matStart >= 0 && matElse > matStart ? overlayBuild.slice(matStart, matElse) : '';
  const fallbackEnd = matElse >= 0 ? overlayBuild.indexOf('// 设置面板承载面', matElse) : -1;
  const fallbackBranch = matElse >= 0 && fallbackEnd > matElse ? overlayBuild.slice(matElse, fallbackEnd) : '';
  need('MATERIAL', overlay.includes("private readonly panelMaterial = settingsGlassMaterial($r('app.color.desktop_settings_glass_tint'));") &&
    matBranch.includes('.systemMaterial(this.panelMaterial)') &&
    !/\.backgroundColor\s*\(/.test(matBranch) && !/\.border(Width|Color)?\s*\(/.test(matBranch) &&
    !/\.shadow\s*\(/.test(matBranch) && !/\.backdropBlur\s*\(/.test(matBranch) &&
    fallbackBranch.includes(".backgroundColor($r('app.color.desktop_settings_glass_tint'))") &&
    fallbackBranch.includes('.backdropBlur(DESKTOP_MENU_BLUR)') &&
    fallbackBranch.includes('.shadow({') &&
    !overlayBuild.includes(".backgroundColor($r('app.color.desktop_settings_surface'))") &&
    !overlay.includes(".backgroundColor($r('app.color.desktop_settings_surface'))"),
    'R42-1 可见玻璃材质（THICK tinted systemMaterial）与 backdropBlur 半透明回退必须保留，不得回到不透明实底');

  // ── TOUCH-FOCUS：R39-2 透明预热 / 停放隔离与 R37 焦点锚点保留 ────────────────────────────
  const blockExpr = '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)';
  const blockCount = overlayBuild.split(blockExpr).length - 1;
  need('TOUCH-FOCUS', blockCount >= 3 &&
    !overlayBuild.includes('HitTestMode.None') &&
    !/HitTestMode\.None/.test(overlayCode) &&
    !/\.enabled\s*\(/.test(overlayCode) &&
    !/\.visibility\s*\(/.test(overlayCode) &&
    !/Visibility\.(None|Hidden)/.test(overlayCode) &&
    !/\.opacity\s*\(\s*0(\.0*)?\s*\)/.test(overlayCode),
    '透明预热 / 停放触摸隔离必须保持 3 处 BLOCK_DESCENDANTS，不得回退 HitTestMode.None / enabled(false) / Visibility / 常驻 opacity(0)');
  need('TOUCH-FOCUS', overlayBuild.includes('.opacity(this.overlayVisible() ? 1 : 0)') &&
    overlayBuild.includes('.focusable(this.overlayVisible())') &&
    overlayBuild.includes('.tabIndex(this.overlayVisible() ? 0 : -1)') &&
    overlayBuild.includes(".accessibilityLevel(this.overlayVisible() ? 'auto' : 'no-hide-descendants')") &&
    (overlayBuild.split('event.stopPropagation();').length - 1) >= 2 &&
    overlay.includes('private releaseOverlayFocus(): void {') &&
    overlay.includes('this.getUIContext().getFocusController().clearFocus();') &&
    overlay.includes('this.wasPresentedVisible = true;') &&
    overlay.includes('this.wasPresentedVisible = false;') &&
    overlay.includes('this.releaseOverlayFocus();'),
    'R39-2 透明态 focusable(false) / tabIndex(-1) / 读屏隔离 / stopPropagation / 停放 clearFocus 锚点回退');
  need('TOUCH-FOCUS', !/prewarm/i.test(overlayCode) && !/warm/i.test(overlayCode),
    'overlay 组件自身不得出现预热 / 停放定时器或轮询（守卫只用 Date.now 冷却，不引入定时器状态）');

  // ── SINGLE：方案 B 单 C 不被遮罩守卫改动 ───────────────────────────────────────────────
  need('SINGLE', !/ComponentContent/.test(overlayCode) && !/DesktopNativePluginSurface/.test(overlayCode) &&
    !/\bWeb\s*\(/.test(overlayCode) &&
    (overlay.match(/buildDesktopSettingsSurface\(this\.params\)/g) ?? []).length === 1,
    'overlay 不得新建 ComponentContent / 第二 C / 另挂 Web，仍只承载唯一 buildDesktopSettingsSurface');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧 opening click 即 close：删除冷却判断（打开同帧的遮罩点击立即关闭）',
      expect: /\[OPEN-GUARD\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    if (now - this.backdropGuardArmedAt < SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS) { return; }\n', '') }),
    },
    {
      name: '旧 backdrop always ignore：冷却判断后不再回调工作台（遮罩永久失效）',
      expect: /\[OPEN-GUARD\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    if (now - this.backdropGuardArmedAt < SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS) { return; }\n    raw();\n  }',
        '    if (now - this.backdropGuardArmedAt < SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS) { return; }\n    void raw;\n  }') }),
    },
    {
      name: '旧 Escape：去掉键盘旁路，Escape 被遮罩冷却误拦或关闭链路断',
      expect: /\[ESCAPE\]|\[OPEN-GUARD\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    if (this.escapeKeyBypassAt > 0 && now - this.escapeKeyBypassAt <= SETTINGS_OVERLAY_ESCAPE_BYPASS_MS) {\n      this.escapeKeyBypassAt = 0;\n      raw();\n      return;\n    }\n', '') }),
    },
    {
      name: '面板点关闭坏：面板承载面误挂遮罩 onClick（面板内点击被当外部关闭）',
      expect: /\[PANEL\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '        Stack() {\n          buildDesktopSettingsSurface(this.params)\n        }\n        .width(this.panelWidth)',
        '        Stack() {\n          buildDesktopSettingsSurface(this.params)\n        }\n        .onClick((): void => { this.onBackdropClose(); })\n        .width(this.panelWidth)') }),
    },
    {
      name: '旧材质回退：回退分支改回 desktop_settings_surface 不透明实底',
      expect: /\[MATERIAL\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        "            .backgroundColor($r('app.color.desktop_settings_glass_tint'))",
        "            .backgroundColor($r('app.color.desktop_settings_surface'))") }),
    },
    {
      name: '旧触摸焦点回退：overlay 根 focusable 常驻 true（透明停放仍可获焦）',
      expect: /\[TOUCH-FOCUS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    .focusable(this.overlayVisible())',
        '    .focusable(true)') }),
    },
    {
      name: '旧触摸隔离回退：遮罩命中退回 HitTestMode.None',
      expect: /\[TOUCH-FOCUS\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '.hitTestBehavior(this.overlayVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)',
        '.hitTestBehavior(HitTestMode.None)') }),
    },
    {
      name: '旧复用不刷新时间：scheduleFocus 不再刷新冷却起点（停放 / 预热复用实例立即关闭）',
      expect: /\[OPEN-GUARD\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    // R42-3：每次进入可见态（首挂 onAppear / @Prop shown 复用 watch）都刷新遮罩点击冷却起点。\n    this.armBackdropCloseGuard();\n    this.focusAttempts = 0;',
        '    this.focusAttempts = 0;') }),
    },
    {
      name: '旧关闭不撤防：shown 翻假未清除 armed（关闭动画 / 停放残留旧武装）',
      expect: /\[OPEN-GUARD\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        '    } else {\n      this.backdropGuardArmed = false;\n    }\n    this.applyPresentation();',
        '    }\n    this.applyPresentation();') }),
    },
    {
      name: '旧冷却过长：冷却常量超过 350ms 上限（遮罩接近永久禁用）',
      expect: /\[COOLDOWN\]/,
      mutate: (d) => ({ overlay: replaceOnce(d.overlay,
        'const SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS: number = 300;',
        'const SETTINGS_OVERLAY_BACKDROP_CLOSE_COOLDOWN_MS: number = 1200;') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      const base = { overlay: data.overlay, workspace: data.workspace };
      mutated = { ...base, ...arm.mutate(base) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = mutated.overlay !== data.overlay || mutated.workspace !== data.workspace;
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
      console.error(`BASELINE FAIL open-click-backdrop-r42：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL open-click-backdrop-r42：${fails.length} 条`);
    process.exitCode = 1;
  } else {
    console.log('PASS R42-3 设置 overlay 打开首击遮罩保护（shown 武装 + 300ms 冷却 / 复用刷新 / Escape 旁路不受影响 / 面板点击与关闭钮不受影响 / R42 玻璃 + R39 触摸焦点隔离保留）');
  }
}