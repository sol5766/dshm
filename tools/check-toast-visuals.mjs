#!/usr/bin/env node
/**
 * 门禁：Toast 图标色 / 入场动画 / 视口宽度约束 / 额度提示按钮（2026-12-16 第 5 轮 任务 19b）。
 *
 * 真源（dsh-core-0.3.0-rc.2+dshm.40）：
 *   · dsh-client-ui-primitives/src/client/Toast.module.css
 *       :23 `max-width: min(640px, calc(100vw - 48px))`；:24 padding 12px 16px；:25 radius-lg 16
 *       :35-37 `dsh-toast-in 160ms ease-out` + `dsh-toast-fade 1000ms ease ...`
 *       :40-45 `.icon` color state-warn-label（#DD8629）；:47-49 `.icon.success` state-success-primary（#22C55E）
 *       :77-87 `dsh-toast-in` opacity 0→1、translateY -6px→0；:96-101 reduced-motion 跳过位移
 *   · dsh-client-ui-theme/src/styles/design-platform.css
 *       :294 / :449 state-success-primary = green-500 #22C55E（亮暗同色）
 *       :297 / :452 state-warn-label = amber-600 #DD8629（亮暗同色）
 *       :198 / :353 border-l3 12% 黑 / 16% 白（desktop_hairline_l3）
 *       :245 / :400 interactive-bg-hover = desktop_surface_hover
 *   · dsh-client-ui-settings-account/src/client/AccountQuotaNotice.tsx:42-46
 *       footer = `<Button variant="outline">取消</Button><Button variant="primary">充值</Button>`；
 *       :89 降级 Toast 图标 18px warning。
 *   · dsh-client-ui-primitives/src/client/Button.module.css
 *       :3-19 `.button`（14/22、padding 0 14、radius-md 12）；:23-25 `.md` height 36；
 *       :56-65 `.outline` 0.5px border-l3；:63-66 `.outline:hover` interactive-bg-hover。
 *   · dsh-client-ui-theme/src/styles/gradient-shadow-text.css:8-9 `--dsw-shadow-lv3`
 *       （原生 ShadowStyle.OUTER_DEFAULT_MD 为已知平台近似，本门禁仅锁不回退）。
 *
 * 说明：两枚状态 SVG 亮/暗固有色不同且 dark/media 副本不在本轮授权改动范围，
 * 组件用 `.colorFilter(状态令牌)` 着色以在亮/暗两档都得到状态色；base SVG 仍统一为令牌色。
 *
 * 用法：node tools/check-toast-visuals.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  toast: 'entry/src/main/ets/desktop/DesktopSessionFeedbackToast.ets',
  quota: 'entry/src/main/ets/desktop/DesktopQuotaNotice.ets',
  warningSvg: 'entry/src/main/resources/base/media/dsh_quota_warning_outline.svg',
  checkSvg: 'entry/src/main/resources/base/media/dsh_remote_feedback_check.svg',
};

function sliceUntil(text, anchor, stopAnchors) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  let end = text.length;
  for (const stop of stopAnchors) {
    const next = text.indexOf(stop, at + anchor.length);
    if (next >= 0 && next < end) { end = next; }
  }
  return text.slice(at, end);
}

function strokes(svg) {
  return [...svg.matchAll(/stroke="#([0-9A-Fa-f]{3,8})"/g)].map((m) => '#' + m[1].toUpperCase());
}

export function judge(sources) {
  const problems = [];
  const { toast, quota, warningSvg, checkSvg } = sources;

  /* ── 1. 两枚状态图标：统一为 WebUI 状态色（亮/暗同色），不留旧固有色 ── */
  const warnStrokes = strokes(warningSvg);
  if (warnStrokes.length < 3 || warnStrokes.some((c) => c !== '#DD8629')) {
    problems.push(`预警图标描边不是统一的 #DD8629（state-warn-label，design-platform.css:297/:452）：${warnStrokes.join(',')}`);
  }
  if (/#A26213/i.test(warningSvg)) {
    problems.push('预警图标仍烘死旧色 #A26213');
  }
  if (!/<svg[^>]*fill="none"/.test(warningSvg) || /<svg[^>]*fill="#/.test(warningSvg)) {
    problems.push('预警图标必须是 fill="none" 描线图标（不得改实心剪影）');
  }
  const checkStrokes = strokes(checkSvg);
  if (checkStrokes.length < 2 || checkStrokes.some((c) => c !== '#22C55E')) {
    problems.push(`成功图标描边不是统一的 #22C55E（state-success-primary，design-platform.css:294/:449）：${checkStrokes.join(',')}`);
  }
  if (/#23854A/i.test(checkSvg)) {
    problems.push('成功图标仍烘死旧色 #23854A');
  }
  if (!/<svg[^>]*fill="none"/.test(checkSvg) || /<svg[^>]*fill="#/.test(checkSvg)) {
    problems.push('成功图标必须是 fill="none" 描线图标（不得改实心剪影）');
  }

  /* ── 2. 反馈 Toast 入场：160ms ease-out，opacity 0→1，translateY -6→0，减少动效跳过 ── */
  if (!/DESKTOP_FEEDBACK_ENTER_MS: number = 160;/.test(toast)) {
    problems.push('反馈 Toast 入场时长常量不是 160ms（Toast.module.css:36）');
  }
  if (!/DESKTOP_FEEDBACK_ENTER_OFFSET: number = 6;/.test(toast)) {
    problems.push('反馈 Toast 入场上移量常量不是 6（Toast.module.css:80）');
  }
  if (!/@State private noticeOpacity: number = 0;/.test(toast)) {
    problems.push('反馈 Toast 初始透明度不是 0（入场应从 opacity:0 开始）');
  }
  if (!/@State private noticeOffsetY: number = -DESKTOP_FEEDBACK_ENTER_OFFSET;/.test(toast)) {
    problems.push('反馈 Toast 初始位移不是 -6（Toast.module.css:80）');
  }
  const playEnter = sliceUntil(toast, 'private playEnter(): void {', ['\n  private ']);
  if (playEnter.length === 0) {
    problems.push('找不到 FeedbackToast.playEnter');
  } else {
    if (!/duration: DESKTOP_FEEDBACK_ENTER_MS, curve: Curve\.EaseOut/.test(playEnter)) {
      problems.push('反馈 Toast 入场不是 160ms ease-out（Toast.module.css:36）');
    }
    if (!/this\.noticeOpacity = 1;/.test(playEnter) || !/this\.noticeOffsetY = 0;/.test(playEnter)) {
      problems.push('反馈 Toast 入场未把透明度收到 1、位移收到 0（Toast.module.css:84-85）');
    }
    if (!/this\.reduceMotion\(\)/.test(playEnter)) {
      problems.push('反馈 Toast 入场未遵循系统减少动效（Toast.module.css:96-101）');
    }
  }
  const reduceMotion = sliceUntil(toast, 'private reduceMotion(): boolean {', ['\n  private ']);
  if (!/accessibility\.isAnimationReduceEnabledSync\(\)/.test(reduceMotion)) {
    problems.push('反馈 Toast 的减少动效判定没有读 accessibility.isAnimationReduceEnabledSync()');
  }
  const toastTail = sliceUntil(toast, 'build() {', ['\n}']);
  if (toastTail.length === 0) {
    problems.push('找不到 DesktopSessionFeedbackToast.build');
  } else {
    if (!/\.translate\(\{ y: this\.noticeOffsetY \}\)/.test(toastTail)) {
      problems.push('反馈 Toast 根节点缺少 translate({ y: this.noticeOffsetY }) 入场位移');
    }
    if (!/\.onAppear\(\(\): void => \{ this\.playEnter\(\); \}\)/.test(toastTail)) {
      problems.push('反馈 Toast 根节点 onAppear 未触发起始入场 playEnter()');
    }
    if (!/\.opacity\(this\.noticeOpacity\)/.test(toastTail)) {
      problems.push('反馈 Toast 透明度绑定被移除');
    }
    if (!/\.shadow\(ShadowStyle\.OUTER_DEFAULT_MD\)/.test(toastTail)) {
      problems.push('反馈 Toast 的既有平台阴影近似被移除（不应改写 ShadowStyle）');
    }
  }
  if (!/import \{ window \} from '@kit\.ArkUI';/.test(toast) ||
    !/this\.getUIContext\(\)\.animateTo\(\{ duration: DESKTOP_FEEDBACK_FADE_MS, curve: Curve\.Ease \}/.test(toast)) {
    problems.push('反馈 Toast 保留的 1000ms ease 淡出或窗口测量导入被回退');
  }
  const toastAnnounce = sliceUntil(toast, 'private announceFeedback(): void {', ['\n  private ']);
  if (!/new accessibility\.EventInfo\('announceForAccessibility',/.test(toastAnnounce) ||
    !/accessibility\.sendAccessibilityEvent\(event\)/.test(toastAnnounce)) {
    problems.push('反馈 Toast 的 AccessibilityKit 打断式播报被回退');
  }

  /* ── 3. 图标着色：两组件均用状态令牌 colorFilter，保证亮/暗两档状态色 ── */
  if (!/\.colorFilter\(this\.problem \? \$r\('app\.color\.desktop_state_warn_label'\) :\s*\n?\s*\$r\('app\.color\.desktop_state_success_primary'\)\)/.test(toast)) {
    problems.push('反馈 Toast 图标未按状态取 warn-label / success-primary colorFilter（Toast.module.css:40-49）');
  }
  const quotaToast = sliceUntil(quota, 'export struct DesktopQuotaToast', ['\nexport struct DesktopAccountQuotaDialog']);
  if (quotaToast.length === 0) {
    problems.push('找不到 DesktopQuotaToast');
  } else {
    if (!/\.colorFilter\(\$r\('app\.color\.desktop_state_warn_label'\)\)/.test(quotaToast)) {
      problems.push('额度 Toast 预警图标未取 warn-label colorFilter（Toast.module.css:40-45）');
    }
    if (!/\.transition\(TransitionEffect\.OPACITY\.animation\(\{ duration: 160, curve: Curve\.EaseOut \}\)\)/.test(quotaToast) ||
      !/\.animation\(\{ duration: DESKTOP_QUOTA_TOAST_FADE_MS, curve: Curve\.Ease \}\)/.test(quotaToast)) {
      problems.push('额度 Toast 的 160ms ease-out 入场 / 1000ms ease 淡出被回退');
    }
    if (!/new accessibility\.EventInfo\('announceForAccessibility',/.test(quotaToast) ||
      !/accessibility\.sendAccessibilityEvent\(event\)/.test(quotaToast)) {
      problems.push('额度 Toast 的 AccessibilityKit 播报被回退');
    }
  }

  /* ── 4. 宽度约束：反馈 Toast 与额度 Toast 均走 min(640, 视口-48)，异常回退 640 ── */
  for (const [name, full, body, prefix] of [
    ['反馈 Toast', toast, toast, 'DESKTOP_FEEDBACK_TOAST'],
    ['额度 Toast', quota, quotaToast, 'DESKTOP_QUOTA_TOAST'],
  ]) {
    const maxConst = new RegExp(`${prefix}_MAX_WIDTH: number = 640;`);
    const insetConst = new RegExp(`${prefix}_VIEWPORT_INSET: number = 48;`);
    if (!maxConst.test(full) || !insetConst.test(full)) {
      problems.push(`${name}最大宽常量不是 640 / 视口内缩 48（Toast.module.css:23）`);
    }
    if (!/if \(!name\) \{ return; \}[\s\S]{0,160}?ui\.px2vp\(window\.findWindow\(name\)\.getWindowProperties\(\)\.windowRect\.width\)/.test(body)) {
      problems.push(`${name}没有取窗口视口宽换算 vp（windowRect.width + px2vp）`);
    }
    const minRe = new RegExp(`Math\\.max\\(1, Math\\.min\\(${prefix}_MAX_WIDTH,\\s*\\n?\\s*viewportWidth - ${prefix}_VIEWPORT_INSET\\)\\)`);
    if (!minRe.test(body)) {
      problems.push(`${name}最大宽没有按 min(640, 视口-48) 夹取（Toast.module.css:23）`);
    }
    if (!/@State private toastMaxWidth: number = (?:DESKTOP_FEEDBACK|DESKTOP_QUOTA)_TOAST_MAX_WIDTH;/.test(body)) {
      problems.push(`${name}缺少视口宽度状态（异常时应保持 640 回退）`);
    }
    if (!/\.constraintSize\(\{ maxWidth: this\.toastMaxWidth \}\)/.test(body)) {
      problems.push(`${name}未把 maxWidth 绑定到 toastMaxWidth`);
    }
    if (/\.constraintSize\(\{ maxWidth: 640 \}\)/.test(body)) {
      problems.push(`${name}仍把 maxWidth 写死 640（未跟随视口收窄）`);
    }
  }
  if (!/@State private toastMaxWidth: number = DESKTOP_QUOTA_TOAST_MAX_WIDTH;/.test(quotaToast)) {
    problems.push('额度 Toast 初始最大宽不是回退常量 640');
  }
  if (!/if \(!name\) \{ return; \}[\s\S]{0,160}?ui\.px2vp\(window\.findWindow\(name\)\.getWindowProperties\(\)\.windowRect\.width\)/.test(toast)) {
    problems.push('反馈 Toast 丢失窗口视口测量（异常回退 640）');
  }

  /* ── 5. 额度弹窗按钮：圆角 12、outline l3 + hover wash、保留主按钮/无障碍/回调 ── */
  const dialog = sliceUntil(quota, 'export struct DesktopAccountQuotaDialog', []);
  if (dialog.length === 0) {
    problems.push('找不到 DesktopAccountQuotaDialog');
  } else {
    if (!/@State private cancelHovered: boolean = false;/.test(dialog)) {
      problems.push('额度弹窗缺少 cancelHovered 状态（取消钮无法显式切换 hover 底）');
    }
    const topUpStart = dialog.indexOf("Button($r('app.string.desktop_account_quota_top_up')");
    const topUp = topUpStart >= 0 ? dialog.slice(topUpStart) : '';
    if (!/\.borderRadius\(Radius\.M\)/.test(topUp)) {
      problems.push('充值主按钮 radius-md 12 被回退');
    }
    if (!/type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.NORMAL/.test(topUp)) {
      problems.push('充值主按钮应为 NORMAL + 显式 token（R12-1 #16：不得回退系统蓝 EMPHASIZED）');
    }
    if (/ButtonStyleMode\.EMPHASIZED/.test(dialog)) {
      problems.push('额度弹窗不得再用 EMPHASIZED（R12-1 #16：WebUI primary = label-primary 实底）');
    }
    if (!/\.backgroundColor\(this\.topUpHovered \? \$r\('app\.color\.desktop_approval_primary_hover'\) :\s*\n?\s*\$r\('app\.color\.desktop_surface_label_primary'\)\)/.test(topUp)
      || !/\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/.test(topUp)) {
      problems.push('充值主按钮底色/前景未对齐 label-primary + button-primary-hover + label-primary-foreground');
    }
    if (!/\.onHover\(\(hovered: boolean\): void => \{ this\.topUpHovered = hovered; \}\)/.test(topUp)
      || !/\.hoverEffect\(HoverEffect\.None\)/.test(topUp)) {
      problems.push('充值主按钮 hover 应为受控 topUpHovered + HoverEffect.None');
    }
    if (!/\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\.onClick\(this\.onTopUp\)/.test(topUp)) {
      problems.push('充值主按钮的焦点 / 回调被回退');
    }
    const cancel = sliceUntil(dialog, ".key('desktopAccountQuotaCancel')", [".key('desktopAccountQuotaTopUp')"]);
    if (cancel.length === 0) {
      problems.push('找不到额度弹窗取消钮 desktopAccountQuotaCancel');
    } else {
      if (!/\.border\(\{ width: 0\.5, radius: Radius\.M, color: \$r\('app\.color\.desktop_hairline_l3'\) \}\)/.test(cancel)) {
        problems.push('取消钮描边不是 0.5px border-l3 + radius-md 12（Button.module.css:56-60）');
      }
      if (!/\.backgroundColor\(this\.cancelHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/.test(cancel)) {
        problems.push('取消钮 hover 底不是 desktop_surface_hover（Button.module.css:63-66）');
      }
      if (!/\.hoverEffect\(HoverEffect\.None\)/.test(cancel) || /hoverEffect\(HoverEffect\.Auto\)/.test(cancel)) {
        problems.push('取消钮必须关闭系统 hoverEffect(Auto) 叠层');
      }
      if (!/\.onHover\(\(hovered: boolean\): void => \{ this\.cancelHovered = hovered; \}\)/.test(cancel)) {
        problems.push('取消钮缺少 onHover 状态切换');
      }
      if (!/\.height\(36\)\.padding\(\{ left: 14, right: 14 \}\)/.test(cancel) || !/\.focusOnTouch\(false\)\.onClick\(this\.onDismiss\)/.test(cancel)) {
        problems.push('取消钮 36 高 / 内距 14 / 焦点 / 回调被回退');
      }
      if (/workspace_border/.test(cancel)) {
        problems.push('取消钮仍用 workspace_border（应为 desktop_hairline_l3）');
      }
      if (/radius: 8/.test(cancel) || /Radius\.S/.test(cancel)) {
        problems.push('取消钮圆角回退为 8（应为 Radius.M 12）');
      }
    }
    for (const [label, re] of [
      ['充值钮 36 高 / 内距 14', /\.key\('desktopAccountQuotaTopUp'\)\.height\(36\)\.padding\(\{ left: 14, right: 14 \}\)/],
      ['弹窗 key', /\.key\('desktopAccountQuotaDialog'\)/],
      ['标题键', /\.key\('desktopAccountQuotaTitle'\)/],
      ['描述键', /\.key\('desktopAccountQuotaDescription'\)/],
      ['关闭钮键', /\.key\('desktopAccountQuotaClose'\)/],
      ['关闭钮无障碍名', /\.accessibilityText\(\$r\('app\.string\.a11y_close_quota_notice'\)\)/],
      ['ALERT_DIALOG 角色', /\.accessibilityRole\(AccessibilityRoleType\.ALERT_DIALOG\)/],
      ['取消回调', /\.onClick\(this\.onDismiss\)/],
      ['充值回调', /\.onClick\(this\.onTopUp\)/],
    ]) {
      if (!re.test(dialog)) { problems.push('额度弹窗回退：' + label); }
    }
    if (/workspace_border/.test(dialog)) {
      problems.push('额度弹窗仍引用 workspace_border（应统一为 desktop_hairline_l3）');
    }
  }
  if (!/shadow\(ShadowStyle\.OUTER_DEFAULT_MD\)/.test(quotaToast)) {
    problems.push('额度 Toast 的既有平台阴影近似被移除（不应改写 ShadowStyle）');
  }

  return problems;
}

export function loadSources(root = ROOT) {
  return {
    toast: readFileSync(join(root, FILES.toast), 'utf8'),
    quota: readFileSync(join(root, FILES.quota), 'utf8'),
    warningSvg: readFileSync(join(root, FILES.warningSvg), 'utf8'),
    checkSvg: readFileSync(join(root, FILES.checkSvg), 'utf8'),
  };
}

function mutate(sources, file, from, to) {
  assert.ok(sources[file].includes(from), `变异锚点不存在：${file} :: ${from}`);
  return { ...sources, [file]: sources[file].replace(from, to) };
}

function selfTest(sources) {
  const arms = [
    ['预警图标回旧色 #A26213', () => ({
      ...sources,
      warningSvg: sources.warningSvg.replace(/#DD8629/g, '#A26213'),
    })],
    ['预警图标只用一半状态色', () => mutate(sources, 'warningSvg',
      'stroke="#DD8629"></path><path vector-effect="non-scaling-stroke" d="M8 10.708V11.708" stroke="#DD8629"',
      'stroke="#DD8629"></path><path vector-effect="non-scaling-stroke" d="M8 10.708V11.708" stroke="#E9AD51"')],
    ['成功图标回旧色 #23854A', () => ({
      ...sources,
      checkSvg: sources.checkSvg.replace(/#22C55E/g, '#23854A'),
    })],
    ['反馈 Toast 丢入场时长', () => mutate(sources, 'toast',
      'DESKTOP_FEEDBACK_ENTER_MS: number = 160;', 'DESKTOP_FEEDBACK_ENTER_MS: number = 0;')],
    ['反馈 Toast 入场曲线回 Linear', () => mutate(sources, 'toast',
      'duration: DESKTOP_FEEDBACK_ENTER_MS, curve: Curve.EaseOut',
      'duration: DESKTOP_FEEDBACK_ENTER_MS, curve: Curve.Linear')],
    ['反馈 Toast 初始 opacity 回 1', () => mutate(sources, 'toast',
      '@State private noticeOpacity: number = 0;', '@State private noticeOpacity: number = 1;')],
    ['反馈 Toast 丢掉 -6 初始位移', () => mutate(sources, 'toast',
      '@State private noticeOffsetY: number = -DESKTOP_FEEDBACK_ENTER_OFFSET;',
      '@State private noticeOffsetY: number = 0;')],
    ['反馈 Toast 丢掉 onAppear 触发起始入场', () => mutate(sources, 'toast',
      '\n      .onAppear((): void => { this.playEnter(); })', '')],
    ['反馈 Toast 丢掉 translate 绑定', () => mutate(sources, 'toast',
      '\n      .translate({ y: this.noticeOffsetY })', '')],
    ['反馈 Toast 丢掉减少动效分支', () => mutate(sources, 'toast',
      'if (this.reduceMotion()) {', 'if (false) {')],
    ['反馈 Toast 减少动效判定回 false', () => mutate(sources, 'toast',
      'return accessibility.isAnimationReduceEnabledSync();', 'return false;')],
    ['反馈 Toast 丢掉图标 colorFilter', () => mutate(sources, 'toast',
      ".colorFilter(this.problem ? $r('app.color.desktop_state_warn_label') :\n          $r('app.color.desktop_state_success_primary'))\n", '')],
    ['反馈 Toast 图标色回旧橙/旧绿', () => mutate(sources, 'toast',
      "$r('app.color.desktop_state_success_primary'))", "$r('app.color.workspace_action'))")],
    ['额度 Toast 图标丢掉 colorFilter', () => mutate(sources, 'quota',
      "\n          .colorFilter($r('app.color.desktop_state_warn_label'))", '')],
    ['额度 Toast maxWidth 写死 640', () => mutate(sources, 'quota',
      '.constraintSize({ maxWidth: this.toastMaxWidth })', '.constraintSize({ maxWidth: 640 })')],
    ['额度 Toast 丢掉视口测量', () => mutate(sources, 'quota',
      'ui.px2vp(window.findWindow(name).getWindowProperties().windowRect.width)',
      '640')],
    ['额度 Toast 丢掉 min 夹取', () => mutate(sources, 'quota',
      'Math.max(1, Math.min(DESKTOP_QUOTA_TOAST_MAX_WIDTH,\n          viewportWidth - DESKTOP_QUOTA_TOAST_VIEWPORT_INSET))',
      'DESKTOP_QUOTA_TOAST_MAX_WIDTH')],
    ['额度 Toast 内缩回 32', () => mutate(sources, 'quota',
      'DESKTOP_QUOTA_TOAST_VIEWPORT_INSET: number = 48;', 'DESKTOP_QUOTA_TOAST_VIEWPORT_INSET: number = 32;')],
    ['取消钮圆角回 8', () => mutate(sources, 'quota',
      '.border({ width: 0.5, radius: Radius.M, color: $r(\'app.color.desktop_hairline_l3\') })',
      '.border({ width: 0.5, radius: 8, color: $r(\'app.color.desktop_hairline_l3\') })')],
    ['取消钮描边回 workspace_border', () => mutate(sources, 'quota',
      ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })",
      ".border({ width: 0.5, radius: Radius.M, color: $r('app.color.workspace_border') })")],
    ['取消钮 hover 底回透明', () => mutate(sources, 'quota',
      "this.cancelHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent",
      'Color.Transparent')],
    ['取消钮 hoverEffect 回 Auto', () => mutate(sources, 'quota',
      '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)')],
    ['取消钮丢掉 onHover', () => mutate(sources, 'quota',
      '\n          .onHover((hovered: boolean): void => { this.cancelHovered = hovered; })', '')],
    ['主按钮圆角回 Radius.S', () => mutate(sources, 'quota',
      '.borderRadius(Radius.M)\n          .backgroundColor(this.topUpHovered',
      '.borderRadius(Radius.S)\n          .backgroundColor(this.topUpHovered')],
    ['主按钮回系统 EMPHASIZED 蓝', () => mutate(sources, 'quota',
      'type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL\n        })\n          .key(\'desktopAccountQuotaTopUp\')',
      'type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED\n        })\n          .key(\'desktopAccountQuotaTopUp\')')],
    ['主按钮 hover 底回透明', () => mutate(sources, 'quota',
      'this.topUpHovered ? $r(\'app.color.desktop_approval_primary_hover\') :',
      'this.topUpHovered ? Color.Transparent :')],
    ['主按钮丢掉回调', () => mutate(sources, 'quota',
      '.onClick(this.onTopUp)', '')],
    ['弹窗丢掉 ALERT_DIALOG 角色', () => mutate(sources, 'quota',
      '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)', '')],
    ['额度 Toast 丢掉播报', () => mutate(sources, 'quota',
      "accessibility.sendAccessibilityEvent(event).catch((): void => {});", '')],
  ];
  let bad = 0;
  for (const [name, run] of arms) {
    const problems = judge(run());
    console.log(`  ${problems.length ? '通过' : '失败'}：${name}（${problems.length} 项命中）`);
    if (!problems.length) { bad++; }
  }
  return bad;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sources = loadSources();
  const problems = judge(sources);
  console.log('== Toast 图标色 / 入场 / 视口宽度 / 额度弹窗按钮 ==');
  for (const problem of problems) { console.error('失败：' + problem); }
  const bad = process.argv.includes('--self-test') ? selfTest(sources) : 0;
  if (problems.length || bad) { process.exit(1); }
  console.log('通过：两枚状态 SVG 状态色、反馈 Toast 160ms ease-out 入场与减少动效、'
    + '反馈/额度 Toast min(640, vw-48) 宽度约束、额度弹窗按钮 radius 12 / border-l3 / hover wash 与不回退项均已对齐。');
}