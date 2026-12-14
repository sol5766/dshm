#!/usr/bin/env node
/**
 * 门禁：原生壳 hover 策略收口（2026-12-14，「鼠标悬停到控件会闪」缺陷收口）。
 *
 * 【背景】WebUI 的 hover 是单层 6%（亮）/ 8%（暗）半透明 wash，无胶囊、无缩放；
 * ArkUI 默认 `HoverEffect.Auto` 会叠一层系统高亮 / 轻微缩放，与自绘 wash 两层叠在一起
 * 就是真机看到的「闪」。本门禁把三条口径变成可判红的断言：
 *
 * 【判据】
 *  ① 自带 wash 的承载面（链上有 `.onHover(`，或 `.backgroundColor(...)` 的表达式引用了
 *     hover 态，如 `hoverFill` / `hovered` / `hoverPointer` / `hoveredRowId` …），
 *     同一属性链上必须显式 `.hoverEffect(HoverEffect.None)` —— 系统高亮必须关掉，
 *     底色只由自绘 wash 承担；
 *  ② 每个 `Button(` 都必须在自己的链上显式出现一次 `hoverEffect(...)`（`Auto` / `None` /
 *     `Highlight` 皆可），不允许「隐形默认」；接受系统默认也要写成 `HoverEffect.Auto`；
 *  ③ `HoverEffect.Highlight` / `HoverEffect.Scale` 这类系统高亮 / 缩放形态只允许落在
 *     白名单文件里，且每个文件不超过配额（现有两处品牌实底钮：会话提交钮、插件设置保存钮）。
 *
 * 【扫描面】`entry/src/main/ets/**`。①②只对「本轮 owned 文件集」强制：
 *   · `entry/src/main/ets/desktop/` 下除 `DesktopNativePluginSurface.ets`（A 线）、
 *     `DesktopConversationPane.ets`（主入口，只读）、`DesktopSurfaceTokens.ets` 之外的 `.ets`；
 *   · `entry/src/main/ets/pages/DesktopWorkspace.ets`。
 *   其余 entry 文件（`view/`、其它 `pages/` 等）只做 ③ 白名单核对，不强制 ①②。
 *
 * 【链判定】属性链只算元素自己那一段：builder 子块内容挖空后再匹配，避免子元素的
 *   `.onHover` / `.hoverEffect` 被算到父元素头上（口径与 `20261214-hover-ledger` 扫描器一致）。
 *
 * 用法：
 *   node tools/check-hover-policy.mjs              # 检查
 *   node tools/check-hover-policy.mjs --list       # 列出每条受控 / 违规链
 *   node tools/check-hover-policy.mjs --self-test  # 合成样例 + 真实文件变异体，必须全部判红
 *
 * 退出码：0 通过；1 判红；3 前置缺失。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_ROOT = join(ROOT, 'entry', 'src', 'main', 'ets');

/** 本轮 owned 文件集里显式排除的三个 desktop 文件。 */
const EXCLUDED_OWNED = new Set([
  'DesktopNativePluginSurface.ets',
  'DesktopConversationPane.ets',
  'DesktopSurfaceTokens.ets'
]);
/** owned 的单文件白名单（pages 下仅此一个归本轮）。 */
const OWNED_PAGES = new Set(['DesktopWorkspace.ets']);

/** ③ 白名单：相对路径 → 允许的 Highlight/Scale 条数上限。 */
const HIGHLIGHT_WHITELIST = {
  'entry/src/main/ets/desktop/DesktopConversationPane.ets': 1,
  'entry/src/main/ets/desktop/DesktopPluginSettings.ets': 1
};

export const ELEMENT_NAMES =
  'Button|Row|Column|Stack|Flex|Text|Image|ListItem|Toggle|Checkbox|Radio|Select|TextInput|' +
  'RelativeContainer|Grid|Swiper|Scroll|List|Circle|Blank|Divider|SideBarContainer|Menu|MenuItem';

export const HOVER_EFFECT_RE = /\.hoverEffect\s*\(\s*HoverEffect\.(\w+)\s*\)/;
export const ON_HOVER_RE = /\.onHover\s*\(/;
export const BG_RE = /\.backgroundColor\s*\(\s*([^\n]*)/;
/**
 * wash 底色判定：表达式里**引用了 hover 态变量 / 取色方法**（hovered、hovering、hoverPointer、
 * hoverFill(…)、hoveredRowId…）。资源 token 名里带 "hover" 字样（如 `desktop_hover_fill` 选中态）
 * 不算 hover 态参与 —— 先剥掉 `$r(...)` 再匹配，避免把选中/常驻底色误判成 wash。
 */
export function isWashBackground(arg) {
  const stripped = arg.replace(/\$r\([^)]*\)/g, ' ');
  return /hover/i.test(stripped);
}

/** 判断文件是否属于本轮 owned 集（①②强制面）。 */
export function isOwned(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (norm.startsWith('entry/src/main/ets/desktop/')) {
    const base = norm.slice(norm.lastIndexOf('/') + 1);
    return !EXCLUDED_OWNED.has(base);
  }
  const pageBase = norm.slice(norm.lastIndexOf('/') + 1);
  if (norm.startsWith('entry/src/main/ets/pages/') && OWNED_PAGES.has(pageBase)) { return true; }
  return false;
}

function walkEts(dir, out) {
  if (!existsSync(dir)) return;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (['build', 'oh_modules', 'node_modules', '.cache', '.git', '.prebuild', '.idea'].includes(ent.name)) {
      continue;
    }
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walkEts(p, out);
    else if (ent.name.endsWith('.ets')) out.push(p);
  }
}

export function skipNoise(text, i) {
  for (;;) {
    const c = text[i];
    if (c === undefined) return i;
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 2; continue; }
    return i;
  }
}

export function matchParen(text, i) {
  let d = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === "'" || c === '"' || c === '`') {
      const q = c; j++;
      while (j < text.length && text[j] !== q) { if (text[j] === '\\') j++; j++; }
      continue;
    }
    if (c === '/' && text[j + 1] === '/') { while (j < text.length && text[j] !== '\n') j++; continue; }
    if (c === '/' && text[j + 1] === '*') { const e = text.indexOf('*/', j + 2); j = e < 0 ? text.length : e + 1; continue; }
    if (c === '(') d++;
    else if (c === ')') { d--; if (d === 0) return j; }
  }
  return text.length - 1;
}

export function matchBrace(text, i) {
  let d = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === "'" || c === '"' || c === '`') {
      const q = c; j++;
      while (j < text.length && text[j] !== q) { if (text[j] === '\\') j++; j++; }
      continue;
    }
    if (c === '/' && text[j + 1] === '/') { while (j < text.length && text[j] !== '\n') j++; continue; }
    if (c === '/' && text[j + 1] === '*') { const e = text.indexOf('*/', j + 2); j = e < 0 ? text.length : e + 1; continue; }
    if (c === '{') d++;
    else if (c === '}') { d--; if (d === 0) return j; }
  }
  return text.length - 1;
}

/** 吞掉元素自身属性链；builder 子块内容挖空，返回 { end, chain }。 */
export function consumeChain(text, start, afterArgs) {
  let i = afterArgs + 1;
  let last = afterArgs;
  const holes = [];
  for (;;) {
    const j = skipNoise(text, i);
    if (text[j] === undefined) break;
    if (text[j] === '{') {
      const e = matchBrace(text, j);
      holes.push([j, e + 1]); last = e; i = e + 1; continue;
    }
    if (text[j] === '.') {
      let k = j + 1;
      while (k < text.length && /[\w$]/.test(text[k])) k++;
      const after = skipNoise(text, k);
      if (text[after] === '(') {
        const e = matchParen(text, after);
        last = e; i = e + 1;
        const nb = skipNoise(text, i);
        if (text[nb] === '{') { const be = matchBrace(text, nb); holes.push([nb, be + 1]); last = be; i = be + 1; }
        continue;
      }
      if (text[after] === '{') { const e = matchBrace(text, after); holes.push([after, e + 1]); last = e; i = e + 1; continue; }
      last = k - 1; i = k; continue;
    }
    break;
  }
  let chain = '';
  let cur = start;
  for (const [b, e] of holes) { if (b < cur) continue; chain += text.slice(cur, b) + '{}'; cur = e; }
  chain += text.slice(cur, last + 1);
  return { end: last, chain };
}

function lineOf(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) { if (text[i] === '\n') line++; }
  return line;
}

/** 承载面容器名：wash 画在这些组件自己身上时，需要显式 None。 */
export const SURFACE_NAMES = new Set(['Row', 'Column', 'Stack', 'Flex', 'List', 'ListItem', 'RelativeContainer', 'Grid']);

/**
 * 分析单文件源码；返回问题数组（空 = 通过）。
 * @param {string} text 文件源码
 * @param {string} relPath 仓库相对路径（正斜杠）
 * @param {boolean} owned 是否本轮强制面
 */
export function analyzeSource(text, relPath, owned) {
  const problems = [];
  const re = new RegExp(`\\b(${ELEMENT_NAMES})\\s*\\(`, 'g');
  const stack = [];
  let m;
  while ((m = re.exec(text))) {
    const name = m[1];
    let p = m.index - 1;
    while (p >= 0 && /[ \t\r\n]/.test(text[p])) p--;
    const before = p < 0 ? '' : text[p];
    if (!(p < 0 || '{};)(+,:'.includes(before))) continue;
    const openParen = text.indexOf('(', m.index);
    const closeParen = matchParen(text, openParen);
    const { end, chain } = consumeChain(text, m.index, closeParen);
    re.lastIndex = m.index + m[0].length;

    while (stack.length && stack[stack.length - 1].end < m.index) stack.pop();
    const ancestorHover = stack.some((s) => s.hasOnHover);

    const hover = HOVER_EFFECT_RE.exec(chain);
    const hoverKind = hover ? hover[1] : null;
    const hasOnHover = ON_HOVER_RE.test(chain);
    const bg = BG_RE.exec(chain);
    const washBg = bg !== null && isWashBackground(bg[1]);
    const line = lineOf(text, m.index);
    const where = `${relPath}:${line}`;

    // ③ Highlight / Scale 白名单（全扫描面，含豁免文件）。
    if (hoverKind === 'Highlight' || hoverKind === 'Scale') {
      const cap = HIGHLIGHT_WHITELIST[relPath];
      if (cap === undefined) {
        problems.push(`✗ ${where}：${name} 用了系统高亮/缩放 HoverEffect.${hoverKind}，不在白名单（wash 承载面必须 None，其余显式 Auto）`);
      }
    }

    if (!owned) continue;

    // ① 自带 wash 的承载面：同一链必须 None。
    //    后代控件若祖先已挂 onHover（整行/整卡承担 wash），自身不重复要求 None —— 避免把
    //    "故意让位给外层卡片" 的写法误判成漏改（口径同 hover-ledger §3）。
    const delegatedChild = ancestorHover && !SURFACE_NAMES.has(name);
    if ((hasOnHover || washBg) && !delegatedChild) {
      if (hoverKind !== 'None') {
        const reason = hasOnHover ? '链上有 onHover' : '底色引用 hover 态';
        problems.push(`✗ ${where}：${name}（${reason}）缺少同链 .hoverEffect(HoverEffect.None)，系统高亮会与自绘 wash 叠层`);
      }
    }

    // ② Button 必须显式声明 hoverEffect。
    if (name === 'Button' && hoverKind === null) {
      problems.push(`✗ ${where}：Button 链上没有显式 hoverEffect(...)（不允许隐形默认；自绘 wash 用 None，接受系统默认写 Auto）`);
    }

    stack.push({ end, hasOnHover });
  }

  // ③ 配额：白名单文件内 Highlight/Scale 总数不得超过 cap。
  if (HIGHLIGHT_WHITELIST[relPath] !== undefined) {
    const count = (text.match(/\.hoverEffect\s*\(\s*HoverEffect\.(?:Highlight|Scale)\s*\)/g) || []).length;
    const cap = HIGHLIGHT_WHITELIST[relPath];
    if (count > cap) {
      problems.push(`✗ ${relPath}：系统高亮/缩放 ${count} 处，超过白名单配额 ${cap} 处`);
    }
  }
  return problems;
}

function collectFiles() {
  const files = [];
  walkEts(SCAN_ROOT, files);
  return files.sort((a, b) => a.localeCompare(b));
}

function main() {
  const list = process.argv.includes('--list');
  if (!existsSync(SCAN_ROOT)) {
    console.error(`前置缺失：${relative(ROOT, SCAN_ROOT)} 不在`);
    process.exit(3);
  }
  const files = collectFiles();
  const problems = [];
  let ownedCount = 0;
  let exemptCount = 0;
  for (const file of files) {
    const relPath = relative(ROOT, file).replace(/\\/g, '/');
    const text = readFileSync(file, 'utf8');
    const owned = isOwned(relPath);
    if (owned) ownedCount++; else exemptCount++;
    const fileProblems = analyzeSource(text, relPath, owned);
    for (const problem of fileProblems) problems.push(problem);
    if (list && fileProblems.length > 0) {
      for (const problem of fileProblems) console.log(`  ${problem}`);
    }
  }

  if (problems.length > 0) {
    console.error(`❌ hover 策略判红 ${problems.length} 条（owned ${ownedCount} 文件 / 豁免 ${exemptCount} 文件）：`);
    for (const problem of problems.slice(0, 60)) console.error(`  ${problem}`);
    if (problems.length > 60) console.error(`  …还有 ${problems.length - 60} 条`);
    process.exit(1);
  }
  console.log(`✅ hover 策略通过：owned ${ownedCount} 文件的 wash 承载面均为 None、Button 均显式声明 hoverEffect，Highlight/Scale 仅在白名单内（豁免 ${exemptCount} 文件仅核对白名单）`);
}

// ───────────────────────────── 自检 ─────────────────────────────

function selfTest() {
  const ownedPath = 'entry/src/main/ets/desktop/DesktopSelfTest.ets';
  const whitelistedPath = 'entry/src/main/ets/desktop/DesktopPluginSettings.ets';
  const arms = [
    {
      name: '对照臂：受控 wash 行 + 显式 Auto 按钮 + 白名单 Highlight，零问题',
      path: ownedPath,
      owned: true,
      text: `
        Row({ space: 8 }) {
          Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('selftest-btn').hoverEffect(HoverEffect.Auto).onClick((): void => {})
        }.key('selftest-row')
          .backgroundColor(this.rowHoverFill('x')).hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.rowHover('x', hovered); })
      `,
      expect: 0
    },
    {
      name: '变异 ①-a：onHover 承载面丢掉 HoverEffect.None（系统高亮叠 wash）',
      path: ownedPath,
      owned: true,
      text: `
        Row({ space: 8 }) {
          Text('x')
        }.key('selftest-row')
          .backgroundColor(this.rowHoverFill('x'))
          .onHover((hovered: boolean): void => { this.rowHover('x', hovered); })
      `,
      expect: 'atLeastOne'
    },
    {
      name: '变异 ①-b：wash 承载面把 None 换成 Auto（仍是隐形默认高亮）',
      path: ownedPath,
      owned: true,
      text: `
        Row({ space: 8 }) {
          Text('x')
        }.key('selftest-row')
          .backgroundColor(this.rowHoverFill('x')).hoverEffect(HoverEffect.Auto)
          .onHover((hovered: boolean): void => { this.rowHover('x', hovered); })
      `,
      expect: 'atLeastOne'
    },
    {
      name: '变异 ②：Button 删掉 hoverEffect 声明（回到隐形默认）',
      path: ownedPath,
      owned: true,
      text: `
        Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('selftest-btn').onClick((): void => {})
      `,
      expect: 'atLeastOne'
    },
    {
      name: '变异 ③-a：非白名单文件出现 Highlight',
      path: ownedPath,
      owned: true,
      text: `
        Button('x').key('selftest-btn').hoverEffect(HoverEffect.Highlight).onClick((): void => {})
      `,
      expect: 'atLeastOne'
    },
    {
      name: '变异 ③-b：白名单文件 Highlight 超配额',
      path: whitelistedPath,
      owned: false,
      text: `
        Button('a').key('s1').hoverEffect(HoverEffect.Highlight).onClick((): void => {})
        Button('b').key('s2').hoverEffect(HoverEffect.Highlight).onClick((): void => {})
      `,
      expect: 'atLeastOne'
    },
    {
      name: '豁免文件不强制 ①②（Button 未声明只记白名单核对，不判红）',
      path: 'entry/src/main/ets/view/SomeView.ets',
      owned: false,
      text: `
        Button('x').key('v-btn').onClick((): void => {})
      `,
      expect: 0
    }
  ];

  let failed = 0;
  for (const arm of arms) {
    const problems = analyzeSource(arm.text, arm.path, arm.owned);
    const passed = arm.expect === 0 ? problems.length === 0 : problems.length > 0;
    if (passed) {
      console.log(`  ok    ${arm.name}（${problems.length} 条问题）`);
    } else {
      failed++;
      console.log(`  FAIL  ${arm.name}（期望 ${arm.expect === 0 ? '零问题' : '判红'}，实际 ${problems.length} 条：${problems.join('；')}）`);
    }
  }

  // 真实文件变异臂：在 DesktopWorkspace.ets 上做三种变异，必须各自判红。
  const workspace = join(ROOT, 'entry/src/main/ets/pages/DesktopWorkspace.ets');
  if (existsSync(workspace)) {
    const base = readFileSync(workspace, 'utf8');
    const realArms = [
      {
        name: '真实树：行容器 None 被删',
        mutate: (t) => t.replace('.hoverEffect(HoverEffect.None)\n    .onHover((hovered: boolean): void => { this.workspaceRowHover(group.id, hovered); })',
          '.onHover((hovered: boolean): void => { this.workspaceRowHover(group.id, hovered); })')
      },
      {
        name: '真实树：wash 行 None 被改成 Auto',
        mutate: (t) => t.replace('.hoverEffect(HoverEffect.None)\n    .onHover((hovered: boolean): void => { this.workspaceRowHover(group.id, hovered); })',
          '.hoverEffect(HoverEffect.Auto)\n    .onHover((hovered: boolean): void => { this.workspaceRowHover(group.id, hovered); })')
      },
      {
        name: '真实树：Button 的 Auto 声明被删',
        mutate: (t) => t.replace('.hoverEffect(HoverEffect.Auto)', '')
      }
    ];
    for (const arm of realArms) {
      const mutated = arm.mutate(base);
      if (mutated === base) {
        failed++;
        console.log(`  FAIL  ${arm.name}（变异没落地：锚点漂了，请复核本门禁）`);
        continue;
      }
      const problems = analyzeSource(mutated, 'entry/src/main/ets/pages/DesktopWorkspace.ets', true);
      if (problems.length > 0) {
        console.log(`  ok    ${arm.name}（判红 ${problems.length} 条）`);
      } else {
        failed++;
        console.log(`  FAIL  ${arm.name}（期望判红，实际零问题 ⇒ 门禁是恒真摆设）`);
      }
    }
    const baseProblems = analyzeSource(base, 'entry/src/main/ets/pages/DesktopWorkspace.ets', true);
    if (baseProblems.length !== 0) {
      failed++;
      console.log(`  FAIL  对照臂：DesktopWorkspace.ets 当前树应零问题，实际 ${baseProblems.length} 条：${baseProblems.join('；')}`);
    } else {
      console.log('  ok    对照臂：DesktopWorkspace.ets 当前树零问题');
    }
  } else {
    failed++;
    console.log('  FAIL  真实文件变异臂缺 DesktopWorkspace.ets');
  }

  if (failed > 0) {
    console.error(`❌ 自检失败 ${failed} 项`);
    process.exit(1);
  }
  console.log('自检通过：合成样例 + 真实文件变异体都按预期判定');
}

const invokedDirectly = process.argv[1] !== undefined &&
  process.argv[1].endsWith('check-hover-policy.mjs');

if (invokedDirectly) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    main();
  }
}
