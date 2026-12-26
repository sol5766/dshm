#!/usr/bin/env node
/**
 * 门禁：工作台“明暗 + 交互态”像素台账的量化回归。
 *
 * 【为什么需要】此前的对齐结论多是“CSS 原值 vs 原生现值”的文字对照，改没改、改得对不对
 *   要靠人重新 grep；而且一旦有人把资源改回旧值、把 hover 换回 Highlight、或把面板的
 *   不透明底换回菜单玻璃，没有任何门禁判红。这个脚本把六条仍在对齐线上、且会被
 *   明暗切换放大的面（会话面板底/阴影、发送钮 hover、行内 code 底、右坞页签字色、
 *   交互 hover wash）与六处挂载点变成可复跑的断言：
 *
 *   1. 资源侧：desktop_surface_tokens.json 的 base/dark 取值逐通道等于
 *      tools/lib/pixel-state-truth.json 的 target（0–1 容差）。
 *   2. CSS 再对账：只要项目里存在 dist/core/work/dsh-core-<ver>/node_modules/@deepseek-ai/
 *      （或显式 --webui-root），就真的打开随包 CSS：定位 webui 声明所在规则、按
 *      base(body)/dark(body[data-ds-dark-theme]) 两条主题链解析 var()（含静态色板与
 *      elevation 阴影分层），把解析出的颜色与 truth 的 target 以及原生资源三方差比对。
 *      truth 不再只是注释里的行号：CSS 改值、别名搬块、声明换变量都会判红。
 *      找不到核心树时仍按原模式校验，并显式打印“CSS 对账未执行”，不再静默当绿。
 *   3. 挂载侧：真实 .ets 里必须有对应令牌/常量/受控 hover 接线，且旧写法不得回流。
 *      判据跑在代码视图上（剔除 // 与块注释、以及 import 语句），所以“import 里有名字”
 *      “注释里写了字面量”都不能再满足 must —— 面板阴影半径/阴影色/offsetY 由代码级
 *      pattern 钉住，删掉代码只留注释会直接判红。
 *   4. 量化：输出每一行的 ΔR/ΔG/ΔB/ΔA 与最大通道差，--report 落 metrics.json + report.md。
 *   5. --self-test：在内存里对资源/文件/CSS 做变异，逐个断言判红、基线判绿；CSS 变异在
 *      无核心树时跑在由 truth 合成的 CSS 夹具上，保证解析器本身始终被试到。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 *
 * 用法：
 *   node tools/check-pixel-state-parity.mjs
 *   node tools/check-pixel-state-parity.mjs --root <仓库根目录>
 *   node tools/check-pixel-state-parity.mjs --webui-root <@deepseek-ai 目录>
 *   node tools/check-pixel-state-parity.mjs --no-css        # 跳过 CSS 对账（仅资源/挂载）
 *   node tools/check-pixel-state-parity.mjs --report
 *   node tools/check-pixel-state-parity.mjs --self-test
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');
const TRUTH_PATH = join(SCRIPT_DIR, 'lib', 'pixel-state-truth.json');
const BASE_TOKENS = 'entry/src/main/resources/base/element/desktop_surface_tokens.json';
const DARK_TOKENS = 'entry/src/main/resources/dark/element/desktop_surface_tokens.json';
const REPORT_DIR = 'dist/acceptance/20261214-pixel-state-parity';
const CORE_TREE_DIR = 'dist/core/work';

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function colorMap(file) {
  const doc = readJson(file);
  const map = new Map();
  for (const entry of doc.color ?? []) {
    if (typeof entry.name === 'string' && typeof entry.value === 'string') {
      map.set(entry.name, entry.value);
    }
  }
  return map;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/** '#AARRGGBB' / '#RRGGBB' / 'rgb(r, g, b)' / 'rgba(r, g, b, a)' → { a, r, g, b }（a 为 0–255 浮点）。 */
function parseColor(value) {
  if (typeof value !== 'string') { return undefined; }
  const text = value.trim();
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    if (!/^[0-9a-fA-F]+$/.test(hex)) { return undefined; }
    if (hex.length === 6) {
      return { a: 255, r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) };
    }
    if (hex.length === 8) {
      return { a: parseInt(hex.slice(0, 2), 16), r: parseInt(hex.slice(2, 4), 16),
        g: parseInt(hex.slice(4, 6), 16), b: parseInt(hex.slice(6, 8), 16) };
    }
    return undefined;
  }
  const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,\/]\s*([\d.]+)\s*(%?))?\s*\)$/i.exec(text);
  if (match === null) { return undefined; }
  const alpha = match[4] === undefined ? 1 : (match[5] === '%' ? Number(match[4]) / 100 : Number(match[4]));
  return { a: clamp(alpha, 0, 1) * 255, r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) };
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function roundColor(color) {
  if (color === undefined) { return undefined; }
  return { a: round(color.a), r: round(color.r), g: round(color.g), b: round(color.b) };
}

function deltaOf(actual, target) {
  return {
    r: round(Math.abs(actual.r - target.r)),
    g: round(Math.abs(actual.g - target.g)),
    b: round(Math.abs(actual.b - target.b)),
    a: round(Math.abs(actual.a - target.a)),
  };
}

function withinTolerance(row, delta) {
  const tolerance = Number.isFinite(row.tolerance) ? row.tolerance : 0;
  const toleranceAlpha = Number.isFinite(row.toleranceAlpha) ? row.toleranceAlpha : 0;
  return delta.r <= tolerance && delta.g <= tolerance && delta.b <= tolerance && delta.a <= toleranceAlpha;
}

function judgeColor(row, native, mode) {
  const actual = parseColor(native);
  if (actual === undefined) {
    return { ok: false, why: 'native-not-a-color', deltas: { r: '-', g: '-', b: '-', a: '-' } };
  }
  const target = parseColor(mode === 'base' ? row.base : row.dark);
  if (target === undefined) {
    return { ok: false, why: 'truth-not-a-color:' + mode, deltas: { r: '-', g: '-', b: '-', a: '-' } };
  }
  const delta = deltaOf(actual, target);
  const ok = withinTolerance(row, delta);
  return { ok, deltas: delta, actual, why: ok ? '' : 'channel-delta' };
}

function countMatches(text, pattern) {
  const regex = new RegExp(pattern, 'g');
  let count = 0;
  while (regex.exec(text) !== null) {
    count += 1;
    if (regex.lastIndex === 0) { break; }
    if (count > 10000) { break; }
  }
  return count;
}

/**
 * 代码视图：把注释与 import 语句抹成空白（保留换行，行号不变）。
 * must/forbid 跑在这份文本上，"import { X }" 或 "// X" 都不能再满足对 X 的断言。
 */
function codeOnlyText(text) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  out = out.replace(/(^|[^:\\w])\/\/[^\n]*/g, (m, head) => head + ' '.repeat(m.length - head.length));
  out = out.replace(/(^|\n)([ \t]*)import\b[^;]*;/g, (m) => m.replace(/[^\n]/g, ' '));
  return out;
}

function judgeSite(site, text) {
  const problems = [];
  if (text === undefined) {
    return { ok: false, problems: ['missing-file:' + site.file] };
  }
  const strict = site.strict !== false;
  const haystack = strict ? codeOnlyText(text) : text;
  for (const rule of site.must ?? []) {
    const count = countMatches(haystack, rule.pattern);
    if (count < (rule.min ?? 1)) { problems.push('must<min:' + rule.pattern + '=' + count); }
  }
  for (const rule of site.forbid ?? []) {
    const count = countMatches(haystack, rule.pattern);
    if (count > (rule.max ?? 0)) { problems.push('forbid>max:' + rule.pattern + '=' + count); }
  }
  return { ok: problems.length === 0, problems, strict };
}

/* ---------------- CSS 再对账：mini parser + var() 解析 ---------------- */

/** 只去 CSS 注释（CSS 无 // 注释），保留换行以维持行号。 */
function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/**
 * 把 CSS 解析成 [{ selector, chain, startLine, endLine, decls: Map(name → { value, line }) }]。
 * 只收“有声明”的块；@media 之类嵌套用 chain 记祖先选择器。
 */
function parseCssRules(text) {
  const clean = stripCssComments(text);
  const rules = [];
  const stack = [];
  let buf = '';
  let line = 1;
  let decl = '';
  let declLine = 1;
  let started = false;
  const flush = (rule) => {
    if (rule === undefined) { return; }
    const raw = decl.trim();
    decl = '';
    started = false;
    if (raw === '') { return; }
    const at = raw.indexOf(':');
    if (at < 0) { return; }
    const name = raw.slice(0, at).trim();
    const value = raw.slice(at + 1).trim();
    if (name === '' || value === '') { return; }
    rule.decls.set(name, { value, line: declLine });
  };
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '\n') { line += 1; }
    if (ch === '{') {
      const selector = buf.trim().replace(/\s+/g, ' ');
      const rule = { selector, chain: stack.map((item) => item.selector).concat(selector),
        startLine: line, endLine: line, decls: new Map() };
      stack.push(rule);
      buf = '';
      continue;
    }
    if (ch === '}') {
      const rule = stack.pop();
      if (rule !== undefined) {
        flush(rule);
        rule.endLine = line;
        if (rule.decls.size > 0) { rules.push(rule); }
      }
      buf = '';
      continue;
    }
    if (ch === ';' && stack.length > 0) {
      flush(stack[stack.length - 1]);
      continue;
    }
    if (stack.length > 0) {
      if (!started && ch.trim() !== '') { started = true; declLine = line; }
      decl += ch;
    } else {
      buf += ch;
    }
  }
  return rules;
}

function ruleAt(rules, line) {
  let best;
  for (const rule of rules) {
    if (line < rule.startLine || line > rule.endLine) { continue; }
    if (best === undefined || (rule.endLine - rule.startLine) < (best.endLine - best.startLine)) { best = rule; }
  }
  return best;
}

function ruleIsDark(rule) {
  return rule !== undefined && /data-ds-dark-theme/.test(rule.chain.join(' '));
}

function ruleIsBase(rule) {
  if (rule === undefined) { return false; }
  if (ruleIsDark(rule)) { return false; }
  return /(^|[\s,])(body|:root|html)([\s,{]|$)/.test(rule.chain.join(' '));
}

/** 同文件规则表内按 var 名找定义：优先本规则，其次同 selector，最后取最后一个定义。 */
function findDef(rules, rule, name) {
  if (rule !== undefined && rule.decls.has(name)) { return rule.decls.get(name); }
  if (rule !== undefined) {
    for (const other of rules) {
      if (other !== rule && other.selector === rule.selector && other.decls.has(name)) { return other.decls.get(name); }
    }
  }
  let last;
  for (const other of rules) {
    if (other.decls.has(name)) { last = other.decls.get(name); }
  }
  return last;
}

function topLevelLayers(value) {
  const layers = [];
  let depth = 0;
  let current = '';
  for (const ch of value) {
    if (ch === '(') { depth += 1; }
    if (ch === ')') { depth -= 1; }
    if (ch === ',' && depth === 0) { layers.push(current); current = ''; continue; }
    current += ch;
  }
  layers.push(current);
  return layers.map((item) => item.trim()).filter((item) => item !== '');
}

function colorIn(text) {
  const match = /rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/i.exec(text);
  return match === null ? undefined : parseColor(match[0]);
}

/** 声明值 → 颜色：var() 沿链递归，阴影值按 cssLayer 取分层。 */
function resolveDecl(rules, rule, name, row, depth) {
  const level = depth ?? 0;
  const def = findDef(rules, rule, name);
  if (def === undefined) { return { ok: false, why: 'css-token-missing:' + name }; }
  if (level > 8) { return { ok: false, why: 'css-var-depth:' + name }; }
  if (row.cssLayer !== undefined) {
    const layer = topLevelLayers(def.value).find((item) => item.includes(row.cssLayer));
    if (layer === undefined) { return { ok: false, why: 'css-shadow-layer-missing:' + row.cssLayer }; }
    const color = colorIn(layer);
    if (color === undefined) { return { ok: false, why: 'css-shadow-layer-no-color' }; }
    return { ok: true, color, value: def.value, line: def.line };
  }
  const varMatch = /^var\(\s*(--[\w-]+)\s*\)$/i.exec(def.value.trim());
  if (varMatch !== null) {
    const inner = resolveDecl(rules, rule, varMatch[1], row, level + 1);
    if (!inner.ok) { return inner; }
    return { ok: true, color: inner.color, value: def.value, line: def.line, via: varMatch[1] };
  }
  const color = colorIn(def.value);
  if (color === undefined) {
    return { ok: false, why: 'css-value-not-a-color:' + def.value.slice(0, 48) };
  }
  return { ok: true, color, value: def.value, line: def.line };
}

function loadCss(state, truth, webuiRoot) {
  const wanted = new Set();
  for (const row of truth.resources) {
    wanted.add(row.webui.file);
    for (const token of row.tokens ?? []) { wanted.add(token.file); }
  }
  for (const relative of wanted) {
    if (state.css.has(relative)) { continue; }
    const path = join(webuiRoot, relative);
    state.css.set(relative, existsSync(path) ? readFileSync(path, 'utf8') : null);
  }
}

function cssRulesFor(state, file) {
  if (state.cssVars.has(file)) { return state.cssVars.get(file); }
  const text = state.css.get(file);
  const rules = typeof text === 'string' ? parseCssRules(text) : [];
  state.cssVars.set(file, rules);
  return rules;
}

/** 逐行核对 truth.webui 声明点 + base/dark 主题块解析，返回 CSS 对账行。 */
function verifyCss(truth, state) {
  const rows = [];
  for (const row of truth.resources) {
    const entry = {
      id: row.id, webuiFile: row.webui.file, webuiLine: row.webui.line, cssVar: row.cssVar,
      declSelector: undefined, modes: [], problems: [], ok: true,
    };
    const declText = state.css.get(row.webui.file);
    if (typeof declText !== 'string') {
      entry.ok = false;
      entry.problems.push('css-file-missing:' + row.webui.file);
      rows.push(entry);
      continue;
    }
    const declRules = cssRulesFor(state, row.webui.file);
    const declRule = ruleAt(declRules, row.webui.line);
    if (declRule === undefined) {
      entry.ok = false;
      entry.problems.push('css-decl-rule-missing:' + row.webui.file + ':' + row.webui.line);
    } else {
      entry.declSelector = declRule.selector;
      const refs = [...declRule.decls.entries()].some(([name, def]) =>
        name === row.cssVar || def.value.includes(row.cssVar));
      if (!refs) {
        entry.ok = false;
        entry.problems.push('css-decl-drift:' + row.cssVar + '@' + row.webui.line + ' selector=' + declRule.selector);
      }
    }
    const baseToken = (row.tokens ?? []).find((token) => token.dark === false);
    const darkToken = (row.tokens ?? []).find((token) => token.dark === true);
    const shared = baseToken !== undefined && darkToken !== undefined &&
      baseToken.file === darkToken.file && baseToken.line === darkToken.line;
    for (const spec of [{ key: 'base', token: baseToken }, { key: 'dark', token: darkToken }]) {
      if (spec.token === undefined) { continue; }
      const text = state.css.get(spec.token.file);
      if (typeof text !== 'string') {
        entry.ok = false;
        entry.problems.push(spec.key + ':css-token-file-missing:' + spec.token.file);
        continue;
      }
      const rules = cssRulesFor(state, spec.token.file);
      const rule = ruleAt(rules, spec.token.line);
      const target = parseColor(spec.key === 'base' ? row.base : row.dark);
      const nativeText = spec.key === 'base' ? state.base.get(row.token) : state.dark.get(row.token);
      const native = parseColor(nativeText);
      const resolved = rule === undefined ? { ok: false, why: 'css-theme-rule-missing' } :
        resolveDecl(rules, rule, row.cssVar, row, 0);
      const problems = [];
      if (rule === undefined) {
        problems.push('css-theme-rule-missing:' + spec.token.file + ':' + spec.token.line);
      } else if (!shared) {
        if (spec.key === 'dark' && !ruleIsDark(rule)) { problems.push('css-theme-block-drift:dark:' + rule.selector); }
        if (spec.key === 'base' && !ruleIsBase(rule)) { problems.push('css-theme-block-drift:base:' + rule.selector); }
      }
      if (!resolved.ok) { problems.push('css-resolve:' + resolved.why); }
      const deltaTruth = resolved.ok && target !== undefined ? deltaOf(resolved.color, target) : undefined;
      const deltaNative = resolved.ok && native !== undefined ? deltaOf(resolved.color, native) : undefined;
      if (deltaTruth !== undefined && !withinTolerance(row, deltaTruth)) {
        problems.push('css-vs-truth:' + formatDelta(deltaTruth));
      }
      if (deltaNative !== undefined && !withinTolerance(row, deltaNative)) {
        problems.push('css-vs-native:' + formatDelta(deltaNative));
      }
      if (problems.length > 0) { entry.ok = false; }
      for (const problem of problems) { entry.problems.push(spec.key + ':' + problem); }
      entry.modes.push({
        mode: spec.key, line: spec.token.line, shared,
        selector: rule === undefined ? '(none)' : rule.selector,
        resolved: resolved.ok ? roundColor(resolved.color) : undefined,
        via: resolved.via, cssLine: resolved.line,
        deltaTruth, deltaNative, problems,
      });
    }
    rows.push(entry);
  }
  return rows;
}

function judge(truth, state) {
  const resources = [];
  for (const row of truth.resources) {
    const baseValue = state.base.get(row.token);
    const darkValue = state.dark.get(row.token);
    const missing = baseValue === undefined || darkValue === undefined;
    const baseResult = missing ? { ok: false, deltas: { r: '-', g: '-', b: '-', a: '-' }, why: 'token-missing' } :
      judgeColor(row, baseValue, 'base');
    const darkResult = missing ? { ok: false, deltas: { r: '-', g: '-', b: '-', a: '-' }, why: 'token-missing' } :
      judgeColor(row, darkValue, 'dark');
    resources.push({
      id: row.id,
      domain: row.domain,
      token: row.token,
      baseValue: baseValue ?? '(missing)',
      darkValue: darkValue ?? '(missing)',
      baseTarget: row.base,
      darkTarget: row.dark,
      base: baseResult,
      dark: darkResult,
      ok: !missing && baseResult.ok && darkResult.ok,
    });
  }
  const sites = [];
  for (const site of truth.sites) {
    const result = judgeSite(site, fileText(state, site.file));
    sites.push({ id: site.id, domain: site.domain, file: site.file, ok: result.ok, strict: result.strict, problems: result.problems });
  }
  const css = state.cssStatus === 'executed' ? verifyCss(truth, state) : [];
  return {
    resources, sites, css,
    cssStatus: state.cssStatus,
    webuiRoot: state.webuiRoot,
    ok: resources.every((row) => row.ok) && sites.every((row) => row.ok) && css.every((row) => row.ok),
  };
}

function loadState(root, truth, argv) {
  const state = {
    root,
    base: colorMap(join(root, BASE_TOKENS)),
    dark: colorMap(join(root, DARK_TOKENS)),
    files: new Map(),
    css: new Map(),
    cssVars: new Map(),
    cssStatus: 'not-executed',
    webuiRoot: undefined,
    webuiSource: 'none',
  };
  const resolvedWebui = resolveWebuiRoot(root, argv);
  state.webuiRoot = resolvedWebui.dir;
  state.webuiSource = resolvedWebui.source;
  if (resolvedWebui.dir !== undefined && !argv.includes('--no-css')) {
    loadCss(state, truth, resolvedWebui.dir);
    state.cssStatus = 'executed';
  }
  return state;
}

/** 找随包 WebUI 的 @deepseek-ai 目录：项目内 dist/core/work/dsh-core-* 优先，其次 --webui-root。 */
function resolveWebuiRoot(root, argv) {
  const index = argv.indexOf('--webui-root');
  const explicit = index >= 0 && argv[index + 1] !== undefined ? resolve(argv[index + 1]) : undefined;
  const usable = (dir) => existsSync(join(dir, 'dsh-client-ui-theme', 'src', 'styles', 'design-platform.css'));
  const workDir = join(root, CORE_TREE_DIR);
  if (existsSync(workDir)) {
    const names = readdirSync(workDir).filter((name) => name.startsWith('dsh-core-')).sort().reverse();
    for (const name of names) {
      const candidate = join(workDir, name, 'node_modules', '@deepseek-ai');
      if (usable(candidate)) { return { dir: candidate, source: 'repo-dist' }; }
    }
  }
  if (explicit !== undefined && usable(explicit)) { return { dir: explicit, source: 'cli' }; }
  return { dir: undefined, source: 'none' };
}

function fileText(state, relative) {
  if (state.files.has(relative)) { return state.files.get(relative); }
  const path = join(state.root, relative);
  const text = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  state.files.set(relative, text);
  return text;
}

function formatDelta(delta) {
  if (delta === undefined) { return '-'; }
  return [delta.r, delta.g, delta.b, delta.a].join('/');
}

function cssBanner(report) {
  if (report.cssStatus === 'executed') {
    return 'CSS 对账：已执行 ← ' + report.webuiRoot + '（按 body / body[data-ds-dark-theme] 两链解析 var()）';
  }
  return 'CSS 对账：未执行（项目内无 dist/core/work/dsh-core-*/node_modules/@deepseek-ai/，且未给出 --webui-root）；本轮仅按 truth 静态 target 校验资源与挂载点';
}

function print(report) {
  const lines = [];
  lines.push('pixel-state parity: ' + (report.ok ? 'PASS' : 'FAIL'));
  lines.push(cssBanner(report));
  lines.push('');
  lines.push('resource                         base                 dark                 Δ(base r/g/b/a)  Δ(dark r/g/b/a)  verdict');
  for (const row of report.resources) {
    lines.push([
      row.id.padEnd(32).slice(0, 32),
      (row.baseValue + ' vs ' + row.baseTarget).padEnd(20).slice(0, 20),
      (row.darkValue + ' vs ' + row.darkTarget).padEnd(20).slice(0, 20),
      formatDelta(row.base.deltas).padEnd(15),
      formatDelta(row.dark.deltas).padEnd(15),
      row.ok ? 'ok' : 'FAIL',
    ].join(' '));
    if (!row.ok && row.base.why !== undefined) { lines.push('    base why: ' + row.base.why); }
    if (!row.ok && row.dark.why !== undefined) { lines.push('    dark why: ' + row.dark.why); }
  }
  lines.push('');
  for (const row of report.css) {
    lines.push('css ' + row.id + ' ' + (row.ok ? 'ok' : 'FAIL') + '  var ' + row.cssVar +
      '  decl ' + row.webuiFile + ':' + row.webuiLine + (row.declSelector === undefined ? '' : ' [' + row.declSelector + ']'));
    for (const mode of row.modes) {
      const shown = mode.resolved === undefined ? '(unresolved)' :
        'rgba(' + mode.resolved.r + ',' + mode.resolved.g + ',' + mode.resolved.b + ',' + mode.resolved.a + ')';
      lines.push('    ' + mode.mode.padEnd(4) + ' line ' + String(mode.line).padEnd(5) +
        ' selector=' + (mode.selector.length > 32 ? mode.selector.slice(0, 32) : mode.selector).padEnd(32) +
        ' css=' + shown + ' Δtruth=' + formatDelta(mode.deltaTruth) + ' Δnative=' + formatDelta(mode.deltaNative) +
        (mode.via === undefined ? '' : ' via ' + mode.via));
      for (const problem of mode.problems) { lines.push('        ' + problem); }
    }
    if (row.modes.length === 0) {
      for (const problem of row.problems) { lines.push('    ' + problem); }
    }
  }
  if (report.css.length === 0) { lines.push('css rows: (skipped)'); }
  lines.push('');
  for (const row of report.sites) {
    lines.push('site ' + row.id + ' [' + row.domain + '] ' + (row.ok ? 'ok' : 'FAIL') + '  ' + row.file +
      (row.strict ? '  (code-view)' : ''));
    for (const problem of row.problems) { lines.push('    ' + problem); }
  }
  const failed = report.resources.filter((row) => !row.ok).length +
    report.sites.filter((row) => !row.ok).length + report.css.filter((row) => !row.ok).length;
  lines.push('');
  lines.push('rows=' + report.resources.length + ' sites=' + report.sites.length + ' css=' + report.css.length +
    ' failed=' + failed + ' cssStatus=' + report.cssStatus);
  process.stdout.write(lines.join('\n') + '\n');
}

function writeReport(report, root) {
  const dir = join(root, REPORT_DIR);
  if (!existsSync(dir)) { mkdirSync(dir, { recursive: true }); }
  const metrics = {
    generatedAt: new Date().toISOString(),
    verdict: report.ok ? 'pass' : 'fail',
    cssStatus: report.cssStatus,
    webuiRoot: report.webuiRoot ?? null,
    resources: report.resources.map((row) => ({
      id: row.id,
      domain: row.domain,
      token: row.token,
      native: { base: row.baseValue, dark: row.darkValue },
      target: { base: row.baseTarget, dark: row.darkTarget },
      delta: { base: row.base.deltas, dark: row.dark.deltas },
      ok: row.ok,
    })),
    css: report.css,
    sites: report.sites,
  };
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
  const rows = report.resources.map((row) => '| ' + row.id + ' | `' + row.token + '` | ' + row.baseValue + ' / ' +
    row.darkValue + ' | ' + row.baseTarget + ' / ' + row.darkTarget + ' | ' +
    formatDelta(row.base.deltas) + ' / ' + formatDelta(row.dark.deltas) + ' | ' + (row.ok ? 'ok' : 'FAIL') + ' |');
  const cssRows = report.css.map((row) => '| ' + row.id + ' | `' + row.cssVar + '` | ' + row.webuiFile + ':' + row.webuiLine +
    ' | ' + row.modes.map((mode) => mode.mode + '@' + mode.line + '=' +
      (mode.resolved === undefined ? 'unresolved' :
        'rgba(' + mode.resolved.r + ',' + mode.resolved.g + ',' + mode.resolved.b + ',' + mode.resolved.a + ')') +
      ' Δt=' + formatDelta(mode.deltaTruth)).join('<br>') + ' | ' + (row.ok ? 'ok' : row.problems.join('<br>')) + ' |');
  const sites = report.sites.map((row) => '| ' + row.id + ' | ' + row.domain + ' | `' + row.file + '` | ' +
    (row.ok ? 'ok' : row.problems.join('<br>')) + ' |');
  const markdown = [
    '# 20261214 pixel-state parity：明暗 + 交互态量化回归',
    '',
    '由 `tools/check-pixel-state-parity.mjs --report` 生成；Δ 是原生资源与该行 WebUI',
    'CSS 目标值的逐通道差（A/R/G/B，0–255）。target 的 CSS 文件:行与变量链见',
    '`tools/lib/pixel-state-truth.json`。',
    '',
    '总判定：**' + (report.ok ? 'PASS' : 'FAIL') + '**（' + report.resources.length + ' 资源行 / ' +
      report.sites.length + ' 挂载点 / ' + report.css.length + ' CSS 对账行）',
    '',
    cssBanner(report),
    '',
    '## 资源（逐通道）',
    '',
    '| 条目 | 令牌 | 原生 base / dark | 目标 base / dark | Δ base / dark (A/R/G/B) | 判定 |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    '## CSS 再对账（随包 CSS 解析值 vs truth vs 原生）',
    '',
    '| 条目 | 变量 | 声明点 | 主题链解析 (Δtruth) | 判定 |',
    '|---|---|---|---|---|',
    ...(cssRows.length > 0 ? cssRows : ['| (未执行) | - | - | - | skipped |']),
    '',
    '## 挂载点（真实 .ets，代码视图：注释与 import 不计）',
    '',
    '| 条目 | 域 | 文件 | 判定 |',
    '|---|---|---|---|',
    ...sites,
    '',
    '平台限制（不判红，登记在案）：',
    '- 行内 code 的 `border: 0.5px solid border-l1` 与 `padding: 0 5px` 在 ArkUI `Span` 上无对应属性（P-6）；',
    '  底色/圆角/字号已对齐，胶囊内距的观感差留待真机双档目检。',
    '- 会话面板 elevation-panel 的第二层柔光（`0 0 16px rgba(0,0,0,0.02)`）ArkUI 单 shadow 表达不了（P-2），',
    '  dock 侧只用近层 8px，overlay 侧仍用 prominent 20px。',
    '',
  ].join('\n');
  writeFileSync(join(dir, 'report.md'), markdown);
  return dir;
}

function cloneState(state) {
  return {
    root: state.root,
    base: new Map(state.base),
    dark: new Map(state.dark),
    files: new Map(state.files),
    css: new Map(state.css),
    cssVars: new Map(),
    cssStatus: state.cssStatus,
    webuiRoot: state.webuiRoot,
    webuiSource: state.webuiSource,
  };
}

/* ---------------- 自检：CSS 夹具 + 变异 ---------------- */

function setLine(text, index, next) {
  const arr = text.split('\n');
  if (index < 1 || index > arr.length) { return text; }
  arr[index - 1] = next;
  return arr.join('\n');
}

function lineAt(text, index) {
  return (text.split('\n')[index - 1] ?? '');
}

function formatCssColor(color) {
  return 'rgba(' + Math.round(color.r) + ', ' + Math.round(color.g) + ', ' + Math.round(color.b) + ', ' +
    round(color.a / 255) + ')';
}

/**
 * 从 truth 合成一份最小 CSS 夹具：每个 token 行落在正确的主题块里（body /
 * body[data-ds-dark-theme]），webui 声明行给出 var() 引用。这样即便项目里没有
 * 随包 CSS，解析器与“CSS 源漂移”变异也始终被真实执行，而不是被跳过。
 */
function synthCss(truth) {
  const files = new Map();
  const put = (file, index, text) => {
    const arr = files.get(file) ?? [];
    while (arr.length < index) { arr.push(''); }
    arr[index - 1] = text;
    files.set(file, arr);
  };
  const render = () => {
    const out = new Map();
    for (const [file, arr] of files) { out.set(file, arr.join('\n')); }
    return out;
  };
  const seen = new Set();
  for (const row of truth.resources) {
    const modes = [
      { key: 'base', token: (row.tokens ?? []).find((item) => item.dark === false), value: row.base },
      { key: 'dark', token: (row.tokens ?? []).find((item) => item.dark === true), value: row.dark },
    ];
    for (const mode of modes) {
      if (mode.token === undefined) { continue; }
      const key = mode.token.file + ':' + mode.token.line;
      if (seen.has(key)) { continue; }
      seen.add(key);
      if (mode.token.line < 3) { continue; }
      const body = row.cssLayer !== undefined
        ? row.cssVar + ': var(--dsw-elevation-stroke), ' + row.cssLayer + ' ' + mode.value + ', 0 0 16px 0 rgba(0, 0, 0, 0.02);'
        : row.cssVar + ': ' + mode.value + ';';
      put(mode.token.file, mode.token.line - 1, mode.key === 'dark' ? 'body[data-ds-dark-theme] {' : 'body {');
      put(mode.token.file, mode.token.line, '  ' + body);
      put(mode.token.file, mode.token.line + 1, '}');
    }
    const declKey = row.webui.file + ':' + row.webui.line;
    const samePlace = [...seen].some((item) => item === declKey);
    if (!samePlace && row.webui.line >= 1) {
      // 单行规则落在声明的精确行号上：同一 CSS 文件里相邻声明行（如 HoverCard
      // .preview 的 background:100 与 box-shadow:102）不会互相覆盖花括号。
      put(row.webui.file, row.webui.line,
        '.probe { background: var(' + row.cssVar + '); }');
      seen.add(declKey);
    }
  }
  return render();
}

/** 在某个 token 行上把颜色整体 +3（若该行是 var() 则沿定义行下钻）。 */
function driftColorAt(state, file, index, depth) {
  const level = depth ?? 0;
  const text = state.css.get(file);
  if (typeof text !== 'string' || level > 4) { return; }
  const line = lineAt(text, index);
  const color = colorIn(line);
  if (color === undefined) {
    const varMatch = /var\(\s*(--[\w-]+)\s*\)/.exec(line);
    if (varMatch !== null) {
      const rule = findDef(parseCssRules(text), ruleAt(parseCssRules(text), index), varMatch[1]);
      if (rule !== undefined) { driftColorAt(state, file, rule.line, level + 1); }
    }
    return;
  }
  const next = { r: Math.min(255, color.r + 3), g: color.g, b: color.b, a: color.a };
  state.css.set(file, setLine(text, index, line.replace(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/i, formatCssColor(next))));
}

function tokenLineOf(row, mode) {
  return (row.tokens ?? []).find((item) => item.dark === (mode === 'dark'));
}

function selfTest(truth, state) {
  // 先把受检文件读进内存，变异才能落在真实文本上（否则 replace 的输入是空串，
  // 变异体会“因缺文件”而判红，自检就变成假阳性）。
  for (const site of truth.sites) { fileText(state, site.file); }
  const baseState = cloneState(state);
  let fixture = false;
  if (baseState.cssStatus !== 'executed' || baseState.css.size === 0) {
    baseState.css = synthCss(truth);
    baseState.cssVars = new Map();
    baseState.cssStatus = 'executed';
    fixture = true;
  }
  const cases = [];
  cases.push({ name: 'baseline', mutated: judge(truth, baseState), expectFail: false });

  const panelFile = 'entry/src/main/ets/desktop/DesktopConversationPane.ets';
  const projSurfaceFile = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';
  const mutations = [
    { name: 'layer1 dark +1 (ΔB=1)', apply: (next) => { next.dark.set('desktop_surface_layer1', '#232325'); } },
    { name: 'drop submit hover token', apply: (next) => { next.dark.delete('desktop_composer_submit_hover'); } },
    { name: 'inline code back to card fill', apply: (next) => { next.dark.set('desktop_markdown_inline_code', '#212123'); } },
    { name: 'shadow alpha off by 3', apply: (next) => { next.base.set('desktop_surface_shadow_panel', '#05000000'); } },
    { name: 'shadow alpha off by 1 (tolerated)', apply: (next) => { next.base.set('desktop_surface_shadow_panel', '#07000000'); }, expectFail: false },
    { name: 'panel back to menu glass', apply: (next) => {
      next.files.set(panelFile, (next.files.get(panelFile) ?? '').replace(
        ".backgroundColor($r('app.color.desktop_surface_layer1'))",
        ".backgroundColor($r('app.color.desktop_surface_menu_fill'))"));
    } },
    { name: 'second panel blur reappears', apply: (next) => {
      next.files.set(panelFile, (next.files.get(panelFile) ?? '').replace(
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })",
        ".backdropBlur(DESKTOP_MENU_BLUR)\n" +
        "      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })"));
    } },
    { name: 'quote hover solid returns', apply: (next) => {
      next.files.set(panelFile, (next.files.get(panelFile) ?? '').replace(
        ".backgroundColor(Color.Transparent)\n            .focusOnTouch(false).enabled(!this.busy)",
        ".backgroundColor(this.hoveredComposerQuote === marker.offset ?\n" +
        "              $r('app.color.desktop_surface_hover_solid') : Color.Transparent)\n" +
        "            .focusOnTouch(false).enabled(!this.busy)"));
    } },
    { name: 'quote remove loses pill radius (code only)', apply: (next) => {
      next.files.set(panelFile, (next.files.get(panelFile) ?? '').replace(
        ".width(marker.width).height(marker.height).padding(0).borderRadius(DESKTOP_RADIUS_PILL)",
        ".width(marker.width).height(marker.height).padding(0).borderRadius(4)"));
    } },
    { name: 'dock tab back to primary ink', apply: (next) => {
      const file = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
      const text = next.files.get(file) ?? '';
      const mutated = text.replace(
        /(private dockTabInkColor\(index: number, tabId: string\): ResourceColor \{[\s\S]{0,200}?)\$r\('app\.color\.desktop_surface_label_secondary'\)/,
        '$1$r(\'app.color.desktop_surface_label_primary\')');
      if (mutated === text) throw new Error('self-test mutation anchor not found: dockTabInkColor');
      next.files.set(file, mutated);
    } },
    { name: 'settings title back to TITLE_S', apply: (next) => {
      const file = 'entry/src/main/ets/desktop/DesktopPluginSettings.ets';
      next.files.set(file, (next.files.get(file) ?? '').replace('.fontSize(DESKTOP_TYPE_TABLE)', '.fontSize(Fs.TITLE_S)'));
    } },
    { name: 'submit immersive hover tint lost', apply: (next) => {
      const text = next.files.get(panelFile) ?? '';
      const mutated = text.replace(
        /(\(this\.primaryHovered\(\) && this\.composerSendMaterialHover !== undefined \?[\s\S]*?this\.)composerSendMaterialHover( : this\.composerSendMaterial\))/,
        '$1composerSendMaterial$2');
      if (mutated === text) { throw new Error('submit immersive hover tint lost：变异未命中发送钮 immersive 悬停三元式'); }
      next.files.set(panelFile, mutated);
    } },
    { name: 'submit back to Highlight', apply: (next) => {
      next.files.set(panelFile, (next.files.get(panelFile) ?? '').replace(
        ".key('desktopComposerSubmit').width(32).height(32)",
        ".key('desktopComposerSubmit').width(32).height(32)\n                .hoverEffect(HoverEffect.Highlight)"));
    } },
    { name: 'inline code token removed from source', apply: (next) => {
      const file = 'entry/src/main/ets/view/MarkdownRenderer.ets';
      next.files.set(file, (next.files.get(file) ?? '').replace(
        'app.color.desktop_markdown_inline_code', 'app.color.desktop_card_fill'));
    } },
    ...[
      ['inline code old fixed radius', 'this.compact ? INLINE_CODE_COMPACT_RADIUS : Radius.S', 'Radius.S'],
      ['inline code body wrong radius', 'INLINE_CODE_COMPACT_RADIUS : Radius.S', 'INLINE_CODE_COMPACT_RADIUS : Radius.M'],
      ['inline code compact wrong radius', 'INLINE_CODE_COMPACT_RADIUS: number = 4', 'INLINE_CODE_COMPACT_RADIUS: number = 6'],
      ['inline code mention background lost', '.textBackgroundStyle(this.inlineCodeStyle(span))', ''],
    ].map(([name, from, to]) => ({ name, apply: (next) => {
      const file = 'entry/src/main/ets/view/MarkdownRenderer.ets';
      next.files.set(file, (next.files.get(file) ?? '').replace(from, to));
    } })),
    // —— 会话面板圆角/阴影：只由 import/注释满足的写法必须判红 ——
    { name: 'panel shadow radius → literal 16, comment keeps constant name', apply: (next) => {
      next.files.set(panelFile, (next.files.get(panelFile) ?? '').replace(
        'radius: this.sessionPanelFloating() ? 20 : DESKTOP_ELEVATION_PANEL_RADIUS',
        'radius: this.sessionPanelFloating() ? 20 : 16'));
    } },
    { name: 'panel shadow color → menu fill', apply: (next) => {
      next.files.set(panelFile, (next.files.get(panelFile) ?? '').replace(
        "$r('app.color.desktop_surface_shadow_panel')",
        "$r('app.color.desktop_surface_menu_fill')"));
    } },
    { name: 'panel shadow offsetY dropped to 0', apply: (next) => {
      const text = next.files.get(panelFile) ?? '';
      next.files.set(panelFile, text.replace(
        /(\.shadow\(\{ radius: this\.sessionPanelFloating\(\) \? 20 : DESKTOP_ELEVATION_PANEL_RADIUS,\s*\n\s*offsetX: 0, offsetY: )DESKTOP_ELEVATION_PANEL_OFFSET_Y/,
        '$1' + '0'));
    } },
    { name: 'panel shadow code removed, comment/import kept', apply: (next) => {
      const text = next.files.get(panelFile) ?? '';
      const start = text.indexOf('      .shadow({ radius: this.sessionPanelFloating() ? 20 : DESKTOP_ELEVATION_PANEL_RADIUS,');
      const endMarker = "$r('app.color.desktop_surface_shadow_panel') })";
      const end = text.indexOf(endMarker);
      if (start >= 0 && end > start) {
        next.files.set(panelFile, text.slice(0, start) + '      // shadow(DESKTOP_ELEVATION_PANEL_RADIUS / desktop_surface_shadow_panel)\n' +
          text.slice(end + endMarker.length));
      }
    } },
    // —— 行内投影卡（HoverCard.module.css .preview）：旧形态/未就绪泄漏/仅注释或 import 必须判红 ——
    { name: 'row projection fill back to layer2', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        "(this.bodyReady ? $r('app.color.desktop_surface_layer1') : Color.Transparent)",
        "(this.bodyReady ? $r('app.color.desktop_surface_layer2') : Color.Transparent)"));
    } },
    { name: 'row projection shadow color back to prominent', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        "color: $r('app.color.desktop_surface_shadow_panel') })",
        "color: $r('app.color.desktop_surface_shadow_prominent') })"));
    } },
    { name: 'row projection shadow radius hardcoded 16', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        'this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_RADIUS : 0',
        'this.rowProjectionMode() && this.bodyReady ? 16 : 0'));
    } },
    { name: 'row projection radius hardcoded 16', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        '.borderRadius(this.rowProjectionMode() ? DESKTOP_RADIUS_LG : 0)',
        '.borderRadius(this.rowProjectionMode() ? 16 : 0)'));
    } },
    { name: 'row projection fill drawn before ready', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        "(this.bodyReady ? $r('app.color.desktop_surface_layer1') : Color.Transparent)",
        "$r('app.color.desktop_surface_layer1')"));
    } },
    { name: 'row projection shadow drawn before ready (radius ungated)', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        'radius: this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_RADIUS : 0',
        'radius: this.rowProjectionMode() ? DESKTOP_ELEVATION_PANEL_RADIUS : 0'));
    } },
    { name: 'row projection shadow offset dropped to 0', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        'this.rowProjectionMode() && this.bodyReady ? DESKTOP_ELEVATION_PANEL_OFFSET_Y : 0',
        '0'));
    } },
    { name: 'row projection shadow color only in comment (import keeps constant)', apply: (next) => {
      next.files.set(projSurfaceFile, (next.files.get(projSurfaceFile) ?? '').replace(
        "color: $r('app.color.desktop_surface_shadow_panel') })",
        "color: Color.Transparent })\n      // color: $r('app.color.desktop_surface_shadow_panel') })"));
    } },
  ];

  // —— CSS 源漂移：truth 与随包 CSS 再对账后，CSS 改值/搬块/换变量必须判红 ——
  const cssMutations = [
    { name: 'css dark alias drifted +3 (session-panel-fill)', apply: (next) => {
      const row = truth.resources.find((item) => item.id === 'session-panel-fill');
      const token = tokenLineOf(row, 'dark');
      driftColorAt(next, token.file, token.line);
    } },
    { name: 'css dark alias deleted → falls back to base', apply: (next) => {
      const row = truth.resources.find((item) => item.id === 'inline-code-fill');
      const token = tokenLineOf(row, 'dark');
      next.css.set(token.file, setLine(next.css.get(token.file), token.line, '  /* removed */'));
    } },
    { name: 'css webui decl var swapped', apply: (next) => {
      const row = truth.resources.find((item) => item.id === 'session-panel-fill');
      const text = next.css.get(row.webui.file);
      next.css.set(row.webui.file, setLine(text, row.webui.line,
        lineAt(text, row.webui.line).replace(/var\([^)]*\)/, 'var(--dsw-alias-bg-layer-2)')));
    } },
    { name: 'css dark block selector drift → body', apply: (next) => {
      const row = truth.resources.find((item) => item.id === 'dock-tab-label');
      const token = tokenLineOf(row, 'dark');
      const rule = ruleAt(parseCssRules(next.css.get(token.file)), token.line);
      if (rule !== undefined) { next.css.set(token.file, setLine(next.css.get(token.file), rule.startLine, 'body {')); }
    } },
    { name: 'css shadow layer drifted (panel 8px → 9px)', apply: (next) => {
      const row = truth.resources.find((item) => item.id === 'session-panel-shadow');
      const token = tokenLineOf(row, 'base');
      next.css.set(token.file, setLine(next.css.get(token.file), token.line,
        lineAt(next.css.get(token.file), token.line).replace('0 3px 8px 0', '0 9px 9px 0')));
    } },
    { name: 'css token line emptied (decl moved away)', apply: (next) => {
      const row = truth.resources.find((item) => item.id === 'composer-submit-hover');
      const token = tokenLineOf(row, 'base');
      next.css.set(token.file, setLine(next.css.get(token.file), token.line, ''));
    } },
  ];

  for (const mutation of [...mutations, ...cssMutations]) {
    const next = cloneState(baseState);
    mutation.apply(next);
    cases.push({ name: mutation.name, mutated: judge(truth, next), expectFail: mutation.expectFail !== false });
  }

  let ok = true;
  for (const entry of cases) {
    const wanted = entry.expectFail ? entry.mutated.ok === false : entry.mutated.ok === true;
    if (!wanted) { ok = false; }
    process.stdout.write((wanted ? 'ok   ' : 'FAIL ') + entry.name + ' -> ' +
      (entry.mutated.ok ? 'pass' : 'fail') + '\n');
  }
  process.stdout.write('self-test: ' + (ok ? 'PASS' : 'SELFTEST-WEAK') + ' (' + cases.length + ' cases, css=' +
    (fixture ? 'fixture' : baseState.webuiRoot) + ')\n');
  return ok ? 0 : 3;
}

function main(argv) {
  const rootIndex = argv.indexOf('--root');
  const root = rootIndex >= 0 && argv[rootIndex + 1] !== undefined ? resolve(argv[rootIndex + 1]) : DEFAULT_ROOT;
  if (!existsSync(join(root, BASE_TOKENS))) {
    process.stderr.write('missing root or tokens: ' + root + '\n');
    return 1;
  }
  const truth = readJson(TRUTH_PATH);
  const state = loadState(root, truth, argv);
  if (argv.includes('--self-test')) { return selfTest(truth, state); }
  const report = judge(truth, state);
  print(report);
  if (argv.includes('--report')) {
    const dir = writeReport(report, root);
    process.stdout.write('report: ' + dir + '\n');
  }
  return report.ok ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
