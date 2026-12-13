import { getNumber, getString } from 'connection';

export const DESKTOP_THEME_NS: string = 'ui-theme';

export interface DesktopTypography {
  textSize: number;
  codeSize: number;
  terminalSize: number;
  textFamily: string;
  codeFamily: string;
  terminalFamily: string;
}

export interface DesktopTheme {
  appearance: string;
  typography: DesktopTypography;
}

export interface DesktopFontSizeSpec {
  field: string;
  minimum: number;
  maximum: number;
  defaultValue: number;
}

export interface DesktopFontSizeOperation {
  op: 'set';
  path: string[];
  value: number;
}

export const DESKTOP_TEXT_SIZE: DesktopFontSizeSpec = { field: 'fontSize', minimum: 10, maximum: 22, defaultValue: 14 };
export const DESKTOP_CODE_SIZE: DesktopFontSizeSpec = { field: 'codeFontSize', minimum: 10, maximum: 16, defaultValue: 11 };
export const DESKTOP_TERMINAL_SIZE: DesktopFontSizeSpec = {
  field: 'terminalFontSize', minimum: 10, maximum: 20, defaultValue: 13
};

export const DEFAULT_DESKTOP_TYPOGRAPHY: DesktopTypography = {
  textSize: DESKTOP_TEXT_SIZE.defaultValue, codeSize: DESKTOP_CODE_SIZE.defaultValue,
  terminalSize: DESKTOP_TERMINAL_SIZE.defaultValue, textFamily: '', codeFamily: 'monospace', terminalFamily: 'monospace'
};

const GENERIC_FONTS: Set<string> = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif',
  'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', '-apple-system', 'blinkmacsystemfont'
]);
const FONT_CONTROL = new RegExp('["\'\\\\<>\\u0000-\\u001f\\u007f]', 'g');
const FONT_SPACES = new RegExp('\\s+', 'g');

function fontNames(value: string): string[] {
  return value.split(',').map((part: string): string => part.replace(FONT_CONTROL, '').replace(FONT_SPACES, ' ').trim())
    .filter((part: string): boolean => part.length > 0);
}

export function desktopFontDocumentValue(value: string): string {
  return fontNames(value).map((name: string): string => GENERIC_FONTS.has(name.toLowerCase()) ? name : `"${name}"`)
    .join(', ');
}

/**
 * 输入框里显示给用户的字体列表：文档值会给非通用字体加引号（`"Arial"`），
 * 用户看到的和 Web 端一致，应该是不带引号的 `Arial`。直接在文档值上继续输入
 * 会拼出 `"Arial"mono` 这种无法解析的字体族，Host 归一后等于清空——真机上
 * 表现为“字体输入为空”。
 */
export function desktopFontInputValue(value: string): string {
  return fontNames(value).join(', ');
}

export function desktopFontSize(value: number | undefined, spec: DesktopFontSizeSpec): number {
  return value !== undefined && Number.isInteger(value) && value >= spec.minimum && value <= spec.maximum ?
    value : spec.defaultValue;
}

/**
 * 原版 body 轴上的 px 增量（`--dsh-content-font-delta` = 内容字号 − 14）。
 * 披露行（DisclosureRow / ToolRow 组头 / SkillRow）的行高、图标盒与图标边都按它缩放。
 */
export function desktopContentFontDelta(bodySize: number): number {
  return bodySize - 14;
}

/**
 * 原版 `--dsh-content-font-size-secondary`：正文下一档，
 * 公式 `min(body − 1, max(13, body − 2))`（≤14 减 1，>14 减 2 且不低于 13）。
 */
export function desktopSecondaryFontSize(bodySize: number): number {
  return bodySize <= 14 ? bodySize - 1 : Math.max(13, bodySize - 2);
}

export function desktopAppearance(value: string | undefined): string {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function desktopThemeFrom(section: Object): DesktopTheme {
  const code = fontNames(getString(section, 'codeFontFamily') ?? '');
  if (!code.includes('monospace')) { code.push('monospace'); }
  const terminal = fontNames(getString(section, 'terminalFontFamily') ?? '');
  return {
    appearance: desktopAppearance(getString(section, 'preference')),
    typography: {
      textSize: desktopFontSize(getNumber(section, DESKTOP_TEXT_SIZE.field), DESKTOP_TEXT_SIZE),
      codeSize: desktopFontSize(getNumber(section, DESKTOP_CODE_SIZE.field), DESKTOP_CODE_SIZE),
      terminalSize: desktopFontSize(getNumber(section, DESKTOP_TERMINAL_SIZE.field), DESKTOP_TERMINAL_SIZE),
      textFamily: fontNames(getString(section, 'textFontFamily') ?? '').join(', '),
      codeFamily: code.join(', '), terminalFamily: terminal.join(', ') || 'monospace'
    }
  };
}

export function sameDesktopTypography(left: DesktopTypography, right: DesktopTypography): boolean {
  return left.textSize === right.textSize && left.codeSize === right.codeSize && left.terminalSize === right.terminalSize &&
    left.textFamily === right.textFamily && left.codeFamily === right.codeFamily && left.terminalFamily === right.terminalFamily;
}

export function desktopFontSizeOperations(typography: DesktopTypography, delta: number): DesktopFontSizeOperation[] {
  const operations: DesktopFontSizeOperation[] = [];
  if (delta !== 1 && delta !== -1) {
    return operations;
  }
  const step = (current: number, spec: DesktopFontSizeSpec): void => {
    const next = Math.max(spec.minimum, Math.min(spec.maximum, current + delta));
    if (next !== current) {
      operations.push({ op: 'set', path: [spec.field], value: next });
    }
  };
  step(typography.textSize, DESKTOP_TEXT_SIZE);
  step(typography.codeSize, DESKTOP_CODE_SIZE);
  step(typography.terminalSize, DESKTOP_TERMINAL_SIZE);
  return operations;
}
