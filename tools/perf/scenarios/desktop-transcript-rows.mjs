/**
 * Perf scenario: long-session transcript row projection.
 *
 * Fixture: 400 turns / 50 tool steps per turn / ~20.8k items / one open turn in
 * ten. Zero model calls. Baseline is the frozen pre-change algorithm; candidate
 * is the live .ets module loaded through the ArkTS model loader, so the reported
 * number is the code that ships.
 *
 * Run:
 *   node tools/perf-harness.mjs --scenario tools/perf/scenarios/desktop-transcript-rows.mjs \
 *     --out dist/acceptance/desktop-transcript-rows-perf.json --enforce --max-growth 10
 */
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

import { syntheticSession, syntheticSessionStats } from '../synthetic-session.mjs';
import { desktopTranscriptRowsBaseline } from '../desktop-transcript-rows-baseline.mjs';

const productionUrl = new URL('../../../entry/src/main/ets/desktop/DesktopTranscriptPresentation.ets',
  import.meta.url);

export default {
  name: 'desktop-transcript-rows (400 turns / 20k steps)',
  rounds: 5,
  warmup: 3,
  samples: 20,
  async setup() {
    register(new URL('../../lib/ets-loader.mjs', import.meta.url));
    const model = await import(pathToFileURL(fileURLToPath(productionUrl)).href);
    const session = syntheticSession({ turns: 400, stepsPerTurn: 50 });
    const policy = model.DEFAULT_DESKTOP_TRANSCRIPT_POLICY;
    const overrides = new Map();

    const baseline = function baselineOnce() {
      return desktopTranscriptRowsBaseline(session.items, session.turns, policy, overrides, false);
    };
    const candidate = function candidateOnce() {
      return model.desktopTranscriptRows(session.items, session.turns, policy, overrides, false);
    };

    for (const mode of ['compact', 'standard', 'detailed', 'verbose']) {
      const displayPolicy = model.readDesktopTranscriptPolicy({ transcriptView: mode });
      for (const pending of [false, true]) {
        const openTurns = pending ? new Map([[1, true], [400, false]]) : overrides;
        const expected = desktopTranscriptRowsBaseline(session.items, session.turns, displayPolicy, openTurns, pending);
        const actual = model.desktopTranscriptRows(session.items, session.turns, displayPolicy, openTurns, pending);
        if (JSON.stringify(expected) !== JSON.stringify(actual)) {
          throw new Error('Row projection differs from baseline for ' + mode + ', pending=' + String(pending));
        }
      }
    }
    const candidateRows = candidate();
    const stats = syntheticSessionStats(session);
    console.log(`fixture items=${stats.items} turns=${stats.turns} steps=${stats.steps} rows=${candidateRows.length}`);
    return { baseline: baseline, candidate: candidate };
  }
};
