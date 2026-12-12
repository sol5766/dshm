export interface Base64DecodeOptions {
    /** Strip whitespace before decoding (used for user-pasted/bot payloads). */
    stripWhitespace?: boolean;
    /** Require canonical RFC 4648 encoding (reject spare trailing bits or non-canonical padding). */
    canonical?: boolean;
    /** Custom error factory on invalid or non-canonical input. */
    createError?: (reason: 'invalid' | 'non-canonical') => Error;
}
/**
 * Pure TypeScript RFC 4648 base64 encoder that works uniformly across
 * Hermes, JavaScriptCore, browser, and Node.js without Buffer or btoa.
 */
export declare function bytesToBase64(bytes: Uint8Array): string;
export declare function base64ToBytes(encoded: string, options?: Base64DecodeOptions): Uint8Array;
//# sourceMappingURL=base64.d.ts.map