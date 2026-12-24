const RGB_RADIX = 16777216;
const NO_OVERRIDE = -1;
const CACHE_LIMIT = 512;

function makeChannelLuminance(): Float64Array {
  const result = new Float64Array(256);
  for (let index = 0; index < result.length; index++) {
    const channel = index / 255;
    result[index] = channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }
  return result;
}

const CHANNEL_LUMINANCE = makeChannelLuminance();

function luminanceOf(red: number, green: number, blue: number): number {
  return 0.2126 * CHANNEL_LUMINANCE[red] + 0.7152 * CHANNEL_LUMINANCE[green] + 0.0722 * CHANNEL_LUMINANCE[blue];
}

function rgbLuminance(rgb: number): number {
  return luminanceOf((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255);
}

function contrast(left: number, right: number): number {
  return left < right ? (right + 0.05) / (left + 0.05) : (left + 0.05) / (right + 0.05);
}

function step(channel: number, towardWhite: boolean): number {
  return towardWhite ? channel + Math.ceil(0.1 * (255 - channel)) : channel - Math.ceil(0.1 * channel);
}

function changeLuminance(foreground: number, backgroundLum: number, minimum: number, towardWhite: boolean): number {
  let red = (foreground >> 16) & 255;
  let green = (foreground >> 8) & 255;
  let blue = foreground & 255;
  const limit = towardWhite ? 255 : 0;
  while ((red !== limit || green !== limit || blue !== limit) &&
    contrast(backgroundLum, luminanceOf(red, green, blue)) < minimum) {
    red = step(red, towardWhite);
    green = step(green, towardWhite);
    blue = step(blue, towardWhite);
  }
  return (red << 16) | (green << 8) | blue;
}

/** Returns an opaque color, or -1 when xterm leaves the current style intact. */
export function terminalTextContrastColor(background: number, foreground: number, dim: boolean): number {
  const minimum = dim ? 2.25 : 4.5;
  const backgroundLum = rgbLuminance(background);
  const foregroundLum = rgbLuminance(foreground);
  if (contrast(backgroundLum, foregroundLum) >= minimum) { return NO_OVERRIDE; }

  const towardWhite = foregroundLum >= backgroundLum;
  const first = changeLuminance(foreground, backgroundLum, minimum, towardWhite);
  const firstRatio = contrast(backgroundLum, rgbLuminance(first));
  if (firstRatio >= minimum) { return first; }
  const other = changeLuminance(foreground, backgroundLum, minimum, !towardWhite);
  return firstRatio > contrast(backgroundLum, rgbLuminance(other)) ? first : other;
}

export function terminalGlyphIsBackground(glyph: number): boolean {
  return (glyph >= 0x2500 && glyph <= 0x259f) || (glyph >= 0xe0a4 && glyph <= 0xe0d6);
}

/** One Canvas's small cache. Packed keys are exact integers below 2^49. */
export class DesktopTerminalTextContrast {
  private readonly colors = new Map<number, string>();

  size(): number { return this.colors.size; }

  /** background and foreground are packed opaque RGB. An empty result leaves the caller's existing style. */
  resolve(background: number, foreground: number, dim: boolean, glyph: number): string {
    if (terminalGlyphIsBackground(glyph)) { return ''; }
    const key = (background * RGB_RADIX + foreground) * 2 + (dim ? 1 : 0);
    const cached = this.colors.get(key);
    if (cached !== undefined) { return cached; }

    const rgb = terminalTextContrastColor(background, foreground, dim);
    const color = rgb === NO_OVERRIDE ? '' : '#' + rgb.toString(16).padStart(6, '0');
    if (this.colors.size >= CACHE_LIMIT) {
      const oldest = this.colors.keys().next();
      if (!oldest.done) { this.colors.delete(oldest.value); }
    }
    this.colors.set(key, color);
    return color;
  }
}
