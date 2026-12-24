import { grammarGroups, languageForHint, tokenPalette } from './syntax/SyntaxCatalog.js';

const grammarRequests = new Map();
const registrationRequests = new Map();
// Reuse the three fixed warmup samples from the sealed frontend. Keep them on the first real language request.
const bootWarmups = new Map([
  ['typescript', 'const answer: number = 42'],
  ['shellscript', 'printf \'%s\\n\' "$HOME"'],
  ['json', '{"ready":true}']
]);
let tokenizerRequest;

export function supportsDesktopMarkdownCodeLanguage(hint) {
  return languageForHint(hint) !== undefined;
}

function decodeUtf8(bytes) {
  if (typeof TextDecoder === 'function') { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  let text = '';
  for (let index = 0; index < bytes.length;) {
    const first = bytes[index++];
    if (first < 128) {
      text += String.fromCharCode(first);
      continue;
    }
    const count = first < 224 ? 1 : first < 240 ? 2 : 3;
    if (first < 194 || first > 244 || index + count > bytes.length) { throw new Error('Invalid grammar resource'); }
    let point = first & (127 >> (count + 1));
    for (let continuation = 0; continuation < count; continuation++) {
      const byte = bytes[index++];
      if ((byte & 192) !== 128) { throw new Error('Invalid grammar resource'); }
      point = (point << 6) | (byte & 63);
    }
    const minimum = count === 1 ? 128 : count === 2 ? 2048 : 65536;
    if (point < minimum || point > 1114111 || (point >= 55296 && point <= 57343)) {
      throw new Error('Invalid grammar resource');
    }
    text += String.fromCodePoint(point);
  }
  return text;
}

function tokenizer() {
  tokenizerRequest ??= import('./syntax/ShikiTokenizer.js').then(module => module.createSyntaxTokenizer());
  return tokenizerRequest;
}

function readRegistration(name, loadGrammar) {
  let request = registrationRequests.get(name);
  if (request === undefined) {
    request = Promise.resolve().then(() => loadGrammar(`markdown-syntax/${name}.json`)).then(bytes => {
      const grammar = JSON.parse(decodeUtf8(bytes));
      if (grammar?.name !== name || typeof grammar.scopeName !== 'string') { throw new Error('Invalid grammar resource'); }
      return Object.freeze(grammar);
    }).catch(error => {
      registrationRequests.delete(name);
      throw error;
    });
    registrationRequests.set(name, request);
  }
  return request;
}

function loadLanguage(language, loadGrammar) {
  let request = grammarRequests.get(language);
  if (request === undefined) {
    const registrations = grammarGroups[language].map(name => readRegistration(name, loadGrammar));
    request = Promise.all([tokenizer(), ...registrations]).then(([engine, ...grammars]) => {
      engine.register(grammars);
      const sample = bootWarmups.get(language);
      if (sample !== undefined) { engine.tokenize(sample, language, undefined, 0); }
      return engine;
    }).catch(() => {
      grammarRequests.delete(language);
      return undefined;
    });
    grammarRequests.set(language, request);
  }
  return request;
}

function lineSpans(tokens) {
  const spans = [];
  let whitespace = '';
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (/^\s+$/.test(token.content) && index + 1 < tokens.length) {
      whitespace += token.content;
      continue;
    }
    // The theme's inherited foreground and CSS variables without concrete values keep the native code ink.
    const colors = typeof token.color === 'string' && token.color.startsWith('var(--shiki-') ?
      tokenPalette[token.color.slice(12, -1)] : undefined;
    spans.push({ text: whitespace + token.content, light: colors?.[0] ?? '', dark: colors?.[1] ?? '',
      fontStyle: Math.max(0, token.fontStyle ?? 0) });
    whitespace = '';
  }
  return spans;
}

class DesktopMarkdownCodeHighlighter {
  constructor(loadGrammar) {
    this.loadGrammar = loadGrammar;
    this.version = 0;
    this.clear();
  }

  clear() {
    this.language = undefined;
    this.prefix = '';
    this.lines = [];
    this.state = undefined;
    this.lastCode = undefined;
    this.lastResult = undefined;
  }

  reset() {
    this.version++;
    this.clear();
  }

  async update(code, hint) {
    const version = ++this.version;
    const language = languageForHint(hint);
    if (language === undefined) { this.clear(); return undefined; }
    const engine = await loadLanguage(language, this.loadGrammar);
    if (version !== this.version) { return undefined; }
    if (engine === undefined) { this.clear(); return undefined; }
    if (language !== this.language || !code.startsWith(this.prefix)) {
      this.clear();
      this.language = language;
    }
    if (code === this.lastCode) { return this.lastResult; }
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return this.tokenizeFrame(code, language, engine); }
      catch (error) {
        if (!engine.timedOut(error)) { this.clear(); return undefined; }
        if (attempt === 0) {
          // A timed first scan may have created cold scanner state. Give the warm scanner one budgeted retry.
          await new Promise(resolve => setTimeout(resolve, 0));
          if (version !== this.version) { return undefined; }
        }
      }
    }
    return undefined;
  }

  tokenizeFrame(code, language, engine) {
    const rest = code.slice(this.prefix.length);
    const lastNewline = rest.lastIndexOf('\n');
    let nextState = this.state;
    let nextPrefix = this.prefix;
    const completed = [];
    if (lastNewline >= 0) {
      const lastComplete = rest[lastNewline - 1] === '\r' ? lastNewline - 1 : lastNewline;
      const lines = engine.tokenize(rest.slice(0, lastComplete), language, nextState);
      for (const line of lines) { completed.push(lineSpans(line)); }
      nextState = engine.grammarState(lines);
      nextPrefix = code.slice(0, this.prefix.length + lastNewline + 1);
    }
    const tail = engine.tokenize(rest.slice(lastNewline + 1), language, nextState).map(lineSpans);
    // Commit only after both tokenization batches have completed, so no partial rule stack can enter the cache.
    for (const line of completed) { this.lines.push(line); }
    this.state = nextState;
    this.prefix = nextPrefix;
    this.lastResult = this.lines.concat(tail);
    this.lastCode = code;
    return this.lastResult;
  }
}

export function createDesktopMarkdownCodeHighlighter(loadGrammar) {
  return new DesktopMarkdownCodeHighlighter(loadGrammar);
}
