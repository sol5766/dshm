/**
 * Poly1305 ({@link https://cr.yp.to/mac/poly1305-20050329.pdf | PDF},
 * {@link https://en.wikipedia.org/wiki/Poly1305 | wiki})
 * is a fast and parallel secret-key message-authentication code suitable for
 * a wide variety of applications. It was standardized in
 * {@link https://www.rfc-editor.org/rfc/rfc8439 | RFC 8439} and is now used in TLS 1.3.
 *
 * Polynomial MACs are not perfect for every situation:
 * they lack Random Key Robustness: the MAC can be forged, and can't be used in PAKE schemes.
 * See {@link https://keymaterial.net/2020/09/07/invisible-salamanders-in-aes-gcm-siv/ | the invisible salamanders attack writeup}.
 * To combat invisible salamanders, `hash(key)` can be included in ciphertext,
 * however, this would violate ciphertext indistinguishability:
 * an attacker would know which key was used - so `HKDF(key, i)`
 * could be used instead.
 *
 * Check out the {@link https://cr.yp.to/mac.html | original website}.
 * Uses a 6x22-bit limb representation modulo 2^132 - 20 = 4(2^130 - 5) with lazy 2-way
 * (r, r^2) accumulation so all intermediate products stay exact in IEEE-754 float64 (< 2^53).
 * @module
 */
import { type CMac, type IHash2 } from './utils.ts';
/**
 * Computes `r^2 mod (2^130 - 5)` into `st[12..17]` from `r` in `st[6..11]`.
 * @param st - 18-element Float64Array holding `[h0..h5, r0..r5, r2_0..r2_5]`.
 */
export declare function _polyInitR2(st: Float64Array): void;
/**
 * Processes an even number of full 16-byte blocks in pairs using `(r, r^2)` modulo `2^132 - 20`.
 * @param st - 18-element Poly1305 state with `r^2` initialized in `st[12..17]`.
 * @param m32 - Little-endian 32-bit word view of full input blocks.
 * @param n32 - Number of 32-bit words to process (must be a multiple of 8).
 */
export declare function _polyBlocks2Way(st: Float64Array, m32: Int32Array, n32: number): void;
/**
 * Absorbs a single 16-byte block given as four little-endian 32-bit words.
 * @param st - Poly1305 state holding `[h0..h5, r0..r5, ...]`.
 * @param w0 - Word 0 (bytes 0..3).
 * @param w1 - Word 1 (bytes 4..7).
 * @param w2 - Word 2 (bytes 8..11).
 * @param w3 - Word 3 (bytes 12..15).
 * @param hibit - High bit (`0x40000` for full 16-byte blocks, `0` for padded final short block).
 */
export declare function _polyStep1(st: Float64Array, w0: number, w1: number, w2: number, w3: number, hibit?: number): void;
/**
 * Clamps `r` per RFC 8439 §2.5.1, resets accumulator `h = 0`, and optionally precomputes `r^2`.
 * @param st - 18-element Poly1305 state buffer.
 * @param k0 - Key word 0 (bytes 0..3).
 * @param k1 - Key word 1 (bytes 4..7).
 * @param k2 - Key word 2 (bytes 8..11).
 * @param k3 - Key word 3 (bytes 12..15).
 * @param wantR2 - Whether to precompute `r^2` immediately for 2-way block loops.
 */
export declare function _polyInitKey(st: Float64Array, k0: number, k1: number, k2: number, k3: number, wantR2: boolean): void;
/**
 * Reduces `h` canonically modulo `2^130 - 5`, adds `pad`, and writes the 16-byte tag
 * at `out[off..]`.
 * @param st - Poly1305 state holding `[h0..h5, ...]`.
 * @param pad - Four unsigned 32-bit `s` words (bytes 16..31 of the one-time key).
 * @param out - Destination buffer for the 16-byte tag.
 * @param off - Byte offset in `out`.
 */
export declare function _polyFinalize(st: Float64Array, pad: Uint32Array, out: Uint8Array, off: number): void;
/**
 * Incremental Poly1305 MAC state.
 * Prefer `poly1305()` for one-shot use.
 * @param key - 32-byte Poly1305 one-time key.
 * @example
 * Feeds one chunk into an incremental Poly1305 state with a fresh one-time key.
 *
 * ```ts
 * import { Poly1305 } from '@noble/ciphers/_poly1305.js';
 * import { randomBytes } from '@noble/ciphers/utils.js';
 * const key = randomBytes(32);
 * const mac = new Poly1305(key);
 * mac.update(new Uint8Array([1, 2, 3]));
 * mac.digest();
 * ```
 */
export declare class Poly1305 implements IHash2 {
    readonly blockLen = 16;
    readonly outputLen = 16;
    private buffer;
    private st;
    private pad;
    private hasR2;
    private pos;
    protected finished: boolean;
    protected destroyed: boolean;
    constructor(key: Uint8Array);
    update(data: Uint8Array): this;
    destroy(): void;
    digestInto(out: Uint8Array): void;
    digest(): Uint8Array<ArrayBuffer>;
}
/** One-shot keyed hash helper with `.create()`. */
export type CHash = CMac<Poly1305>;
/**
 * Poly1305 MAC from RFC 8439.
 * @param msg - Message bytes to authenticate.
 * @param key - 32-byte Poly1305 one-time key.
 * @returns 16-byte authentication tag.
 * @example
 * Authenticates one message with a one-shot Poly1305 call and a fresh key.
 *
 * ```ts
 * import { poly1305 } from '@noble/ciphers/_poly1305.js';
 * import { randomBytes } from '@noble/ciphers/utils.js';
 * const key = randomBytes(32);
 * poly1305(new Uint8Array(), key);
 * ```
 */
export declare const poly1305: CHash;
