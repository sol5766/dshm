import { NqHandshake, chachaPoly, noiseIk, sha256H, } from '@lukeburns/clatterjs';
import { randomBytes } from '@noble/ciphers/webcrypto';
import { fromBase64Url } from '@dsh-remote/protocol/base64url';
import { defaultNodeChaChaDecryptor, defaultNodeChaChaEncryptor } from './node-chacha-poly.js';
export const NOISE_IK_PROTOCOL = 'Noise_IK_25519_ChaChaPoly_SHA256';
/**
 * A narrow DSH Remote wrapper around a maintained Noise framework.
 *
 * It intentionally exposes only the fixed v1 IK suite and verifies the
 * transcript's remote static key before transport messages can be used.
 */
export class NoiseIkSession {
    handshake;
    expectedRemoteStatic;
    transport;
    destroyed = false;
    constructor(options) {
        const localPrivate = requireKey(options.localPrivateKey, 'local private key');
        const localPublic = requireKey(options.localPublicKey, 'local public key');
        this.expectedRemoteStatic = requireKey(options.remotePublicKey, 'remote public key');
        const initiator = options.role === 'initiator';
        const encryptChaChaPoly = options.encryptChaChaPoly ?? defaultNodeChaChaEncryptor();
        const decryptChaChaPoly = options.decryptChaChaPoly ?? defaultNodeChaChaDecryptor();
        const rng = options.random ?? randomBytes;
        const provider = options.x25519;
        // Keep Noise in charge of the transcript. The optional clatterjs hook only
        // replaces scalar multiplication, including generation of the ephemeral public key.
        const dh = provider && ((secret, peer) => {
            const result = provider(secret, peer);
            if (!(result instanceof Uint8Array) || result.byteLength !== 32 || constantTimeEqual(result, new Uint8Array(32))) {
                throw new NoiseSessionError('INVALID_DH_OUTPUT', 'Invalid X25519 output.');
            }
            return result;
        });
        const ephemeral = dh ? rng(32) : undefined;
        this.handshake = new NqHandshake(noiseIk(), {
            prologue: Uint8Array.from(options.prologue),
            initiator,
            s: { secretKey: localPrivate, publicKey: localPublic },
            ...(initiator ? { rs: Uint8Array.from(this.expectedRemoteStatic) } : {}),
            cipher: (encryptChaChaPoly || decryptChaChaPoly) ? {
                ...chachaPoly,
                ...(encryptChaChaPoly ? {
                    encrypt(key, nonce, ad, plaintext, out) {
                        const encrypted = encryptChaChaPoly(key, nonce, ad, plaintext);
                        if (encrypted === undefined)
                            return chachaPoly.encrypt(key, nonce, ad, plaintext, out);
                        if (encrypted.byteLength !== plaintext.byteLength + chachaPoly.tagLen) {
                            throw new NoiseSessionError('INVALID_ENCRYPTION_OUTPUT', 'ChaChaPoly accelerator returned an invalid length.');
                        }
                        out.set(encrypted);
                    },
                } : {}),
                ...(decryptChaChaPoly ? {
                    decrypt(key, nonce, ad, ciphertext, out) {
                        if (ciphertext.byteLength < chachaPoly.tagLen) {
                            return chachaPoly.decrypt(key, nonce, ad, ciphertext, out);
                        }
                        const decrypted = decryptChaChaPoly(key, nonce, ad, ciphertext);
                        if (decrypted === undefined)
                            return chachaPoly.decrypt(key, nonce, ad, ciphertext, out);
                        if (decrypted.byteLength !== ciphertext.byteLength - chachaPoly.tagLen) {
                            throw new NoiseSessionError('INVALID_DECRYPTION_OUTPUT', 'ChaChaPoly accelerator returned an invalid length.');
                        }
                        out.set(decrypted);
                    },
                } : {}),
            } : chachaPoly,
            hash: sha256H,
            rng,
            ...(dh && ephemeral ? {
                dh,
                e: { secretKey: ephemeral, publicKey: dh(ephemeral, Uint8Array.of(9, ...new Uint8Array(31))) },
            } : {}),
        });
        if (this.handshake.getName() !== NOISE_IK_PROTOCOL) {
            throw new NoiseSessionError('NOISE_SUITE_MISMATCH', 'The Noise provider selected an unexpected cipher suite.');
        }
    }
    get protocol() { return NOISE_IK_PROTOCOL; }
    get complete() { return this.transport !== undefined; }
    get canWriteHandshake() {
        this.assertLive();
        return !this.complete && this.handshake.isWriteTurn();
    }
    writeHandshake(payload = new Uint8Array()) {
        this.assertHandshake(false);
        const output = new Uint8Array(payload.byteLength + this.handshake.getNextMessageOverhead());
        const length = this.handshake.writeMessage(payload, output);
        this.finishIfReady();
        return output.slice(0, length);
    }
    readHandshake(message) {
        this.assertHandshake(true);
        const output = new Uint8Array(message.byteLength);
        const length = this.handshake.readMessage(message, output);
        this.verifyRemoteStatic();
        this.finishIfReady();
        return output.slice(0, length);
    }
    encrypt(plaintext) {
        this.assertLive();
        if (this.transport === undefined)
            throw new NoiseSessionError('NOISE_NOT_READY', 'The Noise handshake is not complete.');
        return this.transport.sendVec(plaintext);
    }
    decrypt(ciphertext) {
        this.assertLive();
        if (this.transport === undefined)
            throw new NoiseSessionError('NOISE_NOT_READY', 'The Noise handshake is not complete.');
        return this.transport.receiveVec(ciphertext);
    }
    sendingCounter() {
        if (this.transport === undefined)
            return 0n;
        return this.transport.sendingNonce();
    }
    receivingCounter() {
        if (this.transport === undefined)
            return 0n;
        return this.transport.receivingNonce();
    }
    destroy() {
        if (this.destroyed)
            return;
        this.destroyed = true;
        this.expectedRemoteStatic.fill(0);
        this.transport = undefined;
        // clatterjs has no key erase API. Release its handshake and transport owners.
        this.handshake = undefined;
    }
    finishIfReady() {
        if (!this.handshake.isFinished())
            return;
        this.verifyRemoteStatic();
        this.transport = this.handshake.finalize();
    }
    verifyRemoteStatic() {
        const actual = this.handshake.getRemoteStatic();
        if (actual === undefined || !constantTimeEqual(actual, this.expectedRemoteStatic)) {
            this.destroy();
            throw new NoiseSessionError('PEER_IDENTITY_MISMATCH', 'The Noise peer static key does not match local trust.');
        }
    }
    assertHandshake(reading) {
        this.assertLive();
        if (this.complete)
            throw new NoiseSessionError('NOISE_ALREADY_READY', 'The Noise handshake is already complete.');
        if (this.handshake.isWriteTurn() === reading) {
            throw new NoiseSessionError('NOISE_HANDSHAKE_ORDER', 'The Noise handshake message arrived out of order.');
        }
    }
    assertLive() {
        if (this.destroyed)
            throw new NoiseSessionError('NOISE_DESTROYED', 'The Noise session is closed.');
    }
}
export class NoiseSessionError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}
export function createNoisePrologue(connectionId, hostDeviceId, clientDeviceId) {
    for (const [name, value] of Object.entries({ connectionId, hostDeviceId, clientDeviceId })) {
        if (value.length === 0 || value.includes('\0'))
            throw new TypeError(`${name} is not safe for a Noise prologue`);
    }
    return new TextEncoder().encode(`DSH-REMOTE\0v=1\0connection=${connectionId}\0host=${hostDeviceId}\0client=${clientDeviceId}`);
}
function requireKey(value, label) {
    const key = fromBase64Url(value);
    if (key.byteLength !== 32)
        throw new NoiseSessionError('INVALID_KEY', `${label} must be a 32-byte X25519 key.`);
    return Uint8Array.from(key);
}
function constantTimeEqual(left, right) {
    if (left.byteLength !== right.byteLength)
        return false;
    let different = 0;
    for (let index = 0; index < left.byteLength; index += 1)
        different |= left[index] ^ right[index];
    return different === 0;
}
//# sourceMappingURL=noise.js.map