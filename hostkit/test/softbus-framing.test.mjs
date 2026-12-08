/**
 * SoftBus framing tests.
 *
 * The property that matters is not "chunks round-trip" — it is that **a half frame never becomes a
 * frame**. Every failure case below (missing chunk, duplicate chunk, interleaved frame, lying length,
 * oversized announcement) must end with `null` / a dropped reason, never with partial payload.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAGIC, HEADER_BYTES, FRAME_TYPE, encodeFrame, decodeChunks, FrameAssembler, DEFAULT_MAX_FRAME_BYTES,
} from '../src/core/softbus-framing.mjs';

test('round-trips a small payload in a single chunk', () => {
  const chunks = encodeFrame({ type: FRAME_TYPE.PING, payload: Buffer.from('hi') });
  assert.equal(chunks.length, 1);
  const frame = decodeChunks(chunks);
  assert.equal(frame.type, FRAME_TYPE.PING);
  assert.equal(frame.payload.toString(), 'hi');
});

test('round-trips a 5 KB payload across many chunks, header stays 14 bytes', () => {
  const payload = Buffer.alloc(5000, 0x41);
  const chunks = encodeFrame({ type: FRAME_TYPE.WS_DATA, payload, chunkSize: 512 });
  assert.ok(chunks.length > 10);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 512);
    assert.ok(chunk.subarray(0, 4).equals(MAGIC));
    assert.equal(HEADER_BYTES, 14);
  }
  assert.equal(decodeChunks(chunks).payload.length, 5000);
});

test('out-of-order chunks still assemble', () => {
  const chunks = encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.alloc(2000, 7) });
  const shuffled = [...chunks].reverse();
  assert.equal(decodeChunks(shuffled).payload.length, 2000);
});

test('a missing chunk yields nothing, and the drop is reported', () => {
  const chunks = encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.alloc(2000, 7) });
  const assembler = new FrameAssembler();
  const partial = chunks.slice(1); // drop the first chunk
  let frame = null;
  for (const chunk of partial) frame = assembler.accept(chunk) ?? frame;
  assert.equal(frame, null);
  assert.throws(() => decodeChunks(partial), /incomplete frame/);
});

test('duplicate chunks do not complete a frame early', () => {
  const chunks = encodeFrame({ type: FRAME_TYPE.WS_DATA, payload: Buffer.alloc(1200, 3) });
  const assembler = new FrameAssembler();
  assert.equal(assembler.accept(chunks[0]), null);
  assert.equal(assembler.accept(chunks[0]), null, 'duplicate is ignored');
  assert.equal(assembler.accept(chunks[1]), null);
  const frame = assembler.accept(chunks[2]);
  assert.ok(frame !== null);
  assert.equal(frame.payload.length, 1200);
});

test('a frame interleaved into an unfinished one drops the first', () => {
  const a = encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.alloc(1500, 1) });
  const b = encodeFrame({ type: FRAME_TYPE.WS_DATA, payload: Buffer.alloc(1500, 2) });
  const assembler = new FrameAssembler();
  assert.equal(assembler.accept(a[0]), null);
  assert.equal(assembler.accept(b[0]), null, 'new frame type drops the pending one');
  const frame = decodeChunks(b);
  assert.equal(frame.type, FRAME_TYPE.WS_DATA);
  assert.ok(assembler.dropped.includes('interleaved-frame'));
});

test('a lying total length is rejected instead of returning a wrong payload', () => {
  const chunks = encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.alloc(100, 5) });
  chunks[0].writeUInt32BE(9999, 6); // header claims more than the chunk carries
  const assembler = new FrameAssembler();
  assert.equal(assembler.accept(chunks[0]), null);
  assert.ok(assembler.dropped.includes('length-mismatch'));
});

test('oversized announcements are refused before allocating', () => {
  const chunks = encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.alloc(100, 5) });
  chunks[0].writeUInt32BE(DEFAULT_MAX_FRAME_BYTES + 1, 6);
  const assembler = new FrameAssembler();
  assert.equal(assembler.accept(chunks[0]), null);
  assert.ok(assembler.dropped.includes('frame-too-large'));
});

test('bad magic and short chunks are dropped, not parsed', () => {
  const chunks = encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.from('x') });
  const corrupted = Buffer.from(chunks[0]);
  corrupted.write('XXXX', 0, 'ascii');
  const assembler = new FrameAssembler();
  assert.equal(assembler.accept(corrupted), null);
  assert.equal(assembler.accept(Buffer.from([1, 2, 3])), null);
  assert.deepEqual(assembler.dropped, ['bad-magic', 'short-chunk']);
});

test('encoding refuses impossible inputs instead of producing junk', () => {
  assert.throws(() => encodeFrame({ type: 70000, payload: Buffer.alloc(1) }), /type out of range/);
  assert.throws(() => encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.alloc(1), chunkSize: 10 }), /too small/);
  assert.throws(() => encodeFrame({ type: FRAME_TYPE.HTTP, payload: Buffer.alloc(DEFAULT_MAX_FRAME_BYTES + 1) }), /maxFrameBytes/);
});
