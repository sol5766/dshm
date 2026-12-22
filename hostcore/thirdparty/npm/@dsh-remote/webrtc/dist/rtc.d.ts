import { RtcDataChannelTransport as CoreTransport, type RtcDataChannelTransportOptions as CoreOptions } from '@dsh-remote/p2p';
export * from '@dsh-remote/p2p';
export { RtcChunkCodec } from './rtc-chunking.js';
export declare const RTC_DATA_CHANNEL_LABEL = "dsh";
export type RtcDataChannelTransportOptions = Omit<CoreOptions, 'framing'>;
declare class DshRtcDataChannelTransport extends CoreTransport {
    constructor(options: RtcDataChannelTransportOptions);
}
export { DshRtcDataChannelTransport as RtcDataChannelTransport };
//# sourceMappingURL=rtc.d.ts.map