#!/usr/bin/env node
/** 手机待答卡：检查视图接线，在内存中执行实际 ArkTS 草稿和提交逻辑。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../phone/src/main/' + file, import.meta.url), 'utf8');
const shell = read('ets/mobile/MobileShell.ets');
const card = read('ets/mobile/MobileQuestionCard.ets');
const strings = JSON.parse(read('resources/base/element/mobile_question.json')).string;

function checkView(page, component) {
  const pending = page.match(/^  PendingCard\(item: PendingItem\) \{[\s\S]*?^  \}/m)?.[0] ?? '';
  const row = page.match(/^  ConversationRowItem\(row: ConversationRow\) \{[\s\S]*?^  \}/m)?.[0] ?? '';
  assert.match(row, /this\.PendingCard\(row\.pending\)/, '会话行必须挂载待答卡');
  assert.match(pending, /this\.decidePending\(item, false\)/);
  assert.match(pending, /this\.decidePending\(item, true\)/);
  assert.match(pending, /MobileQuestionCard\(\{/);
  assert.match(pending, /draft: questionDraftFor\(item\)/);
  assert.match(pending, /choices: item\.choices,/);
  assert.match(pending, /multiSelect: item\.multiSelect,/);
  assert.match(pending, /allowFreeText: item\.allowFreeText,/);
  assert.match(pending, /return this\.hub\.answerQuestion\(item\.id, selected, custom\)/);
  const conversation = page.match(/^  ConversationView\(\) \{[\s\S]*?^  \}/m)?.[0] ?? '';
  // 取出实际分支条件。加载中和空态均不能覆盖已有审批或提问。
  const branches = conversation.match(/if\s*\(([^\n]+)\)\s*\{\s*LoadingProgress\(\)[\s\S]*?\}\s*else if\s*\(([^\n]+)\)\s*\{\s*Column\([\s\S]*?\}\s*else\s*\{\s*List\([\s\S]*?LazyForEach\(this\.conversationRowSource,/);
  assert(branches, '详情需区分历史加载、空态和会话列表');
  const visible = runInNewContext('(function () { if (' + branches[1] + ') return "loading"; if (' +
    branches[2] + ') return "empty"; return "list"; })');
  for (const historyLoading of [true, false, undefined]) {
    for (const trajectory of [[], [{}]]) {
      for (const waiting of [[], [{ kind: 'approval' }], [{ kind: 'question' }]]) {
        const expected = waiting.length || trajectory.length ? 'list' : historyLoading ? 'loading' : 'empty';
        assert.equal(visible.call({ snap: { historyLoading, trajectory }, pendingForSelected: () => waiting }),
          expected, '有轨迹或待处理卡时直接展示列表，仅空会话区分加载和空态');
      }
    }
  }
  assert.match(component, /ForEach\(this\.choices,/, '全部选项可见');
  assert.match(component, /this\.draft\.toggle\(choice\.id, this\.multiSelect\)/);
  assert.match(component, /if \(this\.allowFreeText\) \{\s+TextArea\(/);
  assert.match(component, /this\.draft\.custom = text/);
  assert.match(component, /this\.draft\.submit\(this\.sendAnswer\)/);
  assert.match(component, /if \(this\.draft\.failed\)/);
  const names = new Set(strings.filter(entry => entry.value.trim()).map(entry => entry.name));
  for (const [, name] of component.matchAll(/\$r\('app\.string\.(\w+)'\)/g)) {
    assert(names.has(name), '缺失文案 ' + name);
  }
}

async function checkDraft(source) {
  const model = source.slice(source.indexOf('export class MobileQuestionDraft'), source.indexOf('@Component'));
  const draftFor = runInNewContext(stripTypeScriptTypes(model.replaceAll('export ', '')) + '\nquestionDraftFor');
  const item = { id: 'event#question' };
  const draft = draftFor(item);
  assert.equal(draftFor(item), draft, '同一待答滚出后保留草稿');
  assert.notEqual(draftFor({ id: item.id }), draft, '不同请求间隔离');
  draft.custom = '   ';
  let calls = 0;
  await draft.submit(async () => { calls++; return true; });
  assert.equal(calls, 0, '禁止空白提交');
  draft.toggle('first', false);
  draft.toggle('fourth', false);
  assert.deepEqual([...draft.selected], ['fourth'], '单选互斥');
  draft.toggle('fourth', false);
  assert.equal(draft.canSubmit(), false);
  draft.toggle('first', true);
  draft.toggle('second', true);
  draft.toggle('fourth', true);
  draft.toggle('second', true);
  assert.deepEqual([...draft.selected], ['first', 'fourth'], '多选可取消其中一项');

  draft.custom = '  补充  ';
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const send = () => { calls++; return response; };
  const saving = draft.submit(send);
  draft.toggle('second', true);
  const duplicate = draft.submit(send);
  finish(false);
  await Promise.all([saving, duplicate]);
  assert.equal(calls, 1, '提交中防重');
  assert.equal(draft.failed, true);
  assert.equal(draft.canSubmit(), true);
  await draft.submit(async () => { throw Error('offline'); });
  assert.equal(draft.failed, true);
  assert.deepEqual([...draft.selected], ['first', 'fourth']);
  assert.equal(draft.custom, '  补充  ', '失败保留原始输入');
  const answers = [];
  const success = async (selected, custom) => {
    answers.push({ selected: [...selected], custom });
    return true;
  };
  await draft.submit(success);
  await draft.submit(success);
  assert.equal(draft.failed, false);
  assert.equal(draft.canSubmit(), false, '成功后卡片移除前防重');
  const free = draftFor({ id: 'event#free' });
  free.custom = '没有选项';
  await free.submit(success);
  assert.deepEqual(answers, [
    { selected: ['first', 'fourth'], custom: '补充' },
    { selected: [], custom: '没有选项' }
  ]);
}

checkView(shell, card);
await checkDraft(card);
if (process.argv.includes('--self-test')) {
  assert.throws(() => checkView(shell.replace('this.PendingCard(row.pending)', ''), card), assert.AssertionError);
  const missing = shell.replace('this.decidePending(item, true);', '') + '\n  this.decidePending(item, true);';
  assert.throws(() => checkView(missing, card), assert.AssertionError, '其他位置的同名调用不能冒充审批按钮');
  assert.throws(() => checkView(shell, card.replace('ForEach(this.choices,', 'ForEach(this.choices.slice(0, 3),')));
  assert.throws(() => checkView(shell, card.replace('TextArea(', 'Text(')));
  for (const guard of ['if (this.snap.historyLoading === true && ', 'else if (']) {
    const prefix = guard + 'this.snap.trajectory.length === 0';
    const mutant = shell.replace(prefix + ' && this.pendingForSelected().length === 0)', prefix + ')');
    assert.notEqual(mutant, shell, '未命中待答保护条件');
    assert.throws(() => checkView(mutant, card), assert.AssertionError);
  }
  assert.throws(() => checkView(shell.replace('if (this.snap.historyLoading === true && this.snap.trajectory', 'if (false && this.snap.trajectory'), card), assert.AssertionError);
  await assert.rejects(checkDraft(card.replace('multi ?', 'false ?')), assert.AssertionError);
  await assert.rejects(checkDraft(card.replace('!this.submitting &&', '')), assert.AssertionError);
  await assert.rejects(checkDraft(card.replace('this.failed = true;', "this.custom = ''; this.failed = true;")), assert.AssertionError);
}
console.log('PASS 手机待答卡：完整选项、多选、自由输入、提交防重、失败保留、空轨迹可见');
