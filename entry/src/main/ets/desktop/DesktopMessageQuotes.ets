import { desktopSecretRanges } from './DesktopSecretMask';

export interface DesktopMessageQuote {
  start: number;
  end: number;
  text: string;
}

const LINE_BREAK = new RegExp('\\r\\n?', 'gu');
const QUOTE_MARKER = new RegExp('^ {0,3}>[ \\t]?', 'gmu');
const WHITESPACE = new RegExp('\\s+', 'gu');

export function desktopQuoteWire(excerpt: string): string {
  return excerpt.replace(LINE_BREAK, '\n').split('\n').map((line: string): string => '> ' + line).join('\n');
}

export function desktopMessageQuotes(wire: string): DesktopMessageQuote[] {
  if (!wire.includes('>')) { return []; }
  const blocks = new RegExp('^ {0,3}>[^\\r\\n]*(?:\\r?\\n {0,3}>[^\\r\\n]*)*', 'gmu');
  const result: DesktopMessageQuote[] = [];
  let match = blocks.exec(wire);
  while (match !== null) {
    const text = match[0].replace(LINE_BREAK, '\n').replace(QUOTE_MARKER, '');
    if (text.trim()) { result.push({ start: match.index, end: match.index + match[0].length, text: text }); }
    match = blocks.exec(wire);
  }
  return result;
}

export function desktopQuoteDisplay(excerpt: string): string {
  let start = 0;
  let text = '';
  for (const range of desktopSecretRanges(excerpt)) {
    text += excerpt.slice(start, range.start) + range.masked;
    start = range.end;
  }
  return text + excerpt.slice(start);
}

export function desktopQuoteLabel(excerpt: string): string {
  return desktopQuoteDisplay(excerpt).replace(WHITESPACE, ' ').trim();
}
