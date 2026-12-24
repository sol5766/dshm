/** rc.4 Switch.module.css. Preserve the native Toggle, focus and control material. */
export function desktopGeneralSwitchStyle(on: boolean): SwitchStyle {
  return {
    pointRadius: 8, trackBorderRadius: 10,
    pointColor: on ? $r('app.color.desktop_surface_label_primary_foreground') : $r('app.color.desktop_general_switch_thumb'),
    unselectedColor: $r('app.color.desktop_hairline_l3')
  };
}
