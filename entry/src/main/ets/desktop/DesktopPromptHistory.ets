import type { DesktopTranscriptItem } from './DesktopConversation';

export interface DesktopPromptHistoryStep {
  text: string;
  sequence?: number;
}

export function desktopPromptHistoryStep(transcript: DesktopTranscriptItem[], sequence: number | undefined,
  older: boolean): DesktopPromptHistoryStep | undefined {
  // 没有已回放的序号时，向上（更旧）就是最近一次有效提问；向下（更新）没有可去的地方。
  if (sequence === undefined) {
    if (!older) { return undefined; }
    for (let index = transcript.length - 1; index >= 0; index--) {
      const item = transcript[index];
      const text = item.userCopyText ?? '';
      if (!item.humanPrompt || item.sequence < 0 || !text.trim()) { continue; }
      return { text: text, sequence: item.sequence };
    }
    return undefined;
  }

  const target: number = sequence;
  let groupText: string = '';
  let groupNewest: number = 0;
  let groupOldest: number = 0;
  let groupOpen: boolean = false;
  let newerText: string = '';
  let newerNewest: number = 0;
  let hasNewer: boolean = false;

  // 从最新一行向旧扫描。相同正文（中间夹着非提问行也算相同）合成一组；
  // 只保留当前组与上一组，不保留整份历史。
  for (let index = transcript.length - 1; index >= 0; index--) {
    const item = transcript[index];
    const text = item.userCopyText ?? '';
    if (!item.humanPrompt || item.sequence < 0 || !text.trim()) { continue; }

    if (!groupOpen) {
      groupText = text;
      groupNewest = item.sequence;
      groupOldest = item.sequence;
      groupOpen = true;
      continue;
    }
    if (text === groupText) {
      groupOldest = item.sequence;
      continue;
    }

    // 当前组到 index 为止；index 这一行是下一个更旧组的首行（也是该组最新序号）。
    if (target >= groupOldest && target <= groupNewest) {
      if (older) { return { text: text, sequence: item.sequence }; }
      return hasNewer ? { text: newerText, sequence: newerNewest } : { text: '' };
    }
    hasNewer = true;
    newerText = groupText;
    newerNewest = groupNewest;
    groupText = text;
    groupNewest = item.sequence;
    groupOldest = item.sequence;
  }

  if (groupOpen && target >= groupOldest && target <= groupNewest) {
    if (older) { return undefined; }
    return hasNewer ? { text: newerText, sequence: newerNewest } : { text: '' };
  }
  return undefined;
}
