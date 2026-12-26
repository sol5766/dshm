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
  @Prop text: string = '';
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

  // ForEach 直接订阅 text，解析结果只属于当前视图，无需再把每个块交给状态代理。
  private parsedText: string = '';
  private blocks: MdBlock[] = [];
  private blockVersions: number[] = [];
  private textVersion: number = 0;

  private blocksFor(text: string): MdBlock[] {
    if (text === this.parsedText) {
      return this.blocks;
    }
    const next: MdBlock[] = parseMarkdown(text);
    // 首次挂载的块默认版本为 0。仅在已有正文发生变化时分配版本表。
    if (this.blocks.length > 0) {
      const versions: number[] = [];
      this.textVersion++;
      for (let i: number = 0; i < next.length; i++) {
        const unchanged: boolean = i < this.blocks.length && this.sameBlock(this.blocks[i], next[i]);
        versions.push(unchanged ? (this.blockVersions[i] ?? 0) : this.textVersion);
      }
      this.blockVersions = versions;
    }
    this.parsedText = text;
    this.blocks = next;
    return next;
  }

  private sameBlock(a: MdBlock, b: MdBlock): boolean {
    return a.kind === b.kind && a.level === b.level && a.ordered === b.ordered
      && a.marker === b.marker && a.lang === b.lang && a.closed === b.closed && a.text === b.text;
  }

  private isPlainText(block: MdBlock): boolean {
    if (block.spans.length !== 1) {
      return false;
    }
    const span: MdSpan = block.spans[0];
    return !span.bold && !span.italic && !span.code && !span.strike && span.href.length === 0;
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

  /** ForEach 枚举键时不再拼接、逐字扫描正文，追加时保留未变块。 */
  private blockKey(index: number): string {
    return `${index}:${this.blockVersions[index] ?? 0}:${this.bodySize}:${this.codeSize}`;
  }

  build() {
    Column({ space: 8 }) {
      ForEach(this.blocksFor(this.text), (block: MdBlock) => {
        this.blockView(block)
      }, (_block: MdBlock, index: number) => this.blockKey(index))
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
    if (this.isPlainText(block)) {
      // 使用已处理转义的片段；普通文字无需额外的 Span、ForEach 和点击回调。
      Text(block.spans[0].text)
        .fontSize(size)
        .fontWeight(weight)
        .fontColor(color)
        .lineHeight(size * 1.55)
        .width('100%')
        .layoutWeight(block.kind === MdBlockKind.LIST_ITEM ? 1 : 0)
        .textAlign(TextAlign.Start)
        .copyOption(CopyOptions.LocalDevice)
    } else {
      this.richTextBlock(block, size, weight, color)
    }
  }

  @Builder
  richTextBlock(block: MdBlock, size: number, weight: FontWeight, color: string) {
    Text() {
      ForEach(block.spans, (sp: MdSpan) => {
        if (sp.href.length > 0) {
          // 仅链接片段注册点击和手势命中，普通样式片段不挂空回调。
          Span(sp.text)
            .fontSize(sp.code ? this.inlineCodeSize(size) : size)
            .fontWeight(sp.bold ? FontWeight.Bold : weight)
            .fontStyle(sp.italic ? FontStyle.Italic : FontStyle.Normal)
            .fontColor(this.accentColor)
            .decoration({
              type: sp.strike ? TextDecorationType.LineThrough : TextDecorationType.Underline,
              color: this.accentColor
            })
            .fontFamily(sp.code ? 'monospace' : '')
            .onClick(() => {
              this.openLink(sp.href);
            })
        } else {
          Span(sp.text)
            .fontSize(sp.code ? this.inlineCodeSize(size) : size)
            .fontWeight(sp.bold ? FontWeight.Bold : weight)
            .fontStyle(sp.italic ? FontStyle.Italic : FontStyle.Normal)
            .fontColor(sp.code ? this.accentColor : color)
            .decoration({
              type: sp.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
              color: color
            })
            .fontFamily(sp.code ? 'monospace' : '')
        }
      }, (sp: MdSpan, index: number) => `${index}|${sp.text.length}|${sp.href.length}`)
    }
    .fontSize(size)
    .lineHeight(size * 1.55)
    .width('100%')
    .layoutWeight(block.kind === MdBlockKind.LIST_ITEM ? 1 : 0)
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
      this.inlineText(block, this.bodySize, FontWeight.Normal, this.bodyColor())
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

