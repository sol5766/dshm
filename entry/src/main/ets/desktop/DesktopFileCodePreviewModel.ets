// Canonical filename languages from the delivered WebUI code-language registry.
const FILE_CODE_LANGUAGES: Map<string, string> = new Map<string, string>([
  ["ts","typescript"], ["tsx","typescript"], ["mts","typescript"], ["cts","typescript"],
  ["js","javascript"], ["jsx","javascript"], ["mjs","javascript"], ["cjs","javascript"],
  ["sh","shellscript"], ["bash","shellscript"], ["zsh","shellscript"],
  ["fish","fish"],
  ["json","json"], ["jsonc","json"], ["jsonl","json"], ["ndjson","json"], ["ipynb","json"],
  ["csv","csv"],
  ["py","python"], ["pyw","python"], ["pyi","python"],
  ["rb","ruby"], ["rake","ruby"], ["gemspec","ruby"],
  ["go","go"],
  ["rs","rust"],
  ["java","java"],
  ["c","c"], ["h","c"],
  ["cc","cpp"], ["cpp","cpp"], ["cxx","cpp"], ["hh","cpp"], ["hpp","cpp"], ["hxx","cpp"],
  ["cs","csharp"],
  ["kt","kotlin"], ["kts","kotlin"],
  ["swift","swift"],
  ["php","php"],
  ["yaml","yaml"], ["yml","yaml"],
  ["toml","toml"],
  ["ini","ini"], ["conf","ini"], ["cfg","ini"], ["properties","ini"],
  ["env","dotenv"],
  ["log","log"],
  ["diff","diff"], ["patch","diff"],
  ["http","http"],
  ["md","markdown"], ["markdown","markdown"],
  ["mdx","mdx"],
  ["rst","rst"],
  ["tex","latex"], ["sty","latex"], ["cls","latex"],
  ["bib","bibtex"],
  ["adoc","asciidoc"],
  ["html","html"], ["htm","html"], ["xhtml","html"],
  ["css","css"],
  ["scss","scss"],
  ["less","less"],
  ["sql","sql"],
  ["xml","xml"], ["xsd","xml"], ["xsl","xml"], ["xslt","xml"], ["plist","xml"], ["svg","xml"],
  ["lua","lua"],
  ["bat","bat"], ["cmd","bat"],
  ["ps1","powershell"], ["psm1","powershell"], ["psd1","powershell"],
  ["r","r"],
  ["jl","julia"],
  ["dart","dart"],
  ["scala","scala"],
  ["clj","clojure"], ["cljs","clojure"], ["edn","clojure"],
  ["erl","erlang"], ["hrl","erlang"],
  ["ex","elixir"], ["exs","elixir"],
  ["hs","haskell"],
  ["fs","fsharp"], ["fsi","fsharp"], ["fsx","fsharp"],
  ["vb","vb"],
  ["pl","perl"], ["pm","perl"],
  ["v","verilog"],
  ["sv","system-verilog"], ["svh","system-verilog"],
  ["graphql","graphql"], ["gql","graphql"],
  ["proto","proto"],
  ["tf","hcl"], ["tfvars","hcl"], ["hcl","hcl"],
  ["nix","nix"],
  ["vue","vue"],
  ["svelte","svelte"],
  ["makefile","make"], ["mk","make"],
  ["cmake","cmake"],
  ["gradle","groovy"], ["groovy","groovy"]
]);

export function desktopFilePreviewCodeLanguage(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : (FILE_CODE_LANGUAGES.get(name.slice(dot + 1).toLowerCase()) ?? '');
}

// The original numbered CodeBlock hides one trailing newline in the rendered source.
export function desktopFileCodeSource(text: string): string {
  return text.endsWith('\n') ? text.slice(0, -1) : text;
}

export interface DesktopFileCodeMatch {
  row: number;
  start: number;
  end: number;
  endRow?: number;
}

export interface DesktopFileCodeFindResult {
  matches: DesktopFileCodeMatch[];
  truncated: boolean;
}

const CODE_FIND_LIMIT: number = 1000;
const CODE_FIND_ESCAPE: RegExp = new RegExp('[.*+?^\\x24{}()|\\[\\]\\\\]', 'g');
const CODE_FIND_IDENTIFIER: string = '\\p{L}\\p{N}\\p{M}\\p{Pc}$';

export function desktopFileCodeFind(source: string, query: string, matchCase: boolean, wholeWord: boolean): DesktopFileCodeFindResult {
  const matches: DesktopFileCodeMatch[] = [];
  if (!query || !source) {
    return { matches: matches, truncated: false };
  }
  const code = desktopFileCodeSource(source);
  const escaped = query.replace(CODE_FIND_ESCAPE, '\\$&');
  const left = wholeWord ? '(^|[^' + CODE_FIND_IDENTIFIER + '])' : '';
  const right = wholeWord ? '(?![' + CODE_FIND_IDENTIFIER + '])' : '';
  const pattern: RegExp = new RegExp(left + escaped + right, matchCase ? 'gu' : 'giu');
  const lines = code.split('\n');
  for (let row = 0; row < lines.length; row++) {
    let line: string = lines[row];
    if (line.endsWith('\r')) {
      line = line.slice(0, -1);
    }
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null = pattern.exec(line);
    while (match !== null) {
      if (matches.length >= CODE_FIND_LIMIT) {
        const truncatedResult: DesktopFileCodeFindResult = { matches: matches, truncated: true };
        return truncatedResult;
      }
      const item: DesktopFileCodeMatch = {
        row: row,
        start: match.index + (wholeWord ? match[1].length : 0),
        end: match.index + match[0].length
      };
      matches.push(item);
      match = pattern.exec(line);
    }
  }
  const result: DesktopFileCodeFindResult = { matches: matches, truncated: false };
  return result;
}

const CODE_FIND_WORD: RegExp = new RegExp('[' + CODE_FIND_IDENTIFIER + ']', 'u');

export interface DesktopFileCodeRegexResult extends DesktopFileCodeFindResult {
  invalid: boolean;
}

function codeFindLineStarts(code: string): number[] {
  const starts: number[] = [0];
  let from: number = 0;
  while (from < code.length) {
    const next: number = code.indexOf('\n', from);
    if (next < 0) { break; }
    starts.push(next + 1);
    from = next + 1;
  }
  return starts;
}

function codeFindRowAt(starts: number[], offset: number): number {
  let low: number = 0;
  let high: number = starts.length - 1;
  while (low < high) {
    const mid: number = Math.floor((low + high + 1) / 2);
    if (starts[mid] <= offset) { low = mid; }
    else { high = mid - 1; }
  }
  return low;
}

function codeFindAdvance(code: string, index: number): number {
  if (index >= code.length) { return code.length + 1; }
  const first: number = code.charCodeAt(index);
  if (first >= 0xD800 && first <= 0xDBFF && index + 1 < code.length) {
    const second: number = code.charCodeAt(index + 1);
    if (second >= 0xDC00 && second <= 0xDFFF) { return index + 2; }
  }
  return index + 1;
}

function codeFindIdentifierAt(code: string, offset: number): boolean {
  const point = code.codePointAt(offset);
  return point !== undefined && CODE_FIND_WORD.test(String.fromCodePoint(point));
}

function codeFindIdentifierBefore(code: string, offset: number): boolean {
  const previous = code.charCodeAt(offset - 1);
  const width = previous >= 0xDC00 && previous <= 0xDFFF ? 2 : 1;
  return codeFindIdentifierAt(code, offset - width);
}

export function desktopFileCodeRegexFind(source: string, query: string, matchCase: boolean,
  wholeWord: boolean): DesktopFileCodeRegexResult {
  const matches: DesktopFileCodeMatch[] = [];
  if (!query) {
    const emptyQuery: DesktopFileCodeRegexResult = { matches: matches, truncated: false, invalid: false };
    return emptyQuery;
  }
  let pattern: RegExp;
  try {
    pattern = new RegExp(query, matchCase ? 'gmu' : 'gimu');
  } catch (_) {
    const invalidResult: DesktopFileCodeRegexResult = { matches: matches, truncated: false, invalid: true };
    return invalidResult;
  }
  const code: string = desktopFileCodeSource(source.replace(/\r\n/g, '\n'));
  if (!code) {
    const emptySource: DesktopFileCodeRegexResult = { matches: matches, truncated: false, invalid: false };
    return emptySource;
  }
  const starts: number[] = codeFindLineStarts(code);
  let match: RegExpExecArray | null = pattern.exec(code);
  while (match !== null) {
    const start: number = match.index;
    const end: number = start + match[0].length;
    if (end === start) { pattern.lastIndex = codeFindAdvance(code, start); }
    if (wholeWord && (codeFindIdentifierBefore(code, start) || codeFindIdentifierAt(code, end))) {
      match = pattern.exec(code);
      continue;
    }
    if (matches.length >= CODE_FIND_LIMIT) {
      const limitResult: DesktopFileCodeRegexResult = { matches: matches, truncated: true, invalid: false };
      return limitResult;
    }
    const row: number = codeFindRowAt(starts, start);
    const endRow: number = codeFindRowAt(starts, end);
    if (endRow === row) {
      const sameLine: DesktopFileCodeMatch = {
        row: row,
        start: start - starts[row],
        end: end - starts[row]
      };
      matches.push(sameLine);
    } else {
      const multiLine: DesktopFileCodeMatch = {
        row: row,
        start: start - starts[row],
        endRow: endRow,
        end: end - starts[endRow]
      };
      matches.push(multiLine);
    }
    match = pattern.exec(code);
  }
  const result: DesktopFileCodeRegexResult = { matches: matches, truncated: false, invalid: false };
  return result;
}
