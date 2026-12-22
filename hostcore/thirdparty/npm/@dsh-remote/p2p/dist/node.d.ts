import { type ConnectOptions, type Peer } from './connect-p2p.js';
import { generatePairKey } from './shared-key.js';
export * from './index.js';
export declare function connect(options: ConnectOptions): Promise<Peer>;
declare const dsHarnessRemote: {
    readonly connect: typeof connect;
    readonly generatePairKey: typeof generatePairKey;
};
export default dsHarnessRemote;
