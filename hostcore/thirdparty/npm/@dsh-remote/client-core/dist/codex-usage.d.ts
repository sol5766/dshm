/**
 * Shared CodeX token-usage parser for `thread/tokenUsage/updated` frames.
 * Consumed by the Host-side virtual harness (projection publishing) and by
 * mobile clients that receive the raw app-server stream directly.
 */
/** Normalized usage projections shared with the DSH Harness / ACP surfaces. */
export interface CodexUsageProjections {
    /** `{uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens}` (disjoint buckets). */
    readonly tokenUsage: Record<string, number>;
    /** `{used, size, ratio}` context-window occupancy for a status display. */
    readonly contextPressure?: {
        used: number;
        size: number;
        ratio: number;
    };
}
/**
 * Parse one `thread/tokenUsage/updated` notification into the shared
 * projection shapes. Returns undefined for malformed frames; callers ignore
 * those silently — usage is advisory display data, never a fail-closed
 * surface. The window occupancy comes from the LAST turn only: the cumulative
 * total of a long session regularly exceeds the single-request window, so
 * without a `last` breakdown the context share stays hidden rather than
 * reporting a near-full window.
 */
export declare function parseCodexTokenUsage(params: unknown): CodexUsageProjections | undefined;
//# sourceMappingURL=codex-usage.d.ts.map