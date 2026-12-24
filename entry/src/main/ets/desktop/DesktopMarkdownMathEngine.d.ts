export interface DesktopMarkdownMathSystemText {
  text: string;
  x: number;
  baseline: number;
  width: number;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
}

export interface DesktopMarkdownMathPicture {
  svg: string;
  uri: string;
  /** Geometry in em, independent of the current font size or display density. */
  width: number;
  height: number;
  baseline: number;
  foreground: string;
  systemText: DesktopMarkdownMathSystemText[];
}

export type DesktopMarkdownMathRender = (tex: string, display: boolean, color: string) =>
  DesktopMarkdownMathPicture | undefined;

export function loadDesktopMarkdownMath(): Promise<DesktopMarkdownMathRender>;
