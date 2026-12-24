import { util } from '@kit.ArkTS';
import { ColorMetrics } from '@kit.ArkUI';
import { common2D, drawing, text } from '@kit.ArkGraphics2D';
import { image } from '@kit.ImageKit';
import type { DesktopMarkdownMathPicture, DesktopMarkdownMathSystemText } from './DesktopMarkdownMathEngine';

function arkColorOf(css: string): string {
  if (css.startsWith('#') && (css.length === 4 || css.length === 5)) {
    let expanded = '#';
    for (let index = 1; index < css.length; index++) { expanded += css.charAt(index).repeat(2); }
    return arkColorOf(expanded);
  }
  if (css.startsWith('#') && css.length === 9) { return '#' + css.slice(7, 9) + css.slice(1, 7); }
  return css;
}

function textColor(color: string, fallback: ColorMetrics): common2D.Color {
  let value = fallback;
  try { value = ColorMetrics.resourceColor(arkColorOf(color)); } catch (_) {}
  return { alpha: value.alpha, red: value.red, green: value.green, blue: value.blue };
}

function paintSystemText(canvas: drawing.Canvas, run: DesktopMarkdownMathSystemText, scaleX: number, scaleY: number,
  layoutWidth: number, foreground: ColorMetrics): void {
  const style: text.TextStyle = { fontSize: run.size * scaleY, color: textColor(run.color, foreground),
    fontWeight: run.bold ? text.FontWeight.W700 : text.FontWeight.W400,
    fontStyle: run.italic ? text.FontStyle.ITALIC : text.FontStyle.NORMAL };
  const layout: text.ParagraphStyle = { maxLines: 1, textStyle: style, wordBreak: text.WordBreak.BREAK_ALL };
  const builder = new text.ParagraphBuilder(layout, text.FontCollection.getGlobalInstance());
  builder.pushStyle(style);
  builder.addText(run.text);
  const paragraph = builder.build();
  paragraph.layoutSync(layoutWidth);
  const naturalWidth = paragraph.getMaxIntrinsicWidth();
  if (naturalWidth >= layoutWidth) { paragraph.layoutSync(Math.ceil(naturalWidth) + 1); }
  const glyphScale = naturalWidth > 0 ? Math.min(1, run.width * scaleX / naturalWidth) : 1;
  canvas.save();
  canvas.translate(run.x * scaleX, run.baseline * scaleY - paragraph.getAlphabeticBaseline());
  canvas.scale(glyphScale, 1);
  paragraph.paint(canvas, 0, 0);
  canvas.restore();
}

function compositeMathText(vector: image.PixelMap, picture: DesktopMarkdownMathPicture, size: image.Size):
  image.PixelMap | undefined {
  let bitmap: image.PixelMap | undefined;
  try {
    // An editable destination works even when the SVG decoder's PixelMap is immutable.
    bitmap = image.createPixelMapSync({ size: size, editable: true, pixelFormat: image.PixelMapFormat.RGBA_8888 });
    const canvas = new drawing.Canvas(bitmap);
    canvas.drawImage(vector, 0, 0);
    const foreground = ColorMetrics.resourceColor(arkColorOf(picture.foreground));
    for (const run of picture.systemText) {
      paintSystemText(canvas, run, size.width / picture.width, size.height / picture.height, size.width * 2, foreground);
    }
    return bitmap;
  } catch (_) {
    bitmap?.release().catch((): void => {});
    return undefined;
  }
}

/** Decode the trusted local outline into an ArkUI ImageSpan-compatible PixelMap. */
export async function decodeDesktopMarkdownMath(picture: DesktopMarkdownMathPicture, fontPixels: number):
  Promise<image.PixelMap | undefined> {
  const bytes = new util.TextEncoder().encodeInto(picture.svg);
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  let source: image.ImageSource | undefined;
  try {
    source = image.createImageSource(buffer);
    const scale = Math.min(Math.max(1, fontPixels), 2048 / Math.max(picture.width, picture.height));
    const size: image.Size = { width: Math.max(1, Math.round(picture.width * scale)),
      height: Math.max(1, Math.round(picture.height * scale)) };
    const vector = await source.createPixelMap({ desiredSize: size });
    if (picture.systemText.length === 0) { return vector; }
    try { return compositeMathText(vector, picture, size); }
    finally { vector.release().catch((): void => {}); }
  } catch (_) { return undefined; }
  finally { source?.release().catch((): void => {}); }
}
