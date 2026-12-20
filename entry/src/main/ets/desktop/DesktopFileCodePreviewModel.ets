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
