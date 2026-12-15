import { z } from 'zod';
export const ATTENTION_SIGNAL_CAPABILITY = 'attention.signal.v1';
export const ATTENTION_INBOX_CAPABILITY = 'attention.inbox.v1';
export const PUSH_WAKE_CAPABILITY = 'push.wake.v1';
/** 128-bit random lowercase hex opaque token; strictly never a sessionId or free text. */
export const ATTENTION_TOKEN_PATTERN = /^[a-f0-9]{32}$/;
export const MAX_ATTENTION_COUNT = 99;
export const MAX_ATTENTION_ITEMS = 64;
export const MAX_ATTENTION_SUMMARY_CHARS = 120;
export const MAX_ATTENTION_TITLE_CHARS = 160;
export const attentionRpcMethods = [
    'attention.list',
    'attention.follow',
    'attention.unfollow',
    'attention.resolveToken',
    'attention.ackUnread',
];
export const attentionUrgentKinds = [
    'approval_needed',
    'question_needed',
    'turn_completed',
    'turn_failed',
    'clear',
];
export const attentionUrgencies = ['critical', 'normal', 'silent'];
const attentionCountSchema = z.number().int().min(0).max(MAX_ATTENTION_COUNT);
const nonNegativeSafeIntSchema = z.number().int().min(0).safe();
export const attentionTokenSchema = z.string().regex(ATTENTION_TOKEN_PATTERN);
/** Strict zero-plaintext schema: any extra/plaintext field fails closed. */
export const attentionDigestSchema = z.object({
    revision: nonNegativeSafeIntSchema,
    pendingApprovals: attentionCountSchema,
    pendingQuestions: attentionCountSchema,
    runningSessions: attentionCountSchema,
    completedUnread: attentionCountSchema,
    urgentKind: z.enum(attentionUrgentKinds).nullable(),
    urgency: z.enum(attentionUrgencies),
    attentionToken: attentionTokenSchema.optional(),
    updatedAt: nonNegativeSafeIntSchema,
}).strict();
export const hostAttentionSignalPayloadSchema = z.object({
    digest: attentionDigestSchema,
}).strict();
// ────────────────────────────────────────────────────────────────────────────
// Encrypted-tunnel-only Attention Inbox contracts (NEVER sent on Control WS)
// ────────────────────────────────────────────────────────────────────────────
export const attentionBackends = ['harness', 'codex', 'acp', 'ds-bot'];
export const attentionStatuses = [
    'waiting_approval',
    'waiting_question',
    'running',
    'failed_unread',
    'completed_unread',
];
export const attentionModes = ['agent', 'bot'];
export const attentionItemSchema = z.object({
    id: z.string().min(1).max(256),
    backend: z.enum(attentionBackends),
    acpAdapter: z.string().min(1).max(64).optional(),
    mode: z.enum(attentionModes),
    workspaceId: z.string().min(1).max(256).optional(),
    workspaceLabel: z.string().max(MAX_ATTENTION_TITLE_CHARS).optional(),
    sessionId: z.string().min(1).max(256),
    sessionTitle: z.string().max(MAX_ATTENTION_TITLE_CHARS),
    status: z.enum(attentionStatuses),
    summary: z.string().max(MAX_ATTENTION_SUMMARY_CHARS).optional(),
    detachedExpiresAt: nonNegativeSafeIntSchema.optional(),
    updatedAt: nonNegativeSafeIntSchema,
}).strict();
const attentionItemListSchema = z.array(attentionItemSchema).max(MAX_ATTENTION_ITEMS);
export const attentionListResultSchema = z.object({
    revision: nonNegativeSafeIntSchema,
    digest: attentionDigestSchema,
    items: attentionItemListSchema,
}).strict();
export const attentionFollowEventSchema = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('snapshot'),
        revision: nonNegativeSafeIntSchema,
        digest: attentionDigestSchema,
        items: attentionItemListSchema,
    }).strict(),
    z.object({
        type: z.literal('upsert'),
        revision: nonNegativeSafeIntSchema,
        digest: attentionDigestSchema,
        item: attentionItemSchema,
    }).strict(),
    z.object({
        type: z.literal('remove'),
        revision: nonNegativeSafeIntSchema,
        digest: attentionDigestSchema,
        itemId: z.string().min(1).max(256),
    }).strict(),
]);
export const attentionTargetSchema = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('session'),
        backend: z.enum(attentionBackends),
        acpAdapter: z.string().min(1).max(64).optional(),
        mode: z.enum(attentionModes),
        workspaceId: z.string().min(1).max(256).optional(),
        sessionId: z.string().min(1).max(256),
        itemId: z.string().min(1).max(256).optional(),
    }).strict(),
    z.object({
        kind: z.literal('inbox'),
    }).strict(),
]);
export const attentionFollowRequestSchema = z.object({
    enabled: z.boolean().optional(),
}).strict();
export const attentionResolveTokenRequestSchema = z.object({
    token: attentionTokenSchema,
}).strict();
export const attentionAckUnreadRequestSchema = z.object({
    itemIds: z.array(z.string().min(1).max(256)).max(MAX_ATTENTION_ITEMS),
}).strict();
export const attentionAckUnreadResultSchema = z.object({
    ok: z.literal(true),
    revision: nonNegativeSafeIntSchema,
}).strict();
const ATTENTION_STATUS_PRIORITY = {
    waiting_question: 0,
    waiting_approval: 1,
    running: 2,
    failed_unread: 3,
    completed_unread: 4,
};
/**
 * Deterministic priority comparator:
 * waiting_question (0) > waiting_approval (1) > running (2) > failed_unread (3) > completed_unread (4),
 * then updatedAt descending, then id lexical ascending.
 */
export function compareAttentionItems(a, b) {
    const priorityDiff = ATTENTION_STATUS_PRIORITY[a.status] - ATTENTION_STATUS_PRIORITY[b.status];
    if (priorityDiff !== 0)
        return priorityDiff;
    const updatedDiff = b.updatedAt - a.updatedAt;
    if (updatedDiff !== 0)
        return updatedDiff;
    if (a.id < b.id)
        return -1;
    if (a.id > b.id)
        return 1;
    return 0;
}
// ────────────────────────────────────────────────────────────────────────────
// Hosted Server Push Wake REST contracts (`push.wake.v1`)
// ────────────────────────────────────────────────────────────────────────────
export const pushTargetPlatforms = ['ios', 'android'];
export const pushEnvironments = ['production', 'sandbox'];
export const pushTargetRegistrationRequestSchema = z.object({
    platform: z.enum(pushTargetPlatforms),
    pushToken: z.string().min(1).max(4096),
    environment: z.enum(pushEnvironments).optional(),
    appId: z.string().min(1).max(128).optional(),
    locale: z.string().min(2).max(32).regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/).optional(),
}).strict();
export const liveActivityTokenRegistrationRequestSchema = z.object({
    activityPushToken: z.string().min(1).max(4096),
    pushToStartToken: z.string().min(1).max(4096).optional(),
    environment: z.enum(pushEnvironments).optional(),
    activityId: z.string().min(1).max(128).optional(),
}).strict();
//# sourceMappingURL=attention.js.map