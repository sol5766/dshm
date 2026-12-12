import { z } from 'zod';
export declare const LAN_UPLOAD_CAPABILITY: "workspace.upload.lan.v1";
export declare const LAN_UPLOAD_MIN_BYTES: number;
export declare const LAN_UPLOAD_TICKET_MS = 10000;
export declare const LAN_UPLOAD_CONNECT_MS = 3000;
export declare const lanUploadScopeSchema: z.ZodObject<{
    sessionId: z.ZodString;
    uploadId: z.ZodString;
}, z.core.$strict>;
export declare const lanUploadRequestSchema: z.ZodObject<{
    sessionId: z.ZodString;
    uploadId: z.ZodString;
    address: z.ZodString;
}, z.core.$strict>;
export declare const lanUploadOfferSchema: z.ZodObject<{
    sessionId: z.ZodString;
    uploadId: z.ZodString;
    connectionId: z.ZodString;
    url: z.ZodString;
    expiresInMs: z.ZodNumber;
}, z.core.$strict>;
export type LanUploadOffer = z.infer<typeof lanUploadOfferSchema>;
/** Literal RFC1918 IPv4 only. IPv6 and other address families use the normal carrier. */
export declare function isLanUploadAddress(address: string): boolean;
export declare function validateLanUploadOffer(input: unknown, scope: {
    connectionId: string;
    sessionId: string;
    uploadId: string;
    address: string;
}): LanUploadOffer;
/** Domain-separated from the main carrier; binds the new Noise transcript to its owner and ticket. */
export declare function createLanUploadPrologue(offer: LanUploadOffer): Uint8Array;
//# sourceMappingURL=lan-upload.d.ts.map