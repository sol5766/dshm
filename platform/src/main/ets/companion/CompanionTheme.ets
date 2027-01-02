/**
 * 共享 MOSS 伴随界面的主题令牌。
 *
 * 取值与 appstate/ui/HarmonyTheme 保持一致；platform 不能反向依赖 appstate，
 * 所以这里只保留伴随界面用到的语义角色（系统资源 + 应用外观色）。
 */
export class HarmonyColor {
  static readonly TEXT_PRIMARY: Resource = $r('sys.color.font_primary');
  static readonly TEXT_SECONDARY: Resource = $r('sys.color.font_secondary');
  static readonly TEXT_TERTIARY: Resource = $r('sys.color.font_tertiary');
  static readonly TEXT_EMPHASIZE: Resource = $r('sys.color.font_emphasize');
  static readonly SURFACE: Resource = $r('sys.color.background_primary');
  static readonly SURFACE_RAISED: Resource = $r('sys.color.background_secondary');
  static readonly SURFACE_TERTIARY: Resource = $r('sys.color.comp_background_tertiary');
  static readonly DIVIDER: Resource = $r('sys.color.comp_divider');
  static readonly BRAND: Resource = $r('sys.color.brand');
  static readonly WARNING: Resource = $r('sys.color.warning');
  static readonly ALERT: Resource = $r('sys.color.alert');
  static readonly CONFIRM: Resource = $r('sys.color.confirm');
  static readonly ON_BRAND_TEXT: Resource = $r('sys.color.font_on_primary');
  static readonly ON_BRAND_ICON: Resource = $r('sys.color.icon_on_primary');
  static readonly APP_ACCENT: string = '#FF2FB98A';
  static readonly APP_ACCENT_TINT: string = '#262FB98A';
}

export class HarmonyAppColor {
  static textPrimary(dark: boolean): string {
    return dark ? '#FFF1F1F1' : '#FF1A1A1A';
  }

  static textSecondary(dark: boolean): string {
    return dark ? '#FF9C9C9C' : '#FF666666';
  }

  static textFaint(dark: boolean): string {
    return dark ? '#FF7A7A7A' : '#FF999999';
  }

  static groupSurface(dark: boolean): string {
    return dark ? '#14FFFFFF' : '#0D000000';
  }

  static divider(dark: boolean): string {
    return dark ? '#26FFFFFF' : '#FFE6E6E6';
  }

  static surface(dark: boolean): string {
    return dark ? '#F71C1C1E' : '#F7FFFFFF';
  }

  static surfaceBorder(dark: boolean): string {
    return dark ? '#26FFFFFF' : '#80FFFFFF';
  }

  static shadow(): string {
    return '#33000000';
  }

  static error(): string {
    return '#FFCC3333';
  }
}
