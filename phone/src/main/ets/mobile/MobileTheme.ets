/**
 * 手机原生界面主题与交互 token。
 * 从 MobileShell.ets 拆出：承载明暗两套配色、统一按压缩放与圆角取值，
 * 以及会话页顶部控件的系统跟手材质。
 */
import { uiMaterial } from '@kit.ArkUI';
import { tintedMaterial } from 'platform';

let nativeDarkValue: boolean = false;

/** 同步当前全局主题是否为深色（由 MobileShell 监听系统外观时调用）。 */
export function setNativeDark(dark: boolean): void {
  nativeDarkValue = dark;
}

/** 当前全局主题是否为深色。 */
export function isNativeDark(): boolean {
  return nativeDarkValue;
}

/** 统一交互与圆角 token：避免各页面按压缩放和圆角取值各自漂移。 */
export const PRESS_SCALE_SMALL: number = 0.96;
export const PRESS_SCALE_ROW: number = 0.98;
export const RADIUS_CARD: number = 22;
export const RADIUS_TILE: number = 16;
export const RADIUS_PILL: number = 14;

/** 会话页顶部控件的系统跟手光晕色：深色用中性灰、浅色用白，贴近原生标题栏按钮的淡淡反馈。 */
export function topControlLightColor(dark: boolean): string {
  return dark ? '#808080' : '#FFFFFF';
}

/** 会话/归档切换段的选中滑块材质；未选中项返回 undefined 不挂材质。 */
export function sessionSegmentMaterial(active: boolean, dark: boolean): uiMaterial.ImmersiveMaterial | undefined {
  if (!active) {
    return undefined;
  }
  return tintedMaterial('thick', true, dark ? '#80000000' : '#CCFFFFFF', true, topControlLightColor(dark));
}

/**
 * 原生界面主题色板：明亮/暗黑两套，由主题模式解析后的 nativeDarkValue 实时取值。
 * 暗黑模式使用纯黑 OLED 背景（#000000）+ 中性深灰表面，避免蓝灰/藏青色调。
 */
export class Light {
  static get BG(): string { return nativeDarkValue ? '#000000' : '#F4F5F8'; }
  static get SURFACE(): string { return nativeDarkValue ? '#14151A' : '#FFFFFF'; }
  static get SURFACE_ALT(): string { return nativeDarkValue ? '#1D1F26' : '#F3F5F9'; }
  static get ACCENT(): string { return nativeDarkValue ? '#7AA7FF' : '#2A5CE6'; }
  static get ACCENT_DARK(): string { return nativeDarkValue ? '#4F7FE0' : '#1E46BE'; }
  static get BUBBLE(): string { return nativeDarkValue ? '#2F5BD8' : '#2A5CE6'; }
  static get ACCENT_SOFT(): string { return nativeDarkValue ? '#182130' : '#EDF2FA'; }
  static get ON_ACCENT(): string { return nativeDarkValue ? '#0B1220' : '#FFFFFF'; }
  static get PRESS_BG(): string { return nativeDarkValue ? '#14FFFFFF' : '#0D000000'; }
  static get ACCENT_SOFT_2(): string { return nativeDarkValue ? '#12161E' : '#F6F8FC'; }
  static get TEXT(): string { return nativeDarkValue ? '#F4F5F7' : '#12151B'; }
  static get TEXT_SECONDARY(): string { return nativeDarkValue ? '#A0A6B2' : '#5B6475'; }
  static get TEXT_TERTIARY(): string { return nativeDarkValue ? '#8A91A0' : '#687184'; }
  static get BORDER(): string { return nativeDarkValue ? '#262832' : '#E7EAF0'; }
  static get DIVIDER(): string { return nativeDarkValue ? '#1F2129' : '#EEF1F5'; }
  static get SUCCESS(): string { return nativeDarkValue ? '#57C99A' : '#1F7A4A'; }
  static get SUCCESS_SOFT(): string { return nativeDarkValue ? '#12291F' : '#EAF6EF'; }
  static get WARNING(): string { return nativeDarkValue ? '#F2A45E' : '#A85310'; }
  static get WARNING_SOFT(): string { return nativeDarkValue ? '#2B2116' : '#FFF4E8'; }
  static get WARNING_BORDER(): string { return nativeDarkValue ? '#3E3021' : '#F3DDC4'; }
  static get DANGER(): string { return nativeDarkValue ? '#FF7A70' : '#C03424'; }
  static get DANGER_SOFT(): string { return nativeDarkValue ? '#2B1716' : '#FCEEEC'; }
  static get SHADOW(): string { return nativeDarkValue ? '#4D000000' : '#120F172A'; }
  static get SHADOW_SOFT(): string { return nativeDarkValue ? '#26000000' : '#0A0F172A'; }
  static get BACKDROP(): string { return nativeDarkValue ? '#99000000' : '#40182431'; }
  static get CARD(): string { return nativeDarkValue ? '#E616171C' : '#F2FFFFFF'; }
  static get CARD_BORDER(): string { return nativeDarkValue ? '#26FFFFFF' : '#E6FFFFFF'; }
  static get CARD_STRONG(): string { return nativeDarkValue ? '#EB1A1C22' : '#F7FFFFFF'; }
  static get TOOLBAR_BG(): string { return nativeDarkValue ? '#CC1B1D24' : '#EBFFFFFF'; }
  static get TRACK_BG(): string { return nativeDarkValue ? '#1A1C22' : '#E9ECF2'; }
  static get TILE_BG(): string { return nativeDarkValue ? '#1E2028' : '#F2F4F8'; }
  static get PILL_BG(): string { return nativeDarkValue ? '#2A2D37' : '#FFFFFF'; }
  static get TILE_BORDER(): string { return nativeDarkValue ? '#2B2E3A' : '#E7EBF2'; }
  static get AVATAR_BG(): string { return nativeDarkValue ? '#2A2D35' : '#E9EBEF'; }
  static get AVATAR_FG(): string { return nativeDarkValue ? '#A0A6B2' : '#7B8391'; }
  static get ICON(): string { return nativeDarkValue ? '#C3C9D4' : '#4E5766'; }
  static get BRAND_GRAD_1(): string { return nativeDarkValue ? '#1B1E26' : '#FFFFFF'; }
  static get BRAND_GRAD_2(): string { return nativeDarkValue ? '#0F1116' : '#F1F6FF'; }
  static get HERO_INNER(): string { return nativeDarkValue ? '#121317' : '#FFFFFF'; }
  static get HERO_GLOW(): string { return nativeDarkValue ? '#22FFFFFF' : '#66FFFFFF'; }
  static get HERO_SHADOW(): string { return nativeDarkValue ? '#66000000' : '#12415A8A'; }
  static get HERO_FLOAT_BG(): string { return nativeDarkValue ? '#F2141416' : '#F7FFFFFF'; }
  static get HERO_FLOAT_SHADOW(): string { return nativeDarkValue ? '#44000000' : '#12000000'; }
  static get SHADOW_CARD(): string { return nativeDarkValue ? '#33000000' : '#100F172A'; }
  static get RING_1(): string { return nativeDarkValue ? '#5B9BFF' : '#5B8CFF'; }
  static get RING_2(): string { return nativeDarkValue ? '#A78BFA' : '#9C7CFF'; }
  static get RING_3(): string { return nativeDarkValue ? '#FF9A76' : '#FFAE87'; }
  static get RING_LINE(): string { return nativeDarkValue ? '#2C2C30' : '#D9E4FF'; }
  static get HERO_AURA_1(): string { return nativeDarkValue ? '#14FFFFFF' : '#4DDCE8FF'; }
  static get HERO_AURA_2(): string { return nativeDarkValue ? '#0DFFFFFF' : '#38EDE4FF'; }
  static get HERO_AURA_3(): string { return nativeDarkValue ? '#0AFFFFFF' : '#2EFFE1D2'; }
  static get GRAD_1(): string { return nativeDarkValue ? '#000000' : '#FAFBFD'; }
  static get GRAD_2(): string { return nativeDarkValue ? '#000000' : '#F3F5FA'; }
  static get GRAD_3(): string { return nativeDarkValue ? '#000000' : '#F6F7FB'; }
  static get GRAD_4(): string { return nativeDarkValue ? '#000000' : '#FBF8F5'; }
  static get CIRCLE_1(): string { return nativeDarkValue ? '#1E3E7DFF' : '#1F9CC5FF'; }
  static get CIRCLE_2(): string { return nativeDarkValue ? '#14A78BFA' : '#18FFD3B8'; }
  static get CIRCLE_3(): string { return nativeDarkValue ? '#1200A3FF' : '#149B7CFF'; }
  static get CIRCLE_4(): string { return nativeDarkValue ? '#10FF9A76' : '#12F4A9A0'; }
  static get CIRCLE_1_END(): string { return nativeDarkValue ? '#003E7DFF' : '#009CC5FF'; }
  static get CIRCLE_2_END(): string { return nativeDarkValue ? '#00A78BFA' : '#00FFD3B8'; }
  static get CIRCLE_3_END(): string { return nativeDarkValue ? '#0000A3FF' : '#009B7CFF'; }
  static get CIRCLE_4_END(): string { return nativeDarkValue ? '#00FF9A76' : '#00F4A9A0'; }
  static get OVERLAY_1(): string { return nativeDarkValue ? '#E6000000' : '#E6FFFFFF'; }
  static get OVERLAY_2(): string { return nativeDarkValue ? '#99000000' : '#99FFFFFF'; }
  static get OVERLAY_3(): string { return nativeDarkValue ? '#00000000' : '#00FFFFFF'; }
  static get SURFACE_ELEVATED(): string { return nativeDarkValue ? '#181A21' : '#FFFFFF'; }
  static get FIELD_BG(): string { return nativeDarkValue ? '#1F2129' : '#F5F7FB'; }
  static get HAIRLINE(): string { return nativeDarkValue ? '#14FFFFFF' : '#0B0F172A'; }
  static get GLASS_FILL(): string { return nativeDarkValue ? '#66000000' : '#80FFFFFF'; }
  static get SURFACE_MUTED(): string { return nativeDarkValue ? '#222533' : '#F4F6FA'; }
  static get GLASS_BORDER(): string { return nativeDarkValue ? '#33FFFFFF' : '#66FFFFFF'; }
  static get GLASS_SHADE(): string { return nativeDarkValue ? '#4D000000' : '#4DFFFFFF'; }
  static get GLASS_THICK(): string { return nativeDarkValue ? '#80000000' : '#99FFFFFF'; }
  static get ACCENT_BADGE_BG(): string { return nativeDarkValue ? '#24365E' : '#E6EEFF'; }
  static get CONTROL_BORDER(): string { return nativeDarkValue ? '#80FFFFFF' : '#80182431'; }
}
