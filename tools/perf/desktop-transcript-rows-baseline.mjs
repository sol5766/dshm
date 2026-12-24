/**
 * Frozen pre-change algorithm for desktopTranscriptRows().
 *
 * This is the baseline half of the long-session perf A/B. It is intentionally a
 * literal copy of the previous production shape: every item is re-keyed by id
 * into `rowTurns: Map<string, TurnPresentation>`, then looked up twice. Keep it
 * frozen; the check gate compares its output against live production code, so
 * any semantic drift fails loudly.
 */
import { Speaker, ToolState, TrajectoryKind } from '../lib/ets-runtime.mjs';

function itemTurn(item) {
  return item.turn ?? item.process?.turn ?? item.replyTail?.turn ?? item.artifacts?.turn;
}

function assistant(item) {
  return item.message?.speaker === Speaker.ASSISTANT && item.message?.kind !== TrajectoryKind.ERROR;
}

function userInput(item) {
  return item.message?.speaker === Speaker.USER || item.questionReply !== undefined;
}

function reply(item) {
  return assistant(item) && (item.assistantBlocks?.some((block) => block.kind === 'images' || block.kind === 'other' ||
    (block.kind === 'text' && block.text.trim().length > 0)) ?? ((item.message?.body.trim().length ?? 0) > 0));
}

function hasReasoning(item) {
  return assistant(item) && (item.assistantBlocks?.some((block) => block.kind === 'reasoning' &&
    block.text.trim().length > 0) ?? ((item.message?.reasoning.length ?? 0) > 0 || item.message?.kind === TrajectoryKind.REASONING));
}

function keepVisible(item) {
  return (item.attachments?.length ?? 0) > 0 || item.plan !== undefined || item.artifacts !== undefined ||
    item.cordis !== undefined || item.command !== undefined || item.workflow !== undefined || item.replyTail !== undefined ||
    item.message?.kind === TrajectoryKind.ERROR || (item.notice !== undefined && item.notice.kind !== 'retry');
}

function needsOpen(step) {
  return step.interrupted || step.error.length > 0 || step.item.toolState === ToolState.PENDING ||
    step.item.toolState === ToolState.RUNNING || step.item.toolState === ToolState.FAILED ||
    step.item.toolState === ToolState.REJECTED || step.item.toolName === 'ask_user_question';
}

function hidesItem(item, turn, policy) {
  if (keepVisible(item)) return false;
  if (item.contextMessage?.kind === 'context') {
    return turn.lastReply === undefined ? item.sequence >= turn.firstProcessSequence : item.sequence < turn.lastReply.sequence;
  }
  if (item.process !== undefined || item.notice?.kind === 'retry') {
    return item.sequence < (turn.lastReply?.sequence ?? Infinity);
  }
  if (!assistant(item) || item === turn.lastReply) return false;
  if (!reply(item)) return hasReasoning(item);
  return policy.foldedReplies === 'final' && item.sequence < (turn.lastReply?.sequence ?? Infinity);
}

function statusOf(reason) {
  if (reason === 'aborted' || reason === 'interrupted') return 'stopped';
  return reason === 'error' ? 'failed' : 'completed';
}

export function desktopTranscriptRowsBaseline(items, turns, policy, overrides, pendingTranscriptInput = false) {
  const summaries = new Map();
  const rowTurns = new Map();
  const started = turns.filter((row) => row.startSequence >= 0).sort((a, b) => a.startSequence - b.startSequence);
  let current = -1;
  let lastInputSequence = -1;
  let lastInputTurn = undefined;
  let latestClosedTurn = -1;
  for (const row of turns) {
    if (row.endSequence >= 0) latestClosedTurn = Math.max(latestClosedTurn, row.turn);
    const summary = {
      boundary: row, lastInputSequence: -1, firstProcessSequence: Infinity,
      protected: false, hasHiddenContent: false, grouped: false
    };
    for (const sequence of row.inputSequences) {
      summary.lastInputSequence = Math.max(summary.lastInputSequence, sequence);
      if (sequence > lastInputSequence) {
        lastInputSequence = sequence;
        lastInputTurn = row.turn;
      }
    }
    summaries.set(row.turn, summary);
  }

  for (const item of items) {
    while (current + 1 < started.length && started[current + 1].startSequence <= item.sequence) current++;
    const range = current < 0 ? undefined : started[current];
    const inRange = range !== undefined && (range.endSequence < 0 || item.sequence <= range.endSequence);
    const turn = itemTurn(item) ?? (inRange ? range?.turn : undefined);
    const summary = turn === undefined ? undefined : summaries.get(turn);
    if (userInput(item) && item.sequence > lastInputSequence) {
      lastInputSequence = item.sequence;
      lastInputTurn = turn;
    }
    if (summary === undefined) continue;
    rowTurns.set(item.id, summary);
    if (userInput(item)) summary.lastInputSequence = Math.max(summary.lastInputSequence, item.sequence);
    if (assistant(item) || item.process !== undefined || item.notice?.kind === 'retry' ||
        item.message?.kind === TrajectoryKind.ERROR) {
      summary.firstAnchor = summary.firstAnchor ?? item;
      summary.firstProcessSequence = Math.min(summary.firstProcessSequence, item.sequence);
    }
    const step = summary.boundary;
    if ((step.latestStep < 0 || item.sequence === step.answerSequence) && reply(item)) summary.lastReply = item;
    if (!summary.protected && (item.message?.kind === TrajectoryKind.ERROR ||
        item.process?.steps.some((stepItem) => needsOpen(stepItem)) === true)) summary.protected = true;
  }

  if (policy.foldCompletedTurns) {
    for (const item of items) {
      const summary = rowTurns.get(item.id);
      if (summary !== undefined && !summary.hasHiddenContent && !summary.protected &&
          summary.boundary.endSequence >= 0 && (hasReasoning(item) || hidesItem(item, summary, policy))) {
        summary.hasHiddenContent = true;
      }
    }
  }

  const deferCollapse = policy.collapseTiming === 'next-input' && !pendingTranscriptInput;
  summaries.forEach((summary, turn) => {
    const row = summary.boundary;
    const closed = row.endSequence >= 0;
    const waitForInput = closed && deferCollapse && (lastInputTurn === turn ||
      (lastInputTurn === undefined && turn === latestClosedTurn && lastInputSequence < row.endSequence));
    summary.grouped = policy.stepGrouping === 'collapsed' ||
      (policy.stepGrouping === 'history' && closed && !waitForInput);
    if (!closed || summary.firstAnchor === undefined) return;
    const status = statusOf(row.endReason);
    const hasInterleavedInput = summary.lastInputSequence > summary.firstProcessSequence &&
      summary.lastInputSequence < row.endSequence;
    const canToggle = policy.foldCompletedTurns && status === 'completed' && summary.hasHiddenContent &&
      !summary.protected && !hasInterleavedInput;
    const elapsedMs = row.startTime >= 0 && row.endTime >= row.startTime && status === 'completed' ?
      Math.max(1000, row.endTime - row.startTime) : 0;
    summary.disclosure = {
      turn: turn, anchorSequence: summary.firstAnchor.sequence, status: status, elapsedMs: elapsedMs,
      open: !canToggle || (overrides.get(turn) ?? waitForInput), canToggle: canToggle
    };
  });

  const rows = [];
  for (const item of items) {
    const summary = rowTurns.get(item.id);
    const turn = summary?.boundary.turn;
    const disclosure = summary?.disclosure;
    if (disclosure !== undefined && summary?.firstAnchor === item) {
      rows.push({ key: `process-disclosure:${disclosure.turn}`, process: disclosure, turn: turn,
        showReasoning: false, previewReasoning: false, groupProcess: false, liveProcessDetail: false });
    }
    const folded = disclosure?.open === false;
    if (folded && summary !== undefined && hidesItem(item, summary, policy)) continue;
    const closed = (summary?.boundary.endSequence ?? -1) >= 0;
    rows.push({ key: item.id, item: item, turn: turn, showReasoning: !folded,
      previewReasoning: !closed || policy.settledReasoningPreview,
      groupProcess: summary?.grouped ?? policy.stepGrouping === 'collapsed',
      liveProcessDetail: !closed && policy.liveProcessDetail });
  }
  return rows;
}
