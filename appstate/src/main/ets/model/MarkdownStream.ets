import { closesMarkdownCodeFence, MdBlockKind, parseMarkdown, parseMarkdownStreamSlice } from './Markdown';
import type { MarkdownSourceRange, MarkdownStreamSlice, MdBlock } from './Markdown';

const UNSTABLE_BLOCKS: number = 2;
const STREAM_LINE_BREAKS = new RegExp('\\r\\n|\\r|\\n', 'g');

export interface MarkdownStreamResult {
  blocks: MdBlock[];
  frozenCount: number;
  generation: number;
}

interface MarkdownStreamFence {
  marker: string;
  lineStart: number;
  tail: MdBlock[];
  codeIndex: number;
}

function lineBreakAt(source: string, start: number, end: number = source.length): number {
  for (let index = start; index < end; index++) {
    const char = source.charAt(index);
    if (char === '\r' || char === '\n') { return index; }
  }
  return -1;
}

function afterLineBreak(source: string, end: number): number {
  return end + (source.charAt(end) === '\r' && source.charAt(end + 1) === '\n' ? 2 : 1);
}

function lastLineStart(source: string, minimum: number): number {
  for (let index = source.length - 1; index >= minimum; index--) {
    const char = source.charAt(index);
    if (char === '\r' || char === '\n') { return index + 1; }
  }
  return minimum;
}

function atTopLevel(source: string, start: number): boolean {
  const first = source.charAt(start);
  return first !== ' ' && first !== '\t';
}

function isContainer(block: MdBlock): boolean {
  return block.kind === MdBlockKind.LIST_ITEM || block.kind === MdBlockKind.QUOTE;
}

/** A list is one GFM block even when this model shows several flat list entries. */
function safeFreezeBoundary(source: string, parsed: MarkdownStreamSlice, nextIndex: number): boolean {
  const previous = parsed.blocks[nextIndex - 1];
  const next = parsed.blocks[nextIndex];
  const previousRange = parsed.ranges[nextIndex - 1];
  const nextRange = parsed.ranges[nextIndex];
  if (!atTopLevel(source, nextRange.start) || (isContainer(previous) && isContainer(next))) { return false; }
  const firstBreak = lineBreakAt(source, previousRange.end, nextRange.start);
  if (firstBreak < 0 || firstBreak >= nextRange.start) { return false; }
  const separatorEnd = afterLineBreak(source, firstBreak);
  const secondBreak = lineBreakAt(source, separatorEnd, nextRange.start);
  const blank = secondBreak >= 0 && secondBreak < nextRange.start && source.slice(separatorEnd, secondBreak).trim() === '';
  return blank || next.kind === MdBlockKind.CODE || next.kind === MdBlockKind.HEADING || next.kind === MdBlockKind.RULE;
}

function openFenceOf(source: string, base: number, parsed: MarkdownStreamSlice, tail: MdBlock[]): MarkdownStreamFence | undefined {
  const index = parsed.blocks.length - 1;
  if (index < 0 || parsed.ranges.length !== parsed.blocks.length) { return undefined; }
  const block = parsed.blocks[index];
  if (block.kind !== MdBlockKind.CODE || block.closed) { return undefined; }
  const range: MarkdownSourceRange = parsed.ranges[index];
  const start = base + range.start;
  const end = lineBreakAt(source, start);
  if (end < 0 || (end === source.length - 1 && source.endsWith('\r'))) { return undefined; }
  const marker = source.slice(start, end).trimStart().charAt(0);
  if (marker !== '`' && marker !== '~') { return undefined; }
  return { marker: marker, lineStart: lastLineStart(source, afterLineBreak(source, end)),
    tail: tail, codeIndex: tail.length - 1 };
}

function nextFenceLineStart(source: string, fence: MarkdownStreamFence): number {
  let start = fence.lineStart;
  while (start <= source.length) {
    const terminator = lineBreakAt(source, start);
    const end = terminator < 0 ? source.length : terminator;
    if (closesMarkdownCodeFence(source.slice(start, end), fence.marker)) { return -1; }
    if (terminator < 0) { return start; }
    start = afterLineBreak(source, terminator);
  }
  return start;
}

/** One parser owns one growing message. Rendering and file resolution stay in its caller. */
export class MarkdownStreamParser {
  private source: string = '';
  private streaming: boolean = true;
  private frozen: MdBlock[] = [];
  private tailStart: number = 0;
  private generation: number = 0;
  private fence?: MarkdownStreamFence;
  private cached?: MarkdownStreamResult;

  update(source: string, streaming: boolean = true): MarkdownStreamResult {
    const cached = this.cached;
    if (cached !== undefined && this.streaming === streaming && this.source === source) { return cached; }
    if (streaming !== this.streaming || !source.startsWith(this.source)) { this.reset(); }
    this.streaming = streaming;
    if (!streaming) {
      this.source = source;
      return this.cache(parseMarkdown(source));
    }
    const previous = this.source;
    this.source = source;
    const fence = this.fence;
    if (fence !== undefined) {
      const lineStart = nextFenceLineStart(source, fence);
      if (lineStart >= 0) { return this.appendFence(source, previous, fence, lineStart); }
    }
    const base = this.tailStart;
    const pending = source.slice(base);
    const parsed = parseMarkdownStreamSlice(pending);
    // The native parser synthesizes one footer and assigns note numbers within a slice.
    // Keep that scope together while any physical prefix already frozen stays unchanged.
    let unstable = parsed.footnoteScope || parsed.ranges.length !== parsed.blocks.length ? 0 :
      Math.max(0, parsed.blocks.length - UNSTABLE_BLOCKS);
    while (unstable > 0 && !safeFreezeBoundary(pending, parsed, unstable)) { unstable--; }
    if (unstable > 0) {
      for (let index = 0; index < unstable; index++) { this.frozen.push(parsed.blocks[index]); }
      this.tailStart = base + parsed.ranges[unstable - 1].end;
    }
    const tail = parsed.blocks.slice(unstable);
    this.fence = openFenceOf(source, base, parsed, tail);
    return this.cache(tail);
  }

  reset(): void {
    this.source = '';
    this.streaming = true;
    this.frozen = [];
    this.tailStart = 0;
    this.fence = undefined;
    this.cached = undefined;
    this.generation++;
  }

  private appendFence(source: string, previous: string, fence: MarkdownStreamFence, lineStart: number): MarkdownStreamResult {
    let delta = source.slice(previous.length);
    if (previous.endsWith('\r') && delta.startsWith('\n')) { delta = delta.slice(1); }
    const old = fence.tail[fence.codeIndex];
    const code: MdBlock = { kind: old.kind, level: old.level, ordered: old.ordered, marker: old.marker,
      lang: old.lang, closed: false, spans: old.spans, text: old.text + delta.replace(STREAM_LINE_BREAKS, '\n'), math: old.math };
    const tail = fence.tail.slice();
    tail[fence.codeIndex] = code;
    fence.tail = tail;
    fence.lineStart = lineStart;
    return this.cache(tail);
  }

  private cache(tail: MdBlock[]): MarkdownStreamResult {
    // 无冻结前缀时直接复用 tail 数组：首个不稳定块阶段每 chunk 少复制一次整块数组。
    const result: MarkdownStreamResult = { blocks: this.frozen.length === 0 ? tail : this.frozen.concat(tail),
      frozenCount: this.frozen.length, generation: this.generation };
    this.cached = result;
    return result;
  }
}
