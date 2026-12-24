import { getNumber, getRecord, getString } from 'connection';

export const PAGE_CARD: string = 'create_personalized_page';
export const PLUGIN_CARD: string = 'enable_official_plugin';

export interface DesktopActionCard {
  id: string;
  action: string;
  title: string;
  brief: string;
  details?: Object;
  phase: string;
  data?: Object;
}

export class DesktopActionCardState {
  private sequence: number = -1;
  cards: Map<number, DesktopActionCard> = new Map();

  clear(): void {
    this.sequence = -1;
    this.cards = new Map();
  }

  observe(values: Object | undefined, sequence: number): boolean {
    const view = getRecord(values, 'actionCards');
    if (view === undefined || sequence <= this.sequence) { return false; }
    const proposals = getRecord(view, 'proposals');
    const decisions = getRecord(view, 'decisions');
    const cards: Map<number, DesktopActionCard> = new Map();
    if (proposals !== undefined) {
      for (const key of Object.keys(proposals)) {
        const proposal = getRecord(proposals, key);
        const turn = getNumber(proposal, 'turn');
        const id = getString(proposal, 'cardId') ?? '';
        if (turn === undefined || !id || (cards.get(turn)?.id ?? id) < id) { continue; }
        const decision = getRecord(decisions, id);
        cards.set(turn, { id: id, action: getString(proposal, 'action') ?? '',
          title: getString(proposal, 'title') ?? '', brief: getString(proposal, 'brief') ?? '',
          details: getRecord(proposal, 'details'), phase: getString(decision, 'phase') ?? '', data: getRecord(decision, 'data') });
      }
    }
    this.sequence = sequence;
    this.cards = cards;
    return true;
  }
}

/** The host owns card admission. Only strip its fenced metadata from the displayed answer. */
export function desktopHideActionCardFences(text: string): string {
  if (!/action-card/i.test(text)) { return text; }
  const visible: string[] = [];
  let closing: RegExp | undefined;
  let hidden = false;
  for (const line of text.split(/\r?\n/)) {
    if (closing !== undefined) {
      if (closing.test(line)) {
        closing = undefined;
        if (!hidden) { visible.push(line); }
        hidden = false;
      } else if (!hidden) {
        visible.push(line);
      }
      continue;
    }
    const fence = /^( {0,3})((?:[-+*]|\d{1,9}[.)]) {1,4})?(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence !== null && !(fence[3].startsWith('`') && fence[4].includes('`'))) {
      const indent = fence[2] === undefined ? 3 : fence[1].length + fence[2].length + 3;
      closing = new RegExp(`^ {0,${indent}}${fence[3].charAt(0)}{${fence[3].length},}[ \\t]*$`);
      hidden = /^action-card(?=[^\w-]|$)/i.test(fence[4].trimStart());
    }
    if (!hidden) { visible.push(line); }
  }
  return visible.join('\n');
}

/**
 * Streaming-friendly wrapper around {@link desktopHideActionCardFences}.
 *
 * A growing stream re-sends the whole partial text every tick. While the previous text contained no
 * `action-card` marker at all, appending a tail that also contains none cannot introduce a hidden fence,
 * so the prefix is not rescanned (same result as calling the pure function on the whole string).
 */
export class DesktopActionCardFenceFilter {
  private source: string = '';
  private output: string = '';
  private marked: boolean = false;
  private valid: boolean = false;
  // 含标记前缀之后的增量扫描检查点：稳定完整行已提交，只重扫最后一行与新增尾行。
  private scanOffset: number = 0;
  private scanOutput: string = '';
  private scanVisible: number = 0;
  private scanClosing: RegExp | undefined = undefined;
  private scanHidden: boolean = false;

  filter(text: string): string {
    if (this.valid && text === this.source) { return this.output; }
    if (this.valid && !this.marked && text.startsWith(this.source)) {
      const tail = text.slice(this.source.length);
      // Include the last few prefix characters so a marker split across the boundary is still found.
      const overlap = this.source.slice(Math.max(0, this.source.length - 12));
      if (!/action-card/i.test(overlap + tail)) {
        this.source = text;
        this.output = text;
        return text;
      }
    }
    if (this.valid && this.marked && text.startsWith(this.source)) {
      const grown = this.appendIncremental(text);
      this.source = text;
      this.output = grown;
      return grown;
    }
    const output = desktopHideActionCardFences(text);
    this.source = text;
    this.output = output;
    this.marked = /action-card/i.test(text);
    this.valid = true;
    if (this.marked) { this.seedIncremental(text); }
    return output;
  }

  reset(): void {
    this.source = '';
    this.output = '';
    this.marked = false;
    this.valid = false;
    this.scanOffset = 0;
    this.scanOutput = '';
    this.scanVisible = 0;
    this.scanClosing = undefined;
    this.scanHidden = false;
  }

  /** 逐行扫描但不改检查点的部分（partial 末行需要可重复重扫）。 */
  private scanLines(lines: string[], endExclusive: number, commit: boolean): string[] {
    const visible: string[] = [];
    let closing = this.scanClosing;
    let hidden = this.scanHidden;
    for (let index = 0; index < endExclusive; index++) {
      const line = lines[index];
      if (closing !== undefined) {
        if (closing.test(line)) {
          closing = undefined;
          if (!hidden) { visible.push(line); }
          hidden = false;
        } else if (!hidden) {
          visible.push(line);
        }
        continue;
      }
      const fence = /^( {0,3})((?:[-+*]|\d{1,9}[.)]) {1,4})?(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence !== null && !(fence[3].startsWith('`') && fence[4].includes('`'))) {
        const indent = fence[2] === undefined ? 3 : fence[1].length + fence[2].length + 3;
        closing = new RegExp(`^ {0,${indent}}${fence[3].charAt(0)}{${fence[3].length},}[ \\t]*$`);
        hidden = /^action-card(?=[^\w-]|$)/i.test(fence[4].trimStart());
      }
      if (!hidden) { visible.push(line); }
    }
    if (commit) { this.scanClosing = closing; this.scanHidden = hidden; }
    return visible;
  }

  private seedIncremental(text: string): void {
    this.scanClosing = undefined;
    this.scanHidden = false;
    const lines = text.split(/\r?\n/);
    const last = lines.length - 1;
    const complete = this.scanLines(lines, last, true);
    this.scanOutput = complete.join('\n');
    this.scanVisible = complete.length;
    this.scanOffset = text.length - lines[last].length;
  }

  private appendIncremental(text: string): string {
    const lines = text.slice(this.scanOffset).split(/\r?\n/);
    const last = lines.length - 1;
    if (last > 0) {
      const complete = this.scanLines(lines, last, true);
      if (complete.length > 0) {
        const joined = complete.join('\n');
        this.scanOutput = this.scanVisible === 0 ? joined : this.scanOutput + '\n' + joined;
        this.scanVisible += complete.length;
      }
      this.scanOffset = text.length - lines[last].length;
    }
    const partial = this.scanLines([lines[last]], 1, false);
    if (partial.length === 0) { return this.scanOutput; }
    if (this.scanVisible === 0) { return partial.join('\n'); }
    return this.scanOutput + '\n' + partial.join('\n');
  }
}
