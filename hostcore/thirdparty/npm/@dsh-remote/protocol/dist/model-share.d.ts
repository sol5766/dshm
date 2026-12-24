/**
 * [model-sharing] Wire contract for the cross-device model lending feature.
 *
 * All of this lives inside the existing ds-harness-remote Noise-encrypted
 * channel: the method names below are added to the Host RPC allowlist and the
 * capability is added to HOST_CAPABILITIES. Nothing here decrypts, proxies or
 * re-implements transport.
 */
import { z } from 'zod';
/**
 * The channel limit this feature sizes against.
 *
 * Mirrors `NEGOTIATED_SECURE_MESSAGE_BYTES` in the protocol index. It is
 * restated rather than imported because `index.ts` imports this module, so a
 * reverse import would create a cycle; a unit test pins the two together.
 */
export declare const MODEL_SHARE_CHANNEL_MESSAGE_BYTES: number;
/** Host capability announced through `harness.transport.describe`. */
export declare const MODEL_SHARE_CAPABILITY = "model.share.v1";
/**
 * Base64 ceiling for one attached image.
 *
 * A `model.share.attach` call is a normal encrypted RPC, so its bound is the
 * channel's message limit — and that is not the 4 MiB default: both sides
 * negotiate `NEGOTIATED_SECURE_MESSAGE_BYTES` (16 MiB) through the
 * `remote.secure.16m.v1` capability during connection setup, which already
 * happens for the borrowed transport.
 *
 * Base64 expands by 4/3 and the JSON envelope adds some overhead, so the payload
 * limit leaves headroom rather than letting the transport reject an image the
 * Host would have accepted. It is expressed against the negotiated channel size
 * instead of a hand-picked number so raising that later raises this with it.
 *
 * The 4 MiB default only applies before negotiation; every borrowed transport
 * negotiates 16 MiB during connection setup.
 */
export declare const MODEL_SHARE_ATTACH_MAX_BASE64: number;
/**
 * Raw-byte ceiling for one attached image, before base64 expansion.
 *
 * Derived from the base64 limit so the sender can reject an over-size image with
 * a specific message instead of letting the transport fail with a generic one.
 */
export declare const MODEL_SHARE_ATTACH_MAX_BYTES: number;
/**
 * Raw-byte ceiling for all images registered to one stream.
 *
 * The per-image limit bounds one call; this bounds the sum, because a message
 * may legitimately carry several pictures and each arrives in its own
 * `model.share.attach`. Both ends enforce it: the borrower refuses to send past
 * it, and the Host refuses to hold past it. The whole call fails rather than
 * dropping pictures, so a user never believes an image was seen when it was not.
 */
export declare const MODEL_SHARE_ATTACH_MAX_TOTAL_BYTES: number;
/**
 * Codes this feature originates itself.
 *
 * Provider failures are *not* classified: their own code is forwarded as-is
 * (see `modelShareFailureSchema`). Only the two below are produced by the
 * sharing layer — a generic failure fallback and the stream-buffer limit, which
 * is a property of this transport rather than a provider answer.
 */
export declare const MODEL_SHARE_FAILURE_CODES: {
    readonly FAILED: "MODEL_SHARE_HOST_FAILED";
    readonly BUFFER_LIMIT: "MODEL_SHARE_BUFFER_LIMIT";
};
/** RPC method names understood by the Host router. */
export declare const MODEL_SHARE_METHODS: readonly ["model.share.list", "model.share.open", "model.share.chunk", "model.share.close", "model.share.attach"];
export type ModelShareMethod = (typeof MODEL_SHARE_METHODS)[number];
/**
 * `model.share.attach` — register one image with the Host for a single call.
 *
 * Image attachment ids are opaque handles into one machine's attachment store,
 * so a borrower cannot cite its own copy in a request this Host executes. The
 * bytes are sent instead, held in memory for the duration of one stream, and
 * released when that stream ends.
 *
 * `streamId` scopes the bytes to one call: the Host keeps them only while that
 * stream is active, which is what makes concurrent borrowed calls independent
 * and keeps the lending machine from accumulating copies.
 *
 * `data` is base64 on the wire; the limit mirrors what one encrypted message can
 * carry, so an image that fits a normal plugin call fits here too.
 */
export declare const attachRequestSchema: z.ZodObject<{
    streamId: z.ZodString;
    attachmentId: z.ZodString;
    mediaType: z.ZodEnum<{
        "image/png": "image/png";
        "image/jpeg": "image/jpeg";
        "image/webp": "image/webp";
        "image/gif": "image/gif";
    }>;
    data: z.ZodString;
}, z.core.$strict>;
/**
 * Acknowledges registration: the same id the borrower sent.
 *
 * No metadata comes back because the Host does not normalize the image. Bytes
 * travel unchanged and the provider's resize ladder runs when the request is
 * built, so the borrower's own `mediaType`/`bytes`/`width`/`height` still
 * describe exactly what was sent.
 */
export declare const attachResponseSchema: z.ZodObject<{
    attachmentId: z.ZodString;
}, z.core.$strict>;
export type AttachRequest = z.infer<typeof attachRequestSchema>;
/**
 * One model the Host is willing to lend. `provider`/`model` are Host-local
 * identifiers; the borrowing side never learns anything about how the Host
 * authenticates to that provider.
 */
export declare const sharedModelSchema: z.ZodObject<{
    id: z.ZodString;
    provider: z.ZodString;
    model: z.ZodString;
    name: z.ZodString;
    contextWindow: z.ZodOptional<z.ZodNumber>;
    maxTokens: z.ZodOptional<z.ZodNumber>;
    reasoningEfforts: z.ZodOptional<z.ZodArray<z.ZodString>>;
    inputModalities: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        image: "image";
        text: "text";
    }>>>;
}, z.core.$strict>;
export type SharedModel = z.infer<typeof sharedModelSchema>;
/** `model.share.list` — no parameters. */
export declare const listRequestSchema: z.ZodObject<{}, z.core.$strict>;
/**
 * `model.share.open` — start one streamed inference on the Host.
 *
 * The request carries only model identity and messages. There is deliberately
 * no provider credential, endpoint or header field here: the Host always uses
 * its own configured route.
 */
export declare const openRequestSchema: z.ZodObject<{
    modelId: z.ZodString;
    streamId: z.ZodString;
    messages: z.ZodArray<z.ZodUnknown>;
    system: z.ZodOptional<z.ZodString>;
    tools: z.ZodOptional<z.ZodArray<z.ZodUnknown>>;
    temperature: z.ZodOptional<z.ZodNumber>;
    maxTokens: z.ZodOptional<z.ZodNumber>;
    stop: z.ZodOptional<z.ZodArray<z.ZodString>>;
    reasoningEffort: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type OpenRequest = z.infer<typeof openRequestSchema>;
/** `model.share.chunk` — pull the next batch of chunks for a stream. */
export declare const chunkRequestSchema: z.ZodObject<{
    streamId: z.ZodString;
    waitMs: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export type ChunkRequest = z.infer<typeof chunkRequestSchema>;
/** `model.share.close` — cancel a stream and release Host resources. */
export declare const closeRequestSchema: z.ZodObject<{
    streamId: z.ZodString;
}, z.core.$strict>;
export type CloseRequest = z.infer<typeof closeRequestSchema>;
export declare const modelShareListResponseSchema: z.ZodObject<{
    enabled: z.ZodBoolean;
    models: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        provider: z.ZodString;
        model: z.ZodString;
        name: z.ZodString;
        contextWindow: z.ZodOptional<z.ZodNumber>;
        maxTokens: z.ZodOptional<z.ZodNumber>;
        reasoningEfforts: z.ZodOptional<z.ZodArray<z.ZodString>>;
        inputModalities: z.ZodOptional<z.ZodArray<z.ZodEnum<{
            image: "image";
            text: "text";
        }>>>;
    }, z.core.$strict>>;
    incomplete: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export declare const modelShareOpenResponseSchema: z.ZodObject<{
    streamId: z.ZodString;
}, z.core.$strict>;
/**
 * Length bounds shared by the wire schema and the sender.
 *
 * The Host applies these before sending so a long provider string is truncated
 * rather than making the borrower's response parse fail — which would surface
 * the whole stream as a transport error.
 */
export declare const MODEL_SHARE_FAILURE_LIMITS: {
    readonly code: 128;
    readonly message: 4096;
    readonly requestId: 256;
};
/**
 * A provider failure forwarded across the channel.
 *
 * Field-for-field the shape of the runtime's `LlmFailure`, because the borrower
 * hands this back to its own call path and DSH acts on more than the code and
 * message: `IMAGE_OFFLOAD_REQUIRED` + `offloadImages` drives automatic image
 * offload and retry, `providerRetryAfterMs` drives backoff, and `status` and
 * `requestId` are diagnostics. Dropping any of them here would make a borrowed
 * call behave differently from a local one.
 *
 * Bounds mirror the runtime's own validation so a malformed value is rejected
 * at the boundary rather than silently forwarded.
 */
export declare const modelShareFailureSchema: z.ZodObject<{
    code: z.ZodString;
    message: z.ZodString;
    status: z.ZodOptional<z.ZodNumber>;
    providerRetryAfterMs: z.ZodOptional<z.ZodNumber>;
    requestId: z.ZodOptional<z.ZodString>;
    offloadImages: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export type ModelShareFailure = z.infer<typeof modelShareFailureSchema>;
export declare const modelShareChunkResponseSchema: z.ZodObject<{
    streamId: z.ZodString;
    chunks: z.ZodArray<z.ZodUnknown>;
    done: z.ZodBoolean;
    finished: z.ZodOptional<z.ZodObject<{
        reason: z.ZodString;
        failure: z.ZodOptional<z.ZodObject<{
            code: z.ZodString;
            message: z.ZodString;
            status: z.ZodOptional<z.ZodNumber>;
            providerRetryAfterMs: z.ZodOptional<z.ZodNumber>;
            requestId: z.ZodOptional<z.ZodString>;
            offloadImages: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export declare const modelShareCloseResponseSchema: z.ZodObject<{
    closed: z.ZodBoolean;
}, z.core.$strict>;
/** Host sharing policy as reported to a borrower peer. */
export interface LendingPolicyView {
    enabled: boolean;
    /** Models this peer may use. */
    models: readonly SharedModel[];
    /**
     * True when at least one provider catalog could not be read, so `models` is
     * not a definitive answer. Borrowers keep their current provider and any live
     * stream in this case instead of withdrawing.
     */
    incomplete?: boolean;
}
export interface ChunkBatch {
    streamId: string;
    /** Serialized StreamChunk values, opaque to the Host. */
    chunks: readonly unknown[];
    /** False when the long-poll expired without new chunks. */
    done: boolean;
    /** Terminal reason when the stream has ended. */
    finished?: {
        reason: string;
        failure?: {
            code: string;
            message: string;
        };
    };
}
//# sourceMappingURL=model-share.d.ts.map