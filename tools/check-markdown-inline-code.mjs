// Execute the production inline span builders without a WebView or a device.
// Reference: dsh-client-ui-primitives .40 MarkdownText.module.css, 177–188 and 416–424.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../entry/src/main/ets/view/MarkdownRenderer.ets', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../platform/src/main/ets/ui/Tokens.ets', import.meta.url), 'utf8');
const theme = readFileSync(new URL('../entry/src/main/ets/desktop/DesktopTheme.ets', import.meta.url), 'utf8');
const secondary = theme.match(/function desktopSecondaryFontSize\([^]*?\n\}/)?.[0];
assert.ok(secondary, 'missing desktop secondary scale');
const desktopSecondaryFontSize = runInNewContext(stripTypeScriptTypes(secondary + '\ndesktopSecondaryFontSize'));
const radius = Number(tokens.match(/export class Radius\s*\{[^}]*?static readonly S: number = (\d+);/)?.[1]);

/**
 * R1 行内代码契约（WebUI `MarkdownText.module.css:177-188` / compact `:416-424`）：
 * 标准 `padding: 0 5px`、compact `0 3px`、`0.5px solid --dsw-alias-border-l1` 发丝描边。
 * `Span`/`ContainerSpan` 的 `TextBackgroundStyle` 只有 color+radius（SDK 限制），无法表达
 * padding/border，按纪律记为「平台限制」；本断言钉死这条**记录**不得漂移或丢失（含判据不会被悄悄放宽）。
 */
function checkInlineCodeContract(text) {
  const end = text.indexOf('private inlineCodeStyle(');
  assert.ok(end > 0, 'missing inlineCodeStyle');
  const comment = text.slice(text.indexOf('行内代码药丸'), end);
  assert.ok(comment.length > 0, 'missing inline-code contract comment');
  for (const [re, label] of [
    [/padding:\s*0\s*5px/, 'standard padding 0 5px'],
    [/0\s*3px/, 'compact padding 0 3px'],
    [/0\.5px\s*solid/, '0.5px hairline'],
    [/--dsw-alias-border-l1/, 'border-l1 token'],
    [/平台限制/, 'platform-limitation marker'],
    [/Span/, 'Span limitation noted'],
    [/ContainerSpan/, 'ContainerSpan limitation noted'],
  ]) {
    assert.ok(re.test(comment), 'inline-code contract missing: ' + label);
  }
}

function check(text) {
  checkInlineCodeContract(text);
  const methods = ['inlineCodeSize', 'inlineCodeStyle', 'standardSpan', 'inlineFileMention',
    'textDelta', 'secondaryDelta', 'compactTextSize', 'inlineLineHeight', 'headingSize',
    'headingLineHeight', 'tableFontSize', 'tableLineHeight'].map(name => {
    const start = text.indexOf('  private ' + name + '(');
    const end = text.indexOf('\n  }', start);
    assert.ok(start >= 0 && end > start, 'missing inline builder ' + name);
    return text.slice(start, end + 4);
  }).join('\n');
  const constants = Object.fromEntries(Array.from(text.matchAll(
    /const (CODE_BASE_SIZE|INLINE_CODE_SCALE|INLINE_CODE_COMPACT_RADIUS|LINK_WEIGHT|STRONG_WEIGHT|HEADING[1-4]_(?:SIZE|LINE_HEIGHT)|(?:COMPACT|TABLE)_(?:TEXT_SIZE|FONT_SIZE|LINE_HEIGHT)): number = ([\d.]+);/g),
    m => [m[1], Number(m[2])]));
  const nodes = [];
  const capture = kind => value => {
    const node = { kind, value };
    nodes.push(node);
    const chain = new Proxy({}, { get: (_, name) => arg => { node[name] = arg; return chain; } });
    return chain;
  };
  const renderer = runInNewContext(stripTypeScriptTypes('class Markdown {\n' + methods + '\n} new Markdown()'), {
    ...constants, Span: capture('text'), ImageSpan: capture('image'), desktopMarkdownFileGlyph: path => path,
    desktopSecondaryFontSize, MdBlockKind: { HEADING: 'heading' }, Fs: { BODY: 16, SECONDARY: 14 },
    Radius: { S: radius }, FontWeight: { Normal: 400 }, FontStyle: { Normal: 0, Italic: 1 },
    TextDecorationType: { None: 0, LineThrough: 1 }, Color: { Transparent: 'none' },
    ImageSpanAlignment: { CENTER: 'center' }, $r: name => name,
  }, { timeout: 1000 });
  const actions = [];
  Object.assign(renderer, { codeFamily: 'monospace', bodyColor: () => 'body',
    activateMention: (_, path) => actions.push(path), openLink: href => actions.push(href) });
  // Cover every supported desktop font step, including the 14→15 secondary plateau.
  for (let body = 10; body <= 22; body++) {
    const small = body <= 14 ? body - 1 : Math.max(13, body - 2);
    renderer.typography = { textSize: body };
    for (const compact of [false, true]) {
      renderer.compact = compact;
      assert.equal(renderer.tableFontSize(), small, 'table type scale');
      assert.equal(renderer.tableLineHeight(), small + (compact ? 7 : 9), 'table line height');
      assert.equal(renderer.compactTextSize(), small, 'compact type scale');
      assert.equal(renderer.inlineLineHeight(compact ? small : body), compact ? small + 7 : body + 10);
      for (let level = 1; level <= 6; level++) {
        const size = renderer.headingSize(level);
        const height = renderer.headingLineHeight({ kind: 'heading', level });
        assert.equal(size, compact ? small : [21, 19, 18, 14, 14, 14][level - 1] + body - 14, 'heading type scale');
        assert.equal(height, compact ? small + 7 : [30, 28, 26, 24, 24, 24][level - 1] + body - 14, 'heading line height');
        assert.ok(height > size && height > renderer.inlineCodeSize(size, false), 'heading line clearance');
      }
    }
  }
  const sample = '前缀  工具.run(🚀) e\u0301\n尾部';
  const code = Object.freeze({ text: sample, code: true });
  for (const streaming of [false, true]) {
    for (const compact of [false, true]) {
      for (const codeSize of [10, 11, 16]) {
        Object.assign(renderer, { compact, streaming, typography: { textSize: 14, codeSize, codeFamily: '' } });
        for (const [size, table] of [[14, false], [21, false], [13, true], [18, false], [10, false]]) {
          const href = 'https://example.invalid/';
          nodes.length = 0;
          renderer.standardSpan(code, 600, size, table, href);
          assert.equal(nodes.length, 1, 'one selectable code span');
          const item = nodes[0];
          assert.equal(item.value, sample, 'unmodified source text');
          assert.equal(item.fontSize, compact ? size : size * 0.875, 'inline type scale');
          assert.equal(item.fontFamily, 'monospace', 'empty family uses code fallback');
          assert.equal(item.textBackgroundStyle.radius, compact ? 4 : 8, 'inline radius');
          assert.equal(item.textBackgroundStyle.color, 'app.color.desktop_markdown_inline_code');
          assert.equal(item.fontWeight, 500);
          assert.ok(!('letterSpacing' in item), 'spacing must not be applied between glyphs');
          item.onClick();
          assert.equal(actions.pop(), href);
        }
      }
    }
  }
  renderer.compact = false;
  renderer.typography = undefined;
  assert.deepEqual([renderer.headingSize(1), renderer.tableFontSize(), renderer.tableLineHeight(),
    renderer.compactTextSize()], [21, 13, 22, 13]);
  assert.equal(renderer.inlineCodeSize(16, false), 12, 'standalone fallback');
  assert.equal(renderer.inlineCodeSize(14, true), 11, 'standalone table fallback');
  renderer.typography = { textSize: 14, codeSize: 11, codeFamily: 'custom-mono', textFamily: 'custom-text' };
  nodes.length = 0;
  renderer.standardSpan({ ...code, bold: true, italic: true }, 600, 14, false, '');
  assert.deepEqual([nodes[0].fontFamily, nodes[0].fontWeight, nodes[0].fontStyle], ['custom-mono', 400, 0]);
  renderer.standardSpan({ text: sample, code: false, bold: true, italic: true }, 400, 14, false, '');
  assert.deepEqual([nodes[1].value, nodes[1].fontFamily, nodes[1].fontSize, nodes[1].fontWeight,
    nodes[1].fontStyle, nodes[1].textBackgroundStyle.color], [sample, 'custom-text', 14, 600, 1, 'none']);
  nodes.length = 0;
  renderer.inlineFileMention(code, 14, false, 'sample', '/fixture.md');
  assert.deepEqual(nodes.map(x => x.kind), ['image', 'text']);
  assert.equal(nodes[0].accessibilityLevel, 'no');
  assert.equal(nodes[1].accessibilityText, 'app.string.desktop_reply_file_mention_open', 'file accessibility');
  assert.equal(nodes[1].value, sample);
  assert.equal(nodes[1].fontSize, 12.25);
  assert.equal(nodes[1].fontWeight, 500);
  assert.equal(nodes[1].textBackgroundStyle.radius, 8);
  for (const node of nodes) { node.onClick(); assert.equal(actions.pop(), '/fixture.md'); }
}

check(source);
if (process.argv.includes('--self-test')) {
  for (const [before, after, error] of [
    ['const delta = this.textDelta();', 'const delta = this.textDelta() - 2;', /heading type scale/],
    ['TABLE_FONT_SIZE + this.secondaryDelta()', 'TABLE_FONT_SIZE + this.textDelta()', /table type scale/],
    ['COMPACT_TEXT_SIZE + this.secondaryDelta()', 'COMPACT_TEXT_SIZE + this.textDelta()', /compact type scale/],
    ['return base + this.secondaryDelta();', 'return base;', /table line height/],
    ['INLINE_CODE_SCALE: number = 0.875', 'INLINE_CODE_SCALE: number = 1', /inline type scale/],
    ['this.compact ? INLINE_CODE_COMPACT_RADIUS : Radius.S', 'Radius.S', /inline radius/],
    ['Span(span.text)\n      .fontSize(span.code ?', "Span(' ' + span.text)\n      .fontSize(span.code ?", /unmodified source text/],
    ['.accessibilityText($r(\'app.string.desktop_reply_file_mention_open\', path))', '', /file accessibility/],
    ['padding: 0 5px', 'padding: 0 6px', /standard padding 0 5px/],
    [/平台限制/g, '说明', /platform-limitation marker/],
  ]) {
    const changed = source.replace(before, after);
    assert.notEqual(changed, source, 'missing mutation anchor ' + before);
    assert.throws(() => check(changed), error);
  }
}
console.log('Markdown inline code contract passed.');
