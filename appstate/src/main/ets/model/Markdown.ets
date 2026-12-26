import { hasMarkdownMathSyntax, markdownMathBlockAt, markdownMathInlineAt } from './MarkdownMath';

/**
 * Markdown 解析（P2：会话正文的呈现）。
 *
 * ## 为什么解析在模型里、渲染在视图里
 *
 * 官方 Web 的正文是"Markdown 渲染"（标题/列表/围栏代码/行内代码/链接/强调）。
 * 本仓此前是 `Text(item.body)` —— **原文照显**，于是助手回复里的 `**加粗**`、围栏、
 * 列表全都以星号和反引号的形式出现在屏幕上。
 *
 * 这件事可以拆成互不依赖的两半：
 *   · **切块与行内标注**（纯字符串处理，无 UI 依赖）⇒ 放这里，`tools/check-layout-fixtures.mjs`
 *     能在本机直接跑（本文件因此**不许** import appstate 之外的任何东西，也不许出现 `$r`）；
 *   · **画出来**（字号/颜色/间距/代码块底色）⇒ 放 `entry/view/MarkdownRenderer.ets`。
 *
 * ## 三条刻意的取舍
 *
 * 1. **流式未闭合的围栏不算错误**：模型一边生成一边被渲染，围栏经常"开了一半"。
 *    因此未闭合时把剩余全部当作代码块，并把 `closed: false` 如实标出来
 *    （视图据此可以不做"闭合后才变样式"的闪烁处理）。若把未闭合当普通文本，
 *    半截围栏会把它后面的所有内容吞进一个代码块——那是更糟的失败模式。
 * 2. **不认识的行内标记原样保留**：`**` 只有一个、`` ` `` 没配对的，一律当普通字符。
 *    宁可少强调一次，也不能把用户的原文吃掉。
 * 3. HTML 保留原文。GFM 表格可保留所在引用或列表项的结构。
 */

/** 块类型（视图按它分派画法） */
export enum MdBlockKind {
  PARAGRAPH = 'paragraph',
  HEADING = 'heading',
  CODE = 'code',
  LIST_ITEM = 'list-item',
  QUOTE = 'quote',
  RULE = 'rule',
  TABLE = 'table',
  FOOTNOTES = 'footnotes',
  MATH = 'math',
}

/**
 * 行内片段（一段文字 + 它身上的标记）。
 *
 * 【为什么是"标记数组"而不是嵌套结构】ArkUI 的富文本只有一层 `Text > Span`，
 * 表达不了 `**加粗里的*斜体***` 这种嵌套。故这里把标记**拍平**成并列属性：
 * 每个片段自己说"我是不是粗体/斜体/代码/删除线/链接"。渲染层因此不需要递归。
 */
export interface MdSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
  strike: boolean;
  /** 空串 = 不是链接 */
  href: string;
  /** 显式链接的首个片段，用于保留相邻同地址链接的边界。 */
  linkStart?: boolean;
  /** 同一显式文字链接的续接片段。 */
  linkContinue?: boolean;
  image?: MdImage;
  footnote?: number;
  footnoteReturn?: boolean;
  math?: string;
}

export interface MdImage {
  alt: string;
  destination: string;
}

export type MdTableAlignment = 'default' | 'left' | 'center' | 'right';

export interface MdTableCell {
  text: string;
  spans: MdSpan[];
}

export interface MdTable {
  header: MdTableCell[];
  rows: MdTableCell[][];
  alignments: MdTableAlignment[];
}

export interface MdBlock {
  kind: MdBlockKind;
  /** 标题级别 1–6；其它块为 0 */
  level: number;
  /** 列表是否有序 */
  ordered: boolean;
  /** 列表项的前缀（`·` 或 `3.`）；非列表为空串 */
  marker: string;
  /** 代码块的语言标注（围栏后那一段）；没有则为空串 */
  lang: string;
  /** 代码围栏是否闭合（流式未结束时为 false） */
  closed: boolean;
  /** 行内片段（代码块为空数组：代码块内不做行内解析） */
  spans: MdSpan[];
  /** 原文（代码块用；其它块用于无障碍文案与降级） */
  text: string;
  math?: string;
  table?: MdTable;
  /** Structured body for a quote or list item containing a table. */
  children?: MdBlock[];
}

function span(text: string): MdSpan {
  const out: MdSpan = { text: text, bold: false, italic: false, code: false, strike: false, href: '' };
  return out;
}

/** 把紧邻的、标记相同的片段并起来（避免逐字符生成一堆 Span） */
function push(out: MdSpan[], next: MdSpan): void {
  if (next.text.length === 0) {
    return;
  }
  if (out.length > 0) {
    const last: MdSpan = out[out.length - 1];
    if (last.image === undefined && next.image === undefined && last.footnote === undefined && next.footnote === undefined &&
      last.math === undefined && next.math === undefined && next.linkStart !== true &&
      last.bold === next.bold && last.italic === next.italic && last.code === next.code
      && last.strike === next.strike && last.href === next.href &&
      (last.linkContinue === next.linkContinue || (last.linkStart === true && next.linkContinue === true))) {
      const merged: MdSpan = {
        text: last.text + next.text, bold: last.bold, italic: last.italic,
        code: last.code, strike: last.strike, href: last.href,
      };
      if (last.linkStart === true) { merged.linkStart = true; }
      if (last.linkContinue === true) { merged.linkContinue = true; }
      out[out.length - 1] = merged;
      return;
    }
  }
  out.push(next);
}

function spanOf(text: string, bold: boolean, italic: boolean, code: boolean,
  strike: boolean, href: string): MdSpan {
  const out: MdSpan = {
    text: text, bold: bold, italic: italic, code: code, strike: strike, href: href,
  };
  return out;
}

/** 该位置的字符是否被反斜杠转义（奇数个 `\` 才算转义） */
function escapedAt(line: string, index: number): boolean {
  let count: number = 0;
  let i: number = index - 1;
  while (i >= 0 && line.charAt(i) === '\\') {
    count++;
    i--;
  }
  return count % 2 === 1;
}

interface MdDestination {
  text: string;
  end: number;
}

interface MdStyledLink {
  destination: MdDestination;
  parts: MdSpan[];
}

enum MdLinkStyle { BOLD, ITALIC, STRIKE }
enum MdLinkNeighbor { WORD, SPACE, PUNCTUATION }

interface MdLinkDelimiter {
  start: number;
  end: number;
  marker: string;
  canOpen: boolean;
  canClose: boolean;
}

interface MdLinkEvent {
  start: number;
  end: number;
  style?: MdLinkStyle;
  opening?: boolean;
  text?: string;
  code?: boolean;
}

interface MdImageToken {
  image: MdImage;
  end: number;
  link: string;
}

interface MdReferenceDefinition {
  key: string;
  destination: string;
  end: number;
}

interface MdFootnoteUse {
  number: number;
  count: number;
}

interface MdFootnotes {
  definitions: Map<string, MdBlock[]>;
  uses: Map<string, MdFootnoteUse>;
  order: string[];
}

interface MdFootnoteLabel {
  key: string;
  end: number;
}

const IMAGE_PUNCTUATION: RegExp = new RegExp('[!"#$%&\'()*+,\\-./:;<=>?@\\[\\\\\\]^`_{|}~]');
const LOCAL_IMAGE_WITH_SPACES: RegExp = new RegExp('^!\\[([^\\]\\n]*)\\]\\(((?:/(?!/)|\\.{1,2}/|[a-z]:[/\\\\])' +
  '[^\\n<>()[\\]"\']+\\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp))\\)$', 'i');
const REFERENCE_WHITESPACE: RegExp = new RegExp('[ \\t\\r\\n]+', 'g');
const REFERENCE_EDGE_SPACE: RegExp = new RegExp('^ | $', 'g');
const FOOTNOTE_WHITESPACE: RegExp = new RegExp('[ \\t\\r\\n]');
const MATH_FENCE: RegExp = new RegExp('^math(?:\\s|$)');
const MAX_REFERENCE_LABEL: number = 999;
const DIRECT_LINK_LABEL_MARKUP = new RegExp('[*_~\\x60\\\\]');
const LINK_LABEL_WHITESPACE = new RegExp('\\s');
const LINK_LABEL_PUNCTUATION = new RegExp('[\\p{P}\\p{S}]', 'u');
const CODE_LINK_LINE_BREAK = new RegExp('\\r\\n|\\r|\\n', 'g');
const CODE_LINK_NON_SPACE = new RegExp('[^ ]');

function imageUnescape(value: string): string {
  let out = '';
  for (let index = 0; index < value.length; index++) {
    if (value.charAt(index) === '\\' && IMAGE_PUNCTUATION.test(value.charAt(index + 1))) { index++; }
    out += value.charAt(index);
  }
  return out;
}

function inlineSpaces(line: string, index: number): number {
  while (line.charAt(index) === ' ' || line.charAt(index) === '\t') { index++; }
  return index;
}

function destinationValue(line: string, index: number): MdDestination | undefined {
  let raw = '';
  if (line.charAt(index) === '<') {
    const start = ++index;
    while (index < line.length && (line.charAt(index) !== '>' || escapedAt(line, index))) {
      if (line.charAt(index) === '\n' || (line.charAt(index) === '<' && !escapedAt(line, index))) { return undefined; }
      index++;
    }
    if (line.charAt(index) !== '>') { return undefined; }
    raw = line.slice(start, index++);
  } else {
    const start = index;
    let depth = 0;
    while (index < line.length) {
      const ch = line.charAt(index);
      if (ch === ' ' || ch === '\t' || ch === '\n') { break; }
      if ((ch === '(' || ch === ')') && !escapedAt(line, index)) {
        if (ch === '(') { depth++; }
        if (ch === ')') {
          if (depth === 0) { break; }
          depth--;
        }
      }
      index++;
    }
    if (depth !== 0) { return undefined; }
    raw = line.slice(start, index);
  }
  return { text: imageUnescape(raw), end: index };
}

function inlineTitleEnd(line: string, start: number): number {
  const opener = line.charAt(start);
  if (opener !== '"' && opener !== '\'' && opener !== '(') { return -1; }
  const closer = opener === '(' ? ')' : opener;
  let index = start + 1;
  while (index < line.length && (line.charAt(index) !== closer || escapedAt(line, index))) {
    if (line.charAt(index) === '\n' ||
      (opener === '(' && line.charAt(index) === '(' && !escapedAt(line, index))) {
      return -1;
    }
    index++;
  }
  return index < line.length ? index + 1 : -1;
}

function inlineDestination(line: string, opening: number): MdDestination | undefined {
  const value = destinationValue(line, inlineSpaces(line, opening + 1));
  if (value === undefined) { return undefined; }
  const gap = inlineSpaces(line, value.end);
  if (line.charAt(gap) === ')') { return { text: value.text, end: gap + 1 }; }
  if (value.end === gap) { return undefined; }
  const title = inlineTitleEnd(line, gap);
  if (title < 0) { return undefined; }
  const close = inlineSpaces(line, title);
  return line.charAt(close) === ')' ? { text: value.text, end: close + 1 } : undefined;
}

function referenceLabelEnd(line: string, opening: number): number {
  const limit = Math.min(line.length, opening + MAX_REFERENCE_LABEL + 2);
  for (let index = opening + 1; index < limit; index++) {
    const character = line.charAt(index);
    if ((character === '[' || character === ']') && !escapedAt(line, index)) {
      return character === ']' ? index : -1;
    }
  }
  return -1;
}

function referenceKey(raw: string): string {
  return raw.length <= MAX_REFERENCE_LABEL ?
    raw.replace(REFERENCE_WHITESPACE, ' ').replace(REFERENCE_EDGE_SPACE, '').toLowerCase().toUpperCase() : '';
}

function footnoteLabelOf(line: string, start: number): MdFootnoteLabel | undefined {
  if (!line.startsWith('[^', start)) { return undefined; }
  const end = referenceLabelEnd(line, start);
  if (end <= start + 2) { return undefined; }
  const label = line.slice(start + 2, end);
  return FOOTNOTE_WHITESPACE.test(label) ? undefined : { key: referenceKey(label), end: end + 1 };
}

function numberedFootnote(label: MdFootnoteLabel, notes: MdFootnotes): number {
  const current = notes.uses.get(label.key);
  if (current !== undefined) { current.count++; return current.number; }
  notes.order.push(label.key);
  notes.uses.set(label.key, { number: notes.order.length, count: 1 });
  return notes.order.length;
}

function imageReferenceDestination(line: string, suffix: number, rawLabel: string,
  definitions?: Map<string, string>): MdDestination | undefined {
  if (definitions === undefined) { return undefined; }
  let end = suffix;
  let label = rawLabel;
  if (line.charAt(suffix) === '[') {
    const close = referenceLabelEnd(line, suffix);
    if (close < 0) { return undefined; }
    end = close + 1;
    if (close !== suffix + 1) { label = line.slice(suffix + 1, close); }
  }
  const key = referenceKey(label);
  const destination = key ? definitions.get(key) : undefined;
  return destination === undefined ? undefined : { text: destination, end: end };
}

function inlineImage(line: string, start: number, definitions?: Map<string, string>): MdImageToken | undefined {
  const linked = line.startsWith('[![', start);
  const imageStart = linked ? start + 1 : start;
  if (!line.startsWith('![', imageStart)) { return undefined; }
  let index = imageStart + 2;
  let level = 1;
  while (level > 0 && index < line.length) {
    const character = line.charAt(index);
    if ((character === '[' || character === ']') && !escapedAt(line, index)) {
      if (character === '[') { level++; }
      if (character === ']') { level--; }
    }
    if (level > 0) { index++; }
  }
  if (level !== 0) { return undefined; }
  const rawAlt = line.slice(imageStart + 2, index);
  const direct = line.charAt(index + 1) === '(' ? inlineDestination(line, index + 1) : undefined;
  const src = direct ?? imageReferenceDestination(line, index + 1, rawAlt, definitions);
  if (src === undefined) { return undefined; }
  const image: MdImage = { alt: plainInlineOf(parseInline(rawAlt, '', false)),
    destination: src.text };
  if (!linked) { return { image: image, end: src.end, link: '' }; }
  if (line.charAt(src.end) !== ']') { return undefined; }
  const afterOuter = src.end + 1;
  const outerDirect = line.charAt(afterOuter) === '(' ? inlineDestination(line, afterOuter) : undefined;
  const outer = outerDirect ?? imageReferenceDestination(line, afterOuter, line.slice(start + 1, src.end), definitions);
  return outer === undefined ? undefined : { image: image, end: outer.end, link: outer.text };
}

/**
 * 行内解析：`` `code` ``、`**粗**`、`*斜*`、`~~删~~`、`[文字](链接)`，以及 `\` 转义。
 *
 * 【为什么手写扫描而不是正则】嵌套与转义的优先级用正则会变成一串互相打架的贪婪匹配
 * （且回溯代价不可控）；逐字符扫描的规则只有"看到标记就找它的闭括号"这一条。
 */
export function parseInline(line: string, href: string = '', allowImages: boolean = true): MdSpan[] {
  return collapseInlineSpans(parseInlineMedia(line, href, allowImages), line);
}

function codeRunSize(line: string, start: number): number {
  let end = start;
  while (line.charAt(end) === '`') { end++; }
  return end - start;
}

function matchingCodeFence(line: string, start: number, size: number): number {
  let cursor = start;
  while (cursor < line.length) {
    const found = line.indexOf('`', cursor);
    if (found < 0) { break; }
    const run = codeRunSize(line, found);
    if (run === size) { return found; }
    cursor = found + run;
  }
  return -1;
}

function codeLinkValue(raw: string): string {
  const value = raw.replace(CODE_LINK_LINE_BREAK, ' ');
  // GFM trims one padding space at each end, except for a span of only spaces.
  return value.startsWith(' ') && value.endsWith(' ') && CODE_LINK_NON_SPACE.test(value) ?
    value.slice(1, -1) : value;
}

function linkLabelNeighbor(character: string): MdLinkNeighbor {
  if (!character || LINK_LABEL_WHITESPACE.test(character)) { return MdLinkNeighbor.SPACE; }
  return LINK_LABEL_PUNCTUATION.test(character) ? MdLinkNeighbor.PUNCTUATION : MdLinkNeighbor.WORD;
}

function isLinkAttentionMarker(character: string): boolean {
  return character === '*' || character === '_' || character === '~';
}

function linkDelimiterOf(line: string, start: number, end: number, marker: string): MdLinkDelimiter {
  // Micromark classifies the neighboring UTF-16 units, including the brackets of the enclosing label.
  const previous = line.charAt(start - 1);
  const next = line.charAt(end);
  const before = linkLabelNeighbor(previous);
  const after = linkLabelNeighbor(next);
  const left = after === MdLinkNeighbor.WORD || (after === MdLinkNeighbor.PUNCTUATION && before !== MdLinkNeighbor.WORD) ||
    (marker !== '~' && isLinkAttentionMarker(next));
  const right = before === MdLinkNeighbor.WORD || (before === MdLinkNeighbor.PUNCTUATION && after !== MdLinkNeighbor.WORD) ||
    (marker !== '~' && isLinkAttentionMarker(previous));
  return { start, end, marker, canOpen: left && (marker !== '_' || before !== MdLinkNeighbor.WORD || !right),
    canClose: right && (marker !== '_' || after !== MdLinkNeighbor.WORD || !left) };
}

function linkOpenerGroup(marker: string): number {
  return marker === '*' ? 0 : marker === '_' ? 6 : 12;
}

function linkOpenerBucket(delimiter: MdLinkDelimiter): number {
  const group = linkOpenerGroup(delimiter.marker);
  return group === 12 ? group : group + (delimiter.canClose ? 3 : 0) + (delimiter.end - delimiter.start) % 3;
}

function usableLinkOpener(opener: MdLinkDelimiter, closer: MdLinkDelimiter): boolean {
  const endSize = closer.end - closer.start;
  const startSize = opener.end - opener.start;
  // Two flanking runs that can also work in reverse must honor the rule of three.
  return closer.marker === '~' || (!opener.canClose && !closer.canOpen) || endSize % 3 === 0 ||
    (startSize + endSize) % 3 !== 0;
}

function nearestLinkOpener(buckets: MdLinkDelimiter[][], closer: MdLinkDelimiter): MdLinkDelimiter | undefined {
  const group = linkOpenerGroup(closer.marker);
  const end = group + (closer.marker === '~' ? 1 : 6);
  let nearest: MdLinkDelimiter | undefined;
  for (let bucket = group; bucket < end; bucket++) {
    const openers = buckets[bucket];
    const opener = openers[openers.length - 1];
    if (opener !== undefined && (nearest === undefined || opener.start > nearest.start) && usableLinkOpener(opener, closer)) {
      nearest = opener;
    }
  }
  return nearest;
}

function resolveLinkDelimiters(delimiters: MdLinkDelimiter[], events: MdLinkEvent[]): void {
  if (delimiters.length < 2) { return; }
  const active: MdLinkDelimiter[] = [];
  // Six buckets per attention marker store the reverse-flanking and remainder classes.
  // Matching checks only these buckets, even for labels with many unused openers.
  const buckets: MdLinkDelimiter[][] = [];
  for (let index = 0; index < 13; index++) { buckets.push([]); }
  for (const closer of delimiters) {
    while (closer.canClose && closer.start < closer.end) {
      const opener = nearestLinkOpener(buckets, closer);
      if (opener === undefined) { break; }
      // Delimiters left inside this pair cannot reach across its boundary.
      while (active.length > 0) {
        const previous = active[active.length - 1];
        active.pop();
        buckets[linkOpenerBucket(previous)].pop();
        if (previous === opener) { break; }
      }
      const size = Math.min(2, opener.end - opener.start, closer.end - closer.start);
      const style = opener.marker === '~' ? MdLinkStyle.STRIKE : size === 2 ? MdLinkStyle.BOLD : MdLinkStyle.ITALIC;
      events.push({ start: opener.end - size, end: opener.end, style, opening: true });
      events.push({ start: closer.start, end: closer.start + size, style, opening: false });
      opener.end -= size;
      closer.start += size;
      if (opener.start < opener.end) {
        active.push(opener);
        buckets[linkOpenerBucket(opener)].push(opener);
      }
    }
    if (closer.canOpen && closer.start < closer.end) {
      active.push(closer);
      buckets[linkOpenerBucket(closer)].push(closer);
    }
  }
}

/** Resolve GFM deletion first, then attention separately inside each deletion and in its enclosing text. */
function resolveLinkLabelStyles(delimiters: MdLinkDelimiter[], events: MdLinkEvent[]): void {
  const strikes: MdLinkEvent[] = [];
  resolveLinkDelimiters(delimiters.filter((delimiter: MdLinkDelimiter): boolean => delimiter.marker === '~'), strikes);
  strikes.sort((left: MdLinkEvent, right: MdLinkEvent): number => left.start - right.start);
  const root: MdLinkDelimiter[] = [];
  const scopes: MdLinkDelimiter[][] = [root];
  let boundary = 0;
  for (const delimiter of delimiters) {
    if (delimiter.marker === '~') { continue; }
    while (boundary < strikes.length && strikes[boundary].start < delimiter.start) {
      if (strikes[boundary++].opening === true) { scopes.push([]); }
      else { resolveLinkDelimiters(scopes[scopes.length - 1], events); scopes.pop(); }
    }
    scopes[scopes.length - 1].push(delimiter);
  }
  for (const scope of scopes) { resolveLinkDelimiters(scope, events); }
  for (const strike of strikes) { events.push(strike); }
}

function styledLinkParts(line: string, start: number, end: number, events: MdLinkEvent[]): MdSpan[] {
  const parts: MdSpan[] = [];
  const styles = [0, 0, 0];
  let cursor = start;
  events.sort((left: MdLinkEvent, right: MdLinkEvent): number => left.start - right.start);
  for (const event of events) {
    push(parts, spanOf(normalizeRawBreakText(line.slice(cursor, event.start), false), styles[MdLinkStyle.BOLD] > 0,
      styles[MdLinkStyle.ITALIC] > 0, false, styles[MdLinkStyle.STRIKE] > 0, ''));
    if (event.style !== undefined) { styles[event.style] += event.opening === true ? 1 : -1; }
    else if (event.text !== undefined) {
      push(parts, spanOf(event.text, styles[MdLinkStyle.BOLD] > 0, styles[MdLinkStyle.ITALIC] > 0,
        event.code === true, styles[MdLinkStyle.STRIKE] > 0, ''));
    }
    cursor = event.end;
  }
  push(parts, spanOf(normalizeRawBreakText(line.slice(cursor, end), false), styles[MdLinkStyle.BOLD] > 0,
    styles[MdLinkStyle.ITALIC] > 0, false, styles[MdLinkStyle.STRIKE] > 0, ''));
  return parts;
}

/** Tokenize one ordinary authored label, keeping code and punctuation escapes opaque to delimiter matching. */
function directStyledLinkAt(line: string, start: number): MdStyledLink | undefined {
  const events: MdLinkEvent[] = [];
  const delimiters: MdLinkDelimiter[] = [];
  let cursor = start;
  let brackets = 0;
  while (cursor < line.length) {
    const ch = line.charAt(cursor);
    const next = line.charAt(cursor + 1);
    if (ch === ']' && brackets === 0 && next === '(') {
      const destination = inlineDestination(line, cursor + 1);
      if (destination === undefined || !destination.text) { return undefined; }
      resolveLinkLabelStyles(delimiters, events);
      return events.length === 0 ? undefined : { destination, parts: styledLinkParts(line, start, cursor, events) };
    }
    // Preserve the existing paths for rich labels and nested links/references.
    if (ch === '$' || ch === '<') { return undefined; }
    if (ch === '\\' && (next === '\r' || next === '\n')) { return undefined; }
    if (ch === '[') {
      if (next === '^' || (line.charAt(cursor - 1) === '!' && !escapedAt(line, cursor - 1))) { return undefined; }
      brackets++;
    } else if (ch === ']') {
      if (brackets === 0 || next === '(' || next === '[') { return undefined; }
      brackets--;
    }
    if (ch === '\\' && IMAGE_PUNCTUATION.test(next)) {
      events.push({ start: cursor, end: cursor + 2, text: next });
      cursor += 2;
      continue;
    }
    if (ch === '`') {
      const size = codeRunSize(line, cursor);
      const close = matchingCodeFence(line, cursor + size, size);
      if (close >= 0) {
        events.push({ start: cursor, end: close + size, text: codeLinkValue(line.slice(cursor + size, close)), code: true });
        cursor = close + size;
      } else { cursor += size; }
      continue;
    }
    if (isLinkAttentionMarker(ch)) {
      const runStart = cursor++;
      while (line.charAt(cursor) === ch) { cursor++; }
      if (ch !== '~' || cursor - runStart === 2) { delimiters.push(linkDelimiterOf(line, runStart, cursor, ch)); }
      continue;
    }
    cursor++;
  }
  return undefined;
}

/** 行内代码内容：mdast 把代码 span 内的换行转成单个空格（render.tsx `inlineCode`），反斜杠仍是字面量。 */
function inlineCodeDisplayText(raw: string): string {
  if (raw.indexOf('\n') < 0 && raw.indexOf('\r') < 0) {
    return raw;
  }
  return raw.replace(CODE_LINK_LINE_BREAK, ' ');
}

// 样式切片中先识别硬换行。链接切片的转义已单独解析，只需处理行尾空格。
function normalizeRawBreakText(text: string, backslashBreaks: boolean): string {
  if (text.indexOf('\n') < 0 && text.indexOf('\r') < 0) {
    return text;
  }
  const lines: string[] = text.split(CODE_LINK_LINE_BREAK);
  const tail: string = lines.pop() ?? '';
  let out: string = '';
  for (const line of lines) {
    if (line.endsWith('  ')) {
      let end: number = line.length - 2;
      while (end > 0 && line.charAt(end - 1) === ' ') { end--; }
      out += line.substring(0, end) + '\n';
      continue;
    }
    if (backslashBreaks) {
      let start: number = line.length;
      while (start > 0 && line.charAt(start - 1) === '\\') { start--; }
      const count: number = line.length - start;
      if (count > 0) {
        out += line.substring(0, start) + '\\'.repeat(Math.floor(count / 2)) + (count % 2 === 1 ? '\n' : ' ');
        continue;
      }
    }
    out += line + ' ';
  }
  return out + tail;
}

function spanWithText(raw: MdSpan, text: string): MdSpan {
  const copy: MdSpan = spanOf(text, raw.bold, raw.italic, raw.code, raw.strike, raw.href);
  if (raw.linkStart === true) { copy.linkStart = true; }
  if (raw.linkContinue === true) { copy.linkContinue = true; }
  return copy;
}

function isPlainInlineSpan(item: MdSpan): boolean {
  return !item.bold && !item.italic && !item.code && !item.strike && item.href.length === 0 &&
    item.image === undefined && item.footnote === undefined && item.footnoteReturn !== true && item.math === undefined;
}

function isInlineAtom(item: MdSpan): boolean {
  return item.image !== undefined || item.footnote !== undefined || item.footnoteReturn === true || item.math !== undefined;
}

/** 冻结产生该空格的原始片段；linkStart 仅在原片段没有产出正文时转移。 */
function spaceOrigin(raw: MdSpan, linkStart: boolean): MdSpan {
  const origin: MdSpan = spanOf(' ', raw.bold, raw.italic, raw.code, raw.strike, raw.href);
  if (linkStart) { origin.linkStart = true; }
  if (!linkStart && raw.href.length > 0) { origin.linkContinue = true; }
  return origin;
}

/** 软换行折为一个空格。空格仍归属原片段，避免扩大相邻链接的点击范围。 */
function collapseInlineSpans(spans: MdSpan[], source: string): MdSpan[] {
  if (source.indexOf('\n') < 0 && source.indexOf('\r') < 0) {
    return spans;
  }
  const out: MdSpan[] = [];
  let pendingSpace: MdSpan | undefined = undefined;
  let atLineStart = true;
  for (const raw of spans) {
    if (isInlineAtom(raw) || raw.code) {
      if (pendingSpace !== undefined && !atLineStart) {
        push(out, pendingSpace);
      }
      pendingSpace = undefined;
      atLineStart = false;
      push(out, raw);
      continue;
    }
    const src: string = raw.text;
    let buf = '';
    let i = 0;
    while (i < src.length) {
      const ch = src.charAt(i);
      if (ch === ' ' || ch === '\t') {
        if (atLineStart) {
          if (raw.linkStart === true && raw.href.length > 0) {
            atLineStart = false;
            if (pendingSpace === undefined) { pendingSpace = raw; }
          }
          i++;
          continue;
        }
        if (pendingSpace === undefined) { pendingSpace = raw; }
        i++;
        continue;
      }
      if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && i + 1 < src.length && src.charAt(i + 1) === '\n') { i++; }
        i++;
        pendingSpace = undefined;
        buf += '\n';
        atLineStart = true;
        continue;
      }
      if (pendingSpace !== undefined) {
        const origin: MdSpan = pendingSpace;
        pendingSpace = undefined;
        if (!atLineStart) {
          if (buf.length > 0 || origin === raw ||
            (isPlainInlineSpan(origin) && isPlainInlineSpan(raw))) {
            buf += ' ';
          } else {
            push(out, origin);
          }
        }
      }
      atLineStart = false;
      buf += ch;
      i++;
    }
    if (buf.length > 0) {
      push(out, spanWithText(raw, buf));
    }
    if (pendingSpace === raw) {
      pendingSpace = spaceOrigin(raw,
        buf.length === 0 && raw.linkStart === true && raw.href.length > 0);
    }
  }
  if (out.length === 0) {
    out.push(span(''));
  }
  return out;
}

function parseInlineMedia(line: string, href: string, allowImages: boolean, definitions?: Map<string, string>,
  footnotes?: MdFootnotes, renderMath: boolean = false): MdSpan[] {
  const out: MdSpan[] = [];
  if (allowImages && line.startsWith('![') && line.includes(' ')) {
    const recovered = LOCAL_IMAGE_WITH_SPACES.exec(line);
    if (recovered !== null && recovered[2].includes(' ')) {
      const image: MdImage = { alt: recovered[1], destination: recovered[2] };
      const piece = span(image.alt);
      piece.image = image;
      return [piece];
    }
  }
  let plain: string = '';
  let lineHasContent: boolean = false;
  let i: number = 0;
  const n: number = line.length;
  while (i < n) {
    const c: string = line.charAt(i);
    // 直接检查源串行尾，避免每次换行都复制已累积的正文。跨片段空白由 collapseInlineSpans 折叠。
    if (c === '\n' || c === '\r') {
      const crlf: boolean = c === '\r' && i + 1 < n && line.charAt(i + 1) === '\n';
      const hard: boolean = lineHasContent && i >= 2 &&
        line.charAt(i - 1) === ' ' && line.charAt(i - 2) === ' ';
      if (hard) {
        plain += '\n';
      } else if (out.length > 0 || plain.length > 0) {
        plain += ' ';
      }
      i += crlf ? 2 : 1;
      while (i < n && (line.charAt(i) === ' ' || line.charAt(i) === '\t')) { i++; }
      lineHasContent = false;
      continue;
    }
    if (c !== ' ' && c !== '\t') { lineHasContent = true; }
    if (renderMath && (c === '$' || c === '\\')) {
      const math = markdownMathInlineAt(line, i);
      if (math !== undefined) {
        push(out, span(plain));
        plain = '';
        const piece = span(line.slice(i, math.end));
        piece.math = math.source;
        piece.href = href;
        out.push(piece);
        i = math.end;
        continue;
      }
    }
    // 转义：`\*` ⇒ 字面 `*`（吃掉反斜杠）；`\` 紧贴换行是硬换行（吃掉反斜杠、保留 '\n'）
    if (c === '\\' && i + 1 < n) {
      const next: string = line.charAt(i + 1);
      if (next === '\n' || next === '\r') {
        plain += '\n';
        i += next === '\r' && i + 2 < n && line.charAt(i + 2) === '\n' ? 3 : 2;
        while (i < n && (line.charAt(i) === ' ' || line.charAt(i) === '\t')) { i++; }
        lineHasContent = false;
        continue;
      }
      plain += next;
      i += 2;
      continue;
    }
    // 行内代码：反引号必须配对，且内部不再解析任何标记
    if (c === '`') {
      const size = renderMath ? codeRunSize(line, i) : 1;
      const close: number = renderMath ? matchingCodeFence(line, i + size, size) : line.indexOf('`', i + 1);
      if (close > i) {
        push(out, span(plain));
        plain = '';
        push(out, spanOf(inlineCodeDisplayText(line.substring(i + size, close)), false, false, true, false, ''));
        i = close + size;
        continue;
      }
      if (size > 1) {
        plain += line.slice(i, i + size);
        i += size;
        continue;
      }
    }
    if (allowImages && (c === '!' || c === '[')) {
      const candidate = inlineImage(line, i, definitions);
      if (candidate !== undefined) {
        push(out, span(plain));
        plain = '';
        const piece = spanOf(candidate.image.alt, false, false, false, false, candidate.link);
        piece.image = candidate.image;
        out.push(piece);
        i = candidate.end;
        continue;
      }
    }
    if (footnotes !== undefined && c === '[' && line.charAt(i + 1) === '^') {
      const label = footnoteLabelOf(line, i);
      if (label !== undefined && footnotes.definitions.has(label.key)) {
        push(out, span(plain));
        plain = '';
        const number = numberedFootnote(label, footnotes);
        const piece = span(String(number));
        piece.footnote = number;
        piece.href = href;
        out.push(piece);
        i = label.end;
        continue;
      }
    }
    // 链接：[文字](目标)
    if (c === '[' && (definitions === undefined || !allowImages || !line.startsWith('[![', i))) {
      const mid: number = line.indexOf('](', i + 1);
      const styledLink = mid > 0 && DIRECT_LINK_LABEL_MARKUP.test(line.slice(i + 1, mid)) ? directStyledLinkAt(line, i + 1) : undefined;
      if (styledLink !== undefined) {
        push(out, span(plain));
        plain = '';
        pushAuthoredLinkParts(out, styledLink.parts, styledLink.destination.text);
        i = styledLink.destination.end;
        continue;
      }
      const destination = mid > 0 ? inlineDestination(line, mid + 1) : undefined;
      // Some old records used unescaped spaces in local paths; retain their existing reading.
      const end = destination?.end ?? (mid > 0 ? line.indexOf(')', mid + 2) + 1 : 0);
      if (mid > 0 && end > mid) {
        push(out, span(plain));
        plain = '';
        const label = line.substring(i + 1, mid);
        const linkHref = destination?.text ?? line.substring(mid + 2, end - 1);
        pushInlineStyled(out, label, false, false, false, linkHref, definitions, footnotes, renderMath, true);
        i = end;
        continue;
      }
    }
    // 强调：**粗** / __粗__
    if ((c === '*' || c === '_') && line.charAt(i + 1) === c) {
      const marker: string = c + c;
      const close: number = line.indexOf(marker, i + 2);
      if (close > i + 1) {
        push(out, span(plain));
        plain = '';
        pushInlineStyled(out, line.substring(i + 2, close), true, false, false, href, definitions, footnotes, renderMath);
        i = close + 2;
        continue;
      }
    }
    // 删除线：~~删~~
    if (c === '~' && line.charAt(i + 1) === '~') {
      const close: number = line.indexOf('~~', i + 2);
      if (close > i + 1) {
        push(out, span(plain));
        plain = '';
        pushInlineStyled(out, line.substring(i + 2, close), false, false, true, href, definitions, footnotes, renderMath);
        i = close + 2;
        continue;
      }
    }
    // 斜体：*斜* / _斜_（单个标记，且不能是空白开头——`a * b` 那种算式不当斜体）
    if (c === '*' || c === '_') {
      const close: number = line.indexOf(c, i + 1);
      const inner: string = close > i + 1 ? line.substring(i + 1, close) : '';
      if (inner.length > 0 && inner.trim().length > 0 && inner.indexOf(' ') !== 0) {
        push(out, span(plain));
        plain = '';
        pushInlineStyled(out, inner, false, true, false, href, definitions, footnotes, renderMath);
        i = close + 1;
        continue;
      }
    }
    plain += c;
    i++;
  }
  push(out, span(plain));
  if (out.length === 0) {
    out.push(span(''));   // 空行也返回一个空片段：视图不必为"空数组"写特例
  }
  return out;
}

function pushAuthoredLinkParts(out: MdSpan[], parts: MdSpan[], href: string): void {
  let first = true;
  for (const part of parts) {
    if (!part.text) { continue; }
    part.href = href;
    if (first) { part.linkStart = true; }
    else { part.linkContinue = true; }
    push(out, part);
    first = false;
  }
}

function pushInlineStyled(out: MdSpan[], text: string, bold: boolean, italic: boolean, strike: boolean, href: string,
  definitions?: Map<string, string>, footnotes?: MdFootnotes, renderMath: boolean = false,
  linkStart: boolean = false): void {
  let startsLink = linkStart && href.length > 0;
  if (hasRichInlineSyntax(text, definitions, footnotes, renderMath)) {
    const nested = parseInlineMedia(text, href, true, definitions, footnotes, renderMath);
    if (nested.some((part: MdSpan): boolean =>
      part.image !== undefined || part.footnote !== undefined || part.math !== undefined)) {
      for (const part of nested) {
        part.bold = part.bold || bold;
        part.italic = part.italic || italic;
        part.strike = part.strike || strike;
        part.href = part.href || href;
        if (startsLink && part.text.length > 0) {
          part.linkStart = true;
          startsLink = false;
        }
        push(out, part);
      }
      return;
    }
  }
  const part = spanOf(normalizeRawBreakText(text, true), bold, italic, false, strike, href);
  if (startsLink) { part.linkStart = true; }
  push(out, part);
}

function trimmedOf(line: string): string {
  return line.trim();
}

/** 围栏行判定：``` 或 ~~~（≥3 个）。返回围栏字符，非围栏返回空串 */
function fenceCharOf(line: string): string {
  const t: string = trimmedOf(line);
  if (t.length < 3) {
    return '';
  }
  const c: string = t.charAt(0);
  if (c !== '`' && c !== '~') {
    return '';
  }
  let count: number = 0;
  while (count < t.length && t.charAt(count) === c) {
    count++;
  }
  return count >= 3 ? c : '';
}

/** The streaming fence frontier and normal parser must accept the same closing line. */
export function closesMarkdownCodeFence(line: string, marker: string): boolean {
  const probe = trimmedOf(line);
  return probe.length >= 3 && probe.charAt(0) === marker && probe.split(marker).join('').trim().length === 0;
}

function headingLevelOf(line: string): number {
  const t: string = trimmedOf(line);
  if (t.length === 0 || t.charAt(0) !== '#') {
    return 0;
  }
  let level: number = 0;
  while (level < t.length && t.charAt(level) === '#') {
    level++;
  }
  if (level > 6) {
    return 0;
  }
  // `#标题` 不算标题（CommonMark 要求 `#` 后有空格）——宁可少认一种写法，也不误吃正文
  return level < t.length && t.charAt(level) === ' ' ? level : 0;
}

/** 分隔线：一整行只有 - * _（≥3 个，可含空格） */
function isRuleLine(line: string): boolean {
  const t: string = trimmedOf(line).split(' ').join('');
  if (t.length < 3) {
    return false;
  }
  const c: string = t.charAt(0);
  if (c !== '-' && c !== '*' && c !== '_') {
    return false;
  }
  for (let i = 0; i < t.length; i++) {
    if (t.charAt(i) !== c) {
      return false;
    }
  }
  return true;
}

function quoteTextOf(line: string): string {
  const t: string = trimmedOf(line);
  if (t.charAt(0) !== '>') {
    return '';
  }
  const rest: string = t.substring(1);
  return rest.length > 0 && rest.charAt(0) === ' ' ? rest.substring(1) : rest;
}

/** 列表项（无序 `- * +` / 有序 `1.` `1)`）；非列表返回 null */
function listItemOf(line: string): MdBlock | undefined {
  const t: string = trimmedOf(line);
  if (t.length < 2) {
    return undefined;
  }
  const c: string = t.charAt(0);
  if ((c === '-' || c === '*' || c === '+') && t.charAt(1) === ' ') {
    return {
      kind: MdBlockKind.LIST_ITEM, level: 0, ordered: false, marker: '·', lang: '',
      closed: true, spans: parseInline(t.substring(2)), text: t.substring(2),
    };
  }
  let digits: number = 0;
  while (digits < t.length && t.charAt(digits) >= '0' && t.charAt(digits) <= '9') {
    digits++;
  }
  if (digits > 0 && digits + 1 < t.length) {
    const sep: string = t.charAt(digits);
    if ((sep === '.' || sep === ')') && t.charAt(digits + 1) === ' ') {
      const body: string = t.substring(digits + 2);
      const orderedItem: MdBlock = {
        kind: MdBlockKind.LIST_ITEM, level: 0, ordered: true,
        marker: t.substring(0, digits + 1), lang: '', closed: true,
        spans: parseInline(body), text: body,
      };
      return orderedItem;
    }
  }
  return undefined;
}

const TABLE_SPACE: RegExp = new RegExp('^[ \\t]+|[ \\t]+$', 'g');
const TABLE_INDENT: RegExp = new RegExp('^(?: {4}| {0,3}\\t)');
const TABLE_ALIGNMENT: RegExp = new RegExp('^:?-+:?$');
const TABLE_LIST: RegExp = new RegExp('^(?:[-+*]|[0-9]{1,9}[.)])(?:[ \\t]|$)');
const TABLE_HEADING: RegExp = new RegExp('^#{1,6}(?:[ \\t]|$)');
const TABLE_FENCE: RegExp = new RegExp('^(?:`{3,}[^`]*|~{3,}.*)$');
const TABLE_RULE: RegExp = new RegExp('^(?:\\*(?:[ \\t]*\\*){2,}|-(?:[ \\t]*-){2,}|_(?:[ \\t]*_){2,})$');
const TABLE_HTML_BLOCK: RegExp = new RegExp('^<(?:!--|\\?|!\\[CDATA\\[|![a-z]|/?(?:' +
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|' +
  'fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hgroup|hr|html|iframe|legend|li|link|' +
  'main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|pre|script|search|section|style|summary|table|tbody|' +
  'td|textarea|tfoot|th|thead|title|tr|track|ul)(?:[ \\t/>]|$))', 'i');
const TABLE_HTML_TAG: RegExp = new RegExp('^(?:</[a-z][a-z0-9-]*[ \\t]*>|<[a-z][a-z0-9-]*' +
  '([ \\t]+[a-z_:][a-z0-9_.:-]*(?:[ \\t]*=[ \\t]*(?:"[^"]*"|\'[^\']*\'|[^ \\t"\'=<>\\x60]+))?)*[ \\t]*/?>)$', 'i');
const RAW_HTML_TAG: RegExp = new RegExp('^<(pre|script|style|textarea)(?:[ \\t/>]|$)', 'i');
const QUOTE_PREFIX: RegExp = new RegExp('^ {0,3}>');
const LIST_PREFIX: RegExp = new RegExp('^( {0,3})([-+*]|[0-9]{1,9}[.)])(?:[ \\t]|$)');
const TABLE_DELIMITER_HINT: RegExp = new RegExp('^[ \\t>|:\\-]+$');
const MAX_CONTAINER_DEPTH: number = 64;

function referenceTitleLine(lines: string[], lineIndex: number, title: string, lazy?: Set<number>): number {
  const opener = title.charAt(0);
  if (opener !== '"' && opener !== '\'' && opener !== '(') { return -1; }
  const closer = opener === '(' ? ')' : opener;
  let index = lineIndex;
  let cursor = 1;
  while (index < lines.length) {
    for (; cursor < title.length; cursor++) {
      const character = title.charAt(cursor);
      if (character === closer && !escapedAt(title, cursor)) {
        return inlineSpaces(title, cursor + 1) === title.length ? index + 1 : -1;
      }
      if (opener === '(' && character === '(' && !escapedAt(title, cursor)) { return -1; }
    }
    index++;
    if (index >= lines.length || lazy?.has(index) === true || lines[index].replace(TABLE_SPACE, '').length === 0) { break; }
    title = lines[index];
    cursor = 0;
  }
  return -1;
}

function referenceDefinitionAt(lines: string[], start: number, lazy?: Set<number>): MdReferenceDefinition | undefined {
  if (lazy?.has(start) === true || TABLE_INDENT.test(lines[start])) { return undefined; }
  const head = inlineSpaces(lines[start], 0);
  if (lines[start].charAt(head) !== '[' || lines[start].charAt(head + 1) === '^') { return undefined; }
  let index = start;
  let declaration = lines[start].slice(head);
  let labelEnd = referenceLabelEnd(declaration, 0);
  while (labelEnd < 0 && declaration.length <= MAX_REFERENCE_LABEL + 1) {
    index++;
    if (index >= lines.length || lazy?.has(index) === true || lines[index].replace(TABLE_SPACE, '').length === 0) {
      return undefined;
    }
    declaration += '\n' + lines[index];
    labelEnd = referenceLabelEnd(declaration, 0);
  }
  if (labelEnd < 0 || declaration.charAt(labelEnd + 1) !== ':') { return undefined; }
  const key = referenceKey(declaration.slice(1, labelEnd));
  if (!key) { return undefined; }
  let remainder = declaration.slice(labelEnd + 2);
  if (inlineSpaces(remainder, 0) === remainder.length) {
    index++;
    if (index >= lines.length || lazy?.has(index) === true) { return undefined; }
    remainder = lines[index];
  }
  const destinationStart = inlineSpaces(remainder, 0);
  const destination = destinationValue(remainder, destinationStart);
  if (destination === undefined || destination.end <= destinationStart) { return undefined; }
  const after = inlineSpaces(remainder, destination.end);
  if (after < remainder.length) {
    if (after === destination.end) { return undefined; }
    const titleEnd = referenceTitleLine(lines, index, remainder.slice(after), lazy);
    return titleEnd < 0 ? undefined : { key: key, destination: destination.text, end: titleEnd };
  }
  const next = index + 1;
  const titleEnd = next < lines.length && lazy?.has(next) !== true ?
    referenceTitleLine(lines, next, lines[next].slice(inlineSpaces(lines[next], 0)), lazy) : -1;
  return { key: key, destination: destination.text, end: titleEnd < 0 ? index + 1 : titleEnd };
}

interface MdTableRun {
  table: MdTable;
  end: number;
}

interface MdListPrefix {
  marker: string;
  ordered: boolean;
  indent: number;
  text: string;
}

interface MdContainerRun {
  lines: string[];
  lazy: Set<number>;
  end: number;
}

/** GFM consumes a single pipe escape, including pipes inside a code span. */
function tableCellsOf(line: string): string[] {
  const text = line.replace(TABLE_SPACE, '');
  const first = text.charAt(0) === '|' ? 1 : 0;
  let end = text.length;
  if (end > first && text.charAt(end - 1) === '|' && !escapedAt(text, end - 1)) { end--; }
  const cells: string[] = [];
  let cell = '';
  for (let index = first; index < end; index++) {
    const character = text.charAt(index);
    if (character !== '|') {
      cell += character;
    } else if (escapedAt(text, index)) {
      cell = cell.slice(0, -1) + '|';
    } else {
      cells.push(cell.replace(TABLE_SPACE, ''));
      cell = '';
    }
  }
  cells.push(cell.replace(TABLE_SPACE, ''));
  return cells;
}

function tableAlignmentsOf(line: string): MdTableAlignment[] | undefined {
  if (!line.includes('|') && !line.includes(':')) { return undefined; }
  const delimiter = line.replace(TABLE_SPACE, '');
  if (TABLE_INDENT.test(line) || TABLE_LIST.test(delimiter)) { return undefined; }
  const cells = tableCellsOf(delimiter);
  const alignments: MdTableAlignment[] = [];
  for (const value of cells) {
    if (!TABLE_ALIGNMENT.test(value)) { return undefined; }
    const left = value.startsWith(':');
    const right = value.endsWith(':');
    alignments.push(left ? (right ? 'center' : 'left') : (right ? 'right' : 'default'));
  }
  return alignments;
}

function endsTable(line: string, inParagraph: boolean = false): boolean {
  const text = line.replace(TABLE_SPACE, '');
  return text.length === 0 || TABLE_INDENT.test(line) || text.startsWith('>') ||
    (TABLE_LIST.test(text) && (!inParagraph || interruptsListParagraph(text))) ||
    TABLE_HEADING.test(text) || TABLE_FENCE.test(text) || TABLE_RULE.test(text) ||
    TABLE_HTML_BLOCK.test(text) || TABLE_HTML_TAG.test(text);
}

function tableRowOf(cells: string[], columns: number): MdTableCell[] {
  const row: MdTableCell[] = [];
  for (let column = 0; column < columns; column++) {
    const text = column < cells.length ? cells[column] : '';
    row.push({ text: text, spans: parseInline(text) });
  }
  return row;
}

function tableAt(lines: string[], start: number, inParagraph: boolean, lazy?: Set<number>): MdTableRun | undefined {
  if (start + 1 >= lines.length || lazy?.has(start + 1) === true) { return undefined; }
  const alignments = tableAlignmentsOf(lines[start + 1]);
  if (alignments === undefined || endsTable(lines[start], inParagraph && lazy?.has(start) !== true) ||
    lines[start].replace(TABLE_SPACE, '') === '|') { return undefined; }
  const cells = tableCellsOf(lines[start]);
  if (cells.length !== alignments.length) { return undefined; }
  const rows: MdTableCell[][] = [];
  let end = start + 2;
  while (end < lines.length && lazy?.has(end) !== true && !endsTable(lines[end])) {
    rows.push(tableRowOf(tableCellsOf(lines[end]), alignments.length));
    end++;
  }
  const table: MdTable = { header: tableRowOf(cells, alignments.length), rows: rows, alignments: alignments };
  return { table: table, end: end };
}

function hasTableDelimiterHint(line: string): boolean {
  return line.includes('-') && (line.includes('|') || line.includes(':')) && TABLE_DELIMITER_HINT.test(line);
}

function indentationAfter(column: number, character: string): number {
  return character === '\t' ? column + 4 - column % 4 : column + 1;
}

function withoutIndent(line: string, count: number, startColumn: number = 0): string | undefined {
  let column = startColumn;
  let index = 0;
  const target = startColumn + count;
  while (column < target) {
    const ch = line.charAt(index);
    if (ch !== ' ' && ch !== '\t') { return undefined; }
    column = indentationAfter(column, ch);
    index++;
  }
  return ' '.repeat(column - target) + line.slice(index);
}

function quoteBodyOf(line: string): string | undefined {
  const prefix = QUOTE_PREFIX.exec(line);
  if (prefix === null) { return undefined; }
  const width = prefix[0].length;
  const body = line.slice(width);
  return withoutIndent(body, 1, width) ?? body;
}

function listPrefixOf(line: string): MdListPrefix | undefined {
  const prefix = LIST_PREFIX.exec(line);
  if (prefix === null) { return undefined; }
  const marker = prefix[2];
  const end = prefix[1].length + marker.length;
  let index = end;
  let column = end;
  while (line.charAt(index) === ' ' || line.charAt(index) === '\t') {
    column = indentationAfter(column, line.charAt(index));
    index++;
  }
  const ordered = marker.length > 1;
  const remainder = line.slice(end);
  if (index === line.length) { return { marker: marker, ordered: ordered, indent: end + 1, text: '' }; }
  if (column - end > 4) {
    return { marker: marker, ordered: ordered, indent: end + 1, text: withoutIndent(remainder, 1, end) ?? remainder };
  }
  return { marker: marker, ordered: ordered, indent: column, text: line.slice(index) };
}

function interruptsListParagraph(line: string): boolean {
  const prefix = listPrefixOf(line);
  return prefix !== undefined && prefix.text.length > 0 && (!prefix.ordered || Number(prefix.marker.slice(0, -1)) === 1);
}

function canBeLazyParagraphLine(line: string): boolean {
  const text = line.replace(TABLE_SPACE, '');
  return text.length > 0 && !text.startsWith('>') && !interruptsListParagraph(text) && !TABLE_RULE.test(text) &&
    !TABLE_HEADING.test(text) && !TABLE_FENCE.test(text) && !TABLE_HTML_BLOCK.test(text);
}

/** 列表项续行：仍属于同一段正文（不是子列表/标题/围栏/引用/表格/引用定义等新块）。 */
function isPlainListItemContinuation(line: string): boolean {
  if (TABLE_INDENT.test(line)) { return false; }
  const text = line.replace(TABLE_SPACE, '');
  if (text.length === 0) { return false; }
  const first = text.charAt(0);
  if (first === '>' || first === '|') { return false; }
  if (first === '[' && (text.charAt(1) === '^' || text.indexOf(']:') > 0)) { return false; }
  return listPrefixOf(text) === undefined && headingLevelOf(text) === 0 && fenceCharOf(text).length === 0 &&
    !isRuleLine(text) && !TABLE_HTML_BLOCK.test(text) && !TABLE_HTML_TAG.test(text);
}

function hasPlainListContinuation(run: MdContainerRun): boolean {
  if (run.lines.length < 2) { return false; }
  for (let index = 1; index < run.lines.length; index++) {
    if (!isPlainListItemContinuation(run.lines[index])) { return false; }
  }
  return true;
}

/** 把带纯文本续行的列表项合成一个块：保留 marker，text 是去掉项缩进后的源行（'\n' 保留），spans 统一折叠空白。 */
function listContinuationBlock(list: MdListPrefix, run: MdContainerRun): MdBlock | undefined {
  if (!hasPlainListContinuation(run)) { return undefined; }
  const text = run.lines.join('\n');
  return {
    kind: MdBlockKind.LIST_ITEM, level: 0, ordered: list.ordered, marker: list.ordered ? list.marker : '·', lang: '',
    closed: true, spans: parseInline(text), text: text,
  };
}

/** Preserve unsupported HTML as literal text without recognizing table syntax inside the HTML block. */
function htmlRunEnd(lines: string[], start: number, inParagraph: boolean, lazy?: Set<number>): number {
  const text = lines[start].replace(TABLE_SPACE, '');
  if (!text.startsWith('<') || TABLE_INDENT.test(lines[start]) ||
    (!TABLE_HTML_BLOCK.test(text) && (inParagraph || !TABLE_HTML_TAG.test(text)))) { return start; }
  const rawTag = RAW_HTML_TAG.exec(text);
  let close = rawTag !== null ? '</' + rawTag[1].toLowerCase() + '>' : '';
  if (text.startsWith('<!--')) { close = '-->'; }
  else if (text.startsWith('<?')) { close = '?>'; }
  else if (text.startsWith('<![CDATA[')) { close = ']]>'; }
  else if (text.startsWith('<!')) { close = '>'; }
  let end = start;
  while (end < lines.length && (end === start || lazy?.has(end) !== true)) {
    const line = lines[end];
    if (!close && line.replace(TABLE_SPACE, '').length === 0) { break; }
    end++;
    if (close && line.toLowerCase().includes(close)) { break; }
  }
  return end;
}

function lastBlockIsParagraph(blocks: MdBlock[]): boolean {
  if (blocks.length === 0) { return false; }
  const last = blocks[blocks.length - 1];
  return last.kind === MdBlockKind.PARAGRAPH ||
    (last.children !== undefined && lastBlockIsParagraph(last.children));
}

function footnoteDefinitionLabelOf(line: string): MdFootnoteLabel | undefined {
  if (!line.includes('[^')) { return undefined; }
  let start = 0;
  while (start < 4 && line.charAt(start) === ' ') { start++; }
  const label = start < 4 ? footnoteLabelOf(line, start) : undefined;
  return label !== undefined && line.charAt(label.end) === ':' ? label : undefined;
}

/** A lazy line can continue a paragraph, but a table delimiter and body require explicit container membership. */
function containerRunOf(lines: string[], start: number, first: string, listIndent: number, depth: number,
  inheritedLazy?: Set<number>, definitions?: Map<string, string>, footnotes?: MdFootnotes,
  renderMath: boolean = false): MdContainerRun {
  const body: string[] = [first];
  const lazy = new Set<number>();
  let end = start + 1;
  let openLazyTail: boolean | undefined;
  while (end < lines.length) {
    const line = lines[end];
    const inherited = inheritedLazy?.has(end) === true;
    const blank = line.replace(TABLE_SPACE, '').length === 0;
    const explicit = inherited ? undefined : listIndent === 0 ? quoteBodyOf(line) :
      (blank ? '' : withoutIndent(line, listIndent));
    if (explicit !== undefined) {
      if (openLazyTail !== true || endsTable(explicit) || hasTableDelimiterHint(explicit)) { openLazyTail = undefined; }
      body.push(explicit);
    } else {
      if (footnotes !== undefined && footnoteDefinitionLabelOf(line) !== undefined) { break; }
      if (!canBeLazyParagraphLine(line) || body[body.length - 1].replace(TABLE_SPACE, '').length === 0) { break; }
      if (openLazyTail === undefined) {
        openLazyTail = lastBlockIsParagraph(markdownBlocks(body, depth + 1, lazy, true, definitions, footnotes, renderMath));
      }
      if (!openLazyTail) { break; }
      lazy.add(body.length);
      const text = line.replace(TABLE_SPACE, '');
      body.push(text);
      if (TABLE_HTML_TAG.test(text)) { openLazyTail = undefined; }
    }
    end++;
  }
  while (body.length > 1 && body[body.length - 1].replace(TABLE_SPACE, '').length === 0 && listIndent > 0) {
    body.pop();
    end--;
  }
  return { lines: body, lazy: lazy, end: end };
}

function hasTableBlock(blocks: MdBlock[]): boolean {
  return blocks.some((block: MdBlock): boolean => block.kind === MdBlockKind.TABLE ||
    (block.children !== undefined && hasTableBlock(block.children)));
}

interface MarkdownLineRange {
  start: number;
  end: number;
}

export interface MarkdownSourceRange {
  start: number;
  end: number;
}

export interface MarkdownStreamSlice {
  blocks: MdBlock[];
  ranges: MarkdownSourceRange[];
  footnoteScope: boolean;
}

const MARKDOWN_LINE_BREAK = new RegExp('\\r\\n|\\r|\\n');

/**
 * 把一段文本切成块。**不抛异常、不吃字符**：任何"看不懂"的行都会原样落在段落里。
 */
export function parseMarkdown(src: string, renderMath: boolean = true): MdBlock[] {
  return parseMarkdownSlice(src, renderMath);
}

function parseMarkdownSlice(src: string, renderMath: boolean, stream?: MarkdownStreamSlice): MdBlock[] {
  if (src.length === 0) { return []; }
  const definitions = (stream !== undefined || src.includes('![')) && src.includes(']:') ? new Map<string, string>() : undefined;
  const footnotes: MdFootnotes | undefined = src.includes('[^') && src.includes(']:') ?
    { definitions: new Map<string, MdBlock[]>(), uses: new Map<string, MdFootnoteUse>(), order: [] } : undefined;
  const math = renderMath && (hasMarkdownMathSyntax(src) || (src.includes('math') && (src.includes('~') || src.includes(String.fromCharCode(96)))));
  const lines = src.split(MARKDOWN_LINE_BREAK);
  const lineRanges: MarkdownLineRange[] | undefined = stream === undefined ? undefined : [];
  const blocks = markdownBlocks(lines, 0, undefined, false, definitions, footnotes, math, lineRanges);
  if ((definitions?.size ?? 0) > 0 || (footnotes?.definitions.size ?? 0) > 0 || math) {
    resolveMarkdownReferences(blocks, definitions, footnotes, math);
  }
  if (footnotes !== undefined && footnotes.order.length > 0) { blocks.push(footnoteSection(footnotes, definitions, math)); }
  if (stream !== undefined && lineRanges !== undefined) {
    const starts: number[] = [];
    let point = 0;
    for (const line of lines) {
      starts.push(point);
      point += line.length;
      point += src.charAt(point) === '\r' && src.charAt(point + 1) === '\n' ? 2 : 1;
    }
    stream.ranges = lineRanges.map((range: MarkdownLineRange): MarkdownSourceRange => {
      const last = range.end - 1;
      return { start: starts[range.start], end: starts[last] + lines[last].length };
    });
    stream.footnoteScope = (footnotes?.definitions.size ?? 0) > 0;
  }
  return blocks;
}

/** Live GFM parsing owns block positions, while the settled path retains document-wide resolution and math. */
export function parseMarkdownStreamSlice(src: string): MarkdownStreamSlice {
  const stream: MarkdownStreamSlice = { blocks: [], ranges: [], footnoteScope: false };
  stream.blocks = parseMarkdownSlice(src, false, stream);
  return stream;
}

function hasImageReferenceSyntax(line: string): boolean {
  return line.includes('![') || line.includes(']:');
}

function markdownBlocks(lines: string[], depth: number, lazy?: Set<number>, inspect: boolean = false,
  definitions?: Map<string, string>, footnotes?: MdFootnotes, renderMath: boolean = false,
  ranges?: MarkdownLineRange[]): MdBlock[] {
  const out: MdBlock[] = [];
  const inspectContainers = depth < MAX_CONTAINER_DEPTH &&
    (ranges !== undefined || inspect || definitions !== undefined || footnotes !== undefined || renderMath ||
      lines.some(hasTableDelimiterHint));
  let paragraph: string[] = [];
  let paragraphStart = 0;
  let i: number = 0;

  const emit = (block: MdBlock, start: number, end: number): void => {
    out.push(block);
    ranges?.push({ start: start, end: end });
  };
  const addParagraphLine = (line: string): void => {
    if (paragraph.length === 0) { paragraphStart = i; }
    paragraph.push(line);
  };

  const flush = (): void => {
    if (paragraph.length === 0) {
      return;
    }
    const text: string = paragraph.join('\n');
    emit({
      kind: MdBlockKind.PARAGRAPH, level: 0, ordered: false, marker: '', lang: '',
      closed: true, spans: parseInline(text), text: text,
    }, paragraphStart, i);
    paragraph = [];
  };

  while (i < lines.length) {
    const start = i;
    const line: string = lines[i];
    if (footnotes !== undefined && depth < MAX_CONTAINER_DEPTH && lazy?.has(i) !== true) {
      const label = footnoteDefinitionLabelOf(line);
      if (label !== undefined) {
        const body = containerRunOf(lines, i, line.slice(label.end + 1).trimStart(), 4, depth,
          lazy, definitions, footnotes, renderMath);
        flush();
        if (!inspect) {
          const first = !footnotes.definitions.has(label.key);
          if (first) { footnotes.definitions.set(label.key, []); }
          const children = markdownBlocks(body.lines, depth + 1, body.lazy, false, definitions, footnotes, renderMath);
          if (first) { footnotes.definitions.set(label.key, children); }
        }
        i = body.end;
        continue;
      }
    }
    if (definitions !== undefined && paragraph.length === 0) {
      const definition = referenceDefinitionAt(lines, i, lazy);
      if (definition !== undefined) {
        if (!inspect && !definitions.has(definition.key)) { definitions.set(definition.key, definition.destination); }
        i = definition.end;
        continue;
      }
    }
    if (renderMath && hasMarkdownMathSyntax(line)) {
      const formula = markdownMathBlockAt(lines, i, lazy);
      if (formula !== undefined) {
        flush();
        emit({ kind: MdBlockKind.MATH, level: 0, ordered: false, marker: '', lang: '',
          closed: formula.closed, spans: [], text: formula.raw, math: formula.source }, start, formula.end);
        i = formula.end;
        continue;
      }
    }
    const table = tableAt(lines, i, paragraph.length > 0, lazy);
    if (table !== undefined) {
      flush();
      emit({
        kind: MdBlockKind.TABLE, level: 0, ordered: false, marker: '', lang: '',
        closed: true, spans: [], text: lines.slice(i, table.end).join('\n'), table: table.table,
      }, start, table.end);
      i = table.end;
      continue;
    }
    const isLazy = lazy?.has(i) === true;
    if (inspectContainers && line.replace(TABLE_SPACE, '').startsWith('<')) {
      const htmlEnd = htmlRunEnd(lines, i, paragraph.length > 0 && !isLazy, lazy);
      if (htmlEnd > i) {
        flush();
        const text = lines.slice(i, htmlEnd).join('\n');
        emit({
          kind: inspect ? MdBlockKind.CODE : MdBlockKind.PARAGRAPH, level: 0, ordered: false, marker: '', lang: '',
          closed: true, spans: inspect ? [] : parseInline(text), text: text,
        }, start, htmlEnd);
        i = htmlEnd;
        continue;
      }
    }
    if (isLazy) {
      addParagraphLine(line);
      i++;
      continue;
    }
    if ((depth > 0 || (renderMath && hasMarkdownMathSyntax(line))) &&
      paragraph.length === 0 && TABLE_INDENT.test(line)) {
      const body: string[] = [];
      while (i < lines.length && lazy?.has(i) !== true) {
        const code = withoutIndent(lines[i], 4);
        if (code === undefined && lines[i].replace(TABLE_SPACE, '').length > 0) { break; }
        body.push(code ?? '');
        i++;
      }
      while (body.length > 0 && body[body.length - 1].length === 0) { body.pop(); }
      emit({
        kind: MdBlockKind.CODE, level: 0, ordered: false, marker: '', lang: '',
        closed: true, spans: [], text: body.join('\n'),
      }, start, i);
      continue;
    }
    const fence: string = fenceCharOf(line);
    if (fence.length > 0) {
      flush();
      const marker: string = trimmedOf(line);
      const lang: string = marker.split(fence).join('').trim();
      const body: string[] = [];
      let closed: boolean = false;
      i++;
      while (i < lines.length) {
        if (closesMarkdownCodeFence(lines[i], fence)) {
          closed = true;
          i++;
          break;
        }
        body.push(lines[i]);
        i++;
      }
      const text = body.join('\n');
      const formula = renderMath && MATH_FENCE.test(lang);
      emit({
        kind: formula ? MdBlockKind.MATH : MdBlockKind.CODE, level: 0, ordered: false, marker: '', lang: lang,
        closed: closed, spans: [], text: text, math: formula ? text : undefined,
      }, start, i);
      continue;
    }
    if (trimmedOf(line).length === 0) {
      flush();
      i++;
      continue;
    }
    const level: number = headingLevelOf(line);
    if (level > 0) {
      flush();
      const text: string = trimmedOf(line).substring(level + 1).trim();
      emit({
        kind: MdBlockKind.HEADING, level: level, ordered: false, marker: '', lang: '',
        closed: true, spans: parseInline(text), text: text,
      }, start, i + 1);
      i++;
      continue;
    }
    if (isRuleLine(line)) {
      flush();
      emit({
        kind: MdBlockKind.RULE, level: 0, ordered: false, marker: '', lang: '',
        closed: true, spans: [], text: '',
      }, start, i + 1);
      i++;
      continue;
    }
    if (inspectContainers) {
      const quote = quoteBodyOf(line);
      const list = quote === undefined ? listPrefixOf(line) : undefined;
      if (quote !== undefined || (list !== undefined && (paragraph.length === 0 || interruptsListParagraph(line)))) {
        const run = containerRunOf(lines, i, quote ?? list?.text ?? '', list?.indent ?? 0, depth, lazy,
          definitions, footnotes, renderMath);
        const containsReference = (definitions !== undefined && run.lines.some(hasImageReferenceSyntax)) ||
          (footnotes !== undefined && run.lines.some((body: string): boolean => body.includes('[^'))) ||
          (renderMath && run.lines.some(hasMarkdownMathSyntax));
        if (inspect || containsReference || run.lines.some((bodyLine: string, index: number): boolean =>
          hasTableDelimiterHint(bodyLine) || (run.lazy.has(index) && TABLE_HTML_TAG.test(bodyLine)))) {
          const children = markdownBlocks(run.lines, depth + 1, run.lazy, inspect, definitions, footnotes, renderMath);
          const text = run.lines.join('\n');
          flush();
          emit({
            kind: quote !== undefined ? MdBlockKind.QUOTE : MdBlockKind.LIST_ITEM, level: 0,
            ordered: list?.ordered ?? false, marker: list === undefined ? '' : list.ordered ? list.marker : '·', lang: '',
            closed: true, spans: parseInline(text), text: text,
            children: inspect || containsReference || hasTableBlock(children) ? children : undefined,
          }, start, run.end);
          i = run.end;
          continue;
        }
        // 无引用/公式/表格的简单列表项续行：同一列表项、保留 marker，文本去掉项缩进后保留源换行。
        const continued = list === undefined ? undefined : listContinuationBlock(list, run);
        if (continued !== undefined) {
          flush();
          emit(continued, start, run.end);
          i = run.end;
          continue;
        }
      }
    }
    if (trimmedOf(line).charAt(0) === '>') {
      flush();
      const parts: string[] = [];
      while (i < lines.length && trimmedOf(lines[i]).charAt(0) === '>') {
        parts.push(quoteTextOf(lines[i]));
        i++;
      }
      const text: string = parts.join('\n');
      emit({
        kind: MdBlockKind.QUOTE, level: 0, ordered: false, marker: '', lang: '',
        closed: true, spans: parseInline(text), text: text,
      }, start, i);
      continue;
    }
    const item: MdBlock | undefined = listItemOf(line);
    if (item !== undefined) {
      flush();
      const nextLine: string = i + 1 < lines.length ? lines[i + 1] : '';
      const prefix = inspectContainers || depth >= MAX_CONTAINER_DEPTH || trimmedOf(nextLine).length === 0 ||
        LIST_PREFIX.test(nextLine) ? undefined : listPrefixOf(line);
      if (prefix !== undefined) {
        const run = containerRunOf(lines, i, prefix.text, prefix.indent, depth, lazy, definitions, footnotes, renderMath);
        const continued = listContinuationBlock(prefix, run);
        if (continued !== undefined) {
          emit(continued, start, run.end);
          i = run.end;
          continue;
        }
      }
      emit(item, start, i + 1);
      i++;
      continue;
    }
    addParagraphLine(line);
    i++;
  }
  flush();
  return out;
}

function hasRichInlineSyntax(text: string, definitions?: Map<string, string>, notes?: MdFootnotes,
  renderMath: boolean = false): boolean {
  return ((definitions?.size ?? 0) > 0 && text.includes('![')) ||
    ((notes?.definitions.size ?? 0) > 0 && text.includes('[^')) || (renderMath && hasMarkdownMathSyntax(text));
}

function resolveMarkdownReferences(blocks: MdBlock[], definitions?: Map<string, string>, notes?: MdFootnotes,
  renderMath: boolean = false): void {
  for (const block of blocks) {
    const children = block.children;
    const table = block.table;
    if (children !== undefined) {
      resolveMarkdownReferences(children, definitions, notes, renderMath);
    } else if (table !== undefined) {
      resolveTableReferences(table.header, definitions, notes, renderMath);
      for (const row of table.rows) { resolveTableReferences(row, definitions, notes, renderMath); }
    } else if (block.kind !== MdBlockKind.CODE && block.kind !== MdBlockKind.MATH &&
      hasRichInlineSyntax(block.text, definitions, notes, renderMath) && !isLiteralHtmlText(block.text)) {
      block.spans = collapseInlineSpans(parseInlineMedia(block.text, '', true, definitions, notes, renderMath), block.text);
    }
  }
}

function isLiteralHtmlText(text: string): boolean {
  const end = text.indexOf('\n');
  const first = (end < 0 ? text : text.slice(0, end)).replace(TABLE_SPACE, '');
  return first.startsWith('<') && (TABLE_HTML_BLOCK.test(first) || TABLE_HTML_TAG.test(first));
}

function resolveTableReferences(cells: MdTableCell[], definitions?: Map<string, string>, notes?: MdFootnotes,
  renderMath: boolean = false): void {
  for (const cell of cells) {
    if (hasRichInlineSyntax(cell.text, definitions, notes, renderMath)) {
      cell.spans = collapseInlineSpans(parseInlineMedia(cell.text, '', true, definitions, notes, renderMath), cell.text);
    }
  }
}

function footnoteSection(notes: MdFootnotes, imageDefinitions?: Map<string, string>, renderMath: boolean = false): MdBlock {
  const items: MdBlock[] = [];
  for (const key of notes.order) {
    const children = notes.definitions.get(key);
    const item = notes.uses.get(key);
    if (children === undefined || item === undefined) { continue; }
    const backrefs: MdSpan[] = [];
    for (let index = 1; index <= item.count; index++) {
      const marker = span(index === 1 ? '↩' : ' ↩');
      marker.footnoteReturn = true;
      backrefs.push(marker);
      if (index > 1) {
        const count = span(String(index));
        count.footnote = index;
        backrefs.push(count);
      }
    }
    resolveMarkdownReferences(children, imageDefinitions, notes, renderMath);
    const tail = children.length > 0 ? children[children.length - 1] : undefined;
    if (tail?.kind === MdBlockKind.PARAGRAPH) {
      tail.spans.push(span(' '), ...backrefs);
      tail.text += ' ' + backrefs.map((part: MdSpan): string => part.text).join('');
    } else {
      children.push({ kind: MdBlockKind.PARAGRAPH, level: 0, ordered: false, marker: '', lang: '',
        closed: true, spans: backrefs, text: backrefs.map((part: MdSpan): string => part.text).join('') });
    }
    items.push({ kind: MdBlockKind.LIST_ITEM, level: 0, ordered: true, marker: item.number + '.', lang: '',
      closed: true, spans: [], text: children.map((part: MdBlock): string => part.text).join('\n'), children: children });
  }
  return { kind: MdBlockKind.FOOTNOTES, level: 0, ordered: false, marker: '', lang: '',
    closed: true, spans: [], text: items.map((item: MdBlock): string => item.text).join('\n'), children: items };
}

function plainInlineOf(spans: MdSpan[]): string {
  let line: string = '';
  for (const span of spans) {
    if (span.footnote !== undefined) { continue; }
    line += span.math === undefined ? span.text : '$' + span.math.trim() + '$';
  }
  return line;
}

/**
 * 无障碍/降级用的纯文本（去掉标记，只留内容）。
 *
 * 【为什么需要】`Text` 里有 `Span` 时读数会把标记也算进去；另外"复制该消息"要的是原文，
 * 而"读出来"要的是可听懂的句子——两者不该共用一份字符串。
 */
export function plainTextOf(blocks: MdBlock[]): string {
  const parts: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b: MdBlock = blocks[i];
    if (b.kind === MdBlockKind.RULE || b.kind === MdBlockKind.FOOTNOTES) {
      continue;
    }
    if (b.kind === MdBlockKind.CODE) {
      parts.push(b.text);
      continue;
    }
    if (b.kind === MdBlockKind.MATH && b.math !== undefined) {
      parts.push('$$' + b.math.trim() + '$$');
      continue;
    }
    const table = b.table;
    if (b.kind === MdBlockKind.TABLE && table !== undefined) {
      parts.push(table.header.map((cell: MdTableCell): string => plainInlineOf(cell.spans)).join('\t'));
      for (const row of table.rows) {
        parts.push(row.map((cell: MdTableCell): string => plainInlineOf(cell.spans)).join('\t'));
      }
      continue;
    }
    if (b.children !== undefined) {
      parts.push(plainTextOf(b.children));
      continue;
    }
    parts.push(plainInlineOf(b.spans));
  }
  return parts.join('\n');
}
