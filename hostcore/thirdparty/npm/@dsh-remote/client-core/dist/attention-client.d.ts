import { type AttentionAckUnreadResult, type AttentionDigest, type AttentionFollowEvent, type AttentionItem, type AttentionListResult, type AttentionTarget } from '@dsh-remote/protocol';
import type { RemoteClientCore } from './index.js';
export interface AttentionRpcCallOptions {
    signal?: AbortSignal;
    timeoutMs?: number;
}
export interface AttentionRpcTransport {
    call(method: string, params?: unknown, options?: AttentionRpcCallOptions): Promise<unknown>;
    onEvent(event: string, listener: (payload: unknown) => void): () => void;
}
export interface AttentionInboxState {
    revision: number;
    digest: AttentionDigest | null;
    items: AttentionItem[];
}
export interface AttentionFollowHandlers {
    onEvent: (event: AttentionFollowEvent) => void;
    onError?: (err: unknown) => void;
}
export interface AttentionFollowSubscription {
    initial: AttentionListResult;
    stop: () => Promise<void>;
}
export declare function createEmptyAttentionInboxState(): AttentionInboxState;
/**
 * Adapts a {@link RemoteClientCore} instance to the minimal {@link AttentionRpcTransport}
 * interface expected by {@link RemoteAttentionClient}.
 */
export declare function createAttentionRpcTransport(core: Pick<RemoteClientCore, 'rpc' | 'onEvent'>): AttentionRpcTransport;
/**
 * Pure reducer applying validated `attention.follow.event` payloads to local
 * Attention Inbox state while enforcing monotonic revisions, deterministic
 * priority ordering (`compareAttentionItems`), and `MAX_ATTENTION_ITEMS` capping.
 */
export declare function applyAttentionFollowEvent(current: AttentionInboxState, event: AttentionFollowEvent): AttentionInboxState;
/** Typed encrypted-tunnel client for `attention.inbox.v1` RPCs and follow streams. */
export declare class RemoteAttentionClient {
    private readonly transport;
    constructor(transport: AttentionRpcTransport);
    list(options?: AttentionRpcCallOptions): Promise<AttentionListResult>;
    follow(handlers: AttentionFollowHandlers, options?: AttentionRpcCallOptions): Promise<AttentionFollowSubscription>;
    resolveToken(token: string, options?: AttentionRpcCallOptions): Promise<AttentionTarget>;
    ackUnread(itemIds: readonly string[], options?: AttentionRpcCallOptions): Promise<AttentionAckUnreadResult>;
}
export declare function createRemoteAttentionClient(transport: AttentionRpcTransport): RemoteAttentionClient;
//# sourceMappingURL=attention-client.d.ts.map