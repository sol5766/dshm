export type RemoteClientErrorCode = 'RPC_TIMEOUT' | 'RPC_ABORTED' | 'TRANSPORT_CLOSED' | 'CLIENT_CLOSED';
export declare class RemoteClientError extends Error {
    readonly code: RemoteClientErrorCode;
    constructor(code: RemoteClientErrorCode, message: string, options?: ErrorOptions);
}
//# sourceMappingURL=errors.d.ts.map