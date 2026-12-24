import { image } from '@kit.ImageKit';
import { DesktopAttachmentContextMenu, DesktopAttachmentMenuState } from './DesktopAttachmentMenu';
import { startDesktopAttachmentDrag } from './DesktopAttachmentTransfer';
import type { DesktopImageTransferSource, DesktopPreparedAttachmentDrag } from './DesktopAttachmentTransfer';
import { desktopFocusBox } from './DesktopFocus';
import { Radius } from 'appstate';

/** An ImageSpan supplies the painting and text metrics. The matching native hit area supplies file dragging. */
@Component
export struct DesktopMarkdownInlineImageTarget {
  @Prop nodeKey: string = '';
  picture: string | image.PixelMap = '';
  @Prop label: string = '';
  @Prop oversized: boolean = false;
  @Prop boxWidth: number = 0;
  @Prop boxHeight: number = 0;
  transfer?: DesktopImageTransferSource;
  preparedDrag?: DesktopPreparedAttachmentDrag;
  onOpen: () => Promise<void> = async (): Promise<void> => {};
  @State private imageMenu: DesktopAttachmentMenuState = new DesktopAttachmentMenuState();
  private opening: boolean = false;

  aboutToDisappear(): void { this.imageMenu.clear(); }

  private beginDrag(event: DragEvent): DragItemInfo {
    this.imageMenu.clear();
    const ui = this.getUIContext();
    const source = this.transfer;
    if (this.oversized) {
      if (source === undefined || !source.current() || this.preparedDrag?.start(event) !== true) {
        event.setResult(DragResult.DRAG_FAILED);
        source?.prepareDrag?.(ui);
        return {};
      }
    } else if (source !== undefined && source.current() && this.preparedDrag?.start(event) !== true) {
      const context = ui.getHostContext();
      if (context !== undefined) { startDesktopAttachmentDrag(event, context, source); }
    }
    return typeof this.picture === 'string' ? { builder: (): void => { this.DragPreview(); } } : { pixelMap: this.picture };
  }

  private async open(): Promise<void> {
    if (this.opening || this.imageMenu.anchor !== undefined) { return; }
    this.opening = true;
    this.imageMenu.clear();
    try {
      await this.onOpen();
    } finally {
      this.opening = false;
    }
  }

  @Builder
  private DragPreview() {
    if (this.oversized) {
      Image($r('app.media.dsh_file_type_image')).width(36).height(36).supportSvg2(true).draggable(false)
    } else {
      Image(this.picture).width(this.boxWidth).height(this.boxHeight).objectFit(ImageFit.Contain).borderRadius(Radius.S)
    }
  }

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Stack().width('100%').height('100%').hitTestBehavior(HitTestMode.None)
    }.key(this.nodeKey).width(this.boxWidth).height(this.boxHeight).padding(0).borderRadius(Radius.S)
      .backgroundColor(Color.Transparent).accessibilityText(this.label).focusOnTouch(false).focusBox(desktopFocusBox()).focusable(true)
      .draggable(true).onDragStart((event: DragEvent): DragItemInfo => this.beginDrag(event))
      .onMouse((event: MouseEvent): void => { this.imageMenu.mouse(event, this.transfer, this.boxHeight); })
      .onKeyEvent((event: KeyEvent): boolean => this.imageMenu.keyboard(event, this.transfer))
      .parallelGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
        .onAction((event: GestureEvent): void => {
          if (this.oversized) { this.imageMenu.touch(event, this.transfer, this.boxHeight); }
        }))
      .bindContextMenu(this.imageMenu.anchor !== undefined, DesktopAttachmentContextMenu(this.imageMenu),
        this.imageMenu.options(this.getUIContext()))
      .onClick((): void => { this.open(); }).hoverEffect(HoverEffect.Auto)
  }
}
