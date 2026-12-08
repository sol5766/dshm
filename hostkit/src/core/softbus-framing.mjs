/**
 * SoftBus framing — chunk a tunnel frame into Bluetooth-sized pieces and put it back together.
 *
 * Why this exists: `@ohos.distributedsched.abilityConnectionManager.sendData()` hands us an
 * `ArrayBuffer` over a Bluetooth link, but our tunnel frames (`http`, `ws-open`, `ws-data`, …) are up
 * to 8 MB. Something has to chop and reassemble, and that something must be boring enough to trust:
 * fixed header, explicit chunk count, and **no partial frames ever delivered**.
 *
 * Design decisions and why:
 *   - **Header is fixed-size and self-describing** (14 bytes): magic, type, total length, chunk
 *     index, chunk count. A receiver can validate the whole picture from the first chunk and drop the
 *     frame immediately if the numbers cannot be satisfied.
 *   - **Only complete frames are returned.** A missing chunk means the frame is dropped and the
 *     caller must resend; we never hand a half frame to the tunnel, because a half HTTP body or a
 *     half ws-data frame is worse than a retry.
 *   - **A size cap on the receiver** (`maxFrameBytes`): a hostile or buggy peer must not be able to
 *     make us allocate gigabytes by announcing a huge `totalLen`.
 *   - This module is the **carrier only**. Confidentiality stays in the existing SealedChannel
 *     (X25519 + AES-GCM); chunking must not be mistaken for encryption.
 */

export const MAGIC = Buffer.from('DSB1', 'ascii');
export const HEADER_BYTES = 14;
export const DEFAULT_CHUNK_BYTES = 512;
export const DEFAULT_MAX_FRAME_BYTES = 8 * 1024 * 1024;

/** Frame types mirror the tunnel's kinds; kept numeric so the header stays 2 bytes. */
export const FRAME_TYPE = Object.freeze({
  HTTP: 1,
  HTTP_RES: 2,
  WS_OPEN: 3,
  WS_DATA: 4,
  WS_CLOSE: 5,
  PING: 6,
  PONG: 7,
  SECURE: 8,
});

/**
 * @param {{type: number, payload: Buffer|Uint8Array, chunkSize?: number}} input
 * @returns {Buffer[]} chunks, each <= chunkSize
 */
export function encodeFrame({ type, payload, chunkSize = DEFAULT_CHUNK_BYTES }) {
  if (!Number.isInteger(type) || type < 0 || type > 0xffff) throw new Error('frame type out of range');
  const body = Buffer.from(payload ?? Buffer.alloc(0));
  if (body.length > DEFAULT_MAX_FRAME_BYTES) throw new Error('frame exceeds maxFrameBytes');
  if (!Number.isInteger(chunkSize) || chunkSize < 64) throw new Error('chunkSize too small');

  const payloadPerChunk = chunkSize - HEADER_BYTES;
  if (payloadPerChunk < 1) throw new Error('chunkSize must exceed header size');
  const chunkCount = Math.max(1, Math.ceil(body.length / payloadPerChunk));
  if (chunkCount > 0xffff) throw new Error('frame needs too many chunks');

  const chunks = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const slice = body.subarray(index * payloadPerChunk, Math.min(body.length, (index + 1) * payloadPerChunk));
    const header = Buffer.alloc(HEADER_BYTES);
    MAGIC.copy(header, 0);
    header.writeUInt16BE(type, 4);
    header.writeUInt32BE(body.length, 6);
    header.writeUInt16BE(index, 10);
    header.writeUInt16BE(chunkCount, 12);
    chunks.push(Buffer.concat([header, slice]));
  }
  return chunks;
}

function parseHeader(chunk) {
  if (chunk.length < HEADER_BYTES) return { error: 'short-chunk' };
  if (!chunk.subarray(0, 4).equals(MAGIC)) return { error: 'bad-magic' };
  return {
    type: chunk.readUInt16BE(4),
    totalLen: chunk.readUInt32BE(6),
    index: chunk.readUInt16BE(10),
    chunkCount: chunk.readUInt16BE(12),
    body: chunk.subarray(HEADER_BYTES),
  };
}

/**
 * Streaming assembler. Feed chunks as they arrive; `null` means "keep going".
 * A frame is returned exactly once, and only when every chunk is present.
 */
export class FrameAssembler {
  constructor({ maxFrameBytes = DEFAULT_MAX_FRAME_BYTES } = {}) {
    this.maxFrameBytes = maxFrameBytes;
    this.pending = null;
    this.dropped = [];
  }

  /**
   * @param {Buffer} chunk
   * @returns {{type: number, payload: Buffer}|null}
   */
  accept(chunk) {
    const header = parseHeader(Buffer.from(chunk));
    if (header.error !== undefined) {
      this.dropped.push(header.error);
      return null;
    }
    if (header.totalLen > this.maxFrameBytes) {
      this.dropped.push('frame-too-large');
      this.pending = null;
      return null;
    }
    if (header.chunkCount === 0 || header.index >= header.chunkCount) {
      this.dropped.push('chunk-out-of-range');
      return null;
    }
    if (this.pending !== null
      && (this.pending.type !== header.type
        || this.pending.totalLen !== header.totalLen
        || this.pending.chunkCount !== header.chunkCount)) {
      // A new frame started mid-way: the old one can never complete.
      this.dropped.push('interleaved-frame');
      this.pending = null;
    }
    if (this.pending === null) {
      this.pending = {
        type: header.type,
        totalLen: header.totalLen,
        chunkCount: header.chunkCount,
        parts: new Array(header.chunkCount).fill(null),
        have: 0,
      };
    }
    const slot = this.pending;
    if (slot.parts[header.index] !== null) {
      // Duplicate chunk: ignore (idempotent), do not double-count.
      return null;
    }
    slot.parts[header.index] = header.body;
    slot.have += 1;
    if (slot.have < slot.chunkCount) return null;

    const payload = Buffer.concat(slot.parts);
    this.pending = null;
    if (payload.length !== slot.totalLen) {
      this.dropped.push('length-mismatch');
      return null;
    }
    return { type: slot.type, payload };
  }
}

/** Convenience for tests and one-shot callers. Throws if the frame is incomplete. */
export function decodeChunks(chunks) {
  const assembler = new FrameAssembler();
  let frame = null;
  for (const chunk of chunks) {
    const out = assembler.accept(chunk);
    if (out !== null) frame = out;
  }
  if (frame === null) throw new Error(`incomplete frame: ${assembler.dropped.join(',') || 'missing chunks'}`);
  return frame;
}
