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
  const methods = view.slice(view.indexOf('@State private blocks:'), view.indexOf('  build()')).replace('@State ', '');
  const state = runInNewContext(stripTypeScriptTypes('new class {\n' + methods + '\n}'), { parseMarkdown });
  Object.assign(state, { text: '普通段落\n\n普通段落', bodySize: 15, codeSize: 13 });
  state.aboutToAppear();
  const keys = () => Array.from(state.blocks, (_, index) => state.blockKey(index));
  function update(text) {
    state.text = text;
    state.onTextChanged();
    assert.equal(state.blockVersions.length, state.blocks.length, '版本表仅保留当前块');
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
  assert.deepEqual(update(''), []);
}

verify(source);
if (process.argv.includes('--self-test')) {
  for (const [from, to] of [
    ['a.text === b.text', 'a.text.length === b.text.length'],
    ['a.closed === b.closed', 'true'],
    ['a.marker === b.marker', 'true'],
    ['span.href.length === 0', 'true'],
    ['Text(block.spans[0].text)', 'Text(block.text)'],
    ['this.blockVersions[i] : this.textVersion', 'this.textVersion : this.textVersion']
  ]) {
    assert.throws(() => verify(source.replace(from, to)), assert.AssertionError, '未检出回归：' + from);
  }
}
console.log('PASS 手机 Markdown 块键复用、等长替换、字号、围栏、链接和普通文本分支');
