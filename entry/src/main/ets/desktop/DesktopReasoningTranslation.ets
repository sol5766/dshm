import { RpcCancellation } from 'connection';

interface ReasoningFragment {
  text: string;
  suffix: string;
  complete: boolean;
}

export interface DesktopReasoningTranslationView {
  text: string;
  pending: boolean;
  failed: boolean;
}

function fragments(text: string, running: boolean, maxChars: number): ReasoningFragment[] {
  const rows: ReasoningFragment[] = [];
  const separator = /\r?\n(?:[\t ]*\r?\n)+/g;
  let start = 0;
  while (true) {
    const match = separator.exec(text);
    let part = text.slice(start, match?.index ?? text.length);
    while (part.length > maxChars) {
      let cut = maxChars;
      if (/[\uD800-\uDBFF]/.test(part.charAt(cut - 1))) { cut--; }
      const whitespace = part.slice(0, cut).search(/\s+\S*$/);
      if (whitespace > 0) { cut = whitespace; }
      const suffix = part.slice(cut).match(/^\s+/)?.[0] ?? '';
      rows.push({ text: part.slice(0, cut), suffix: suffix, complete: true });
      part = part.slice(cut + suffix.length);
    }
    rows.push({ text: part, suffix: match?.[0] ?? '', complete: match !== null || !running });
    if (match === null) { return rows; }
    start = match.index + match[0].length;
  }
}

/** Only the expanded disclosure owns these requests, including its incomplete streaming tail. */
export class DesktopReasoningTranslation {
  private readonly cancellation = new RpcCancellation();
  private readonly translated = new Map<string, string>();
  private rows: ReasoningFragment[] = [];
  private pending: boolean = false;
  private failed: boolean = false;
  private readonly maxChars: number;
  private readonly translate: (text: string, cancellation: RpcCancellation) => Promise<string | undefined>;
  private readonly publish: (view: DesktopReasoningTranslationView) => void;

  constructor(maxChars: number, translate: (text: string, cancellation: RpcCancellation) => Promise<string | undefined>,
    publish: (view: DesktopReasoningTranslationView) => void) {
    this.maxChars = maxChars;
    this.translate = translate;
    this.publish = publish;
  }

  update(text: string, running: boolean): void {
    this.rows = fragments(text, running, this.maxChars);
    this.emit();
    this.run();
  }

  retry(): void {
    this.failed = false;
    this.run();
  }

  stop(): void { this.cancellation.cancel(); }

  private next(): ReasoningFragment | undefined {
    return this.rows.find((row: ReasoningFragment): boolean =>
      row.complete && row.text.trim() !== '' && !this.translated.has(row.text));
  }

  private emit(): void {
    if (this.cancellation.cancelled) { return; }
    const text = this.rows.map((row: ReasoningFragment): string =>
      (row.complete ? (this.translated.get(row.text) ?? row.text) : row.text) + row.suffix).join('');
    this.publish({ text: text, pending: this.pending, failed: this.failed });
  }

  private async run(): Promise<void> {
    if (this.pending || this.failed || this.cancellation.cancelled) { return; }
    let next = this.next();
    if (next === undefined) { this.emit(); return; }
    this.pending = true;
    this.emit();
    try {
      while (next !== undefined && !this.cancellation.cancelled) {
        const translated = await this.translate(next.text, this.cancellation);
        if (this.cancellation.cancelled) { return; }
        if (translated === undefined) { this.failed = true; break; }
        this.translated.set(next.text, translated);
        this.emit();
        next = this.next();
      }
    } catch (_) {
      this.failed = true;
    } finally {
      this.pending = false;
      this.emit();
    }
  }
}
