import { DesktopPluginArtwork } from './DesktopPluginArtwork';
import { DesktopMarketFactRow } from './DesktopMarketFactRow';
import type { DesktopMarketInstallChoice } from './DesktopMarketInstallChoice';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Lh, Radius } from 'appstate';

@Component
export struct DesktopMarketInstallConfirm {
  choice: DesktopMarketInstallChoice = { indexUrl: '', name: '', title: '', author: '', artwork: '', version: '',
    spec: '', registry: '', sourceType: '', sourceRegistry: '', repository: '', commit: '', directory: '', exempted: false };
  @Prop codeFamily: string = 'monospace';
  @State private hoverFooter: string = '';
  onCancel: () => void = (): void => {};
  onConfirm: () => void = (): void => {};

  private setHover(key: string, isHover: boolean): void {
    if (isHover) { this.hoverFooter = key; } else if (this.hoverFooter === key) { this.hoverFooter = ''; }
  }

  /** WebUI DiscoverSection.tsx:436 `Modal onClose={onCancel}`：无修饰 Escape 等同取消，不触发安装确认。 */
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => { this.onCancel(); });
  }

  @Builder
  private Fact(label: Resource, value: string, key: string, mono: boolean = false, link: boolean = false) {
    if (value) {
      DesktopMarketFactRow({ factLabel: label, factValue: value, factKey: key, mono: mono, link: link,
        codeFamily: this.codeFamily })
    }
  }

  @Builder
  private Note(label: Resource, key: string) {
    // WebUI 确认弹层里的两条提示各是一张 warning 卡片：`DiscoverSection.module.css:84-101`
    // `.notice{padding:10px 12px;border-radius:md(12);background:state-warn-tertiary;
    // font-size:12;line-height:18;color:label-secondary}` + `> svg{color:state-warn-primary}`。
    // 此前原生只是无底色的一行 13/20 文本。
    Row({ space: 8 }) {
      Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
        .colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no').margin({ top: 2 })
      Text(label).key(key).fontSize(Fs.CAPTION).lineHeight(18).layoutWeight(1)
        .fontColor($r('sys.color.font_secondary'))
    }.width('100%').alignItems(VerticalAlign.Top)
      .padding({ left: 12, right: 12, top: 10, bottom: 10 }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  build() {
    // WebUI 确认弹层是标准 `Modal`：`Modal.module.css:33-151`（卡片底距 24、header 22/24/12、
    // body margin-top 8 + 左右 24、footer 底距 24、标题 16/24/500、关闭 28×28）。内部
    // `DiscoverSection.module.css:366-374` `.dialogBody{gap:12}`、:421-425 `.confirmHead{gap:14}`。
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_market_confirm_title', this.choice.title)).key('desktopMarketInstallConfirmTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: Modal .title 16/24/500
          .fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.key('desktopMarketInstallConfirmClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          // WebUI Modal.module.css:117-121 .close:hover = interactive-bg-hover；系统 Auto 会叠加 20% 白。
          .backgroundColor(this.hoverFooter === 'close' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((isHover: boolean): void => { this.setHover('close', isHover); })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.a11y_close_market_install')).onClick(this.onCancel).hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Column({ space: 12 }) {
        Row({ space: 14 }) {
          Column() {
            DesktopPluginArtwork({ icon: this.choice.artwork, packageName: this.choice.name })
          }.width(48).height(48).borderRadius(Radius.L)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).justifyContent(FlexAlign.Center)
          Column({ space: 2 }) {
            Text(this.choice.title).fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: .strong 14/20/500
              .fontWeight(FontWeight.Medium)
            Text(this.choice.version).key('desktopMarketInstallConfirmVersion').fontSize(Fs.CAPTION)
              .lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('sys.color.font_tertiary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }.width('100%')
        Column() {
          this.Fact($r('app.string.desktop_market_confirm_author'), this.choice.author, 'desktopMarketInstallConfirmAuthor')
          if (this.choice.sourceType === 'npm') {
            this.Fact($r('app.string.desktop_market_confirm_package'), this.choice.name + '@' + this.choice.version,
              'desktopMarketInstallConfirmPackage', true)
            this.Fact($r('app.string.desktop_market_confirm_registry'), this.choice.sourceRegistry,
              'desktopMarketInstallConfirmRegistry', true)
          } else {
            this.Fact($r('app.string.desktop_market_confirm_repository'), this.choice.repository,
              'desktopMarketInstallConfirmRepository', false, true)
            this.Fact($r('app.string.desktop_market_confirm_commit'), this.choice.commit,
              'desktopMarketInstallConfirmCommit', true)
            this.Fact($r('app.string.desktop_market_confirm_directory'), this.choice.directory,
              'desktopMarketInstallConfirmDirectory', true)
          }
        }.width('100%')
        if (this.choice.exempted) {
          this.Note($r('app.string.desktop_market_confirm_exempted'), 'desktopMarketInstallConfirmExempted')
        }
        this.Note($r('app.string.desktop_market_confirm_trust'), 'desktopMarketInstallConfirmTrust')
      }.width('100%').padding({ left: 24, right: 24 }).margin({ top: 8 }).alignItems(HorizontalAlign.Start)
      Row({ space: 8 }) {
        Blank().layoutWeight(1)
        // WebUI 确认弹层 footer 是标准 md 按钮：outline cancel（h36/r12/0 14/13 14/22/0.5 border-l3，
        // hover interactive-bg-hover）+ primary confirm（label-primary 底 / label-primary-foreground 字，
        // hover approval-primary-hover）。
        Button($r('app.string.desktop_market_confirm_cancel'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.hoverFooter === 'cancel' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .onHover((isHover: boolean): void => { this.setHover('cancel', isHover); })
          .key('desktopMarketInstallConfirmCancel').onClick(this.onCancel)
          .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)
        Button($r('app.string.desktop_market_confirm_install'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .backgroundColor(this.hoverFooter === 'confirm' ? $r('app.color.desktop_approval_primary_hover') :
            $r('app.color.desktop_surface_label_primary'))
          .onHover((isHover: boolean): void => { this.setHover('confirm', isHover); })
          .key('desktopMarketInstallConfirmApply').defaultFocus(true).onClick(this.onConfirm)
          .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, bottom: 24 }).margin({ top: 20 })
    }.key('desktopMarketInstallConfirm').width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText($r('app.string.desktop_market_confirm_title', this.choice.title))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}