#!/usr/bin/env node
/** 直接运行共享解析器和手机视图的块更新逻辑。自检只在内存中注入回归。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const model = read('appstate/src/main/ets/model/Markdown.ets');
const source = read('phone/src/main/ets/mobile/MarkdownView.ets');
// strip 模式不转换 TS 枚举，取实际 MdBlockKind 值给同一份解析器使用。
const kinds = model.match(/export enum MdBlockKind \{([^}]+)\}/)[1];
const MdBlockKind = Object.fromEntries([...kinds.matchAll(/(\w+) = '([^']+)'/g)].map(m => [m[1], m[2]]));
const parser = model.slice(model.indexOf('function span(')).replaceAll('export ', '');
const parseMarkdown = runInNewContext(stripTypeScriptTypes(parser) + '\nparseMarkdown', { MdBlockKind });

function verify(view) {
  assert.match(view, /@Prop text: string/);
  assert.match(view, /ForEach\(this\.blocksFor\(this\.text\),/);
  assert.doesNotMatch(view, /@State\s+private blocks|@Watch\('onTextChanged'\)|aboutToAppear\(/);
  const methods = view.slice(view.indexOf('  private parsedText:'), view.indexOf('  build()'));
  let parses = 0;
  const create = runInNewContext(stripTypeScriptTypes('() => new class {\n' + methods + '\n}'), {
    parseMarkdown(text) { parses++; return parseMarkdown(text); }
  });
  const state = create();
  Object.assign(state, { text: '普通段落\n\n普通段落', bodySize: 15, codeSize: 13,
    textColor: '#12151B', secondaryColor: '#5B6475', muted: false });
  const first = state.blocksFor(state.text);
  assert.equal(first.length, 2);
  assert.equal(state.blockVersions.length, 0, '首次挂载无需填充版本表');
  assert.equal(state.blocksFor(state.text), first, '相同正文复用当前视图解析结果');
  assert.equal(parses, 1);
  const another = create();
  assert.notEqual(another.blocksFor(state.text), first, '不同视图不共享可变块');
  assert.equal(parses, 2);
  const keys = () => Array.from(state.blocks, (_, index) => state.blockKey(index));
  function update(text) {
    state.text = text;
    const blocks = state.blocksFor(text);
    assert.equal(blocks, state.blocks);
    assert.ok(!state.blockVersions.length || state.blockVersions.length === blocks.length, '版本表仅保留当前块');
    return keys();
  }

  const initial = keys();
  assert.notEqual(initial[0], initial[1], '相同段落也要有独立键');
  const appended = update(state.text + '追加');
  assert.equal(appended[0], initial[0], '追加时前段复用');
  assert.notEqual(appended[1], initial[1], '追加时尾段更新');
  assert.deepEqual(update(state.text), appended);
  state.bodySize++;
  assert.notEqual(keys()[0], appended[0]);
  const resized = keys();
  state.codeSize++;
  assert.notEqual(keys()[0], resized[0]);
  state.textColor = '#F4F5F7';
  state.secondaryColor = '#A0A6B2';
  assert.equal(state.bodyColor(), '#F4F5F7');
  state.muted = true;
  assert.equal(state.bodyColor(), '#A0A6B2');
  update(state.text);
  assert.equal(parses, 3, '字号和配色切换不重复解析正文');
  for (const [before, after] of [
    ['甲', '乙'], ['**甲**', '~~甲~~'], ['[站点](https://a.test)', '[站点](https://b.test)'],
    ['# 标题', '## 标题'], ['正文', '> 正文'], ['1. 列表', '2. 列表'],
    ['~~~js\nx', '~~~js\nx\n~~~'], ['~~~js\nx\n~~~', '~~~ts\nx\n~~~']
  ]) {
    assert.notEqual(update(before)[0], update(after)[0], '更新块键：' + before);
  }
  const longKey = update('~~~ts\n' + 'x'.repeat(65536) + '\n~~~')[0];
  assert.ok(longKey.length < 64);
  assert.doesNotMatch(methods, /charCodeAt|codePointAt/, '生成块键不再逐字扫描正文');
  assert.match(view, /=> this\.blockKey\(index\)/);

  update('# 标题\n\n段落\n\n- 列表\n\n> 引用\n\n\\*原文\\*');
  assert.equal(state.blocks.length, 5);
  assert.ok(state.blocks.every(block => state.isPlainText(block)));
  assert.equal(state.blocks[4].spans[0].text, '*原文*');
  const plain = view.match(/if \(this\.isPlainText\(block\)\) \{([\s\S]*?)\} else \{/)[1];
  for (const attr of ['Text(block.spans[0].text)', '.fontSize(size)', '.fontWeight(weight)', '.fontColor(color)',
    '.lineHeight(size * 1.55)', ".width('100%')", '.textAlign(TextAlign.Start)', '.copyOption(CopyOptions.LocalDevice)']) {
    assert.ok(plain.includes(attr), '普通文本保留 ' + attr);
  }
  assert.doesNotMatch(plain, /(?:Span|ForEach|onClick)\(/);
  for (const text of ['**加粗**', '*斜体*', '~~删除~~', '[链接](https://example.test)', '\x60代码\x60', '混合 **样式**']) {
    update(text);
    assert.equal(state.isPlainText(state.blocks[0]), false, '保留富文本：' + text);
  }
  assert.match(view, /this\.richTextBlock\(block, size, weight, color\)/);
  assert.match(view, /this\.openLink\(sp\.href\)/);
  const list = view.match(/  listRow\(block: MdBlock\) \{([\s\S]+?)\n  \}/)[1];
  assert.match(list, /Row\(\{ space: 8 \}\)/);
  assert.match(list, /Text\(block\.marker\)[\s\S]*\.width\(24\)\s*this\.inlineText\(block,/);
  assert.doesNotMatch(list, /Column\(/, '列表项正文直接参与行布局');
  const rich = view.match(/  richTextBlock\([^\n]+\{([\s\S]+?)\n  \}/)[1];
  for (const part of [plain, rich]) {
    assert.match(part, /\.layoutWeight\(block\.kind === MdBlockKind\.LIST_ITEM \? 1 : 0\)/);
    assert.match(part, /\.copyOption\(CopyOptions\.LocalDevice\)/);
  }
  const branches = rich.split(/}\s*else\s*{/);
  assert.equal(branches.length, 2, '富文本片段区分链接与普通样式');
  assert.match(branches[0], /if \(sp\.href\.length > 0\)/);
  const linkedSpan = branches[0].slice(branches[0].indexOf('Span(sp.text)'));
  const styledSpan = branches[1].slice(branches[1].indexOf('Span(sp.text)'), branches[1].indexOf(', (sp: MdSpan'));
  assert.match(linkedSpan, /\.onClick\(\(\) => \{\s*this\.openLink\(sp\.href\);\s*\}\)/);
  assert.doesNotMatch(styledSpan, /\.onClick\(|openLink\(/, '普通样式片段不注册点击回调');
  for (const attr of ['.fontSize(sp.code ? this.inlineCodeSize(size) : size)',
    '.fontWeight(sp.bold ? FontWeight.Bold : weight)', '.fontStyle(sp.italic ? FontStyle.Italic : FontStyle.Normal)',
    ".fontFamily(sp.code ? 'monospace' : '')"]) {
    assert.ok(linkedSpan.includes(attr), '链接片段保留 ' + attr);
    assert.ok(styledSpan.includes(attr), '普通样式片段保留 ' + attr);
  }
  assert.match(linkedSpan, /\.fontColor\(this\.accentColor\)/);
  assert.match(linkedSpan, /\.decoration\(\{\s*type: sp\.strike \? TextDecorationType\.LineThrough : TextDecorationType\.Underline,\s*color: this\.accentColor\s*\}\)/);
  assert.match(styledSpan, /\.fontColor\(sp\.code \? this\.accentColor : color\)/);
  assert.match(styledSpan, /\.decoration\(\{\s*type: sp\.strike \? TextDecorationType\.LineThrough : TextDecorationType\.None,\s*color: color\s*\}\)/);
  update('- 普通\n- [链接](https://example.test)');
  assert.equal(state.blocks[0].kind, MdBlockKind.LIST_ITEM);
  assert.ok(state.isPlainText(state.blocks[0]));
  assert.equal(state.blocks[1].spans[0].href, 'https://example.test');
  assert.equal(state.isPlainText(state.blocks[1]), false);
  assert.deepEqual(update(''), []);
  assert.equal(state.blockVersions.length, 0);
  assert.equal(update('重新输入').length, 1);
  assert.equal(state.blocks[0].text, '重新输入');
}

verify(source);
if (process.argv.includes('--self-test')) {
  for (const [from, to] of [
    ['a.text === b.text', 'a.text.length === b.text.length'],
    ['a.closed === b.closed', 'true'],
    ['a.marker === b.marker', 'true'],
    ['span.href.length === 0', 'true'],
    ['Text(block.spans[0].text)', 'Text(block.text)'],
    ['(this.blockVersions[i] ?? 0) : this.textVersion', 'this.textVersion : this.textVersion'],
    ['text === this.parsedText', 'false'],
    ['this.blocks.length > 0', 'true'],
    ['this.blocksFor(this.text)', 'this.blocks'],
    ['.width(24)', '.width(24)\n      Column()'],
    ['.layoutWeight(block.kind === MdBlockKind.LIST_ITEM ? 1 : 0)', ''],
    [".fontFamily(sp.code ? 'monospace' : '')\n            .onClick(() => {\n              this.openLink(sp.href);\n            })",
      ".fontFamily(sp.code ? 'monospace' : '')"],
    [".fontFamily(sp.code ? 'monospace' : '')\n        }\n      }, (sp: MdSpan",
      ".fontFamily(sp.code ? 'monospace' : '')\n            .onClick(() => {})\n        }\n      }, (sp: MdSpan"]
  ]) {
    const mutant = source.replace(from, to);
    assert.notEqual(mutant, source, '变异未生效 ' + from);
    assert.throws(() => verify(mutant), assert.AssertionError, '未检出回归 ' + from);
  }
}
console.log('PASS 手机 Markdown 实例缓存、块键复用、等长替换、字号、配色、围栏、链接、仅链接片段点击、列表和复制');
