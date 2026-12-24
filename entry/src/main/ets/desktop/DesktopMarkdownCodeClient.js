import worker from '@ohos.worker';
import { grammarGroups } from './syntax/SyntaxCatalog.js';

const grammarResources = new Set(Object.values(grammarGroups).flat().map(name => `markdown-syntax/${name}.json`));
let sharedWorker;
let nextOwner = 0;

class CodeWorkerClient {
  constructor() {
    this.nextRequest = 0;
    this.requests = new Map();
    this.closed = false;
    this.thread = new worker.ThreadWorker('entry/ets/workers/DesktopMarkdownCodeWorker.js', { name: 'dsh-md-syntax' });
    this.thread.onmessage = ({ data }) => this.receive(data);
    this.thread.onmessageerror = () => this.close();
    this.thread.onerror = () => this.close();
    this.thread.onexit = () => this.close();
  }

  close() {
    if (this.closed) { return; }
    this.closed = true;
    if (sharedWorker === this) { sharedWorker = undefined; }
    for (const request of this.requests.values()) { request.resolve(undefined); }
    this.requests.clear();
    try { this.thread.terminate(); } catch (_) {}
  }

  send(message, transfer = []) {
    if (this.closed) { return; }
    try { this.thread.postMessage(message, transfer); } catch (_) { this.close(); }
  }

  receive(message) {
    if (this.closed) { return; }
    if (message?.kind === 'grammar') {
      this.loadGrammar(message.id, message.owner, message.path);
    } else if (message?.kind === 'tokens') {
      const request = this.requests.get(message.id);
      this.requests.delete(message.id);
      request?.resolve(message.lines);
    }
  }

  async loadGrammar(id, owner, path) {
    let bytes;
    if (grammarResources.has(path)) {
      const requests = Array.from(this.requests.values());
      const source = requests.find(request => request.owner === owner) ?? requests[0];
      if (source !== undefined) {
        try { bytes = await source.readResource(path); } catch (_) {}
      }
    }
    this.send({ kind: 'grammar', id, bytes }, bytes === undefined ? [] : [bytes.buffer]);
  }

  tokenize(owner, code, language, readResource) {
    if (this.closed) { return Promise.resolve(undefined); }
    const id = ++this.nextRequest;
    return new Promise(resolve => {
      this.requests.set(id, { owner, resolve, readResource });
      this.send({ kind: 'tokenize', id, owner, code, language });
    });
  }

  release(owner) {
    for (const [id, request] of this.requests) {
      if (request.owner !== owner) { continue; }
      this.requests.delete(id);
      request.resolve(undefined);
    }
    this.send({ kind: 'release', owner });
  }
}

export function createDesktopMarkdownCodeHighlighter(loadGrammar) {
  const owner = ++nextOwner;
  let active;
  let queued;
  let connection;

  function dispatch() {
    if (active !== undefined || queued === undefined) { return; }
    const request = queued;
    queued = undefined;
    try { sharedWorker ??= new CodeWorkerClient(); } catch (_) { request.resolve(undefined); return; }
    connection = sharedWorker;
    active = request;
    connection.tokenize(owner, request.code, request.language, loadGrammar).then(lines => {
      if (active !== request) { return; }
      active = undefined;
      request.resolve(queued === undefined ? lines : undefined);
      dispatch();
    });
  }

  return {
    update(code, language) {
      return new Promise(resolve => {
        queued?.resolve(undefined);
        queued = { code, language, resolve };
        dispatch();
      });
    },
    reset() {
      queued?.resolve(undefined);
      active?.resolve(undefined);
      queued = undefined;
      active = undefined;
      connection?.release(owner);
      connection = undefined;
    }
  };
}
