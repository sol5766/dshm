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
 * Opt-in file profile (`fileProfile`, R262 文件树右键菜单实测): stock `.compactList`
 * (:252-308) —— 24 高 / 8 圆角 / padding 2 6 / gap 5 / 11-17 文字 / 12 图标；
 * 分隔线 margin 2 6；focus-visible 与 hover 同用交互底色且无 outline。
 *
 * `MenuItem`'s own content is not styleable (its text keeps the system size), so each row is a
 * `MenuItem(CustomBuilder)` with the row drawn here. The separator is drawn at the top of the
 * following row, which keeps the 0.5 + 3/3 spacing without a selectable hairline item.
 */
import { LengthMetrics } from '@kit.ArkUI';
import { Fs, Radius, Sp, Sz } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopPluginArtwork } from './DesktopPluginArtwork';
import type { DesktopShortcut } from './DesktopShortcuts';

const MENU_SHORTCUT_LINE_HEIGHT: number = 16;
/** PermissionSelect.module.css `.badge`：8/10/500；Fs 无 8 号档，沿用共享菜单局部排版常量。 */
const MENU_FONT_BADGE: number = 8;
const MENU_LINE_BADGE: number = 10;
/** 文件树右键菜单 opt-in 档：Menu.module.css:252-308 `.compactList`（R262 WebUI 暗色实测）。 */
const MENU_FILE_ROW_HEIGHT: number = Sz.POINTER_MIN;
const MENU_FILE_RADIUS: number = Radius.S;
const MENU_FILE_ICON: number = 12;
const MENU_FILE_GAP: number = 5;
const MENU_FILE_PAD_X: number = 6;
const MENU_FILE_PAD_Y: number = 2;
const MENU_FILE_LINE_HEIGHT: number = 17;
const MENU_FILE_SEPARATOR_X: number = 6;
const MENU_FILE_SEPARATOR_Y: number = 2;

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

/** WebUI Menu footer / Menu.module.css:164-177: only the first row of a footer group draws the full-width rule. */
export function desktopMenuFooterStart(footer: boolean, previousFooter: boolean): boolean {
  return footer && !previousFooter;
}

/**
 * Inline submenu pages already draw the back-row separator, so only their first child folds
 * separatorBefore into it. Wide side-open cards have no back row and keep the first row's own rule.
 */
export function desktopMenuInlineSeparatorBefore(index: number, separatorBefore: boolean, inline: boolean): boolean {
  return separatorBefore && (!inline || index > 0);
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

/** 文件树 opt-in 档分隔线：stock `.compactList .separator` margin 2px 6px。 */
@Builder
export function DesktopMenuFileSeparator() {
  Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
    .margin({ left: MENU_FILE_SEPARATOR_X, right: MENU_FILE_SEPARATOR_X,
      top: MENU_FILE_SEPARATOR_Y, bottom: MENU_FILE_SEPARATOR_Y })
}

/** WebUI Menu.module.css:164-171 `.footer`：通栏 border-top（0.5 border-l2），上下各 3vp，无水平缩进。 */
@Builder
export function DesktopMenuFooterSeparator() {
  Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
    .margin({ top: 3, bottom: 3 })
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
  /** 行内返回箭头取 `.check` 的 label-primary（Menu.module.css:335-338），默认仍取 menu-icon。 */
  primaryIcon: boolean = false;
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
  /** 仅 footer 行传入：用通栏分隔线（WebUI `.footer` border-top），默认仍为内缩 8。 */
  separatorFullWidth: boolean = false;
  /** Opt-in file-tree profile（stock `.compactList`）；默认 false 时保持普通菜单行度量。 */
  fileProfile: boolean = false;
  /** 普通菜单的键盘焦点可见性（WebUI :focus-visible）；仅由调用方按键盘模态传入，指针/触摸打开或回焦为 false。 */
  @Prop focusVisible: boolean = false;
  /** 文件树旧调用名的键盘焦点可见性；与 focusVisible 同为显式键盘模态，不再限定 fileProfile。 */
  @Prop fileFocusVisible: boolean = false;
  rowId: string = 'desktopMenuRow';
  @State private hovered: boolean = false;
  @State private focused: boolean = false;
  /** 系统焦点框只该在键盘导航时出现；指针打开的菜单把它藏掉。 */
  focusRing: boolean = true;
  onChoose: () => void = (): void => {};
  onHoverRow: (hovered: boolean) => void = (hovered: boolean): void => {};
  onKeyRow: (event: KeyEvent) => boolean = (event: KeyEvent): boolean => false;
  onAreaRow: (area: Area) => void = (area: Area): void => {};

  private rowGap(): number {
    return this.fileProfile ? MENU_FILE_GAP : 6;
  }

  private rowRadius(): number {
    return this.fileProfile ? MENU_FILE_RADIUS : Radius.M;
  }

  private iconPx(): number {
    return this.fileProfile ? MENU_FILE_ICON : 14;
  }

  private labelFontSize(): number {
    return this.fileProfile ? Fs.MICRO : Fs.COMPACT;
  }

  private labelLineHeight(): number {
    return this.fileProfile ? MENU_FILE_LINE_HEIGHT : 20;
  }

  private labelColor(): ResourceColor {
    if (this.danger) { return $r('app.color.desktop_state_error_primary'); }
    return this.fileProfile ? $r('app.color.desktop_surface_label_primary') : $r('sys.color.font_primary');
  }

  private rowBackground(): ResourceColor {
    const active: boolean = this.rowEnabled && (this.hovered || (this.focused && (this.focusVisible || this.fileFocusVisible)));
    return active ?
      (this.danger ? $r('app.color.desktop_surface_hover_danger') : $r('app.color.desktop_surface_hover')) :
      Color.Transparent;
  }

  private focusContent(): void {
    if (!this.focused) { this.focused = true; }
  }

  private blurContent(): void {
    if (this.focused) { this.focused = false; }
  }

  @Builder
  private Content() {
    Column() {
      if (this.separatorBefore) {
        if (this.separatorFullWidth) {
          DesktopMenuFooterSeparator()
        } else if (this.fileProfile) {
          DesktopMenuFileSeparator()
        } else {
          DesktopMenuSeparator()
        }
      }
      Row({ space: this.rowGap() }) {
        if (this.icon !== undefined) {
          // 描线图标不能用 fillColor：它会覆盖 SVG 根 fill，把线条图标整块涂成实心剪影
          // （2026-12-07 `82bd3a2` / `7e5ab89` 已按同一口径清理过其它调用点）。
          // 危险行 `.danger .itemIcon` 取 state-error-primary；普通行 `.itemIcon` 取
          // `--dsw-alias-menu-icon`（Menu.module.css:288-296 ↔ desktop_menu_icon，明暗随主题），
          // 与仓库其它菜单（DesktopPluginAddMenu / DesktopCommandPalette）同用整图 colorFilter，
          // 避免烘焙 SVG 旧色在暗档偏灰。
          if (this.danger) {
            Image(this.dangerIcon !== undefined ? this.dangerIcon : this.icon)
              .width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)
              .colorFilter($r('app.color.desktop_state_error_primary'))
              .accessibilityLevel('no')
          } else {
            Image(this.icon).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)
              .colorFilter(this.primaryIcon ? $r('app.color.desktop_surface_label_primary') :
                $r('app.color.desktop_menu_icon'))
              .accessibilityLevel('no')
          }
        } else if (this.leadingArtwork.length > 0) {
          if (this.fileProfile) {
            DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: MENU_FILE_ICON, allowFallback: false })
          } else {
            DesktopPluginArtwork({ icon: this.leadingArtwork, artworkSize: 14, allowFallback: false })
          }
        } else if (this.reserveIcon) {
          Row().width(this.iconPx()).height(this.iconPx()).accessibilityLevel('no')
        }
        Row({ space: Sp.XS }) {
          Text(this.label).flexShrink(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontSize(this.labelFontSize()).lineHeight(this.labelLineHeight()).fontWeight(400)
            .fontColor(this.labelColor())
          if (this.badge !== undefined) {
            // PermissionSelect.module.css `.badge`：8/10/500、字距 0.2、label-tertiary，紧邻 label。
            Text(this.badge).fontSize(MENU_FONT_BADGE).lineHeight(MENU_LINE_BADGE).fontWeight(500).letterSpacing(0.2)
              .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1).flexShrink(0)
          }
        }.layoutWeight(1).alignItems(VerticalAlign.Center)
        if (this.shortcutLabel.length > 0) {
          // WebUI Menu.module.css:323-327 `.shortcut .shortcutKeys { color: label-caption }`。
          Text(this.shortcutLabel).fontSize(Fs.MICRO).lineHeight(MENU_SHORTCUT_LINE_HEIGHT).maxLines(1)
            .fontColor($r('app.color.desktop_surface_label_caption'))
        }
        if (this.checked === true) {
          Image($r('app.media.dsh_dock_check')).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_surface_label_primary'))
            .accessibilityLevel('no')
        } else if (this.endIcon !== undefined) {
          // WebUI MenuRow.tsx:47 的子菜单箭头 / 勾选共用 `.check { color: label-primary }`
          // （Menu.module.css:335-338）；右箭头与内联返回的左箭头都按该语义色着色。
          Image(this.endIcon).width(this.iconPx()).height(this.iconPx()).supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_surface_label_primary'))
            .accessibilityLevel('no')
        }
      }
      .width('100%').constraintSize({ minHeight: this.fileProfile ? MENU_FILE_ROW_HEIGHT : 34 })
      .alignItems(VerticalAlign.Center)
      .padding(this.fileProfile ?
        { left: MENU_FILE_PAD_X, right: MENU_FILE_PAD_X, top: MENU_FILE_PAD_Y, bottom: MENU_FILE_PAD_Y } :
        { left: 8, right: 8, top: 6, bottom: 6 })
      // WebUI Menu.module.css `.item` 的行底就是 hover 半透明 wash（radius-md）；危险行的
      // `.danger:hover` 另取 `--dsw-alias-interactive-bg-hover-danger`（红 5% / 15%）。
      // `:hover` 排除 `:disabled` / `[aria-disabled]`，禁用行不挂 hover wash。
      // 文件树 profile 的 :focus-visible 同样画 hover 填充（outline: none）。
      .borderRadius(this.rowRadius())
      .backgroundColor(this.rowBackground()).hoverEffect(HoverEffect.None)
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
        .borderRadius(this.rowRadius())
        // WebUI `focus.css:2-13`：2px state-business-primary 内缩焦点环，只在键盘导航/键盘打开时显示。
        .focusBox(desktopFocusBox())
        .focusOnTouch(false)
        .onFocus((): void => { this.focusContent(); })
        .onBlur((): void => { this.blurContent(); })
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
        .borderRadius(this.rowRadius())
        .focusBox({ strokeWidth: LengthMetrics.vp(0) })
        .focusOnTouch(false)
        .onFocus((): void => { this.focusContent(); })
        .onBlur((): void => { this.blurContent(); })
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
