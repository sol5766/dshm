/**
 * WebRTC transport-level chunking.
 *
 * werift's SCTP `send()` blocks until a whole message is handed to the wire
 * through the slow-start congestion window, which stalls for large messages
 * when the peer is Chromium. To keep every DataChannel message small, large
 * binary messages are split and transparently reassembled on the other side.
 *
 * Short messages starting with RTCH are wrapped in one fragment to disambiguate
 * application bytes from a header. Legacy peers reserve that prefix instead.
 *
 * Frame layout:
 *
 *   [0..4)  magic  "RTCH"
 *   [4..8)  messageId  uint32
 *   [8..10) index      uint16
 *   [10..12) total     uint16
 *   [12..)  payload    up to RTC_CHUNK_PAYLOAD_BYTES
 */
export declare const RTC_CHUNK_MAGIC: Uint8Array<ArrayBuffer>;
export declare const RTC_CHUNK_HEADER_BYTES = 12;
export declare const RTC_CHUNK_PAYLOAD_BYTES: number;
export declare const RTC_CHUNK_MAX_MESSAGE_BYTES: number;
export type RtcFraming = 'escaped' | 'legacy';
export declare class RtcChunkCodec {
    private readonly framing;
    constructor(framing?: RtcFraming);
    private nextMessageId;
    private readonly assemblies;
    encode(data: Uint8Array): Uint8Array[];
    decode(frame: Uint8Array): Uint8Array | undefined;
    reset(): void;
    private pruneStale;
}
