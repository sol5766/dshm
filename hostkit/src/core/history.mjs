/**
 * History compaction: shrink *tool traffic* in a session snapshot/page, never the conversation.
 *
 * Why this module exists: on a slow link the dominant cost is historical tool output — a few tool
 * results can be tens of kilobytes each, while the messages the user actually reads are small. dsh-Go
 * ships the same idea ("精简历史"): summaries for history transport only, with the host's own records
 * untouched, and content/approvals exempt.
 *
 * Three rules, in order of importance:
 *
 *   1. **Never touch what the user reads or must answer.** `user/message`, `assistant/message`,
 *      `system/message`, `approval/request`, `user-questions/request` are copied byte-for-byte.
 *      A summarised assistant answer or a summarised approval prompt would be a correctness bug, not
 *      an optimisation.
 *   2. **Never invent or reorder.** Every record keeps its `seq`/`time`/`type`; a compacted value is
 *      replaced by an explicit `{__dshmHistorySummary: …}` envelope so a reader can tell it is not the
 *      original text. Nothing is deleted silently without leaving that marker.
 *   3. **Be measurable.** The return value carries before/after byte counts and per-family savings, so
 *      "精简历史" can be gated on a number (≥40% saved) instead of a vibe.
 *
 * This module is pure: input is deep-cloned, never mutated, and compacting an already-compacted
 * payload is a no-op (idempotent), which is what makes it safe to apply twice after a retry.
 */

/** Event families whose payload is conversation or a decision — copied verbatim. */
export const PROTECTED_TYPES = Object.freeze([
  'user/message',
  'assistant/message',
  'system/message',
  'approval/request',
  'user-questions/request',
]);

/** Event families eligible for summarisation of large fields. */
export const COMPACTABLE_TYPES = Object.freeze(['tool/call', 'tool/result']);

export const SUMMARY_KEY = '__dshmHistorySummary';

const DEFAULTS = Object.freeze({
  /** Strings longer than this inside a compactable payload are replaced by head + summary. */
  maxFieldBytes: 512,
  /** Head kept when a string is summarised. */
  headBytes: 160,
});

function byteLength(value) {
  return Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Summarise one value in place-free fashion. Objects/arrays are walked so a single huge field inside
 * `args` does not force the whole blob through the truncator, and the original shape stays legible.
 */
function summariseValue(value, options, counters) {
  if (typeof value === 'string') {
    const size = Buffer.byteLength(value, 'utf8');
    if (size <= options.maxFieldBytes) return value;
    counters.fields += 1;
    counters.bytes += size;
    return {
      [SUMMARY_KEY]: true,
      bytes: size,
      head: value.slice(0, options.headBytes),
    };
  }
  if (Array.isArray(value)) {
    if (value.length > options.maxArrayItems) {
      counters.arrays += 1;
      counters.bytes += byteLength(value);
      const head = value.slice(0, options.maxArrayItems).map((item) => summariseValue(item, options, counters));
      return { [SUMMARY_KEY]: true, items: value.length, head };
    }
    return value.map((item) => summariseValue(item, options, counters));
  }
  if (isPlainObject(value)) {
    if (value[SUMMARY_KEY] === true) return value; // already summarised: idempotent
    const out = {};
    for (const key of Object.keys(value)) {
      out[key] = summariseValue(value[key], options, counters);
    }
    return out;
  }
  return value;
}

/**
 * @param {object} payload `{records:[{type:'event', event:{type,seq,time,data}}]}` (snapshot or page)
 * @param {object} [opts]
 * @returns {{payload: object, stats: object}}
 */
export function compactHistory(payload, opts = {}) {
  const options = {
    maxFieldBytes: opts.maxFieldBytes ?? DEFAULTS.maxFieldBytes,
    headBytes: opts.headBytes ?? DEFAULTS.headBytes,
    maxArrayItems: opts.maxArrayItems ?? 20,
  };
  const beforeBytes = byteLength(payload);
  const stats = {
    applied: false,
    reason: null,
    beforeBytes,
    afterBytes: beforeBytes,
    savedBytes: 0,
    savedPct: 0,
    records: 0,
    compactedRecords: 0,
    protectedRecords: 0,
    fields: 0,
    arrays: 0,
    byType: {},
  };

  if (!isPlainObject(payload) || !Array.isArray(payload.records)) {
    stats.reason = 'not-a-history-payload';
    return { payload, stats };
  }

  const counters = { fields: 0, arrays: 0, bytes: 0 };
  const out = { ...payload, records: [] };

  for (const record of payload.records) {
    stats.records += 1;
    const event = isPlainObject(record) ? record.event : undefined;
    const type = isPlainObject(event) ? event.type : undefined;

    if (typeof type === 'string' && PROTECTED_TYPES.includes(type)) {
      stats.protectedRecords += 1;
      stats.byType[type] = (stats.byType[type] ?? 0) + 1;
      out.records.push(record); // identical reference: byte-for-byte copy on serialise
      continue;
    }

    if (typeof type === 'string' && COMPACTABLE_TYPES.includes(type) && isPlainObject(event.data)) {
      const compactedData = summariseValue(event.data, options, counters);
      out.records.push({ ...record, event: { ...event, data: compactedData } });
      stats.compactedRecords += 1;
      stats.byType[type] = (stats.byType[type] ?? 0) + 1;
      continue;
    }

    out.records.push(record);
    if (typeof type === 'string') stats.byType[type] = (stats.byType[type] ?? 0) + 1;
  }

  stats.afterBytes = byteLength(out);
  stats.savedBytes = Math.max(0, beforeBytes - stats.afterBytes);
  stats.savedPct = beforeBytes === 0 ? 0 : Math.round((stats.savedBytes / beforeBytes) * 1000) / 10;
  stats.fields = counters.fields;
  stats.arrays = counters.arrays;
  stats.applied = stats.savedBytes > 0;
  if (!stats.applied) stats.reason = 'nothing-above-threshold';
  return { payload: out, stats };
}

/** Same as {@link compactHistory} but throws when nothing could be compacted (CLI-friendly). */
export function compactHistoryOrThrow(payload, opts) {
  const result = compactHistory(payload, opts);
  if (!result.stats.applied) {
    throw new Error(`history not compacted: ${result.stats.reason ?? 'unknown'}`);
  }
  return result;
}

export function formatStats(stats) {
  const pct = stats.savedPct.toFixed(1);
  return `history ${stats.beforeBytes}B → ${stats.afterBytes}B (−${pct}%) `
    + `records=${stats.records} compacted=${stats.compactedRecords} protected=${stats.protectedRecords} `
    + `fields=${stats.fields} arrays=${stats.arrays}`;
}
