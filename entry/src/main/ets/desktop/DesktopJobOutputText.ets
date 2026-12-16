import { LengthMetrics } from '@kit.ArkUI';
import type { DesktopJobAnsiRun, DesktopJobAnsiStyle } from './terminal/DesktopJobAnsiOutput';

export interface DesktopJobOutputText {
  text: string;
  styles: StyleOptions[];
}

function outputColor(color?: string): ResourceColor {
  switch (color) {
    case 'var(--dsw-alias-label-tertiary)': return $r('sys.color.font_tertiary');
    case 'var(--dsw-alias-state-error-primary)': return $r('app.color.desktop_state_error_primary');
    case 'var(--dsw-alias-state-error-secondary)': return $r('app.color.desktop_state_error_secondary');
    case 'var(--dsw-alias-state-success-primary)': return $r('app.color.desktop_state_success_primary');
    case 'var(--dsw-alias-state-success-secondary)': return $r('app.color.desktop_state_success_secondary');
    case 'var(--dsw-alias-state-warn-primary)': return $r('app.color.desktop_state_warn_primary');
    case 'var(--dsw-alias-state-warn-secondary)': return $r('app.color.desktop_state_warn_secondary');
    case 'var(--dsw-alias-state-business-primary)': return $r('app.color.desktop_state_business_primary');
    // design-platform.css:6,14,17 static-blue-400/500/600 = rgb(96,165,250)/rgb(59,130,246)/rgb(37,99,235)。
    case 'var(--dsw-static-blue-400)': return '#60A5FA';
    case 'var(--dsw-static-blue-500)': return '#3B82F6';
    case 'var(--dsw-static-blue-600)': return '#2563EB';
  }
  if (color?.startsWith('rgb(')) {
    const channels = color.slice(4, -1).split(',').map((channel: string): number => Number(channel.trim()));
    if (channels.length === 3 && channels.every((channel: number): boolean =>
      Number.isInteger(channel) && channel >= 0 && channel <= 255)) {
      return (0xFF000000 | channels[0] << 16 | channels[1] << 8 | channels[2]) >>> 0;
    }
  }
  return $r('sys.color.font_primary');
}

function dimColor(ui: UIContext, color: ResourceColor): ResourceColor {
  try {
    const value = typeof color === 'number' ? color : typeof color === 'string' ? Number.parseInt(color.slice(1), 16) :
      ui.getHostContext()?.resourceManager.getColorSync(color.id);
    return value === undefined || !Number.isFinite(value) ? color : ((value & 0xFFFFFF) | 0xB3000000) >>> 0;
  } catch (_) { return color; }
}

function appendStyles(ui: UIContext, styles: StyleOptions[], start: number, length: number,
  style: DesktopJobAnsiStyle, codeFamily: string): void {
  const color = outputColor(style.color);
  styles.push({ start: start, length: length, styledKey: StyledStringKey.FONT,
    styledValue: new TextStyle({ fontFamily: codeFamily, fontSize: LengthMetrics.fp(12),
      fontColor: style.opacity === undefined ? color : dimColor(ui, color),
      fontWeight: style.fontWeight ?? FontWeight.Normal,
      fontStyle: style.fontStyle === 'italic' ? FontStyle.Italic : FontStyle.Normal }) });
  if (style.backgroundColor !== undefined) {
    styles.push({ start: start, length: length, styledKey: StyledStringKey.BACKGROUND_COLOR,
      styledValue: new BackgroundColorStyle({ color: outputColor(style.backgroundColor), radius: 0 }) });
  }
  if (style.textDecoration !== undefined) {
    styles.push({ start: start, length: length, styledKey: StyledStringKey.DECORATION,
      styledValue: new DecorationStyle({ color: color, type: style.textDecoration === 'underline' ?
        TextDecorationType.Underline : TextDecorationType.LineThrough }) });
  }
}

export function formatDesktopJobOutput(ui: UIContext, lines: DesktopJobAnsiRun[][],
  hiddenText: (text: string) => string, codeFamily: string = 'monospace'): DesktopJobOutputText {
  const count = lines.length > 1 && lines[lines.length - 1].length === 0 ? lines.length - 1 : lines.length;
  let text = '';
  const styles: StyleOptions[] = [];
  for (let index = 0; index < count; index++) {
    if (index > 0) { text += '\n'; }
    for (const run of lines[index]) {
      const start = text.length;
      const style = run.style;
      text += style?.visibility === 'hidden' ? hiddenText(run.text) : run.text;
      if (text.length > start && style !== undefined) {
        appendStyles(ui, styles, start, text.length - start, style, codeFamily);
      }
    }
  }
  return { text: text, styles: styles };
}
