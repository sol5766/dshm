import { MessageEvents, ThreadWorkerGlobalScope, worker } from '@kit.ArkTS';
import { getBoolean, getField, getNumber, getString } from 'connection';
import { desktopFileCodeRegexFind, desktopFileCodeSelectMatches } from '../desktop/DesktopFileCodePreviewModel';
import { DesktopFileCodeMatch } from '../desktop/DesktopFileCodePreviewModel';
import { encodeDesktopFileCodeSelectReply } from '../desktop/DesktopFileCodeSelectionWire';

interface DesktopFileCodeRegexRequest {
  requestId: number;
  source: string;
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
  regexp: boolean;
  selectAll: boolean;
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
  if (value instanceof ArrayBuffer) { return undefined; }
  const requestId = getNumber(value, 'requestId');
  const source = getString(value, 'source');
  const query = getString(value, 'query');
  const matchCase = getBoolean(value, 'matchCase');
  const wholeWord = getBoolean(value, 'wholeWord');
  if (requestId === undefined || !Number.isSafeInteger(requestId) || requestId < 1 ||
    source === undefined || query === undefined ||
    matchCase === undefined || wholeWord === undefined) {
    return undefined;
  }
  let selectAll: boolean = false;
  if (getField(value, 'mode') !== undefined) {
    const mode = getString(value, 'mode');
    if (mode === undefined || mode !== 'selectAll') { return undefined; }
    selectAll = true;
  }
  const regexp = getBoolean(value, 'regexp');
  if (selectAll) {
    if (regexp === undefined) { return undefined; }
  } else if (getField(value, 'regexp') !== undefined) {
    return undefined;
  }
  const request: DesktopFileCodeRegexRequest = {
    requestId: requestId,
    source: source,
    query: query,
    matchCase: matchCase,
    wholeWord: wholeWord,
    regexp: selectAll && regexp === true,
    selectAll: selectAll
  };
  return request;
}

function buildSelectReply(request: DesktopFileCodeRegexRequest): ArrayBuffer | undefined {
  try {
    const result = desktopFileCodeSelectMatches(request.source, request.query,
      request.matchCase, request.wholeWord, request.regexp);
    return encodeDesktopFileCodeSelectReply(request.requestId, result.invalid === true, result.truncated === true,
      result.matches, typeof result.text === 'string' ? result.text : '');
  } catch (_) {
    const emptyMatches: DesktopFileCodeMatch[] = [];
    try {
      return encodeDesktopFileCodeSelectReply(request.requestId, true, false, emptyMatches, '');
    } catch (_) {
      return undefined;
    }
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
  if (request.selectAll) {
    const buffer: ArrayBuffer | undefined = buildSelectReply(request);
    if (buffer === undefined) { closeRegexWorker(); return; }
    try {
      const transfer: ArrayBuffer[] = [buffer];
      parentPort.postMessage(buffer, transfer);
    } catch (_) { closeRegexWorker(); }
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
