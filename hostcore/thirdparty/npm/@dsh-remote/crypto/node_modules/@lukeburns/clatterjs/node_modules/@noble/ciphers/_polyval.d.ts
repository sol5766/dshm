/**
 * GHash from AES-GCM and its little-endian "mirror image" Polyval from AES-SIV.
 *
 * Implemented in terms of GHash with conversion function for keys.
 * GCM GHASH from
 * {@link https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf | NIST SP800-38d},
 * SIV from
 * {@link https://www.rfc-editor.org/rfc/rfc8452 | RFC 8452}.
 *
 * GHASH   modulo: x^128 + x^7   + x^2   + x     + 1
 * POLYVAL modulo: x^128 + x^127 + x^126 + x^121 + 1
 *
 * Uses a 2-tier flat word-striped table layout (4 x Int32Array):
 * - Small inputs (<= 512B): 2-table 4-bit Shoup (512B total, fast init, 8-bit shift/reduce).
 * - Larger inputs (> 512B): Quarter-M8 (4 x 256 entries = 16KB, fits in L1D, 32-bit word-shift
 *   reduction modulo x^128 + x^7 + x^2 + x + 1 with zero reduction table lookups).
 *
 * @module
 */
import { type CMac, type IHash2 } from './utils.ts';
/**
 * Initializes the shared GHASH/POLYVAL scratch tables from four BE key words.
 * Callers MUST pair with `_ghashScratchWipe(wipeLen)` in a `finally` block.
 * @param h0 - BE key word 0.
 * @param h1 - BE key word 1.
 * @param h2 - BE key word 2.
 * @param h3 - BE key word 3.
 * @param totalLen - Expected total bytes to absorb (selects 512B vs 16KB tier).
 * @returns Number of entries per word-striped table to wipe in `_ghashScratchWipe`.
 */
export declare function _ghashScratchInit(h0: number, h1: number, h2: number, h3: number, totalLen: number): number;
/**
 * Resets the scratch accumulator `ST` to zero while keeping the initialized key tables.
 * Used by non-96-bit AES-GCM to reuse the same `H` table across `J0` and tag computation.
 */
export declare function _ghashScratchReset(): void;
/**
 * Absorbs a segment-padded byte array into the shared scratch state.
 * @param wipeLen - Tier marker returned by `_ghashScratchInit` (`32` or `1024`).
 * @param data - Input bytes to absorb.
 * @param rev - `false` for GHASH, `true` for POLYVAL (reverses each 16-byte block).
 */
export declare function _ghashScratchUpdate(wipeLen: number, data: Uint8Array, rev: boolean): void;
/**
 * Absorbs a single 16-byte block passed directly as four big-endian 32-bit words
 * (e.g., GCM / GCM-SIV length blocks) without intermediate buffer allocation.
 */
export declare function _ghashScratchWord(wipeLen: number, w0: number, w1: number, w2: number, w3: number): void;
/**
 * Reads the current scratch accumulator words (in BE order) into a 4-element Int32Array
 * or XORs with an optional BE mask and serializes 16 bytes into `out[off..]`.
 */
export declare function _ghashScratchState(): Int32Array<ArrayBuffer>;
/**
 * Serializes `(ST ^ mask)` into `out[off..off+15]`.
 * @param out - Destination buffer.
 * @param off - Byte offset in `out`.
 * @param m0 - BE tag-mask word 0 (`0` for raw GHASH/POLYVAL).
 * @param m1 - BE tag-mask word 1.
 * @param m2 - BE tag-mask word 2.
 * @param m3 - BE tag-mask word 3.
 * @param rev - `true` to byte-reverse the 16-byte output (POLYVAL).
 */
export declare function _ghashScratchDigest(out: Uint8Array, off: number, m0: number, m1: number, m2: number, m3: number, rev: boolean): void;
/**
 * Wipes the shared scratch accumulator, padding buffer, and initialized table prefix.
 * @param wipeLen - Number of entries returned by `_ghashScratchInit`.
 */
export declare function _ghashScratchWipe(wipeLen: number): void;
/**
 * `mulX_GHASH(ByteReverse(H))` from RFC 8452 Appendix A.
 * @param k mutated in place
 */
export declare function _toGHASHKey(k: Uint8Array): Uint8Array<ArrayBuffer>;
/**
 * Incremental GHASH state for AES-GCM.
 * @param key - 16-byte GHASH key.
 * @param expectedLength - Expected message length for table sizing.
 * Chunking is segment-based, not hash-streaming: every `update()` call is zero-padded
 * to the next 16-byte boundary before it is absorbed. This matches the internal AES/GCM
 * use where AAD, payload, and length block are separate padded segments.
 * @example
 * Feeds one ciphertext block into an incremental GHASH state with a fresh hash key.
 *
 * ```ts
 * import { GHASH } from '@noble/ciphers/_polyval.js';
 * import { randomBytes } from '@noble/ciphers/utils.js';
 * const key = randomBytes(16);
 * const mac = new GHASH(key);
 * mac.update(new Uint8Array(16));
 * mac.digest();
 * ```
 */
export declare class GHASH implements IHash2 {
    readonly blockLen: number;
    readonly outputLen: number;
    protected s0: number;
    protected s1: number;
    protected s2: number;
    protected s3: number;
    protected finished: boolean;
    protected destroyed: boolean;
    protected rev: boolean;
    private h0;
    private h1;
    private h2;
    private h3;
    private w0;
    private w1;
    private w2;
    private w3;
    private big;
    private seen;
    constructor(key: Uint8Array, expectedLength?: number);
    private _promote;
    protected _updateBlock(s0: number, s1: number, s2: number, s3: number): void;
    update(data: Uint8Array): this;
    destroy(): void;
    digestInto(out: Uint8Array): void;
    digest(): Uint8Array<ArrayBuffer>;
}
/**
 * Incremental POLYVAL state for AES-SIV.
 * @param key - 16-byte POLYVAL key.
 * @param expectedLength - Expected message length for table sizing.
 * Inherits GHASH's segment-padded `update()` behavior: each call is padded
 * independently to a 16-byte boundary before absorption.
 * @example
 * Feeds one block into an incremental POLYVAL state with a fresh hash key.
 *
 * ```ts
 * import { Polyval } from '@noble/ciphers/_polyval.js';
 * import { randomBytes } from '@noble/ciphers/utils.js';
 * const key = randomBytes(16);
 * const mac = new Polyval(key);
 * mac.update(new Uint8Array(16));
 * mac.digest();
 * ```
 */
export declare class Polyval extends GHASH {
    constructor(key: Uint8Array, expectedLength?: number);
    digestInto(out: Uint8Array): void;
}
/**
 * GHash MAC for AES-GCM.
 * @param msg - Message bytes to authenticate.
 * @param key - 16-byte GHASH key.
 * @returns 16-byte authentication tag.
 * @example
 * Authenticates a short message with GHASH and a fresh hash key.
 *
 * ```ts
 * import { ghash } from '@noble/ciphers/_polyval.js';
 * import { randomBytes } from '@noble/ciphers/utils.js';
 * const key = randomBytes(16);
 * ghash(new Uint8Array(), key);
 * ```
 */
export declare const ghash: CMac<GHASH, [expectedLength?: number]>;
/**
 * POLYVAL MAC for AES-SIV.
 * @param msg - Message bytes to authenticate.
 * @param key - 16-byte POLYVAL key.
 * @returns 16-byte authentication tag.
 * @example
 * Authenticates a short message with POLYVAL and a fresh hash key.
 *
 * ```ts
 * import { polyval } from '@noble/ciphers/_polyval.js';
 * import { randomBytes } from '@noble/ciphers/utils.js';
 * const key = randomBytes(16);
 * polyval(new Uint8Array(), key);
 * ```
 */
export declare const polyval: CMac<Polyval, [expectedLength?: number]>;
