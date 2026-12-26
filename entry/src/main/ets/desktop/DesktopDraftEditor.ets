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
  private readonly quoteFill?: drawing.Brush;
  private readonly commandFill?: drawing.Brush;
  private commandSelected: boolean = false;
  private readonly quoteChanged: () => void;
  private quoteMark?: common2D.Rect;
  private layoutWidth: number = -1;
  private measuredWidth: number = 0;

  constructor(wire: string, reference: DesktopDraftReference, icon: ReferenceIconPath[], density: number,
    fontSize: number, fontFamily: string, color: common2D.Color, dark: boolean, quoteChanged: () => void) {
    super();
    this.wire = wire;
    this.reference = reference;
    this.quoteChanged = quoteChanged;
    this.icon = icon;
    this.density = density;
    const isQuote = reference.kind === 'quote';
    const isCommand = reference.kind === 'command';
    const iconSize = isQuote ? REFERENCE_ICON_VIEWBOX : 14;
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
    if (isQuote) {
      this.quoteFill = new drawing.Brush();
      this.quoteFill.setAntiAlias(true);
      this.quoteFill.setColor(dark ? { alpha: 255, red: 51, green: 52, blue: 58 } :
        { alpha: 255, red: 236, green: 237, blue: 240 });
    }
    if (isCommand) {
      this.commandFill = new drawing.Brush();
      this.commandFill.setAntiAlias(true);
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
    const limit = Math.min(info.maxWidth ?? Infinity, 240 * this.density);
    const padding = (this.quoteFill !== undefined ? 5 :
      (this.commandFill !== undefined || this.icon.length > 0 ? 4 : 0)) * this.density;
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
    if (this.commandSelected && this.commandFill !== undefined) {
      const rect: common2D.Rect = { left: info.x, top: info.lineTop, right: info.x + this.measuredWidth, bottom: info.lineBottom };
      const radius = 8 * this.density;
      canvas.attachBrush(this.commandFill);
      canvas.drawRoundRect(new drawing.RoundRect(rect, radius, radius));
      canvas.detachBrush();
    }
    if (this.quoteFill !== undefined) {
      const rect: common2D.Rect = { left: info.x, top: info.lineTop, right: info.x + this.measuredWidth, bottom: info.lineBottom };
      const radius = 5 * this.density;
      canvas.attachBrush(this.quoteFill);
      canvas.drawRoundRect(new drawing.RoundRect(rect, radius, radius));
      canvas.detachBrush();
      const mark = this.quoteMark;
      const right = Math.min(rect.right, rect.left + this.labelStart);
      if (mark === undefined || mark.left !== rect.left || mark.top !== rect.top || mark.right !== right || mark.bottom !== rect.bottom) {
        this.quoteMark = { left: rect.left, top: rect.top, right: right, bottom: rect.bottom };
        this.quoteChanged();
      }
    }
    if (this.icon.length > 0) {
      const scale = this.iconSize / REFERENCE_ICON_VIEWBOX;
      canvas.save();
      canvas.translate(info.x + (this.quoteFill !== undefined ? 0 : 4 * this.density),
        (info.lineTop + info.lineBottom - this.iconSize) / 2);
      canvas.scale(scale, scale);
      if (this.quoteFill !== undefined) { canvas.translate(4, 4.8); }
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

  hitsQuoteMarker(x: number, y: number): boolean {
    const box = this.quoteMark;
    return box !== undefined && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  }

  marker(offset: number, ui: UIContext, width: number, height: number): DesktopDraftQuoteMarker | undefined {
    const rect = this.quoteMark;
    if (rect === undefined) { return undefined; }
    const left = Math.max(12, ui.px2vp(rect.left));
    const top = Math.max(10, ui.px2vp(rect.top));
    const right = Math.min(width - 12, ui.px2vp(rect.right));
    const bottom = Math.min(height, ui.px2vp(rect.bottom));
    if (right - left < 8 || bottom - top < 8) { return undefined; }
    return { offset: offset, x: left, y: top, width: right - left, height: bottom - top };
  }
}

export class DesktopDraftEditor {
  readonly controller = new RichEditorStyledStringController();
  private readonly icons = new Map<string, ReferenceIconPath[]>();
  private readonly colors = new Map<boolean, common2D.Color>();

  private icon(ui: UIContext, kind: string): ReferenceIconPath[] {
    if (kind === 'skill' || kind === 'command') { return []; }
    const cached = this.icons.get(kind);
    if (cached !== undefined) { return cached; }
    const paths: ReferenceIconPath[] = [];
    const resource = kind === 'quote' ? $r('app.media.dsh_message_quote') :
      kind === 'session' ? $r('app.media.dsh_inline_reference_session') :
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
      const ink: common2D.Color = reference.kind === 'quote' ? (dark ? { alpha: 255, red: 188, green: 190, blue: 197 } :
        { alpha: 255, red: 87, green: 90, blue: 99 }) : color;
      const editorOffset = value.length;
      value.appendStyledString(new StyledString(new DraftReferenceSpan(wire, reference, this.icon(ui, reference.kind),
        density, fontSize, family, ink, dark, quoteChanged)));
      if (reference.kind === 'file') {
        value.setStyle({ start: editorOffset, length: 1, styledKey: StyledStringKey.GESTURE,
          styledValue: new GestureStyle({ onClick: (event: ClickEvent): void => { openFile(event, wire); } }) });
      }
      start = reference.end;
    }
    if (start < draft.text.length) { value.appendStyledString(new StyledString(draft.text.slice(start), [style])); }
    return value;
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
    if (value.length > 0) {
      const spans = value.getStyles(0, value.length, StyledStringKey.CUSTOM_SPAN);
      spans.sort((left: SpanStyle, right: SpanStyle): number => left.start - right.start);
      for (const style of spans) {
        const span = style.styledValue;
        if (!(span instanceof DraftReferenceSpan) || style.start < start) { continue; }
        wire += visible.slice(start, style.start);
        references.push({ start: wire.length, end: wire.length + span.wire.length,
          kind: span.reference.kind, label: span.reference.label });
        wire += span.wire;
        start = style.start + style.length;
      }
    }
    return { text: wire + visible.slice(start), references: references };
  }
}
