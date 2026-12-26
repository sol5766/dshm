/** rc.4 Switch.module.css. Preserve the native Toggle, focus and control material. */
import { LengthMetrics } from '@kit.ArkUI';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_FOCUS_RING_WIDTH } from './DesktopSurfaceTokens';

/** Switch.module.css `.switch`: 36x20 capsule (`border-radius: 999px` -> 10vp). Shared by the track and the Toggle outline so focusBox follows the capsule. */
export const DESKTOP_GENERAL_SWITCH_RADIUS: number = 10;

export function desktopGeneralSwitchStyle(on: boolean): SwitchStyle {
  return {
    pointRadius: 8, trackBorderRadius: DESKTOP_GENERAL_SWITCH_RADIUS,
    pointColor: on ? $r('app.color.desktop_surface_label_primary_foreground') : $r('app.color.desktop_general_switch_thumb'),
    unselectedColor: $r('app.color.desktop_hairline_l3')
  };
}

let cachedSwitchFocusBox: FocusBoxStyle | undefined = undefined;

/** Switch.module.css places the focus ring 2 px outside the capsule; ArkUI draws focusBox around Toggle's own borderRadius outline. */
export function desktopGeneralSwitchFocusBox(): FocusBoxStyle {
  if (cachedSwitchFocusBox !== undefined) { return cachedSwitchFocusBox; }
  const shared: FocusBoxStyle = desktopFocusBox();
  cachedSwitchFocusBox = {
    strokeWidth: shared.strokeWidth,
    strokeColor: shared.strokeColor,
    margin: LengthMetrics.vp(DESKTOP_FOCUS_RING_WIDTH)
  };
  return cachedSwitchFocusBox;
}
