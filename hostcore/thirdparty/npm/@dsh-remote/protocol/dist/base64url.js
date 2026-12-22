const BASE64URL_CHUNK_SIZE = 8192;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*$/;
function hasNativeBufferBase64Url() {
    return typeof Buffer === 'function'
        && typeof Buffer.isEncoding === 'function'
        && Buffer.isEncoding('base64url');
}
export function toBase64Url(bytes) {
    if (hasNativeBufferBase64Url()) {
        return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64url');
    }
    if (typeof btoa === 'function') {
        let binary = '';
        for (let i = 0; i < bytes.length; i += BASE64URL_CHUNK_SIZE) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + BASE64URL_CHUNK_SIZE));
        }
        return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    }
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        .toString('base64')
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '');
}
export function fromBase64Url(value) {
    if (value.length % 4 === 1 || !BASE64URL_PATTERN.test(value)) {
        throw new Error('Invalid base64url input');
    }
    if (hasNativeBufferBase64Url()) {
        const buf = Buffer.from(value, 'base64url');
        return buf.byteOffset === 0 && buf.byteLength === buf.buffer.byteLength
            ? new Uint8Array(buf.buffer)
            : new Uint8Array(buf);
    }
    const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    if (typeof atob === 'function') {
        const binary = atob(padded);
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            out[i] = binary.charCodeAt(i);
        }
        return out;
    }
    const buf = Buffer.from(padded, 'base64');
    return buf.byteOffset === 0 && buf.byteLength === buf.buffer.byteLength
        ? new Uint8Array(buf.buffer)
        : new Uint8Array(buf);
}
//# sourceMappingURL=base64url.js.map