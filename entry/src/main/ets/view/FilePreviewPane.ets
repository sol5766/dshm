/**
 * 文件预览（P3-2：从 `WorkspacePane` 抽出的**共用**呈现）。
 *
 * ## 为什么抽出来
 *
 * 这段呈现（空态 / 头部「投喂」/ 正文：代码等宽、Markdown、过大与二进制两档空态）原先只长在
 * `WorkspacePane` 的第三列里。官方 Web 的**右栏**也有「预览」面板（`ui-workspace` 的预览视图），
 * 而右栏与工作区页签**要的是同一份呈现**——抄一份必然走样（改了一处忘了另一处）。
 * 故抽成组件：谁挂都行，内容只有一份。
 *
 * ## 边界
 *
 *  · `preview` 为 `undefined` 时是**空态**（"选择文件以预览"）——空态也归组件，
 *    否则每个挂载点都要重复判一次"有没有预览"。
 *  · 「投喂」（把预览的文件加进输入区）是**副作用**：组件只报"要投喂这个节点"（`onAttachFile`），
 *    调中枢由宿主做（与 `WorkspaceBrowser` / `MessageFeedback` 同一口径）。
 */

import { FileNode, FilePreview, Fs, NodeKind, PreviewKind, Sp, formatBytes } from 'appstate';

@Component
export struct FilePreviewPane {
  /** 当前预览的文件（`undefined` = 显示空态） */
  @Prop preview?: FilePreview;
  /** 「投喂」：把这个节点加进输入区（副作用归宿主） */
  onAttachFile: (node: FileNode) => void = () => {
  };

  build() {
    Column() {
      if (this.preview === undefined) {
        Column({ space: Sp.S }) {
          Image($r('app.media.dsh_file_type_markdown')).width(32).height(32)   // token-exempt: 空态插画尺寸，不属于排版层级

          Text($r('app.string.preview_select_file'))
            .fontSize(Fs.SECONDARY)
            .fontColor($r('sys.color.font_secondary'))
          Text($r('app.string.preview_supported'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
        }
        .width('100%')
        .layoutWeight(1)
        .justifyContent(FlexAlign.Center)
      } else {
        this.previewHeader()
        Divider().color($r('sys.color.comp_divider'))
        this.previewBody()
      }
    }
    .width('100%')
    .height('100%')

  }

  @Builder
  previewHeader() {
    Column({ space: Sp.XS }) {
      Row({ space: Sp.S }) {
        Text(this.preview!.name)
          .fontSize(Fs.SECONDARY)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text($r('app.string.preview_attach'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.brand'))
          .onClick(() => {
            this.onAttachFile(this.previewAsNode());
          })
      }
      .width('100%')
      Text(this.previewMeta())
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .maxLines(2)
        .width('100%')
    }
    .width('100%')
    .padding(Sp.M)
  }

  @Builder
  previewBody() {
    if (this.preview!.kind === PreviewKind.TOO_LARGE) {
      Column({ space: Sp.S }) {
        Image($r('app.media.dsh_action_card_warning')).width(28).height(28)   // token-exempt: 空态插画尺寸，不属于排版层级

        Text($r('app.string.preview_too_large'))
          .fontSize(Fs.SECONDARY)
        Text(this.resText1($r('app.string.preview_too_large_hint'), formatBytes(this.preview!.size)))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .textAlign(TextAlign.Center)
          .padding({ left: Sp.L, right: Sp.L })
      }
      .width('100%')
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
    } else if (this.preview!.kind === PreviewKind.BINARY) {
      Column({ space: Sp.S }) {
        Image($r('app.media.dsh_file_type_markdown')).width(28).height(28)   // token-exempt: 空态插画尺寸，不属于排版层级

        Text($r('app.string.preview_binary'))
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_secondary'))
      }
      .width('100%')
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
    } else {
      Scroll() {
        Column({ space: Sp.S }) {
          if (this.preview!.truncated) {
            Text(this.resText2($r('app.string.preview_truncated'),
              formatBytes(this.preview!.text.length), formatBytes(this.preview!.size)))
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
          }
          Text(this.preview!.text)
            .fontSize(this.preview!.kind === PreviewKind.CODE ? Fs.CAPTION : Fs.SECONDARY)
            .fontFamily(this.preview!.kind === PreviewKind.CODE ? 'monospace' : '')
            .width('100%')
            .textAlign(TextAlign.Start)
        }
        .width('100%')
        .padding(Sp.M)
      }
      .fadingEdge(true)
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.TopStart)
      .scrollBar(BarState.Auto)
    }
  }

  private previewMeta(): string {
    const p: FilePreview = this.preview!;
    const kindText: string = p.kind === PreviewKind.CODE
      ? this.resText1($r('app.string.preview_kind_code'), p.language)
      : (p.kind === PreviewKind.MARKDOWN ? 'Markdown'
        : (p.kind === PreviewKind.IMAGE
          ? this.resText($r('app.string.preview_kind_image'))
          : this.resText($r('app.string.preview_kind_text'))));
    const sizeText: string = formatBytes(p.size);
    return sizeText.length > 0 ? `${kindText} · ${sizeText}` : kindText;
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  private resText1(res: Resource, a: string): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id, a) ?? '';
  }

  private resText2(res: Resource, a: string, b: string): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id, a, b) ?? '';
  }

  private previewAsNode(): FileNode {    return {
      name: this.preview!.name,
      path: this.preview!.path,
      kind: NodeKind.FILE,
      size: this.preview!.size,
      modifiedAt: 0,
      loaded: true,
      children: [],
      deliverable: false
    };
  }
}
