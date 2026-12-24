import { MdBlockKind, parseMarkdown, plainTextOf } from 'appstate';
import type { MdBlock } from 'appstate';

export interface DesktopPlanReviewCopy {
  title: string;
  summary: string;
}

function compactCopy(text: string): string {
  return text.replace(new RegExp('\\s+', 'g'), ' ').trim();
}

function reviewBlockCopy(block: MdBlock): string {
  const plain = plainTextOf([block]);
  if (block.kind === MdBlockKind.CODE || block.kind === MdBlockKind.TABLE) {
    return plain.split('\n').map((line: string): string => line.trim())
      .find((line: string): boolean => line.length > 0) ?? '';
  }
  if (block.kind === MdBlockKind.HEADING && /\s+#+\s*$/.test(block.text)) {
    return compactCopy(plain.replace(/\s+#+\s*$/, ''));
  }
  return compactCopy(plain);
}

export function desktopPlanReviewCopy(markdown: string): DesktopPlanReviewCopy {
  const pending = parseMarkdown(markdown, false).reverse();
  let title = '';
  let paragraph = '';
  while (pending.length > 0 && (!title || !paragraph)) {
    const block = pending.pop();
    if (block === undefined || block.kind === MdBlockKind.RULE || block.kind === MdBlockKind.FOOTNOTES) { continue; }
    if (block.kind === MdBlockKind.QUOTE || block.kind === MdBlockKind.LIST_ITEM) {
      // Ordinary rendered list and quote blocks keep their unwrapped body in text.
      const children = block.children ?? parseMarkdown(block.text, false);
      for (let i = children.length - 1; i >= 0; i--) { pending.push(children[i]); }
      continue;
    }
    if (title && block.kind !== MdBlockKind.PARAGRAPH) { continue; }
    const text = reviewBlockCopy(block);
    if (!title) { title = text; }
    if (!paragraph && block.kind === MdBlockKind.PARAGRAPH) { paragraph = text; }
  }
  return { title: title, summary: paragraph !== title ? paragraph : '' };
}
