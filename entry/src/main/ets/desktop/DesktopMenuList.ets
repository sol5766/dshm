/**
 * Shared context-menu rows at the WebUI primitives `Menu` metrics.
 *
 * The reference draws every right-click menu with `dsh-client-ui-primitives/src/Menu.module.css`:
 *  - row: min-height 34, padding 6/8, gap 6, radius 12, font 13/20, label-primary (:205-220);
 *  - leading icon 14 (:284-298);
 *  - danger: label and icon in state-error-primary (:352-364);
 *  - group hairline: 0.5 high, margin 3 8, border-l2 (:381-385);
 *  - heading: 11/16/500, tertiary, padding 4/7/2 (MenuGroup.module.css:19-29).
 *
 * `MenuItem`'s own content is not styleable (its text keeps the system size), so each row is a
 * `MenuItem(CustomBuilder)` with the row drawn here. The separator is drawn at the top of the
 * following row, which keeps the 0.5 + 3/3 spacing without a selectable hairline item.
 */
import { LengthMetrics } from '@kit.ArkUI';
import { Fs, Radius, Sp } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopPluginArtwork } from './DesktopPluginArtwork';
import type { DesktopShortcut } from './DesktopShortcuts';

const MENU_SHORTCUT_LINE_HEIGHT: number = 16;
/** PermissionSelect.module.css `.badge`：8/10/500；Fs 无 8 号档，沿用共享菜单局部排版常量。 */
const MENU_FONT_BADGE: number = 8;
const MENU_LINE_BADGE: number = 10;

/**
 * 选择型菜单的选中语义。只有显式传入 `checked` 的行才写 `accessibilitySelected`；
 * 普通行在 modifier 内直接跳过，保持 MenuItem 的默认无障碍语义。
 * 用 `AttributeModifier` 是因为 SDK 签名只收 boolean，不能把 undefined 塞进属性链。
 */
class DesktopMenuSelectionAttribute implements AttributeModifier<MenuItemAttribute> {
  private readonly checked: boolean | undefined;

  constructor(checked: boolean | undefined) {
    this.checked = checked;
  }

  applyNormalAttribute(instance: MenuItemAttribute): void {
    if (this.checked !== undefined) {
      instance.accessibilitySelected(this.checked);
    }
  }
}

export interface DesktopMenuIconColumnRow {
  hasIcon: boolean;
  separatorBefore?: boolean;
}

/** A separator starts a new icon group, including when attached to the next data row. */
export function desktopMenuIconColumns(rows: DesktopMenuIconColumnRow[]): boolean[] {
  const columns: boolean[] = [];
  let end: number = rows.length;
  let hasIcon: boolean = false;
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    hasIcon = hasIcon || row.hasIcon;
    if (index === 0 || row.separatorBefore === true) {
      for (let slot = index; slot < end; slot++) { columns[slot] = hasIcon; }
      end = index;
      hasIcon = false;
    }
  }
  return columns;
}

export interface DesktopMenuEntry extends MenuElement {
  shortcutId?: DesktopShortcut;
  /** Confirmed WebUI built-in action id used as a plugin row anchor. */
  builtinId?: string;
  /** Destructive row: the label and its icon use the error token. */
  danger?: boolean;
  /** Baked error-token variant of `icon`; danger rows tint either artwork to state-error-primary. */
  dangerIcon?: ResourceStr;
  /** Draw the group hairline above this row, like the reference's `separatorBefore`. */
  separatorBefore?: boolean;
}

@Builder
export function DesktopMenuSeparator() {
  Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
    .margin({ left: 8, right: 8, top: 3, bottom: 3 })
}

/** Non-interactive group heading; only menus that actually group their rows use it. */
@Builder
export function DesktopMenuHeading(text: ResourceStr) {
  Text(text).width('100%').fontSize(Fs.MICRO).lineHeight(16).fontWeight(500)
    .fontColor($r('sys.color.font_tertiary'))
    .padding({ left: 7, right: 7, top: 4, bottom: 2 })
}

/**
 * One selectable row. `onChoose` fires from the item's own change event, so MenuItem keeps
 * handling click, hover, focus and keyboard activation.
 */
@Component
export struct DesktopMenuRow {
  label: ResourceStr = '';
  @Prop shortcutLabel: string = '';
  @Prop reserveIcon: boolean = false;
  icon: ResourceStr | undefined = undefined;
  /** 仅原版文件动作行可传的真实 SVG artwork（有界 data URI）；与 icon 互斥显示。 */
  @Prop leadingArtwork: string = '';
  dangerIcon: ResourceStr | undefined = undefined;
  endIcon: ResourceStr | undefined = undefined;
  /** 仅选择型菜单显式传入；undefined 时不下发 accessibilitySelected。 */
  checked: boolean | undefined = undefined;
  /** 紧邻 label 的 8/10/500 tertiary 徽标（Auto badge）；undefined 时行度量与既有使用者完全一致。 */
  badge: ResourceStr | undefined = undefined;
  rowEnabled: boolean = true;
  danger: boolean = false;
  separatorBefore: boolean = false;
  rowId: string = 'desktopMenuRow';
  @State private hovered: boolean = false;
  /** 系统焦点框只该在键盘导航时出现；指针打开的菜单把它藏掉。 */
  focusRing: boolean = true;
  onChoose: () => void = (): void => {};
  onHoverRow: (hovered: boolean) => void = (hovered: boolean): void => {};
  onKeyRow: (event: KeyEvent) => boolean = (event: KeyEvent): boolean => false;
  onAreaRow: (area: Area) => void = (area: Area): void => {};

  @Builder
  private Content() {
    Column() {
      if (this.separatorBefore) {
        DesktopMenuSeparator()
      }
      Row({ space: 6 }) {
        if (this.icon !== undefined) {
          // 描线图标不能用 fillColor：它会覆盖 SVG 根 fill，把线条图标整块涂成实心剪影
          // （2026-12-07 `82bd3a2` / `7e5ab89` 已按同一口径清理过其它调用点）。
          // 危险行 `.danger .itemIcon` 取 state-error-primary；预着色 media 也统一用整图
          // colorFilter 着色到语义令牌（同侧栏工作区图标先例），避免烘焙旧错误色。
          if (this.danger) {
            Image(this.dangerIcon !== undefined ? this.dangerIcon : this.icon)
              .width(14).height(14).supportSvg2(true).draggable(false)
              .colorFilter($r('app.color.desktop_state_error_primary'))
              .accessibilityLevel('no')
          } else {
            Image(this.icon).width(14).height(14).supportSvg2(true).draggable(false)
              .accessibilityLevel('no')
          }
        } else if (this.leadingArtwork.length > 0) {
          DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: 14, allowFallback: false })
        } else if (this.reserveIcon) {
          Row().width(14).height(14).accessibilityLevel('no')
        }
        Row({ space: Sp.XS }) {
          Text(this.label).flexShrink(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(400)
            .fontColor(this.danger ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary'))
          if (this.badge !== undefined) {
            // PermissionSelect.module.css `.badge`：8/10/500、字距 0.2、label-tertiary，紧邻 label。
            Text(this.badge).fontSize(MENU_FONT_BADGE).lineHeight(MENU_LINE_BADGE).fontWeight(500).letterSpacing(0.2)
              .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1).flexShrink(0)
          }
        }.layoutWeight(1).alignItems(VerticalAlign.Center)
        if (this.shortcutLabel.length > 0) {
          Text(this.shortcutLabel).fontSize(Fs.MICRO).lineHeight(MENU_SHORTCUT_LINE_HEIGHT).maxLines(1)
            .fontColor($r('app.color.desktop_surface_label_tertiary'))
        }
        if (this.checked === true) {
          Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_surface_label_primary'))
            .accessibilityLevel('no')
        } else if (this.endIcon !== undefined) {
          Image(this.endIcon).width(14).height(14).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }
      }
      .width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
      .padding({ left: 8, right: 8, top: 6, bottom: 6 })
      // WebUI Menu.module.css `.item` 的行底就是 hover 半透明 wash（radius-md）；危险行的
      // `.danger:hover` 另取 `--dsw-alias-interactive-bg-hover-danger`（红 5% / 15%）。
      // `:hover` 排除 `:disabled` / `[aria-disabled]`，禁用行不挂 hover wash。
      .borderRadius(Radius.M)
      .backgroundColor(this.rowEnabled && this.hovered ?
        (this.danger ? $r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover')) :
        Color.Transparent).hoverEffect(HoverEffect.None)
      // WebUI `Menu.module.css:278-282` `.item:disabled / [aria-disabled] { opacity: 0.4 }`：
      // MenuItem 的 disabled 只作用于系统节点，自绘内容 Row 显式取同一 0.4 档（同
      // DesktopNativePluginSurface 菜单行）；只压这一行，不连带分隔线与整张 popup。
      .opacity(this.rowEnabled ? 1 : 0.4)
    }.width('100%')
  }

  build() {
    if (this.focusRing) {
      MenuItem(this.Content)
        .id(this.rowId)
        .attributeModifier(new DesktopMenuSelectionAttribute(this.checked))
        .padding(0)
        .enabled(this.rowEnabled)
        .borderRadius(Radius.M)
        // WebUI `focus.css:2-13`：2px state-business-primary 内缩焦点环，只在键盘导航/键盘打开时显示。
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .onHover((hovered: boolean): void => {
          if (this.hovered !== hovered) { this.hovered = hovered; }
          this.onHoverRow(hovered);
        })
        .onKeyPreIme((event: KeyEvent): boolean => this.onKeyRow(event))
        .onAreaChange((_old: Area, area: Area): void => { this.onAreaRow(area); })
        .onChange((_selected: boolean): void => { this.onChoose(); }).hoverEffect(HoverEffect.None)
    } else {
      // 指针打开的菜单不画焦点框，避免一弹出就有一个蓝框；键盘导航时走上面的分支。
      MenuItem(this.Content)
        .id(this.rowId)
        .attributeModifier(new DesktopMenuSelectionAttribute(this.checked))
        .padding(0)
        .enabled(this.rowEnabled)
        .borderRadius(Radius.M)
        .focusBox({ strokeWidth: LengthMetrics.vp(0) })
        .focusOnTouch(false)
        .onHover((hovered: boolean): void => {
          if (this.hovered !== hovered) { this.hovered = hovered; }
          this.onHoverRow(hovered);
        })
        .onKeyPreIme((event: KeyEvent): boolean => this.onKeyRow(event))
        .onAreaChange((_old: Area, area: Area): void => { this.onAreaRow(area); })
        .onChange((_selected: boolean): void => { this.onChoose(); })
    }
  }
}

/** Renders every entry of `items`; the caller owns the Menu card (width, surface, radius). */
@Builder
export function DesktopMenuRows(items: DesktopMenuEntry[], idPrefix: string, onChoose: (index: number) => void) {
  ForEach(items, (item: DesktopMenuEntry, index: number): void => {
    DesktopMenuRow({
      label: item.value,
      icon: item.icon,
      dangerIcon: item.dangerIcon,
      rowEnabled: item.enabled !== false,
      danger: item.danger === true,
      separatorBefore: item.separatorBefore === true,
      rowId: idPrefix + index,
      onChoose: (): void => { onChoose(index); }
    })
  }, (item: DesktopMenuEntry, index: number): string => idPrefix + index)
}
