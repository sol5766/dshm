import type { RtcDataChannelTransport, RtcRole } from './rtc-data-channel.js';
/** Generate a fresh 256-bit secret to share with one peer over a trusted channel. */
export declare function generatePairKey(): string;
export declare function pairingKey(secret: string | Uint8Array): Promise<{
    key: CryptoKey;
    roomId: string;
}>;
export interface Negotiation {
    role: RtcRole;
    sessionId: string;
    offer?: string;
    answer?: string;
}
export declare function authenticate(transport: Pick<RtcDataChannelTransport, 'connect' | 'send' | 'onMessage'>, key: CryptoKey, session: Negotiation, signal: AbortSignal, confirmReady?: boolean, onLanReady?: (queued: readonly Uint8Array[]) => void): Promise<void>;
