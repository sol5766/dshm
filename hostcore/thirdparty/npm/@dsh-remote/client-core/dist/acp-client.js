import { compactPageBoundary, imageFrameReceiver } from '@dsh-remote/protocol';
import { isImageBase64 } from './inline-image.js';
import { ACP_FORK_MESSAGE_CAPABILITY, ACP_HISTORY_PAGE_CAPABILITY, ACP_SESSION_TOOLS_CAPABILITY, AGENT_ACP_TRANSFER_CHUNK_BYTES, MAX_AGENT_ACP_TRANSFER_BYTES, } from '@dsh-remote/protocol';
import { createRemoteId, RemoteGatewayError } from './remote-gateway.js';
const REPLAYABLE_WORKSPACE_READS = new Set([
    'workspaceFiles/list', 'workspaceFiles/stat', 'workspaceFiles/read', 'workspaceFiles/readBytes', 'workspaceFiles/readAll',
]);
/**
 * `session/prompt` blocks until the upstream turn finishes. Keep this well above
 * the default RemoteClientCore timeout (Android uses ~35s for ApiProxy).
 */
export const ACP_PROMPT_RPC_TIMEOUT_MS = 10 * 60_000;
/**
 * Replaying or loading long ACP sessions (especially OpenCode SQLite transcripts)
 * runs with up to 20s process start + 120s Host `session/load` budget; keep the
 * client RPC timeout above the combined Host budget.
 */
export const ACP_HISTORY_RPC_TIMEOUT_MS = 150_000;
/** A session mutation can reload the session and then issue two upstream requests. */
export const ACP_RELOAD_MUTATION_RPC_TIMEOUT_MS = 270_000;
const STRICT_CATALOG_BACKENDS = new Set(['antigravity', 'pi', 'claude', 'hermes', 'kimi', 'copilot']);
/** Shared Web/Android client for the generic Agent ACP domain in Remote. */
export class AgentAcpClient {
    core;
    capabilities;
    constructor(core, capabilities = []) {
        this.core = core;
        this.capabilities = capabilities;
    }
    updateCapabilities(capabilities) {
        this.capabilities = capabilities;
    }
    supportsArchive(backend) {
        return backend === 'opencode' && this.capabilities.includes('agent.acp.opencode.archive.v1');
    }
    supportsSessionListPagination() {
        return this.capabilities.includes(ACP_SESSION_TOOLS_CAPABILITY);
    }
    supportsHistoryPagination() {
        return this.capabilities.includes(ACP_HISTORY_PAGE_CAPABILITY);
    }
    supportsMessageFork() {
        return this.capabilities.includes(ACP_FORK_MESSAGE_CAPABILITY);
    }
    onSessionArchived(handler) {
        return this.core.onEvent(event => {
            if (event.event === 'agent.acp.catalog.changed' && isRecord(event.data) && event.data.backend === 'opencode'
                && event.data.archived === true && typeof event.data.sessionId === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(event.data.sessionId))
                handler(event.data);
        });
    }
    async archiveSession(sessionId, backend, signal) {
        if (!this.supportsArchive(backend))
            throw new RemoteGatewayError('OPENCODE_ARCHIVE_UNAVAILABLE', 'Update the Host plugin to support OpenCode native archiving.');
        const result = await this.call('dsh/sessionArchive', { sessionId, backend }, signal);
        if (!isRecord(result) || result.backend !== backend || result.sessionId !== sessionId || result.archived !== true)
            throw new RemoteGatewayError('INVALID_RESPONSE', 'OpenCode did not confirm the session archive state.');
        return result;
    }
    async call(method, params = {}, signal) {
        return this.core.rpc('agent.acp.call', { method, params }, signal, rpcTimeoutForMethod(method));
    }
    async initialize(params = {}, signal) {
        return this.call('initialize', params, signal);
    }
    async respond(requestHandle, decision, result, signal) {
        return this.core.rpc('agent.acp.respond', {
            requestHandle,
            decision,
            ...(result === undefined ? {} : { result }),
        }, signal);
    }
    async sessionModels(sessionId, backend, signal) {
        return this.call('dsh/sessionModels', { sessionId, backend }, signal);
    }
    async selectModel(sessionId, backend, selection, signal) {
        if (selection.provider !== backend)
            throw new RemoteGatewayError('INVALID_MESSAGE', 'The model provider does not match the ACP backend.');
        if (backend === 'antigravity' && !this.capabilities.includes('agent.acp.antigravity.model-load.v1')) {
            await this.call('session/load', { sessionId, backend }, signal);
        }
        const result = await this.call('dsh/selectModel', { sessionId, backend, model: selection.model,
            ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }) }, signal);
        if (!isRecord(result) || !isRecord(result.selected) || result.selected.provider !== backend || typeof result.selected.model !== 'string') {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP did not confirm the selected model.');
        }
        return result.selected;
    }
    async sessionModes(sessionId, backend, signal) {
        const result = await this.call('dsh/sessionModes', { sessionId, backend }, signal);
        if (!isRecord(result) || !Array.isArray(result.availableModes)) {
            return { availableModes: [] };
        }
        return {
            ...(typeof result.currentModeId === 'string' ? { currentModeId: result.currentModeId } : {}),
            availableModes: result.availableModes.flatMap(item => (isRecord(item) && typeof item.id === 'string' && typeof item.name === 'string'
                ? [{ id: item.id, name: item.name, ...(typeof item.description === 'string' ? { description: item.description } : {}) }]
                : [])),
        };
    }
    async setMode(sessionId, backend, modeId, signal) {
        const result = await this.call('session/set_mode', { sessionId, backend, modeId }, signal);
        return isRecord(result) && typeof result.currentModeId === 'string' ? { currentModeId: result.currentModeId } : { currentModeId: modeId };
    }
    async sessionCommands(sessionId, backend, signal) {
        const result = await this.call('dsh/sessionCommands', { sessionId, backend }, signal);
        if (!isRecord(result) || !Array.isArray(result.commands))
            return [];
        return result.commands.flatMap(item => (isRecord(item) && typeof item.name === 'string'
            ? [{
                    name: item.name,
                    ...(typeof item.description === 'string' ? { description: item.description } : {}),
                    ...(isRecord(item.input) && typeof item.input.hint === 'string' ? { input: { hint: item.input.hint } } : {}),
                }]
            : []));
    }
    async forkSession(sessionId, backend, signal, options) {
        let messageId;
        if (options?.messageId !== undefined) {
            const trimmed = options.messageId.trim();
            if (trimmed.length === 0 || trimmed.length > 256 || /[\r\n\0]/u.test(trimmed)) {
                throw new RemoteGatewayError('INVALID_MESSAGE', 'ACP session/fork messageId must be a non-empty single-line identifier.');
            }
            messageId = trimmed;
        }
        const result = await this.call('session/fork', {
            sessionId,
            backend,
            ...(messageId !== undefined ? { messageId } : {}),
        }, signal);
        const forkedId = readString(result, 'sessionId');
        if (forkedId === undefined)
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP session/fork did not return sessionId.');
        return { sessionId: forkedId };
    }
    async renameSession(sessionId, backend, title, signal) {
        const trimmed = title.trim();
        if (!trimmed)
            throw new RemoteGatewayError('INVALID_MESSAGE', 'The session title must not be empty.');
        const result = await this.call('dsh/sessionRename', { backend, sessionId, title: trimmed }, signal);
        const confirmedTitle = readString(result, 'title');
        if (confirmedTitle === undefined || confirmedTitle.trim().length === 0) {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP did not confirm the renamed session title.');
        }
        return { sessionId: readString(result, 'sessionId') ?? sessionId, title: confirmedTitle };
    }
    async createWorkspace(path, backend, title, signal) {
        const result = await this.call('dsh/workspaceCreate', { backend, path, ...(title ? { title } : {}) }, signal);
        if (!isRecord(result) || typeof result.path !== 'string') {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP workspace creation failed.');
        }
        return result;
    }
    async renameWorkspace(path, backend, title, signal) {
        const result = await this.call('dsh/workspaceRename', { backend, path, title }, signal);
        if (!isRecord(result) || typeof result.path !== 'string') {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP workspace rename failed.');
        }
        return result;
    }
    async deleteWorkspace(path, backend, signal) {
        await this.call('dsh/workspaceDelete', { backend, path }, signal);
    }
    async reorderWorkspaces(backend, paths, signal) {
        const result = await this.call('dsh/workspaceReorder', { backend, paths }, signal);
        if (!isRecord(result) || !Array.isArray(result.paths) || !result.paths.every(item => typeof item === 'string')) {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP did not confirm the workspace order.');
        }
        return result.paths;
    }
    async pinSession(sessionId, backend, signal) {
        const result = await this.call('dsh/sessionPin', { backend, sessionId }, signal);
        return isRecord(result) && Array.isArray(result.pinnedSessionIds)
            ? result.pinnedSessionIds.filter((item) => typeof item === 'string')
            : [];
    }
    async unpinSession(sessionId, backend, signal) {
        const result = await this.call('dsh/sessionUnpin', { backend, sessionId }, signal);
        return isRecord(result) && Array.isArray(result.pinnedSessionIds)
            ? result.pinnedSessionIds.filter((item) => typeof item === 'string')
            : [];
    }
    async selectPermission(sessionId, backend, preset, signal) {
        return this.call('dsh/selectPermission', { sessionId, backend, preset }, signal);
    }
    async workspaceToolCall(sessionId, backend, endpoint, args, signal) {
        const params = { sessionId, backend, endpoint, args };
        try {
            return await this.call('dsh/toolCall', params, signal);
        }
        catch (error) {
            if (!REPLAYABLE_WORKSPACE_READS.has(endpoint) || !(error instanceof Error) || !('code' in error)
                || error.code !== 'RESPONSE_TOO_LARGE' || signal?.aborted)
                throw error;
            return this.transferCall('dsh/toolCall', params, signal);
        }
    }
    async listWorkspaces(backend, signal) {
        const strict = backend !== undefined && STRICT_CATALOG_BACKENDS.has(backend);
        const result = await this.call('dsh/workspaceList', {
            ...(backend === undefined ? {} : { backend }),
        }, signal).catch(error => {
            if (strict)
                throw error;
            return [];
        });
        if (strict && !Array.isArray(result)) {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP workspace catalog is invalid.');
        }
        return Array.isArray(result) ? result : [];
    }
    async listSessions(path, backend, limit, signal) {
        const strict = backend !== undefined && STRICT_CATALOG_BACKENDS.has(backend);
        const result = await this.call('dsh/sessionList', {
            path,
            ...(backend === undefined ? {} : { backend }),
            ...(limit === undefined ? {} : { limit }),
        }, signal).catch(error => {
            if (strict)
                throw error;
            return { items: [] };
        });
        if (strict && (!isRecord(result) || !Array.isArray(result.items))) {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP session catalog is invalid.');
        }
        return isRecord(result) && Array.isArray(result.items) ? result.items : [];
    }
    async loadSessionHistory(sessionId, backend, signal) {
        const details = await this.loadSessionDetails(sessionId, backend, signal);
        return details.events;
    }
    async loadSessionDetails(sessionId, backend, signal, options) {
        // Legacy callers and Cursor can connect to Hosts without a history reader.
        const strictHistoryBackend = backend !== undefined && backend !== 'cursor';
        const pageParams = this.supportsHistoryPagination?.() && options
            ? {
                ...(typeof options.beforeSeq === 'number' ? { beforeSeq: options.beforeSeq } : {}),
                ...(typeof options.maxMessages === 'number' ? { maxMessages: options.maxMessages } : {}),
            }
            : {};
        const result = await this.transferCall('dsh/sessionHistory', {
            sessionId,
            ...(backend === undefined ? {} : { backend }),
            ...pageParams,
        }, signal).catch(error => {
            if (strictHistoryBackend)
                throw error;
            return { events: [] };
        });
        if (strictHistoryBackend && (!isRecord(result) || !Array.isArray(result.events))) {
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP session history is invalid.');
        }
        if (!isRecord(result))
            return { events: [] };
        const events = Array.isArray(result.events) ? result.events : [];
        const permissionPreset = typeof result.permissionPreset === 'string' ? result.permissionPreset : undefined;
        const running = typeof result.running === 'boolean' ? result.running : undefined;
        const hasMore = typeof result.hasMore === 'boolean' ? result.hasMore : undefined;
        const oldestSeq = typeof result.oldestSeq === 'number' && Number.isSafeInteger(result.oldestSeq) && result.oldestSeq >= 0
            ? result.oldestSeq
            : undefined;
        const models = isRecord(result.models) && isRecord(result.models.current)
            && typeof result.models.current.model === 'string' && typeof result.models.current.provider === 'string'
            && (backend === undefined || result.models.current.provider === backend) && Array.isArray(result.models.groups)
            ? result.models
            : undefined;
        const modes = isRecord(result.modes) && Array.isArray(result.modes.availableModes)
            ? {
                ...(typeof result.modes.currentModeId === 'string' ? { currentModeId: result.modes.currentModeId } : {}),
                availableModes: result.modes.availableModes.flatMap(item => (isRecord(item) && typeof item.id === 'string' && typeof item.name === 'string'
                    ? [{ id: item.id, name: item.name, ...(typeof item.description === 'string' ? { description: item.description } : {}) }]
                    : [])),
            }
            : undefined;
        const commands = Array.isArray(result.commands)
            ? result.commands.flatMap(item => (isRecord(item) && typeof item.name === 'string'
                ? [{
                        name: item.name,
                        ...(typeof item.description === 'string' ? { description: item.description } : {}),
                        ...(isRecord(item.input) && typeof item.input.hint === 'string' ? { input: { hint: item.input.hint } } : {}),
                    }]
                : []))
            : undefined;
        const contextUsage = isRecord(result.contextUsage)
            && typeof result.contextUsage.used === 'number' && Number.isFinite(result.contextUsage.used) && result.contextUsage.used >= 0
            && typeof result.contextUsage.size === 'number' && Number.isFinite(result.contextUsage.size) && result.contextUsage.size > 0
            ? { used: result.contextUsage.used, size: result.contextUsage.size }
            : undefined;
        return {
            events,
            ...(permissionPreset ? { permissionPreset } : {}),
            ...(models ? { models } : {}),
            ...(modes ? { modes } : {}),
            ...(commands ? { commands } : {}),
            ...(contextUsage ? { contextUsage } : {}),
            ...(running !== undefined ? { running } : {}),
            ...(hasMore !== undefined ? { hasMore } : {}),
            ...compactPageBoundary(result.compactOldestSeq, options?.beforeSeq),
            ...(oldestSeq !== undefined ? { oldestSeq } : {}),
        };
    }
    async createSession(cwd, mode, backend, signal) {
        const result = await this.call('session/new', {
            cwd,
            mcpServers: [],
            ...(mode === undefined ? {} : { mode }),
            ...(backend === undefined ? {} : { backend }),
        }, signal);
        const sessionId = readString(result, 'sessionId');
        if (sessionId === undefined)
            throw new RemoteGatewayError('INVALID_RESPONSE', 'ACP session/new did not return sessionId.');
        // OpenCode can ignore the requested mode and start in build. Never
        // present an input hint as an acknowledgement from the agent.
        const current = backend === 'opencode' ? readString(result, 'currentModeId') : mode;
        return {
            sessionId,
            cwd,
            ...(current === 'agent' || current === 'plan' || current === 'ask' || current === 'build' ? { mode: current } : {}),
        };
    }
    async prompt(sessionId, text, signal, images = [], backend) {
        const params = { sessionId, ...(backend === undefined ? {} : { backend }), prompt: [...(text.length > 0 ? [{ type: 'text', text }] : []), ...images] };
        return images.length > 0 ? this.transferCall('session/prompt', params, signal) : this.call('session/prompt', params, signal);
    }
    async cancel(sessionId, signal) {
        return this.call('session/cancel', { sessionId }, signal);
    }
    async listDirectory(path, signal) {
        return this.call('dsh/directoryList', { path }, signal);
    }
    async openStream(sessionId, onFrame, onClosed, signal, tool) {
        const streamId = createRemoteId();
        let closed = false;
        let opened = false;
        let coreClosed = false;
        let callerClosed = false;
        let pendingClosed;
        let unsubscribe = () => undefined;
        let unsubscribeCoreClose = () => undefined;
        const onAbort = () => {
            callerClosed = true;
            if (!markClosed())
                return;
            void this.core.rpc('agent.acp.stream.close', { streamId }).catch(() => undefined);
        };
        const markClosed = () => {
            if (closed)
                return false;
            closed = true;
            unsubscribe();
            unsubscribeCoreClose();
            signal?.removeEventListener('abort', onAbort);
            return true;
        };
        const receive = imageFrameReceiver('acp');
        unsubscribe = this.core.onEvent(event => {
            if (event.event === 'agent.acp.frame' && isRecord(event.data)) {
                const data = event.data;
                if (!isRecord(data.frame) || (tool ? data.streamId !== streamId : !frameMatchesSubscription(data, streamId, sessionId)))
                    return;
                const complete = receive(data);
                if (complete)
                    onFrame(complete);
            }
            if (event.event === 'agent.acp.stream.closed' && isRecord(event.data) && event.data.streamId === streamId) {
                if (!markClosed())
                    return;
                const closedData = event.data;
                // Host may emit `stream.closed` before the `stream.open` RPC response arrives
                // (e.g. after replaying buffered frames for a downed backend). Defer `onClosed`
                // until `openStream` resolves so callers never observe a callback before receiving
                // the stream handle.
                if (!opened) {
                    pendingClosed = closedData;
                    return;
                }
                onClosed?.(closedData);
            }
        });
        unsubscribeCoreClose = this.core.onClose(() => {
            if (!opened) {
                coreClosed = true;
                markClosed();
                return;
            }
            if (!markClosed())
                return;
            onClosed?.({ streamId, reason: 'peer-disconnected' });
        });
        try {
            await this.core.rpc('agent.acp.stream.open', { streamId, sessionId, ...(tool ? { tool } : {}) }, signal);
            if (signal?.aborted) {
                callerClosed = true;
                const shouldCloseRemote = !closed;
                markClosed();
                if (shouldCloseRemote) {
                    await this.core.rpc('agent.acp.stream.close', { streamId }).catch(() => undefined);
                }
                throw signal.reason;
            }
            if (coreClosed) {
                markClosed();
                throw new RemoteGatewayError('TRANSPORT_CLOSED', 'The Remote connection closed while opening the ACP stream.');
            }
            opened = true;
            if (!closed) {
                signal?.addEventListener('abort', onAbort, { once: true });
            }
        }
        catch (error) {
            const shouldCloseRemote = !closed && !coreClosed;
            markClosed();
            if (shouldCloseRemote) {
                void this.core.rpc('agent.acp.stream.close', { streamId }).catch(() => undefined);
            }
            throw error;
        }
        if (pendingClosed !== undefined) {
            const deferredClosed = pendingClosed;
            pendingClosed = undefined;
            // Two microtask ticks ensure the caller's `await openStream()` continuation
            // (and any synchronous assignment, `close()`, or `signal.abort()` right after it)
            // runs first.
            queueMicrotask(() => {
                queueMicrotask(() => {
                    if (callerClosed || signal?.aborted)
                        return;
                    try {
                        onClosed?.(deferredClosed);
                    }
                    catch (error) {
                        console.error('[dsh-remote] event handler error:', error instanceof Error ? error.name : 'unknown');
                    }
                });
            });
        }
        return {
            streamId,
            close: async () => {
                callerClosed = true;
                if (!markClosed())
                    return;
                await this.core.rpc('agent.acp.stream.close', { streamId }).catch(() => undefined);
            },
        };
    }
    async transferCall(method, params, signal) {
        const requestBytes = new TextEncoder().encode(JSON.stringify({ method, params }));
        if (requestBytes.byteLength > MAX_AGENT_ACP_TRANSFER_BYTES) {
            throw new RemoteGatewayError('REQUEST_TOO_LARGE', 'The ACP transfer request exceeds the bounded limit.');
        }
        const transferId = createRemoteId();
        const totalChunks = Math.ceil(requestBytes.byteLength / AGENT_ACP_TRANSFER_CHUNK_BYTES);
        try {
            await this.core.rpc('agent.acp.transfer.open', {
                transferId,
                totalBytes: requestBytes.byteLength,
                totalChunks,
            }, signal);
            for (let index = 0; index < totalChunks; index += 1) {
                const start = index * AGENT_ACP_TRANSFER_CHUNK_BYTES;
                const end = Math.min(start + AGENT_ACP_TRANSFER_CHUNK_BYTES, requestBytes.byteLength);
                await this.core.rpc('agent.acp.transfer.chunk', {
                    transferId,
                    index,
                    data: bytesToCanonicalBase64(requestBytes.subarray(start, end)),
                }, signal);
            }
            const commit = await this.core.rpc('agent.acp.transfer.commit', { transferId }, signal, rpcTimeoutForMethod(method));
            if (commit.kind === 'inline')
                return commit.response;
            if (commit.kind !== 'chunked' || commit.transferId !== transferId || !Number.isSafeInteger(commit.totalBytes) || commit.totalBytes < 1 || commit.totalBytes > MAX_AGENT_ACP_TRANSFER_BYTES
                || commit.totalChunks !== Math.ceil(commit.totalBytes / AGENT_ACP_TRANSFER_CHUNK_BYTES))
                throw new RemoteGatewayError('INVALID_RESPONSE', 'Invalid ACP transfer descriptor.');
            const chunks = [];
            for (let index = 0; index < commit.totalChunks; index += 1) {
                const part = await this.core.rpc('agent.acp.transfer.read', { transferId, index }, signal);
                if (part.transferId !== transferId || part.index !== index || typeof part.data !== 'string'
                    || part.data.length > Math.ceil(AGENT_ACP_TRANSFER_CHUNK_BYTES / 3) * 4
                    || !isImageBase64(part.data) || !CANONICAL_TAIL.test(part.data.slice(-4))) {
                    throw new RemoteGatewayError('INVALID_RESPONSE', 'Invalid ACP transfer chunk.');
                }
                const chunk = canonicalBase64ToBytes(part.data);
                const expected = Math.min(AGENT_ACP_TRANSFER_CHUNK_BYTES, commit.totalBytes - index * AGENT_ACP_TRANSFER_CHUNK_BYTES);
                if (chunk.length !== expected)
                    throw new RemoteGatewayError('INVALID_RESPONSE', 'Invalid ACP transfer chunk size or encoding.');
                chunks.push(chunk);
            }
            const bytes = concat(chunks, commit.totalBytes);
            return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        }
        finally {
            await this.core.rpc('agent.acp.transfer.close', { transferId }).catch(() => undefined);
        }
    }
}
function rpcTimeoutForMethod(method) {
    if (method === 'session/prompt')
        return ACP_PROMPT_RPC_TIMEOUT_MS;
    if (['dsh/sessionHistory', 'session/load', 'dsh/sessionModels', 'dsh/sessionModes'].includes(method))
        return ACP_HISTORY_RPC_TIMEOUT_MS;
    if (['dsh/selectModel', 'dsh/selectPermission', 'session/set_mode', 'session/fork'].includes(method))
        return ACP_RELOAD_MUTATION_RPC_TIMEOUT_MS;
    return undefined;
}
function readString(value, key) {
    return isRecord(value) && typeof value[key] === 'string' ? value[key] : undefined;
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** Match Host frames by explicit stream id or by ACP session id (fallback delivery). */
function frameMatchesSubscription(data, streamId, sessionId) {
    if (data.streamId === streamId)
        return true;
    if (data.streamId === sessionScopedStreamId(sessionId))
        return true;
    const params = isRecord(data.frame.params) ? data.frame.params : undefined;
    if (params === undefined)
        return false;
    if (params.sessionId === sessionId)
        return true;
    return isRecord(params.update) && params.update.sessionId === sessionId;
}
export function sessionScopedStreamId(sessionId) {
    return `session:${sessionId}`;
}
function concat(chunks, totalBytes) {
    const output = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return output;
}
const CANONICAL_TAIL = /^(?:[A-Za-z0-9+/]{4}|[A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)$/;
function bytesToCanonicalBase64(bytes) {
    const parts = [];
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
    }
    return btoa(parts.join(''));
}
function canonicalBase64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1)
        bytes[index] = binary.charCodeAt(index);
    return bytes;
}
//# sourceMappingURL=acp-client.js.map