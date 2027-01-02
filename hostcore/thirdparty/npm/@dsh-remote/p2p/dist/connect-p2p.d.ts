import { type RtcPeerConnectionFactory } from './rtc-adapter.js';
import { RtcDataChannelTransport, type RtcSendOptions, type RtcSignal } from './rtc-data-channel.js';
import { type Negotiation } from './shared-key.js';
export interface ConnectOptions {
    /** Node-only LAN discovery, or server signaling (default). */
    mode?: 'lan' | 'server';
    /** Override the public signaling server at wss://share.r2049.cn/ws/v1/p2p. */
    host?: string;
    /** 32 cryptographically random bytes, raw or unpadded Base64URL. Supply your own or use generatePairKey(). */
    pairKey: string | Uint8Array;
    /** Register before either side can send application data. */
    onText?: (text: string) => void;
    /** Raw bytes, including UTF-8 bytes sent by send(string). */
    onMessage?: (data: Uint8Array) => void;
    /** Cancels pairing, including the wait for the other device. */
    signal?: AbortSignal;
    /** Overall deadline in ms (default 60 s). Zero waits indefinitely for a match only. */
    timeoutMs?: number;
    factory?: RtcPeerConnectionFactory;
}
export type Peer = Pick<RtcDataChannelTransport, 'onMessage' | 'close' | 'onClose' | 'onError' | 'getStats' | 'connectionDetails'> & {
    send(data: string | Uint8Array, options?: RtcSendOptions): Promise<void>;
    onText(handler: (text: string) => void): () => void;
};
export declare function asPeer(transport: RtcDataChannelTransport): Peer;
export declare function checkSignal(session: Negotiation, frame: RtcSignal, outgoing: boolean): void;
/** Match two key holders and authenticate their direct WebRTC channel before use. */
export declare function connect(options: ConnectOptions): Promise<Peer>;
