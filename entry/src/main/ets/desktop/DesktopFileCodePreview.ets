import { accessibility } from '@kit.AccessibilityKit';
import { resourceManager } from '@kit.LocalizationKit';
import { copyText } from 'platform';
import lazy { createDesktopMarkdownCodeHighlighter } from './DesktopMarkdownCodeClient';
import type { DesktopMarkdownCodeHighlighter, DesktopMarkdownCodeToken } from './DesktopMarkdownCodeEngine';
import { desktopFileCodeSource } from './DesktopFileCodePreviewModel';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

const CODE_SIZE: number = 13;
const CODE_LINE: number = 20;

interface DesktopFileCodeRow {
  key: string;
  number: number;
  text: string;
  tokens?: DesktopMarkdownCodeToken[];
}

class DesktopFileCodeData implements IDataSource {
  private rows: DesktopFileCodeRow[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.rows.length; }
  getData(index: number): DesktopFileCodeRow { return this.rows[index]; }

  registerDataChangeListener(listener: DataChangeListener): void { this.listeners.push(listener); }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((candidate: DataChangeListener): boolean => candidate !== listener);
  }

  reset(rows: DesktopFileCodeRow[]): void {
    this.rows = rows;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }

  /**
   * 尾部追加：续读时不重载整个列表，滚动位置才不会被拉回顶部。
   * 逐条 onDataAdd 让 LazyForEach 只补新增的窗口。
   */
  append(rows: DesktopFileCodeRow[]): void {
    if (rows.length === 0) { return; }
    const start = this.rows.length;
    this.rows = this.rows.concat(rows);
    for (let index = 0; index < rows.length; index++) {
      const at = start + index;
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataAdd(at); });
    }
  }

  colors(lines: DesktopMarkdownCodeToken[][]): void {
    this.rows.forEach((row: DesktopFileCodeRow, index: number): void => {
      const tokens = lines[index];
      if (!tokens?.length) { return; }
      row.tokens = tokens;
      this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataChange(index); });
    });
  }
}

@Component
export struct DesktopFileCodePreview {
  @Prop @Watch('refresh') source: string = '';
  @Prop @Watch('refresh') language: string = '';
  @Prop @Watch('refresh') firstLine: number = 1;
  @Prop @Watch('refresh') ownerKey: string = '';
  @Prop @Watch('refresh') shown: boolean = true;
  @Prop wrap: boolean = true;
  @Prop @Watch('refresh') codeFamily: string = 'monospace';
  /** 滚到列表末尾时通知宿主继续取下一页（WebUI TextPreview 的"滚到底自动续读"，本轮先做续读触发本身）。 */
  onReachEnd: () => void = (): void => {};
  /** 1-based source line to reveal; `targetToken` re-triggers the jump for a repeated request. */
  @Prop @Watch('jumpToTarget') targetLine: number = 0;
  @Prop @Watch('jumpToTarget') targetToken: number = 0;

  @State private markedLine: number = 0;
  @State private markHighlight: boolean = false;

  @State private copied: boolean = false;
  @State private copyFailed: boolean = false;
  @State private copyHovered: boolean = false;
  @State private viewWidth: number = 0;
  @State private codeWidth: number = 0;
  @State private numberWidth: number = 22;
  private readonly data: DesktopFileCodeData = new DesktopFileCodeData();
  private readonly vertical: Scroller = new Scroller();
  private readonly horizontal: Scroller = new Scroller();
  private highlighter?: DesktopMarkdownCodeHighlighter;
  private generation: number = 0;
  private mounted: boolean = false;
  private darkCode: boolean = false;
  private copyTimer: number = -1;
  /** 上一次渲染用的正文/首行/语言：三者一致且新正文以旧正文开头时才走追加。 */
  private lastSource: string = '';
  private lastFirstLine: number = 0;
  private lastLanguage: string = '';
  private lastOwnerKey: string = '';
  private lastCodeFamily: string = '';
  /** 当前这次渲染的着色已完成，或确认无可着色内容；取消/失败/隐藏时保持 false 以便重试。 */
  private highlightSettled: boolean = false;
  private jumpTimer: number = -1;
  private markTimer: number = -1;

  aboutToAppear(): void {
    this.mounted = true;
    this.refresh();
    this.jumpToTarget();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.generation++;
    this.highlighter?.reset();
    clearTimeout(this.copyTimer);
    clearTimeout(this.jumpTimer);
    clearTimeout(this.markTimer);
  }

  /**
   * Scroll a `path:line` navigation into view and flash the line.
   * WebUI TextPreview.tsx:173-175 的 scrollToLine + markLine：只认已加载的行，
   * 行不在当前页时由面板负责换页，这里不改页。
   */
  private jumpToTarget(): void {
    if (!this.mounted || !this.shown || this.targetLine <= 0) { return; }
    const index = this.targetLine - this.firstLine;
    if (index < 0) { return; }
    clearTimeout(this.jumpTimer);
    // 等数据源重置后的第一帧建出行，再滚动到该行。
    this.jumpTimer = setTimeout((): void => {
      this.jumpTimer = -1;
      if (!this.mounted || !this.shown) { return; }
      // WebUI text/lines.ts:46-54 把目标行滚到滚动口顶部，不做居中。
      try { this.vertical.scrollToIndex(index, true, ScrollAlign.START); } catch (_) {}
      this.markLine(this.targetLine);
    }, 40);
  }

  /** 2s 渐隐高亮，节奏对齐 WebUI `line-mark-fade`（前 30% 保持，再淡出）。 */
  private markLine(line: number): void {
    clearTimeout(this.markTimer);
    this.markedLine = line;
    this.markHighlight = true;
    this.markTimer = setTimeout((): void => {
      // WebUI TextPreview.module.css:150-162 的 line-mark-fade 是 600ms 保持 + 1400ms 淡出。
      this.getUIContext().animateTo({ duration: 1400, curve: Curve.EaseIn }, (): void => { this.markHighlight = false; });
      this.markTimer = setTimeout((): void => {
        this.markTimer = -1;
        if (this.mounted) { this.markedLine = 0; }
      }, 1400);
    }, 600);
  }

  private isDark(): boolean {
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) { return false; }
  }

  private refresh(): void {
    if (!this.mounted) { return; }
    const generation = ++this.generation;
    this.highlighter?.reset();
    clearTimeout(this.copyTimer);
    this.copied = false;
    this.copyFailed = false;
    if (!this.shown) { this.copyHovered = false; return; }
    const code = desktopFileCodeSource(this.source);
    const dark = this.isDark();
    if (this.highlightSettled && this.lastOwnerKey === this.ownerKey && this.lastSource === code &&
      this.lastFirstLine === this.firstLine && this.lastLanguage === this.language &&
      this.lastCodeFamily === this.codeFamily && this.darkCode === dark) {
      return;
    }
    this.highlightSettled = false;
    const lines = code.split('\n');
    let longest = '';
    const rows = lines.map((line: string, index: number): DesktopFileCodeRow => {
      if (line.length > longest.length) { longest = line; }
      const number = this.firstLine + index;
      return { key: generation + ':' + number, number, text: line };
    });
    const ui = this.getUIContext();
    const measure = ui.getMeasureUtils();
    this.numberWidth = Math.max(2, String(this.firstLine + rows.length - 1).length) * 9;
    this.codeWidth = Math.ceil(ui.px2vp(measure.measureText({ textContent: longest,
      fontFamily: this.codeFamily, fontSize: CODE_SIZE }))) + this.numberWidth + 48;
    const continuing: boolean = this.lastOwnerKey === this.ownerKey && this.lastSource.length > 0 &&
      this.lastFirstLine === this.firstLine &&
      this.lastLanguage === this.language && code.startsWith(this.lastSource);
    if (continuing) {
      this.data.append(rows.slice(this.lastSource.split('\n').length));
    } else {
      this.data.reset(rows);
    }
    this.lastSource = code;
    this.lastFirstLine = this.firstLine;
    this.lastLanguage = this.language;
    this.lastOwnerKey = this.ownerKey;
    this.lastCodeFamily = this.codeFamily;
    this.darkCode = dark;
    const manager = ui.getHostContext()?.resourceManager;
    if (!code || !this.language) {
      this.highlightSettled = true;
      return;
    }
    if (manager === undefined) { return; }
    const highlighter = this.highlighter ?? createDesktopMarkdownCodeHighlighter(
      (path: string): Promise<Uint8Array> => manager.getRawFileContent(path));
    this.highlighter = highlighter;
    highlighter.update(code, this.language).then((tokens: DesktopMarkdownCodeToken[][] | undefined): void => {
      if (this.mounted && this.shown && generation === this.generation && tokens !== undefined) {
        this.data.colors(tokens);
        this.highlightSettled = true;
      }
    }).catch((): void => {});
  }

  private tokenColor(token: DesktopMarkdownCodeToken): ResourceColor {
    return (this.darkCode ? token.dark : token.light) || $r('sys.color.font_primary');
  }

  private async copyCode(): Promise<void> {
    const code = desktopFileCodeSource(this.source);
    const generation = this.generation;
    if (!code || this.copied) { return; }
    const copied = await copyText(code);
    if (!this.mounted || generation !== this.generation) { return; }
    if (!copied) {
      // source-preview.tsx:92 `copyFailed` role="status"：失败短暂显示 1s 并播报。
      this.copyFailed = true;
      this.announceCopyFailure();
      this.copyTimer = setTimeout((): void => { this.copyFailed = false; }, 1000);
      return;
    }
    this.copied = true;
    this.copyTimer = setTimeout((): void => { this.copied = false; }, 1000);
  }

  private announceCopyFailure(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textResourceAnnouncedForAccessibility = $r('app.string.desktop_account_copy_failed');
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  /** source-preview.tsx:80 aria-label={t(copyStatus)}：复制 / 已复制 / 失败三态。 */
  private copyLabel(): Resource {
    if (this.copyFailed) { return $r('app.string.desktop_account_copy_failed'); }
    return this.copied ? $r('app.string.desktop_markdown_code_copied') : $r('app.string.desktop_markdown_code_copy');
  }

  @Builder
  private Toolbar() {
    // 基线：WebUI source/SourceBody.module.css `.toolbar`（padding 10 18 8 22、11/18 等宽语言标签）
    // 与 `.action`（24×24、radius-sm、hover interactive-bg-hover）；颜色保留原生系统主题。
    Row({ space: 12 }) {
      Text(this.language).key('desktopFileCodeLanguage').fontSize(Fs.MICRO).lineHeight(18)
        .fontFamily(this.codeFamily).wordBreak(WordBreak.BREAK_WORD)
        .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image(this.copied ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_session_copy'))
          .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
          .colorFilter($r('sys.color.font_secondary'))
      }.key('desktopFileCodeCopy').width(24).height(24).padding(0).borderRadius(Radius.S)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.copyLabel())
        .backgroundColor(this.copyHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
        .onClick((): void => { this.copyCode(); })
        .onHover((hovered: boolean): void => { this.copyHovered = hovered; })
        .hoverEffect(HoverEffect.None)
    }.width('100%').padding({ left: 22, right: 18, top: 10, bottom: 8 })
  }

  @Builder
  private SourceLines(width: Length) {
    List({ scroller: this.vertical }) {
      LazyForEach(this.data, (line: DesktopFileCodeRow): void => {
        ListItem() {
          Row({ space: 12 }) {
            Text(String(line.number)).key('desktopFileCodeNumber-' + line.number).width(this.numberWidth)
              .fontSize(CODE_SIZE).fontFamily(this.codeFamily).lineHeight(CODE_LINE).textAlign(TextAlign.End)
              .fontColor($r('sys.color.font_tertiary'))
            Text() {
              if (line.tokens !== undefined) {
                ForEach(line.tokens, (token: DesktopMarkdownCodeToken): void => {
                  Span(token.text).fontColor(this.tokenColor(token))
                    .fontStyle((token.fontStyle & 1) !== 0 ? FontStyle.Italic : FontStyle.Normal)
                    .fontWeight((token.fontStyle & 2) !== 0 ? FontWeight.Bold : FontWeight.Normal)
                }, (token: DesktopMarkdownCodeToken, index: number): string => String(index) + token.text)
              } else {
                Span(line.text || ' ')
              }
            }.key('desktopFileCodeLine-' + line.number).layoutWeight(1).fontSize(CODE_SIZE).fontFamily(this.codeFamily)
              .lineHeight(CODE_LINE).fontColor($r('sys.color.font_primary')).copyOption(CopyOptions.LocalDevice)
              .wordBreak(this.wrap ? WordBreak.BREAK_ALL : WordBreak.NORMAL)
          }.width('100%').padding({ left: 16, right: 16 }).alignItems(VerticalAlign.Top)
            .backgroundColor(line.number === this.markedLine && this.markHighlight ?
              $r('app.color.workspace_selection') : Color.Transparent)
        }
      }, (line: DesktopFileCodeRow): string => line.key)
    }.width(width).height('100%').padding({ top: 12, bottom: 12 }).scrollBar(BarState.Auto)
    .fadingEdge(true)
    .onReachEnd((): void => { this.onReachEnd(); })
  }

  build() {
    Column() {
      this.Toolbar()
      Column() {
        if (this.wrap) {
          this.SourceLines('100%')
        } else {
          Scroll(this.horizontal) {
            this.SourceLines(Math.max(this.viewWidth, this.codeWidth))
          }.key('desktopFileCodeHorizontal').width('100%').height('100%').scrollable(ScrollDirection.Horizontal)
          .fadingEdge(true)
            .align(Alignment.TopStart).scrollBar(BarState.Auto)
        }
      }.width('100%').layoutWeight(1).clip(true)
    }.key('desktopFileCodePreview').width('100%').height('100%')
      .onAreaChange((_old: Area, area: Area): void => { this.viewWidth = Number(area.width); })
  }
}
