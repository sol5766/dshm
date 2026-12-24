/** The sealed Web parser combines remark-math with its backslash and same-line dollar extensions. */
export interface MarkdownMathToken {
  source: string;
  end: number;
}

export interface MarkdownMathBlock extends MarkdownMathToken {
  closed: boolean;
  raw: string;
}

const HORIZONTAL_SPACE = new RegExp('^[ \\t]*$');
const DOLLAR_DATA = new RegExp('[^ \\n\\r]');

function runOf(text: string, start: number, marker: string): number {
  let end = start;
  while (text.charAt(end) === marker) { end++; }
  return end - start;
}

function paddingCharacter(character: string): boolean { return character === ' ' || character === '\n' || character === '\r'; }

function isEscaped(text: string, position: number): boolean {
  let backslashes = 0;
  while (text.charAt(position - backslashes - 1) === '\\') { backslashes++; }
  return backslashes % 2 === 1;
}

function dollarText(text: string, start: number): MarkdownMathToken | undefined {
  const size = runOf(text, start, '$');
  const content = start + size;
  let cursor = content;
  while (cursor < text.length) {
    const close = text.indexOf('$', cursor);
    if (close < 0) { return undefined; }
    const length = runOf(text, close, '$');
    if (length === size) {
      let source = text.slice(content, close);
      if (paddingCharacter(source.charAt(0)) && paddingCharacter(source.charAt(source.length - 1)) && DOLLAR_DATA.test(source)) {
        source = source.slice(1, -1);
      }
      return { source: source, end: close + size };
    }
    cursor = close + length;
  }
  return undefined;
}

export function markdownMathInlineAt(text: string, start: number): MarkdownMathToken | undefined {
  if (text.charAt(start) === '$') {
    return text.charAt(start - 1) !== '$' || isEscaped(text, start - 1) ? dollarText(text, start) : undefined;
  }
  if (!text.startsWith('\\(', start)) { return undefined; }
  for (let cursor = start + 2; cursor < text.length - 1; cursor++) {
    if (text.charAt(cursor) !== '\\') { continue; }
    const next = text.charAt(cursor + 1);
    if (next === '\\') { cursor++; }
    else if (next === '(') { return undefined; }
    else if (next === ')') { return { source: text.slice(start + 2, cursor), end: cursor + 2 }; }
  }
  return undefined;
}

function sameLineDollar(line: string, start: number): number {
  for (let cursor = start + 2; cursor < line.length - 1; cursor++) {
    if (line.charAt(cursor) === '\\') { cursor++; continue; }
    if (line.startsWith('$$', cursor) && HORIZONTAL_SPACE.test(line.slice(cursor + 2))) { return cursor; }
  }
  return -1;
}

function indentation(line: string): number {
  const spaces = runOf(line, 0, ' ');
  return line.charAt(spaces) === '\t' ? 4 : spaces;
}

function removeIndent(line: string, indentationSize: number): string {
  return line.slice(Math.min(runOf(line, 0, ' '), indentationSize));
}

function backslashFlow(lines: string[], start: number, space: number, lazy?: Set<number>): MarkdownMathBlock | undefined {
  const content: string[] = [];
  for (let row = start; row < lines.length && lazy?.has(row) !== true; row++) {
    const line = row === start ? lines[row].slice(space + 2) : removeIndent(lines[row], space);
    for (let cursor = 0; cursor < line.length - 1; cursor++) {
      if (line.charAt(cursor) !== '\\') { continue; }
      const next = line.charAt(cursor + 1);
      if (next === '\\') { cursor++; }
      else if (next === '[') { return undefined; }
      else if (next === ']' && HORIZONTAL_SPACE.test(line.slice(cursor + 2))) {
        if (cursor > 0 && (row === start || !HORIZONTAL_SPACE.test(line.slice(0, cursor)))) {
          content.push(line.slice(0, cursor));
        }
        const end = row + 1;
        return { source: content.join('\n'), end: end, closed: true, raw: lines.slice(start, end).join('\n') };
      }
    }
    if (row !== start || line.length > 0) { content.push(line); }
  }
  return undefined;
}

export function markdownMathBlockAt(lines: string[], start: number, lazy?: Set<number>): MarkdownMathBlock | undefined {
  const line = lines[start] ?? '';
  if (lazy?.has(start) === true) { return undefined; }
  const space = indentation(line);
  if (space > 3) { return undefined; }
  if (line.startsWith('\\[', space)) { return backslashFlow(lines, start, space, lazy); }
  const size = runOf(line, space, '$');
  if (size < 2) { return undefined; }
  if (size === 2) {
    const close = sameLineDollar(line, space);
    if (close >= 0) { return { source: line.slice(space + 2, close), end: start + 1, closed: true, raw: line }; }
  }
  if (line.slice(space + size).includes('$')) { return undefined; }
  const body: string[] = [];
  let row = start + 1;
  let closed = false;
  while (row < lines.length && lazy?.has(row) !== true) {
    const next = lines[row];
    const nextIndent = indentation(next);
    const markers = runOf(next, nextIndent, '$');
    row++;
    if (nextIndent <= 3 && markers >= size && HORIZONTAL_SPACE.test(next.slice(nextIndent + markers))) {
      closed = true;
      break;
    }
    body.push(removeIndent(next, space));
  }
  return { source: body.join('\n'), end: row, closed: closed, raw: lines.slice(start, row).join('\n') };
}

export function hasMarkdownMathSyntax(line: string): boolean {
  return line.includes('$') || line.includes('\\(') || line.includes('\\[');
}
