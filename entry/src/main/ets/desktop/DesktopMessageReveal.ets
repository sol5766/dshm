import { Speaker } from 'appstate';
import type { DesktopSubmissionEcho } from './DesktopSubmissionEcho';
import type { DesktopTranscriptRow, DesktopTranscriptTurn } from './DesktopTranscriptPresentation';

/**
 * Which action bars start visible, replicating the WebUI
 * `MessageIconActions.module.css` hover rules once per projection instead of
 * per List item.
 *
 * - `latestInputId` is the last authored user/steering flow row. The WebUI
 *   hides the actions of a user/steering row only while a later user/steering
 *   node exists, so the last one stays visible and every earlier one reveals on
 *   its own hover/focus.
 * - `latestReplyId` is the turn tail whose closing reply is still the last
 *   content node of the last turn (`endsWithResponse`). Every other tail is
 *   `data-actions-reveal='hover'`.
 */
export interface DesktopMessageReveal {
  latestInputId: string;
  latestReplyId: string;
}

/** Turn-process rows (`turn-process` in the WebUI) are skipped by the recency scan. */
function processRow(row: DesktopTranscriptRow): boolean {
  return row.process !== undefined || row.item?.process !== undefined;
}

export function desktopMessageReveal(rows: DesktopTranscriptRow[], transcriptEchoes: DesktopSubmissionEcho[],
  steeringEchoes: DesktopSubmissionEcho[], liveTail: boolean, latestTurn?: DesktopTranscriptTurn): DesktopMessageReveal {
  let latestInputId: string = '';
  if (steeringEchoes.length > 0) {
    latestInputId = steeringEchoes[steeringEchoes.length - 1].message.id;
  } else if (transcriptEchoes.length > 0) {
    latestInputId = transcriptEchoes[transcriptEchoes.length - 1].message.id;
  } else {
    for (let index = rows.length - 1; index >= 0; index--) {
      const message = rows[index].item?.message;
      if (message?.speaker === Speaker.USER) {
        latestInputId = message.id;
        break;
      }
    }
  }

  let latestReplyId: string = '';
  if (!liveTail && steeringEchoes.length === 0 && transcriptEchoes.length === 0 && latestTurn?.endReason !== 'max-tokens') {
    for (let index = rows.length - 1; index >= 0; index--) {
      const row = rows[index];
      if (processRow(row)) { continue; }
      const item = row.item;
      const tail = item?.replyTail;
      if (item === undefined || tail === undefined) { break; }
      const matchesTurn = latestTurn === undefined || (tail.turn === latestTurn.turn &&
        (latestTurn.answerSequence < 0 || tail.messageSeq === latestTurn.answerSequence));
      if (matchesTurn && tail.lastContentSeq === tail.messageSeq) { latestReplyId = item.id; }
      break;
    }
  }
  return { latestInputId: latestInputId, latestReplyId: latestReplyId };
}
