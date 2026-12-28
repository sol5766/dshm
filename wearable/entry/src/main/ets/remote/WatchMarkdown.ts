export interface MdSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
  link: boolean;
}

export type MdBlockKind = 'heading' | 'paragraph' | 'bullet' | 'quote' | 'code' | 'table';

export interface MdBlock {
  kind: MdBlockKind;
  level: number;
  marker: string;
  text: string;
  spans: MdSpan[];
  tableRows?: string[][];
}

const LATEX_SYMBOLS: Record<string, string> = {
  'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'epsilon': 'ε', 'varepsilon': 'ε',
  'zeta': 'ζ', 'eta': 'η', 'theta': 'θ', 'iota': 'ι', 'kappa': 'κ', 'lambda': 'λ',
  'mu': 'μ', 'nu': 'ν', 'xi': 'ξ', 'pi': 'π', 'rho': 'ρ', 'sigma': 'σ',
  'tau': 'τ', 'upsilon': 'υ', 'phi': 'φ', 'varphi': 'φ', 'chi': 'χ', 'psi': 'ψ', 'omega': 'ω',
  'Gamma': 'Γ', 'Delta': 'Δ', 'Theta': 'Θ', 'Lambda': 'Λ', 'Xi': 'Ξ', 'Pi': 'Π',
  'Sigma': 'Σ', 'Phi': 'Φ', 'Psi': 'Ψ', 'Omega': 'Ω',
  'infty': '∞', 'partial': '∂', 'nabla': '∇',
  'times': '×', 'cdot': '·', 'div': '÷', 'pm': '±', 'mp': '∓',
  'le': '≤', 'leq': '≤', 'ge': '≥', 'geq': '≥', 'ne': '≠', 'neq': '≠',
  'approx': '≈', 'equiv': '≡', 'sim': '∼', 'propto': '∝',
  'in': '∈', 'notin': '∉', 'subset': '⊂', 'subseteq': '⊆', 'supset': '⊃', 'supseteq': '⊇',
  'cup': '∪', 'cap': '∩', 'emptyset': '∅', 'varnothing': '∅',
  'forall': '∀', 'exists': '∃', 'neg': '¬', 'land': '∧', 'lor': '∨',
  'to': '→', 'rightarrow': '→', 'leftarrow': '←', 'leftrightarrow': '↔',
  'Rightarrow': '⇒', 'Leftarrow': '⇐', 'Leftrightarrow': '⇔', 'implies': '⇒', 'iff': '⇔',
  'sum': '∑', 'prod': '∏', 'int': '∫', 'oint': '∮',
  'degree': '°', 'circ': '°', 'angle': '∠', 'perp': '⊥', 'parallel': '∥', 'triangle': '△',
  'therefore': '∴', 'because': '∵', 'cdots': '…', 'ldots': '…', 'dots': '…', 'vdots': '⋮', 'ddots': '⋱',
  'setminus': '∖', 'mid': '|', 'vert': '|', 'Vert': '‖',
  'langle': '⟨', 'rangle': '⟩', 'lfloor': '⌊', 'rfloor': '⌋', 'lceil': '⌈', 'rceil': '⌉',
  'cong': '≅', 'simeq': '≃', 'asymp': '≍', 'nexists': '∄', 'prime': '′', 'star': '★', 'bullet': '•',
  'oplus': '⊕', 'otimes': '⊗', 'odot': '⊙', 'top': '⊤', 'bot': '⊥', 'vdash': '⊢', 'models': '⊨',
  'mapsto': '↦', 'longmapsto': '↦', 'longrightarrow': '→', 'longleftarrow': '←',
  'Longrightarrow': '⇒', 'Longleftarrow': '⇐', 'Longleftrightarrow': '⇔',
  'uparrow': '↑', 'downarrow': '↓', 'Uparrow': '⇑', 'Downarrow': '⇓', 'nearrow': '↗', 'searrow': '↘',
  'leqslant': '≤', 'geqslant': '≥', 'lvert': '|', 'rvert': '|', 'lVert': '‖', 'rVert': '‖',
  'iint': '∬', 'iiint': '∭', 'bigcup': '⋃', 'bigcap': '⋂', 'cdotp': '·', 'ast': '∗',
  'dotsb': '⋯', 'dotsc': '…', 'varrho': 'ϱ', 'vartheta': 'ϑ',
  'aleph': 'ℵ', 'ell': 'ℓ', 'hbar': 'ℏ', 'wp': '℘', 'bmod': ' mod '
};

const BLACKBOARD_MAP: Record<string, string> = {
  'R': 'ℝ', 'N': 'ℕ', 'Z': 'ℤ', 'Q': 'ℚ', 'C': 'ℂ', 'E': '𝔼', 'P': 'ℙ', 'F': '𝔽', 'K': '𝕂'
};

const SUP_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', 'n': 'ⁿ', 'i': 'ⁱ', 'x': 'ˣ', 'k': 'ᵏ', '=': '⁼', '(': '⁽', ')': '⁾'
};

const SUB_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', 'n': 'ₙ', 'i': 'ᵢ', 'j': 'ⱼ', 'k': 'ₖ', '=': '₌', '(': '₍', ')': '₎', 'x': 'ₓ', 'm': 'ₘ'
};

function toMapped(s: string, map: Record<string, string>): string | undefined {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = map[s[i]];
    if (!ch) return undefined;
    out += ch;
  }
  return out;
}

function readBraced(s: string, start: number): { content: string; end: number } | undefined {
  if (s[start] !== '{') return undefined;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: s.slice(start + 1, i), end: i + 1 };
      }
    }
  }
  return undefined;
}

function replaceBracedCommand(
  input: string,
  cmd: string,
  transform: (inner: string) => string
): string {
  let s = input;
  let guard = 0;
  while (s.indexOf(cmd) >= 0 && guard < 16) {
    guard++;
    const idx = s.indexOf(cmd);
    let pos = idx + cmd.length;
    while (pos < s.length && s[pos] === ' ') pos++;
    const arg = readBraced(s, pos);
    if (!arg) break;
    s = s.slice(0, idx) + transform(arg.content) + s.slice(arg.end);
  }
  return s;
}

// TeX 的单个参数既可以是花括号组，也可以是一个字符或控制序列。
function mathArgument(s: string, offset: number): { content: string; end: number } | undefined {
  let i = offset;
  while (i < s.length && /\s/.test(s[i])) i++;
  if (s[i] === '{') return readBraced(s, i);
  const match = /^(?:\\[a-zA-Z]+|[a-zA-Z0-9])/.exec(s.slice(i));
  if (match) return { content: match[0], end: i + match[0].length };
  return undefined;
}

export function cleanLatexFormula(expr: string): string {
  let s = expr.replace(/\\(?:tfrac|dfrac|cfrac)\b/g, '\\frac')
    .replace(/\\(?:d|t)binom\b/g, '\\binom')
    .replace(/\\(?:bigl|bigr|Bigl|Bigr|biggl|biggr|Biggl|Biggr)\b/g, '')
    .replace(/\\(?:begin|end)\{(?:equation|displaymath)\*?\}/g, '');
  // Unwrap \begin{...}...\end{...} (cases, aligned, matrix, etc.)
  s = s.replace(/\\begin\{([a-zA-Z*]+)\}([\s\S]*?)\\end\{\1\}/g, (_m: string, env: string, body: string) => {
    const cleanedBody = body
      .replace(/\\\\(?:\[[^\]]*\])?/g, '\n')
      .replace(/[ \t]*&[ \t]*/g, env === 'cases' ? '，' : ' ')
      .trim();
    if (env === 'pmatrix') return '(' + cleanedBody + ')';
    if (env === 'bmatrix') return '[' + cleanedBody + ']';
    if (env === 'vmatrix') return '|' + cleanedBody + '|';
    if (env === 'cases') return '{ ' + cleanedBody + ' }';
    return cleanedBody;
  });
  // Drop formatting/sizing directives that have no plain-text representation
  s = s.replace(/\\(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits|left|right|big|Big|bigg|Bigg)\b/g, '');
  s = s.replace(/\\(?:quad|qquad|,|;|!|:)/g, ' ');
  // \color{...}{content} -> content
  let colorGuard = 0;
  while (s.indexOf('\\color') >= 0 && colorGuard < 8) {
    colorGuard++;
    const idx = s.indexOf('\\color');
    const cArg = readBraced(s, idx + 6);
    if (!cArg) break;
    const tArg = readBraced(s, cArg.end);
    if (tArg) {
      s = s.slice(0, idx) + cleanLatexFormula(tArg.content) + s.slice(tArg.end);
    } else {
      s = s.slice(0, idx) + s.slice(cArg.end);
    }
  }
  // \boxed{...} / \fbox{...} -> 【...】
  s = replaceBracedCommand(s, '\\boxed', (inner: string) => '【' + cleanLatexFormula(inner).trim() + '】');
  s = replaceBracedCommand(s, '\\fbox', (inner: string) => '【' + cleanLatexFormula(inner).trim() + '】');
  // Unwrap text/font commands (supports nested braces)
  const unwrapCmds = ['\\text', '\\textbf', '\\textit', '\\textrm', '\\textsf', '\\texttt', '\\emph', '\\mathrm', '\\mathbf', '\\mathit', '\\boldsymbol', '\\operatorname', '\\cancel'];
  for (let c = 0; c < unwrapCmds.length; c++) {
    s = replaceBracedCommand(s, unwrapCmds[c], (inner: string) => cleanLatexFormula(inner));
  }
  // \mathbb{R} -> ℝ, \mathcal{F} -> F
  s = replaceBracedCommand(s, '\\mathbb', (inner: string) => {
    const t = inner.trim();
    return BLACKBOARD_MAP[t] || t;
  });
  s = replaceBracedCommand(s, '\\mathcal', (inner: string) => inner.trim());
  // Accents: \bar{x}, \overline{AB}, \hat{y}, \vec{v}, \tilde{a}
  s = replaceBracedCommand(s, '\\vec', (inner: string) => cleanLatexFormula(inner).trim() + '⃗');
  s = replaceBracedCommand(s, '\\hat', (inner: string) => cleanLatexFormula(inner).trim() + '̂');
  s = replaceBracedCommand(s, '\\bar', (inner: string) => cleanLatexFormula(inner).trim() + '̄');
  s = replaceBracedCommand(s, '\\overline', (inner: string) => cleanLatexFormula(inner).trim() + '̄');
  s = replaceBracedCommand(s, '\\tilde', (inner: string) => cleanLatexFormula(inner).trim() + '̃');
  // \pmod{m} -> (mod m)
  s = replaceBracedCommand(s, '\\pmod', (inner: string) => ' (mod ' + cleanLatexFormula(inner).trim() + ')');
  // \binom{n}{k} -> C(n, k)
  let guard = 0;
  while (s.indexOf('\\binom') >= 0 && guard < 12) {
    guard++;
    const idx = s.indexOf('\\binom');
    const a = mathArgument(s, idx + 6);
    if (!a) break;
    const b = mathArgument(s, a.end);
    if (!b) break;
    s = s.slice(0, idx) + 'C(' + cleanLatexFormula(a.content).trim() + ', ' + cleanLatexFormula(b.content).trim() + ')' + s.slice(b.end);
  }
  // \frac / \dfrac / \tfrac / \cfrac -> a/b or (a)/(b)
  const fracCmds = ['\\frac'];
  for (let fc = 0; fc < fracCmds.length; fc++) {
    const fCmd = fracCmds[fc];
    guard = 0;
    while (s.indexOf(fCmd) >= 0 && guard < 12) {
      guard++;
      const idx = s.indexOf(fCmd);
      const a = mathArgument(s, idx + fCmd.length);
      if (!a) break;
      const b = mathArgument(s, a.end);
      if (!b) break;
      const num = cleanLatexFormula(a.content).trim();
      const den = cleanLatexFormula(b.content).trim();
      const nStr = /[+\-\s/]/.test(num) ? '(' + num + ')' : num;
      const dStr = !/^(?:\d+(\.\d+)?|.[⁰¹²³⁴⁵⁶⁷⁸⁹]*)$/.test(den) ? '(' + den + ')' : den;
      s = s.slice(0, idx) + nStr + '/' + dStr + s.slice(b.end);
    }
  }
  // \sqrt[n]{x} or \sqrt{x}
  guard = 0;
  while (s.indexOf('\\sqrt') >= 0 && guard < 12) {
    guard++;
    const idx = s.indexOf('\\sqrt');
    let pos = idx + 5;
    let deg = '';
    if (s[pos] === '[') {
      const closeSq = s.indexOf(']', pos + 1);
      if (closeSq > pos + 1) {
        deg = cleanLatexFormula(s.slice(pos + 1, closeSq)).trim();
        pos = closeSq + 1;
      }
    }
    const arg = mathArgument(s, pos);
    if (!arg) break;
    const inner = cleanLatexFormula(arg.content).trim();
    const prefix = deg ? (toMapped(deg, SUP_MAP) || deg) + '√' : '√';
    const rep = inner.length === 1 || /^\d+$/.test(inner) ? prefix + inner : prefix + '(' + inner + ')';
    s = s.slice(0, idx) + rep + s.slice(arg.end);
  }
  // Row breaks in stray math text
  s = s.replace(/\\\\/g, ' ');
  // Named commands -> Unicode symbols
  s = s.replace(/\\([A-Za-z]+)/g, (m: string, name: string) => {
    const sym = LATEX_SYMBOLS[name];
    return sym !== undefined ? sym : name;
  });
  // Escaped punctuation: \%, \{, \}, \_
  s = s.replace(/\\([%{}_&$#])/g, '$1');
  // Superscripts/subscripts for simple digits/vars
  s = s.replace(/\^\{([^{}]+)\}/g, (m: string, inner: string) => {
    const mapped = toMapped(inner.trim(), SUP_MAP);
    return mapped !== undefined ? mapped : '^(' + inner.trim() + ')';
  });
  s = s.replace(/\^([0-9nixk+-])/g, (_m: string, ch: string) => SUP_MAP[ch] || '^' + ch);
  s = s.replace(/_\{([^{}]+)\}/g, (m: string, inner: string) => {
    const mapped = toMapped(inner.trim(), SUB_MAP);
    return mapped !== undefined ? mapped : '_(' + inner.trim() + ')';
  });
  s = s.replace(/_([0-9nijkxm+-])/g, (_m: string, ch: string) => SUB_MAP[ch] || '_' + ch);
  return s.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
}

export function cleanLatexInText(raw: string): string {
  if (!raw || (raw.indexOf('$') < 0 && raw.indexOf('\\') < 0)) return raw;
  if (raw.includes('\x60')) {
    return raw.split(/(\x60[^\x60]*\x60)/g).map((part: string, index: number) =>
      index % 2 === 1 ? part : cleanMathSegment(part)).join('');
  }
  return cleanMathSegment(raw);
}

function cleanMathSegment(raw: string): string {
  let out = raw;
  // Display math $$...$$
  out = out.replace(/\$\$([\s\S]*?)\$\$/g, (_m: string, body: string) => cleanLatexFormula(body));
  // \[...\]
  out = out.replace(/\\\[([\s\S]*?)\\\]/g, (_m: string, body: string) => cleanLatexFormula(body));
  // \(...\)
  out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_m: string, body: string) => cleanLatexFormula(body));
  // Inline math $...$
  out = out.replace(/\$([^$\n]{1,4096})\$/g, (_m: string, body: string) => cleanLatexFormula(body));
  // Catch stray \boxed{...} / \fbox{...} with nested braces outside delimiters
  if (out.indexOf('\\boxed') >= 0) {
    out = replaceBracedCommand(out, '\\boxed', (inner: string) => '【' + cleanLatexFormula(inner).trim() + '】');
  }
  if (out.indexOf('\\fbox') >= 0) {
    out = replaceBracedCommand(out, '\\fbox', (inner: string) => '【' + cleanLatexFormula(inner).trim() + '】');
  }
  // Catch any stray LaTeX commands outside delimiters
  if (out.indexOf('\\') >= 0) {
    out = out.replace(/\\(?:dfrac|tfrac|cfrac|frac|binom|sqrt|mathbb|mathcal|overline|hat|vec|bar|tilde|times|cdot|div|pm|mp|le|leq|ge|geq|ne|neq|approx|equiv|alpha|beta|gamma|delta|theta|pi|sigma|omega|lambda|mu|phi|infty|sum|int|to|rightarrow|Rightarrow|Leftrightarrow|implies|iff|therefore|because|left|right|text|textbf|textit|mathrm)\b(?:\{[^{}]*\})*/g,
      (m: string) => cleanLatexFormula(m));
  }
  return out;
}

// 轻量原生行内 Markdown 解析：**bold**、*italic*、`code`、[text](url)
export function parseInlineMarkdown(raw: string): MdSpan[] {
  const spans: MdSpan[] = [];
  if (!raw) return spans;
  raw = cleanLatexInText(raw);
  let i = 0;
  let buf = '';
  const flush = (): void => {
    if (buf.length > 0) {
      spans.push({ text: buf, bold: false, italic: false, code: false, link: false });
      buf = '';
    }
  };
  while (i < raw.length) {
    // `code`
    if (raw[i] === '`') {
      const end = raw.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        spans.push({ text: raw.slice(i + 1, end), bold: false, italic: false, code: true, link: false });
        i = end + 1;
        continue;
      }
    }
    // **bold**
    if (raw[i] === '*' && raw[i + 1] === '*') {
      const end = raw.indexOf('**', i + 2);
      if (end > i + 2) {
        flush();
        spans.push({ text: raw.slice(i + 2, end), bold: true, italic: false, code: false, link: false });
        i = end + 2;
        continue;
      }
    }
    // __bold__
    if (raw[i] === '_' && raw[i + 1] === '_') {
      const end = raw.indexOf('__', i + 2);
      if (end > i + 2) {
        flush();
        spans.push({ text: raw.slice(i + 2, end), bold: true, italic: false, code: false, link: false });
        i = end + 2;
        continue;
      }
    }
    // [label](url) -> 只显示 label，避免手表上长 URL 刷屏
    if (raw[i] === '[') {
      const closeBracket = raw.indexOf(']', i + 1);
      if (closeBracket > i + 1 && raw[closeBracket + 1] === '(') {
        const closeParen = raw.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          flush();
          spans.push({ text: raw.slice(i + 1, closeBracket), bold: false, italic: false, code: false, link: true });
          i = closeParen + 1;
          continue;
        }
      }
    }
    // *italic* (avoid list marker or lone asterisk)
    if (raw[i] === '*' && raw[i + 1] !== ' ' && raw[i + 1] !== '*') {
      const end = raw.indexOf('*', i + 1);
      if (end > i + 1 && raw[end - 1] !== ' ') {
        flush();
        spans.push({ text: raw.slice(i + 1, end), bold: false, italic: true, code: false, link: false });
        i = end + 1;
        continue;
      }
    }
    buf += raw[i];
    i++;
  }
  flush();
  return spans;
}

// 轻量块级 Markdown 解析：标题、无序/有序列表、引用、代码块、段落
export function parseMarkdownBlocks(raw: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  const normalized = (raw || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const codeText = codeLines.join('\n').trimEnd();
      if (codeText.length > 0) {
        blocks.push({ kind: 'code', level: 0, marker: '', text: codeText, spans: [] });
      }
      continue;
    }

    // Horizontal rule
    if (/^([-*_]){3,}$/.test(trimmed)) {
      i++;
      continue;
    }

    // Heading #..######
    const hMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (hMatch) {
      const text = hMatch[2].trim();
      blocks.push({
        kind: 'heading',
        level: hMatch[1].length,
        marker: '',
        text: text,
        spans: parseInlineMarkdown(text)
      });
      i++;
      continue;
    }

    // Markdown Table: | h1 | h2 | followed by | --- | --- |
    if (
      trimmed.indexOf('|') >= 0
      && i + 1 < lines.length
      && isTableSeparatorLine(lines[i + 1].trim())
    ) {
      const header = splitTableRow(trimmed);
      const rows: string[][] = [header];
      const cols = header.length;
      i += 2;
      while (i < lines.length) {
        const rowTrim = lines[i].trim();
        if (!rowTrim || rowTrim.indexOf('|') < 0) break;
        if (isTableSeparatorLine(rowTrim)) {
          i++;
          continue;
        }
        const cells = splitTableRow(rowTrim);
        while (cells.length < cols) cells.push('');
        rows.push(cells.slice(0, cols));
        i++;
      }
      if (cols > 0) {
        blocks.push({
          kind: 'table',
          level: 0,
          marker: '',
          text: '',
          spans: [],
          tableRows: rows
        });
      }
      continue;
    }

    // Quote >
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const text = qLines.join(' ').trim();
      if (text) {
        blocks.push({
          kind: 'quote',
          level: 0,
          marker: '',
          text: text,
          spans: parseInlineMarkdown(text)
        });
      }
      continue;
    }

    // Unordered list item
    const ulMatch = /^[-*+]\s+(.*)$/.exec(trimmed);
    if (ulMatch) {
      const text = ulMatch[1].trim();
      blocks.push({
        kind: 'bullet',
        level: 0,
        marker: '•',
        text: text,
        spans: parseInlineMarkdown(text)
      });
      i++;
      continue;
    }

    // Ordered list item
    const olMatch = /^(\d+)[.)]\s+(.*)$/.exec(trimmed);
    if (olMatch) {
      const text = olMatch[2].trim();
      blocks.push({
        kind: 'bullet',
        level: 0,
        marker: olMatch[1] + '.',
        text: text,
        spans: parseInlineMarkdown(text)
      });
      i++;
      continue;
    }

    // Paragraph (merge consecutive plain lines)
    const pLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (!next) break;
      if (
        next.startsWith('```')
        || /^#{1,6}\s+/.test(next)
        || next.startsWith('>')
        || /^[-*+]\s+/.test(next)
        || /^\d+[.)]\s+/.test(next)
        || /^([-*_]){3,}$/.test(next)
        || (next.indexOf('|') >= 0 && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1].trim()))
      ) {
        break;
      }
      pLines.push(next);
      i++;
    }
    const text = pLines.join('\n').trim();
    blocks.push({
      kind: 'paragraph',
      level: 0,
      marker: '',
      text: text,
      spans: parseInlineMarkdown(text)
    });
  }

  return blocks;
}

export interface WatchArcRow {
  id: string;
  isUser: boolean;
  isError: boolean;
  kind: MdBlockKind;
  level: number;
  marker: string;
  spans: MdSpan[];
  plainText: string;
  timeText?: string;
  tableCells?: string[];
  tableRows?: string[][];
  isTableHeader?: boolean;
  rowIndex?: number;
  isFirstOfBlock: boolean;
  isLastOfBlock: boolean;
  gapBefore: number;
}

function isTableSeparatorLine(s: string): boolean {
  if (s.indexOf('-') < 0 || s.indexOf('|') < 0) return false;
  const cleaned = s.replace(/^\||\|$/g, '');
  const parts = cleaned.split('|');
  if (parts.length === 0) return false;
  return parts.every((p: string) => /^:?\s*-{2,}\s*:?$/.test(p.trim()));
}

function stripInlineMarks(cell: string): string {
  const s = cleanLatexInText(cell.trim());
  return s
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  const out: string[] = [];
  let buf = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      buf += '|';
      i++;
      continue;
    }
    if (s[i] === '|') {
      out.push(stripInlineMarks(buf));
      buf = '';
    } else {
      buf += s[i];
    }
  }
  out.push(stripInlineMarks(buf));
  return out;
}

function charDisplayUnits(ch: string): number {
  const code = ch.charCodeAt(0);
  if (code <= 0x7F) return 1.0;
  // Common narrow Unicode math/punctuation symbols
  if (code >= 0x00A0 && code <= 0x024F) return 1.1;
  if (code >= 0x2000 && code <= 0x206F) return 1.1;
  if (code >= 0x2190 && code <= 0x22FF) return 1.3;
  return 2.0;
}

function wrapSpansToLines(spans: MdSpan[], maxUnits: number): MdSpan[][] {
  const lines: MdSpan[][] = [];
  let curLine: MdSpan[] = [];
  let curUnits = 0;

  const pushSpanPiece = (sp: MdSpan, piece: string): void => {
    if (!piece) return;
    if (curLine.length > 0) {
      const prev = curLine[curLine.length - 1];
      if (
        prev.bold === sp.bold
        && prev.italic === sp.italic
        && prev.code === sp.code
        && prev.link === sp.link
      ) {
        prev.text += piece;
        return;
      }
    }
    curLine.push({
      text: piece,
      bold: sp.bold,
      italic: sp.italic,
      code: sp.code,
      link: sp.link
    });
  };

  const commitLine = (): void => {
    if (curLine.length > 0) {
      lines.push(curLine);
      curLine = [];
      curUnits = 0;
    }
  };

  for (let sIdx = 0; sIdx < spans.length; sIdx++) {
    const sp = spans[sIdx];
    const txt = Array.from(sp.text);
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i];
      if (ch === '\n') {
        commitLine();
        continue;
      }
      const w = charDisplayUnits(ch);
      if (curUnits > 0 && curUnits + w > maxUnits) {
        commitLine();
        if (ch === ' ') continue;
      }
      pushSpanPiece(sp, ch);
      curUnits += w;
    }
  }
  commitLine();
  return lines.length > 0 ? lines : [[{ text: '', bold: false, italic: false, code: false, link: false }]];
}

export function buildArcFeedRows(
  lineId: string,
  lineKind: string,
  rawText: string,
  prevLineExists: boolean,
  timeText: string = ''
): WatchArcRow[] {
  const rows: WatchArcRow[] = [];
  if (lineKind === 'user') {
    const clean = cleanLatexInText(rawText.trim());
    const lines = wrapSpansToLines([{ text: clean, bold: false, italic: false, code: false, link: false }], 26);
    for (let i = 0; i < lines.length; i++) {
      const last = i === lines.length - 1;
      rows.push({
        id: lineId + ':u' + i,
        isUser: true,
        isError: false,
        kind: 'paragraph',
        level: 0,
        marker: '',
        spans: [],
        plainText: lines[i][0].text,
        timeText: last ? timeText : '',
        isFirstOfBlock: i === 0,
        isLastOfBlock: last,
        gapBefore: i === 0 ? (prevLineExists ? 10 : 4) : 0
      });
    }
    return rows;
  }

  const isErr = lineKind === 'error';
  const blocks = parseMarkdownBlocks(rawText);
  if (timeText && blocks.length > 0) {
    rows.push({
      id: lineId + ':ts',
      isUser: false,
      isError: false,
      kind: 'paragraph',
      level: 0,
      marker: '',
      spans: [],
      plainText: '',
      timeText: timeText,
      isFirstOfBlock: true,
      isLastOfBlock: true,
      gapBefore: prevLineExists ? 8 : 2
    });
  }
  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const b = blocks[bIdx];
    const gap = (bIdx === 0 && !timeText) ? (prevLineExists ? 10 : 4) : (bIdx === 0 ? 2 : (b.kind === 'heading' ? 8 : 6));
    if (b.kind === 'table' && b.tableRows && b.tableRows.length > 0) {
      // 整张表格作为单个 ArcListItem，避免 ArcList 逐行独立缩放造成行间撕裂和拉伸
      rows.push({
        id: lineId + ':' + bIdx + ':tbl',
        isUser: false,
        isError: isErr,
        kind: 'table',
        level: 0,
        marker: '',
        spans: [],
        plainText: '',
        tableRows: b.tableRows,
        isFirstOfBlock: true,
        isLastOfBlock: true,
        gapBefore: gap
      });
    } else if (b.kind === 'code') {
      const codeLines = b.text.split('\n');
      const wrapped: string[] = [];
      for (let c = 0; c < codeLines.length; c++) {
        const cl = codeLines[c];
        if (!cl) {
          wrapped.push('');
          continue;
        }
        let buf = '';
        let u = 0;
        for (let i = 0; i < cl.length; i++) {
          const ch = cl[i];
          const w = charDisplayUnits(ch);
          if (u > 0 && u + w > 28) {
            wrapped.push(buf);
            buf = ch;
            u = w;
          } else {
            buf += ch;
            u += w;
          }
        }
        if (buf) wrapped.push(buf);
      }
      for (let r = 0; r < wrapped.length; r++) {
        rows.push({
          id: lineId + ':' + bIdx + ':c' + r,
          isUser: false,
          isError: isErr,
          kind: 'code',
          level: 0,
          marker: '',
          spans: [],
          plainText: wrapped[r],
          isFirstOfBlock: r === 0,
          isLastOfBlock: r === wrapped.length - 1,
          gapBefore: r === 0 ? gap : 0
        });
      }
    } else {
      const maxUnits = b.kind === 'heading' ? 22 : (b.kind === 'bullet' || b.kind === 'quote' ? 23 : 26);
      const wrapped = wrapSpansToLines(b.spans, maxUnits);
      for (let r = 0; r < wrapped.length; r++) {
        rows.push({
          id: lineId + ':' + bIdx + ':r' + r,
          isUser: false,
          isError: isErr,
          kind: b.kind,
          level: b.level,
          marker: r === 0 ? b.marker : '',
          spans: wrapped[r],
          plainText: '',
          isFirstOfBlock: r === 0,
          isLastOfBlock: r === wrapped.length - 1,
          gapBefore: r === 0 ? gap : 0
        });
      }
    }
  }
  return rows;
}
