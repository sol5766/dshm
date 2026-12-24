/**
 * 源码扫描用的小工具（qa-slot-runtime 专用，独立于既有门禁的扫描器）。
 *
 * 只做与语言无关的**结构**读取：去注释、括号/大括号配对、顶层逗号切分、行号换算。
 * 不执行 TypeScript、不依赖 DevEco / oh_modules，保证在任何干净检出上都能跑。
 */

/** 去行注释与块注释；字符串（单/双/反引号）逐字保留，换行数不变。 */
export function stripComments(source) {
  let out = '';
  let index = 0;
  let quote = '';
  while (index < source.length) {
    const ch = source[index];
    const next = source[index + 1];
    if (quote.length > 0) {
      out += ch;
      if (ch === '\\') {
        out += next ?? '';
        index += 2;
        continue;
      }
      if (ch === quote) { quote = ''; }
      index += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      index += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') {
        out += ' ';
        index += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      index += 2;
      out += '  ';
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) {
        out += source[index] === '\n' ? '\n' : ' ';
        index += 1;
      }
      if (index < source.length) { out += '  '; index += 2; }
      continue;
    }
    out += ch;
    index += 1;
  }
  return out;
}

/** 从 `{` 找到配对的 `}`，返回内部文本（不含两端）；不配对返回 undefined。 */
export function braceBody(text, openIndex) {
  if (text[openIndex] !== '{') { return undefined; }
  let depth = 0;
  for (let index = openIndex; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      index += 1;
      while (index < text.length && text[index] !== quote) {
        if (text[index] === '\\') { index += 1; }
        index += 1;
      }
      continue;
    }
    if (ch === '{') { depth += 1; continue; }
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return text.slice(openIndex + 1, index); }
    }
  }
  return undefined;
}

/** 从 `(` 找到配对的 `)`，返回其后的下标；不配对返回 -1。 */
export function closeParen(text, openIndex) {
  if (text[openIndex] !== '(') { return -1; }
  let depth = 0;
  for (let index = openIndex; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      index += 1;
      while (index < text.length && text[index] !== quote) {
        if (text[index] === '\\') { index += 1; }
        index += 1;
      }
      continue;
    }
    if (ch === '(') { depth += 1; continue; }
    if (ch === ')') {
      depth -= 1;
      if (depth === 0) { return index; }
    }
  }
  return -1;
}

/** 按顶层分隔符切分（不切括号 / 大括号 / 方括号 / 字符串内部）。 */
export function splitTopLevel(text, separator = ',') {
  const parts = [];
  let depth = 0;
  let current = '';
  let quote = '';
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (quote.length > 0) {
      current += ch;
      if (ch === '\\') { current += text[index + 1] ?? ''; index += 1; continue; }
      if (ch === quote) { quote = ''; }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; current += ch; continue; }
    if (ch === '(' || ch === '{' || ch === '[') { depth += 1; current += ch; continue; }
    if (ch === ')' || ch === '}' || ch === ']') { depth -= 1; current += ch; continue; }
    if (ch === separator && depth === 0) { parts.push(current); current = ''; continue; }
    current += ch;
  }
  if (current.trim().length > 0) { parts.push(current); }
  return parts;
}

/** 1 基行号。 */
export function lineOf(text, index) {
  let line = 1;
  for (let cursor = 0; cursor < index && cursor < text.length; cursor += 1) {
    if (text[cursor] === '\n') { line += 1; }
  }
  return line;
}

/** 取函数 / 方法体：`function name(` 或 `name(...) {` 之后的大括号内部。 */
export function functionBody(text, name) {
  const patterns = [
    new RegExp(`\\bfunction\\s+${name}\\s*\\(`),
    new RegExp(`\\b${name}\\s*\\([^)]*\\)\\s*(?::\\s*[\\w<>\\[\\]|.]+\\s*)?\\{`)
  ];
  for (const pattern of patterns) {
    const hit = pattern.exec(text);
    if (hit === null) { continue; }
    const open = text.indexOf('{', hit.index);
    if (open < 0) { continue; }
    const body = braceBody(text, open);
    if (body !== undefined) { return { body, start: open + 1 }; }
  }
  return undefined;
}

/** 取调用实参文本：`name(` 之后到配对 `)` 之间。 */
export function callArguments(text, openParenIndex) {
  const close = closeParen(text, openParenIndex);
  if (close < 0) { return undefined; }
  return text.slice(openParenIndex + 1, close);
}
