/** Codex V2 uses logical task paths, independent of thread forks and workspace paths. */
export declare function codexTaskName(path: unknown): string | undefined;
export declare function codexThreadSubagent(thread: Record<string, unknown> | undefined): {
    agentPath: string;
    taskName: string;
    parentThreadId: string | undefined;
} | undefined;
export interface CodexSubagentActivity {
    agentThreadId: string;
    agentPath: string;
    kind: 'started' | 'interacted' | 'interrupted' | 'completed';
}
/** Both live items and the Host's codex.subagent tool arguments use these three fields. */
export declare function codexSubagentActivity(value: unknown): CodexSubagentActivity | undefined;
//# sourceMappingURL=codex-subagent.d.ts.map