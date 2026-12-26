/**
 * 手机原生壳 · 会话正文 Markdown 渲染。
 *
 * 解析复用共享模型 `appstate/model/Markdown`（与 entry 的 MarkdownRenderer 同一套规则：
 * 标题 / 列表 / 围栏代码 / 引用 / 行内代码、强调、删除线、链接），本文件只负责按手机
 * 原生壳的明暗色板把它画出来。ArkUI 的行内富文本只有 `Text > Span`，因此强调跟着
 * 文字流换行，不需要额外布局技巧。
 */

import { MdBlock, MdBlockKind, MdSpan, parseMarkdown } from 'appstate';
import { openExternalUrl } from 'platform';

@Component
export struct MarkdownView {
  @Prop @Watch('onTextChanged') text: string = '';
  @Prop textColor: string = '#1B2028';
  @Prop secondaryColor: string = '#69727E';
  @Prop accentColor: string = '#0A59F7';
  @Prop codeBackground: string = '#F4F6F9';
  @Prop dividerColor: string = '#E4E7EC';
  @Prop muted: boolean = false;
  /** 会话正文基准字号（由 Host「字号大小」换算，默认 15） */
  @Prop bodySize: number = 15;
  /** 代码块字号（由 Host「代码字号」换算，默认 13） */
  @Prop codeSize: number = 13;

  @State private blocks: MdBlock[] = [];

  aboutToAppear(): void {
    this.blocks = parseMarkdown(this.text);
  }

  onTextChanged(): void {
    this.blocks = parseMarkdown(this.text);
  }

  private headingSize(level: number): number {
    if (level <= 1) {
      return this.bodySize + 5;
    }
    if (level === 2) {
      return this.bodySize + 3;
    }
    return this.bodySize + 1;
  }

  private quoteSize(): number {
    const size: number = this.bodySize - 2;
    return size < 11 ? 11 : size;
  }

  private inlineCodeSize(blockSize: number): number {
    const base: number = this.codeSize + 1;
    const relative: number = blockSize - 2;
    return base > relative ? base : relative;
  }

  private codeLineHeight(): number {
    return Math.round(this.codeSize * 1.55);
  }

  private bodyColor(): string {
    return this.muted ? this.secondaryColor : this.textColor;
  }

  /** 块键：内容变化时键变化，ArkUI 才会重建对应块的样式（流式追加场景）。 */
  private blockKey(block: MdBlock, index: number): string {
    let hash: number = 2166136261;
    const raw: string = block.kind + '|' + block.level + '|' + block.ordered + '|' + block.marker
      + '|' + block.lang + '|' + (block.closed ? '1' : '0') + '|' + block.text
      + '|' + this.bodySize + '|' + this.codeSize;
    for (let i = 0; i < raw.length; i++) {
      hash ^= raw.charCodeAt(i);
      hash = (hash * 16777619) >>> 0;
    }
    return `${index}:${block.kind}:${hash.toString(16)}`;
  }

  build() {
    Column({ space: 8 }) {
      ForEach(this.blocks, (block: MdBlock, index: number) => {
        this.blockView(block)
      }, (block: MdBlock, index: number) => this.blockKey(block, index))
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  blockView(block: MdBlock) {
    if (block.kind === MdBlockKind.HEADING) {
      this.inlineText(block, this.headingSize(block.level), FontWeight.Bold, this.bodyColor())
    } else if (block.kind === MdBlockKind.CODE) {
      this.codeBlock(block)
    } else if (block.kind === MdBlockKind.LIST_ITEM) {
      this.listRow(block)
    } else if (block.kind === MdBlockKind.QUOTE) {
      this.quoteBlock(block)
    } else if (block.kind === MdBlockKind.RULE) {
      Divider()
        .color(this.dividerColor)
        .strokeWidth(0.5)
        .width('100%')
    } else {
      this.inlineText(block, this.bodySize, FontWeight.Normal, this.bodyColor())
    }
  }

  @Builder
  inlineText(block: MdBlock, size: number, weight: FontWeight, color: string) {
    Text() {
      ForEach(block.spans, (sp: MdSpan) => {
        Span(sp.text)
          .fontSize(sp.code ? this.inlineCodeSize(size) : size)
          .fontWeight(sp.bold ? FontWeight.Bold : weight)
          .fontStyle(sp.italic ? FontStyle.Italic : FontStyle.Normal)
          .fontColor(sp.code ? this.accentColor
            : (sp.href.length > 0 ? this.accentColor : color))
          .decoration({
            type: sp.strike ? TextDecorationType.LineThrough
              : (sp.href.length > 0 ? TextDecorationType.Underline : TextDecorationType.None),
            color: sp.href.length > 0 ? this.accentColor : color
          })
          .fontFamily(sp.code ? 'monospace' : '')
          .onClick(() => {
            if (sp.href.length > 0) {
              this.openLink(sp.href);
            }
          })
      }, (sp: MdSpan, index: number) => `${index}|${sp.text.length}|${sp.href.length}`)
    }
    .fontSize(size)
    .lineHeight(size * 1.55)
    .width('100%')
    .textAlign(TextAlign.Start)
    .copyOption(CopyOptions.LocalDevice)
  }

  @Builder
  codeBlock(block: MdBlock) {
    Column({ space: 4 }) {
      if (block.lang.length > 0) {
        Text(block.lang)
          .fontSize(10)
          .fontColor(this.secondaryColor)
      }
      Text(block.closed ? block.text : block.text + ' ▌')
        .fontSize(this.codeSize)
        .lineHeight(this.codeLineHeight())
        .fontFamily('monospace')
        .fontColor(this.bodyColor())
        .width('100%')
        .textAlign(TextAlign.Start)
        .copyOption(CopyOptions.LocalDevice)
    }
    .width('100%')
    .padding(10)
    .borderRadius(10)
    .backgroundColor(this.codeBackground)
    .border({ width: 0.5, color: this.dividerColor })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  listRow(block: MdBlock) {
    Row({ space: 8 }) {
      Text(block.marker)
        .fontSize(this.bodySize)
        .fontColor(this.accentColor)
        .textAlign(TextAlign.End)
        .width(24)
      Column() {
        this.inlineText(block, this.bodySize, FontWeight.Normal, this.bodyColor())
      }
      .layoutWeight(1)
    }
    .width('100%')
    .alignItems(VerticalAlign.Top)
  }

  @Builder
  quoteBlock(block: MdBlock) {
    Column() {
      this.inlineText(block, this.quoteSize(), FontWeight.Normal, this.secondaryColor)
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 10, top: 2, bottom: 2 })
    .border({ width: { left: 3 }, color: this.accentColor })
  }

  private openLink(href: string): void {
    openExternalUrl(href).then((_ok: boolean): void => {
    }).catch((_err: Object): void => {
    });
  }
}

