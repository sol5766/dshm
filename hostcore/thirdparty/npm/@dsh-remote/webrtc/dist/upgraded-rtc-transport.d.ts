import { type TransportStats } from '@dsh-remote/protocol';
import { RtcDataChannelTransport, type RtcConnectionDetails, type RtcPathMode, type RtcSelectedTransport } from './rtc-data-channel.js';
import type { RemoteTransport } from './transport.js';
export interface SequencedOutboundTransport extends RemoteTransport {
    readonly isSequencedUpgradeLeg: true;
    readonly mode: RtcPathMode;
    readonly selectedTransport: RtcSelectedTransport;
    sendSequenced(counter: number, ciphertext: Uint8Array): Promise<void>;
    onSequencedMessage(cb: (counter: number, ciphertext: Uint8Array) => void): () => void;
    connectionDetails(): Promise<RtcConnectionDetails>;
}
export declare function isSequencedOutboundTransport(value: RemoteTransport): value is SequencedOutboundTransport;
export declare class UpgradedRtcDataChannelTransport implements SequencedOutboundTransport {
    readonly rtc: RtcDataChannelTransport;
    readonly isSequencedUpgradeLeg: true;
    private readonly sequencedHandlers;
    private readonly plainHandlers;
    private readonly closeHandlers;
    private unsubscribeMessage?;
    private unsubscribeClose?;
    private unsubscribeError?;
    private closed;
    private currentModeValue;
    private currentSelectedValue;
    constructor(rtc: RtcDataChannelTransport, mode: RtcPathMode, selectedTransport: RtcSelectedTransport);
    connect(): Promise<void>;
    send(_data: Uint8Array): Promise<void>;
    sendSequenced(counter: number, ciphertext: Uint8Array): Promise<void>;
    onSequencedMessage(cb: (counter: number, ciphertext: Uint8Array) => void): () => void;
    onMessage(cb: (data: Uint8Array) => void): () => void;
    onClose(cb: (error?: Error) => void): () => void;
    close(reason?: Error): Promise<void>;
    get mode(): RtcPathMode;
    get selectedTransport(): RtcSelectedTransport;
    updateMode(mode: RtcPathMode, selectedTransport: RtcSelectedTransport): void;
    getStats(): TransportStats;
    connectionDetails(): Promise<RtcConnectionDetails>;
    private emitClose;
}
//# sourceMappingURL=upgraded-rtc-transport.d.ts.map