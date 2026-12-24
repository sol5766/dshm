import type { DesktopMarkdownCodeHighlighter } from './DesktopMarkdownCodeEngine';

export function createDesktopMarkdownCodeHighlighter(
  loadGrammar: (path: string) => Promise<Uint8Array>
): DesktopMarkdownCodeHighlighter;
