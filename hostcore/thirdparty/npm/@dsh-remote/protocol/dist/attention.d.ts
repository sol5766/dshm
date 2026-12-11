import { z } from 'zod';
export declare const ATTENTION_SIGNAL_CAPABILITY: "attention.signal.v1";
export declare const ATTENTION_INBOX_CAPABILITY: "attention.inbox.v1";
export declare const PUSH_WAKE_CAPABILITY: "push.wake.v1";
/** 128-bit random lowercase hex opaque token; strictly never a sessionId or free text. */
export declare const ATTENTION_TOKEN_PATTERN: RegExp;
export declare const MAX_ATTENTION_COUNT = 99;
export declare const MAX_ATTENTION_ITEMS = 64;
export declare const MAX_ATTENTION_SUMMARY_CHARS = 120;
export declare const MAX_ATTENTION_TITLE_CHARS = 160;
export declare const attentionRpcMethods: readonly ["attention.list", "attention.follow", "attention.unfollow", "attention.resolveToken", "attention.ackUnread"];
export declare const attentionUrgentKinds: readonly ["approval_needed", "question_needed", "turn_completed", "turn_failed", "clear"];
export type AttentionUrgentKind = typeof attentionUrgentKinds[number];
export declare const attentionUrgencies: readonly ["critical", "normal", "silent"];
export type AttentionUrgency = typeof attentionUrgencies[number];
/**
 * Zero-plaintext attention summary permitted on the Control WebSocket,
 * `/api/v1/devices`, `/presence`, optional blind webhooks, and APNs/FCM wake payloads.
 */
export interface AttentionDigest {
    revision: number;
    pendingApprovals: number;
    pendingQuestions: number;
    runningSessions: number;
    completedUnread: number;
    urgentKind: AttentionUrgentKind | null;
    urgency: AttentionUrgency;
    attentionToken?: string;
    updatedAt: number;
}
export interface HostAttentionSignalPayload {
    digest: AttentionDigest;
}
export declare const attentionTokenSchema: z.ZodString;
/** Strict zero-plaintext schema: any extra/plaintext field fails closed. */
export declare const attentionDigestSchema: z.ZodType<AttentionDigest>;
export declare const hostAttentionSignalPayloadSchema: z.ZodType<HostAttentionSignalPayload>;
export declare const attentionBackends: readonly ["harness", "codex", "acp", "ds-bot"];
export type AttentionBackend = typeof attentionBackends[number];
export declare const attentionStatuses: readonly ["waiting_approval", "waiting_question", "running", "failed_unread", "completed_unread"];
export type AttentionStatus = typeof attentionStatuses[number];
export declare const attentionModes: readonly ["agent", "bot"];
export type AttentionMode = typeof attentionModes[number];
export interface AttentionItem {
    id: string;
    backend: AttentionBackend;
    acpAdapter?: string;
    mode: AttentionMode;
    workspaceId?: string;
    workspaceLabel?: string;
    sessionId: string;
    sessionTitle: string;
    status: AttentionStatus;
    summary?: string;
    detachedExpiresAt?: number;
    updatedAt: number;
}
export interface AttentionListResult {
    revision: number;
    digest: AttentionDigest;
    items: AttentionItem[];
}
export type AttentionFollowEvent = {
    type: 'snapshot';
    revision: number;
    digest: AttentionDigest;
    items: AttentionItem[];
} | {
    type: 'upsert';
    revision: number;
    digest: AttentionDigest;
    item: AttentionItem;
} | {
    type: 'remove';
    revision: number;
    digest: AttentionDigest;
    itemId: string;
};
export type AttentionTarget = {
    kind: 'session';
    backend: AttentionBackend;
    acpAdapter?: string;
    mode: AttentionMode;
    workspaceId?: string;
    sessionId: string;
    itemId?: string;
} | {
    kind: 'inbox';
};
export interface AttentionFollowRequest {
    enabled?: boolean;
}
export interface AttentionAckUnreadRequest {
    itemIds: string[];
}
export interface AttentionAckUnreadResult {
    ok: true;
    revision: number;
}
export interface AttentionResolveTokenRequest {
    token: string;
}
export declare const attentionItemSchema: z.ZodType<AttentionItem>;
export declare const attentionListResultSchema: z.ZodType<AttentionListResult>;
export declare const attentionFollowEventSchema: z.ZodType<AttentionFollowEvent>;
export declare const attentionTargetSchema: z.ZodType<AttentionTarget>;
export declare const attentionFollowRequestSchema: z.ZodType<AttentionFollowRequest>;
export declare const attentionResolveTokenRequestSchema: z.ZodType<AttentionResolveTokenRequest>;
export declare const attentionAckUnreadRequestSchema: z.ZodType<AttentionAckUnreadRequest>;
export declare const attentionAckUnreadResultSchema: z.ZodType<AttentionAckUnreadResult>;
/**
 * Deterministic priority comparator:
 * waiting_question (0) > waiting_approval (1) > running (2) > failed_unread (3) > completed_unread (4),
 * then updatedAt descending, then id lexical ascending.
 */
export declare function compareAttentionItems(a: Pick<AttentionItem, 'status' | 'updatedAt' | 'id'>, b: Pick<AttentionItem, 'status' | 'updatedAt' | 'id'>): number;
export declare const pushTargetPlatforms: readonly ["ios", "android"];
export type PushTargetPlatform = typeof pushTargetPlatforms[number];
export declare const pushEnvironments: readonly ["production", "sandbox"];
export type PushEnvironment = typeof pushEnvironments[number];
export interface PushTargetRegistrationRequest {
    platform: PushTargetPlatform;
    pushToken: string;
    environment?: PushEnvironment;
    appId?: string;
    locale?: string;
}
export interface LiveActivityTokenRegistrationRequest {
    activityPushToken: string;
    pushToStartToken?: string;
    environment?: PushEnvironment;
    activityId?: string;
}
export declare const pushTargetRegistrationRequestSchema: z.ZodType<PushTargetRegistrationRequest>;
export declare const liveActivityTokenRegistrationRequestSchema: z.ZodType<LiveActivityTokenRegistrationRequest>;
//# sourceMappingURL=attention.d.ts.map