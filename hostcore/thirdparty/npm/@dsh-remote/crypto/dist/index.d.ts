export interface KeyPair {
    publicKey: string;
    privateKey: string;
}
export interface EncryptedFrame {
    nonce: string;
    ciphertext: string;
}
export declare function generateKeyPair(privateKeyBytes?: Uint8Array): KeyPair;
export declare function deriveSharedKey(privateKey: string, peerPublicKey: string, salt?: string): Uint8Array;
export declare function encryptFrame(key: Uint8Array, plaintext: Uint8Array, aad?: string): EncryptedFrame;
export declare function decryptFrame(key: Uint8Array, frame: EncryptedFrame, aad?: string): Uint8Array;
export { fromBase64Url, toBase64Url } from '@dsh-remote/protocol/base64url';
export declare function identityFingerprint(publicKey: string): string;
export { NOISE_IK_PROTOCOL, NoiseIkSession, NoiseSessionError, createNoisePrologue, } from './noise.js';
export type { NoiseIkSessionOptions } from './noise.js';
//# sourceMappingURL=index.d.ts.map