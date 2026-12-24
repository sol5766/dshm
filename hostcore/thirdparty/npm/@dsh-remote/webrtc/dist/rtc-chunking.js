import { RtcChunkCodec as CoreChunkCodec } from '@dsh-remote/p2p';
// The benchmark clients also import this codec directly to emulate existing peers.
export class RtcChunkCodec extends CoreChunkCodec {
    constructor() { super('legacy'); }
}
//# sourceMappingURL=rtc-chunking.js.map