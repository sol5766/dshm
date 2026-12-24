import { type EventPayload, type RemoteEventName } from '@dsh-remote/protocol';
import type { RemoteTransport } from '@dsh-remote/webrtc';
import { RemoteClientError, type RemoteClientErrorCode } from './errors.js';
export { RemoteClientError, type RemoteClientErrorCode };
/** Per-call override for endpoints that legitimately outlive the client-wide deadline. */
export interface RemoteRpcOptions {
    timeoutMs?: number;
}
export declare class RemoteClientCore {
    private readonly transport;
    private readonly timeoutMs;
    private readonly pending;
    private readonly eventHandlers;
    private unsubscribeTransport?;
    private unsubscribeClose?;
    private readonly closeHandlers;
    private closeNotified;
    private largeSecureMessages;
    private terminalCode?;
    constructor(transport: RemoteTransport, timeoutMs?: number);
    connect(): Promise<void>;
    negotiateSecureMessageLimit(signal?: AbortSignal): Promise<void>;
    rpc<TResult = unknown, TParams = unknown>(method: string, params: TParams, signal?: AbortSignal, options?: RemoteRpcOptions | number): Promise<TResult>;
    onEvent(handler: (event: EventPayload) => void): () => void;
    onClose(handler: (error?: Error) => void): () => void;
    getStats(): import("@dsh-remote/protocol").TransportStats;
    close(): Promise<void>;
    private handleTransportClose;
    private handleMessage;
    private handleResponse;
    private handleError;
    private takePending;
    private rejectPending;
    private rejectAllPending;
    private notifyClose;
}
export type { EventPayload, RemoteEventName, RemoteTransport };
export * from './remote-gateway.js';
export * from './harness-alpha-client.js';
export * from './codex-client.js';
export * from './codex-subagent.js';
export { isImageBase64, isInlineImageUrl } from './inline-image.js';
export * from './codex-usage.js';
export * from './acp-client.js';
export * from './transport-upgrader.js';
export * from './attention-client.js';
export * from './push-target-client.js';
export { WorkspaceDownloads } from './workspace-download.js';
//# sourceMappingURL=index.d.ts.map