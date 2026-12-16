/**
 * 死代码门禁（P2-6，E350）：搬迁留下的"壳"不许留在原地。
 *
 * ## 存在理由（这一条是好几轮手工查出来的，现在必须自动）
 *
 * 2026-09-15 的两轮重构里，同一类缺陷**反复出现**，而且**编译、界面、既有门禁全都无感**：
 *   · **E345**：`Index.ets` 里三个零调用的 `@Builder`（`hubBanner` / `coreTabContent` / `tabContent`）
 *     ——内容早就搬进 AppShell 与两束组件，只剩宿主这份壳；`@Entry` 组件永远不会渲染它们，
 *     但读代码的人会以为"这里还画着这个"；
 *   · **E346**：拆走「技能」「预设」两段后，宿主那段**唯一的读者**还活着（6 个 prop/回调 + 3 个临时态
 *     + 一个只服务于它的 `agentGroups()`）；
 *   · **E346b**：`settingsStates` 是一条**从头到尾没人读的死链**（中枢快照 → `Index.@State` →
 *     主区门面 → 假门面成员 → `SettingsPane.states`），每一层都在"忠实地转发一个没人要的字段"。
 *
 * 三次都是我手工写 Python 扫出来的。手工会漏、会随轮次漂移 ⇒ 固化成门禁。
 *
 * ## 判定规则（四条，都是"零使用"级别的硬事实）
 *
 * 1. **零使用 import**：`import { A, B } from 'x'` 里的名字在**本文件其余部分**一次都没出现；
 * 2. **零使用 `@Builder`**：与 `tools/check-builder-recursion.mjs` 同源的检测——
 *    体内/全文件都没有 `this.<名字>(` 调用点；
 * 3. **零使用成员**：组件里 `@Prop` / `@State` / `@Provide` / 回调 prop（`name: (…) => void = () => {}`）
 *    / `private` 方法，在本文件里只出现 1 次（= 只有那一行声明）；
 * 4. **门面字段零读点**（跨文件，E367）：`export interface *Facade` 的字段在**整仓**里搜不到一个
 *    `.字段`。前三条只看本文件，而门面通道的写法天生跨文件（**声明与读者在子组件、实现在宿主**）——
 *    只看一个文件既数不到读者也数不到写者。
 *
 * ## 三条刻意写下来的边界（避免误报，也避免"把门禁写成噪音"）
 *
 * · **只看"本文件其余部分"**：跨文件的成员使用不做数据流分析（那会误报）；
 * · **保守排除**：`export` 出来的东西、`build()` / `aboutToAppear` / `onPageShow` 这类**框架回调**、
 *   名字以 `_` 开头的（显式"我知道它没用到"）、以及只有声明没有实现的接口成员，都不判；
 * · **`--self-test` 是注入式的**：样例里既有真缺陷，也有各类**必须不误报**的写法
 *   （被 `as` 改名、只在字符串里出现、被 `.点前缀` 使用、跨文件同名、export 导出；
 *   门面那一条另配 4 例：真死通道 / 读者在别的文件 / 只写不读 / 声明行 `dead-exempt:`）。
 *   门禁必须先在已知坏版本上红过一次才算证明——本轮用 `git show` 取修前的 `Index.ets` 做归真验证。
 *
 * 用法：
 *   node tools/check-dead-code.mjs              # 检查（有死代码即非零退出）
 *   node tools/check-dead-code.mjs --list       # 列出被判定的声明总数
 *   node tools/check-dead-code.mjs --self-test  # 注入式自检
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const SCAN_ROOTS = ['entry/src/main/ets', 'appstate/src/main/ets'];

/** 框架会自己调的生命周期/入口名：即使"没人调"也不是死代码 */
const FRAMEWORK_NAMES = new Set([
  'constructor',
  'build', 'aboutToAppear', 'aboutToDisappear', 'onPageShow', 'onPageHide', 'onBackPress',
  'onWindowStageCreate', 'onWindowStageDestroy', 'onForeground', 'onBackground', 'onDestroy',
  'onCreate', 'onConfigurationUpdate', 'onConfigurationUpdated'
]);

/**
 * 只保留可执行标识符，注释、字符串内容、正则体就地换成空格。
 * 坐标必须与原文一致：导入范围和 dead-exempt 都按原文行号取。
 * 模板仅保留插值中的代码；插值里仍可有对象、嵌套模板、注释或带引号的正则。
 */
function maskNonCode(src) {
  const parts = [];
  let start = 0;
  let i = 0;
  function mask(from, to) {
    parts.push(src.slice(start, from), src.slice(from, to).replace(/[^\r\n]/g, ' '));
    start = to;
  }

  function regexEnd(pos) {
    let inClass = false;
    for (let j = pos + 1; j < src.length; j++) {
      const c = src[j];
      if (c === '\n' || c === '\r') break;
      if (c === '\\') { j++; continue; }
      if (c === '[') inClass = true;
      if (c === ']') inClass = false;
      if (c === '/' && !inClass) {
        while (/[a-z]/i.test(src[j + 1] ?? '')) j++;
        return j + 1;
      }
    }
    return -1;
  }

  function template() {
    let from = i++;
    while (i < src.length) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === '`') { mask(from, ++i); return; }
      if (src[i] === '$' && src[i + 1] === '{') {
        i += 2;
        mask(from, i);
        code(true);
        from = i;
      } else {
        i++;
      }
    }
    mask(from, i);
  }

  function code(inTemplate) {
    let depth = 0;
    let expressionStart = true;
    while (i < src.length) {
      const from = i;
      const c = src[i];
      const next = src[i + 1];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && next === '/') {
        const end = src.indexOf('\n', i + 2);
        i = end === -1 ? src.length : end;
        mask(from, i);
        continue;
      }
      if (c === '/' && next === '*') {
        const end = src.indexOf('*/', i + 2);
        i = end === -1 ? src.length : end + 2;
        mask(from, i);
        continue;
      }
      if (c === '"' || c === "'") {
        i++;
        while (i < src.length && src[i] !== c && src[i] !== '\n' && src[i] !== '\r') {
          if (src[i] === '\\') {
            i += src[i + 1] === '\r' && src[i + 2] === '\n' ? 3 : 2;
          } else i++;
        }
        mask(from + 1, i); // 保留 from '…' 的引号，供导入解析使用。
        if (src[i] === c) i++;
        expressionStart = false;
        continue;
      }
      if (c === '`') {
        template();
        expressionStart = false;
        continue;
      }
      // 表达式开头的 / 可引入正则；调用、变量或数值之后的 / 是除法。
      if (c === '/' && expressionStart) {
        const end = regexEnd(i);
        if (end !== -1) {
          i = end;
          mask(from, i);
          expressionStart = false;
          continue;
        }
      }
      if (/[\w$]/.test(c)) {
        while (i < src.length && /[\w$]/.test(src[i])) i++;
        expressionStart = /^(return|throw|case|typeof|void|yield|await|instanceof|in|of|delete|else|do)$/.test(src.slice(from, i));
        continue;
      }
      if (c === '{') depth++;
      if (c === '}' && inTemplate && depth === 0) { mask(i, i + 1); i++; return; }
      if (c === '}') depth--;
      if ((c === '+' || c === '-') && next === c) {
        i += 2;
        continue;
      }
      expressionStart = !').]}'.includes(c);
      i++;
    }
  }
  code(false);
  parts.push(src.slice(start));
  return parts.join('');
}

/** 一次索引标识符，避免为每个导入反复扫描全文件。$ 也是标识符的一部分。 */
function identifierCounts(text) {
  const counts = new Map();
  for (const [name] of text.matchAll(/(?<![\w$])[A-Za-z_$][\w$]*/g)) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

/** 具名导入止于本组闭括号后的 from，不依赖被掩码的模块字符串。 */
function importedNames(stripped) {
  const out = [];
  const declaration = /^[ \t]*import\s+(?:(?:type|lazy)\s+)?\{([^{}]*)\}\s*from\b/gm;
  let cursor = 0;
  let line = 1;
  for (const match of stripped.matchAll(declaration)) {
    for (; cursor < match.index; cursor++) if (stripped[cursor] === '\n') line++;
    // 排除本导入里出现的同名原名、别名，保留同一行分号之后的真实引用。
    const locals = [];
    const openBrace = match[0].indexOf('{') + 1;
    let offset = 0;
    for (const raw of match[1].split(',')) {
      const at = match[1].indexOf(raw, offset);
      offset = at + raw.length;
      const spec = raw.trim().match(/^(?:type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
      if (!spec) continue;
      const lead = raw.search(/\S/);
      const nameOffset = openBrace + at + Math.max(0, lead);
      const nameLine = line + (match[0].slice(0, nameOffset).match(/\n/g) ?? []).length;
      locals.push({ name: spec[2] ?? spec[1], line, nameLine });
    }
    const counts = identifierCounts(match[0]);
    for (const local of locals) out.push({ name: local.name, line: local.line, nameLine: local.nameLine, occurrences: counts.get(local.name) });
  }
  return out;
}

/** 组件成员声明（@Prop/@State/回调 prop/private 方法），返回 {name, line, kind} */
function declaredMembers(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m = l.match(/^\s{2}@(?:Prop|State|Provide|Consume|Link|ObjectLink)\s+(?:(?:private|public|readonly)\s+)*([A-Za-z_][A-Za-z0-9_]*)/);
    if (m !== null) {
      out.push({ name: m[1], line: i + 1, kind: 'state/prop' });
      continue;
    }
    m = l.match(/^\s{2}([A-Za-z_][A-Za-z0-9_]*)\s*:\s*\([^)]*\)\s*=>\s*void\s*=\s*\(\)\s*=>\s*\{/);
    if (m !== null) {
      out.push({ name: m[1], line: i + 1, kind: '回调 prop' });
      continue;
    }
    m = l.match(/^\s{2}private\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (m !== null) {
      out.push({ name: m[1], line: i + 1, kind: '私有方法' });
    }
  }
  return out;
}

/** `@Builder` 方法名（含单行与多行写法） */
function builderNames(stripped) {
  const out = [];
  const re = /@Builder\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let m;
  while ((m = re.exec(stripped)) !== null) {
    out.push({ name: m[1], line: stripped.slice(0, m.index).split('\n').length });
  }
  return out;
}

/**
 * `export interface XFacade { … }` 的顶层字段（两空格缩进的 `name:` / `name?:`）。
 *
 * 【为什么只盯 `*Facade`】它是本仓约定俗成的**写回通道**（子组件 → 宿主：值快照 + setter +
 * 回调闭包）。这类字段的读者**必然**长成 `this.f.<名字>` 或 `this.f.<名字>(...)`，
 * 所以"整仓搜不到一个 `.名字`"就是死通道的硬事实。数据型接口不能这么判 —— 它们
 * 常被整体传参（`{ title, kind }`）而不是逐字段读，那样判会误报。
 */
export function facadeFields(text) {
  const out = [];
  const lines = maskNonCode(text).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^export interface (\w*Facade\w*)\s*\{/);
    if (m === null) continue;
    for (let j = i + 1; j < lines.length && !/^\}/.test(lines[j]); j++) {
      const f = lines[j].match(/^ {2}([A-Za-z_][A-Za-z0-9_]*)\??\s*:/);
      if (f !== null) out.push({ iface: m[1], name: f[1], line: j + 1 });
    }
  }
  return out;
}

/**
 * 门面字段的**读点**检查（跨文件）：`.<字段>` 在整仓里出现 0 次即为死通道。
 *
 * 【为什么必须跨文件】声明的读者在**子组件**里，而实现（`field: this.x`）在宿主里 ——
 * 只看一个文件既数不到读者、也数不到写者。语料 = 本次扫描的全部文件（entry + appstate，
 * 六份 `*Facade` 都在其中）。
 *
 * 【为什么这是"零误报"级别的判据】字段名前面那个 `.` 就是"有人在读它"。搜不到任何
 * `.名字`，只能是**没有任何调用点** —— 那正是本门禁要拦的"通道有、没消费者"。
 * 反方向的漏报（同名点读出现在别的对象上）是已知且可接受的：宁可漏，不可吵。
 */
export function deadFacadeFields(sources) {
  const reads = new Set();
  for (const src of sources) {
    for (const match of maskNonCode(src.text).matchAll(/(?<!\.)\.\s*([A-Za-z_$][\w$]*)/g)) reads.add(match[1]);
  }
  const out = [];
  for (const src of sources) {
    const lines = src.text.split('\n');
    for (const f of facadeFields(src.text)) {
      if (reads.has(f.name)) continue;
      const lineText = lines[f.line - 1];
      const above = f.line >= 2 ? lines[f.line - 2] : '';
      if (lineText.includes('dead-exempt:') || above.includes('dead-exempt:')) continue;
      out.push({ file: src.path, line: f.line, name: f.name, kind: `门面字段零读点（${f.iface}）` });
    }
  }
  return out;
}

/** 分析单个文件的文本，返回违规清单 */
export function scanText(text) {
  const lines = text.split('\n');
  const stripped = maskNonCode(text);
  const strippedLines = stripped.split('\n');
  const violations = [];
  const uses = identifierCounts(stripped);

  // ① 零使用 import
  for (const imp of importedNames(stripped)) {
    if (uses.get(imp.name) === imp.occurrences) {
      // 行内豁免：名字所在行尾部写 `dead-exempt: 理由` 即不判（多行导入逐名生效）。
      // 需要它的场景：ArkUI 组件的 Attribute 类型只出现在编译器生成代码里，源码无显式引用。
      const lineText = lines[(imp.nameLine ?? imp.line) - 1] ?? '';
      if (lineText.includes('dead-exempt:')) continue;
      violations.push({ line: imp.line, name: imp.name, kind: '零使用 import' });
    }
  }

  // ② 零使用 @Builder
  for (const b of builderNames(stripped)) {
    if (FRAMEWORK_NAMES.has(b.name)) continue;
    if ((uses.get(b.name) ?? 0) <= 1) {
      violations.push({ line: b.line, name: b.name, kind: '零使用 @Builder' });
    }
  }

  // ③ 零使用成员
  // 【@Watch 回调必须从**原始文本**里取】剥注释/字符串之后 `@Watch('onSessionChanged')` 里的
  // 方法名就没了，于是被 `@Watch` 引用的方法会被误判成"零使用"（本门禁第一版就误报了 2 处）。
  const watchNames = new Set();
  for (const m of text.matchAll(/@Watch\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\)/g)) {
    if (stripped.startsWith('@Watch', m.index)) watchNames.add(m[1]);
  }
  for (const d of declaredMembers(strippedLines)) {
    if (d.name.startsWith('_') || FRAMEWORK_NAMES.has(d.name) || watchNames.has(d.name)) continue;
    // 行内豁免：声明行（或它上面那行注释）写 `dead-exempt: 理由` 即不判。
    // 为什么需要它：有些成员**只被调试轨迹读到**（例如把"快照里已配置几项"写进旁路日志），
    // 剥掉字符串后就"没人用"了——那是**真实的可观测性**，不该为门禁删掉。
    const lineText = lines[d.line - 1];
    const above = d.line >= 2 ? lines[d.line - 2] : '';
    if (lineText.includes('dead-exempt:') || above.includes('dead-exempt:')) continue;
    if ((uses.get(d.name) ?? 0) <= 1) {
      violations.push({ line: d.line, name: d.name, kind: `零使用成员（${d.kind}）` });
    }
  }

  return violations;
}

function collect(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) collect(p, out);
    else if (e.name.endsWith('.ets')) out.push(p);
  }
}

/** 注入式自检：正例必须命中，五类反例必须不误报 */
function selfTest() {
  const cases = [
    {
      what: '零使用 import（E345 的真实形态：搬迁后宿主还留着导入）',
      text: `import { HubBanner } from '../HubBanner';\nstruct A {\n  build() {\n    Text('x')\n  }\n}`,
      expect: 1
    },
    {
      what: '被 `as` 改名后仍在使用（不误报）',
      text: `import { fileIo as fs } from '@kit.CoreFileKit';\nstruct A {\n  go() {\n    fs.openSync('x');\n  }\n}`,
      expect: 0
    },
    {
      what: '只在点前缀里使用（`.borderRadius(Radius.M)` —— 不误报）',
      text: `import { Radius } from 'appstate';\nstruct A {\n  build() {\n    Column().borderRadius(Radius.M)\n  }\n}`,
      expect: 0
    },
    {
      what: '只在注释/字符串里出现（不误报：剥注释与字符串）',
      text: `import { Sp } from 'appstate';\nstruct A {\n  // Sp 曾经用在这里\n  build() {\n    Text('Sp')\n  }\n}`,
      expect: 1
    },
    {
      what: '零使用 @Builder（E345）',
      text: `struct A {\n  @Builder\n  hubBanner() {\n    Text('x')\n  }\n  build() {\n    Text('y')\n  }\n}`,
      expect: 1
    },
    {
      what: '`build()` 调 Builder（不误报：框架名与真实调用点都在）',
      text: `struct A {\n  @Builder\n  tabContent() {\n    Text('x')\n  }\n  build() {\n    this.tabContent()\n  }\n}`,
      expect: 0
    },
    {
      what: '零使用成员：@State / 回调 prop / private 方法（E346 的真实形态）',
      text: `struct A {\n  @State fbFor: string = '';\n  onPresetCopy: (from: string, name: string) => void = () => {\n  };\n  private agentGroups(): string[] {\n    return [];\n  }\n  build() {\n    Text('x')\n  }\n}`,
      expect: 3
    },
    {
      what: '成员被用（不误报）',
      text: `struct A {\n  @State fbFor: string = '';\n  build() {\n    Text(this.fbFor)\n  }\n}`,
      expect: 0
    },
    {
      what: '框架回调与 `_` 前缀不判（不误报）',
      text: `struct A {\n  aboutToAppear(): void {\n  }\n  private _unused(): void {\n  }\n  build() {\n    Text('x')\n  }\n}`,
      expect: 0
    }
  ];
  let bad = 0;
  // 固定名字和行号：只比较数量会让漏报与误报互相抵销。
  const regressions = [
    {
      what: '多段导入、行内注释、lazy、type、别名及同一行的真实使用',
      lines: [
        "import 'side-effects';",
        "import { Kept, Dead } from './first';",
        'import lazy {',
        '  Card as DesktopDraftAttachmentCard, // from "no", Ignored',
        '  DesktopDraftAttachmentRail, /* X, Y */ UnusedRail,',
        "} from './second';",
        'import type { Size as Box, UnusedType } from "./types";',
        "import { Name as OldName, OldName as UsedName } from './alias';",
        "import { SameLine } from './inline'; SameLine();",
        'const b: Box = Kept(); UsedName();',
        'DesktopDraftAttachmentRail({ count: 2 }) { DesktopDraftAttachmentCard({}) }',
        '// Dead OldName UnusedType',
        "Text('UnusedRail');"
      ],
      expect: ['2:Dead', '3:UnusedRail', '7:UnusedType', '8:OldName']
    },
    {
      what: '文档块、模板与换行不能错移声明行或吞掉后续 import',
      lines: [
        '/**',
        "import { CommentOnly } from 'x';",
        ' */',
        'const description = `',
        "import { StringOnly } from 'y';",
        '`;',
        'import { Incomplete }',
        "import { Used, Unused } from 'z';",
        'Used();',
        '  @Builder',
        '  orphan() {}'
      ],
      expect: ['8:Unused', '10:orphan']
    },
    {
      what: 'ArkWeb 回调、含撇号的注释、正则内的引号、转义斜线与除法',
      lines: [
        "import { DesktopDraftAttachmentRail, Spare } from 'ui';",
        'struct Surface {',
        "  // Don't scan this `comment as a template.",
        '  private pageWeb() {',
        '    Web().onConsole((event) => this.directorySignal(event))',
        '  }',
        '  private directorySignal(event: Object): void {}',
        '  private unused(): void {}',
        "  private ratio(): number { return 12 / this.scale() / 2; }",
        '  private scale(): number { return 3; }',
        '  build() {',
        '    const matcher = /[\'"\\/`]Spare\\/unused/g;',
        '    DesktopDraftAttachmentRail({ width: this.ratio() }) { this.pageWeb() }',
        '  }',
        '}'
      ],
      expect: ['1:Spare', '8:unused']
    },
    {
      what: '模板表达式中的对象、注释、嵌套模板与正则只保留真实使用',
      lines: [
        "import { Real, Fake, Str, Escaped, Unused } from 'ui';",
        'struct Card {',
        '  @State private tick: number = 0;',
        '  @State private orphan: number = 0;',
        '  private dead() {}',
        '  @Builder',
        '  row() {}',
        '  build() {',
        '    Text(`Fake \\${Escaped} ${Real({ text: "Str}", key: `inner ${this.tick}` })} ${/}/.test("}") /* } dead */}`)',
        '    this.row();',
        '  }',
        '}'
      ],
      expect: ['1:Fake', '1:Str', '1:Escaped', '1:Unused', '4:orphan', '5:dead']
    },
    {
      what: '声明行写 `dead-exempt:` 的零使用 import 不判，未豁免的仍命中（含多行 lazy 导入）',
      lines: [
        "import { Dead, Kept } from 'x'; // dead-exempt: 编译器生成代码引用",
        'import lazy {',
        '  FrameworkAttribute, // dead-exempt: ArkUI Attribute 类型',
        '  StillDead',
        "} from '@kit.ArkUI';",
        "import { PlainDead } from 'y';",
        'Kept();'
      ],
      expect: ['2:StillDead', '6:PlainDead']
    },
    {
      what: '仅真实 Watch 装饰器可保留成员，$ 不能截断标识符',
      lines: [
        "import { Count, Tick$ } from 'x';",
        'struct Card {',
        '  @Watch("changed") @Prop value: string = "";',
        '  private changed() {}',
        '  private unused() {}',
        "  // @Watch('unused')",
        '  build() { Text(Count$); Tick$(); }',
        '}'
      ],
      expect: ['1:Count', '5:unused']
    }
  ];
  for (const c of regressions) {
    const text = c.lines.join('\r\n');
    const masked = maskNonCode(text);
    const got = scanText(text).map(v => v.line + ':' + v.name);
    const ok = masked.length === text.length && JSON.stringify(got) === JSON.stringify(c.expect);
    if (!ok) bad++;
    console.log(`${ok ? '✅' : '❌'} ${c.what}：期望 ${c.expect}，实得 ${got}`);
  }
  const facadeCases = [
    {
      what: '跨文件的注释、模板文本和正则不是读点，嵌套插值内的属性访问才是',
      sources: [
        { path: 'a.ets', text: 'export interface AFacade {\n  onlyText: string;\n  actual: string;\n}\n' },
        { path: 'b.ets', text: '// f.onlyText\nconst r = /f.onlyText/; Text(`f.onlyText ${f.actual}`);' }
      ],
      expect: 1
    },

    {
      what: '门面字段零读点（E367 的真实形态：写回通道声明了、没人调）',
      sources: [
        { path: 'a.ets', text: 'export interface AFacade {\n  confirmingDeletePath: string;\n  setConfirmingDeletePath: (v: string) => void;\n}\n' },
        { path: 'b.ets', text: 'struct X {\n  @Prop f: AFacade;\n  build() {\n    Text(this.f.confirmingDeletePath)\n  }\n}\n' }
      ],
      expect: 1
    },
    {
      what: '门面字段在**别的文件**里被调用（不误报：读者在子组件）',
      sources: [
        { path: 'a.ets', text: 'export interface AFacade {\n  onToggle: () => void;\n}\n' },
        { path: 'b.ets', text: 'struct X {\n  @Prop f: AFacade;\n  go() {\n    this.f.onToggle();\n  }\n}\n' }
      ],
      expect: 0
    },
    {
      what: '门面字段只被宿主写入、没有任何读者（仍算死通道）',
      sources: [
        { path: 'a.ets', text: 'export interface AFacade {\n  panelId: string;\n}\n' },
        { path: 'b.ets', text: 'const facade: AFacade = {\n  panelId: this.nav.selectedRightPanel\n};\n' }
      ],
      expect: 1
    },
    {
      what: '声明行写 `dead-exempt:` ⇒ 有意保留（不误报）',
      sources: [
        { path: 'a.ets', text: 'export interface AFacade {\n  reserved: string; // dead-exempt: 预留给下一轮的远端面板\n}\n' },
        { path: 'b.ets', text: 'struct X {\n  build() {\n    Text(\'x\')\n  }\n}\n' }
      ],
      expect: 0
    }
  ];
  for (const c of facadeCases) {
    const got = deadFacadeFields(c.sources).length;
    const ok = got === c.expect;
    if (!ok) bad++;
    console.log(`${ok ? '✅' : '❌'} ${c.what}：期望 ${c.expect}，实得 ${got}`);
  }

  for (const c of cases) {
    const got = scanText(c.text).length;
    const ok = got === c.expect;
    if (!ok) bad++;
    console.log(`${ok ? '✅' : '❌'} ${c.what}：期望 ${c.expect}，实得 ${got}`);
  }
  console.log('');
  if (bad > 0) {
    console.log(`❌ 自检失败 ${bad} 项：检测器本身不可信。`);
    process.exit(1);
  }
  console.log('✅ 自检通过：会命中真实缺陷，且各类「看着像使用」的写法都不误报。');
}

function main(argv) {
  if (argv.includes('--self-test')) {
    console.log('# 死代码门禁自检（注入式）\n');
    selfTest();
    process.exit(0);
  }

  const files = [];
  for (const r of SCAN_ROOTS) {
    const abs = join(ROOT, r);
    try {
      statSync(abs);
    } catch {
      continue;
    }
    collect(abs, files);
  }

  const violations = [];
  let checked = 0;
  let facadeChecked = 0;
  const sources = [];
  for (const f of files) {
    const rel = relative(ROOT, f).replace(/\\/g, '/');
    const text = readFileSync(f, 'utf8');
    const code = maskNonCode(text);
    checked += importedNames(code).length + declaredMembers(code.split('\n')).length;
    facadeChecked += facadeFields(text).length;
    sources.push({ path: rel, text: text });
    for (const v of scanText(text)) violations.push({ file: rel, ...v });
  }
  // ④ 门面字段零读点（跨文件）：读者在子组件、写在宿主 —— 必须整仓一起数
  for (const v of deadFacadeFields(sources)) violations.push(v);

  console.log('# 死代码门禁：搬迁留下的壳不许留在原地\n');
  console.log(`扫描文件 ${files.length} 个 · 判定声明 ${checked} 处 · 门面字段 ${facadeChecked} 个`);
  if (argv.includes('--list')) {
    console.log('（--list 只打印统计；逐条清单见违规列表）');
  }

  if (violations.length === 0) {
    console.log('✅ 无死代码：没有零使用的 import / @Builder / 组件成员，也没有零读点的门面字段。');
    process.exit(0);
  }

  console.log(`❌ 检出 ${violations.length} 处零使用声明（E345 / E346 / E346b / E367 都是这一类）：\n`);
  for (const v of violations) {
    console.log(`  ${v.file}:${v.line}  ${v.kind}：${v.name}`);
  }
  console.log('\n处置：搬迁完成时**必须**删掉宿主那份壳（连同它的导入）。');
  console.log('      确认"被搬走的东西仍有人挂载"之后再删；本门禁只看本文件内的使用。');
  process.exit(1);
}

// 入口判定：`import.meta.main` 较新 Node 才有；老版本回退到脚本路径比对
const isMain = (import.meta.main === true)
  || (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]));
if (isMain) main(process.argv.slice(2));
