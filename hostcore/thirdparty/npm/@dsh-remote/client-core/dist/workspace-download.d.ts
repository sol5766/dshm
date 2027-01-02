import type { RemoteClientCore } from './index.js';
type Request = {
    sessionId: string;
    path: string;
    signal?: AbortSignal;
    maxBytes: number;
    expectedBytes?: number;
};
type Office = 'officeKit' | 'officeToPdf';
type Write = (bytes: Uint8Array, offset: number, total: number) => void | Promise<void>;
/** One encrypted peer connection. Never replay an open or switch to another carrier on failure. */
export declare class WorkspaceDownloads {
    private readonly client;
    readonly binary: boolean;
    readonly office: boolean;
    private readonly windowed;
    private readonly member;
    private readonly maxUploadBytes?;
    private readonly chunkBytes?;
    constructor(client: Pick<RemoteClientCore, 'rpc' | 'getStats'>, capabilities: readonly string[]);
    maxBytes(): number;
    render(request: Request, office: Office, timeoutMs: number): Promise<{
        bytes: number;
        data: Uint8Array<ArrayBufferLike>;
        offset: number;
        eof: boolean;
        absolutePath: string;
        version: string;
        generation: string;
        missingFonts: string[];
    }>;
    stream(request: Request, write: Write, render?: {
        office: Office;
        timeoutMs: number;
    }): Promise<{
        absolutePath: string;
        version: string;
        generation: string;
        missingFonts: string[];
    } | undefined>;
}
export {};
//# sourceMappingURL=workspace-download.d.ts.map