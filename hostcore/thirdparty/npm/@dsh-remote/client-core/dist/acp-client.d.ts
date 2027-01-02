import type { AcpAvailableCommand, AcpContextUsage, AcpModelSelection, AcpSessionModels, AcpSessionModes, AcpWorkspaceToolCallEndpoint, AgentAcpStreamOpenParams, AgentAcpFrameData, AgentAcpStreamClosedData, AcpSessionArchivedData } from '@dsh-remote/protocol';
import type { RemoteClientCore } from './index.js';
export type AcpAgentBackend = 'cursor' | 'antigravity' | 'pi' | 'opencode' | 'claude' | 'hermes' | 'kimi' | 'copilot' | (string & {});
/**
 * `session/prompt` blocks until the upstream turn finishes. Keep this well above
 * the default RemoteClientCore timeout (Android uses ~35s for ApiProxy).
 */
export declare const ACP_PROMPT_RPC_TIMEOUT_MS: number;
/**
 * Replaying or loading long ACP sessions (especially OpenCode SQLite transcripts)
 * runs with up to 20s process start + 120s Host `session/load` budget; keep the
 * client RPC timeout above the combined Host budget.
 */
export declare const ACP_HISTORY_RPC_TIMEOUT_MS = 150000;
/** A session mutation can reload the session and then issue two upstream requests. */
export declare const ACP_RELOAD_MUTATION_RPC_TIMEOUT_MS = 270000;
export interface AcpRemoteSession {
    sessionId: string;
    cwd?: string;
    mode?: 'agent' | 'plan' | 'ask' | 'build';
}
export interface AcpStream {
    streamId: string;
    close(): Promise<void>;
}
/** Shared Web/Android client for the generic Agent ACP domain in Remote. */
export declare class AgentAcpClient {
    private readonly core;
    private capabilities;
    constructor(core: RemoteClientCore, capabilities?: readonly string[]);
    updateCapabilities(capabilities: readonly string[]): void;
    supportsArchive(backend: string): boolean;
    supportsSessionListPagination(): boolean;
    supportsHistoryPagination(): boolean;
    supportsMessageFork(): boolean;
    onSessionArchived(handler: (data: AcpSessionArchivedData) => void): () => void;
    archiveSession(sessionId: string, backend: string, signal?: AbortSignal): Promise<AcpSessionArchivedData>;
    call(method: string, params?: unknown, signal?: AbortSignal): Promise<unknown>;
    initialize(params?: {
        protocolVersion?: number;
        backend?: AcpAgentBackend;
        clientInfo?: {
            name?: string;
            version?: string;
        };
    }, signal?: AbortSignal): Promise<unknown>;
    respond(requestHandle: string, decision: 'allow-once' | 'reject-once' | 'cancel', result?: unknown, signal?: AbortSignal): Promise<unknown>;
    sessionModels(sessionId: string, backend: AcpAgentBackend, signal?: AbortSignal): Promise<AcpSessionModels>;
    selectModel(sessionId: string, backend: AcpAgentBackend, selection: AcpModelSelection, signal?: AbortSignal): Promise<AcpModelSelection>;
    sessionModes(sessionId: string, backend: AcpAgentBackend, signal?: AbortSignal): Promise<AcpSessionModes>;
    setMode(sessionId: string, backend: AcpAgentBackend, modeId: string, signal?: AbortSignal): Promise<{
        currentModeId?: string;
    }>;
    sessionCommands(sessionId: string, backend: AcpAgentBackend, signal?: AbortSignal): Promise<AcpAvailableCommand[]>;
    forkSession(sessionId: string, backend: AcpAgentBackend, signal?: AbortSignal, options?: {
        messageId?: string;
    }): Promise<{
        sessionId: string;
    }>;
    renameSession(sessionId: string, backend: AcpAgentBackend, title: string, signal?: AbortSignal): Promise<{
        sessionId: string;
        title: string;
    }>;
    createWorkspace(path: string, backend: AcpAgentBackend, title?: string, signal?: AbortSignal): Promise<{
        path: string;
        title?: string;
    }>;
    renameWorkspace(path: string, backend: AcpAgentBackend, title: string, signal?: AbortSignal): Promise<{
        path: string;
        title?: string;
    }>;
    deleteWorkspace(path: string, backend: AcpAgentBackend, signal?: AbortSignal): Promise<void>;
    reorderWorkspaces(backend: AcpAgentBackend, paths: string[], signal?: AbortSignal): Promise<string[]>;
    pinSession(sessionId: string, backend: AcpAgentBackend, signal?: AbortSignal): Promise<string[]>;
    unpinSession(sessionId: string, backend: AcpAgentBackend, signal?: AbortSignal): Promise<string[]>;
    selectPermission(sessionId: string, backend: AcpAgentBackend, preset: string, signal?: AbortSignal): Promise<unknown>;
    workspaceToolCall(sessionId: string, backend: AcpAgentBackend, endpoint: AcpWorkspaceToolCallEndpoint, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>;
    listWorkspaces(backend?: AcpAgentBackend, signal?: AbortSignal): Promise<Array<{
        path: string;
        title?: string;
        sessionCount?: number;
    }>>;
    listSessions(path: string, backend?: AcpAgentBackend, limit?: number, signal?: AbortSignal): Promise<Array<{
        conversationId: string;
        title: string;
        titleOverridden?: boolean;
        createdAt: number;
        updatedAt: number;
    }>>;
    loadSessionHistory(sessionId: string, backend?: AcpAgentBackend, signal?: AbortSignal): Promise<unknown[]>;
    loadSessionDetails(sessionId: string, backend?: AcpAgentBackend, signal?: AbortSignal, options?: {
        beforeSeq?: number;
        maxMessages?: number;
    }): Promise<{
        events: unknown[];
        permissionPreset?: string;
        models?: AcpSessionModels;
        modes?: AcpSessionModes;
        commands?: AcpAvailableCommand[];
        contextUsage?: AcpContextUsage;
        running?: boolean;
        hasMore?: boolean;
        oldestSeq?: number;
        compactOldestSeq?: number;
    }>;
    createSession(cwd: string, mode?: 'agent' | 'plan' | 'ask', backend?: AcpAgentBackend, signal?: AbortSignal): Promise<AcpRemoteSession>;
    prompt(sessionId: string, text: string, signal?: AbortSignal, images?: Array<{
        type: 'image';
        mimeType: string;
        data: string;
    }>, backend?: AcpAgentBackend): Promise<unknown>;
    cancel(sessionId: string, signal?: AbortSignal): Promise<unknown>;
    listDirectory(path: string, signal?: AbortSignal): Promise<unknown>;
    openStream(sessionId: string, onFrame: (frame: AgentAcpFrameData) => void, onClosed?: (closed: AgentAcpStreamClosedData) => void, signal?: AbortSignal, tool?: AgentAcpStreamOpenParams['tool']): Promise<AcpStream>;
    transferCall(method: string, params: unknown, signal?: AbortSignal): Promise<unknown>;
}
export declare function sessionScopedStreamId(sessionId: string): string;
//# sourceMappingURL=acp-client.d.ts.map