import { util } from '@kit.ArkTS';
import { LengthMetrics } from '@kit.ArkUI';
import { common2D, drawing, text } from '@kit.ArkGraphics2D';
import { resourceManager } from '@kit.LocalizationKit';
import type { DesktopComposerDraft, DesktopDraftReference } from './DesktopDraftReferences';

const REFERENCE_ICON_VIEWBOX: number = 16;

export interface DesktopDraftQuoteMarker {
  offset: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

class ReferenceIconPath {
  readonly shape: drawing.Path = new drawing.Path();
  readonly filled: boolean;

  constructor(data: string, filled: boolean) {
    this.filled = filled;
    this.shape.buildFromSvgString(data);
  }
}

class DraftReferenceSpan extends CustomSpan {
  readonly wire: string;
  readonly reference: DesktopDraftReference;
  private readonly icon: ReferenceIconPath[];
  private readonly density: number;
  private readonly brush = new drawing.Brush();
  private readonly pen = new drawing.Pen();
  private readonly label: text.Paragraph;
  private readonly iconSize: number;
  private readonly labelStart: number;
  private readonly contentHeight: number;
  // 非 quote 标签共用的 business-tertiary 底：命令首删选中态与 `.reference:hover` 同色，只用这一支画刷。
  private readonly commandFill?: drawing.Brush;
  private commandSelected: boolean = false;
  private hovered: boolean = false;
  // 最近一次 onDraw 的真实像素矩形（半开区间）；hover 命中只读它，不查询布局/全文样式。
  private drawnBox?: common2D.Rect;
  private readonly quoteChanged: () => void;
  private readonly onMoved: (span: DraftReferenceSpan) => void;
  private quoteMark?: common2D.Rect;
  private quoteBox?: common2D.Rect;
  private layoutWidth: number = -1;
  private measuredWidth: number = 0;

  constructor(wire: string, reference: DesktopDraftReference, icon: ReferenceIconPath[], density: number,
    fontSize: number, fontFamily: string, color: common2D.Color, dark: boolean, quoteChanged: () => void,
    onMoved: (span: DraftReferenceSpan) => void) {
    super();
    this.wire = wire;
    this.reference = reference;
    this.quoteChanged = quoteChanged;
    this.onMoved = onMoved;
    this.icon = icon;
    this.density = density;
    const isQuote = reference.kind === 'quote';
    const isCommand = reference.kind === 'command';
    const iconSize = 14;
    this.iconSize = iconSize * density;
    // 原版 ReferenceChip 为 4px 内边距 + 14px 图标 + 3px 间隔；CommandChip 无图标，仅 4px 内边距。
    this.labelStart = (isQuote ? 20 : (isCommand ? 4 : (icon.length > 0 ? 21 : 0))) * density;
    this.contentHeight = Math.max(16, Math.ceil(fontSize / density));
    this.brush.setAntiAlias(true);
    this.brush.setColor(color);
    this.pen.setAntiAlias(true);
    this.pen.setColor(color);
    // 资源 SVG viewBox 为 16；引用图标缩到 14 后描边仍须保持原版 non-scaling-stroke 的 1vp。
    this.pen.setStrokeWidth(REFERENCE_ICON_VIEWBOX / iconSize);
    if (!isQuote) {
      this.commandFill = new drawing.Brush();
      this.commandFill.setAntiAlias(true);
      // composer-editor.module.css `.reference:hover` 与 `[data-selected] > .reference` 均为 business-tertiary
      // （亮 deepseek-100 rgb(228,237,253) / 暗 deepseek-800 rgb(52,65,91)）。
      this.commandFill.setColor(dark ? { alpha: 255, red: 52, green: 65, blue: 91 } :
        { alpha: 255, red: 228, green: 237, blue: 253 });
    }
    const style: text.TextStyle = { fontSize: fontSize, color: color, ellipsis: '…',
      fontFamilies: fontFamily ? fontFamily.split(',').map((name: string): string => name.trim()) : undefined };
    const layout: text.ParagraphStyle = { maxLines: 1, textStyle: style, wordBreak: text.WordBreak.BREAK_ALL };
    const builder = new text.ParagraphBuilder(layout, text.FontCollection.getGlobalInstance());
    builder.pushStyle(style);
    builder.addText(reference.label.replace(/[\r\n]/gu, ' '));
    this.label = builder.build();
  }

  onMeasure(info: CustomSpanMeasureInfo): CustomSpanMetrics {
    const available = info.maxWidth ?? Infinity;
    // QuotePreview.module.css:6 `.quote { max-width: min(80%, 300px) }`：按本次 measure 给出的可用宽度取 80%，
    // 上限 300vp；其余引用 chip 保留 240vp。
    const limit = this.reference.kind === 'quote' ? Math.min(available * 0.8, 300 * this.density) :
      Math.min(available, 240 * this.density);
    // QuotePreview.module.css:1-13：.quote padding 0；其余引用 chip 保留 4vp 内边距。
    const padding = (this.commandFill !== undefined ||
      (this.reference.kind !== 'quote' && this.icon.length > 0) ? 4 : 0) * this.density;
    if (limit !== this.layoutWidth) {
      this.layoutWidth = limit;
      this.label.layoutSync(Math.max(0, limit - this.labelStart - padding));
    }
    this.measuredWidth = Math.min(limit, this.labelStart + Math.ceil(this.label.getMaxIntrinsicWidth()) + padding);
    return { width: this.measuredWidth / this.density,
      height: this.contentHeight };
  }

  onDraw(context: DrawContext, info: CustomSpanDrawInfo): void {
    const canvas = context.canvas;
    const rect: common2D.Rect = { left: info.x, top: info.lineTop, right: info.x + this.measuredWidth, bottom: info.lineBottom };
    if (this.commandFill !== undefined) {
      const prev = this.drawnBox;
      if (prev === undefined || prev.left !== rect.left || prev.top !== rect.top ||
        prev.right !== rect.right || prev.bottom !== rect.bottom) {
        this.drawnBox = rect;
        if (prev !== undefined && this.hovered) {
          // 滚动/回流/换行让悬停中的标签移位：立刻撤掉底色并通知 editor，避免停在旧位置。
          this.hovered = false;
          this.onMoved(this);
        }
      }
      if (this.commandSelected || this.hovered) {
        // 圆角 --dsw-radius-sm = 8px；hover 与命令选中态同底，只画一层。
        const radius = 8 * this.density;
        canvas.attachBrush(this.commandFill);
        canvas.drawRoundRect(new drawing.RoundRect(rect, radius, radius));
        canvas.detachBrush();
      }
    }
    if (this.reference.kind === 'quote') {
      // QuotePreview.module.css:1-13/74-84：.quote 无底色；16×16 图标与叉号由输入区透明 overlay 互斥绘制，
      // CustomSpan 只登记 16×16 删除命中框（居中对齐）与整段引用文字框（文字 hover 传给原生）。
      const size = 16 * this.density;
      const top = Math.round((rect.top + rect.bottom - size) / 2);
      const mark: common2D.Rect = { left: rect.left, top: top, right: rect.left + size, bottom: top + size };
      const box = this.quoteBox;
      const old = this.quoteMark;
      if (box === undefined || old === undefined || box.left !== rect.left || box.top !== rect.top ||
        box.right !== rect.right || box.bottom !== rect.bottom || old.left !== mark.left || old.top !== mark.top ||
        old.right !== mark.right || old.bottom !== mark.bottom) {
        this.quoteBox = rect;
        this.quoteMark = mark;
        this.quoteChanged();
      }
    }
    if (this.reference.kind !== 'quote' && this.icon.length > 0) {
      const scale = this.iconSize / REFERENCE_ICON_VIEWBOX;
      canvas.save();
      canvas.translate(info.x + 4 * this.density, (info.lineTop + info.lineBottom - this.iconSize) / 2);
      canvas.scale(scale, scale);
      for (const path of this.icon) {
        if (path.filled) { canvas.attachBrush(this.brush); }
        else { canvas.attachPen(this.pen); }
        canvas.drawPath(path.shape);
        if (path.filled) { canvas.detachBrush(); }
        else { canvas.detachPen(); }
      }
      canvas.restore();
    }
    this.label.paint(canvas, info.x + this.labelStart, info.baseline - this.label.getAlphabeticBaseline());
  }

  selectCommand(selected: boolean): void {
    if (this.commandFill === undefined || selected === this.commandSelected) { return; }
    this.commandSelected = selected;
    this.invalidate();
  }

  setHovered(hovered: boolean): void {
    if (this.commandFill === undefined || this.hovered === hovered) { return; }
    this.hovered = hovered;
    this.invalidate();
  }

  contains(x: number, y: number): boolean {
    if (this.reference.kind === 'quote') { return false; }
    const box = this.drawnBox;
    return box !== undefined && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  }

  hitsQuoteMarker(x: number, y: number): boolean {
    const box = this.quoteMark;
    return box !== undefined && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  }

  hitsQuote(x: number, y: number): boolean {
    if (this.reference.kind !== 'quote') { return false; }
    const box = this.quoteBox;
    return box !== undefined && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  }

  marker(offset: number, ui: UIContext, width: number, height: number): DesktopDraftQuoteMarker | undefined {
    const rect = this.quoteMark;
    if (rect === undefined) { return undefined; }
    const left = Math.max(0, ui.px2vp(rect.left));
    const top = Math.max(0, ui.px2vp(rect.top));
    const right = Math.min(width, ui.px2vp(rect.right));
    const bottom = Math.min(height, ui.px2vp(rect.bottom));
    if (right - left < 8 || bottom - top < 8) { return undefined; }
    return { offset: offset, x: left, y: top, width: right - left, height: bottom - top };
  }
}

export class DesktopDraftEditor {
  readonly controller = new RichEditorStyledStringController();
  private readonly icons = new Map<string, ReferenceIconPath[]>();
  private readonly colors = new Map<boolean, common2D.Color>();
  // 当前 StyledString 内的全部引用 span（含 quote），按编辑器实时 offset 索引：format() 建表，read() 用已有遍历回填并剔除
  // 已被删除/撤销的旧 span（不再出现在遍历结果里），因此不会幽灵命中；空串、无引用、换页、dispose 时清空。
  private readonly spans = new Map<number, DraftReferenceSpan>();
  private hoveredSpan?: DraftReferenceSpan;

  private icon(ui: UIContext, kind: string): ReferenceIconPath[] {
    if (kind === 'skill' || kind === 'command' || kind === 'quote') { return []; }
    const cached = this.icons.get(kind);
    if (cached !== undefined) { return cached; }
    const paths: ReferenceIconPath[] = [];
    const resource = kind === 'session' ? $r('app.media.dsh_inline_reference_session') :
      (kind === 'directory' ? $r('app.media.dsh_inline_reference_folder') : $r('app.media.dsh_inline_reference_file'));
    try {
      const bytes = ui.getHostContext()?.resourceManager.getMediaContentSync(resource.id);
      if (bytes !== undefined) {
        const svg = util.TextDecoder.create('utf-8').decodeToString(bytes);
        const pathPattern = /<path\b([^>]+)>/gu;
        let match = pathPattern.exec(svg);
        while (match !== null) {
          const data = /\bd="([^"]+)"/u.exec(match[1]);
          if (data !== null) { paths.push(new ReferenceIconPath(data[1], /\bfill="#/u.test(match[1]))); }
          match = pathPattern.exec(svg);
        }
      }
    } catch (_) {
      // The label remains editable when the resource cannot be loaded.
    }
    this.icons.set(kind, paths);
    return paths;
  }

  private color(ui: UIContext, dark: boolean): common2D.Color {
    const cached = this.colors.get(dark);
    if (cached !== undefined) { return cached; }
    const manager = ui.getHostContext()?.resourceManager;
    let value = dark ? 0x7AAAFF : 0x4176E6;
    if (manager !== undefined) {
      try {
        const config = manager.getConfigurationSync();
        config.colorMode = dark ? resourceManager.ColorMode.DARK : resourceManager.ColorMode.LIGHT;
        value = manager.getOverrideResourceManager(config).getColorSync($r('app.color.desktop_reference_text').id);
      } catch (_) {
        // Keep the reference readable while resource configuration is changing.
      }
    }
    const color: common2D.Color = { alpha: 255, red: (value >> 16) & 255, green: (value >> 8) & 255, blue: value & 255 };
    this.colors.set(dark, color);
    return color;
  }

  format(draft: DesktopComposerDraft, ui: UIContext, dark: boolean, size: number, family: string,
    quoteChanged: () => void, openFile: (event: ClickEvent, wire: string) => void): StyledString {
    this.resetSpans();
    if (!draft.text) { return new StyledString(''); }
    const style: StyleOptions = { styledKey: StyledStringKey.FONT,
      styledValue: new TextStyle({ fontSize: LengthMetrics.fp(size), fontFamily: family }) };
    if (draft.references.length === 0) { return new StyledString(draft.text, [style]); }
    const value = new MutableStyledString('');
    const density = ui.vp2px(1);
    const fontSize = ui.fp2px(size);
    const color = this.color(ui, dark);
    let start = 0;
    for (const reference of draft.references) {
      if (reference.start > start) {
        value.appendStyledString(new StyledString(draft.text.slice(start, reference.start), [style]));
      }
      const wire = draft.text.slice(reference.start, reference.end);
      // QuotePreview.module.css:11：.quote 字色继承 --dsw-alias-state-business-primary；原生 desktop_reference_text
      // 即 #4176E6 / #7AAAFF（deepseek-500/400），故 quote 与其余引用同用 color，不再走灰色；图标由 overlay 绘制。
      const paths = this.icon(ui, reference.kind);
      const editorOffset = value.length;
      const span = new DraftReferenceSpan(wire, reference, paths,
        density, fontSize, family, color, dark, quoteChanged, (moved: DraftReferenceSpan): void => { this.spanMoved(moved); });
      this.spans.set(editorOffset, span);
      value.appendStyledString(new StyledString(span));
      if (reference.kind === 'file') {
        value.setStyle({ start: editorOffset, length: 1, styledKey: StyledStringKey.GESTURE,
          styledValue: new GestureStyle({ onClick: (event: ClickEvent): void => { openFile(event, wire); } }) });
      }
      start = reference.end;
    }
    if (start < draft.text.length) { value.appendStyledString(new StyledString(draft.text.slice(start), [style])); }
    return value;
  }

  private resetSpans(): void {
    this.clearHover();
    this.spans.clear();
  }

  private spanMoved(span: DraftReferenceSpan): void {
    if (this.hoveredSpan === span) { this.hoveredSpan = undefined; }
  }

  /**
   * 原版 `.reference:hover` 与 `.quote:hover` 共用一次像素命中：只读 format()/read() 回填的活跃 span 索引
   * 及其最近 onDraw 真实矩形，不查 controller / 全文样式。`.contains` 只认普通引用 chip，返回值为悬停中的
   * quote 编辑器 offset（无则 -1），交由输入区切换整段引用的引号/叉号。
   */
  hoverAt(x: number, y: number, ui: UIContext): number {
    if (this.spans.size === 0) { return -1; }
    const pxX = ui.vp2px(x);
    const pxY = ui.vp2px(y);
    let target: DraftReferenceSpan | undefined = undefined;
    let quote: number = -1;
    for (const offset of this.spans.keys()) {
      const span = this.spans.get(offset);
      if (span === undefined) { continue; }
      if (span.contains(pxX, pxY)) { target = span; break; }
      if (span.hitsQuote(pxX, pxY)) { quote = offset; break; }
    }
    if (target === this.hoveredSpan) { return quote; }
    const previous = this.hoveredSpan;
    this.hoveredSpan = target;
    if (previous !== undefined) { previous.setHovered(false); }
    if (target !== undefined) { target.setHovered(true); }
    return quote;
  }

  clearHover(): void {
    const previous = this.hoveredSpan;
    if (previous === undefined) { return; }
    this.hoveredSpan = undefined;
    previous.setHovered(false);
  }

  dispose(): void {
    this.resetSpans();
    this.icons.clear();
    this.colors.clear();
  }

  quoteMarkerAt(x: number, y: number, ui: UIContext): number {
    const value = this.controller.getStyledString();
    if (value.length === 0) { return -1; }
    const pxX = ui.vp2px(x);
    const pxY = ui.vp2px(y);
    for (const style of value.getStyles(0, value.length, StyledStringKey.CUSTOM_SPAN)) {
      const span = style.styledValue;
      if (span instanceof DraftReferenceSpan && span.hitsQuoteMarker(pxX, pxY)) { return style.start; }
    }
    return -1;
  }

  selectCommand(selected: boolean): void {
    const value = this.controller.getStyledString();
    if (value.length === 0) { return; }
    for (const style of value.getStyles(0, 1, StyledStringKey.CUSTOM_SPAN)) {
      const span = style.styledValue;
      if (span instanceof DraftReferenceSpan && span.reference.kind === 'command') { span.selectCommand(selected); }
    }
  }

  quoteMarkers(ui: UIContext, width: number, height: number): DesktopDraftQuoteMarker[] {
    const value = this.controller.getStyledString();
    const markers: DesktopDraftQuoteMarker[] = [];
    if (value.length === 0) { return markers; }
    for (const style of value.getStyles(0, value.length, StyledStringKey.CUSTOM_SPAN)) {
      const span = style.styledValue;
      if (!(span instanceof DraftReferenceSpan)) { continue; }
      const marker = span.marker(style.start, ui, width, height);
      if (marker !== undefined) { markers.push(marker); }
    }
    return markers;
  }

  read(): DesktopComposerDraft {
    const value = this.controller.getStyledString();
    const visible = value.getString();
    const references: DesktopDraftReference[] = [];
    let wire = '';
    let start = 0;
    // 复用既有全量遍历回填实时索引：旧 span 若已不在 StyledString 中就被剔除，悬停引用随之清掉。
    this.spans.clear();
    let hoveredLive = false;
    if (value.length > 0) {
      const spans = value.getStyles(0, value.length, StyledStringKey.CUSTOM_SPAN);
      spans.sort((left: SpanStyle, right: SpanStyle): number => left.start - right.start);
      for (const style of spans) {
        const span = style.styledValue;
        if (!(span instanceof DraftReferenceSpan) || style.start < start) { continue; }
        if (span === this.hoveredSpan) { hoveredLive = true; }
        this.spans.set(style.start, span);
        wire += visible.slice(start, style.start);
        references.push({ start: wire.length, end: wire.length + span.wire.length,
          kind: span.reference.kind, label: span.reference.label });
        wire += span.wire;
        start = style.start + style.length;
      }
    }
    // 复用上面的 span 遍历：只有旧 span 已不在 StyledString 里才清 hover，selection 校验读取不误清。
    if (this.hoveredSpan !== undefined && !hoveredLive) { this.clearHover(); }
    return { text: wire + visible.slice(start), references: references };
  }
}
