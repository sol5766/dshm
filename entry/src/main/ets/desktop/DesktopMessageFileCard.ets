import { desktopFileTypeIcon } from './DesktopFileType';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopQueueFileSize } from './DesktopPromptQueue';
import { Fs } from 'appstate';

export function desktopMessageFileMetadata(path: string, bytes: number): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  const suffix = dot < 0 ? '' : name.slice(dot + 1).toUpperCase().slice(0, 8);
  const size = desktopQueueFileSize(bytes);
  return suffix ? suffix + ' ' + size : size;
}

@Component
export struct DesktopMessageFileCard {
  @Prop @Watch('hideName') filename: string = '';
  @Prop bytes: number = 0;
  @Prop nodeKey: string = '';
  @State private showName: boolean = false;
  private nameTimer: number = -1;

  aboutToDisappear(): void { this.hideName(); }

  private hideName(): void {
    clearTimeout(this.nameTimer);
    this.nameTimer = -1;
    this.showName = false;
  }

  private hoverName(hovered: boolean): void {
    this.hideName();
    if (hovered && this.filename) {
      this.nameTimer = setTimeout((): void => {
        this.nameTimer = -1;
        this.showName = true;
      }, 350);
    }
  }

  @Builder
  private FullName() {
    Text(this.filename).key(this.nodeKey + '-tooltip').fontSize(Fs.CAPTION)
      .wordBreak(WordBreak.BREAK_ALL).constraintSize({ maxWidth: 360 })
      .fontColor($r('sys.color.font_primary')).padding({ left: 10, right: 10, top: 6, bottom: 6 })
      .hitTestBehavior(HitTestMode.None)
  }

  build() {
    Row({ space: 10 }) {
      Image(desktopFileTypeIcon(this.filename)).key(this.nodeKey + '-type')
        .width(28).height(28).supportSvg2(true).draggable(false).accessibilityLevel('no')
      Column() {
        Text(this.filename).key(this.nodeKey + '-filename').width('100%').fontSize(Fs.SECONDARY).lineHeight(22)
          .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(desktopMessageFileMetadata(this.filename, this.bytes)).key(this.nodeKey + '-metadata')
          .width('100%').fontSize(Fs.CAPTION).lineHeight(15).fontColor($r('sys.color.font_tertiary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.key(this.nodeKey).width(240).constraintSize({ minHeight: 64, maxWidth: '100%' })
      .padding({ left: 12, right: 12, top: 8, bottom: 8 })
      // `.fileCard` 描边 border-l2（MessageItem.module.css:314）、底 input-major（:316，
      // 亮 bluish-00 白 / 暗 bluish-850 #2C2C2E）；对应原生 desktop_hairline_l2 / desktop_surface_layer2。
      .border({ width: 0.5, radius: 16, color: $r('app.color.desktop_hairline_l2') })
      .backgroundColor($r('app.color.desktop_surface_layer2'))
      .onHover((hovered: boolean): void => { this.hoverName(hovered); })
      .bindPopup(this.showName, { builder: this.FullName(), placement: Placement.Top, targetSpace: 6,
        enableArrow: false, focusable: false, mask: false, autoCancel: false,
        systemMaterial: desktopMenuOptions(Placement.Top).systemMaterial,
        onStateChange: (event): void => { if (!event.isVisible) { this.hideName(); } } }).hoverEffect(HoverEffect.None)
  }
}
