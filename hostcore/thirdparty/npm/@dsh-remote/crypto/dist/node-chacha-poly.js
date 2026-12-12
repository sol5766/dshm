const CHACHA_POLY_TAG_BYTES = 16;
const MAX_NOISE_NONCE = 0xffffffffffffffffn;
/**
 * Cross-provider test vector matching NATIVE_CHACHA_VECTOR (unpadded base64url),
 * exercising a >2^53 Noise nonce: (1n << 53n) + 1n.
 */
export const NODE_CHACHA_VECTOR = {
    key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    nonce: 'AAAAAAEAAAAAACAA',
    nonceValue: (1n << 53n) + 1n,
    ad: 'RFNIIG5hdGl2ZSBDaGFDaGFQb2x5IHNlbGYtdGVzdA',
    plaintext: 'TmF0aXZlIHByb3ZpZGVyIGJ5dGUgY29tcGF0aWJpbGl0eQ',
    expected: 'VhiMtTUfroGQG-Xjv1dXbT0r9RNYHK2HC1P9_4bNGrV7C9P_qCcrRRc-6l8wAQCKF3M',
};
// Pre-decoded bytes matching NODE_CHACHA_VECTOR so this module stays a zero-import leaf
// without any circular dependency on ./index.js.
const SELF_TEST_KEY = new Uint8Array(32);
const SELF_TEST_AD = new Uint8Array([
    68, 83, 72, 32, 110, 97, 116, 105, 118, 101, 32, 67, 104, 97, 67, 104,
    97, 80, 111, 108, 121, 32, 115, 101, 108, 102, 45, 116, 101, 115, 116,
]);
const SELF_TEST_PLAINTEXT = new Uint8Array([
    78, 97, 116, 105, 118, 101, 32, 112, 114, 111, 118, 105, 100, 101, 114, 32,
    98, 121, 116, 101, 32, 99, 111, 109, 112, 97, 116, 105, 98, 105, 108, 105,
    116, 121,
]);
const SELF_TEST_EXPECTED = new Uint8Array([
    86, 24, 140, 181, 53, 31, 174, 129, 144, 27, 229, 227, 191, 87, 87, 109,
    61, 43, 245, 19, 88, 28, 173, 135, 11, 83, 253, 255, 134, 205, 26, 181,
    123, 11, 211, 255, 168, 39, 43, 69, 23, 62, 234, 95, 48, 1, 0, 138, 23, 115,
]);
function bytesEqual(left, right) {
    if (left.byteLength !== right.byteLength)
        return false;
    let diff = 0;
    for (let i = 0; i < left.byteLength; i += 1) {
        diff |= left[i] ^ right[i];
    }
    return diff === 0;
}
export function encodeNoiseNonce(nonce) {
    if (nonce < 0n || nonce > MAX_NOISE_NONCE) {
        throw new RangeError(`Noise nonce out of uint64 range: ${nonce}`);
    }
    const iv = new Uint8Array(12);
    new DataView(iv.buffer).setBigUint64(4, nonce, true);
    return iv;
}
function isNodeCryptoLike(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const candidate = value;
    return typeof candidate.createCipheriv === 'function'
        && typeof candidate.createDecipheriv === 'function';
}
function loadDefaultNodeCrypto() {
    const proc = globalThis.process;
    if (typeof proc !== 'object' || proc === null)
        return undefined;
    if (typeof proc.getBuiltinModule !== 'function')
        return undefined;
    return proc.getBuiltinModule('node:crypto');
}
function encryptWithNodeCrypto(nodeCrypto, key, nonce, ad, plaintext) {
    const iv = encodeNoiseNonce(nonce);
    const cipher = nodeCrypto.createCipheriv('chacha20-poly1305', key, iv, {
        authTagLength: CHACHA_POLY_TAG_BYTES,
    });
    if (ad.byteLength > 0) {
        cipher.setAAD(ad);
    }
    const part1 = cipher.update(plaintext);
    const part2 = cipher.final();
    const tag = cipher.getAuthTag();
    if (tag.byteLength !== CHACHA_POLY_TAG_BYTES) {
        throw new Error(`Unexpected ChaCha20-Poly1305 auth tag length: ${tag.byteLength}`);
    }
    const out = new Uint8Array(part1.byteLength + part2.byteLength + tag.byteLength);
    out.set(part1, 0);
    if (part2.byteLength > 0) {
        out.set(part2, part1.byteLength);
    }
    out.set(tag, part1.byteLength + part2.byteLength);
    return out;
}
function decryptWithNodeCrypto(nodeCrypto, key, nonce, ad, ciphertext) {
    if (ciphertext.byteLength < CHACHA_POLY_TAG_BYTES) {
        throw new RangeError(`ChaCha20-Poly1305 ciphertext too short: ${ciphertext.byteLength}`);
    }
    const iv = encodeNoiseNonce(nonce);
    const tagOffset = ciphertext.byteLength - CHACHA_POLY_TAG_BYTES;
    const body = ciphertext.subarray(0, tagOffset);
    const tag = ciphertext.subarray(tagOffset);
    const decipher = nodeCrypto.createDecipheriv('chacha20-poly1305', key, iv, {
        authTagLength: CHACHA_POLY_TAG_BYTES,
    });
    if (ad.byteLength > 0) {
        decipher.setAAD(ad);
    }
    decipher.setAuthTag(tag);
    const part1 = decipher.update(body);
    const part2 = decipher.final();
    const out = new Uint8Array(part1.byteLength + part2.byteLength);
    out.set(part1, 0);
    if (part2.byteLength > 0) {
        out.set(part2, part1.byteLength);
    }
    return out;
}
export function createNodeChaChaCiphers(loader = loadDefaultNodeCrypto) {
    let rawModule;
    try {
        rawModule = loader();
    }
    catch {
        return undefined;
    }
    if (!isNodeCryptoLike(rawModule))
        return undefined;
    const nodeCrypto = rawModule;
    const encrypt = (key, nonce, ad, plaintext) => encryptWithNodeCrypto(nodeCrypto, key, nonce, ad, plaintext);
    const decrypt = (key, nonce, ad, ciphertext) => decryptWithNodeCrypto(nodeCrypto, key, nonce, ad, ciphertext);
    // Verify encrypt output, valid decrypt output, and fail-closed AEAD tag rejection.
    try {
        const nonce = NODE_CHACHA_VECTOR.nonceValue;
        const encrypted = encrypt(SELF_TEST_KEY, nonce, SELF_TEST_AD, SELF_TEST_PLAINTEXT);
        if (!bytesEqual(encrypted, SELF_TEST_EXPECTED)) {
            return undefined;
        }
        const decrypted = decrypt(SELF_TEST_KEY, nonce, SELF_TEST_AD, SELF_TEST_EXPECTED);
        if (!bytesEqual(decrypted, SELF_TEST_PLAINTEXT)) {
            return undefined;
        }
        const tampered = Uint8Array.from(SELF_TEST_EXPECTED);
        tampered[tampered.byteLength - 1] ^= 0x01;
        let rejected = false;
        try {
            decrypt(SELF_TEST_KEY, nonce, SELF_TEST_AD, tampered);
        }
        catch {
            rejected = true;
        }
        if (!rejected) {
            return undefined;
        }
    }
    catch {
        return undefined;
    }
    return { encrypt, decrypt };
}
let initialized = false;
let cachedCiphers;
function getDefaultNodeChaChaCiphers() {
    if (!initialized) {
        initialized = true;
        cachedCiphers = createNodeChaChaCiphers();
    }
    return cachedCiphers;
}
export function defaultNodeChaChaEncryptor() {
    return getDefaultNodeChaChaCiphers()?.encrypt;
}
export function defaultNodeChaChaDecryptor() {
    return getDefaultNodeChaChaCiphers()?.decrypt;
}
//# sourceMappingURL=node-chacha-poly.js.map