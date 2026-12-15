/**
 * 设计令牌门禁（P1，计划 §6）：不让"新的裸魔数"继续进来。
 *
 * 存在理由：
 *   计划 §6 要求「优先使用设计 token」，并点名四类不该再散落的写法：
 *   `.fontSize(...)` / `.borderWidth(...)` / `.backgroundColor(...)` / `.borderRadius(...)` 的**字面量**。
 *   但这条要求如果不落成门禁，就只是一个愿望——加一个新的 `.fontSize(15)` 不会让任何东西失败，
 *   它的代价（"到底还有几档字号？"永远说不清）要很久以后才显现。
 *
 * 【为什么用"棘轮"而不是"一刀切禁止"】本仓当前仍有存量裸值（图标尺寸、少量圆角、颜色字面量），
 * 其中**图标尺寸的收敛会改变视觉，必须真机验收**（见 docs/parity-matrix.md 的缺口登记）。
 * 一刀切会立刻几百处红，而那正是本项目明确警惕的失败模式：**永远红的门禁等于没有门禁**。
 * 因此基线记录"每个文件当前有几处"，门禁只保证**这个数字不再变大**；
 * 修掉存量后可用 `--update-baseline` 把基线调低（棘轮只往一个方向转）。
 *
 * 豁免：行尾写 `// token-exempt: 理由` 即不计入（例如系统符号的几何尺寸），
 *       但**必须写理由**——豁免本身也是一种设计决定，不该匿名。
 *
 * 退出码：0 通过；1 出现新的裸值；3 环境受阻（基线缺失）。
 *
 * 用法：
 *   node tools/check-design-tokens.mjs                 # 检查（棘轮）
 *   node tools/check-design-tokens.mjs --list          # 列出每处裸值
 *   node tools/check-design-tokens.mjs --update-baseline  # 存量下降后下调基线
 *   node tools/check-design-tokens.mjs --self-test     # 注入式自检：证明判定会失败
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = process.cwd();
const BASELINE = join(ROOT, 'tools', 'design-token-baseline.json');
const SCAN_DIRS = ['entry/src/main/ets', 'appstate/src/main/ets'];

/**
 * 暗档读数锚点（20261214 真机 uitest dumpLayout 取证，MatePad 2in1 7ZU0226403000317）。
 *
 * 每条钉死 亮/暗两档终值；值来自资源真源 `entry/src/main/resources/{base,dark}/element/**`，
 * WebUI 出处给 file:line。锚点只做"取值不许漂移"，不约束 ets 承载面。
 * 证据：`dist/acceptance/20261214-pixel-capture/*.json`（只读引用）。
 */
const ANCHORS = [
  {
    key: 'window-base', name: 'start_window_background',
    base: '#FFFFFF', dark: '#151517',
    evidence: '48-dark-card-hover.json 窗口底 Column / 49-dark-conv.json 内容区与右坞 #FF151517',
    webui: 'design-platform.css:177 `--dsw-alias-bg-base`（亮 neutral-bluish-00）/ :332（暗 neutral-bluish-950 rgb(21,21,23)）'
  },
  {
    key: 'sidebar-base', name: 'workspace_sidebar',
    base: '#F9FAFB', dark: '#1B1B1C',
    evidence: '48-dark-card-hover.json 侧栏底 Stack、顶栏 Row #FF1B1B1C',
    webui: 'design-platform.css:323 `--dsw-specific-sidebar-fill`（亮 neutral-bluish-50 rgb(249,250,251)）/ :477（暗 neutral-bluish-900 rgb(27,27,28)）'
  },
  {
    key: 'hover-wash', name: 'desktop_surface_hover',
    base: '#0F263148', dark: '#14FFFFFF',
    evidence: '52-dark-nav-hover.json 设置导航 hover `desktopSettingsSection-settings.models` #14FFFFFF；46-dark-plugins.json 插件配置行同值；亮档 43-general.json 行 hover #0F263148',
    webui: 'design-platform.css:245 `--dsw-alias-interactive-bg-hover`（亮 rgba(38,49,72,0.06)）/ :400（暗 rgba(255,255,255,0.08)）'
  },
  {
    key: 'nav-selected', name: 'desktop_settings_nav_selected',
    base: '#EBEEF2', dark: '#43454A',
    evidence: '51-dark-general.json 选中 `desktopSettingsSection-settings.general` #FF43454A；42-settings.json 亮档 #FFEBEEF2',
    webui: 'design-platform.css:325 `--dsw-specific-sidebar-nav-item-active`（亮 neutral-bluish-100 rgb(235,238,242)）/ :479（暗 neutral-bluish-750 rgb(67,69,74)）；SettingsRoot.module.css:199 消费'
  },
  {
    key: 'danger-hover', name: 'desktop_surface_hover_danger',
    base: '#0DEC1313', dark: '#26F25A5A',
    evidence: '危险行 hover 本轮未取到运行时读数（菜单项在独立层，dumpLayout 不返回）；值取自 WebUI CSS 真源，待下一轮菜单弹出时复测',
    webui: 'design-platform.css:243 `--dsw-alias-interactive-bg-hover-danger`（亮 rgba(236,19,19,0.05)）/ :398（暗 rgba(242,90,90,0.15)）'
  },
  {
    key: 'submit-fill', name: 'composer_selector_fill',
    base: '#F5F6F7', dark: '#353638',
    evidence: '49-dark-conv.json 发送钮 `desktopComposerSubmit` #FF353638；36-native.json 亮档 #FFF5F6F7',
    webui: 'InputBar.module.css:342 `.add` 取 `--dsw-specific-selector`；design-platform.css:322（亮 neutral-bluish-60 rgb(245,246,247)）/ :476（暗 neutral-bluish-800 rgb(53,54,56)）'
  },
  {
    key: 'selected-row', name: 'workspace_selection',
    base: '#ECEEF0', dark: '#2D2D2E',
    evidence: '45/46/48-dark-*.json 侧栏选中行 `desktopSidebarPluginLauncher` #FF2D2D2E；50-dark-settings.json 头像底座 `desktopAccountSettingsAvatar` #FF2D2D2E；48 插件卡 hover 面同值；05-settings.json 亮档 #FFECEEF0',
    webui: '原生选中行/头像底座复用的最近一档选中面；WebUI 活动行取 hover wash（SidebarRoot.module.css:692-695 `.row[aria-current]`），无独立选中实色变量'
  },
  {
    key: 'pressed', name: 'desktop_surface_active',
    base: '#1A263148', dark: '#24FFFFFF',
    evidence: '按压叠加档，本轮未取到单独运行时读数；值取自 WebUI CSS 真源',
    webui: 'design-platform.css:241 `--dsw-alias-interactive-bg-active`（亮 rgba(38,49,72,0.10)）/ :396（暗 rgba(255,255,255,0.14)）'
  }
];

/** 四类裸值：属性名 + 值必须是**字面量数字/颜色**（token 是标识符，不会命中） */
const PATTERNS = [
  { id: 'fontSize', re: /\.fontSize\(\s*\d+(?:\.\d+)?\s*\)/ },
  { id: 'lineHeight', re: /\.lineHeight\(\s*\d+(?:\.\d+)?\s*\)/ },
  { id: 'borderRadius', re: /\.borderRadius\(\s*\d+(?:\.\d+)?\s*\)/ },
  { id: 'borderWidth', re: /\.borderWidth\(\s*\d+(?:\.\d+)?\s*\)/ },
  // 【覆盖面的教训】首版只匹配 `'#hex'` 与 `Color.X`，于是 **`'rgba(0,0,0,0.35)'` 这类函数式颜色被漏掉**——
  // 实测手写浮层里就有一个硬编码遮罩。门禁"通过"不等于"覆盖到了"，所以这里把 rgb/rgba/hsl 一并纳入，
  // 并加了对应的自检样例。颜色**资源**（`$r('sys.color.*')`）不是字面量，仍然不命中。
  // 【2026-12-09 二次补洞】`[^)]*` 让字面量可以出现在调用的**任意位置**——三元
  // `.backgroundColor(this.dark ? '#FFFFFF' : '#1c2430')` 首版漏检（字面量不在 `(` 紧后），
  // 启动进度条因此带着 5 处硬编码 hex 长期"门禁绿"。属性表补入 `color`（Progress 组件）。
  // `Color.X` 前加负向后顾 `(?<![\w.])`：`HarmonyColor.TEXT_PRIMARY` 的**子串** `Color.XXX`
  // 不是枚举引用，不得命中（自检暴露过）。
  { id: 'colorLiteral', re: /\.(?:backgroundColor|fontColor|borderColor|color)\([^)]*(?:'#[0-9a-fA-F]{3,8}'|'rgba?\([^']*\)'|'hsla?\([^']*\)'|(?<![\w.])Color\.(?!Transparent)[A-Z]\w*)/ }
];

const EXEMPT = /\/\/\s*token-exempt:\s*\S+/;

/** 递归收集 .ets */
function collect(dir) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...collect(p));
    else if (e.name.endsWith('.ets')) out.push(p);
  }
  return out;
}

/**
 * 统计裸值（纯函数，供自检注入样例）。
 * 注释行整行跳过；行尾 `// token-exempt: 理由` 跳过。
 */
export function scanText(text, fileForReport) {
  const found = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const s = line.trimStart();
    if (s.startsWith('//') || s.startsWith('*') || s.startsWith('/*')) continue;
    if (EXEMPT.test(line)) continue;
    for (const p of PATTERNS) {
      if (p.re.test(line)) found.push({ file: fileForReport, line: i + 1, kind: p.id, text: line.trim() });
    }
  }
  return found;
}

/** 扫描整个仓库，返回 文件 → 处数 */
export function scanRepo() {
  const perFile = {};
  const details = [];
  for (const d of SCAN_DIRS) {
    for (const f of collect(join(ROOT, d))) {
      const rel = relative(ROOT, f).replace(/\\/g, '/');
      const hits = scanText(readFileSync(f, 'utf8'), rel);
      if (hits.length) {
        perFile[rel] = hits.length;
        details.push(...hits);
      }
    }
  }
  return { perFile, details };
}

/** 归一化颜色值：去空白、小写；6 位 / 8 位 ARGB 逐位比对。 */
function normHex(value) {
  return String(value).trim().toLowerCase();
}

/** 读某一档 `element/*.json`，归并 name→value 映射；解析失败记问题并返回空映射。 */
function loadSchemeMap(root, scheme, problems) {
  const dir = join(root, 'entry/src/main/resources', scheme, 'element');
  const map = {};
  if (!existsSync(dir)) {
    problems.push(`✗ 锚点目录缺失：${relative(root, dir)}`);
    return map;
  }
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const abs = join(dir, file);
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(abs, 'utf8'));
    } catch (err) {
      problems.push(`✗ 锚点资源 ${scheme}/${file}：不是合法 JSON（${err.message}）`);
      continue;
    }
    for (const entry of Array.isArray(parsed.color) ? parsed.color : []) {
      if (entry && typeof entry.name === 'string' && typeof entry.value === 'string') {
        map[entry.name] = entry.value;
      }
    }
  }
  return map;
}

/** 锚点判定：每条锚点亮/暗两档都必须存在且取值逐位相等。返回问题串数组。 */
export function judgeAnchors(root) {
  const problems = [];
  const baseMap = loadSchemeMap(root, 'base', problems);
  const darkMap = loadSchemeMap(root, 'dark', problems);
  for (const anchor of ANCHORS) {
    for (const [scheme, map, field] of [['base', baseMap, 'base'], ['dark', darkMap, 'dark']]) {
      if (!(anchor.name in map)) {
        problems.push(`✗ 锚点 ${anchor.key}：${scheme} 档缺令牌 \`${anchor.name}\``
          + `（${anchor.webui}）`);
        continue;
      }
      if (normHex(map[anchor.name]) !== normHex(anchor[field])) {
        problems.push(`✗ 锚点 ${anchor.key}：\`${anchor.name}\` ${scheme} 档取值 ${map[anchor.name]}`
          + `，期望 ${anchor[field]}（${anchor.webui}）`);
      }
    }
  }
  return problems;
}

function selfTest() {
  const cases = [
    { why: '裸字号必须命中', text: 'Text(x).fontSize(15)', want: 1 },
    { why: 'token 写法不得命中', text: 'Text(x).fontSize(Fs.BODY)', want: 0 },
    { why: '裸圆角必须命中', text: '.borderRadius(6)', want: 1 },
    { why: '裸描边必须命中', text: '.borderWidth(1)', want: 1 },
    { why: '颜色字面量必须命中', text: "Text(x).fontColor('#ff0000')", want: 1 },
    { why: 'Color.Red 必须命中', text: '.fontColor(Color.Red)', want: 1 },
    { why: 'rgba() 字面量必须命中（首版漏检过）', text: ".backgroundColor('rgba(0,0,0,0.35)')", want: 1 },
    { why: 'rgb()/hsl() 同理', text: ".backgroundColor('hsl(0,0%,0%)')", want: 1 },
    { why: '三元里的颜色字面量必须命中（2026-12-09 二次补洞：启动条漏检过）', text: ".backgroundColor(this.dark ? '#FFFFFF' : '#1c2430')", want: 1 },
    { why: 'Progress 的 .color() 字面量必须命中', text: ".color(this.dark ? '#2A2A2E' : '#e4e7ec')", want: 1 },
    { why: '颜色调用里的 token 引用不得命中', text: '.color(HarmonyColor.TEXT_PRIMARY)', want: 0 },
    { why: '语义资源不得命中', text: ".fontColor($r('sys.color.alert'))", want: 0 },
    { why: '整行注释不得命中', text: '// Text(x).fontSize(15)', want: 0 },
    { why: '块注释行不得命中', text: ' * Text(x).fontSize(15)', want: 0 },
    { why: '写了理由的豁免不得命中', text: 'Text(x).fontSize(15) // token-exempt: 系统符号几何尺寸', want: 0 },
    { why: '豁免没写理由（只有 token-exempt:）不得豁免', text: 'Text(x).fontSize(15) // token-exempt:', want: 1 }
  ];
  let failed = 0;
  for (const c of cases) {
    const got = scanText(c.text, '<self-test>').length;
    const ok = got === c.want;
    if (!ok) failed++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  期望 ${c.want} 实际 ${got}  ${c.why}`);
  }

  failed += anchorSelfTest();

  console.log(failed === 0
    ? `\n✅ 判定器自检通过（${cases.length} 个裸值样例 + 锚点变异体）。`
    : `\n❌ 判定器自检失败 ${failed} 项——门禁不可信。`);
  process.exit(failed === 0 ? 0 : 1);
}

/** 锚点自检：每条锚点两个变异体（改值必红、删项必红）+ 干净暂存阴性对照。 */
function anchorSelfTest() {
  let failed = 0;
  const results = [];

  const stage = () => {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-design-anchors-'));
    for (const scheme of ['base', 'dark']) {
      const src = join(ROOT, 'entry/src/main/resources', scheme, 'element');
      const dst = join(dir, 'entry/src/main/resources', scheme, 'element');
      mkdirSync(dst, { recursive: true });
      if (!existsSync(src)) continue;
      for (const f of readdirSync(src).filter((x) => x.endsWith('.json'))) {
        copyFileSync(join(src, f), join(dst, f));
      }
    }
    return dir;
  };

  for (const anchor of ANCHORS) {
    for (const variant of ['value', 'missing']) {
      const dir = stage();
      try {
        const darkDir = join(dir, 'entry/src/main/resources/dark/element');
        let targetFile = null;
        for (const f of readdirSync(darkDir).filter((x) => x.endsWith('.json'))) {
          if (readFileSync(join(darkDir, f), 'utf8').includes(`"name": "${anchor.name}"`)) {
            targetFile = f;
            break;
          }
        }
        if (!targetFile) {
          results.push([false, `${anchor.key}/${variant}：dark 资源里找不到锚点项`]);
          failed += 1;
          continue;
        }
        const abs = join(darkDir, targetFile);
        let text = readFileSync(abs, 'utf8');
        let next;
        if (variant === 'value') {
          next = text.replace(
            new RegExp(`("name":\\s*"${anchor.name}",\\s*"value":\\s*)"#[0-9A-Fa-f]+"`),
            '$1"#00000000"');
        } else {
          next = text.replace(
            new RegExp(`\\s*\\{\\s*"name":\\s*"${anchor.name}",\\s*"value":\\s*"[^"]+"\\s*,?\\}`), '');
        }
        if (next === text) {
          results.push([false, `${anchor.key}/${variant}：变异锚点未命中（门禁没牙）`]);
          failed += 1;
          continue;
        }
        writeFileSync(abs, next, 'utf8');
        const red = judgeAnchors(dir).length > 0;
        results.push([red, `${anchor.key}/${variant}：${variant === 'value' ? '改值' : '删项'} must be red`]);
        if (!red) failed += 1;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }

  const cleanDir = stage();
  try {
    if (judgeAnchors(cleanDir).length !== 0) {
      results.push([false, '阴性对照：干净暂存不应报锚点问题']);
      failed += 1;
    } else {
      results.push([true, '阴性对照：干净暂存判绿']);
    }
  } finally {
    rmSync(cleanDir, { recursive: true, force: true });
  }

  for (const [ok, label] of results) {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  锚点 ${label}`);
  }
  return failed;
}

const argv = process.argv.slice(2);
if (argv.includes('--self-test')) {
  console.log('# 设计令牌门禁 · 判定器自检\n');
  selfTest();
}

const { perFile, details } = scanRepo();
const total = details.length;

if (argv.includes('--update-baseline')) {
  mkdirSync(join(ROOT, 'tools'), { recursive: true });
  const body = {
    note: '设计令牌棘轮基线：每个文件的裸值处数上限。只允许下降（改完存量后跑 --update-baseline 下调）。',
    generatedAt: new Date().toISOString().slice(0, 10),
    total,
    files: Object.fromEntries(Object.entries(perFile).sort(([a], [b]) => a.localeCompare(b)))
  };
  writeFileSync(BASELINE, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  console.log(`基线已写入 tools/design-token-baseline.json：${Object.keys(perFile).length} 个文件 / ${total} 处`);
  process.exit(0);
}

if (!existsSync(BASELINE)) {
  console.error('环境受阻：缺少基线 tools/design-token-baseline.json。');
  console.error('  首次建立：node tools/check-design-tokens.mjs --update-baseline');
  console.error('  ⚠️ 退出码 3 = 没跑成，不是通过。');
  process.exit(3);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));

console.log('# 设计令牌门禁（棘轮：裸值只许变少）\n');
console.log(`扫描 ${SCAN_DIRS.join(' + ')}`);
console.log(`当前 ${total} 处裸值 / ${Object.keys(perFile).length} 个文件；基线 ${baseline.total} 处 / ${Object.keys(baseline.files).length} 个文件`);

if (argv.includes('--list')) {
  console.log('');
  for (const d of details) console.log(`  ${d.file}:${d.line}  [${d.kind}]  ${d.text.slice(0, 90)}`);
}

const bareProblems = [];
for (const [f, n] of Object.entries(perFile)) {
  const base = baseline.files[f];
  if (base === undefined) bareProblems.push(`  ✗ ${f}：新增文件带 ${n} 处裸值（基线里没有它）`);
  else if (n > base) bareProblems.push(`  ✗ ${f}：裸值 ${base} → ${n}（变多了）`);
}

const anchorProblems = judgeAnchors(ROOT).map((p) => `  ${p}`);
const problems = [...bareProblems, ...anchorProblems];
const improved = Object.entries(perFile)
  .filter(([f, n]) => baseline.files[f] !== undefined && n < baseline.files[f])
  .map(([f, n]) => `${f} ${baseline.files[f]}→${n}`);
for (const f of Object.keys(baseline.files)) {
  if (perFile[f] === undefined) improved.push(`${f} ${baseline.files[f]}→0（已清零）`);
}

if (problems.length === 0) {
  console.log('\n✅ 通过：没有新增裸值，暗档锚点取值全部对齐。');
  console.log(`      锚点 ${ANCHORS.length} 条已钉入亮/暗两档（见 ANCHORS 表）。`);
  if (improved.length) {
    console.log(`\n📉 存量下降（可跑 --update-baseline 把棘轮调紧）：`);
    for (const i of improved) console.log(`  ${i}`);
  }
  console.log(`\n提示：本门禁只管"不再变多"；要把某处裸值换成语义 token，见 appstate/ui/Tokens.ets。`);
  console.log(`      图标尺寸等**会改变视觉**的收敛需真机验收，见 docs/parity-matrix.md 缺口登记。`);
  process.exit(0);
}

if (bareProblems.length) {
  console.log(`\n❌ 检测到 ${bareProblems.length} 处新增裸值：\n`);
  for (const p of bareProblems) console.log(p);
}
if (anchorProblems.length) {
  console.log(`\n❌ 锚点漂移 ${anchorProblems.length} 条（取值/缺项未对齐暗档读数）：\n`);
  for (const p of anchorProblems) console.log(p);
}
console.log('\n处置：换成 appstate/ui/Tokens.ets 里的 token（Fs / Sp / Radius / Border / SemanticColor…）。');
console.log('      确实不该 token 化的（如系统符号几何尺寸），行尾写 `// token-exempt: 理由`。');
process.exit(1);
