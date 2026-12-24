/**
 * 提示历史回退的边界回归。
 * 分组与定向的完整一致性已由 72762 例外部基线对比覆盖，这里只钉住易回归的边界。
 */

import { describe, expect, it } from '@ohos/hypium';
import { desktopPromptHistoryStep } from '../../../main/ets/desktop/DesktopPromptHistory';
import type { DesktopPromptHistoryStep } from '../../../main/ets/desktop/DesktopPromptHistory';
import type { DesktopTranscriptItem } from '../../../main/ets/desktop/DesktopConversation';

function row(sequence: number, text: string, humanPrompt: boolean = true): DesktopTranscriptItem {
  return { id: 'r' + sequence, sequence: sequence, userCopyText: text, humanPrompt: humanPrompt };
}

/** text 为 undefined 表示期望无结果；'' 表示空文本且无序号。 */
function expectStep(transcript: DesktopTranscriptItem[], sequence: number | undefined,
  older: boolean, text: string | undefined, at: number | undefined): void {
  const step: DesktopPromptHistoryStep | undefined = desktopPromptHistoryStep(transcript, sequence, older);
  if (text === undefined) {
    expect(step === undefined).assertTrue();
    return;
  }
  expect(step === undefined).assertFalse();
  if (step === undefined) { return; }
  expect(step.text).assertEqual(text);
  expect(step.sequence === at).assertTrue();
}

export default function desktopPromptHistoryTest() {
  describe('DesktopPromptHistory', () => {
    it('merges a duplicate run across an ignored row', 0, () => {
      const t: DesktopTranscriptItem[] = [row(0, 'older'), row(1, 'older', false), row(2, 'older'), row(3, 'note', false), row(4, 'newer')];
      expectStep(t, 1, false, 'newer', 4);
      expectStep(t, 1, true, undefined, undefined);
      expectStep(t, 4, true, 'older', 2);
    });
    it('treats a sequence gap between runs as no match', 0, () => {
      const t: DesktopTranscriptItem[] = [row(0, 'A'), row(1, 'A'), row(2, 'no', false), row(3, 'no', false), row(4, 'B')];
      expectStep(t, 2, true, undefined, undefined);
      expectStep(t, 3, false, undefined, undefined);
      expectStep(t, 1, false, 'B', 4);
    });
    it('keeps significant whitespace verbatim', 0, () => {
      const t: DesktopTranscriptItem[] = [row(0, '  spaced\ttext  '), row(1, 'B')];
      expectStep(t, 1, true, '  spaced\ttext  ', 0);
      expectStep(t, 0, false, 'B', 1);
    });
    it('has nothing before the first prompt', 0, () => {
      const empty: DesktopTranscriptItem[] = [];
      expectStep(empty, undefined, true, undefined, undefined);
      expectStep(empty, undefined, false, undefined, undefined);
      const only: DesktopTranscriptItem[] = [row(0, 'A')];
      expectStep(only, undefined, false, undefined, undefined);
      expectStep(only, undefined, true, 'A', 0);
    });
    it('returns empty text when moving newer from the latest run', 0, () => {
      const t: DesktopTranscriptItem[] = [row(0, 'A'), row(1, 'B')];
      expectStep(t, 1, false, '', undefined);
      expectStep(t, 0, true, undefined, undefined);
    });
  });
}
