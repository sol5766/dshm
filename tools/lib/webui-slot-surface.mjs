#!/usr/bin/env node
/**
 * 随包 WebUI 官方槽位面扫描器（纯文本扫描，不执行 TypeScript）。
 *
 * 【为什么需要】ArkUI 工作台要靠"槽位 → 原生区域"的对照才能证明第三方插件贡献没被静默丢掉。
 * 官方槽位不写在本仓库里，而是随核心包发到设备上：每个 `@deepseek-ai/dsh-client-ui-*` 包用
 * `declare module '@deepseek-ai/dsh-client-ui-slots'` 扩写 `SlotMap`（渲染槽）与
 * `SlotFactoryMap`（工厂槽）。核心升级后槽位集合会变，所以必须能重新扫、能对账。
 *
 * 【扫描口径】
 *   · 只认 `interface SlotMap` / `interface SlotFactoryMap` 的大括号体，条目形如
 *     `'conversation.input.right': { kind: 'list', scope: 'session' }`；
 *   · 条目名允许单引号 / 双引号 / 裸标识符，可带 `readonly` 与 `?`；
 *   · 只取该条目对象**第一层**的 `kind` / `scope`，嵌套对象里的同名键不算；
 *   · 解析不了的条目（值是类型别名、`Partial<...>` 等）保留 id 并把 kind 记成 `unknown`，
 *     由调用方决定怎么归类——**绝不静默丢弃**。
 *
 * 返回结构：
 *   { slots: [{ id, kind, scope, owner }], factories: [{ id, owner }], files }
 *   `owner` 是包目录名（`@deepseek-ai/` 之后那段），用于定位"哪个官方包贡献了这个槽"。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

const DECLARED_OWNER = /node_modules[\\/]@deepseek-ai[\\/]([^\\/]+)/;
const SOURCE_FILE = /\.(ts|tsx)$/;

/** 去掉块注释与行注释（保留字符串内容不动：只在非字符串状态里跳过）。 */
export function stripComments(source) {
  let out = '';
  let index = 0;
  let quote = '';
  while (index < source.length) {
    const ch = source[index];
    const next = source[index + 1];
    if (quote.length > 0) {
      out += ch;
      if (ch === '\\') { out += next ?? ''; index += 2; continue; }
      if (ch === quote) { quote = ''; }
      index += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; out += ch; index += 1; continue; }
    if (ch === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') { index += 1; }
      continue;
    }
    if (ch === '/' && next === '*') {
      index += 2;
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) { index += 1; }
      index += 2;
      continue;
    }
    out += ch;
    index += 1;
  }
  return out;
}

/** 从 `{` 的位置找到配对的 `}`，返回大括号内部文本；不配时返回 undefined。 */
export function braceBody(source, openIndex) {
  if (source[openIndex] !== '{') { return undefined; }
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    const ch = source[index];
    if (ch === '{') { depth += 1; continue; }
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return source.slice(openIndex + 1, index); }
    }
  }
  return undefined;
}

/** 取条目值对象第一层的 `kind` / `scope`。 */
function readDecoration(body) {
  const decoration = { kind: 'unknown', scope: '' };
  let depth = 0;
  // A compact declaration may place kind and scope on the same line.
  const lines = body.split(/[;\n]/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (depth === 0) {
      const kind = /^kind\??\s*:\s*'([^']+)'/.exec(trimmed);
      if (kind !== null) { decoration.kind = kind[1]; }
      const scope = /^scope\??\s*:\s*'([^']+)'/.exec(trimmed);
      if (scope !== null) { decoration.scope = scope[1]; }
    }
    for (const ch of line) {
      if (ch === '{' || ch === '(' || ch === '[') { depth += 1; }
      if (ch === '}' || ch === ')' || ch === ']') { depth -= 1; }
    }
  }
  return decoration;
}

const ENTRY_HEAD = /^(?:readonly\s+)?(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*\??\s*:\s*/;

/**
 * 扫一份源码里的 `interface SlotMap` / `interface SlotFactoryMap` 条目。
 *
 * **只认第一层**：条目名出现在大括号内的第 0 层，出现在 `owner` / `props` 这类嵌套对象里的同名
 * 键不是槽位。整块走一遍、按层数过滤，不做整段正则——否则嵌套键会被当成槽位收进来。
 */
export function scanSlotDeclarations(text) {
  const source = stripComments(text);
  const slots = [];
  const factories = [];
  for (const name of ['SlotMap', 'SlotFactoryMap']) {
    const header = new RegExp(`interface\\s+${name}\\b`, 'g');
    let hit = header.exec(source);
    while (hit !== null) {
      const open = source.indexOf('{', hit.index);
      const body = open < 0 ? undefined : braceBody(source, open);
      if (body !== undefined) {
        let index = 0;
        let depth = 0;
        let quote = '';
        while (index < body.length) {
          const ch = body[index];
          const atLineStart = index === 0 || /[\s;,]/.test(body[index - 1]);
          if (quote.length === 0 && depth === 0 && atLineStart) {
            const item = ENTRY_HEAD.exec(body.slice(index));
            if (item !== null) {
              const id = item[1] ?? item[2] ?? item[3];
              const afterHead = index + item[0].length;
              if (body[afterHead] === '{') {
                const value = braceBody(body, afterHead) ?? '';
                const decoration = readDecoration(value);
                if (name === 'SlotMap') {
                  slots.push({ id, kind: decoration.kind, scope: decoration.scope });
                } else {
                  factories.push({ id });
                }
                index = afterHead + value.length + 2;
                continue;
              }
              if (name === 'SlotMap') {
                slots.push({ id, kind: 'alias', scope: '' });
              } else {
                factories.push({ id });
              }
              index = afterHead;
              continue;
            }
          }
          if (quote.length > 0) {
            if (ch === '\\') { index += 2; continue; }
            if (ch === quote) { quote = ''; }
            index += 1;
            continue;
          }
          if (ch === '"' || ch === "'" || ch === '`') { quote = ch; index += 1; continue; }
          if (ch === '{' || ch === '(' || ch === '[') { depth += 1; index += 1; continue; }
          if (ch === '}' || ch === ')' || ch === ']') { depth -= 1; index += 1; continue; }
          index += 1;
        }
      }
      hit = header.exec(source);
    }
  }
  return { slots, factories };
}

/** 递归列出目录下的 `.ts` / `.tsx` 源码。 */
export function listSourceFiles(dir) {
  const out = [];
  const walk = (current) => {
    let names = [];
    try {
      names = readdirSync(current);
    } catch (_) {
      return;
    }
    for (const name of names) {
      const full = join(current, name);
      let info;
      try {
        info = statSync(full);
      } catch (_) {
        continue;
      }
      if (info.isDirectory()) {
        if (name === 'node_modules') { continue; }
        walk(full);
        continue;
      }
      if (SOURCE_FILE.test(name)) { out.push(full); }
    }
  };
  walk(dir);
  return out.sort();
}

/** 扫一棵解包后的核心树（dist/core/work 下的 dsh-core-版本 目录），聚合全部官方槽位。 */
export function scanCoreTree(coreRoot) {
  const scoped = join(coreRoot, 'node_modules', '@deepseek-ai');
  if (!existsSync(scoped)) {
    return { root: coreRoot, slots: [], factories: [], files: 0, error: 'missing @deepseek-ai' };
  }
  const files = listSourceFiles(scoped).filter((file) => file.includes(`${sep}src${sep}`));
  const slots = new Map();
  const factories = new Map();
  for (const file of files) {
    const owner = DECLARED_OWNER.exec(file)?.[1] ?? '';
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch (_) {
      continue;
    }
    if (!text.includes('interface SlotMap') && !text.includes('interface SlotFactoryMap')) { continue; }
    const scanned = scanSlotDeclarations(text);
    for (const slot of scanned.slots) {
      if (!slots.has(slot.id)) {
        slots.set(slot.id, { id: slot.id, kind: slot.kind, scope: slot.scope, owner });
      }
    }
    for (const factory of scanned.factories) {
      if (!factories.has(factory.id)) { factories.set(factory.id, { id: factory.id, owner }); }
    }
  }
  const sortById = (left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  return {
    root: coreRoot,
    slots: [...slots.values()].sort(sortById),
    factories: [...factories.values()].sort(sortById),
    files: files.length
  };
}

/** 在 `dist/core/work` 下找解包核心树（同名多份时取最后一次修改的）。 */
export function findCoreTrees(repoRoot) {
  const base = join(repoRoot, 'dist', 'core', 'work');
  if (!existsSync(base)) { return []; }
  const out = [];
  for (const name of readdirSync(base)) {
    const full = join(base, name);
    if (!name.startsWith('dsh-core-') || name.startsWith('.pack-core')) { continue; }
    if (!existsSync(join(full, 'node_modules', '@deepseek-ai'))) { continue; }
    out.push(full);
  }
  return out.sort();
}

/** 从目录名取核心版本（`dsh-core-0.2.3-alpha.3+dshm.28` → `0.2.3-alpha.3+dshm.28`）。 */
export function coreVersionOf(coreRoot) {
  const name = coreRoot.split(/[\\/]/).filter(Boolean).pop() ?? '';
  const stripped = name.replace(/^dsh-core-/, '').replace(/-openharmony-[a-z0-9]+$/, '');
  return stripped;
}
