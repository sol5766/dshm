/**
 * 静态源码事实（纯文本扫描，不装载前端）：ArkUI 侧的 mode 常量 / 别名 / 挂载点，
 * 宿主侧的 mode 常量 / `apply()` 分派（if 比较 / switch case / 处理函数映射表 /
 * 「谓词查表 `pred(mode) !== null` → 单一 handler」的数据表成员分派）。
 *
 * mode 参数不是只看字面量：ArkUI 侧按真实源码追踪**跨方法 mode 参数流** ——
 * `if (mode !== A && … ) { return; }` 的提前返回收窄、`this.callee(…, mode, …)` 的
 * 参数透传，以及组件回调 prop 的真实接线（`Child({ prop: (mode) => this.method(mode, …) })`
 * 与子组件 `this.prop(CONST)`）。只有被这些真实实参 / 收窄证明到的 mode，且落到
 * `this.<field> = mode;` 对应的可达挂载点，才算挂载；不按名字或白名单放行。
 *
 * 这是 qa-slot-runtime 的「不伪造」底座：
 *   · mode 常量可以是字面量，也可以是常量别名（同文件或跨文件 `import { A as B }`）；
 *     解析按别名链求值，环、未知符号、非字面量表达式一律解析失败，**不猜值**；
 *   · 槽位的**真实挂载**必须由 ArkUI 构建树里的 `DesktopNativePluginSurface({...})`
 *     调用点证明：调用点必须位于 `build()`，或位于从 `build()` 可达的 `@Builder` /
 *     方法里；只出现在死方法里的调用点不算挂载（否则"写了但没上屏"会被误判成已挂载）；
 *   · 独立 Web 组件（自带 ArkWeb 的整域回退面）也算挂载，但必须同时满足：其 `build()`
 *     可达代码（含被 `build()` 引用的 `@Builder` / 方法，例如 `this.pageWeb()`）里真的
 *     挂 `Web(...)`、文档开始脚本真把形态注进 `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__`，
 *     且**调用点**落在可达构建树内并证明得出具体 mode。注入证据只认两种形态：
 *       – 动态：脚本写 `this.mode`（形态由调用点决定，调用点必须给可解析的具体 mode）；
 *       – 固定：脚本写某个**已声明 mode 常量**（直接常量，或 `JSON.stringify(CONST)`
 *         的局部别名）；调用点省略 mode 时按该固定 mode 归属，另给不一致的 mode 判未证明。
 *     只按组件名 / 常量字面量放行一律不做；
 *   · 一个固定 mode 承载多个槽（`settings-domain` 这类）时，组件还必须把**精确槽 id**
 *     注进 `__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__`（取自 `this.<field>`），调用点必须给
 *     该 field 一个可解析的字符串；挂载按「mode + 精确槽 id」记账，只按 mode 存在
 *     不放行（否则 17 个槽会被一处挂载一起蒙绿）；
 *   · 槽级 mode 里的**工厂行**没有 DOM 槽位，不按 Web 槽验收：契约 anchor 点名的专用
 *     原生投影视图必须存在，且**真的在 build() 可达树里被实例化**，否则同样算未挂载；
 *   · `mode:` 实参只接受**已声明的 mode 值**（`DESKTOP_NATIVE_PLUGIN_MODE_*` 的取值）；
 *     槽位 id / `data-*` 之类的同形字符串不会被误认成 mode，未挂载的 mode 不会被蒙成已挂载；
 *   · 宿主的 mode 必须真的进 `apply(ctx)` 的分派，且处理函数不是空壳。
 * 它不执行 DOM；真实 client.js 装载与槽位台账读数见 tools/qa-slot-dom-integration.mjs。
 *
 * 解析核心 `parseArkui` / `parseHost` 是纯函数（输入源码文本），既给门禁跑真实树，
 * 也给 `--self-test` 跑合成源码，避免"门禁恒真"。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  braceBody,
  callArguments,
  closeParen,
  functionBody,
  lineOf,
  splitTopLevel,
  stripComments
} from './source-text.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const ETS_ROOT = join(REPO_ROOT, 'entry', 'src', 'main', 'ets');
export const SURFACE_FILE = join(ETS_ROOT, 'desktop', 'DesktopNativePluginSurface.ets');
export const HOST_CLIENT = join(
  REPO_ROOT, 'hostcore', 'plugins', 'dshm-native-plugin-surface', 'lib', 'client.js'
);

/** 组件缺省 mode（`@Prop mode: string = DESKTOP_NATIVE_PLUGIN_MODE_SETTINGS`）。 */
export const DEFAULT_SURFACE_MODE = 'settings';

/** 原生插件面主组件：由 ③ 的专线解析覆盖，独立 Web 组件扫描跳过它以免重复计点。 */
const PRIMARY_SURFACE = 'DesktopNativePluginSurface';

/** 声明的 mode 常量命名口径；别名常量本身不必带这个前缀。 */
const MODE_CONST_NAME = /^DESKTOP_NATIVE_PLUGIN_MODE_[A-Z0-9_]+$/;
/** 简单标识符（常量引用）。 */
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** 声明扫描时要跳过的关键字（`if (...)` 这类不是方法声明）。 */
const NOT_A_METHOD = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'new', 'typeof',
  'delete', 'void', 'await', 'yield', 'do', 'else', 'constructor', 'super', 'this'
]);

/** 只认单/双/反引号包裹的纯字面量；含插值或拼接一律返回 undefined。 */
function literalOf(expr) {
  const value = expr.trim();
  const hit = /^'([^'\\]*)'$/.exec(value) ?? /^"([^"\\]*)"$/.exec(value) ?? /^`([^`$\\]*)`$/.exec(value);
  return hit === null ? undefined : hit[1];
}

/** 从 `[` 找到配对的 `]`，返回其下标（用于读宿主数据表）；不配对返回 -1。 */
function bracketClose(text, openIndex) {
  if (text[openIndex] !== '[') { return -1; }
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
    if (ch === '[') { depth += 1; continue; }
    if (ch === ']') {
      depth -= 1;
      if (depth === 0) { return index; }
    }
  }
  return -1;
}

/**
 * 取文件里的**顶层**方法 / 函数声明（含 `@Builder`），供构建树可达性分析。
 * 嵌套调用（`Column() { ... }`、回调块）会被"被别的声明包含"这条规则剔掉，
 * 因此不会被误当成可达性容器。
 */
function topLevelContainers(clean) {
  const candidates = [];
  const declaration = /^[ \t]*(?:@[A-Za-z_$][\w$]*(?:\s*\([^)]*\))?\s+)*(?:(?:export|default|private|public|protected|static|async|override|readonly|function)\s+)*([A-Za-z_$][\w$]*)\s*\(/gm;
  for (const hit of clean.matchAll(declaration)) {
    const name = hit[1];
    if (NOT_A_METHOD.has(name)) { continue; }
    const open = clean.indexOf('(', hit.index);
    if (open < 0) { continue; }
    const close = closeParen(clean, open);
    if (close < 0) { continue; }
    let cursor = close + 1;
    while (cursor < clean.length && (clean[cursor] === ' ' || clean[cursor] === '\t')) { cursor += 1; }
    if (clean[cursor] === ':') {
      // 返回类型注解：在 `{` / `;` / 行尾之间找函数体。
      let probe = cursor + 1;
      while (probe < clean.length && clean[probe] !== '{' && clean[probe] !== ';' && clean[probe] !== '\n') {
        probe += 1;
      }
      cursor = probe;
    }
    if (clean[cursor] !== '{') { continue; }
    const body = braceBody(clean, cursor);
    if (body === undefined) { continue; }
    candidates.push({
      name,
      start: hit.index,
      end: cursor + 1 + body.length,
      body,
      // 顶层 `@Builder function`：声明不缩进，且声明头（含上一行装饰器）里有 `@Builder`。
      globalBuilder: /@Builder\b/.test(hit[0]) && /^[ \t]*/.exec(hit[0])[0].length === 0
    });
  }
  return candidates.filter((row) => !candidates.some((other) =>
    other !== row && other.start < row.start && row.end <= other.end));
}

/**
 * 构建树可达性：根是每个 `build()`，以及顶层 `@Builder function`（可被其它文件引用）。
 * 边是同一个文件内的名字引用（`this.name(` / `name(`）—— 拿不准时宁可算"可达"，
 * 但绝不把完全没人引用的死方法算成挂载点。
 */
function reachableContainers(containers) {
  const byName = new Map();
  for (const row of containers) {
    if (!byName.has(row.name)) { byName.set(row.name, []); }
    byName.get(row.name).push(row);
  }
  const reachable = new Set();
  const queue = containers
    .filter((row) => row.name === 'build' || row.globalBuilder === true)
    .map((row) => row.name);
  while (queue.length > 0) {
    const name = queue.pop();
    if (reachable.has(name)) { continue; }
    reachable.add(name);
    for (const row of byName.get(name) ?? []) {
      for (const hit of row.body.matchAll(/(?:this\s*\.\s*)?([A-Za-z_$][\w$]*)\s*\(/g)) {
        const target = hit[1];
        if (target !== name && byName.has(target) && !reachable.has(target)) { queue.push(target); }
      }
    }
  }
  return reachable;
}

/**
 * 文件里的 `struct NAME { … }` 声明及其结构体文本（含嵌套在原文件中的 body）。
 * 只用于识别"自带 ArkWeb 的独立组件"，不参与 mode 常量解析。
 */
function structBodies(clean) {
  const rows = [];
  for (const hit of clean.matchAll(/\bstruct\s+([A-Za-z_$][\w$]*)\s*\{/g)) {
    const open = clean.indexOf('{', hit.index);
    const body = braceBody(clean, open);
    if (body === undefined) { continue; }
    rows.push({ name: hit[1], start: hit.index, end: open + 1 + body.length, body });
  }
  return rows;
}

/** 注入脚本里 marker 的取值来源符号：`'…MARKER=' + NAME + …` 或 `…MARKER = NAME;`。 */
function markerSourceOf(text, marker) {
  const concat = new RegExp(`${marker}\\s*=\\s*'\\s*\\+\\s*([A-Za-z_$][\\w$.]*)`).exec(text);
  if (concat !== null) { return concat[1]; }
  const direct = new RegExp(`${marker}\\s*=\\s*([A-Za-z_$][\\w$.]*)\\s*[;,)']`).exec(text);
  return direct === null ? undefined : direct[1];
}

/** 方法内的 `const NAME: string = JSON.stringify(EXPR)` 的 EXPR（固定形态 / 精确槽 id）。 */
function localStringExpr(text, name) {
  const pattern = new RegExp(
    `(?:const|let|var)\\s+${name}\\s*:\\s*string\\s*=\\s*JSON\\.stringify\\s*\\(([^()]*)\\)`
  );
  const hit = pattern.exec(text);
  return hit === null ? undefined : hit[1].trim();
}

/** 脚本是否把 `this.<field>` 注进精确槽 id marker；没有则返回空串。 */
function slotFieldOf(text) {
  if (!text.includes('__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__')) { return ''; }
  const source = markerSourceOf(text, '__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__');
  if (source === undefined) { return ''; }
  const expr = localStringExpr(text, source) ?? source;
  const hit = /^this\.([A-Za-z_$][\w$]*)$/.exec(expr);
  return hit === null ? '' : hit[1];
}

/**
 * 文档开始脚本的注入证据（没有证据返回 undefined）：
 *   · `dynamic: true`：脚本写 `this.mode`，形态由调用点决定；
 *   · `mode: '…'`：脚本写**已声明 mode 常量**（直接常量或 `JSON.stringify(CONST)` 别名），
 *     形态固定 —— `settings-domain` 这类一页多槽的组件就是这种固定形态；
 *   · `slotField`：脚本把 `this.<field>` 注进 `__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__`，
 *     说明该实例由**精确槽 id** 选中；空串表示不是槽级页面。
 */
function injectionOf(text, modeValueOf) {
  if (!text.includes('__DSHM_NATIVE_PLUGIN_SURFACE_MODE__')) { return undefined; }
  const slotField = slotFieldOf(text);
  if (/this\s*\.\s*mode\b/.test(text)) { return { dynamic: true, mode: undefined, slotField }; }
  const source = markerSourceOf(text, '__DSHM_NATIVE_PLUGIN_SURFACE_MODE__');
  if (source === undefined) { return undefined; }
  const expr = /^this\./.test(source) ? undefined : (localStringExpr(text, source) ?? source);
  if (expr === undefined) { return { dynamic: true, mode: undefined, slotField }; }
  const mode = modeValueOf(expr);
  if (mode === undefined) { return undefined; }
  return { dynamic: false, mode, slotField };
}

/**
 * 独立 Web 组件判定（行为证据，不按组件名放行）：
 *   · 结构体有 `build()`；
 *   · `build()` **可达**代码（含被引用的 `@Builder` / 方法）里真的挂载 `Web(...)`；
 *   · 文档开始脚本把形态与（槽级组件的）精确槽 id 真注进页面 marker。
 * 只有"构建树里出现 Web"或"只写常量脚本"都不算 —— 那证明不了运行时会向页面注入形态。
 */
function webSurfaceOf(body, modeValueOf) {
  const containers = topLevelContainers(body);
  const reachable = reachableContainers(containers);
  if (!reachable.has('build')) { return undefined; }
  if (!containers.some((row) => reachable.has(row.name) && /\bWeb\s*\(/.test(row.body))) {
    return undefined;
  }
  for (const row of containers) {
    if (!reachable.has(row.name)) { continue; }
    for (const hit of row.body.matchAll(/runJavaScriptOnDocumentStart\s*\(/g)) {
      const open = row.body.indexOf('(', hit.index);
      const arg = callArguments(row.body, open);
      if (arg === undefined) { continue; }
      let script = arg;
      const ref = /^\s*this\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(arg);
      if (ref !== null) {
        const found = containers.find((item) => item.name === ref[1]);
        if (found === undefined || !reachable.has(found.name)) { continue; }
        script = found.body;
      }
      const injection = injectionOf(script, modeValueOf);
      if (injection !== undefined) { return injection; }
    }
  }
  return undefined;
}

/**
 * 纯解析：`files` 是 `{ rel, text }` 数组（已读入内存的 .ets 源码）。
 * @returns {{constants: object[], byName: Map<string,string>, mounts: object[], mountByMode: Map<string,object>, mountedModes: Set<string>, orphanModes: object[], unresolved: string[], errors: string[], warnings: string[], modeParamFiles: number}}
 */
/* ─────────────────── 真实几何消费事实 ───────────────────
   槽位"有挂载点"只证明组件被实例化；还要证明这块 Web 真的拿到可布局的几何，
   否则组件以 0 高存在，内容永远不上屏。这里只做**文本可证**的部分：
   · 挂载点自身的修饰链（.width/.height/.layoutWeight/.constraintSize/.position）与
     props 里的 slotWidth/slotHeight；
   · 挂载组件所在文件是否有任何确定的宽高消费（.width(/.height(）与测量回调。
   不猜运行期尺寸，定位不到的挂载点记 located=false（不据此判红，也不放行成绿）。 */

const COMPONENT_CALL = /\b([A-Z][A-Za-z0-9_]*)\s*\(/;
const SIZE_ARG = /^\s*(?:'([^']*)'|(\d+(?:\.\d+)?))\s*$/;

/** 行号（1 基）→ 文件内偏移；定位不到返回 -1。 */
function offsetOfLine(text, line) {
  if (!Number.isFinite(line) || line < 1) { return -1; }
  let index = 0;
  for (let i = 1; i < line; i++) {
    const next = text.indexOf('\n', index);
    if (next < 0) { return -1; }
    index = next + 1;
  }
  return index;
}

/** 尺寸字面量：0 / '0' / '0%' / '100%' / 数字 / 'auto' 才能判成"确定几何"。 */
function sizeOfArg(arg) {
  const hit = SIZE_ARG.exec(String(arg ?? ''));
  if (hit === null) { return undefined; }
  if (hit[1] !== undefined) {
    const raw = hit[1].trim();
    if (/^\d+(?:\.\d+)?%$/.test(raw)) { return Number(raw.slice(0, -1)); }
    if (/^\d+(?:\.\d+)?$/.test(raw)) { return Number(raw); }
    if (raw === 'auto') { return 1; }
    return undefined;
  }
  return Number(hit[2]);
}

/**
 * 解析一次挂载调用的几何：props 的 slotWidth/slotHeight、调用后的修饰链。
 * @returns {{component:string, located:boolean, sized:boolean, zero:boolean, evidence:string[]}}
 */
export function geometryOfCall(text, line) {
  const result = { component: '', located: false, sized: false, zero: false, evidence: [] };
  const start = offsetOfLine(text, line);
  if (start < 0) { return result; }
  const window = text.slice(start, start + 2400);
  const hit = COMPONENT_CALL.exec(window);
  if (hit === null) { return result; }
  // 只认与记录行同一行的调用：跨行命中会把别的组件当成本挂载的几何来源。
  if (window.slice(0, hit.index).includes('\n')) { return result; }
  result.component = hit[1];
  result.located = true;
  const callAt = start + hit.index;
  const open = text.indexOf('(', callAt);
  const close = closeParen(text, open);
  const args = close < 0 ? '' : text.slice(open + 1, close);
  // props：槽级几何可以直接由 slotWidth/slotHeight 给出（16 / 32 这类固定位）。
  for (const match of args.matchAll(/\bslot(Width|Height)\s*:\s*(\d+(?:\.\d+)?)/g)) {
    const value = Number(match[2]);
    result.evidence.push(`slot${match[1]}=${match[2]}`);
    if (value > 0) { result.sized = true; }
  }
  // 修饰链：只认紧跟这次调用的连续修饰，遇到非修饰 token 即停（避免串到下一个组件）。
  if (close >= 0) {
    let cursor = close + 1;
    for (;;) {
      const rest = text.slice(cursor, cursor + 400);
      const lead = /^\s*/.exec(rest)[0].length;
      const chainHit = /^\.\s*(width|height|layoutWeight|constraintSize|position|onAreaChange|onSizeChange|flexGrow|key|id)\s*\(/
        .exec(rest.slice(lead));
      if (chainHit === null) { break; }
      const openAt = text.indexOf('(', cursor + lead);
      const endAt = closeParen(text, openAt);
      if (endAt < 0) { break; }
      const argText = text.slice(openAt + 1, endAt).trim();
      const name = chainHit[1];
      if (name === 'width' || name === 'height') {
        const value = sizeOfArg(argText);
        result.evidence.push(`${name}(${argText})`);
        if (value === 0) { result.zero = true; }
        if (value !== undefined && value > 0) { result.sized = true; }
      } else if (name === 'layoutWeight') {
        const value = sizeOfArg(argText);
        result.evidence.push(`layoutWeight(${argText})`);
        if (value !== undefined && value > 0) { result.sized = true; }
      } else if (name === 'onAreaChange' || name === 'onSizeChange') {
        result.evidence.push(`${name}(…)`);
        result.sized = true;
      } else {
        result.evidence.push(`${name}(…)`);
      }
      cursor = endAt + 1;
    }
  }
  return result;
}

/** 组件文件是否存在"确定的宽高消费"：有 .width(/.height( 或尺寸回调即为真实消费几何。 */
export function consumesGeometry(text) {
  const clean = stripComments(String(text ?? ''));
  return /\.\s*(?:width|height)\s*\(/.test(clean)
    || /\.\s*on(?:Area|Size)Change\s*\(/.test(clean)
    || /LayoutBuilder\s*\(/.test(clean);
}

export function parseArkui(files) {
  /* ① 常量表：所有 `const NAME: string = 表达式`，外加 import 重命名别名。 */
  const symbols = new Map(); // name -> { expr, file, line }
  const importAliases = new Map(); // 本地别名 -> 被导入的符号名
  const declarations = [];
  for (const { rel, text } of files) {
    const clean = stripComments(text);
    for (const hit of clean.matchAll(/(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*:\s*string\s*=\s*([^;\n]+)/g)) {
      const name = hit[1];
      const expr = hit[2].trim();
      const line = lineOf(clean, hit.index);
      declarations.push({ name, expr, file: rel, line });
      if (!symbols.has(name)) { symbols.set(name, { expr, file: rel, line }); }
    }
    for (const hit of clean.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*'/g)) {
      for (const part of splitTopLevel(hit[1])) {
        const renamed = /^\s*([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)\s*$/.exec(part);
        if (renamed !== null) { importAliases.set(renamed[2], renamed[1]); }
      }
    }
  }

  /** 沿常量别名链求字面量；环 / 非字面量一律 undefined（不猜值）。 */
  const resolveName = (name) => {
    const trail = new Set();
    let current = name;
    for (let step = 0; step < 32; step += 1) {
      if (trail.has(current)) { return undefined; }
      trail.add(current);
      const symbol = symbols.get(current);
      if (symbol === undefined) {
        const imported = importAliases.get(current);
        if (imported === undefined) { return undefined; }
        current = imported;
        continue;
      }
      const literal = literalOf(symbol.expr);
      if (literal !== undefined) { return literal; }
      if (!IDENTIFIER.test(symbol.expr)) { return undefined; }
      current = symbol.expr;
    }
    return undefined;
  };

  /* ② 已声明 mode 值：只有 `DESKTOP_NATIVE_PLUGIN_MODE_*` 的取值才算 mode。 */
  const declaredModes = new Set();
  const constants = [];
  const byName = new Map();
  for (const row of declarations) {
    const value = resolveName(row.name);
    if (value !== undefined) { byName.set(row.name, value); }
    if (!MODE_CONST_NAME.test(row.name)) { continue; }
    if (value === undefined) { continue; }
    declaredModes.add(value);
    constants.push({ name: row.name, value, file: row.file, line: row.line });
  }

  /** 表达式 → 已声明 mode 值；不是 mode（槽位 id / 普通字符串 / 未知符号）返回 undefined。 */
  const modeValueOf = (expr) => {
    const value = expr.trim();
    if (value.length === 0) { return undefined; }
    const literal = literalOf(value);
    if (literal !== undefined) { return declaredModes.has(literal) ? literal : undefined; }
    if (!IDENTIFIER.test(value)) { return undefined; }
    const resolved = resolveName(value);
    return resolved !== undefined && declaredModes.has(resolved) ? resolved : undefined;
  };

  /* ③ 逐文件：mode 字段、mode 参数、挂载点（含构建树可达性）。 */
  const fieldValues = new Map(); // rel -> Map field -> Set(values)
  const modeParams = new Map(); // rel -> Map method -> { index, fallback, fields }
  const rawMounts = [];
  const warnings = [];
  const errors = [];

  for (const { rel, text } of files) {
    const clean = stripComments(text);
    const fieldMap = new Map();
    const remember = (field, expr) => {
      const value = modeValueOf(expr);
      if (value === undefined) { return; }
      if (!fieldMap.has(field)) { fieldMap.set(field, new Set()); }
      fieldMap.get(field).add(value);
    };
    for (const hit of clean.matchAll(/this\.(\w+)\s*=\s*([^;\n]+)/g)) {
      remember(hit[1], hit[2]);
    }
    for (const hit of clean.matchAll(
      /(?:private\s+|public\s+|protected\s+)?(\w+)\s*:\s*string\s*=\s*([^;\n]+)/g
    )) {
      remember(hit[1], hit[2]);
    }
    fieldValues.set(rel, fieldMap);

    const methods = new Map();
    for (const hit of clean.matchAll(/\b(\w+)\s*\(([^)]*)\)\s*(?::\s*[^{]+)?\{/g)) {
      const params = splitTopLevel(hit[2]);
      const index = params.findIndex((param) => /^\s*mode\s*:\s*string\b/.test(param));
      if (index < 0) { continue; }
      const fallbackExpr = /=\s*([^,]+)$/.exec(params[index]);
      // 只有"本方法自己把 mode 参数写进字段"才是挂载透传；仅比较参数（如
      // `shellSlotModeKnown(mode)`）不是挂载，不能因为同文件别的方法赋值就误认。
      const open = hit.index + hit[0].length - 1;
      const fields = new Set(
        [...(braceBody(clean, open) ?? '').matchAll(/this\.(\w+)\s*=\s*mode\s*;/g)].map((row) => row[1])
      );
      methods.set(hit[1], {
        index,
        fallback: fallbackExpr === null ? undefined : modeValueOf(fallbackExpr[1]),
        fields
      });
    }
    if (methods.size > 0) { modeParams.set(rel, methods); }

    const containers = topLevelContainers(clean);
    const reachable = reachableContainers(containers);
    for (const hit of clean.matchAll(/\bDesktopNativePluginSurface\s*\(/g)) {
      const open = clean.indexOf('(', hit.index);
      const args = callArguments(clean, open);
      if (args === undefined) {
        errors.push(`${rel}:${lineOf(clean, hit.index)} 的 DesktopNativePluginSurface 调用括号不配对`);
        continue;
      }
      const trimmed = args.trim();
      if (!trimmed.startsWith('{')) {
        errors.push(`${rel}:${lineOf(clean, hit.index)} 的挂载实参不是对象字面量，无法证明 mode`);
        continue;
      }
      const props = trimmed.slice(1, trimmed.lastIndexOf('}'));
      const top = new Map();
      for (const part of splitTopLevel(props)) {
        const colon = part.indexOf(':');
        if (colon < 0) { continue; }
        top.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
      }
      const container = containers.filter((row) => row.start < hit.index && hit.index < row.end).pop();
      rawMounts.push({
        file: rel,
        line: lineOf(clean, hit.index),
        modeExpr: top.get('mode') ?? '',
        sessionId: top.has('sessionId'),
        defaulted: !top.has('mode'),
        container: container === undefined ? '' : container.name,
        reachable: container !== undefined && reachable.has(container.name)
      });
    }
  }

  const mounts = [];
  const unresolved = [];
  const pushMount = (base, mode, via) => {
    mounts.push({ ...base, mode, via });
  };

  for (const raw of rawMounts) {
    if (raw.defaulted) {
      if (!raw.reachable) {
        unresolved.push(
          `${raw.file}:${raw.line} 的挂载点不在 build() 可达的构建函数内（${raw.container || '顶层'}）`
        );
        continue;
      }
      pushMount(raw, DEFAULT_SURFACE_MODE, 'component-default');
      continue;
    }
    let resolved = [];
    let why = '';
    const expr = raw.modeExpr.trim();
    const direct = modeValueOf(expr);
    if (direct !== undefined) {
      resolved = [direct];
    } else if (/^this\.(\w+)$/.test(expr)) {
      const field = /^this\.(\w+)$/.exec(expr)[1];
      const values = fieldValues.get(raw.file)?.get(field);
      resolved = values === undefined ? [] : [...values];
      if (resolved.length === 0) { why = '字段没有解析到已声明 mode 的赋值'; }
    } else if (IDENTIFIER.test(expr)) {
      why = resolveName(expr) === undefined ? '常量无法解析' : '常量值不是已声明的 mode';
    } else {
      why = '不是常量 / 字段引用';
    }
    if (resolved.length === 0) {
      unresolved.push(
        `${raw.file}:${raw.line} 的 mode 表达式 \`${raw.modeExpr}\` 无法解析到已声明 mode（${why}）`
      );
      continue;
    }
    if (!raw.reachable) {
      unresolved.push(
        `${raw.file}:${raw.line} 的挂载点不在 build() 可达的构建函数内（${raw.container || '顶层'}）`
      );
      continue;
    }
    for (const mode of resolved) { pushMount(raw, mode, 'direct-or-field'); }
  }

  // `this.openPluginShellTarget(..., MODE_X)`：被调方法 `this.field = mode;`，
  // 且该 field 真的作为**可达**挂载点的 mode 表达式出现 ⇒ 该常量也是真实挂载。
  const fieldMounts = new Map();
  const fieldMountSession = new Map(); // rel -> Map(field -> 该挂载点是否带 sessionId)
  const fieldMountLine = new Map(); // `${rel}|${field}` -> 首个可达挂载点行号
  for (const raw of rawMounts) {
    if (!raw.reachable) { continue; }
    const hit = /^this\.(\w+)$/.exec(raw.modeExpr);
    if (hit === null) { continue; }
    if (!fieldMounts.has(raw.file)) { fieldMounts.set(raw.file, new Set()); }
    fieldMounts.get(raw.file).add(hit[1]);
    if (!fieldMountSession.has(raw.file)) { fieldMountSession.set(raw.file, new Map()); }
    const sessions = fieldMountSession.get(raw.file);
    sessions.set(hit[1], sessions.get(hit[1]) === true || raw.sessionId === true);
    const lineKey = `${raw.file}|${hit[1]}`;
    if (!fieldMountLine.has(lineKey)) { fieldMountLine.set(lineKey, raw.line); }
  }
  for (const { rel, text } of files) {
    const methods = modeParams.get(rel);
    if (methods === undefined) { continue; }
    const clean = stripComments(text);
    const usedFields = fieldMounts.get(rel) ?? new Set();
    for (const [method, info] of methods) {
      // 逐方法校验：本方法必须自己把 mode 参数写进某个可达挂载点的字段。
      if (![...info.fields].some((field) => usedFields.has(field))) { continue; }
      for (const call of clean.matchAll(new RegExp(`this\\.${method}\\s*\\(`, 'g'))) {
        const open = clean.indexOf('(', call.index);
        const args = callArguments(clean, open);
        if (args === undefined) { continue; }
        const parts = splitTopLevel(args);
        const expr = info.index < parts.length ? parts[info.index] : '';
        const resolved = expr.trim().length > 0
          ? (modeValueOf(expr) === undefined ? [] : [modeValueOf(expr)])
          : (info.fallback === undefined ? [] : [info.fallback]);
        if (resolved.length === 0) {
          if (expr.trim().length > 0) {
            // 动态实参（变量 / 三元 / 映射查表）无法静态证明：记提示，不冒充"已挂载"；
            // 对应契约行仍会因为没有可解析的挂载点而判红。
            warnings.push(`${rel}:${lineOf(clean, call.index)} 的 ${method} mode 实参 \`${expr.trim()}\` 无法静态解析`);
          }
          continue;
        }
        for (const mode of resolved) {
          pushMount({
            file: rel,
            line: lineOf(clean, call.index),
            modeExpr: `${method}#${info.index}`,
            sessionId: true,
            defaulted: false,
            container: '',
            reachable: true
          }, mode, 'mode-parameter');
        }
      }
    }
  }

  /* ③b 跨方法 mode 参数流（纯文本推导，不按名字放行）：
     起点 = 字面量 / 常量实参，以及 `if (mode !== A && … && mode !== D) { return; }`
            这种**提前返回的收窄**（继续往下执行时 mode 只能落在该集合）；
     边   = `this.callee(…, mode, …)` 的参数透传，以及组件回调 prop 的真实实参接线
            （`Child({ prop: (mode) => this.method(mode, …) })` + 子组件 `this.prop(CONST)`）；
     终点 = `this.<field> = mode;`，且该 field 真的是**可达挂载点**的 mode 表达式。
     只有被真实实参 / 收窄证明到的 mode 才记挂载；guard 只收窄、不放宽，映射查表不猜值。 */
  const guardModesOf = (body) => {
    let result;
    for (const hit of body.matchAll(/\bif\s*\(/g)) {
      const open = body.indexOf('(', hit.index);
      if (open < 0) { continue; }
      const close = closeParen(body, open);
      if (close < 0) { continue; }
      let cursor = close + 1;
      while (cursor < body.length && /\s/.test(body[cursor])) { cursor += 1; }
      if (body[cursor] !== '{') { continue; }
      const block = braceBody(body, cursor);
      if (block === undefined || !/^\s*return\b/.test(block)) { continue; }
      const terms = body.slice(open + 1, close).split('&&').map((term) => term.trim());
      if (terms.length === 0) { continue; }
      const modes = new Set();
      let wellFormed = true;
      for (const term of terms) {
        const negative = /^mode\s*(?:!==|!=)\s*([A-Za-z_$][\w$]*|'[^']*'|"[^"]*")$/.exec(term) ??
          /^([A-Za-z_$][\w$]*|'[^']*'|"[^"]*")\s*(?:!==|!=)\s*mode$/.exec(term);
        if (negative === null) { wellFormed = false; break; }
        const mode = modeValueOf(negative[1]);
        if (mode === undefined) { wellFormed = false; break; }
        modes.add(mode);
      }
      if (!wellFormed || modes.size === 0) { continue; }
      result = result === undefined
        ? modes
        : new Set([...result].filter((mode) => modes.has(mode)));
    }
    return result;
  };

  const fileParsed = new Map(); // rel -> { clean, containers }
  const methodLine = new Map(); // `${rel}|${name}` -> line
  for (const { rel, text } of files) {
    const clean = stripComments(text);
    const containers = topLevelContainers(clean);
    fileParsed.set(rel, { clean, containers });
    const methods = modeParams.get(rel);
    if (methods === undefined) { continue; }
    for (const row of containers) {
      if (methods.has(row.name)) { methodLine.set(`${rel}|${row.name}`, lineOf(clean, row.start)); }
    }
  }

  const flowNodes = new Map(); // key -> Set(mode)
  const flowNode = (key) => {
    if (!flowNodes.has(key)) { flowNodes.set(key, new Set()); }
    return flowNodes.get(key);
  };
  const flowEdges = [];
  const methodKey = (rel, name) => `M|${rel}|${name}`;
  const propKey = (rel, struct, name) => `P|${rel}|${struct}|${name}`;

  // 起点 1：方法体里的提前返回收窄（只收窄；没有这种 guard 的方法不会凭空得到 mode）。
  for (const [rel, methods] of modeParams) {
    const parsed = fileParsed.get(rel);
    if (parsed === undefined) { continue; }
    for (const row of parsed.containers) {
      if (!methods.has(row.name)) { continue; }
      const modes = guardModesOf(row.body);
      if (modes === undefined) { continue; }
      for (const mode of modes) { flowNode(methodKey(rel, row.name)).add(mode); }
    }
  }

  // 起点 2 / 转发边：同文件 `this.callee(…)` 的常量实参与 `mode` 参数透传。
  for (const [rel, methods] of modeParams) {
    const parsed = fileParsed.get(rel);
    if (parsed === undefined) { continue; }
    for (const row of parsed.containers) {
      const caller = methods.get(row.name);
      for (const call of row.body.matchAll(/this\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
        const callee = methods.get(call[1]);
        if (callee === undefined) { continue; }
        const open = row.body.indexOf('(', call.index);
        const args = callArguments(row.body, open);
        if (args === undefined) { continue; }
        const parts = splitTopLevel(args);
        const expr = callee.index < parts.length ? parts[callee.index].trim() : '';
        if (expr.length === 0) {
          if (callee.fallback !== undefined) { flowNode(methodKey(rel, call[1])).add(callee.fallback); }
          continue;
        }
        const mode = modeValueOf(expr);
        if (mode !== undefined) {
          flowNode(methodKey(rel, call[1])).add(mode);
        } else if (caller !== undefined && expr === 'mode') {
          flowEdges.push([methodKey(rel, row.name), methodKey(rel, call[1])]);
        }
      }
    }
  }

  // 组件回调 prop：声明 → 实例化接线（箭头把自身 mode 实参交给父方法）→ 子组件调用点。
  const propsByStruct = new Map(); // struct -> Map(prop -> { modeIndex })
  const structInfo = new Map(); // struct -> { rel, start, end, body }
  for (const { rel, text } of files) {
    for (const row of structBodies(stripComments(text))) {
      if (!structInfo.has(row.name)) { structInfo.set(row.name, { rel, ...row }); }
      const props = new Map();
      for (const hit of row.body.matchAll(
        /([A-Za-z_$][\w$]*)\s*:\s*\(([^()]*)\)\s*=>\s*[A-Za-z_$][\w$]*\s*=\s*\(([^()]*)\)\s*:\s*[A-Za-z_$][\w$]*\s*=>/g
      )) {
        const params = splitTopLevel(hit[2]);
        const modeIndex = params.findIndex((param) => /^\s*mode\s*:\s*string\b/.test(param));
        if (modeIndex < 0) { continue; }
        props.set(hit[1], { modeIndex });
      }
      if (props.size > 0) { propsByStruct.set(row.name, props); }
    }
  }
  if (propsByStruct.size > 0) {
    // 子组件内的 `this.prop(…)`：常量实参直接给 prop 收窄；`mode` 透传接成 caller 边。
    for (const { rel, text } of files) {
      const clean = stripComments(text);
      const parsed = fileParsed.get(rel);
      if (parsed === undefined) { continue; }
      for (const info of structBodies(clean)) {
        const props = propsByStruct.get(info.name);
        if (props === undefined) { continue; }
        for (const row of parsed.containers) {
          if (row.start < info.start || row.end > info.end) { continue; }
          for (const call of row.body.matchAll(/this\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
            const prop = props.get(call[1]);
            if (prop === undefined) { continue; }
            const open = row.body.indexOf('(', call.index);
            const args = callArguments(row.body, open);
            if (args === undefined) { continue; }
            const parts = splitTopLevel(args);
            const expr = prop.modeIndex < parts.length ? parts[prop.modeIndex].trim() : '';
            if (expr.length === 0) { continue; }
            const mode = modeValueOf(expr);
            if (mode !== undefined) {
              flowNode(propKey(rel, info.name, call[1])).add(mode);
            } else if (expr === 'mode' && modeParams.get(rel)?.has(row.name) === true) {
              flowEdges.push([methodKey(rel, row.name), propKey(rel, info.name, call[1])]);
            }
          }
        }
      }
    }
    // 实例化接线：`Child({ prop: (mode) => this.method(mode, …) })` 把 prop 的 mode 交给父方法参数。
    for (const { rel, text } of files) {
      const clean = stripComments(text);
      const methods = modeParams.get(rel);
      if (methods === undefined) { continue; }
      for (const [child, info] of structInfo) {
        const props = propsByStruct.get(child);
        if (props === undefined) { continue; }
        const pattern = new RegExp(`\\b${child}\\s*\\(\\s*\\{`, 'g');
        for (const hit of clean.matchAll(pattern)) {
          const open = clean.indexOf('{', hit.index);
          const body = braceBody(clean, open);
          if (body === undefined) { continue; }
          for (const part of splitTopLevel(body)) {
            const colon = part.indexOf(':');
            if (colon < 0) { continue; }
            const propName = part.slice(0, colon).trim();
            if (!props.has(propName)) { continue; }
            const arrow = /^\(([^()]*)\)\s*(?::\s*[^=]+)?=>\s*([\s\S]+)$/.exec(part.slice(colon + 1).trim());
            if (arrow === null) { continue; }
            const params = splitTopLevel(arrow[1]);
            const arrowMode = params.findIndex((param) => /^\s*mode\s*:\s*string\b/.test(param));
            if (arrowMode < 0) { continue; }
            const paramName = /^\s*([A-Za-z_$][\w$]*)/.exec(params[arrowMode])?.[1];
            if (paramName === undefined) { continue; }
            let arrowBody = arrow[2].trim();
            if (arrowBody.startsWith('{')) {
              const braced = braceBody(arrowBody, 0);
              if (braced === undefined) { continue; }
              arrowBody = braced;
            }
            for (const call of arrowBody.matchAll(/this\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
              const callee = methods.get(call[1]);
              if (callee === undefined) { continue; }
              const callArgs = callArguments(arrowBody, arrowBody.indexOf('(', call.index));
              if (callArgs === undefined) { continue; }
              const parts = splitTopLevel(callArgs);
              if (callee.index < parts.length && parts[callee.index].trim() === paramName) {
                flowEdges.push([propKey(info.rel, child, propName), methodKey(rel, call[1])]);
              }
            }
          }
        }
      }
    }
  }

  // 不动点：参数实参沿真实调用 / 回调接线传播（上限收敛，避免异常源码死循环）。
  let grew = true;
  for (let round = 0; grew && round < 64; round += 1) {
    grew = false;
    for (const [from, to] of flowEdges) {
      const source = flowNodes.get(from);
      if (source === undefined || source.size === 0) { continue; }
      const target = flowNode(to);
      for (const mode of source) {
        if (!target.has(mode)) { target.add(mode); grew = true; }
      }
    }
  }

  // 终点：只有「字段赋自 mode 参数 + 字段用于可达挂载点」的把握到的 mode 才算挂载。
  for (const [rel, methods] of modeParams) {
    const usedFields = fieldMounts.get(rel);
    if (usedFields === undefined) { continue; }
    const sessions = fieldMountSession.get(rel);
    for (const [name, info] of methods) {
      const fields = [...info.fields].filter((field) => usedFields.has(field));
      if (fields.length === 0) { continue; }
      const modes = flowNodes.get(methodKey(rel, name));
      if (modes === undefined || modes.size === 0) { continue; }
      const sessionId = fields.some((field) => sessions?.get(field) === true);
      const line = methodLine.get(`${rel}|${name}`) ?? fieldMountLine.get(`${rel}|${fields[0]}`) ?? 0;
      for (const mode of modes) {
        pushMount({
          file: rel,
          line,
          modeExpr: `${name}#flow`,
          sessionId,
          defaulted: false,
          container: '',
          reachable: true
        }, mode, 'mode-parameter-flow');
      }
    }
  }

  /* ④ 独立 Web 组件：自身构建树可达代码里真实挂 `Web()`，且文档开始脚本真把形态
     （动态 `this.mode` 或**已声明 mode 常量**）注进 `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__`；
     槽级组件还必须把 `this.<field>` 注进 `__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__`。
     调用点必须落在 build() 可达构建树内、且能证明**具体 mode** 与**精确槽 id**；
     只按组件名 / 只按 mode 存在 / 只挂在常量上，一律不放行。 */
  const webSurfaces = new Map(); // 组件名 -> { dynamic, mode, slotField }
  for (const { text } of files) {
    for (const row of structBodies(stripComments(text))) {
      if (row.name === PRIMARY_SURFACE) { continue; }
      const surface = webSurfaceOf(row.body, modeValueOf);
      if (surface !== undefined) { webSurfaces.set(row.name, surface); }
    }
  }
  // 槽级页面声明的固定 mode：即使某个调用点漏写精确槽 id（会进 unresolved），
  // 这个 mode 也必须逐 id 验收，不能退回"仅 mode 存在"。
  const declaredSlotModes = new Set();
  for (const surface of webSurfaces.values()) {
    if (surface.slotField.length > 0 && surface.mode !== undefined) { declaredSlotModes.add(surface.mode); }
  }
  /** 任意字符串常量求值（槽 id 不必是 mode）；解析不了返回 undefined，不猜。 */
  const stringValueOf = (expr) => {
    const value = expr.trim();
    const literal = literalOf(value);
    if (literal !== undefined) { return literal; }
    if (!IDENTIFIER.test(value)) { return undefined; }
    return resolveName(value);
  };
  const mountedKeys = new Set(mounts.map((row) => `${row.mode}|${row.domainSlot ?? ''}`));
  for (const { rel, text } of files) {
    if (webSurfaces.size === 0) { break; }
    const clean = stripComments(text);
    const containers = topLevelContainers(clean);
    const reachable = reachableContainers(containers);
    for (const [name, surface] of webSurfaces) {
      for (const hit of clean.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))) {
        const open = clean.indexOf('(', hit.index);
        const args = callArguments(clean, open);
        if (args === undefined) {
          errors.push(`${rel}:${lineOf(clean, hit.index)} 的 ${name} 调用括号不配对`);
          continue;
        }
        const trimmed = args.trim();
        if (!trimmed.startsWith('{')) { continue; }
        const props = trimmed.slice(1, trimmed.lastIndexOf('}'));
        const top = new Map();
        for (const part of splitTopLevel(props)) {
          const colon = part.indexOf(':');
          if (colon < 0) { continue; }
          top.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
        }
        const line = lineOf(clean, hit.index);
        let resolved;
        if (surface.mode !== undefined) {
          // 固定形态：页面脚本写死该 mode；调用点省略 mode 也成立，但另给别的 mode
          // 就与页面实际注入不符，不按调用点的说法记账。
          resolved = surface.mode;
          if (top.has('mode')) {
            const declared = modeValueOf(top.get('mode').trim());
            if (declared !== resolved) {
              unresolved.push(
                `${rel}:${line} 的 ${name} 页面固定注入 mode=${resolved}，调用点却给了 \`${top.get('mode').trim()}\``
              );
              continue;
            }
          }
        } else {
          // 动态形态：形态由调用点决定，必须显式给出可解析的具体 mode。
          if (!top.has('mode')) { continue; }
          const expr = top.get('mode').trim();
          resolved = modeValueOf(expr);
          if (resolved === undefined) {
            const field = /^this\.(\w+)$/.exec(expr);
            const values = field === null ? undefined : fieldValues.get(rel)?.get(field[1]);
            if (values !== undefined && values.size === 1) { resolved = [...values][0]; }
          }
          if (resolved === undefined) {
            unresolved.push(
              `${rel}:${line} 的 ${name} mode 表达式 \`${expr}\` 无法解析到已声明 mode（不能证明注入形态）`
            );
            continue;
          }
        }
        const container = containers.filter((row) => row.start < hit.index && hit.index < row.end).pop();
        const reachableAt = container !== undefined && reachable.has(container.name);
        if (!reachableAt) {
          unresolved.push(
            `${rel}:${line} 的 ${name} 调用点不在 build() 可达的构建函数内（${container === undefined ? '顶层' : container.name}）`
          );
          continue;
        }
        // 槽级页面：必须给**精确槽 id**，否则证明不了这块 Web 上屏的是哪个槽。
        let domainSlot = '';
        if (surface.slotField.length > 0) {
          if (!top.has(surface.slotField)) {
            unresolved.push(
              `${rel}:${line} 的 ${name} 没给精确 ${surface.slotField}（页面按槽隔离，缺了无法证明上屏的是哪个槽）`
            );
            continue;
          }
          const slotExpr = top.get(surface.slotField).trim();
          const slotValue = stringValueOf(slotExpr);
          if (slotValue === undefined) {
            unresolved.push(
              `${rel}:${line} 的 ${name} ${surface.slotField} 表达式 \`${slotExpr}\` 无法解析为精确槽 id`
            );
            continue;
          }
          domainSlot = slotValue;
        }
        // 同一 mode 下每个精确槽 id 都是独立挂载事实；同槽重复调用不重复计数。
        const key = `${resolved}|${domainSlot}`;
        if (mountedKeys.has(key)) { continue; }
        mountedKeys.add(key);
        pushMount({
          file: rel,
          line,
          modeExpr: top.has('mode') ? top.get('mode').trim() : (surface.mode === undefined ? '' : 'fixed'),
          sessionId: top.has('sessionId'),
          defaulted: false,
          container: container.name,
          reachable: true,
          domainSlot
        }, resolved, 'web-surface');
      }
    }
  }

  /* ⑤ 原生投影组件事实：结构体名，以及**真的在 build() 可达树里被实例化**的组件名。
     只给槽级 mode 里的工厂行（没有 DOM 槽位、由专用原生视图投影）作补充证据用；
     只按名字存在不算，必须在可达构建树里有真实调用点。 */
  const structNames = new Set();
  for (const { text } of files) {
    for (const row of structBodies(stripComments(text))) { structNames.add(row.name); }
  }
  const componentUses = new Set();
  for (const { text } of files) {
    const clean = stripComments(text);
    const containers = topLevelContainers(clean);
    const reachable = reachableContainers(containers);
    for (const row of containers) {
      if (!reachable.has(row.name)) { continue; }
      for (const hit of row.body.matchAll(/\b([A-Z][A-Za-z0-9_]*)\s*\(\s*\{/g)) {
        componentUses.add(hit[1]);
      }
    }
  }

  /* ⑥ 几何消费事实：每个挂载点补 component / sized / zero / evidence，并按组件文件
     汇总"是否真的消费宽高"。定位不到的挂载点 located=false —— 不当绿，也不据此判红。 */
  const cleanByRel = new Map(files.map((row) => [row.rel, stripComments(row.text)]));
  for (const mount of mounts) {
    mount.geometry = geometryOfCall(cleanByRel.get(mount.file) ?? '', mount.line);
  }
  // 组件名 -> 定义文件（struct 所在文件）；几何消费以**定义文件**为准，
  // 调用点文件只作兜底，避免把调用点的 .width 当成组件自己的布局消费。
  const componentFile = new Map();
  for (const [rel, clean] of cleanByRel) {
    for (const row of structBodies(clean)) {
      if (!componentFile.has(row.name)) { componentFile.set(row.name, rel); }
    }
  }
  const componentGeometry = new Map();
  for (const mount of mounts) {
    const name = typeof mount.geometry?.component === 'string' ? mount.geometry.component : '';
    if (name.length === 0 || componentGeometry.has(name)) { continue; }
    const defRel = componentFile.get(name);
    const text = cleanByRel.get(defRel ?? mount.file) ?? '';
    componentGeometry.set(name, consumesGeometry(text));
  }
  const runnerConsumesGeometry = componentGeometry.get(PRIMARY_SURFACE) === true;
  const unsizedMounts = mounts
    .filter((row) => row.geometry?.located === true && row.geometry.sized !== true && row.geometry.zero !== true)
    .map((row) => ({ mode: row.mode, domainSlot: row.domainSlot ?? '', file: row.file, line: row.line }));

  const mountedModes = new Set(mounts.map((row) => row.mode));
  // 槽级 Web 面的 mode：这类 mode 由「mode + 精确槽 id」定位，一处挂载只代表一个槽。
  const slotScopedModes = new Set(declaredSlotModes);
  for (const row of mounts) {
    if ((row.domainSlot ?? '').length > 0) { slotScopedModes.add(row.mode); }
  }
  const orphanModes = constants
    .filter((row) => !mountedModes.has(row.value))
    .map((row) => ({ mode: row.value, name: row.name, file: row.file, line: row.line }));
  const mountByMode = new Map();
  for (const row of mounts) {
    if (!mountByMode.has(row.mode)) { mountByMode.set(row.mode, row); }
  }
  return {
    constants,
    byName,
    mounts,
    mountByMode,
    mountedModes,
    slotScopedModes,
    geometry: { componentGeometry, runnerConsumesGeometry, unsizedMounts },
    structNames,
    componentUses,
    orphanModes,
    unresolved,
    errors,
    warnings,
    modeParamFiles: modeParams.size
  };
}

/** 宿主文件里的 mode 常量：字面量或同文件别名。 */
function hostModes(clean) {
  const raw = new Map();
  for (const hit of clean.matchAll(
    /(?:export\s+)?const\s+(MODE_[A-Z0-9_]+)\s*=\s*(?:'([^']+)'|([A-Za-z_$][\w$]*))/g
  )) {
    raw.set(hit[1], hit[2] !== undefined ? hit[2] : `?${hit[3]}`);
  }
  const resolveMode = (name, seen = new Set()) => {
    if (seen.has(name)) { return undefined; }
    seen.add(name);
    const value = raw.get(name);
    if (value === undefined) { return undefined; }
    if (!value.startsWith('?')) { return value; }
    return resolveMode(value.slice(1), seen);
  };
  const byName = new Map();
  for (const name of raw.keys()) {
    const value = resolveMode(name);
    if (value !== undefined) { byName.set(name, value); }
  }
  return byName;
}

/** 分派条件里出现的 mode 引用：`mode === X` / `X === mode` / `x.mode === X`。 */
function modeTokensOf(condition) {
  const tokens = [];
  const pattern = /\b(?:[A-Za-z_$][\w$]*\.)?mode\s*===\s*([A-Za-z_$][\w$]*|'[^']*'|"[^"]*")|([A-Za-z_$][\w$]*|'[^']*'|"[^"]*")\s*===\s*(?:[A-Za-z_$][\w$]*\.)?mode\b/g;
  for (const hit of condition.matchAll(pattern)) {
    const token = (hit[1] ?? hit[2]).trim();
    if (!tokens.includes(token)) { tokens.push(token); }
  }
  return tokens;
}

/** 纯解析宿主浏览器半边：mode 常量、`apply()` 分派、处理函数是否空壳/读会话。 */
export function parseHost(relFile, text) {
  const clean = stripComments(text);
  const byName = hostModes(clean);
  const resolveToken = (token) => {
    const trimmed = token.trim();
    const literal = literalOf(trimmed);
    if (literal !== undefined) { return literal; }
    return byName.get(trimmed);
  };

  const apply = functionBody(clean, 'apply');
  if (apply === undefined) {
    return {
      file: relFile,
      error: '找不到 function apply(ctx) 的函数体',
      byName,
      dispatch: new Map(),
      handlers: new Map(),
      undispatched: []
    };
  }
  const dispatch = new Map();
  const handlerPattern = /\b(apply[A-Za-z0-9_]*Mode)\s*\(/;

  const addDispatch = (token, block, index) => {
    const mode = resolveToken(token);
    if (mode === undefined) { return; }
    const handlerHit = handlerPattern.exec(block);
    if (handlerHit === null) { return; }
    dispatch.set(mode, {
      handler: handlerHit[1],
      line: lineOf(clean, apply.start + index),
      constant: token.trim()
    });
  };

  /* if 比较（含 `MODE_X === mode` 和字面量比较）。 */
  for (const hit of apply.body.matchAll(/\bif\s*\(/g)) {
    const open = apply.body.indexOf('(', hit.index);
    if (open < 0) { continue; }
    const close = closeParen(apply.body, open);
    if (close < 0) { continue; }
    const condition = apply.body.slice(open + 1, close);
    const tokens = modeTokensOf(condition);
    if (tokens.length === 0) { continue; }
    let cursor = close + 1;
    while (cursor < apply.body.length && /\s/.test(apply.body[cursor])) { cursor += 1; }
    if (apply.body[cursor] !== '{') { continue; }
    const block = braceBody(apply.body, cursor);
    if (block === undefined) { continue; }
    for (const token of tokens) { addDispatch(token, block, hit.index); }
  }

  /* switch (mode) { case MODE_X: ... } —— case 体截到下一个 case/default。 */
  for (const hit of apply.body.matchAll(/switch\s*\(\s*(?:[A-Za-z_$][\w$]*\.)?mode\s*\)\s*\{/g)) {
    const open = apply.body.indexOf('{', hit.index);
    if (open < 0) { continue; }
    const block = braceBody(apply.body, open);
    if (block === undefined) { continue; }
    const labels = [...block.matchAll(/\bcase\s+([^:]+):/g)];
    for (let index = 0; index < labels.length; index += 1) {
      const start = labels[index].index + labels[index][0].length;
      const end = index + 1 < labels.length ? labels[index + 1].index : block.length;
      const token = labels[index][1].trim();
      const resolved = resolveToken(token);
      if (resolved === undefined) { continue; }
      const handlerHit = handlerPattern.exec(block.slice(start, end));
      if (handlerHit === null) { continue; }
      dispatch.set(resolved, {
        handler: handlerHit[1],
        line: lineOf(clean, apply.start + hit.index),
        constant: token
      });
    }
  }

  /* 处理函数映射表：`const X = { [MODE_A]: applyAMode, 'b': applyBMode }`。 */
  for (const hit of clean.matchAll(/(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=\s*\{/g)) {
    const open = clean.indexOf('{', hit.index);
    if (open < 0) { continue; }
    const body = braceBody(clean, open);
    if (body === undefined) { continue; }
    for (const part of splitTopLevel(body)) {
      const colon = part.indexOf(':');
      if (colon < 0) { continue; }
      const handlerHit = /^apply[A-Za-z0-9_]*Mode$/.exec(part.slice(colon + 1).trim());
      if (handlerHit === null) { continue; }
      const key = part.slice(0, colon).trim().replace(/^\[|\]$/g, '').trim();
      const mode = resolveToken(key);
      if (mode === undefined) { continue; }
      dispatch.set(mode, {
        handler: handlerHit[0],
        line: lineOf(clean, hit.index),
        constant: key
      });
    }
  }

  /* 数据表成员分派：`if (XForMode(mode) !== null) { applyXMode(ctx, mode); return; }`。
     谓词必须真的**遍历同文件常量数组**、按 `entry.mode === mode` 命中并返回该条，
     否则不认；命中集合逐条取数组里的 `mode:` 实参经宿主常量表解析出的值。
     这是动态查表分派，不从 mode 字面量白名单放行。 */
  const tableModes = new Map(); // 数组名 -> Set(mode)
  for (const hit of clean.matchAll(/(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*\[/g)) {
    const open = clean.indexOf('[', hit.index);
    const close = bracketClose(clean, open);
    if (close < 0) { continue; }
    const modes = new Set();
    for (const part of splitTopLevel(clean.slice(open + 1, close))) {
      const trimmed = part.trim();
      if (!trimmed.startsWith('{')) { continue; }
      const entry = braceBody(trimmed, 0);
      if (entry === undefined) { continue; }
      for (const field of splitTopLevel(entry)) {
        const colon = field.indexOf(':');
        if (colon < 0) { continue; }
        if (field.slice(0, colon).trim() !== 'mode') { continue; }
        const mode = resolveToken(field.slice(colon + 1).trim());
        if (mode !== undefined) { modes.add(mode); }
      }
    }
    if (modes.size > 0) { tableModes.set(hit[1], modes); }
  }
  const predicates = new Map(); // 谓词函数名 -> Set(mode)
  for (const hit of clean.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/g)) {
    const params = splitTopLevel(hit[2]);
    // 宿主是纯 JS：参数可能没有类型标注，只认名为 mode 的形参（不做值猜测）。
    if (!params.some((param) => /^\s*mode\b/.test(param))) { continue; }
    const open = clean.indexOf('{', hit.index);
    const body = braceBody(clean, open);
    if (body === undefined) { continue; }
    const loop = /\bfor\s*\(\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s+of\s+([A-Za-z_$][\w$]*)\s*\)/.exec(body);
    if (loop === null) { continue; }
    const modes = tableModes.get(loop[2]);
    if (modes === undefined) { continue; }
    const row = loop[1];
    // 命中条件必须**就是** `row.mode === mode`（不接受额外的与条件，避免把过滤分支算成全表命中）。
    const hitTrue = new RegExp(
      `\\bif\\s*\\(\\s*${row}\\s*\\.\\s*mode\\s*===\\s*mode\\s*\\)\\s*\\{?[^}]*\\breturn\\b`
    ).test(body);
    if (!hitTrue || !/return\s+(?:null|undefined|false)\b/.test(body)) { continue; }
    predicates.set(hit[1], modes);
  }
  if (predicates.size > 0) {
    for (const hit of apply.body.matchAll(/\bif\s*\(/g)) {
      const open = apply.body.indexOf('(', hit.index);
      if (open < 0) { continue; }
      const close = closeParen(apply.body, open);
      if (close < 0) { continue; }
      const condition = apply.body.slice(open + 1, close).trim();
      const matched = /^([A-Za-z_$][\w$]*)\s*\(\s*mode\s*\)\s*(?:!==|!=)\s*(?:null|undefined)$/.exec(condition) ??
        /^(?:null|undefined)\s*(?:!==|!=)\s*([A-Za-z_$][\w$]*)\s*\(\s*mode\s*\)$/.exec(condition);
      if (matched === null) { continue; }
      const modes = predicates.get(matched[1]);
      if (modes === undefined) { continue; }
      let cursor = close + 1;
      while (cursor < apply.body.length && /\s/.test(apply.body[cursor])) { cursor += 1; }
      if (apply.body[cursor] !== '{') { continue; }
      const block = braceBody(apply.body, cursor);
      if (block === undefined) { continue; }
      const handlerHit = handlerPattern.exec(block);
      if (handlerHit === null) { continue; }
      for (const mode of modes) {
        dispatch.set(mode, {
          handler: handlerHit[1],
          line: lineOf(clean, apply.start + hit.index),
          constant: `${matched[1]}(mode)`
        });
      }
    }
  }

  const handlers = new Map();
  for (const name of new Set([...dispatch.values()].map((row) => row.handler))) {
    const found = functionBody(clean, name);
    if (found === undefined) {
      handlers.set(name, { found: false, empty: true, length: 0, readsSessionId: false });
      continue;
    }
    const compact = found.body.replace(/\s+/g, '');
    handlers.set(name, {
      found: true,
      empty: compact.length === 0 || /^return;?$/.test(compact),
      length: compact.length,
      readsSessionId: /\breadSessionId\s*\(/.test(found.body),
      effect: /\bctx\.effect\s*\(/.test(found.body),
      register: /\bslots\.register\s*\(/.test(found.body)
    });
  }

  const dispatched = new Set(dispatch.keys());
  const undispatched = [...byName.entries()]
    .filter(([, value]) => /^[a-z][a-z0-9-]*$/.test(value) && !value.startsWith('data-') && !dispatched.has(value))
    .map(([name, mode]) => ({ name, mode }));
  return { file: relFile, error: undefined, byName, dispatch, handlers, undispatched };
}

function walkEts(dir, out) {
  if (!existsSync(dir)) { return; }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['build', 'oh_modules', 'node_modules', '.cache', '.git', '.prebuild', '.idea'].includes(entry.name)) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { walkEts(full, out); continue; }
    if (entry.name.endsWith('.ets')) { out.push(full); }
  }
}

/** 扫真实 ArkUI 树。 */
export function scanArkui(root = ETS_ROOT) {
  const files = [];
  walkEts(root, files);
  const parsed = files.sort().map((file) => ({
    rel: relative(REPO_ROOT, file).replace(/\\/g, '/'),
    text: readFileSync(file, 'utf8')
  }));
  return { ...parseArkui(parsed), files: files.length };
}

/** 扫真实宿主 client.js。 */
export function scanHost(file = HOST_CLIENT) {
  return parseHost(relative(REPO_ROOT, file).replace(/\\/g, '/'), readFileSync(file, 'utf8'));
}

/** 缺文件时返回 { error } 而不是抛错（由门禁按前置缺失处理）。 */
export function readFacts() {
  for (const [label, path] of [['ArkUI 树', ETS_ROOT], ['宿主 client.js', HOST_CLIENT]]) {
    if (!existsSync(path)) { return { error: `缺少前置：${label}（${path}）` }; }
  }
  if (!existsSync(SURFACE_FILE)) { return { error: `缺少前置：${SURFACE_FILE}` }; }
  const arkui = scanArkui();
  const host = scanHost();
  if (host.error !== undefined) { return { error: host.error }; }
  return { arkui, host };
}
