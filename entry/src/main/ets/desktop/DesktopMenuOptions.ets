import { deviceInfo } from '@kit.BasicServicesKit';
import { uiMaterial } from '@kit.ArkUI';
import { immersiveMaterialOf } from 'platform';

/** WebUI 菜单外框圆角：`--dsw-radius-md` = 12（MenuView.module.css 的 .menu）。 */
export const DESKTOP_MENU_RADIUS: number = 12;

/** 使用量/上下文等统计弹层的圆角：WebUI stat-dialog 的 --dsw-radius-lg = 16。 */
export const DESKTOP_PANEL_RADIUS: number = 16;

/** WebUI 设置下拉的一行：勾选在末尾，文案不携带 `✓` 前缀。 */
export interface DesktopSettingsChoiceItem {
  key: string;
  label: ResourceStr;
  selected: boolean;
  enabled?: boolean;
  action: () => void;
}

export function desktopPluginEntryItems(browse: (() => void) | undefined, create: () => void): MenuElement[] {
  const items: MenuElement[] = [];
  if (browse !== undefined) {
    items.push({ value: $r('app.string.desktop_plugin_entry_browse'), icon: $r('app.media.dsh_plugin_pinwheel_outline'),
      action: browse });
  }
  items.push({ value: $r('app.string.desktop_plugin_entry_create'), icon: $r('app.media.dsh_reference_menu_plus'),
    action: create });
  return items;
}

export function desktopMenuOptions(placement: Placement): MenuOptions {
  if (deviceInfo.sdkApiVersion >= 26) {
    try {
      return { placement: placement, borderRadius: DESKTOP_MENU_RADIUS,
        systemMaterial: immersiveMaterialOf(uiMaterial.ImmersiveStyle.THICK, false) };
    } catch (_) {
      return { placement: placement, borderRadius: DESKTOP_MENU_RADIUS };
    }
  }
  return { placement: placement, borderRadius: DESKTOP_MENU_RADIUS };
}

/** 设置页下拉的统一菜单体：触发框左对齐、勾选落在右侧，不带 `✓` 文本前缀。 */
@Builder
export function desktopSettingsChoiceMenu(items: DesktopSettingsChoiceItem[]): void {
  Menu() {
    ForEach(items, (item: DesktopSettingsChoiceItem): void => {
      // W:MenuRow.tsx:43-52：role=menuitem，选中以尾随 check 标记（Menu.module.css:340-344 选中行保持透明底），
      // 禁用行不可激活。MenuItem 通用属性 accessibilitySelected（SDK common.d.ts:22258，API 13）补读屏选中态；
      // 扁平选项无子菜单，不设展开态（SDK 无 accessibilityExpanded 通用属性）。
      MenuItem({ content: item.label,
        endIcon: item.selected ? $r('app.media.dsh_dock_check') : undefined })
        .key(item.key).id(item.key).enabled(item.enabled ?? true)
        .accessibilitySelected(item.selected)
        .onChange((): void => { item.action(); })
    }, (item: DesktopSettingsChoiceItem): string => item.key)
  }
}
