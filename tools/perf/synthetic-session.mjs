/**
 * Long-session fixture for transcript projection perf/regression checks.
 *
 * Builds the exact item/turn shapes consumed by desktopTranscriptRows():
 * user prompt, one tool-process item per step, assistant reply with reasoning +
 * text, occasional context snapshot and error row, plus completed and open turns.
 * No model calls and no network: everything is generated locally from a seed.
 */

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function toolStep(turn, step, seq, failed) {
  return {
    id: `${turn}:${step}`,
    sequence: seq,
    resultSequence: seq + 1,
    step: step,
    depth: 0,
    interrupted: false,
    nested: false,
    error: failed ? 'tool failed' : '',
    questionExit: undefined,
    cordis: undefined,
    timeline: undefined,
    skill: undefined,
    item: {
      toolName: failed ? 'run_command' : 'read_file',
      toolArgs: '{"path":"notes.md"}',
      toolState: failed ? 'failed' : 'success',
      toolOutput: failed ? 'exit 1' : 'file body'
    }
  };
}

export function syntheticSession(options) {
  const turns = options?.turns ?? 400;
  const stepsPerTurn = options?.stepsPerTurn ?? 50;
  const seed = options?.seed ?? 20261210;
  const random = mulberry32(seed);
  const items = [];
  const turnRows = [];
  let sequence = 0;
  let stepCount = 0;

  for (let turn = 1; turn <= turns; turn++) {
    const openTurn = turn % 10 === 0;
    const startSequence = ++sequence;
    const inputSequences = [];

    const promptSequence = ++sequence;
    inputSequences.push(promptSequence);
    items.push({
      id: `user:${turn}`,
      sequence: promptSequence,
      turn: turn,
      message: {
        id: `user:${turn}`,
        kind: 'message',
        speaker: 'user',
        body: `prompt ${turn}`,
        reasoning: '',
        internal: false
      }
    });

    let latestStep = -1;
    for (let step = 0; step < stepsPerTurn; step++) {
      const callSequence = ++sequence;
      const failed = (stepCount + turn) % 37 === 0;
      items.push({
        id: `process:${turn}:${step}`,
        sequence: callSequence,
        turn: turn,
        process: {
          turn: turn,
          steps: [toolStep(turn, step, callSequence, failed)]
        }
      });
      sequence++;
      latestStep = step;
      stepCount++;
    }

    const assistantSequence = ++sequence;
    const answerRepeat = 80 + Math.floor(random() * 40);
    const reasoningRepeat = 20 + Math.floor(random() * 20);
    const blocks = [];
    if (random() < 0.85) {
      blocks.push({ index: 0, kind: 'reasoning', text: `reasoning ${turn} `.repeat(reasoningRepeat) });
    }
    blocks.push({ index: blocks.length, kind: 'text', text: `answer ${turn} `.repeat(answerRepeat) });
    items.push({
      id: `assistant:${turn}`,
      sequence: assistantSequence,
      turn: turn,
      assistantBlocks: blocks,
      message: {
        id: `assistant:${turn}`,
        kind: 'message',
        speaker: 'assistant',
        body: `answer ${turn} `.repeat(answerRepeat),
        reasoning: `reasoning ${turn} `.repeat(reasoningRepeat),
        internal: false
      }
    });

    if (turn % 25 === 0) {
      const contextSequence = ++sequence;
      items.push({
        id: `context:${turn}`,
        sequence: contextSequence,
        turn: turn,
        contextMessage: {
          id: `ctx-${turn}`,
          sequence: contextSequence,
          time: 1000 * turn,
          turn: turn,
          sourceKind: 'runtime-context',
          kind: 'context',
          form: 'snapshot',
          producerRole: 'system',
          producerLabel: '',
          source: { sections: [] },
          content: []
        }
      });
    }

    if (turn % 97 === 0) {
      const errorSequence = ++sequence;
      items.push({
        id: `error:${turn}`,
        sequence: errorSequence,
        turn: turn,
        message: {
          id: `error:${turn}`,
          kind: 'error',
          speaker: 'assistant',
          body: `error ${turn}`,
          reasoning: '',
          internal: false
        }
      });
    }

    const endSequence = openTurn ? -1 : assistantSequence + 1;
    if (!openTurn) sequence++;
    turnRows.push({
      turn: turn,
      startSequence: startSequence,
      endSequence: endSequence,
      startTime: 1000 * turn,
      endTime: openTurn ? -1 : 1000 * turn + 500,
      endReason: openTurn ? '' : (turn % 41 === 0 ? 'aborted' : 'completed'),
      inputSequences: inputSequences,
      latestStep: latestStep,
      assistantSequence: assistantSequence,
      answerSequence: assistantSequence
    });
  }

  items.sort((left, right) => left.sequence - right.sequence);
  return { items: items, turns: turnRows, steps: stepCount };
}

export function syntheticSessionStats(session) {
  return { items: session.items.length, turns: session.turns.length, steps: session.steps };
}
