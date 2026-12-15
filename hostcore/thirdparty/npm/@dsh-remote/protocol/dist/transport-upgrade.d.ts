import { z } from 'zod';
export declare const TRANSPORT_UPGRADE_CAPABILITY: "remote.transport.upgrade.v1";
export declare const TRANSPORT_UPGRADE_METHODS: readonly ["remote.transport.upgrade.offer", "remote.transport.upgrade.ice", "remote.transport.upgrade.activate", "remote.transport.upgrade.drain", "remote.transport.upgrade.abort"];
export declare const UPGRADE_SEQUENCE_HEADER_BYTES = 12;
export declare const MAX_REORDER_BUFFERED_FRAMES = 256;
export declare const MAX_REORDER_BUFFERED_BYTES: number;
export declare const DEFAULT_REORDER_GAP_TIMEOUT_MS = 5000;
/** Strictly exceeds the 6s activate RPC timeout + 5s reorder window so slow Relay frames are not dropped mid-drain. */
export declare const DEFAULT_PREVIOUS_LEG_DRAIN_MS = 12000;
export declare const transportUpgradeCandidateSchema: z.ZodObject<{
    candidate: z.ZodOptional<z.ZodString>;
    sdpMid: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    sdpMLineIndex: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    usernameFragment: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, z.core.$strict>;
export declare const transportUpgradeOfferSchema: z.ZodObject<{
    attemptId: z.ZodString;
    sdp: z.ZodString;
}, z.core.$strict>;
export declare const transportUpgradeIceSchema: z.ZodObject<{
    attemptId: z.ZodString;
    candidate: z.ZodObject<{
        candidate: z.ZodOptional<z.ZodString>;
        sdpMid: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        sdpMLineIndex: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        usernameFragment: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strict>;
}, z.core.$strict>;
export declare const transportUpgradeActivateSchema: z.ZodObject<{
    attemptId: z.ZodString;
    transport: z.ZodOptional<z.ZodEnum<{
        lan: "lan";
        p2p: "p2p";
        turn: "turn";
    }>>;
    previousLegEndCounter: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export declare const transportUpgradeDrainSchema: z.ZodObject<{
    attemptId: z.ZodString;
    previousLegEndCounter: z.ZodNumber;
}, z.core.$strict>;
export declare const transportUpgradeAbortSchema: z.ZodObject<{
    attemptId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type TransportTier = 'Relay' | 'TURN' | 'P2P' | 'LAN';
export declare function transportTierRank(mode: TransportTier | undefined): number;
export declare function wireFromTransportTier(mode: 'LAN' | 'P2P' | 'TURN'): 'lan' | 'p2p' | 'turn';
export declare function wrapUpgradedTransportFrame(counter: number, ciphertext: Uint8Array): Uint8Array;
export declare function unwrapUpgradedTransportFrame(frame: Uint8Array): {
    counter: number;
    ciphertext: Uint8Array;
};
/**
 * Bounded out-of-order ciphertext reorder buffer for cross-leg Noise switchovers.
 * Enforces strict frame count, byte budget, and gap deadline limits.
 */
export declare class SequencedCiphertextReorderBuffer {
    private readonly options;
    private readonly pending;
    private bufferedBytes;
    private gapTimer?;
    private gapCounter?;
    constructor(options: {
        maxFrames?: number;
        maxBytes?: number;
        gapTimeoutMs?: number;
        onGapTimeout: (missingCounter: number) => void;
    });
    get size(): number;
    get bytes(): number;
    push(counter: number, expectedCounter: number, ciphertext: Uint8Array): void;
    takeNext(expectedCounter: number): Uint8Array | undefined;
    onExpectedAdvanced(nextExpectedCounter: number): void;
    clear(): void;
    private armGapTimer;
    private clearGapTimer;
}
//# sourceMappingURL=transport-upgrade.d.ts.map