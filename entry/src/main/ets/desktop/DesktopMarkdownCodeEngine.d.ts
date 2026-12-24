export interface DesktopMarkdownCodeToken {
  text: string;
  /** Empty means the code fence's inherited foreground. */
  light: string;
  dark: string;
  /** TextMate italic (1), bold (2), underline (4) and strikethrough (8). */
  fontStyle: number;
}

export interface DesktopMarkdownCodeHighlighter {
  update(code: string, hint: string): Promise<DesktopMarkdownCodeToken[][] | undefined>;
  reset(): void;
}

export function supportsDesktopMarkdownCodeLanguage(hint: string): boolean;
export function createDesktopMarkdownCodeHighlighter(
  loadGrammar: (path: string) => Promise<Uint8Array>
): DesktopMarkdownCodeHighlighter;
