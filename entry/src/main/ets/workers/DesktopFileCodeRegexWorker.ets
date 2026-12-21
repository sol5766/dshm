import { MessageEvents, ThreadWorkerGlobalScope, worker } from '@kit.ArkTS';
import { DesktopFileCodeMatch, desktopFileCodeRegexFind } from '../desktop/DesktopFileCodePreviewModel';

interface DesktopFileCodeRegexRequest {
  requestId: number;
  source: string;
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
}

interface DesktopFileCodeRegexStarted {
  requestId: number;
  started: boolean;
}

interface DesktopFileCodeRegexReply {
  requestId: number;
  matches: DesktopFileCodeMatch[];
  truncated: boolean;
  invalid: boolean;
}

const parentPort: ThreadWorkerGlobalScope = worker.workerPort;
let used: boolean = false;

function decodeRegexRequest(value: Object): DesktopFileCodeRegexRequest | undefined {
  try {
    const raw = value as DesktopFileCodeRegexRequest;
    if (typeof raw.requestId !== 'number' || !Number.isSafeInteger(raw.requestId) ||
      typeof raw.source !== 'string' || typeof raw.query !== 'string' ||
      typeof raw.matchCase !== 'boolean' || typeof raw.wholeWord !== 'boolean') {
      return undefined;
    }
    const request: DesktopFileCodeRegexRequest = {
      requestId: raw.requestId,
      source: raw.source,
      query: raw.query,
      matchCase: raw.matchCase,
      wholeWord: raw.wholeWord
    };
    return request;
  } catch (_) {
    return undefined;
  }
}

function closeRegexWorker(): void {
  try { parentPort.close(); } catch (_) {}
}

parentPort.onmessage = (event: MessageEvents): void => {
  if (used) { return; }
  used = true;
  const request: DesktopFileCodeRegexRequest | undefined = decodeRegexRequest(event.data);
  if (request === undefined) {
    closeRegexWorker();
    return;
  }
  try {
    const started: DesktopFileCodeRegexStarted = { requestId: request.requestId, started: true };
    parentPort.postMessage(started);
  } catch (_) {
    closeRegexWorker();
    return;
  }
  let reply: DesktopFileCodeRegexReply;
  try {
    const result = desktopFileCodeRegexFind(request.source, request.query,
      request.matchCase, request.wholeWord);
    reply = {
      requestId: request.requestId,
      matches: result.matches,
      truncated: result.truncated,
      invalid: result.invalid
    };
  } catch (_) {
    const matches: DesktopFileCodeMatch[] = [];
    reply = {
      requestId: request.requestId,
      matches: matches,
      truncated: false,
      invalid: true
    };
  }
  try {
    parentPort.postMessage(reply);
  } catch (_) { closeRegexWorker(); }
};
