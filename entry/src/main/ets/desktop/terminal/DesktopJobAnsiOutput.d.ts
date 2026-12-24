export interface DesktopJobAnsiStyle {
  color?: string;
  backgroundColor?: string;
  fontWeight?: number;
  fontStyle?: string;
  opacity?: number;
  textDecoration?: string;
  visibility?: string;
}

export interface DesktopJobAnsiRun {
  text: string;
  style?: DesktopJobAnsiStyle;
}

export function desktopJobAnsiLines(text: string): DesktopJobAnsiRun[][];
export function desktopJobAnsiHiddenText(text: string): string;
