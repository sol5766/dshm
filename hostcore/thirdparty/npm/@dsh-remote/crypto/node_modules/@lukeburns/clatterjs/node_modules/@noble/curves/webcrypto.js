/**
 * Friendly wrapper over elliptic curves from built-in WebCrypto. Experimental: API may change.

# WebCrypto issues

## Public-key derivation

- Export of raw secret key is prohibited by spec:
  - https://w3c.github.io/webcrypto/#ecdsa-operations-export-key
    -> "If format is "raw":" -> "If the [[type]] internal slot of key is not "public",
       then throw an InvalidAccessError."
- Import of raw secret keys is prohibited by spec:
  - https://w3c.github.io/webcrypto/#ecdsa-operations-import-key
    -> "If format is "raw":" -> "If usages contains a value which is not "verify"
       then throw a SyntaxError."
- SPKI (Simple public-key infrastructure) is public-key-only
- PKCS8 is secret-key-only
- For private JWK inputs, use the provider's getPublicKey when available. Older providers can
  export an extractable private key as JWK. For a non-extractable JWK, derive the public bytes
  with the corresponding noble curve after native private-key validation.
- Noble supports generating keys for both sign, verify & getSharedSecret,
  but JWK key includes usage, which forces us to patch it (non-JWK is ok)
- We have import/export for 'raw', but it doesn't work in Firefox / Safari

## Point encoding

- Raw export of public points returns uncompressed points,
  but this is implementation specific and not much we can do there.
- `getSharedSecret` differs for p256, p384, p521:
  Noble returns 33-byte output (y-parity + x coordinate),
  while in WebCrypto returns 32-byte output (x coordinate).
  This is intentional: noble keeps the full encoded shared point, and x-only
  callers can slice it down themselves.
- `getSharedSecret` identical for X25519, X448

## Availability

Node.js additionally supports ed448.
There seems no reasonable way to check for availability, other than actually calling methods.

 * @module
 */
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
import { _getOwnOption, abytes, copyBytes, isBytes, validateObject } from './utils.js';
/** Raw type */
const TYPE_RAW = 'raw';
const TYPE_JWK = 'jwk';
const TYPE_SPKI = 'spki';
const TYPE_PKCS = 'pkcs8';
// default formats
const dfsec = TYPE_PKCS;
const dfpub = TYPE_SPKI;
function getSubtle() {
    const s = globalThis?.crypto?.subtle;
    if (typeof s === 'object' && s != null)
        return s;
    throw new Error('crypto.subtle must be defined');
}
function createKeygenA(randomSecretKey, getPublicKey) {
    // Runtime accepts an accidental `keygen(seed)` argument for parity with other wrappers, but the
    // seed is intentionally ignored because WebCrypto keygen here always goes through fresh keygen.
    return async function keygenA(_seed) {
        const secretKey = (await randomSecretKey());
        return { secretKey, publicKey: (await getPublicKey(secretKey)) };
    };
}
// Internal helper only: strict hex parser for the local hardcoded PKCS8 header constants.
function hexToBytesLocal(hex) {
    const pairs = hex.match(/[0-9a-f]{2}/gi);
    if (!pairs || pairs.length * 2 !== hex.length)
        throw new Error('invalid hex');
    return Uint8Array.from(pairs, (b) => Number.parseInt(b, 16));
}
export const __TEST = /* @__PURE__ */ Object.freeze({
    hexToBytesLocal,
});
function copyJwk(key) {
    const copy = { ...key };
    // Standard JWKs only nest `key_ops`, but copy every top-level array so extensions cannot retain
    // a writable alias across an async boundary either.
    for (const [name, value] of Object.entries(copy)) {
        if (Array.isArray(value))
            copy[name] = value.slice();
    }
    return copy;
}
function decodeJwkScalar(value, keyLen) {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    // Bun can omit leading zeroes for P-521.
    if (binary.length > keyLen)
        throw new RangeError('JWK scalar is too long');
    const raw = new Uint8Array(keyLen);
    const offset = keyLen - binary.length;
    for (let i = 0; i < binary.length; i++)
        raw[offset + i] = binary.charCodeAt(i);
    return raw;
}
// Older providers lack getPublicKey(). For a non-extractable JWK, derive the public bytes
// from its supplied scalar after WebCrypto validates the private key.
async function publicFromScalar(algo, d, keyLen) {
    const secret = decodeJwkScalar(d, keyLen);
    try {
        if (typeof algo !== 'string') {
            const { p256, p384, p521 } = await import('./nist.js');
            const curves = { 'P-256': p256, 'P-384': p384, 'P-521': p521 };
            return curves[algo.namedCurve].getPublicKey(secret, false);
        }
        if (algo === 'Ed25519' || algo === 'X25519') {
            const { ed25519, x25519 } = await import('./ed25519.js');
            return (algo === 'Ed25519' ? ed25519 : x25519).getPublicKey(secret);
        }
        const { ed448, x448 } = await import('./ed448.js');
        return (algo === 'Ed448' ? ed448 : x448).getPublicKey(secret);
    }
    finally {
        secret.fill(0);
    }
}
function assertType(type, key) {
    // Callers are expected to pass a non-null key-like object; `null` / `undefined` still fail first
    // via property access before reaching the explicit wrapper error.
    if (key.type !== type)
        throw new Error(`invalid key type, expected ${type}`);
}
function createKeyUtils(algo, derive, keyLen, pkcs8header, getEcdhPublicKey) {
    const secUsage = derive ? ['deriveBits'] : ['sign'];
    const crv = typeof algo === 'string' ? algo : algo.namedCurve;
    // WebCrypto must reject a JWK whose `crv` differs from the import curve, but Deno (2.x) skips
    // that check for EC keys and would import e.g. a `crv: 'P-384'` JWK as P-256. Enforce it here.
    const checkJwk = (key, format) => {
        if (format !== TYPE_JWK || !key || typeof key !== 'object' || isBytes(key))
            return;
        const keyCrv = _getOwnOption(key, 'crv');
        if (keyCrv !== undefined && keyCrv !== crv)
            throw new Error(`invalid JWK: crv ${String(keyCrv)} does not match ${crv}`);
    };
    const pubUsage = derive ? [] : ['verify'];
    // Return Uint8Array instead of ArrayBuffer
    const arrBufToU8 = (res, format) => format === TYPE_JWK ? res : new Uint8Array(res);
    const pub = {
        async import(key, format) {
            // For sign/verify wrappers we pass caller-provided JWK metadata through unchanged and let
            // WebCrypto enforce mismatched `key_ops` / extractability instead of normalizing it here.
            checkJwk(key, format);
            const keyi = await getSubtle().importKey(format, key, algo, true, pubUsage);
            assertType('public', keyi);
            return keyi;
        },
        async export(key, format) {
            assertType('public', key);
            const keyi = await getSubtle().exportKey(format, key);
            return arrBufToU8(keyi, format);
        },
        async convert(key, inFormat, outFormat) {
            return pub.export(await pub.import(key, inFormat), outFormat);
        },
    };
    const priv = {
        async import(key, format) {
            const crypto = getSubtle();
            let keyi;
            if (format === TYPE_RAW) {
                // Chrome, node, bun, deno: works
                // Safari, Firefox: Data provided to an operation does not meet requirements
                // This is the best one can do. JWK can't be used: it contains public key component inside.
                const k = abytes(key, keyLen, 'secretKey');
                const head = hexToBytesLocal(pkcs8header);
                const all = new Uint8Array(head.length + k.length);
                all.set(head, 0);
                all.set(k, head.length);
                keyi = await crypto.importKey(TYPE_PKCS, all, algo, true, secUsage);
            }
            else {
                // Sign/verify wrappers keep caller JWK metadata as-is and assume the supplied `key_ops`
                // already match the requested operation. ECDH is different: noble treats the same key
                // material as usable for both sign and derive, so JWK imported through the derive path
                // must rewrite `key_ops` or WebCrypto refuses otherwise-correct keys exported by keygen.
                if (derive && format === TYPE_JWK)
                    key = { ...key, key_ops: secUsage };
                checkJwk(key, format);
                keyi = await crypto.importKey(format, key, algo, true, secUsage);
            }
            assertType('private', keyi);
            return keyi;
        },
        async export(key, format) {
            const crypto = getSubtle();
            assertType('private', key);
            if (format === TYPE_RAW) {
                // scure-base base64urlnopad could have been used, but we can't add more deps.
                // pkcs8 would be even more fragile
                const jwk = await crypto.exportKey(TYPE_JWK, key);
                return decodeJwkScalar(jwk.d, keyLen);
            }
            const keyi = await crypto.exportKey(format, key);
            return arrBufToU8(keyi, format);
        },
        async convert(key, inFormat, outFormat) {
            return priv.export(await priv.import(key, inFormat), outFormat);
        },
    };
    async function getPublicKey(secretKey, opts = {}) {
        validateObject(opts, {}, { formatSec: 'string', formatPub: 'string' }, 'opts');
        const fsec = _getOwnOption(opts, 'formatSec') ?? dfsec;
        const fpub = _getOwnOption(opts, 'formatPub') ?? dfpub;
        let jwk;
        if (fsec === TYPE_JWK) {
            const key = { ...secretKey };
            validateObject(key, { d: 'string' }, {}, 'secretKey');
            if (_getOwnOption(key, 'use') === 'enc' && getEcdhPublicKey)
                return getEcdhPublicKey(key, { formatSec: fsec, formatPub: fpub });
            key.key_ops = secUsage;
            const subtle = getSubtle();
            const nativeDerive = typeof subtle.getPublicKey === 'function';
            const extractable = !nativeDerive && _getOwnOption(key, 'ext') !== false;
            checkJwk(key, TYPE_JWK);
            const privateKey = await subtle.importKey(TYPE_JWK, key, algo, extractable, secUsage);
            assertType('private', privateKey);
            if (nativeDerive) {
                try {
                    return pub.export(await subtle.getPublicKey(privateKey, pubUsage), fpub);
                }
                catch (error) {
                    if (error?.name !== 'NotSupportedError')
                        throw error;
                }
            }
            if (!extractable)
                return pub.convert(await publicFromScalar(algo, key.d, keyLen), TYPE_RAW, fpub);
            jwk = await subtle.exportKey(TYPE_JWK, privateKey);
        }
        else
            jwk = (await priv.convert(secretKey, fsec, TYPE_JWK));
        delete jwk.d;
        jwk.key_ops = pubUsage.slice();
        if (fpub === TYPE_JWK)
            return jwk;
        return pub.convert(jwk, TYPE_JWK, fpub);
    }
    async function randomSecretKey(format = dfsec) {
        const keyPair = await getSubtle().generateKey(algo, true, secUsage);
        return priv.export(keyPair.privateKey, format);
    }
    // Key generation could be slow, so we cache result once.
    let supported;
    return {
        pub: pub,
        priv: priv,
        async isSupported() {
            if (supported !== undefined)
                return supported;
            try {
                const crypto = getSubtle();
                const key = await crypto.generateKey(algo, true, secUsage);
                // Deno is broken and generates key for unsupported curves, but then fails on export
                await priv.export(key.privateKey, TYPE_JWK);
                // Bun fails on derive for x25519, but not x448
                if (derive) {
                    await crypto.deriveBits({ name: typeof algo === 'string' ? algo : algo.name, public: key.publicKey }, key.privateKey, 8);
                }
                return (supported = true);
            }
            catch (e) {
                return (supported = false);
            }
        },
        getPublicKey,
        keygen: createKeygenA(randomSecretKey, getPublicKey),
        utils: Object.freeze({
            randomSecretKey,
            // Runtime expects both formats explicitly here; omitted formats just flow into
            // `subtle.importKey(...)`, and JWK conversion also assumes extractable keys (`ext !== false`).
            convertPublicKey: pub.convert,
            // Runtime expects both formats explicitly here; omitted formats just flow into
            // `subtle.importKey(...)`, and JWK conversion also assumes extractable keys (`ext !== false`).
            convertSecretKey: priv.convert,
        }),
    };
}
function createSigner(keys, algo, sigLen) {
    return {
        // Historical param name: wrappers pass message bytes here, while WebCrypto performs the
        // algorithm-specific hashing itself for ECDSA. We also return provider signatures verbatim:
        // this wrapper is intentionally "raw WebCrypto", so it does not parse scalars or normalize
        // high-S ECDSA outputs into software noble's low-S convention.
        async sign(msgHash, secretKey, opts = {}) {
            validateObject(opts, {}, { formatSec: 'string', formatPub: 'string' }, 'opts');
            // Snapshot before the first await so a writable alias cannot replace the message.
            const message = copyBytes(abytes(msgHash, undefined, 'message'));
            const key = await keys.priv.import(secretKey, _getOwnOption(opts, 'formatSec') ?? dfsec);
            const sig = await getSubtle().sign(algo, key, message);
            return new Uint8Array(sig);
        },
        async verify(signature, msgHash, publicKey, opts = {}) {
            validateObject(opts, {}, { formatSec: 'string', formatPub: 'string' }, 'opts');
            // Snapshot both deferred byte inputs before awaiting key import.
            // A wrong-length signature is misuse: WebCrypto would just report it as invalid.
            const signatureBytes = copyBytes(abytes(signature, sigLen, 'signature'));
            const message = copyBytes(abytes(msgHash, undefined, 'message'));
            const key = await keys.pub.import(publicKey, _getOwnOption(opts, 'formatPub') ?? dfpub);
            return await getSubtle().verify(algo, key, signatureBytes, message);
        },
    };
}
function createECDH(keys, algo, keyLen) {
    return {
        // Runtime accepts the alternate key formats supported by `keys.import(...)`; the public type is
        // still narrower than that accepted surface.
        async getSharedSecret(secretKeyA, publicKeyB, opts = {}) {
            validateObject(opts, {}, { formatSec: 'string', formatPub: 'string' }, 'opts');
            // Snapshot every deferred input before importing the local key: that import awaits before the
            // peer and public-key format are consumed.
            const formatSec = _getOwnOption(opts, 'formatSec') ?? dfsec;
            const formatPub = _getOwnOption(opts, 'formatPub') ?? dfpub;
            const peer = isBytes(publicKeyB)
                ? copyBytes(abytes(publicKeyB, undefined, 'publicKey'))
                : copyJwk(publicKeyB);
            const secKey = await keys.priv.import(secretKeyA, formatSec);
            const pubKey = await keys.pub.import(peer, formatPub);
            const shared = await getSubtle().deriveBits({ name: typeof algo === 'string' ? algo : algo.name, public: pubKey }, secKey, 8 * keyLen);
            return new Uint8Array(shared);
        },
    };
}
function wrapECDSA(curve, hash, keyLen, pkcs8header) {
    const ECDH_ALGO = { name: 'ECDH', namedCurve: curve };
    const keysEcdh = createKeyUtils(ECDH_ALGO, true, keyLen, pkcs8header);
    const keys = createKeyUtils({ name: 'ECDSA', namedCurve: curve }, false, keyLen, pkcs8header, keysEcdh.getPublicKey);
    return Object.freeze({
        name: curve,
        // Support probing comes from the sign-side wrapper only; ECDH availability is not checked
        // independently here even though the public wrapper also exposes `getSharedSecret(...)`.
        isSupported: keys.isSupported,
        getPublicKey: keys.getPublicKey,
        keygen: createKeygenA(keys.utils.randomSecretKey, keys.getPublicKey),
        ...createSigner(keys, { name: 'ECDSA', hash: { name: hash } }, 2 * keyLen),
        ...createECDH(keysEcdh, ECDH_ALGO, keyLen),
        utils: Object.freeze({
            ...keys.utils,
            async convertSecretKey(key, inFormat, outFormat) {
                const jwk = inFormat === TYPE_JWK ? key : undefined;
                const isObj = jwk && typeof jwk === 'object';
                const keyOps = isObj ? _getOwnOption(jwk, 'key_ops') : undefined;
                // `wrapECDSA(...)` exposes the same key material for both sign and derive, so an ECDH-flavored
                // JWK secret key from `getSharedSecret(...)` should still round-trip through `utils`.
                // Route `use: 'enc'` JWKs to ECDH too, as getPublicKey() does: ECDSA import rejects them.
                if ((Array.isArray(keyOps) && keyOps.length === 1 && keyOps[0] === 'deriveBits') ||
                    (isObj && _getOwnOption(jwk, 'use') === 'enc'))
                    return keysEcdh.utils.convertSecretKey(key, inFormat, outFormat);
                return keys.utils.convertSecretKey(key, inFormat, outFormat);
            },
        }),
    });
}
function wrapEdDSA(curve, keyLen, pkcs8header) {
    const keys = createKeyUtils(curve, false, keyLen, pkcs8header);
    return Object.freeze({
        name: curve,
        isSupported: keys.isSupported,
        // This wrapper intentionally re-exports the generic WebCrypto key-conversion/signing behavior
        // without adding extra JWK-metadata or extractability guardrails of its own.
        getPublicKey: keys.getPublicKey,
        keygen: createKeygenA(keys.utils.randomSecretKey, keys.getPublicKey),
        ...createSigner(keys, { name: curve }, 2 * keyLen),
        utils: keys.utils,
    });
}
function wrapMontgomery(curve, keyLen, pkcs8header) {
    const keys = createKeyUtils(curve, true, keyLen, pkcs8header);
    return Object.freeze({
        name: curve,
        isSupported: keys.isSupported,
        // This wrapper intentionally re-exports the generic ECDH key-format behavior without widening
        // the narrow public `Uint8Array` key types.
        getPublicKey: keys.getPublicKey,
        keygen: createKeygenA(keys.utils.randomSecretKey, keys.getPublicKey),
        ...createECDH(keys, curve, keyLen),
        utils: keys.utils,
    });
}
/**
 * Friendly wrapper over built-in WebCrypto NIST P-256 (secp256r1).
 * Inherits the generic WebCrypto ECDSA caveats: `isSupported()` only probes the sign-side API, and
 * the conversion/signing helpers keep the shared `createKeyUtils(...)` / `createSigner(...)` quirks,
 * including raw WebCrypto ECDSA signatures without low-S normalization.
 * @example
 * Check support, then sign and verify once with WebCrypto P-256.
 *
 * ```ts
 * if (await p256.isSupported()) {
 *   const { secretKey, publicKey } = await p256.keygen();
 *   const msg = new TextEncoder().encode('hello noble');
 *   const sig = await p256.sign(msg, secretKey);
 *   const isValid = await p256.verify(sig, msg, publicKey);
 * }
 * ```
 */
export const p256 = /* @__PURE__ */ wrapECDSA('P-256', 'SHA-256', 32, '3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420');
/**
 * Friendly wrapper over built-in WebCrypto NIST P-384 (secp384r1).
 * Inherits the generic WebCrypto ECDSA caveats around support probing and key/signing conversion.
 * @example
 * Check support, then sign and verify once with WebCrypto P-384.
 *
 * ```ts
 * if (await p384.isSupported()) {
 *   const { secretKey, publicKey } = await p384.keygen();
 *   const msg = new TextEncoder().encode('hello noble');
 *   const sig = await p384.sign(msg, secretKey);
 *   const isValid = await p384.verify(sig, msg, publicKey);
 * }
 * ```
 */
export const p384 = /* @__PURE__ */ wrapECDSA('P-384', 'SHA-384', 48, '304e020100301006072a8648ce3d020106052b81040022043730350201010430');
/**
 * Friendly wrapper over built-in WebCrypto NIST P-521 (secp521r1).
 * Inherits the generic WebCrypto ECDSA caveats around support probing and key/signing conversion.
 * @example
 * Check support, then sign and verify once with WebCrypto P-521.
 *
 * ```ts
 * if (await p521.isSupported()) {
 *   const { secretKey, publicKey } = await p521.keygen();
 *   const msg = new TextEncoder().encode('hello noble');
 *   const sig = await p521.sign(msg, secretKey);
 *   const isValid = await p521.verify(sig, msg, publicKey);
 * }
 * ```
 */
export const p521 = /* @__PURE__ */ wrapECDSA('P-521', 'SHA-512', 66, '3060020100301006072a8648ce3d020106052b81040023044930470201010442');
/**
 * Friendly wrapper over built-in WebCrypto ed25519.
 * Inherits the generic WebCrypto EdDSA caveats around JWK conversion metadata and extractability.
 * @example
 * Check support, then sign and verify once with WebCrypto Ed25519.
 *
 * ```ts
 * if (await ed25519.isSupported()) {
 *   const { secretKey, publicKey } = await ed25519.keygen();
 *   const msg = new TextEncoder().encode('hello noble');
 *   const sig = await ed25519.sign(msg, secretKey);
 *   const isValid = await ed25519.verify(sig, msg, publicKey);
 * }
 * ```
 */
export const ed25519 = /* @__PURE__ */ wrapEdDSA('Ed25519', 32, '302e020100300506032b657004220420');
/**
 * Friendly wrapper over built-in WebCrypto ed448.
 * Inherits the generic WebCrypto EdDSA caveats around JWK conversion metadata and extractability.
 * @example
 * Check support, then sign and verify once with WebCrypto Ed448.
 *
 * ```ts
 * if (await ed448.isSupported()) {
 *   const { secretKey, publicKey } = await ed448.keygen();
 *   const msg = new TextEncoder().encode('hello noble');
 *   const sig = await ed448.sign(msg, secretKey);
 *   const isValid = await ed448.verify(sig, msg, publicKey);
 * }
 * ```
 */
export const ed448 = /* @__PURE__ */ wrapEdDSA('Ed448', 57, '3047020100300506032b6571043b0439');
/**
 * Friendly wrapper over built-in WebCrypto x25519 (ECDH over Curve25519).
 * Inherits the generic WebCrypto Montgomery caveat that runtime accepts more key formats than the
 * narrow public `Uint8Array` argument types suggest.
 * @example
 * Check support, then derive one shared secret with WebCrypto X25519.
 *
 * ```ts
 * if (await x25519.isSupported()) {
 *   const alice = await x25519.keygen();
 *   const bob = await x25519.keygen();
 *   const shared = await x25519.getSharedSecret(alice.secretKey, bob.publicKey);
 * }
 * ```
 */
export const x25519 = /* @__PURE__ */ wrapMontgomery('X25519', 32, '302e020100300506032b656e04220420');
/**
 * Friendly wrapper over built-in WebCrypto x448 (ECDH over Curve448).
 * Inherits the generic WebCrypto Montgomery caveat that runtime accepts more key formats than the
 * narrow public `Uint8Array` argument types suggest.
 * @example
 * Check support, then derive one shared secret with WebCrypto X448.
 *
 * ```ts
 * if (await x448.isSupported()) {
 *   const alice = await x448.keygen();
 *   const bob = await x448.keygen();
 *   const shared = await x448.getSharedSecret(alice.secretKey, bob.publicKey);
 * }
 * ```
 */
export const x448 = /* @__PURE__ */ wrapMontgomery('X448', 56, '3046020100300506032b656f043a0438');
