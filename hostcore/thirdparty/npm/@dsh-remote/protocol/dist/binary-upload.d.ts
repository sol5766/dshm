import type { RemoteMessage } from './index.js';
export declare const BINARY_UPLOAD_CAPABILITY: "workspace.upload.binary.v1";
export declare const BINARY_UPLOAD_CHUNK_BYTES: number;
/** Dedicated RPC framing below Noise. Only the negotiated upload method may carry raw bytes. */
export declare function encodeBinaryUpload(message: RemoteMessage): Uint8Array | undefined;
export declare function decodeBinaryUpload(data: Uint8Array | string): unknown | undefined;
//# sourceMappingURL=binary-upload.d.ts.map