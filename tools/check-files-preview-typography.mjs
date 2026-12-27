#!/usr/bin/env node
/**
 * 门禁：文件面板预览字号三档 / 搜索栏工具钮交互态 / Workspace 快捷键面板宽度与成功态令牌。
 *
 * 真源（随包核心 0.3.0-rc.4+dshm.51）：
 * - dsh-client-ui-sidebar-documentpreview/src/client/TextPreview.module.css:126
 *     `.body { font-size: var(--dsh-content-font-size-secondary, 13px) }`
 *     正文 pre.page 由 --dsw-font-markdown-code-block 指定代码字号和行高（gradient-shadow-text.css:170）。
 * - R282 纯文本正文盒模型（TextPreview.module.css:155-172 + text/TextBody.tsx）：
 *     `.textDocument { padding: 8px }` + `.line { padding: 0 10px }` → 左右 18 / 上下 8；
 *     渲染态 Markdown 保持 12。
 * - dsh-client-ui-sidebar-documentpreview/src/client/excel/ExcelBody.module.css:80
 *     同变量；`--dsh-content-font-size-secondary: min(body−1, max(13px, body−2))`
 *     （dsh-client-ui-theme/src/styles/gradient-shadow-text.css:58），与 DesktopTheme.desktopSecondaryFontSize 一致。
 * - Markdown 预览走 `--dsh-content-font-size` / markdown 变量 → MarkdownRenderer @Prop typography
 *     （gradient-shadow-text.css:86,93,170）。
 * - dsh-client-ui-sidebar-files/src/client/FilesBody.module.css:244-282
 *     `.tool` 静止 label-secondary；`:hover` label-primary + interactive-bg-hover；
 *     `[aria-pressed='true'], [aria-expanded='true']` 同 hover 态；:316-326 `.searchTool` 24×24 / svg 14。
 * - dsh-client-ui-primitives/src/client/Modal.module.css:14 遮罩左右各 24；
 *   dsh-client-ui-shortcuts/src/client/Reference.module.css:56 `width: min(480px, 100%)`
 *     → DesktopShortcutDialog panelWidth = Math.max(250, Math.min(480, workbenchWidth - 48))。
 * - dsh-client-ui-theme/src/styles/design-platform.css:294,449
 *     state-success-primary = static-green-500（:36,:122 rgb(34,197,94) = #22C55E，亮暗同值）；
 *     dsh-client-ui-primitives/src/client/StateDot.module.css:17-19 done → state-success-primary，
 *     Rows.tsx:346-348 未读完成 = done / 未读失败 = error。
 * - R183 代码预览宽度：DesktopFileCodePreview.refresh 以最宽源码行测量值 + 行号宽 + 48 得到 codeWidth。
 *     宽字形用当前字体实测，Tab 保留为源码字符；同源续读只测新增整行。
 *
 * 用法：
 *   node tools/check-files-preview-typography.mjs
 *   node tools/check-files-preview-typography.mjs --self-test
 *
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体没生效/没判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  filesPane: 'entry/src/main/ets/desktop/DesktopFilesPane.ets',
  documentMarkdown: 'entry/src/main/ets/desktop/DesktopDocumentMarkdown.ets',
  delimitedPreview: 'entry/src/main/ets/desktop/DesktopDelimitedPreview.ets',
  fileCodePreview: 'entry/src/main/ets/desktop/DesktopFileCodePreview.ets',
  fileCodePreviewModel: 'entry/src/main/ets/desktop/DesktopFileCodePreviewModel.ets',
  fileCodeRegexWorker: 'entry/src/main/ets/workers/DesktopFileCodeRegexWorker.ets',
  buildProfile: 'entry/build-profile.json5',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
};

const norm = (text) => text.replace(/\r\n/g, '\n');

function sliceRegion(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  if (endAnchor === undefined) return text.slice(start);
  const end = text.indexOf(endAnchor, start + startAnchor.length);
  return end < 0 ? '' : text.slice(start, end);
}

function expect(problems, regionName, text, re, desc) {
  if (!re.test(text)) {
    problems.push(`✗ ${regionName}：${desc}`);
    return false;
  }
  return true;
}

function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) {
    problems.push(`✗ 缺少颜色资源文件：${label}`);
    return map;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

// ---- R183 代码预览宽度：抽取真实 measureSourceWidth 做针对性行为测试 ----
function judgeFileCodeWidthBehavior(fileCode, problems) {
  if (!fileCode) return;
  const endAnchor = '\n  private findInputId';
  let region = sliceRegion(fileCode, '  private codeSizeChanged(', endAnchor);
  if (!region.includes('private measureSourceWidth(')) region = sliceRegion(fileCode, '  private measureSourceWidth(', endAnchor);
  if (!region.includes('private measureSourceWidth(')) { problems.push('✗ DesktopFileCodePreview 找不到 measureSourceWidth'); return; }
  const cx = {};
  let Harness;
  try {
    const src = region.replace(/^[ \t]*(?:private|public|protected|static)[ \t]+/gm, '');
    Harness = runInNewContext(stripTypeScriptTypes('class __H {\n' + src + '\n}\n__H', { mode: 'strip' }), cx, { timeout: 1000 });
  } catch (err) {
    problems.push(`✗ DesktopFileCodePreview 宽度行为无法执行：${err.message}`);
    return;
  }
  const calls = [];
  const sizes = [];
  const measureText = (req) => {
    const text = String(req && req.textContent !== undefined ? req.textContent : '');
    calls.push(text);
    sizes.push(req ? req.fontSize : undefined);
    let width = 0;
    for (const ch of text) width += ch.codePointAt(0) > 0x2e80 ? 18 : 6;
    return width * req.fontSize / 11;
  };
  const make = () => {
    const self = new Harness();
    self.codeFamily = 'monospace';
    self.codeSize = 11;
    self.getUIContext = () => ({ getMeasureUtils: () => ({ measureText }), px2vp: (v) => v });
    return self;
  };
  try {
    const self = make();
    const ascii = 'a'.repeat(30);
    const cjk = '中'.repeat(19);
    const wAscii = self.measureSourceWidth([ascii], 0, 0);
    const wCjk = self.measureSourceWidth([cjk], 0, 0);
    const wBoth = self.measureSourceWidth([ascii, cjk], 0, 0);
    if (!(wCjk > wAscii && wBoth === wCjk)) problems.push(`✗ DesktopFileCodePreview 宽度行为 全角视觉更宽：ASCII=${wAscii} 全角=${wCjk} 混排=${wBoth}`);
    calls.length = 0;
    const next = self.measureSourceWidth([ascii, 'b'.repeat(50)], 1, wAscii);
    if (!(next >= wAscii) || calls.length === 0 || calls.some((text) => text.includes(ascii))) {
      problems.push(`✗ DesktopFileCodePreview 宽度行为 增量只测新尾部：calls=${JSON.stringify(calls)} next=${next}`);
    }
    calls.length = 0;
    const raw = ['a\tb'];
    self.measureSourceWidth(raw, 0, 0);
    if (raw[0] !== 'a\tb' || calls.length !== 1 || calls[0] !== raw[0]) {
      problems.push('✗ DesktopFileCodePreview 宽度行为 交给字体度量的原行必须保留 Tab');
    }
    Object.assign(self, { mounted: true, shown: true, codeSize: 16, lastCodeSize: 11, lastSource: ascii,
      firstLine: 1, data: { totalCount: () => 1 } });
    sizes.length = 0;
    self.codeSizeChanged();
    if (sizes.length !== 2 || sizes.some((size) => size !== 16) ||
        self.maxLineTextWidth !== wAscii * 16 / 11 || self.codeLineHeight() !== 24) {
      problems.push('✗ DesktopFileCodePreview 字号变化需更新正文字宽、行号宽和行高');
    }
    self.shown = false;
    self.codeSize = 10;
    sizes.length = 0;
    self.codeSizeChanged();
    if (sizes.length !== 0 || self.lastCodeSize !== 16) {
      problems.push('✗ DesktopFileCodePreview 隐藏时不应重新测量源码');
    }
    const lines = sliceRegion(fileCode, 'private SourceLines(', 'private findLimitNotice');
    expect(problems, 'DesktopFileCodePreview SourceLines', lines,
      /\.wordBreak\(this\.wrap \? WordBreak\.BREAK_ALL : WordBreak\.NORMAL\)/,
      '关闭换行应保留 wordBreak 绑定');
    if (!/\.maxLines\(this\.wrap\s*\?\s*[^:]+:\s*1\)/.test(lines)) {
      problems.push('✗ DesktopFileCodePreview 宽度行为 关闭换行 maxLines 应绑定 1');
    }
  } catch (err) {
    problems.push(`✗ DesktopFileCodePreview 宽度行为抛错：${err.message}`);
  }
}

function judgeFileCodeThemeBehavior(fileCode, problems) {
  const region = sliceRegion(fileCode, '  private resolveCodeDark(', '\n  private syncFindOwner(');
  if (!region.includes('resolveCodeDark(')) {
    problems.push('✗ DesktopFileCodePreview 找不到 resolveCodeDark');
    return;
  }
  let Harness;
  try {
    const src = region.replace(/^[ \t]*(?:private|public|protected|static)[ \t]+/gm, '');
    const sandbox = { resourceManager: { ColorMode: { DARK: 2, LIGHT: 0 } } };
    Harness = runInNewContext(stripTypeScriptTypes('class __H {\n' + src + '\n}\n__H', { mode: 'strip' }), sandbox, { timeout: 1000 });
  } catch (err) {
    problems.push(`✗ DesktopFileCodePreview 主题行为无法执行：${err.message}`);
    return;
  }
  const resolve = (appearanceMode, colorMode, throws) => {
    const self = new Harness();
    self.appearanceMode = appearanceMode;
    self.getUIContext = () => ({ getHostContext: () => {
      if (throws) throw new Error('config unavailable');
      return { resourceManager: { getConfigurationSync: () => ({ colorMode }) } };
    } });
    return self.resolveCodeDark();
  };
  const cases = [
    ['应用浅色覆盖系统深色', 'light', 2, false, false],
    ['应用深色覆盖系统浅色', 'dark', 0, false, true],
    ['跟随系统深色', 'system', 2, false, true],
    ['跟随系统浅色', 'system', 0, false, false],
    ['读取配置失败回退浅色', 'system', 2, true, false],
  ];
  for (const [name, appearance, colorMode, throws, want] of cases) {
    let got;
    try { got = resolve(appearance, colorMode, throws); } catch (err) {
      problems.push(`✗ 代码预览主题行为 ${name} 抛错：${err.message}`);
      continue;
    }
    if (got !== want) problems.push(`✗ 代码预览主题行为 ${name} 期望 ${want}，实际 ${got}`);
  }
}

function judgeCodeFindModel(modelSource, problems) {
  if (!modelSource) {
    problems.push('✗ 缺少 ' + FILES.fileCodePreviewModel);
    return;
  }
  let find;
  let regexFind;
  let selectFind;
  let js = '';
  try {
    const cleaned = modelSource.replace(/^export\s+/gm, '');
    js = stripTypeScriptTypes(cleaned, { mode: 'strip' });
    const api = runInNewContext(
      js + '\n;({ desktopFileCodeFind: typeof desktopFileCodeFind === "function" ? desktopFileCodeFind : undefined, desktopFileCodeRegexFind: typeof desktopFileCodeRegexFind === "function" ? desktopFileCodeRegexFind : undefined, desktopFileCodeSelectMatches: typeof desktopFileCodeSelectMatches === "function" ? desktopFileCodeSelectMatches : undefined })',
      {}, { timeout: 1000 });
    find = api?.desktopFileCodeFind;
    regexFind = api?.desktopFileCodeRegexFind;
    selectFind = api?.desktopFileCodeSelectMatches;
  } catch (err) {
    problems.push(`✗ desktopFileCodeFind 模型 VM 执行失败：${err.message}`);
    return;
  }
  if (typeof find !== 'function') {
    problems.push('✗ DesktopFileCodePreviewModel 未导出 desktopFileCodeFind');
  }
  if (typeof regexFind !== 'function') {
    problems.push('✗ DesktopFileCodePreviewModel 未导出 desktopFileCodeRegexFind');
  }
  if (typeof selectFind !== 'function') {
    problems.push('✗ DesktopFileCodePreviewModel 未导出 desktopFileCodeSelectMatches');
  }
  if (typeof find === 'function') {
    const check = (name, source, query, matchCase, wholeWord, want, truncated) => {
      let actual;
      try {
        actual = find(source, query, matchCase, wholeWord);
      } catch (err) {
        problems.push(`✗ desktopFileCodeFind ${name} 抛错：${err.message}`);
        return;
      }
      const got = actual && Array.isArray(actual.matches)
        ? actual.matches.map((m) => [m.row, m.start, m.end])
        : null;
      if (JSON.stringify(got) !== JSON.stringify(want) || !actual || actual.truncated !== truncated) {
        problems.push(`✗ desktopFileCodeFind ${name} 期望 matches=${JSON.stringify(want)} truncated=${truncated}，实际 matches=${JSON.stringify(got)} truncated=${actual ? actual.truncated : 'n/a'}`);
      }
    };
    check('多处同一行', 'foo bar foo\nx foo', 'foo', true, false,
      [[0, 0, 3], [0, 8, 11], [1, 2, 5]], false);
    check('大小写敏感', 'Foo foo FOO', 'foo', true, false, [[0, 4, 7]], false);
    check('忽略大小写', 'Foo foo FOO', 'foo', false, false,
      [[0, 0, 3], [0, 4, 7], [0, 8, 11]], false);
    check('ASCII 整词', 'foo foobar barfoo _foo foo_ foo', 'foo', true, true,
      [[0, 0, 3], [0, 28, 31]], false);
    check('非整词', 'foobar barfoo', 'foo', true, false, [[0, 0, 3], [0, 10, 13]], false);
    check('Unicode 整词边界', '猫 黑猫 猫粮 猫。', '猫', true, true,
      [[0, 0, 1], [0, 8, 9]], false);
    check('UTF-16 偏移', '😀foo😀foo', 'foo', true, false,
      [[0, 2, 5], [0, 7, 10]], false);
    check('特殊符号不作正则', 'a.*b x.*y a+b (c)', '.*', true, false,
      [[0, 1, 3], [0, 6, 8]], false);
    check('加号字面量', 'a+b a+b', '+', true, false, [[0, 1, 2], [0, 5, 6]], false);
    check('美元字面量', 'a$b$c (x) (y)', '$', true, false, [[0, 1, 2], [0, 3, 4]], false);
    check('CRLF 行与偏移', 'foo\r\nbar foo\r\nbaz', 'foo', true, false,
      [[0, 0, 3], [1, 4, 7]], false);
    check('空 query', 'foo\nbar', '', true, false, [], false);
    check('空 source', '', 'foo', true, false, [], false);
    for (const [count, expectedLen, expectedTruncated] of [[1000, 1000, false], [1001, 1000, true]]) {
      let actual;
      try {
        actual = find('x '.repeat(count), 'x', true, false);
      } catch (err) {
        problems.push(`✗ desktopFileCodeFind 截断用例抛错：${err.message}`);
        continue;
      }
      if (!actual || !Array.isArray(actual.matches) || actual.matches.length !== expectedLen ||
        actual.truncated !== expectedTruncated) {
        problems.push(`✗ desktopFileCodeFind 截断上限 ${count} 处 期望 ${expectedLen} 条/truncated=${expectedTruncated}，实际 ${actual?.matches?.length}/truncated=${actual?.truncated}`);
      }
    }
  }
  if (typeof regexFind === 'function') {
    const callRegex = (source, query, matchCase, wholeWord) => runInNewContext(
      js + '\n;desktopFileCodeRegexFind(__args[0], __args[1], __args[2], __args[3])',
      { __args: [source, query, matchCase, wholeWord] },
      { timeout: 1000 });
    const check = (name, source, query, matchCase, wholeWord, want, truncated) => {
      let actual;
      try {
        actual = callRegex(source, query, matchCase, wholeWord);
      } catch (err) {
        problems.push(`✗ desktopFileCodeRegexFind ${name} 抛错：${err.message}`);
        return;
      }
      const got = actual && Array.isArray(actual.matches)
        ? actual.matches.map((m) => [m.row, m.start, m.end, m.endRow ?? m.row])
        : null;
      if (!actual || actual.invalid !== false || JSON.stringify(got) !== JSON.stringify(want) || actual.truncated !== truncated) {
        problems.push(`✗ desktopFileCodeRegexFind ${name} 期望 invalid=false matches=${JSON.stringify(want)} truncated=${truncated}，实际 invalid=${actual ? actual.invalid : 'n/a'} matches=${JSON.stringify(got)} truncated=${actual ? actual.truncated : 'n/a'}`);
      }
    };
    check('正常 regex', 'foo123 bar456\nbaz789', '(foo|bar)\\d+', true, false,
      [[0, 0, 6, 0], [0, 7, 13, 0]], false);
    check('大小写敏感', 'Foo foo FOO', 'fo+', true, false, [[0, 4, 7, 0]], false);
    check('忽略大小写', 'Foo foo FOO', 'fo+', false, false,
      [[0, 0, 3, 0], [0, 4, 7, 0], [0, 8, 11, 0]], false);
    check('Unicode 整词', '猫 黑猫 猫粮 猫。', '猫', true, true,
      [[0, 0, 1, 0], [0, 8, 9, 0]], false);
    check('CRLF 行首和行尾', 'foo\r\nbar\r\nfoo', '^foo$', true, false,
      [[0, 0, 3, 0], [2, 0, 3, 2]], false);
    check('跨行半开 endRow', 'foo\nbar\nfoo baz', 'foo\\nbar', true, false,
      [[0, 0, 3, 1]], false);
    check('跨行第二段', 'foo\nbar\nfoo baz', 'bar\\nfoo', true, false,
      [[1, 0, 3, 2]], false);
    check('零宽推进', 'foo foo', '(?=foo)', true, false,
      [[0, 0, 0, 0], [0, 4, 4, 0]], false);
    try {
      const bad = callRegex('abc', '(', true, false);
      if (!bad || bad.invalid !== true || !Array.isArray(bad.matches) || bad.matches.length !== 0 || bad.truncated !== false) {
        problems.push(`✗ desktopFileCodeRegexFind 拒绝非法语法 期望 invalid=true/0 条/truncated=false，实际 invalid=${bad ? bad.invalid : 'n/a'} matches=${bad?.matches?.length} truncated=${bad ? bad.truncated : 'n/a'}`);
      }
    } catch (err) {
      problems.push(`✗ desktopFileCodeRegexFind 拒绝非法语法 抛错而非返回 invalid：${err.message}`);
    }
    for (const [count, expectedLen, expectedTruncated] of [[1000, 1000, false], [1001, 1000, true]]) {
      let actual;
      try {
        actual = callRegex('x '.repeat(count), 'x', true, false);
      } catch (err) {
        problems.push(`✗ desktopFileCodeRegexFind 截断用例抛错：${err.message}`);
        continue;
      }
      if (!actual || actual.invalid !== false || !Array.isArray(actual.matches) || actual.matches.length !== expectedLen ||
        actual.truncated !== expectedTruncated) {
        problems.push(`✗ desktopFileCodeRegexFind 截断上限 ${count} 处 期望 ${expectedLen} 条/truncated=${expectedTruncated}，实际 ${actual?.matches?.length}/truncated=${actual?.truncated}`);
      }
    }
  }
  if (typeof selectFind === 'function') {
    const callSelect = (source, query, matchCase, wholeWord, regexp) => runInNewContext(
      js + '\n;desktopFileCodeSelectMatches(__args[0], __args[1], __args[2], __args[3], __args[4])',
      { __args: [source, query, matchCase, wholeWord, regexp] },
      { timeout: 3000 });
    const checkSelect = (name, source, query, matchCase, wholeWord, regexp, wantMatches,
      wantText, wantTruncated = false, wantInvalid = false) => {
      let actual;
      try {
        actual = callSelect(source, query, matchCase, wholeWord, regexp);
      } catch (err) {
        problems.push(`✗ desktopFileCodeSelectMatches ${name} 抛错：${err.message}`);
        return;
      }
      const got = actual && Array.isArray(actual.matches)
        ? actual.matches.map((m) => [m.row, m.start, m.end, m.endRow ?? m.row])
        : null;
      const text = actual && typeof actual.text === 'string' ? actual.text : null;
      if (!actual || JSON.stringify(got) !== JSON.stringify(wantMatches) || text !== wantText ||
        actual.truncated !== wantTruncated || actual.invalid !== wantInvalid) {
        problems.push(`✗ desktopFileCodeSelectMatches ${name} 期望 matches=${JSON.stringify(wantMatches)} truncated=${wantTruncated} invalid=${wantInvalid} text=${JSON.stringify(wantText)}，实际 matches=${JSON.stringify(got)} truncated=${actual ? actual.truncated : 'n/a'} invalid=${actual ? actual.invalid : 'n/a'} text=${JSON.stringify(text)}`);
      }
    };
    const checkSelectLimit = (name, count, wantCount, wantTruncated, regexp) => {
      const source = 'x '.repeat(count);
      let actual;
      try {
        actual = callSelect(source, 'x', true, false, regexp);
      } catch (err) {
        problems.push(`✗ desktopFileCodeSelectMatches ${name} 抛错：${err.message}`);
        return;
      }
      const matches = actual && Array.isArray(actual.matches) ? actual.matches : null;
      const text = actual && typeof actual.text === 'string' ? actual.text : null;
      const wantText = 'x\n'.repeat(wantCount - 1) + 'x';
      const first = matches && matches.length > 0 ? matches[0] : null;
      const last = matches && matches.length === wantCount ? matches[wantCount - 1] : null;
      const lastStart = (wantCount - 1) * 2;
      const edgesOk = first !== null && first.row === 0 && first.start === 0 && first.end === 1 &&
        last !== null && last.row === 0 && last.start === lastStart && last.end === lastStart + 1;
      if (!actual || actual.truncated !== wantTruncated || actual.invalid !== false || !matches ||
        matches.length !== wantCount || !edgesOk || text !== wantText) {
        problems.push(`✗ desktopFileCodeSelectMatches ${name} 期望 ${wantCount} 条/truncated=${wantTruncated}/textLen=${wantText.length}，实际 ${matches ? matches.length : 'n/a'} 条/truncated=${actual ? actual.truncated : 'n/a'}/invalid=${actual ? actual.invalid : 'n/a'}/textLen=${text === null ? 'n/a' : text.length}`);
      }
    };
    checkSelect('字面多处按序换行分隔', 'foo bar foo\nx foo', 'foo', true, false, false,
      [[0, 0, 3, 0], [0, 8, 11, 0], [1, 2, 5, 1]], 'foo\nfoo\nfoo');
    checkSelect('字面大小写敏感', 'Foo foo FOO', 'foo', true, false, false,
      [[0, 4, 7, 0]], 'foo');
    checkSelect('字面忽略大小写', 'Foo foo FOO', 'foo', false, false, false,
      [[0, 0, 3, 0], [0, 4, 7, 0], [0, 8, 11, 0]], 'Foo\nfoo\nFOO');
    checkSelect('字面整词', 'foo foobar barfoo _foo foo_ foo', 'foo', true, true, false,
      [[0, 0, 3, 0], [0, 28, 31, 0]], 'foo\nfoo');
    checkSelect('字面 Unicode 整词', '猫 黑猫 猫粮 猫。', '猫', true, true, false,
      [[0, 0, 1, 0], [0, 8, 9, 0]], '猫\n猫');
    checkSelect('字面 UTF-16 偏移', '😀foo😀foo', 'foo', true, false, false,
      [[0, 2, 5, 0], [0, 7, 10, 0]], 'foo\nfoo');
    checkSelect('正则基本', 'foo123 bar456\nbaz789', '(foo|bar)\\d+', true, false, true,
      [[0, 0, 6, 0], [0, 7, 13, 0]], 'foo123\nbar456');
    checkSelect('正则忽略大小写', 'Foo foo FOO', 'fo+', false, false, true,
      [[0, 0, 3, 0], [0, 4, 7, 0], [0, 8, 11, 0]], 'Foo\nfoo\nFOO');
    checkSelect('正则整词', '猫 黑猫 猫粮 猫。', '猫', true, true, true,
      [[0, 0, 1, 0], [0, 8, 9, 0]], '猫\n猫');
    checkSelect('正则跨行与多处换行分隔', 'ab\ncd ef', 'ab\\ncd|ef', true, false, true,
      [[0, 0, 2, 1], [1, 3, 5, 1]], 'ab\ncd\nef');
    checkSelect('正则零宽不选', 'foo foo', '(?=foo)', true, false, true,
      [], '');
    checkSelect('空 query 字面', 'foo\nbar', '', true, false, false, [], '');
    checkSelect('空 query 正则', 'foo\nbar', '', true, false, true, [], '');
    checkSelect('空 source', '', 'foo', true, false, false, [], '');
    checkSelect('无命中', 'foo\nbar', 'zzz', true, false, false, [], '');
    checkSelect('非法正则无剪贴板文本', 'abc', '(', true, false, true,
      [], '', false, true);
    checkSelectLimit('超过 1000 仍全选（字面）', 1001, 1001, false, false);
    checkSelectLimit('超过 1000 仍全选（正则）', 1001, 1001, false, true);
    checkSelectLimit('100000 处不截断', 100000, 100000, false, false);
    checkSelectLimit('100001 处截断到 100000', 100001, 100000, true, false);
  }
}

export function judge(sources) {
  const problems = [];
  const workspace = sources.workspace ?? '';
  const pane = sources.filesPane ?? '';
  const markdown = sources.documentMarkdown ?? '';
  const delimited = sources.delimitedPreview ?? '';
  const fileCode = sources.fileCodePreview ?? '';
  const fileCodeModel = sources.fileCodePreviewModel ?? '';
  const regexWorker = sources.fileCodeRegexWorker ?? '';
  const buildProfile = sources.buildProfile ?? '';

  if (!workspace) problems.push('✗ 缺少 ' + FILES.workspace);
  if (!pane) problems.push('✗ 缺少 ' + FILES.filesPane);
  if (!markdown) problems.push('✗ 缺少 ' + FILES.documentMarkdown);
  if (!delimited) problems.push('✗ 缺少 ' + FILES.delimitedPreview);
  if (!fileCode) problems.push('✗ 缺少 ' + FILES.fileCodePreview);

  // ---- 一、字号三档：Workspace → DesktopFilesPane → DesktopDocumentMarkdown → MarkdownRenderer ----
  const paneCall = sliceRegion(workspace, 'DesktopFilesPane({ host: this.data?.actions,',
    'onHide: (): void => this.closeDockTab(index, tab.id),');
  if (!paneCall) {
    problems.push('✗ 找不到 DesktopFilesPane 调用点');
  } else {
    expect(problems, 'Workspace DesktopFilesPane', paneCall,
      /codeFamily: this\.typography\.codeFamily,\s*\n?\s*typography: this\.typography,/,
      '未把当前 typography 透传给 DesktopFilesPane（WebUI 文件预览随正文字号三档）');
  }

  expect(problems, 'DesktopFilesPane import', pane,
    /import \{ DesktopTypography, DEFAULT_DESKTOP_TYPOGRAPHY, desktopSecondaryFontSize \} from '\.\/DesktopTheme';/,
    '缺少 DesktopTheme 的 typography / desktopSecondaryFontSize 导入');
  expect(problems, 'DesktopFilesPane prop', pane,
    /@Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;/,
    '缺少 @Prop typography 默认值（保留旧调用点兼容）');

  const previewBody = sliceRegion(pane, 'private PreviewBody()', 'private FileNavigatorContents()');
  const previewPadding = sliceRegion(pane, 'private previewBodyPadding()', 'private PreviewBody()');
  if (!previewBody) {
    problems.push('✗ 找不到 DesktopFilesPane.PreviewBody');
  } else {
    expect(problems, 'DesktopFilesPane PreviewBody padding', previewBody,
      /\.alignItems\(HorizontalAlign\.Start\)\.padding\(this\.previewBodyPadding\(\)\)\.width\('100%'\)/,
      '纯文本预览容器应走 previewBodyPadding()，不能四边统一 12（TextPreview.module.css:155-172）');
    if (/\.padding\(12\)\.width\('100%'\)/.test(previewBody)) {
      problems.push('✗ DesktopFilesPane 纯文本预览正文仍硬编码四边 12');
    }
    const plainCodeLine =
      /Text\(this\.preview\.text\)\.fontSize\(this\.typography\.codeSize\)\.lineHeight\(this\.typography\.codeSize\s*\+\s*8\)\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)\.fontFamily\(this\.codeFamily\)\.copyOption\(CopyOptions\.LocalDevice\)/;
    expect(problems, 'DesktopFilesPane PreviewBody', previewBody,
      new RegExp(`${plainCodeLine.source}\\s*\\.key\\('desktopFilePreviewWrapped'\\)`),
      '换行纯文本预览应使用代码字号、代码字体、主文字色及对应行高');
    expect(problems, 'DesktopFilesPane PreviewBody', previewBody,
      new RegExp(`${plainCodeLine.source}\\s*\\}\\.key\\('desktopFilePreviewUnwrapped'\\)`),
      '不换行纯文本预览应使用代码字号、代码字体、主文字色及对应行高');
    if (/Text\(this\.preview\.text\)\.fontSize\(Fs\.COMPACT\)/.test(previewBody)) {
      problems.push('✗ DesktopFilesPane 纯文本预览仍硬编码 Fs.COMPACT');
    }
    expect(problems, 'DesktopFilesPane PreviewBody', previewBody,
      /DesktopDocumentMarkdown\(\{[^}]*typography: this\.typography \}\)/,
      '调用 DesktopDocumentMarkdown 未透传 typography');
    expect(problems, 'DesktopFilesPane PreviewBody', previewBody,
      /DesktopDelimitedPreview\(\{[^}]*typography: this\.typography \}\)/,
      '调用 DesktopDelimitedPreview 未透传 typography');
  }
  if (!previewPadding) {
    problems.push('✗ 找不到 DesktopFilesPane.previewBodyPadding');
  } else {
    expect(problems, 'DesktopFilesPane previewBodyPadding', previewPadding,
      /if \(this\.preview\?\.kind === PreviewKind\.MARKDOWN && !this\.rawMarkdown\) \{\s*return \{ left: 12, right: 12, top: 12, bottom: 12 \};\s*\}\s*return \{ left: 18, right: 18, top: 8, bottom: 8 \};/,
      '纯文本正文应为左右 18 / 上下 8（.textDocument 8 + .line 10），Markdown 预览保持 12');
  }

  expect(problems, 'DesktopDocumentMarkdown import', markdown,
    /import \{ DesktopTypography, DEFAULT_DESKTOP_TYPOGRAPHY \} from '\.\/DesktopTheme';/,
    '缺少 DesktopTheme 的 typography 导入');
  expect(problems, 'DesktopDocumentMarkdown prop', markdown,
    /@Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;/,
    '缺少 @Prop typography 默认值（保留旧调用点兼容）');
  expect(problems, 'DesktopDocumentMarkdown MarkdownRenderer', markdown,
    /MarkdownRenderer\(\{[^}]*codeFamily: this\.codeFamily, typography: this\.typography \}\)/,
    '未向 MarkdownRenderer 透传 typography（MarkdownRenderer @Prop typography）');

  expect(problems, 'DesktopDelimitedPreview import', delimited,
    /import \{ DesktopTypography, DEFAULT_DESKTOP_TYPOGRAPHY, desktopSecondaryFontSize \} from '\.\/DesktopTheme';/,
    '缺少 DesktopTheme 的 typography / desktopSecondaryFontSize 导入');
  expect(problems, 'DesktopDelimitedPreview prop', delimited,
    /@Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;/,
    '缺少 @Prop typography 默认值（保留旧调用点兼容）');
  const dataCell = sliceRegion(delimited, 'private DataCell(', 'private CellSelectionOverlay(');
  if (!dataCell) {
    problems.push('✗ 找不到 DesktopDelimitedPreview.DataCell');
  } else {
    expect(problems, 'DesktopDelimitedPreview DataCell', dataCell,
      /Text\(this\.cell\(row, part\.column\)\)\.fontSize\(desktopSecondaryFontSize\(this\.typography\.textSize\)\)/,
      'CSV 表格正文应取 desktopSecondaryFontSize(typography.textSize)（ExcelBody.module.css:80）');
    if (dataCell.includes('Fs.COMPACT')) {
      problems.push('✗ DesktopDelimitedPreview 表格正文仍硬编码 Fs.COMPACT');
    }
  }

  // ---- 二、搜索栏三个工具钮：hover / 选中态（FilesBody.module.css:244-282） ----
  expect(problems, 'DesktopFilesPane hover state', pane,
    /@State private hoveredSearchTool: string = '';/,
    '缺少搜索栏工具钮 hover 状态');
  const searchBar = sliceRegion(pane, 'private SearchBar()', 'private EmptyHintPopup()');
  if (!searchBar) {
    problems.push('✗ 找不到 DesktopFilesPane.SearchBar');
  } else {
    expect(problems, 'SearchBar settings', searchBar,
      /\.colorFilter\(this\.searchSettingsOpen \|\| this\.hoveredSearchTool === 'settings' \?\s*\n?\s*\$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_secondary'\)\)/,
      '搜索设置钮图标色应随 hover/展开切 font_primary（否则 font_secondary）');
    expect(problems, 'SearchBar settings', searchBar,
      /\.backgroundColor\(this\.searchSettingsOpen \|\| this\.hoveredSearchTool === 'settings' \?\s*\n?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
      '搜索设置钮展开/hover 底应取 desktop_surface_hover（[aria-expanded] interactive-bg-hover）');
    expect(problems, 'SearchBar hidden', searchBar,
      /\.colorFilter\(this\.navigatorView\.preferences\.showHidden \|\| this\.hoveredSearchTool === 'hidden' \?\s*\n?\s*\$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_secondary'\)\)/,
      '隐藏文件钮图标色应随 hover/选中切 font_primary（否则 font_secondary）');
    expect(problems, 'SearchBar hidden', searchBar,
      /\.backgroundColor\(this\.navigatorView\.preferences\.showHidden \|\| this\.hoveredSearchTool === 'hidden' \?\s*\n?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
      '隐藏文件钮选中/hover 底应取 desktop_surface_hover（[aria-pressed] interactive-bg-hover）');
    expect(problems, 'SearchBar clear', searchBar,
      /\.colorFilter\(this\.hoveredSearchTool === 'clear' \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_secondary'\)\)/,
      '清除钮图标色应随 hover 切 font_primary（否则 font_secondary）');
    expect(problems, 'SearchBar clear', searchBar,
      /\.backgroundColor\(this\.hoveredSearchTool === 'clear' \?\s*\n?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
      '清除钮 hover 底应取 desktop_surface_hover');
    for (const [tool, label] of [['settings', '搜索设置钮'], ['hidden', '隐藏文件钮'], ['clear', '清除钮']]) {
      if (!searchBar.includes(`this.hoveredSearchTool = hovered ? '${tool}' : '';`)) {
        problems.push(`✗ SearchBar ${label} 缺少 onHover 切换 hoveredSearchTool('${tool}')`);
      }
    }
    if (searchBar.includes('HoverEffect.Auto')) {
      problems.push('✗ SearchBar 工具钮仍用系统 HoverEffect.Auto（应为自绘 hover + HoverEffect.None）');
    }
    const noneCount = (searchBar.match(/hoverEffect\(HoverEffect\.None\)/g) ?? []).length;
    if (noneCount < 3) {
      problems.push(`✗ SearchBar 三个工具钮应显式 hoverEffect(HoverEffect.None)（当前 ${noneCount} 处）`);
    }
    if (!searchBar.includes(".accessibilityText($r('app.string.desktop_file_search_settings_trigger')).accessibilitySelected(this.searchSettingsOpen)")) {
      problems.push('✗ 搜索设置钮丢失 accessibilitySelected(this.searchSettingsOpen) / label');
    }
    if (!searchBar.includes(".accessibilityText($r('app.string.desktop_file_results_hidden')).accessibilitySelected(this.navigatorView.preferences.showHidden)")) {
      problems.push('✗ 隐藏文件钮丢失 accessibilitySelected(showHidden) / label');
    }
    if (!searchBar.includes(".accessibilityText($r('app.string.desktop_file_results_clear'))")) {
      problems.push('✗ 清除钮丢失 accessibilityText label');
    }
    expect(problems, 'SearchBar Esc', searchBar,
      /event\.type === KeyType\.Down && event\.keyCode === KeyCode\.KEYCODE_ESCAPE && this\.navigatorView\.query[\s\S]*?this\.queueSearch\(''\);/,
      '搜索输入 Esc 清空行为被改动');
  }

  // ---- 三、Workspace 快捷键面板宽度与成功态令牌 ----
  if (!workspace.includes('panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 48))')) {
    problems.push('✗ DesktopShortcutDialog 面板宽度应为 Math.max(250, Math.min(480, this.workbenchWidth - 48))（Modal 左右各 24 / Reference.module.css:56）');
  }
  if (workspace.includes('panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 32))')) {
    problems.push('✗ DesktopShortcutDialog 面板宽度仍为 -32');
  }
  const sessionDot = sliceRegion(workspace,
    'private SidebarSessionDot(session: SessionListItem, archived: boolean) {',
    '\n  @Builder\n  private SessionRowQuickAction');
  if (!sessionDot) {
    problems.push('✗ 找不到 SidebarSessionDot 构建器');
  } else {
    if (!/failed === true \?\s*\$r\('app\.color\.desktop_state_error_primary'\)\s*:\s*\$r\('app\.color\.desktop_state_success_primary'\)\)\.key\('desktopSessionUnread-' \+ session\.id\)/.test(sessionDot)) {
      problems.push('✗ 会话未读点应为失败 desktop_state_error_primary / 完成 desktop_state_success_primary（StateDot.module.css:17-27）');
    }
    if (sessionDot.includes("$r('sys.color.brand')).key('desktopSessionUnread-'")) {
      problems.push('✗ 会话未读完成态仍引用 sys.color.brand（应迁 desktop_state_success_primary）');
    }
  }

  // ---- 四、DesktopFileCodePreview Toolbar：语言标签 / 工具栏几何 / 复制钮 hover（SourceBody.module.css .toolbar/.language/.action） ----
  const codeToolbar = sliceRegion(fileCode, 'private Toolbar()', 'private SourceLines(');
  if (!codeToolbar) {
    problems.push('✗ 找不到 DesktopFileCodePreview.Toolbar');
  } else {
    expect(problems, 'DesktopFileCodePreview Toolbar language', codeToolbar,
      /Text\(this\.language\)\.key\('desktopFileCodeLanguage'\)\.fontSize\(Fs\.MICRO\)\.lineHeight\(CODE_LANGUAGE_LINE_HEIGHT\)\s*\n?\s*\.fontFamily\(this\.codeFamily\)\.wordBreak\(WordBreak\.BREAK_WORD\)/,
      '语言标签应取 Fs.MICRO / 语言行高 / codeFamily / BREAK_WORD（SourceBody.module.css .language）');
    expect(problems, 'DesktopFileCodePreview Toolbar', codeToolbar,
      /Row\(\{ space: 12 \}\) \{\s*\n?\s*Text\(this\.language\)/,
      '工具栏 Row 应为 space: 12（SourceBody.module.css .toolbar）');
    expect(problems, 'DesktopFileCodePreview Toolbar', codeToolbar,
      /\.width\('100%'\)\.padding\(\{ left: 22, right: 18, top: 10, bottom: 8 \}\)/,
      '工具栏 padding 应为 left 22 / right 18 / top 10 / bottom 8（SourceBody.module.css .toolbar）');
    expect(problems, 'DesktopFileCodePreview Toolbar copy', codeToolbar,
      /\.width\(24\)\.height\(24\)\.padding\(0\)\.borderRadius\(Radius\.S\)/,
      '复制钮应为 24×24、padding 0、Radius.S（SourceBody.module.css .action）');
    expect(problems, 'DesktopFileCodePreview Toolbar language', codeToolbar,
      /\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)\.layoutWeight\(1\)/,
      '语言标签色应取 label-tertiary（SourceBody.module.css .language）');
    expect(problems, 'DesktopFileCodePreview Toolbar find', codeToolbar,
      /\.colorFilter\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)\s*\n?\s*\}\.key\('desktopFileCodeFind'\)/,
      '查找钮图标色应稳定取 label-secondary（SourceBody.module.css .action）');
    expect(problems, 'DesktopFileCodePreview Toolbar find', codeToolbar,
      /\.backgroundColor\(this\.findButtonHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
      '查找钮底色只由 hover 触发（SourceBody.module.css .action）');
    if (/this\.findOpen \|\| this\.findButtonHovered/.test(codeToolbar)) {
      problems.push('✗ DesktopFileCodePreview 查找钮仍按 findOpen 改色/改底（原版 .action 没有 open 态）');
    }
    expect(problems, 'DesktopFileCodePreview Toolbar copy', codeToolbar,
      /\.colorFilter\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)\s*\n?\s*\}\.key\('desktopFileCodeCopy'\)/,
      '复制钮图标色应取 label-secondary（SourceBody.module.css .action）');
    expect(problems, 'DesktopFileCodePreview Toolbar copy', codeToolbar,
      /\.backgroundColor\(this\.copyHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/,
      '复制钮 hover 底应取 desktop_surface_hover（否则 Transparent）');
    expect(problems, 'DesktopFileCodePreview Toolbar copy', codeToolbar,
      /\.onHover\(\(hovered: boolean\): void => \{ this\.copyHovered = hovered; \}\)\s*\n?\s*\.hoverEffect\(HoverEffect\.None\)/,
      '复制钮应 set copyHovered 并显式 hoverEffect(HoverEffect.None)');
    if (/sys\.color\.font_/.test(fileCode)) {
      problems.push('✗ DesktopFileCodePreview 仍使用 sys.color.font_*（应统一取 desktop_surface_label_* 令牌）');
    }
  }
  const findPanel = sliceRegion(fileCode, 'private FindPanel()', '\n  build()');
  expect(problems, 'DesktopFileCodePreview wrapped find options', findPanel,
    /Flex\(\{ wrap: FlexWrap\.Wrap[\s\S]*?desktopFileCodeFindRegexp[\s\S]*?\.flexShrink\(0\)/,
    '文件查找选项须在窄坞换行并保留正则按钮宽度');
  expect(problems, 'DesktopFileCodePreview selection copy key', findPanel,
    /desktopFileCodeFindSelectAll[\s\S]*?\.onKeyPreIme\(\(event: KeyEvent\): boolean => this\.sourceKey\(event\)\)/,
    '全选键盘入口须在输入法之前分派显式复制，查找输入框保留自身按键');
  expect(problems, 'DesktopFileCodePreview hover reset', fileCode,
    /if \(!this\.shown\) \{[\s\S]*?this\.copyHovered = false;\s*this\.findButtonHovered = false;\s*return;\s*\}/,
    '隐藏预览时应复位 copyHovered（避免再显示时残留 hover 底）');
  const readOnlySource = sliceRegion(fileCode, 'private SourceLines(', 'private findLimitNotice');
  expect(problems, 'DesktopFileCodePreview SourceLines', readOnlySource,
    /\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/,
    '行号色应取 desktop_surface_label_tertiary（SourceBody.module.css .cm-gutters）');
  expect(problems, 'DesktopFileCodePreview SourceLines', readOnlySource,
    /\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)\.copyOption\(CopyOptions\.LocalDevice\)/,
    '源码正文色应取 desktop_surface_label_primary（SourceBody.module.css .cm-editor）');
  expect(problems, 'DesktopFileCodePreview tokenColor', sliceRegion(fileCode, 'private tokenColor(', 'private codeSizeChanged'),
    /return \(this\.darkCode \? token\.dark : token\.light\) \|\| \$r\('app\.color\.desktop_surface_label_primary'\);/,
    '高亮 token 缺色回退应取 app 主题 label-primary，不能回退系统色');
  expect(problems, 'DesktopFileCodePreview segmentColor', sliceRegion(fileCode, 'private segmentColor(', 'private segmentFontStyle'),
    /return \$r\('app\.color\.desktop_surface_label_primary'\);/,
    '未着色片段回退应取 desktop_surface_label_primary');
  expect(problems, 'DesktopFileCodePreview appearance state', fileCode,
    /@StorageProp\('dshAppearanceMode'\)\s+@Watch\('[^']+'\)\s+private appearanceMode: string = 'system';/,
    '代码主题应订阅 dshAppearanceMode 并监听变化（与 workspace WithTheme 同源）');
  expect(problems, 'DesktopFileCodePreview darkCode state', fileCode,
    /@State private darkCode: boolean = false;/,
    'darkCode 应为 @State，主题变化后重绘 WithTheme 容器');
  expect(problems, 'DesktopFileCodePreview darkCode refresh', fileCode,
    /const dark = this\.resolveCodeDark\(\);/,
    'refresh 应通过 resolveCodeDark 解析深色主题');
  const readOnlyNotices = sliceRegion(fileCode, 'private ReadOnlyNotices()', '\n  @Builder\n  private SourceLines(');
  if (!readOnlyNotices) {
    problems.push('✗ 找不到 DesktopFileCodePreview.ReadOnlyNotices');
  } else {
    for (const [key, label] of [['desktopFileCodeNoticePartial', '部分加载提示'], ['desktopFileCodeNoticeCopyFailed', '复制失败提示'], ['desktopFileCodeSelectionLimited', '选区上限提示']]) {
      if (!readOnlyNotices.includes(`.key('${key}')`)) {
        problems.push(`✗ 只读信息条缺少 ${label}（${key}）`);
      }
    }
    const sizes = (readOnlyNotices.match(/\.fontSize\(Fs\.CAPTION\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/g) ?? []).length;
    const inks = (readOnlyNotices.match(/\.fontColor\(\$r\('app\.color\.desktop_surface_label_secondary'\)\)/g) ?? []).length;
    const pads = (readOnlyNotices.match(/\.padding\(\{ left: 16, right: 16, bottom: 8 \}\)/g) ?? []).length;
    if (sizes !== 3 || inks !== 3 || pads !== 3 || /desktop_surface_label_tertiary/.test(readOnlyNotices)) {
      problems.push(`✗ 只读信息条 3 条均须取 12/DESKTOP_TYPE_SMALL_LINE、label-secondary、左右 16 下 8（当前 ${sizes}/${inks}/${pads}）`);
    }
    if (/\.lineHeight\(\s*(?:18|20)\s*\)/.test(readOnlyNotices)) {
      problems.push('✗ 只读信息条行高不得写裸值 18/20（应取 DESKTOP_TYPE_SMALL_LINE）');
    }
  }
  expect(problems, 'DesktopFileCodePreview surface line import', fileCode,
    /import \{ DESKTOP_TYPE_SMALL_LINE \} from '\.\/DesktopSurfaceTokens';/,
    '只读信息条行高须从 DesktopSurfaceTokens 引入 DESKTOP_TYPE_SMALL_LINE');
  const findLimit = sliceRegion(fileCode, 'private findLimitNotice()', '\n  @Builder\n  private FindPanel(');
  if (!findLimit || /hasMore|desktop_source_find_partial/.test(findLimit)) {
    problems.push('✗ 部分加载提示应由只读信息条常显一次，findLimitNotice 仅保留查找截断提示');
  }
  if (/this\.findTruncated \|\| this\.hasMore/.test(findPanel)) {
    problems.push('✗ FindPanel 不应重复显示部分加载提示');
  }
  if (/this\.selectionLimited\)[\s\S]{0,120}desktop_source_find_selection_limited/.test(findPanel)) {
    problems.push('✗ selectionLimited 提示仍在 FindPanel 内重复显示（应只在工具栏下 notice 行）');
  }
  const codeBuild = fileCode.slice(fileCode.lastIndexOf('  build() {'));
  expect(problems, 'DesktopFileCodePreview build', codeBuild,
    /WithTheme\(\{ colorMode: this\.darkCode \? ThemeColorMode\.DARK : ThemeColorMode\.LIGHT \}\)/,
    '预览必须用 darkCode 对应的 WithTheme 包裹，确保高亮与底色/回退色同主题');
  expect(problems, 'DesktopFileCodePreview build', codeBuild,
    /\.backgroundColor\(\$r\('app\.color\.workspace_canvas'\)\)/,
    '预览内容需显式铺 workspace_canvas 底色，避免外层主题与 darkCode 不一致时透底');
  expect(problems, 'DesktopFileCodePreview build', codeBuild,
    /this\.Toolbar\(\)\s*\n\s*this\.ReadOnlyNotices\(\)\s*\n\s*Stack\(\{ alignContent: Alignment\.TopEnd \}\)/,
    'build 应在 Toolbar 与正文之间挂 ReadOnlyNotices');

  if (fileCode.includes('desktopFileCodeFind')) {
    expect(problems, 'DesktopFileCodePreview search import', fileCode,
      /import \{[^}]*desktopFileCodeFind[^}]*\} from '\.\/DesktopFileCodePreviewModel';/,
      '代码预览视图使用 desktopFileCodeFind 但未从模型导入');
  }

  // ---- R184 代码预览字号接线与缓存失效：@Prop codeSize 由 typography.codeSize 传入 ----
  expect(problems, 'DesktopFilesPane codeSize',
    sliceRegion(pane, 'DesktopFileCodePreview({', 'onReachEnd:'),
    /codeSize: this\.typography\.codeSize/,
    'DesktopFileCodePreview 未透传 typography.codeSize');
  const codeSizeDecl = (fileCode.match(/@Prop[^\n]*\bcodeSize\s*:\s*number\s*=[^\n]*/) ?? [''])[0];
  const sizeHook = (/@Watch\('([^']+)'\)/.exec(codeSizeDecl) ?? ['', ''])[1];
  if (!codeSizeDecl) {
    problems.push('✗ DesktopFileCodePreview 缺少 @Prop codeSize');
  } else if (!sizeHook || sizeHook === 'refresh') {
    problems.push('✗ DesktopFileCodePreview codeSize 需独立 @Watch（不能复用 refresh）');
  } else {
    const hookBody = sliceRegion(fileCode, `private ${sizeHook}(`, '\n  }\n');
    if (!hookBody || !/this\.measureSourceWidth\([^;]*,\s*0,\s*0\)/.test(hookBody) ||
      !/this\.codeWidth\s*=/.test(hookBody)) {
      problems.push(`✗ DesktopFileCodePreview ${sizeHook} 应全量（0,0）重测宽并更新 codeWidth`);
    } else if (/highlight|refresh\(|recomputeFind|invalidateFindSearch|resetFind|clearSelection/.test(hookBody)) {
      problems.push(`✗ DesktopFileCodePreview ${sizeHook} 不应重跑着色/查找/选中`);
    }
  }
  const r184Lines = sliceRegion(fileCode, 'private SourceLines(', 'private findLimitNotice');
  if ((r184Lines.match(/\.fontSize\(this\.codeSize\)/g) ?? []).length < 2 ||
    (r184Lines.match(/\.lineHeight\(this\.codeLineHeight\(\)\)/g) ?? []).length < 2) {
    problems.push('✗ DesktopFileCodePreview SourceLines 行号与正文应共享代码字号和行高');
  }
  {
    const sourceRow = /ListItem\(\) \{[\s\S]*?Row\(\{ space: 16 \}\) \{[\s\S]*?\.width\('100%'\)\.padding\(\{ left: 16, right: 16 \}\)/.test(r184Lines);
    const codeWidth = /this\.codeWidth = Math\.ceil\(this\.maxLineTextWidth\) \+ this\.numberWidth \+ 48;/.test(fileCode);
    const horizontal = /this\.SourceLines\(Math\.max\(this\.viewWidth, this\.codeWidth\)\)/.test(fileCode);
    if (!sourceRow || !codeWidth || !horizontal) {
      problems.push('✗ DesktopFileCodePreview 行号列到正文间距应为 16、左右内距 16（SourceLines Row space/padding），codeWidth = 正文宽 + numberWidth + 48（两侧 32 + 间距 16）且横向滚动取 max(viewWidth, codeWidth)');
    }
  }
  judgeCodeFindModel(fileCodeModel, problems);
  judgeFileCodeWidthBehavior(fileCode, problems);
  judgeFileCodeThemeBehavior(fileCode, problems);

  if (!regexWorker) {
    problems.push('✗ 缺少 ' + FILES.fileCodeRegexWorker);
  } else {
    expect(problems, 'DesktopFileCodeRegexWorker import', regexWorker,
      /import \{[^}]*desktopFileCodeRegexFind[^}]*\} from '\.\.\/desktop\/DesktopFileCodePreviewModel';/,
      '正则 worker 未从 DesktopFileCodePreviewModel 导入 desktopFileCodeRegexFind');
  }
  if (!buildProfile) {
    problems.push('✗ 缺少 ' + FILES.buildProfile);
  } else {
    const workerList = /"workers"\s*:\s*\[([^\]]*)\]/.exec(buildProfile)?.[1] ?? '';
    if (!workerList.includes('./src/main/ets/workers/DesktopFileCodeRegexWorker.ets')) {
      problems.push('✗ entry/build-profile.json5 sourceOption.workers 未登记 ./src/main/ets/workers/DesktopFileCodeRegexWorker.ets');
    }
  }

  const base = colorMap(sources.baseColor, problems, FILES.baseColor);
  const dark = colorMap(sources.darkColor, problems, FILES.darkColor);
  for (const [tier, map] of [['base', base], ['dark', dark]]) {
    const value = map.get('desktop_state_success_primary');
    if (value !== '#22C55E') {
      problems.push(`✗ ${tier} desktop_state_success_primary 期望 #22C55E，实际 ${value ?? '缺失'}（design-platform.css:294,449 = static-green-500）`);
    }
  }

  return problems;
}

export function loadSources(root = ROOT) {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    out[key] = existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
  }
  return out;
}

function mutate(sources, key, from, to, all = false) {
  const text = sources[key];
  const next = all ? text.replaceAll(from, to) : text.replace(from, to);
  if (next === text || !text.includes(from)) {
    throw new Error(`变异锚点不存在：${key} :: ${from}`);
  }
  return { ...sources, [key]: next };
}

function setColor(text, name, value) {
  const parsed = JSON.parse(text);
  parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
  return JSON.stringify(parsed, null, 2);
}

export function selfTest(sources) {
  const arms = [
    ['Workspace 停传 typography', () => mutate(sources, 'workspace',
      'codeFamily: this.typography.codeFamily, typography: this.typography,',
      'codeFamily: this.typography.codeFamily,')],
    ['DesktopFilesPane 移除 typography prop', () => mutate(sources, 'filesPane',
      '  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;\n  bindPreviewRefresh?',
      '  bindPreviewRefresh?')],
    ['换行纯文本预览回退 Fs.COMPACT', () => mutate(sources, 'filesPane',
      "Text(this.preview.text).fontSize(this.typography.codeSize).lineHeight(this.typography.codeSize + 8)\n                .fontColor($r('app.color.desktop_surface_label_primary')).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)\n                .key('desktopFilePreviewWrapped')",
      "Text(this.preview.text).fontSize(Fs.COMPACT).lineHeight(this.typography.codeSize + 8)\n                .fontColor($r('app.color.desktop_surface_label_primary')).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)\n                .key('desktopFilePreviewWrapped')")],
    ['不换行纯文本预览回退 Fs.COMPACT', () => mutate(sources, 'filesPane',
      "Text(this.preview.text).fontSize(this.typography.codeSize).lineHeight(this.typography.codeSize + 8)\n                  .fontColor($r('app.color.desktop_surface_label_primary')).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)\n              }.key('desktopFilePreviewUnwrapped')",
      "Text(this.preview.text).fontSize(Fs.COMPACT).lineHeight(this.typography.codeSize + 8)\n                  .fontColor($r('app.color.desktop_surface_label_primary')).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)\n              }.key('desktopFilePreviewUnwrapped')")],
    ['纯文本预览正文恢复四边 12 内距', () => mutate(sources, 'filesPane',
      ".padding(this.previewBodyPadding()).width('100%')",
      ".padding(12).width('100%')")],
    ['纯文本预览丢掉 .line 左右 10 内距', () => mutate(sources, 'filesPane',
      'return { left: 18, right: 18, top: 8, bottom: 8 };',
      'return { left: 8, right: 8, top: 8, bottom: 8 };')],
    ['DesktopFilesPane 停传 Markdown typography', () => mutate(sources, 'filesPane',
      'keyboardLinkScope: this.markdownPreviewLinkScope(), codeFamily: this.codeFamily,\n                typography: this.typography })',
      'keyboardLinkScope: this.markdownPreviewLinkScope(), codeFamily: this.codeFamily })')],
    ['DesktopFilesPane 停传表格 typography', () => mutate(sources, 'filesPane',
      'focusScope: this.focusScope, typography: this.typography })',
      'focusScope: this.focusScope })')],
    ['DesktopDocumentMarkdown 移除 typography prop', () => mutate(sources, 'documentMarkdown',
      '  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;\n  host?: DesktopHostActions;',
      '  host?: DesktopHostActions;')],
    ['DesktopDocumentMarkdown 停传 MarkdownRenderer typography', () => mutate(sources, 'documentMarkdown',
      'codeFamily: this.codeFamily, typography: this.typography })',
      'codeFamily: this.codeFamily })')],
    ['DesktopDelimitedPreview 移除 typography prop', () => mutate(sources, 'delimitedPreview',
      "  @Prop typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;\n  @Prop @Watch('measureZoom') zoom: number = 100;",
      "  @Prop @Watch('measureZoom') zoom: number = 100;")],
    ['表格正文回退 Fs.COMPACT', () => mutate(sources, 'delimitedPreview',
      'Text(this.cell(row, part.column)).fontSize(desktopSecondaryFontSize(this.typography.textSize))\n          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })',
      'Text(this.cell(row, part.column)).fontSize(Fs.COMPACT)\n          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })')],
    ['搜索设置钮丢失 hover/展开底与图标色', () => mutate(sources, 'filesPane',
      "this.searchSettingsOpen || this.hoveredSearchTool === 'settings' ?",
      'this.searchSettingsOpen ?', true)],
    ['隐藏文件钮丢失 hover/选中底与图标色', () => mutate(sources, 'filesPane',
      "this.navigatorView.preferences.showHidden || this.hoveredSearchTool === 'hidden' ?",
      'this.navigatorView.preferences.showHidden ?', true)],
    ['清除钮丢失 hover 底与图标色', () => mutate(sources, 'filesPane',
      "this.hoveredSearchTool === 'clear' ?",
      'false ?', true)],
    ['搜索设置钮回退 HoverEffect.Auto', () => mutate(sources, 'filesPane',
      "onStateChange: (event): void => { if (!event.isVisible) { this.closeSearchSettings(false); } } }).hoverEffect(HoverEffect.None)",
      'onStateChange: (event): void => { if (!event.isVisible) { this.closeSearchSettings(false); } } }).hoverEffect(HoverEffect.Auto)')],
    ['隐藏文件钮回退 HoverEffect.Auto', () => mutate(sources, 'filesPane',
      "this.updateSearchPreferences({ showHidden: !this.navigatorView.preferences.showHidden }); })\n        .hoverEffect(HoverEffect.None)",
      "this.updateSearchPreferences({ showHidden: !this.navigatorView.preferences.showHidden }); })\n        .hoverEffect(HoverEffect.Auto)")],
    ['清除钮回退 HoverEffect.Auto', () => mutate(sources, 'filesPane',
      "requestFocus(this.fileFocusId('desktopFileSearchInput'));\n          }).hoverEffect(HoverEffect.None)",
      "requestFocus(this.fileFocusId('desktopFileSearchInput'));\n          }).hoverEffect(HoverEffect.Auto)")],
    ['搜索设置钮丢失 onHover', () => mutate(sources, 'filesPane',
      ".onHover((hovered: boolean): void => { this.hoveredSearchTool = hovered ? 'settings' : ''; })\n",
      '')],
    ['搜索设置钮丢失 accessibilitySelected', () => mutate(sources, 'filesPane',
      ".accessibilityText($r('app.string.desktop_file_search_settings_trigger')).accessibilitySelected(this.searchSettingsOpen)",
      ".accessibilityText($r('app.string.desktop_file_search_settings_trigger'))")],
    ['搜索输入 Esc 清空被移除', () => mutate(sources, 'filesPane',
      'if (event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE && this.navigatorView.query) {',
      'if (false) {')],
    ['Shortcut 面板宽度回退 -32', () => mutate(sources, 'workspace',
      'panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 48))',
      'panelWidth: Math.max(250, Math.min(480, this.workbenchWidth - 32))')],
    ['会话未读完成态回退 sys.color.brand', () => mutate(sources, 'workspace',
      "$r('app.color.desktop_state_error_primary') : $r('app.color.desktop_state_success_primary')).key('desktopSessionUnread-' + session.id)",
      "$r('app.color.desktop_state_error_primary') : $r('sys.color.brand')).key('desktopSessionUnread-' + session.id)")],
    ['success 亮档令牌值错误', () => ({ ...sources,
      baseColor: setColor(sources.baseColor, 'desktop_state_success_primary', '#4ED17E') })],
    ['success 暗档令牌值错误', () => ({ ...sources,
      darkColor: setColor(sources.darkColor, 'desktop_state_success_primary', '#4ED17E') })],
    ['代码预览语言标签回退 Fs.COMPACT', () => mutate(sources, 'fileCodePreview',
      'fontSize(Fs.MICRO).lineHeight(CODE_LANGUAGE_LINE_HEIGHT)',
      'fontSize(Fs.COMPACT).lineHeight(CODE_LANGUAGE_LINE_HEIGHT)')],
    ['代码预览工具栏 padding 漂移', () => mutate(sources, 'fileCodePreview',
      "}.width('100%').padding({ left: 22, right: 18, top: 10, bottom: 8 })",
      "}.width('100%').padding({ left: 16, right: 18, top: 10, bottom: 8 })")],
    ['代码预览隐藏时丢失 copyHovered 复位', () => mutate(sources, 'fileCodePreview',
      'this.copyHovered = false;\n      this.findButtonHovered = false;',
      'this.findButtonHovered = false;')],
    ['desktopFileCodeFind 大小写敏感丢失', () => mutate(sources, 'fileCodePreviewModel',
      "matchCase ? 'gu' : 'giu'", "'giu'")],
    ['desktopFileCodeFind 整词左边界丢失', () => mutate(sources, 'fileCodePreviewModel',
      "const left = wholeWord ? '(^|[^' + CODE_FIND_IDENTIFIER + '])' : '';",
      "const left = wholeWord ? '()' : '';")],
    ['desktopFileCodeFind 特殊符号未转义', () => mutate(sources, 'fileCodePreviewModel',
      "const escaped = query.replace(CODE_FIND_ESCAPE, '\\\\$&');",
      'const escaped = query;')],
    ['选中全部按钮丢失复制快捷键', () => mutate(sources, 'fileCodePreview',
      '.onKeyPreIme((event: KeyEvent): boolean => this.sourceKey(event))',
      '.onKeyPreIme((_event: KeyEvent): boolean => false)')],
    ['文件查找选项在窄坞被压缩', () => mutate(sources, 'fileCodePreview',
      'Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,',
      'Flex({ wrap: FlexWrap.NoWrap, alignItems: ItemAlign.Center,')],
    ['正则丢失逐行锚点', () => mutate(sources, 'fileCodePreviewModel',
      "new RegExp(query, matchCase ? 'gmu' : 'gimu')",
      "new RegExp(query, matchCase ? 'gu' : 'giu')")],
    ['desktopFileCodeFind 上限放宽', () => mutate(sources, 'fileCodePreviewModel',
      'const CODE_FIND_LIMIT: number = 1000;', 'const CODE_FIND_LIMIT: number = 1001;')],
    ['代码预览语言标签回退系统色', () => mutate(sources, 'fileCodePreview',
      ".fontColor($r('app.color.desktop_surface_label_tertiary')).layoutWeight(1)",
      ".fontColor($r('sys.color.font_tertiary')).layoutWeight(1)")],
    ['代码预览查找钮绑定 findOpen 常亮', () => mutate(sources, 'fileCodePreview',
      '.backgroundColor(this.findButtonHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)',
      '.backgroundColor(this.findOpen || this.findButtonHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)')],
    ['代码预览复制钮回退系统色', () => mutate(sources, 'fileCodePreview',
      ".colorFilter($r('app.color.desktop_surface_label_secondary'))\n        }.key('desktopFileCodeCopy')",
      ".colorFilter($r('sys.color.font_secondary'))\n        }.key('desktopFileCodeCopy')")],
    ['代码预览 token fallback 回退系统色', () => mutate(sources, 'fileCodePreview',
      "|| $r('app.color.desktop_surface_label_primary');",
      "|| $r('sys.color.font_primary');")],
    ['代码预览主题解析忽略应用外观', () => mutate(sources, 'fileCodePreview',
      "if (this.appearanceMode === 'light') { return false; }",
      "if (this.appearanceMode === 'none') { return false; }")],
    ['代码预览表面未绑定 darkCode 主题', () => mutate(sources, 'fileCodePreview',
      'WithTheme({ colorMode: this.darkCode ? ThemeColorMode.DARK : ThemeColorMode.LIGHT }) {',
      'WithTheme({ colorMode: ThemeColorMode.SYSTEM }) {')],
    ['代码预览只读提示行高回退裸值 20', () => mutate(sources, 'fileCodePreview',
      '.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE)',
      '.fontSize(Fs.CAPTION).lineHeight(20)')],
    ['代码预览只读提示行高误用 BADGE_LINE', () => mutate(sources, 'fileCodePreview',
      '.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE)',
      '.fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)')],
    ['代码预览丢失 SMALL_LINE 导入', () => mutate(sources, 'fileCodePreview',
      "import { DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';\n", '')],
    ['代码预览只读提示回退三级色', () => mutate(sources, 'fileCodePreview',
      ".fontColor($r('app.color.desktop_surface_label_secondary')).padding({ left: 16, right: 16, bottom: 8 })\n        }\n        if (this.copyFailed)",
      ".fontColor($r('app.color.desktop_surface_label_tertiary')).padding({ left: 16, right: 16, bottom: 8 })\n        }\n        if (this.copyFailed)")],
    ['代码预览漏挂只读提示', () => mutate(sources, 'fileCodePreview',
      '        this.Toolbar()\n        this.ReadOnlyNotices()\n',
      '        this.Toolbar()\n')],
    ['代码预览漏掉复制失败只读提示', () => mutate(sources, 'fileCodePreview',
      ".key('desktopFileCodeNoticeCopyFailed')", ".key('desktopFileCodeNoticeCopyFail')")],
    ['代码预览选区上限提示重复挂 FindPanel', () => mutate(sources, 'fileCodePreview',
      "          if (this.selectionCopyState === 'copied') {",
      "          if (this.selectionLimited) { Text($r('app.string.desktop_source_find_selection_limited')) }\n          if (this.selectionCopyState === 'copied') {")],
    ['代码预览部分加载提示重复挂 FindPanel', () => mutate(sources, 'fileCodePreview',
      "if (this.findTruncated) { return $r('app.string.desktop_source_find_limited'); }",
      "if (this.findTruncated) { return $r('app.string.desktop_source_find_limited'); }\n    if (this.hasMore) { return $r('app.string.desktop_source_find_partial'); }")],
  ];

  const failures = [];
  const original = judge(sources);
  if (original.length > 0) {
    failures.push('基线源码未通过：' + original[0]);
  }
  for (const [name, run] of arms) {
    let mutated;
    try {
      mutated = run();
    } catch (err) {
      failures.push(`变异体未生效（锚点漂移）：${name}（${err.message}）`);
      continue;
    }
    const result = judge(mutated);
    if (result.length === 0) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  return { failures, count: arms.length };
}

function runMain() {
  const sources = loadSources(ROOT);
  const problems = judge(sources);
  if (problems.length === 0) {
    console.log('✓ 文件预览字号三档 / 搜索工具钮交互态 / 快捷键面板 -48 与成功态令牌检查通过');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 检查失败：${problems.length} 项`);
  return 1;
}

function runSelfTest() {
  const sources = loadSources(ROOT);
  const { failures, count } = selfTest(sources);
  if (failures.length === 0) {
    console.log(`✓ 自检通过：${count} 个变异体全部判红`);
    return 0;
  }
  for (const failure of failures) console.log('✗ ' + failure);
  console.log(`✗ 自检失败：${failures.length} 项`);
  return 2;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.includes('--self-test')) {
    process.exit(runSelfTest());
  }
  process.exit(runMain());
}
