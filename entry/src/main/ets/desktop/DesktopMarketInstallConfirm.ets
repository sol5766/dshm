import { DesktopPluginArtwork } from './DesktopPluginArtwork';
import type { DesktopMarketInstallChoice } from './DesktopMarketInstallChoice';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopMarketInstallConfirm {
  choice: DesktopMarketInstallChoice = { indexUrl: '', name: '', title: '', author: '', artwork: '', version: '',
    spec: '', registry: '', sourceType: '', sourceRegistry: '', repository: '', commit: '', directory: '', exempted: false };
  @Prop codeFamily: string = 'monospace';
  onCancel: () => void = (): void => {};
  onConfirm: () => void = (): void => {};

  @Builder
  private Fact(label: Resource, value: string, key: string) {
    if (value) {
      Row({ space: 8 }) {
        Text(label).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width(74)
        Text(value).key(key).fontSize(Fs.COMPACT).fontFamily(this.codeFamily).layoutWeight(1).wordBreak(WordBreak.BREAK_ALL)
          .copyOption(CopyOptions.LocalDevice)
      }.width('100%').alignItems(VerticalAlign.Top)
    }
  }

  @Builder
  private Note(label: Resource, key: string) {
    Row({ space: 6 }) {
      Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
        .draggable(false).accessibilityLevel('no')
      Text(label).key(key).fontSize(Fs.COMPACT).lineHeight(20).layoutWeight(1)
    }.width('100%').alignItems(VerticalAlign.Top)
  }

  build() {
    Column({ space: 14 }) {
      Row({ space: 10 }) {
        Text($r('app.string.desktop_market_confirm_title', this.choice.title)).key('desktopMarketInstallConfirmTitle')
          .fontSize(Fs.TITLE_L).fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.key('desktopMarketInstallConfirmClose').width(28).height(28).padding(0)
          .accessibilityText($r('app.string.a11y_close_market_install')).onClick(this.onCancel).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      Row({ space: 10 }) {
        Column() {
          DesktopPluginArtwork({ icon: this.choice.artwork, packageName: this.choice.name })
        }.width(36).height(36).borderRadius(Radius.S).justifyContent(FlexAlign.Center)
        Column({ space: 4 }) {
          Text(this.choice.title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
          Text(this.choice.version).key('desktopMarketInstallConfirmVersion').fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.width('100%')
      Column({ space: 6 }) {
        this.Fact($r('app.string.desktop_market_confirm_author'), this.choice.author, 'desktopMarketInstallConfirmAuthor')
        if (this.choice.sourceType === 'npm') {
          this.Fact($r('app.string.desktop_market_confirm_package'), this.choice.name + '@' + this.choice.version,
            'desktopMarketInstallConfirmPackage')
          this.Fact($r('app.string.desktop_market_confirm_registry'), this.choice.sourceRegistry, 'desktopMarketInstallConfirmRegistry')
        } else {
          this.Fact($r('app.string.desktop_market_confirm_repository'), this.choice.repository, 'desktopMarketInstallConfirmRepository')
          this.Fact($r('app.string.desktop_market_confirm_commit'), this.choice.commit, 'desktopMarketInstallConfirmCommit')
          this.Fact($r('app.string.desktop_market_confirm_directory'), this.choice.directory, 'desktopMarketInstallConfirmDirectory')
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
      if (this.choice.exempted) {
        this.Note($r('app.string.desktop_market_confirm_exempted'), 'desktopMarketInstallConfirmExempted')
      }
      this.Note($r('app.string.desktop_market_confirm_trust'), 'desktopMarketInstallConfirmTrust')
      Row({ space: 8 }) {
        Blank().layoutWeight(1)
        Button($r('app.string.desktop_market_confirm_cancel'), { buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopMarketInstallConfirmCancel').onClick(this.onCancel).hoverEffect(HoverEffect.Auto)
        Button($r('app.string.desktop_market_confirm_install'), { buttonStyle: ButtonStyleMode.EMPHASIZED })
          .key('desktopMarketInstallConfirmApply').defaultFocus(true).onClick(this.onConfirm).hoverEffect(HoverEffect.Auto)
      }.width('100%')
    }.key('desktopMarketInstallConfirm').width('100%').padding(24).alignItems(HorizontalAlign.Start)
  }
}
