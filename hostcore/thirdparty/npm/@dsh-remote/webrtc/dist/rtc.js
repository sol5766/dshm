import { RtcDataChannelTransport as CoreTransport, } from '@dsh-remote/p2p';
export * from '@dsh-remote/p2p';
export { RtcChunkCodec } from './rtc-chunking.js';
// DSH v1 peers expect this label and reject single-fragment RTCH envelopes.
export const RTC_DATA_CHANNEL_LABEL = 'dsh';
class DshRtcDataChannelTransport extends CoreTransport {
    constructor(options) {
        super({ ...options, channelLabel: options.channelLabel ?? RTC_DATA_CHANNEL_LABEL, framing: 'legacy' });
    }
}
export { DshRtcDataChannelTransport as RtcDataChannelTransport };
//# sourceMappingURL=rtc.js.map