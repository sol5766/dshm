export enum DesktopMarkdownDiffKind { ADD, DELETE, HUNK, META, CONTEXT }

export interface DesktopMarkdownDiffRow {
  kind: DesktopMarkdownDiffKind;
  marker: string;
  body: string;
  raw: string;
  file: number;
  /** Start in exactly the source sent to Copy and painted by the Text. */
  start: number;
}

export interface DesktopMarkdownDiff {
  rows: DesktopMarkdownDiffRow[];
  languages: Map<number, string>;
}

export interface DesktopMarkdownDiffGroup {
  key: string;
  old: boolean;
  source: string;
  language: string;
  rows: number[];
}

interface DesktopMarkdownDiffBudget {
  old: number;
  next: number;
}

interface DesktopMarkdownDiffGroupDraft {
  key: string;
  old: boolean;
  language: string;
  body: string[];
  rows: number[];
}

const HUNK: RegExp = new RegExp('^@@ -(\\d+)(?:,(\\d+))? \\+(\\d+)(?:,(\\d+))? @@');
const LANGUAGE_DELIMITER: RegExp = new RegExp('\\s+');
const HEADER_TITLE: RegExp = new RegExp('\\t.*$');
const QUOTED_PATH_SYNTAX: RegExp = new RegExp('\\\\(["\\\\])', 'g');
const META_PREFIXES: string[] = ['diff --git ', 'index ', 'old mode ', 'new mode ', 'new file mode ', 'deleted file mode ',
  'similarity index ', 'dissimilarity index ', 'rename from ', 'rename to ', 'copy from ', 'copy to ', 'Binary files ',
  'GIT binary patch', '\\ No newline'];

/** Exact extension groups from the bundled @deepseek-ai/dsh-util-code-language. */
const LANGUAGE_SUFFIXES: string[] = [
  'typescript ts tsx mts cts', 'javascript js jsx mjs cjs', 'shellscript sh bash zsh', 'fish fish',
  'json json jsonc jsonl ndjson ipynb', 'csv csv', 'python py pyw pyi', 'ruby rb rake gemspec',
  'go go', 'rust rs', 'java java', 'c c h', 'cpp cc cpp cxx hh hpp hxx', 'csharp cs', 'kotlin kt kts',
  'swift swift', 'php php', 'yaml yaml yml', 'toml toml', 'ini ini conf cfg properties', 'dotenv env',
  'log log', 'diff diff patch', 'http http', 'markdown md markdown', 'mdx mdx', 'rst rst',
  'latex tex sty cls', 'bibtex bib', 'asciidoc adoc', 'html html htm xhtml', 'css css', 'scss scss',
  'less less', 'sql sql', 'xml xml xsd xsl xslt plist svg', 'lua lua', 'bat bat cmd', 'powershell ps1 psm1 psd1',
  'r r', 'julia jl', 'dart dart', 'scala scala', 'clojure clj cljs edn', 'erlang erl hrl', 'elixir ex exs',
  'haskell hs', 'fsharp fs fsi fsx', 'vb vb', 'perl pl pm', 'verilog v', 'system-verilog sv svh',
  'graphql graphql gql', 'proto proto', 'hcl tf tfvars hcl', 'nix nix', 'vue vue', 'svelte svelte',
  'make makefile mk', 'cmake cmake', 'groovy gradle groovy'
];
let languageForSuffix: Map<string, string> | undefined;

export function desktopMarkdownDiffFence(language: string): boolean {
  const hint = language.trim().split(LANGUAGE_DELIMITER, 1)[0].toLowerCase();
  return hint === 'diff' || hint === 'patch';
}

function extensions(): Map<string, string> {
  if (languageForSuffix !== undefined) { return languageForSuffix; }
  const map = new Map<string, string>();
  for (const line of LANGUAGE_SUFFIXES) {
    const words = line.split(' ');
    for (let index = 1; index < words.length; index++) { map.set(words[index], words[0]); }
  }
  languageForSuffix = map;
  return map;
}

function headerLanguage(raw: string): string | undefined {
  const path = raw.slice(4).replace(HEADER_TITLE, '').trim();
  const file = path.startsWith('"') && path.endsWith('"') ? path.slice(1, -1).replace(QUOTED_PATH_SYNTAX, '$1') : path;
  if (!file || file === '/dev/null') { return undefined; }
  const name = file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? undefined : extensions().get(name.slice(dot + 1).toLowerCase());
}

function hunkBudget(line: string): DesktopMarkdownDiffBudget | undefined {
  const match = HUNK.exec(line);
  if (match === null) { return undefined; }
  return { old: match[2] === undefined ? 1 : Number(match[2]), next: match[4] === undefined ? 1 : Number(match[4]) };
}

/** Hunk budgets distinguish a literal +++/--- code line from a new file header. */
export function parseDesktopMarkdownDiff(source: string): DesktopMarkdownDiff {
  const rows: DesktopMarkdownDiffRow[] = [];
  const languages = new Map<number, string>();
  let file = -1;
  let start = 0;
  let inHunk = false;
  let budget: DesktopMarkdownDiffBudget | undefined = undefined;
  for (const raw of source.split('\n')) {
    let kind = DesktopMarkdownDiffKind.CONTEXT;
    let marker = '';
    let body = '';
    if (raw.startsWith('diff --git ')) {
      inHunk = false;
      budget = undefined;
      kind = DesktopMarkdownDiffKind.META;
    } else if (raw.startsWith('@@')) {
      inHunk = true;
      budget = hunkBudget(raw);
      kind = DesktopMarkdownDiffKind.HUNK;
    } else if (!inHunk && (raw.startsWith('--- ') || raw.startsWith('+++ '))) {
      if (raw.startsWith('--- ')) { file++; }
      const language = headerLanguage(raw);
      if (language !== undefined) { languages.set(file, language); }
      kind = DesktopMarkdownDiffKind.META;
    } else if (META_PREFIXES.some((prefix: string): boolean => raw.startsWith(prefix))) {
      kind = DesktopMarkdownDiffKind.META;
    } else {
      const previous = raw.charAt(0);
      if (previous === '+' || previous === '-' || previous === ' ') { marker = previous; }
      body = raw.slice(marker.length);
      if (marker === '+') { kind = DesktopMarkdownDiffKind.ADD; }
      if (marker === '-') { kind = DesktopMarkdownDiffKind.DELETE; }
      if (inHunk && budget !== undefined) {
        if (marker === '-' || marker === ' ') { budget.old--; }
        if (marker === '+' || marker === ' ') { budget.next--; }
        if (budget.old <= 0 && budget.next <= 0) { inHunk = false; }
      }
    }
    rows.push({ kind: kind, marker: marker, body: body, raw: raw, file: file, start: start });
    start += raw.length + 1;
  }
  return { rows: rows, languages: languages };
}

function appendSide(groups: Map<string, DesktopMarkdownDiffGroupDraft>, row: DesktopMarkdownDiffRow, index: number,
  language: string, old: boolean): void {
  const key = `${row.file}:${old ? 'old' : 'new'}`;
  let group = groups.get(key);
  if (group === undefined) {
    group = { key: key, old: old, language: language, body: [], rows: [] };
    groups.set(key, group);
  }
  group.body.push(row.body);
  group.rows.push(index);
}

/** Context goes to both sides, but the renderer uses its old-side runs. */
export function desktopMarkdownDiffGroups(diff: DesktopMarkdownDiff): DesktopMarkdownDiffGroup[] {
  const groups = new Map<string, DesktopMarkdownDiffGroupDraft>();
  for (let index = 0; index < diff.rows.length; index++) {
    const row = diff.rows[index];
    if (row.kind === DesktopMarkdownDiffKind.META || row.kind === DesktopMarkdownDiffKind.HUNK) { continue; }
    const language = diff.languages.get(row.file);
    if (language === undefined) { continue; }
    if (row.kind !== DesktopMarkdownDiffKind.ADD) { appendSide(groups, row, index, language, true); }
    if (row.kind !== DesktopMarkdownDiffKind.DELETE) { appendSide(groups, row, index, language, false); }
  }
  return Array.from(groups.values()).map((group: DesktopMarkdownDiffGroupDraft): DesktopMarkdownDiffGroup => {
    return { key: group.key, old: group.old, source: group.body.join('\n'), language: group.language, rows: group.rows };
  });
}
