const QUOTE_MENU_ID: string = 'desktopTranscriptQuoteSelection';

export function desktopTranscriptQuoteMenuItems(items: TextMenuItem[], canQuote: boolean): TextMenuItem[] {
  if (!canQuote) { return items; }
  const quote: TextMenuItem = { id: TextMenuItemId.of(QUOTE_MENU_ID),
    content: $r('app.string.desktop_transcript_quote_text') };
  return [quote, ...items];
}

export function isDesktopTranscriptQuoteMenuItem(item: TextMenuItem): boolean {
  return item.id.equals(TextMenuItemId.of(QUOTE_MENU_ID));
}

/** Return the visible part selected by the native Text node. */
export function desktopTranscriptQuoteExcerpt(text: string, range: TextRange): string {
  const start = range.start;
  const end = range.end;
  if (start === undefined || end === undefined || !Number.isInteger(start) || !Number.isInteger(end) ||
    start < 0 || end < 0) { return ''; }
  return text.slice(Math.min(start, end), Math.max(start, end)).trim();
}

export function clearDesktopTranscriptTextSelection(controller: TextController): void {
  controller.closeSelectionMenu();
  controller.setTextSelection(undefined, undefined, { menuPolicy: MenuPolicy.HIDE });
}

/** Add the quote action while preserving the platform Text selection and copy commands. */
export function desktopTranscriptQuoteMenu(readText: () => string, canQuote: () => boolean,
  onQuote: (excerpt: string) => boolean, afterQuote?: () => void,
  projectRange?: (range: TextRange) => string): EditMenuOptions {
  return {
    onCreateMenu: (items: TextMenuItem[]): TextMenuItem[] => desktopTranscriptQuoteMenuItems(items, canQuote()),
    onMenuItemClick: (item: TextMenuItem, range: TextRange): boolean => {
      if (!isDesktopTranscriptQuoteMenuItem(item)) { return false; }
      if (canQuote()) {
        const excerpt = projectRange === undefined ? desktopTranscriptQuoteExcerpt(readText(), range) : projectRange(range);
        if (excerpt.length > 0 && onQuote(excerpt)) { afterQuote?.(); }
      }
      return true;
    }
  };
}
