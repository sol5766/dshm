import { type LiveActivityTokenRegistrationRequest, type PushTargetRegistrationRequest } from '@dsh-remote/protocol';
export type PushTargetResult = {
    ok: true;
} | {
    ok: false;
    unsupported: true;
};
export type PushTargetClientErrorCode = 'INVALID_BASE_URL' | 'INSECURE_BASE_URL' | 'INVALID_ACCESS_TOKEN' | 'INVALID_HOST_ID' | 'INVALID_PAYLOAD' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'RATE_LIMITED' | 'INVALID_REQUEST' | 'HTTP_ERROR' | 'REQUEST_ABORTED' | 'NETWORK_ERROR';
export declare class PushTargetClientError extends Error {
    readonly code: PushTargetClientErrorCode;
    readonly status?: number | undefined;
    constructor(code: PushTargetClientErrorCode, message: string, status?: number | undefined);
}
export interface PushTargetResponseLike {
    readonly ok: boolean;
    readonly status: number;
    readonly body?: {
        cancel?: () => Promise<unknown>;
    } | null;
}
export type PushTargetFetch = (input: string, init?: RequestInit) => Promise<PushTargetResponseLike>;
export interface PushTargetRequestOptions {
    signal?: AbortSignal;
}
/**
 * Registers the current authenticated client device's APNs/FCM wake token on a
 * Hosted Server advertising `push.wake.v1`.
 */
export declare function registerPushTarget(baseUrl: string, accessToken: string, payload: PushTargetRegistrationRequest, fetchImpl?: PushTargetFetch, options?: PushTargetRequestOptions): Promise<PushTargetResult>;
/**
 * Unregisters the current authenticated client device's APNs/FCM wake token on
 * a Hosted Server advertising `push.wake.v1`.
 */
export declare function unregisterPushTarget(baseUrl: string, accessToken: string, fetchImpl?: PushTargetFetch, options?: PushTargetRequestOptions): Promise<PushTargetResult>;
/**
 * Registers an iOS ActivityKit Live Activity push token for `hostId` on a
 * Hosted Server advertising `push.wake.v1`.
 */
export declare function registerLiveActivityToken(baseUrl: string, accessToken: string, hostId: string, payload: LiveActivityTokenRegistrationRequest, fetchImpl?: PushTargetFetch, options?: PushTargetRequestOptions): Promise<PushTargetResult>;
/**
 * Unregisters an iOS ActivityKit Live Activity push token for `hostId` on a
 * Hosted Server advertising `push.wake.v1`.
 */
export declare function unregisterLiveActivityToken(baseUrl: string, accessToken: string, hostId: string, fetchImpl?: PushTargetFetch, options?: PushTargetRequestOptions): Promise<PushTargetResult>;
/** Stateful convenience wrapper around the Hosted Server `push.wake.v1` REST helpers. */
export declare class PushTargetClient {
    private readonly baseUrl;
    private readonly accessToken;
    private readonly fetchImpl;
    constructor(baseUrl: string, accessToken: string | (() => string), fetchImpl?: PushTargetFetch);
    registerPushTarget(payload: PushTargetRegistrationRequest, options?: PushTargetRequestOptions): Promise<PushTargetResult>;
    unregisterPushTarget(options?: PushTargetRequestOptions): Promise<PushTargetResult>;
    registerLiveActivityToken(hostId: string, payload: LiveActivityTokenRegistrationRequest, options?: PushTargetRequestOptions): Promise<PushTargetResult>;
    unregisterLiveActivityToken(hostId: string, options?: PushTargetRequestOptions): Promise<PushTargetResult>;
    private resolveAccessToken;
}
export declare function createPushTargetClient(baseUrl: string, accessToken: string | (() => string), fetchImpl?: PushTargetFetch): PushTargetClient;
//# sourceMappingURL=push-target-client.d.ts.map