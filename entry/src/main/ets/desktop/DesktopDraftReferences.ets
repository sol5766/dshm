import { desktopMessageQuotes, desktopQuoteLabel, desktopQuoteWire } from './DesktopMessageQuotes';

export interface DesktopDraftReference {
  start: number;
  end: number;
  kind: string;
  label: string;
}

export interface DesktopComposerDraft {
  text: string;
  references: DesktopDraftReference[];
  recalledSequence?: number;
}

export const EMPTY_DESKTOP_DRAFT: DesktopComposerDraft = { text: '', references: [] };

export function desktopDraftLeadingCommand(reference: DesktopDraftReference, text: string): boolean {
  const token = text.slice(reference.start, reference.end);
  return reference.start === 0 && reference.end <= text.length && token === reference.label &&
    token.length > 1 && token.startsWith('/') && !new RegExp('\\s').test(token);
}

export function desktopNormalizeDraftCommand(draft: DesktopComposerDraft): DesktopComposerDraft {
  const valid = (reference: DesktopDraftReference): boolean => reference.kind !== 'command' ||
    desktopDraftLeadingCommand(reference, draft.text);
  if (draft.references.every(valid)) { return draft; }
  return { text: draft.text, references: draft.references.filter(valid), recalledSequence: draft.recalledSequence };
}

export function desktopDraftCommandDeletion(draft: DesktopComposerDraft, start: number, end: number,
  caret: number): boolean | undefined {
  if (start !== 0 || end !== 1 || (caret !== 0 && caret !== 1)) { return undefined; }
  const chip = draft.references[0];
  return chip?.kind === 'command' && chip.start === 0 ? caret === 1 : undefined;
}

export function sameDesktopDraft(left: DesktopComposerDraft, right: DesktopComposerDraft): boolean {
  return left.text === right.text && left.references.length === right.references.length &&
    left.references.every((reference: DesktopDraftReference, index: number): boolean => {
      const other = right.references[index];
      return reference.start === other.start && reference.end === other.end &&
        reference.kind === other.kind && reference.label === other.label;
    });
}

// The editor stores an inline reference as one native position. The host receives the full token.
export function desktopDraftWireOffset(draft: DesktopComposerDraft, editorOffset: number): number {
  let offset = editorOffset;
  for (const reference of draft.references) {
    if (offset <= reference.start) { break; }
    offset += reference.end - reference.start - 1;
  }
  return offset;
}

export function desktopDraftEditorOffset(draft: DesktopComposerDraft, wireOffset: number): number {
  let offset = wireOffset;
  for (const reference of draft.references) {
    if (wireOffset <= reference.start) { break; }
    offset -= Math.min(wireOffset, reference.end) - reference.start - 1;
  }
  return offset;
}

// Keep the canonical offsets while hiding token syntax from the @ and / trigger detectors.
export function desktopDraftTriggerText(draft: DesktopComposerDraft): string {
  let text = '';
  let start = 0;
  for (const reference of draft.references) {
    text += draft.text.slice(start, reference.start) + '\uFFFC'.repeat(reference.end - reference.start);
    start = reference.end;
  }
  return text + draft.text.slice(start);
}

export function replaceDesktopDraftRange(draft: DesktopComposerDraft, start: number, end: number, text: string,
  inserted?: DesktopDraftReference): DesktopComposerDraft {
  const references: DesktopDraftReference[] = [];
  const delta = text.length - (end - start);
  for (const reference of draft.references) {
    if (reference.end <= start) { references.push(reference); }
  }
  if (inserted !== undefined) { references.push(inserted); }
  for (const reference of draft.references) {
    if (reference.start >= end) {
      references.push({ start: reference.start + delta, end: reference.end + delta,
        kind: reference.kind, label: reference.label });
    }
  }
  return desktopNormalizeDraftCommand({ text: draft.text.slice(0, start) + text + draft.text.slice(end), references: references });
}

export function desktopDraftQuoteReplacement(position: number, excerpt: string): DesktopDraftReference {
  return { start: position, end: position + desktopQuoteWire(excerpt).length, kind: 'quote',
    label: desktopQuoteLabel(excerpt) };
}

export function desktopRecalledQuoteReferences(wire: string): DesktopDraftReference[] {
  return desktopMessageQuotes(wire).map((block): DesktopDraftReference => ({
    start: block.start, end: block.end, kind: 'quote', label: desktopQuoteLabel(block.text)
  }));
}

export function serializeDesktopDraftPrompt(draft: DesktopComposerDraft): string {
  const quotes = draft.references.filter((reference: DesktopDraftReference): boolean => reference.kind === 'quote');
  if (quotes.length === 0) { return draft.text; }
  const segments: string[] = [];
  let cursor = 0;
  for (const quote of quotes) {
    const plain = draft.text.slice(cursor, quote.start).trim();
    if (plain) { segments.push(plain); }
    segments.push(draft.text.slice(quote.start, quote.end));
    cursor = quote.end;
  }
  const rest = draft.text.slice(cursor).trim();
  if (rest) { segments.push(rest); }
  return segments.join('\n\n');
}
