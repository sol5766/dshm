import worker from '@ohos.worker';
import { createDesktopMarkdownCodeHighlighter } from '../desktop/DesktopMarkdownCodeEngine.js';

const parent = worker.workerPort;
const fences = new Map();
const grammarRequests = new Map();
let nextGrammar = 0;

function readGrammar(owner, path) {
  const id = ++nextGrammar;
  return new Promise((resolve, reject) => {
    grammarRequests.set(id, { resolve, reject });
    parent.postMessage({ kind: 'grammar', id, owner, path });
  });
}

parent.onmessage = ({ data }) => {
  if (data?.kind === 'grammar') {
    const request = grammarRequests.get(data.id);
    grammarRequests.delete(data.id);
    if (data.bytes instanceof Uint8Array) { request?.resolve(data.bytes); }
    else { request?.reject(new Error('Missing packaged Markdown syntax grammar')); }
  } else if (data?.kind === 'release') {
    fences.get(data.owner)?.reset();
    fences.delete(data.owner);
  } else if (data?.kind === 'tokenize') {
    let highlighter = fences.get(data.owner);
    if (highlighter === undefined) {
      highlighter = createDesktopMarkdownCodeHighlighter(path => readGrammar(data.owner, path));
      fences.set(data.owner, highlighter);
    }
    highlighter.update(data.code, data.language).catch(() => undefined).then(lines => {
      parent.postMessage({ kind: 'tokens', id: data.id, lines });
    });
  }
};
