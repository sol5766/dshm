export interface NodeAeadCipher {
    setAAD(buffer: Uint8Array): unknown;
    update(data: Uint8Array): Uint8Array;
    final(): Uint8Array;
    getAuthTag(): Uint8Array;
}
export interface NodeAeadDecipher {
    setAAD(buffer: Uint8Array): unknown;
    setAuthTag(tag: Uint8Array): unknown;
    update(data: Uint8Array): Uint8Array;
    final(): Uint8Array;
}
export interface NodeCryptoLike {
    createCipheriv(algorithm: 'chacha20-poly1305', key: Uint8Array, iv: Uint8Array, options: {
        authTagLength: 16;
    }): NodeAeadCipher;
    createDecipheriv(algorithm: 'chacha20-poly1305', key: Uint8Array, iv: Uint8Array, options: {
        authTagLength: 16;
    }): NodeAeadDecipher;
}
export type NodeChaChaEncryptor = (key: Uint8Array, nonce: bigint, ad: Uint8Array, plaintext: Uint8Array) => Uint8Array;
export type NodeChaChaDecryptor = (key: Uint8Array, nonce: bigint, ad: Uint8Array, ciphertext: Uint8Array) => Uint8Array;
export interface NodeChaChaCiphers {
    encrypt: NodeChaChaEncryptor;
    decrypt: NodeChaChaDecryptor;
}
/**
 * Cross-provider test vector matching NATIVE_CHACHA_VECTOR (unpadded base64url),
 * exercising a >2^53 Noise nonce: (1n << 53n) + 1n.
 */
export declare const NODE_CHACHA_VECTOR: {
    readonly key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    readonly nonce: "AAAAAAEAAAAAACAA";
    readonly nonceValue: bigint;
    readonly ad: "RFNIIG5hdGl2ZSBDaGFDaGFQb2x5IHNlbGYtdGVzdA";
    readonly plaintext: "TmF0aXZlIHByb3ZpZGVyIGJ5dGUgY29tcGF0aWJpbGl0eQ";
    readonly expected: "VhiMtTUfroGQG-Xjv1dXbT0r9RNYHK2HC1P9_4bNGrV7C9P_qCcrRRc-6l8wAQCKF3M";
};
export declare function encodeNoiseNonce(nonce: bigint): Uint8Array;
export declare function createNodeChaChaCiphers(loader?: () => unknown): NodeChaChaCiphers | undefined;
export declare function defaultNodeChaChaEncryptor(): NodeChaChaEncryptor | undefined;
export declare function defaultNodeChaChaDecryptor(): NodeChaChaDecryptor | undefined;
//# sourceMappingURL=node-chacha-poly.d.ts.map