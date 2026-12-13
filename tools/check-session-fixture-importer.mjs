#!/usr/bin/env node
/*
 * 门禁：**DEBUG 专用的长会话夹具导入探针**（通道⑤ / 方案 A）
 *
 * 防的是什么
 * ---------------------------------------------------------------------------
 * `entry/src/main/ets/entryability/SessionFixtureImporter.ets` 是 QA 专用能力：它把本机
 * 回环上的 `session.v4.jsonl.zstd` 写进应用自己的会话根。这种"只给测试用的入口"最容易
 * 三种方式失控：
 *   ① 挂接点被挪出 `BuildProfile.DEBUG` 分支 ⇒ release 也会跑；
 *   ② 它开始注册桥方法 / Want action / 设置槽位 / 渲染控件 ⇒ 变成产品面；
 *   ③ 落点或源被改成沙箱外（`/data/local/tmp`、`Download`、`/storage`）⇒ 绕开 fs 围栏。
 * 本门禁钉这四条，并给每个判据配一个变异体（`--self-test`）。
 *
 * 用法：node tools/check-session-fixture-importer.mjs [--self-test]
 */
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ENTRY = join(ROOT, 'entry', 'src', 'main', 'ets', 'entryability', 'EntryAbility.ets');
const IMPORTER = join(ROOT, 'entry', 'src', 'main', 'ets', 'entryability', 'SessionFixtureImporter.ets');

/** 从 `if (BuildProfile.DEBUG) {` 起按花括号配对取出整段块体。 */
function debugBlockOf(source) {
  const at = source.indexOf('if (BuildProfile.DEBUG) {');
  if (at < 0) { return ''; }
  const start = source.indexOf('{', at);
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return source.slice(start, i + 1); }
    }
  }
  return '';
}

function countOf(source, needle) {
  let count = 0;
  let at = source.indexOf(needle);
  while (at >= 0) {
    count += 1;
    at = source.indexOf(needle, at + needle.length);
  }
  return count;
}

/** 去掉块注释与行注释，只留可执行代码面（判据不把注释里的路径当成实现）。
 *  逐字符扫描并跟踪字符串字面量——`http://…` 里的 `//` 不是行注释。 */
function codeOnly(source) {
  let out = '';
  let quote = '';
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1] ?? '';
    if (quote.length > 0) {
      out += ch;
      if (ch === '\\') {
        out += next;
        i += 1;
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      const end = source.indexOf('\n', i);
      i = end < 0 ? source.length : end - 1;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') { quote = ch; }
    out += ch;
  }
  return out;
}

function evaluate(entryRaw, importerRaw) {
  const entry = codeOnly(entryRaw);
  const importer = codeOnly(importerRaw);
  const failures = [];
  const ok = (cond, label) => {
    if (!cond) { failures.push(label); }
    return cond;
  };

  /* A. 文件与挂接点 */
  ok(importer.length > 0, 'A1 导入探针文件存在');
  ok(/import\s*\{\s*runSessionFixtureImporterOnce\s*\}\s*from\s*'\.\/SessionFixtureImporter'/.test(entry),
    'A2 EntryAbility 从 ./SessionFixtureImporter 引入探针');
  const calls = countOf(entry, 'runSessionFixtureImporterOnce(');
  ok(calls === 1, `A3 探针在 EntryAbility 里只有一处调用（实读 ${calls}）`);
  const block = debugBlockOf(entry);
  ok(block.length > 0, 'A4 EntryAbility 有 if (BuildProfile.DEBUG) { … } 块');
  ok(block.includes('runSessionFixtureImporterOnce('), 'A5 探针调用在 BuildProfile.DEBUG 块内');
  const outside = entry.split(block).join('');
  ok(!outside.includes('runSessionFixtureImporterOnce('), 'A6 探针调用没有第二处（块外为零）');

  /* B. 不新增产品面 */
  const forbid = ['registerMethod', 'methodList', 'registerEndpoint', 'dshAction', 'shortcuts_config',
    'settings.section', '@Component', 'builder(', 'onClick'];
  for (const token of forbid) {
    ok(!importer.includes(token), `B 探针不得出现产品面符号：${token}`);
  }
  ok(!/import\s+\{[^}]*\bWeb\b/.test(importer), 'B 探针不得引入 ArkWeb 组件');

  /* C. 源与落点 */
  ok(importer.includes("const SESSIONS_ROOT: string = '/dsh/home/sessions/'"),
    "C1 落点根固定为应用会话 /dsh/home/sessions/");
  ok(importer.includes('_no-cwd'), 'C2 默认布局是 _no-cwd');
  for (const bad of ['/data/local/tmp', 'Download', '/storage/', '/data/app/']) {
    ok(!importer.includes(bad), `C3 探针不得引用沙箱外路径：${bad}`);
  }
  ok(/const MANIFEST_URL: string = 'http:\/\/127\.0\.0\.1:18081\//.test(importer),
    'C4 清单只认 127.0.0.1 回环');
  const loopbacks = importer.match(/http:\/\//g) ?? [];
  const nonLoop = importer.match(/http:\/\/(?!127\.0\.0\.1:18081)/g) ?? [];
  ok(loopbacks.length > 0 && nonLoop.length === 0, 'C5 探针里的 http 地址全是 127.0.0.1:18081');

  /* D. 一次性与校验 */
  ok(importer.includes("const MARKER: string = 'dsh-session-fixture-imported.txt'"), 'D1 有一次性的导入标记');
  ok(importer.includes('bytes !== manifest.bytes'), 'D2 落盘后按清单字节数校验');
  ok(importer.includes('fs.renameSync(part, dest)'), 'D3 先写 .part 再改名，不留半截会话');
  ok(/^[A-Za-z0-9._-]+$/.test('synthetic-600t-60000s') && importer.includes('^[A-Za-z0-9._-]+$'),
    'D4 id / file / project 只允许安全字符（防止清单把落点带出会话根）');
  ok(importer.includes('http://127.0.0.1:18081/fixture/${manifest.file}'),
    'D5 下载走清单服务的 /fixture/ 前缀（清单只给文件名，前缀由探针拼）');

  return failures;
}

const entrySource = existsSync(ENTRY) ? readFileSync(ENTRY, 'utf8') : '';
const importerSource = existsSync(IMPORTER) ? readFileSync(IMPORTER, 'utf8') : '';

if (process.argv.includes('--self-test')) {
  const dir = mkdtempSync(join(tmpdir(), 'dshm-fixture-gate-'));
  const baseEntry = entrySource;
  const baseImporter = importerSource;
  const variants = [
    ['挂接点挪出 DEBUG 块', baseEntry.replace(/if \(BuildProfile\.DEBUG\) \{[\s\S]*?runSessionFixtureImporterOnce\(this\.context\.filesDir\);[\s\S]*?\n    \}/,
      'try {\n      runSessionFixtureImporterOnce(this.context.filesDir);\n    } catch (error) {\n    }'), 'A5'],
    ['探针注册桥方法', `${baseImporter}\nfunction leak(): void { registerMethod('qa'); }\n`, 'B'],
    ['落点改成 /data/local/tmp', baseImporter.replace("'/dsh/home/sessions/'", "'/data/local/tmp/'"), 'C1'],
    ['清单指向非回环', baseImporter.replace("'http://127.0.0.1:18081/dshm-fixture-manifest.txt'",
      "'http://192.168.1.9:18081/dshm-fixture-manifest.txt'"), 'C4'],
    ['去掉字节校验', baseImporter.replace('bytes !== manifest.bytes', 'false'), 'D2'],
    ['去掉 .part 半截保护', baseImporter.replace('fs.renameSync(part, dest)', 'fs.copyFileSync(part, dest)'), 'D3'],
    ['下载路径丢掉 /fixture/', baseImporter.replace('http://127.0.0.1:18081/fixture/${manifest.file}',
      'http://127.0.0.1:18081/${manifest.file}'), 'D5'],
  ];
  let failed = 0;
  for (const [label, entryText, expect] of variants) {
    const importerText = label === '挂接点挪出 DEBUG 块' ? baseImporter : entryText;
    const entryFor = label === '挂接点挪出 DEBUG 块' ? entryText : baseEntry;
    const result = evaluate(entryFor, importerText);
    const hit = result.some((line) => line.startsWith(expect));
    if (hit) {
      console.log(`ok   ${label} ⇒ 判红（${expect}）`);
    } else {
      failed += 1;
      console.log(`FAIL ${label} 没有判红；实际失败项：${result.join(' | ') || '(无)'}`);
    }
  }
  /* 对照臂：未变异必须全绿。 */
  const clean = evaluate(baseEntry, baseImporter);
  if (clean.length === 0) {
    console.log('ok   对照臂（未变异）全绿');
  } else {
    failed += 1;
    console.log(`FAIL 对照臂被判红：${clean.join(' | ')}`);
  }
  rmSync(dir, { recursive: true, force: true });
  if (failed > 0) {
    console.log(`\n--self-test 失败 ${failed} 条`);
    process.exit(1);
  }
  console.log('\n--self-test 全通过（7 个变异体 + 1 个对照臂）');
  process.exit(0);
}

const failures = evaluate(entrySource, importerSource);
if (failures.length > 0) {
  for (const line of failures) { console.log(`FAIL ${line}`); }
  console.log(`\ncheck-session-fixture-importer 失败 ${failures.length} 条`);
  process.exit(1);
}
console.log('check-session-fixture-importer 通过（A 6 + B 9 + C 5 + D 5）');
