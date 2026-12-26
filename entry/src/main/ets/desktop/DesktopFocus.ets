/**
 * 共享键盘焦点环（对齐随包 WebUI `dsh-client-ui-theme/src/styles/focus.css:2-13`）。
 *
 * WebUI 规则：
 *  - `--dsw-focus-ring-width: 2px`（`:3`），`:focus-visible` 描边色取
 *    `--dsw-alias-state-business-primary`（`:10-13`）；
 *  - 各控件自带 `outline-offset: -2px`，即 2px 环压在控件内缘，不遮文字/图标、不改布局；
 *  - `html[data-input-modality='pointer']` 时非 `:read-write` 控件不画环（`:15-21`）。
 *
 * 原生用公开的 `focusBox` 表达同一几何：2px 描边 + 负 margin 内缩；指针抑制由
 * `focusOnTouch(false)` 承担（触摸/点击不触发焦点，Tab 键盘导航仍由 ArkUI 画环）。
 * ArkUI 没有公开的输入模态查询，控件级 `focusOnTouch(false)` 是当前可选的最接近语义：
 * 不会吞掉键盘焦点，也不在指针交互后常驻焦点环。
 *
 * 用法（Button / MenuItem 等通用属性链）：
 *   `.focusBox(desktopFocusBox()).focusOnTouch(false)`
 */
import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';
import { DESKTOP_FOCUS_RING_WIDTH } from './DesktopSurfaceTokens';

/** WebUI `outline-offset: -2px`：环向控件内侧收，避免贴边外溢改变布局占位。 */
export const DESKTOP_FOCUS_RING_INSET: number = -DESKTOP_FOCUS_RING_WIDTH;

/** 焦点环几何与取色常量：全部接入控件共享同一份不可变对象，避免每次属性刷新都重建度量对象。 */
let cachedFocusBox: FocusBoxStyle | undefined = undefined;

/** 2px `state-business-primary` 内缩焦点环；所有首批接入控件共用这一份几何与取色。 */
export function desktopFocusBox(): FocusBoxStyle {
  if (cachedFocusBox !== undefined) { return cachedFocusBox; }
  cachedFocusBox = {
    strokeWidth: LengthMetrics.vp(DESKTOP_FOCUS_RING_WIDTH),
    // FocusBoxStyle.strokeColor 要求 ColorMetrics，不能直接传 Resource（构建期类型错误）。
    strokeColor: ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary')),
    margin: LengthMetrics.vp(DESKTOP_FOCUS_RING_INSET)
  };
  return cachedFocusBox;
}

/**
 * R271：WebUI outline Button 的 `:focus-visible` 为 2px `state-business-primary`、offset 0，
 * 环压在控件外沿；复用通用环的宽度/取色度量，仅把内缩 margin 改为 0，并缓存这一不可变对象。
 */
let cachedOutlineFocusBox: FocusBoxStyle | undefined = undefined;

export function outlineFocusBox(): FocusBoxStyle {
  if (cachedOutlineFocusBox !== undefined) { return cachedOutlineFocusBox; }
  const shared: FocusBoxStyle = desktopFocusBox();
  cachedOutlineFocusBox = {
    strokeWidth: shared.strokeWidth,
    strokeColor: shared.strokeColor,
    margin: LengthMetrics.vp(0)
  };
  return cachedOutlineFocusBox;
}