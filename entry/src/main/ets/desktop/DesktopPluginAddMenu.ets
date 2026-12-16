import { KeyCode } from '@kit.InputKit';
import { desktopCreatorAvailability } from './DesktopAgentPresetPicker';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { actionButtonMaterial } from 'platform';
import { Fs, Radius } from 'appstate';
import { DesktopPluginManagerSlot, DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS } from './DesktopPluginManagerSlot';

enum DesktopPluginCreatorState {
  CHECKING,
  AVAILABLE,
  UNAVAILABLE,
  MISSING
}

@Component
export struct DesktopPluginAddMenu {
  host?: DesktopHostActions;
  /** Host 同源页地址：添加菜单里的 `plugins.add.actions` 贡献项挂在这份页面上。 */
  @Prop surfaceUrl: string = '';
  /** 没有任何第三方包时连探测面都不挂：菜单只保留原生两项。 */
  @Prop contributionsEnabled: boolean = true;
  @Prop @Watch('availabilityChanged') canAdd: boolean = false;
  onInstall: () => void = (): void => {};
  onCreate: () => void = (): void => {};
  @State private open: boolean = false;
  @State private hovered: boolean = false;
  @State private creator: DesktopPluginCreatorState = DesktopPluginCreatorState.CHECKING;
  private revision: number = 0;
  private focusTimer: number = -1;
  private keyboard: boolean = false;
  /** 与自动化任务「新建」同款的沉浸材质（按压挤压形变 + 点光源）。 */
  private addMaterial?: SystemUiMaterial = undefined;
  /** 整颗按钮宽度：用来把右侧 30vp 箭头命中区从「直接安装」里排掉。 */
  @State private buttonWidth: number = 0;

  aboutToAppear(): void {
    this.addMaterial = actionButtonMaterial($r('app.color.desktop_action_fill'));
  }

  aboutToDisappear(): void {
    this.revision++;
    clearTimeout(this.focusTimer);
  }

  private close(): void {
    clearTimeout(this.focusTimer);
    this.open = false;
    this.revision++;
  }

  private availabilityChanged(): void { if (!this.canAdd) { this.close(); } }

  private async toggle(keyboard: boolean = false): Promise<void> {
    const host = this.host;
    if (!this.canAdd || host === undefined) { return; }
    if (this.open) { this.close(); return; }
    this.keyboard = keyboard;
    const revision = ++this.revision;
    this.creator = DesktopPluginCreatorState.CHECKING;
    this.open = true;
    const available = await desktopCreatorAvailability(host);
    if (!this.open || this.revision !== revision || this.host !== host) { return; }
    this.creator = available === undefined ? DesktopPluginCreatorState.UNAVAILABLE :
      available ? DesktopPluginCreatorState.AVAILABLE : DesktopPluginCreatorState.MISSING;
  }

  private install(): void {
    if (!this.canAdd) { return; }
    this.close();
    this.onInstall();
  }

  private create(): void {
    if (!this.canAdd || this.creator !== DesktopPluginCreatorState.AVAILABLE) { return; }
    this.close();
    this.onCreate();
  }

  private actionDescription(creatorRow: boolean, state: DesktopPluginCreatorState): Resource {
    if (!creatorRow) { return $r('app.string.desktop_plugin_add_install_description'); }
    switch (state) {
      case DesktopPluginCreatorState.AVAILABLE: return $r('app.string.desktop_plugin_add_creator_description');
      case DesktopPluginCreatorState.UNAVAILABLE: return $r('app.string.desktop_plugin_add_creator_unavailable');
      case DesktopPluginCreatorState.MISSING: return $r('app.string.desktop_plugin_add_creator_missing');
      default: return $r('app.string.desktop_plugin_add_creator_checking');
    }
  }

  @Builder
  private MenuRow(id: string, title: Resource, icon: Resource, creatorRow: boolean) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 10 }) {
        Image(icon).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
        Column({ space: 2 }) {
          Text(title).fontSize(Fs.SECONDARY).lineHeight(20).fontColor($r('sys.color.font_primary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.actionDescription(creatorRow, this.creator)).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_secondary'))
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.width('100%')
    }.key(id).id(id).width('100%').height(72).padding({ left: 12, right: 12 }).borderRadius(Radius.S)
      .enabled(this.canAdd && (!creatorRow || this.creator === DesktopPluginCreatorState.AVAILABLE))
      .accessibilityText(title).accessibilityDescription(this.actionDescription(creatorRow, this.creator))
      .onClick((): void => {
        if (creatorRow) { this.create(); }
        else { this.install(); }
      }).hoverEffect(HoverEffect.Auto)
  }

  @Builder
  private Popup() {
    Column() {
      this.MenuRow('desktopPluginAddInstall', $r('app.string.desktop_plugin_add_install'),
        $r('app.media.dsh_session_download'), false)
      this.MenuRow('desktopPluginAddCreator', $r('app.string.desktop_plugin_add_creator'),
        $r('app.media.dsh_agent_preset_outline'), true)
      // `plugins.add.actions`：stock「添加插件」菜单里 stock 自有项之后的贡献项，按原版行高
      // （72）与菜单顺序内嵌；没有贡献 / 菜单未打开时不占位，原生两项仍是唯一可见入口。
      // `optional`：没有内容时不留间距，超时后连探测面一起收起，不在菜单尾部留 1vp。
      Column() {
        DesktopPluginManagerSlot({
          slot: DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS,
          target: 'add',
          launchUrl: this.surfaceUrl,
          compact: true,
          slotEnabled: this.contributionsEnabled,
          optional: true
        })
      }.width('100%')
    }.key('desktopPluginAddPopup').width(320).padding(4)
      .onAppear((): void => {
        if (this.keyboard) {
          this.focusTimer = setTimeout((): void => {
            if (this.open) { this.getUIContext().getFocusController().requestFocus('desktopPluginAddInstall'); }
          }, 0);
        }
      })
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
        this.close();
        return true;
      })
  }

  build() {
    // 一整颗按钮（与自动化任务「新建」同款）：材质只挂一个节点，按压时整颗一起挤压形变；
    // 右侧 30vp 箭头区点开「添加方式」弹层，其余区域直接安装。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 6 }) {
        Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)
          .fillColor($r('app.color.desktop_surface_label_primary_foreground'))
          .draggable(false).accessibilityLevel('no')
        Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.COMPACT).lineHeight(20)
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)
          .fillColor($r('app.color.desktop_surface_label_primary_foreground'))
          .draggable(false).accessibilityLevel('no').margin({ left: 2 })
      }
    }.key('desktopPluginOpenInstall').id('desktopPluginOpenInstall').height(32).padding({ left: 12, right: 10 })
      .borderRadius(Radius.M)
      // WebUI primary（Button.module.css:36-39）：亮 #0F1115/#FFFFFF/悬停 #43454A，暗 #F9FAFB/#0F1115/悬停 #EBEEF2。
      // 底色兜底 + 沉浸材质（材质只在 Navigation 标题栏这类系统表面出层）。
      .backgroundColor(this.hovered && this.canAdd ? $r('app.color.desktop_approval_primary_hover')
        : $r('app.color.desktop_action_fill'))
      .onHover((isHover: boolean): void => { this.hovered = isHover; })
      .systemMaterial(this.addMaterial)
      .enabled(this.canAdd)
      .accessibilityText($r('app.string.desktop_plugin_install_add')).accessibilitySelected(this.open)
      .onAreaChange((_old: Area, area: Area): void => { this.buttonWidth = Number(area.width); })
      .onClick((event: ClickEvent): void => {
        if (this.buttonWidth > 0 && Number(event.x) > this.buttonWidth - 30) { this.toggle(); return; }
        this.install();
      })
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down) { return false; }
        if (!this.open && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) {
          this.toggle(true);
          return true;
        }
        return false;
      })
      .bindPopup(this.open, { builder: this.Popup(), placement: Placement.BottomRight,
        focusable: true, mask: false, enableArrow: false, systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial,
        onStateChange: (event): void => { if (!event.isVisible && this.open) { this.close(); } } })
  }
}
