// Only the Node conditional export can load native WebRTC. Browser bundles
// and consumers of the low-level transport don't need the optional backend.
import { connectLan } from './lan.js';
import { connect as server } from './connect-p2p.js';
import { RtcConnectError } from './rtc-data-channel.js';
import { generatePairKey } from './shared-key.js';
export * from './index.js';
export async function connect(options) {
    const open = options.mode === 'lan' ? connectLan : server;
    if (options.factory || options.signal?.aborted || typeof RTCPeerConnection !== 'undefined') {
        return open(options);
    }
    if (process.versions.electron !== undefined || process.env.ELECTRON_RUN_AS_NODE !== '1') {
        throw new RtcConnectError('RTC_UNAVAILABLE', 'Run standalone Node.js with ELECTRON_RUN_AS_NODE=1.');
    }
    // Keep the package optional even for Node consumers supplying their own factory.
    const backend = '@roamhq/wrtc';
    const { default: wrtc } = await import(backend).catch(() => {
        throw new RtcConnectError('RTC_UNAVAILABLE', 'Cannot load @roamhq/wrtc. Install it for your Node.js platform.');
    });
    return open({
        ...options,
        factory: {
            create: ({ iceServers }) => new wrtc.RTCPeerConnection({ iceServers }),
        },
    });
}
const dsHarnessRemote = { connect, generatePairKey };
export default dsHarnessRemote;
