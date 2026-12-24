// 第 18 轮任务 1 门禁（第 20 轮任务 K 扩面）：resourceManager.getStringSync(...) 不得接收 Resource/ResourceStr 对象。
// 只读取源码，不修改任何文件；--self-test 用内联样例 + 真实文件变异确认判红。
// R20-K：扫描范围由 entry 扩到 entry + phone + tablet；原 entry 断言与真实变异保持不放宽，
// 并新增 phone/tablet 旧写法（hostNoteText / Index.hostText）的真实变异臂。
//
// 背景（R18-1 启动闪退）：`getStringSync(resource: Resource)` 重载（API 20 起废弃）会按
// Resource 对象里编进的 bundleName/moduleName 去找目标 HAP 的资源管理器。QA 身份构建复用
// 未改动文件的编译缓存时，`$r(...)` 里仍是旧包名 com.dshm.dshclient，而安装包是
// com.dshm.dshmstartupqa → `GetHapResourceManager moduleContext == nullptr` → 同步抛 9001002，
// 在 build 阶段（DesktopModelPicker triggerAccessibilityText）直接带走进程。
// phone/tablet 的 hostNoteText / hostText 带 try/catch 不会崩溃，但同场景会静默返回空串。
// 数值 id 重载 `getStringSync(resId: number)` 走当前 Context 的 ResourceManager，不受影响。
//
// 覆盖：
//   1) entry/phone/tablet 的 src/main/ets 下所有 `getStringSync(<首参>)`：
//      - 允许：数字字面量、`<expr>.id`、明确的数值 id 标识符（id / resId / resourceId / stringId）；
//      - 判红：`$r(...)` 字面量（含带参）、Resource/ResourceStr 变量、字段、方法返回值、
//        三元/调用等任何其它表达式（含多行实参）。
//   2) 注释与字符串字面量里提到的旧写法不算违规。
//   3) --self-test：判红旧模型选择器 `getStringSync(label)` 实现与各类变量直传/直接 $r 模式，
//      并确认安全写法与真实仓库当前为 0 违规；真实变异覆盖 entry 3 个 + phone/tablet 3 个。

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHELLS = [
  { name: 'entry', dir: join(ROOT, 'entry/src/main/ets'), prefix: '' },
  { name: 'phone', dir: join(ROOT, 'phone/src/main/ets'), prefix: 'phone/src/main/ets/' },
  { name: 'tablet', dir: join(ROOT, 'tablet/src/main/ets'), prefix: 'tablet/src/main/ets/' },
];
const MODEL_PICKER = 'desktop/DesktopModelPicker.ets';
const DIR_OPEN = 'desktop/DesktopDirectoryOpenButton.ets';
const FILES_PANE = 'desktop/DesktopFilesPane.ets';
const PHONE_ENTRY = 'phone/src/main/ets/entryability/EntryAbility.ets';
const TABLET_ENTRY = 'tablet/src/main/ets/entryability/EntryAbility.ets';
const TABLET_INDEX = 'tablet/src/main/ets/pages/Index.ets';

const IDENT_ALLOW = /^(?:id|resId|resourceId|stringId|stringResId|resID)$/;

function walk(dir, out) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith('.ets')) out.push(p);
  }
  return out;
}

/** 把注释与字符串/模板字面量内容替换为空格（保留换行与长度，行号不漂）。 */
function stripNonCode(text) {
  const out = text.split('');
  const n = text.length;
  const blank = (from, to) => {
    for (let k = from; k < to && k < n; k++) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  };
  let i = 0;
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '/' && d === '/') {
      let j = i + 2;
      while (j < n && text[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && d === '*') {
      let j = i + 2;
      while (j < n && !(text[j] === '*' && text[j + 1] === '/')) j++;
      blank(i, Math.min(n, j + 2));
      i = j + 2;
      continue;
    }
    if (c === '/' && d !== '/' && d !== '*') {
      // 正则字面量：仅当前一个有效字符是运算符/分隔符等位置时进入，内部引号不算字符串。
      let k = i - 1;
      while (k >= 0 && /\s/.test(text[k])) k--;
      const prev = k >= 0 ? text[k] : '';
      const prevWord = k >= 0 ? text.slice(Math.max(0, k - 9), k + 1) : '';
      if (prev === '' || '(:,=:[!&|?{};+-*%<>~^'.includes(prev) || /(?:return|case|typeof|in|of)$/.test(prevWord)) {
        let j = i + 1;
        let inClass = false;
        while (j < n && text[j] !== '\n') {
          if (text[j] === '\\') { j += 2; continue; }
          if (text[j] === '[') inClass = true;
          else if (text[j] === ']') inClass = false;
          else if (text[j] === '/' && !inClass) break;
          j++;
        }
        if (j < n && text[j] === '/') {
          blank(i + 1, j);
          i = j + 1;
          continue;
        }
      }
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      let j = i + 1;
      while (j < n) {
        if (text[j] === '\\') { j += 2; continue; }
        if (quote === '`' && text[j] === '$' && text[j + 1] === '{') {
          // 模板插值 ${...}：配平花括号并跳过其中的嵌套字符串。
          let depth = 1;
          j += 2;
          let inner = null;
          while (j < n && depth > 0) {
            const ch = text[j];
            if (inner !== null) {
              if (ch === '\\') { j += 2; continue; }
              if (ch === inner) inner = null;
              j++;
              continue;
            }
            if (ch === "'" || ch === '"' || ch === '`') inner = ch;
            else if (ch === '{') depth++;
            else if (ch === '}') depth--;
            j++;
          }
          continue;
        }
        if (text[j] === quote) break;
        j++;
      }
      blank(i + 1, Math.min(n, j));
      i = j + 1;
      continue;
    }
    i++;
  }
  return out.join('');
}

function lineOf(text, idx) {
  let line = 1;
  for (let i = 0; i < idx; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** 从 '(' 起取第一个顶层实参（已去注释/字符串，括号可配平）。 */
function firstArg(code, openIdx) {
  let depth = 0;
  let i = openIdx + 1;
  const start = i;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) break;
      depth--;
    } else if (c === ',' && depth === 0) break;
  }
  return { arg: code.slice(start, i).trim().replace(/\s+/g, ' '), end: i };
}

function classify(arg) {
  if (arg === '') return { ok: false, reason: '空实参' };
  if (/^\d+$/.test(arg) || /^0[xX][0-9a-fA-F]+$/.test(arg)) return { ok: true };
  if (/\.id$/.test(arg)) return { ok: true };
  // ApplicationInfo.labelId is the numeric id of the application label.
  if (arg === 'this.context.applicationInfo.labelId') return { ok: true };
  if (IDENT_ALLOW.test(arg)) return { ok: true };
  if (/^\$r\s*\(/.test(arg)) return { ok: false, reason: '直接传 $r(...) 的 Resource 字面量（应取 .id）' };
  if (/^['"]/.test(arg)) return { ok: true };
  return { ok: false, reason: 'Resource/ResourceStr 变量或表达式直传（应取 .id）' };
}

/** 扫描一段源码，返回违规列表（含行号与首参片段）。 */
function scanText(rel, text) {
  const norm = text.replace(/\r\n/g, '\n');
  const code = stripNonCode(norm);
  const problems = [];
  const re = /getStringSync\s*\(/g;
  let m;
  while ((m = re.exec(code))) {
    const open = code.indexOf('(', m.index);
    const { arg } = firstArg(code, open);
    const verdict = classify(arg);
    if (!verdict.ok) {
      problems.push(`${rel}:${lineOf(norm, m.index)} getStringSync(${arg}) — ${verdict.reason}`);
    }
  }
  return problems;
}

function loadAll() {
  const out = {};
  for (const shell of SHELLS) {
    for (const p of walk(shell.dir, [])) {
      const rel = relative(shell.dir, p).split(sep).join('/');
      out[shell.prefix + rel] = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    }
  }
  return out;
}

function shellCounts(sources) {
  const counts = Object.fromEntries(SHELLS.map((s) => [s.name, { files: 0, calls: 0 }]));
  for (const [rel, text] of Object.entries(sources)) {
    const shell = SHELLS.find((s) => (s.prefix ? rel.startsWith(s.prefix) : !rel.startsWith('phone/') && !rel.startsWith('tablet/')));
    const slot = counts[shell.name];
    slot.files++;
    slot.calls += (stripNonCode(text).match(/getStringSync\s*\(/g) || []).length;
  }
  return counts;
}

export function judge(sources) {
  const problems = [];
  for (const [rel, text] of Object.entries(sources)) {
    problems.push(...scanText(rel, text));
  }
  return problems;
}

function selfTest(sources) {
  const failures = [];
  const cases = [
    {
      name: '旧模型选择器 triggerAccessibilityText 直传 label',
      code: "private triggerAccessibilityText(): string {\n  const label = this.modelCaption();\n  return typeof label === 'string' ? label :\n    this.getUIContext().getHostContext()?.resourceManager.getStringSync(label) ?? '';\n}",
      expect: 1,
    },
    {
      name: 'ResourceStr 字段变量直传（copy.explanation）',
      code: 'const a = resources.getStringSync(copy.explanation);',
      expect: 1,
    },
    {
      name: 'ResourceStr 形参变量直传（value）',
      code: 'if (typeof value === \'string\') { return value; }\nreturn ctx.resourceManager.getStringSync(value);',
      expect: 1,
    },
    {
      name: '旧手机/平板 hostNoteText/hostText 直传 value（跨壳）',
      code: 'private hostNoteText(value: ResourceStr): string {\n  if (typeof value === \'string\') { return value; }\n  try {\n    return this.context.resourceManager.getStringSync(value);\n  } catch (e) { return \'\'; }\n}',
      expect: 1,
    },
    {
      name: '方法返回值直传（this.status()）',
      code: 'const s = rm.getStringSync(this.status()) || \'\';',
      expect: 1,
    },
    {
      name: '三元表达式直传（带参）',
      code: 'rm.getStringSync(this.running === 1 ? $r(\'app.string.a\') : $r(\'app.string.b\'), this.running);',
      expect: 1,
    },
    {
      name: '直接 $r 字面量（无参）',
      code: 'const a = rm.getStringSync($r(\'app.string.app_name\')) ?? \'\';',
      expect: 1,
    },
    {
      name: '直接 $r 字面量（带参）',
      code: 'parts.push(res?.getStringSync($r(\'app.string.done\'), counts.done));',
      expect: 1,
    },
    {
      name: '多行实参变量直传',
      code: 'const x = rm.getStringSync(\n  label);',
      expect: 1,
    },
    {
      name: '跨行链式 .getStringSync(变量)',
      code: 'const x = this.getUIContext().getHostContext()?.resourceManager\n  .getStringSync(label, String(n));',
      expect: 1,
    },
    {
      name: '安全：SDK ApplicationInfo.labelId 为 number',
      code: 'rm.getStringSync(this.context.applicationInfo.labelId);',
      expect: 0,
    },
    {
      name: 'ApplicationInfo.labelResource 仍需取 id',
      code: 'rm.getStringSync(this.context.applicationInfo.labelResource);',
      expect: 1,
    },
    {
      name: '安全：.id 属性',
      code: 'rm.getStringSync(label.id); rm.getStringSync(this.status().id);',
      expect: 0,
    },
    {
      name: '安全：$r(...).id 带参',
      code: 'rm.getStringSync($r(\'app.string.x\').id, n); rm.getStringSync($r(\'app.string.y\').id);',
      expect: 0,
    },
    {
      name: '安全：数字字面量 / 数值 id 标识符',
      code: 'rm.getStringSync(16777216); rm.getStringSync(resId); rm.getStringSync(resourceId);',
      expect: 0,
    },
    {
      name: '安全：注释与字符串中的旧写法',
      code: "// PITFALLS: getStringSync(res, args) 会崩\n/* getStringSync(label) */\nconst s = 'getStringSync(label)';",
      expect: 0,
    },
  ];
  for (const c of cases) {
    const got = scanText('case.ets', c.code).length;
    if (got !== c.expect) {
      failures.push(`自检样例「${c.name}」期望 ${c.expect} 违规，实际 ${got}`);
    }
  }
  // 真实仓库当前必须为 0 违规。
  if (judge(sources).length !== 0) {
    failures.push('真实仓库当前仍有 getStringSync 资源直传违规');
  }
  // 真实文件变异：把 R18-1 修复回退成旧的 `getStringSync(label)`，必须判红。
  const picker = sources[MODEL_PICKER] ?? '';
  const fixedCall = 'return this.captionText(this.modelCaption());';
  if (!picker.includes(fixedCall)) {
    failures.push(`自检：${MODEL_PICKER} 缺少 R18-1 修复锚点`);
  } else {
    const oldImpl = picker.replace(fixedCall,
      "const label = this.modelCaption();\n    return typeof label === 'string' ? label :\n      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label) ?? '';");
    const hit = judge({ ...sources, [MODEL_PICKER]: oldImpl }).some((p) => p.includes('DesktopModelPicker.ets') && p.includes('getStringSync(label)'));
    if (!hit) failures.push('自检：旧模型选择器实现未被判红');
  }
  // 真实文件变异：资源变量直传（DesktopDirectoryOpenButton）。
  const dir = sources[DIR_OPEN] ?? '';
  const dirNeedle = 'getStringSync(label.id)';
  if (!dir.includes(dirNeedle)) {
    failures.push(`自检：${DIR_OPEN} 缺少 .id 锚点`);
  } else {
    const mutated = dir.replace(dirNeedle, 'getStringSync(label)');
    const hit = judge({ ...sources, [DIR_OPEN]: mutated }).some((p) => p.includes('DesktopDirectoryOpenButton.ets'));
    if (!hit) failures.push('自检：DesktopDirectoryOpenButton 变量直传未被判红');
  }
  // 真实文件变异：直接 $r 字面量（DesktopFilesPane）。
  const filesPane = sources[FILES_PANE] ?? '';
  const paneNeedle = "getStringSync($r('app.string.desktop_dock_file_tab').id)";
  if (!filesPane.includes(paneNeedle)) {
    failures.push(`自检：${FILES_PANE} 缺少 $r(...).id 锚点`);
  } else {
    const mutated = filesPane.replace(paneNeedle, "getStringSync($r('app.string.desktop_dock_file_tab'))");
    const hit = judge({ ...sources, [FILES_PANE]: mutated }).some((p) => p.includes('DesktopFilesPane.ets') && p.includes('$r('));
    if (!hit) failures.push('自检：DesktopFilesPane 直接 $r 字面量未被判红');
  }
  // 真实文件变异：phone/tablet hostNoteText / Index.hostText 回退旧直传，必须判红。
  const crossShellMutations = [
    {
      key: PHONE_ENTRY,
      needle: 'return this.context.resourceManager.getStringSync(value.id);',
      old: 'return this.context.resourceManager.getStringSync(value);',
      label: 'phone EntryAbility.hostNoteText',
    },
    {
      key: TABLET_ENTRY,
      needle: 'return this.context.resourceManager.getStringSync(value.id);',
      old: 'return this.context.resourceManager.getStringSync(value);',
      label: 'tablet EntryAbility.hostNoteText',
    },
    {
      key: TABLET_INDEX,
      needle: 'return ctx.resourceManager.getStringSync(value.id);',
      old: 'return ctx.resourceManager.getStringSync(value);',
      label: 'tablet Index.hostText',
    },
  ];
  for (const m of crossShellMutations) {
    const src = sources[m.key] ?? '';
    if (!src.includes(m.needle)) {
      failures.push(`自检：${m.key} 缺少 .id 锚点（${m.label}）`);
      continue;
    }
    const mutated = src.replace(m.needle, m.old);
    const hit = judge({ ...sources, [m.key]: mutated }).some((p) => p.includes(m.key.split('/').pop()) && p.includes('getStringSync(value)'));
    if (!hit) failures.push(`自检：${m.label} 旧的 Resource 直传未被判红`);
  }
  if (failures.length > 0) {
    for (const f of failures) console.error('✗ ' + f);
    console.error(`自检失败 ${failures.length} 条。`);
    process.exit(3);
  }
  console.log(`自检通过：${cases.length} 个内联样例 + ${3 + crossShellMutations.length} 个真实文件变异全部按预期判定。`);
}

for (const shell of SHELLS) {
  if (!existsSync(shell.dir)) {
    console.error(`找不到 ${shell.name} 源码目录：${shell.dir}`);
    process.exit(2);
  }
}
const sources = loadAll();
const problems = judge(sources);
if (problems.length > 0) {
  for (const p of problems) console.error('✗ ' + p);
  console.error(`判红 ${problems.length} 条：getStringSync 不得直传 Resource/ResourceStr。`);
  process.exit(1);
}
const counts = shellCounts(sources);
const summary = SHELLS.map((s) => `${counts[s.name].files} 个 ${s.name} .ets/${counts[s.name].calls} 处`).join('，');
console.log(`PASS R18 资源解析（R20-K 跨壳 entry+phone+tablet）：${summary}，getStringSync 首参均为数值 id/${'$r(...).id/字面量'}。`);
if (process.argv.includes('--self-test')) selfTest(sources);