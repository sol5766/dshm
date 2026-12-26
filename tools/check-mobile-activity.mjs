#!/usr/bin/env node
/** 执行手机活动标题和详情的生产函数。输入仅为合成事件，不运行任何工具或命令。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const helpers = read('phone/src/main/ets/mobile/MobileHelpers.ets');
const trajectory = read('appstate/src/main/ets/model/Trajectory.ets');
const tools = read('appstate/src/main/ets/model/ToolPresentation.ets');
const present = read('appstate/src/main/ets/model/Present.ets');
const json = read('connection/src/main/ets/protocol/JsonValue.ets');
const strings = JSON.parse(read('phone/src/main/resources/base/element/chat_activity.json')).string;
const labels = new Map(strings.map(({ name, value }) => ['app.string.' + name, value]));
assert.equal(labels.size, strings.length, '活动文案标识不得重名');

function functions(source, names) {
  return names.map(name => {
    const start = source.indexOf('function ' + name + '(');
    const end = source.indexOf('\n}', start);
    assert(start >= 0 && end > start, '找不到函数 ' + name);
    return source.slice(start, end + 2);
  }).join('\n');
}
function enumOf(source, name) {
  const start = source.indexOf('export enum ' + name + ' {');
  const block = source.slice(start, source.indexOf('\n}', start));
  return Object.fromEntries([...block.matchAll(/(\w+)\s*=\s*'([^']+)'/g)].map(m => [m[1], m[2]]));
}
const deps = [
  functions(trajectory, ['makeItem']),
  functions(tools, ['toolKindOf']),
  functions(present, ['formatBytes', 'formatDuration', 'toolStateLabel']),
  functions(json, ['parseJson', 'getString', 'getArray', 'getField', 'isRecord', 'isStringArray', 'toStringArray'])
].join('\n');
function verify(source) {
  const activity = functions(source, ['isCommandTool', 'activityLine', 'commandLine', 'activityVerb',
    'activitySummary', 'activityDetail']);
  const { makeItem, isCommandTool, activitySummary, activityDetail } = runInNewContext(
    stripTypeScriptTypes(deps + '\n' + activity) + '\n({ makeItem, isCommandTool, activitySummary, activityDetail })', {
      ToolKind: enumOf(tools, 'ToolKind'), ToolState: enumOf(trajectory, 'ToolState'),
      TrajectoryKind: enumOf(trajectory, 'TrajectoryKind'), Speaker: enumOf(trajectory, 'Speaker'),
      $r: key => key, localized: (_, key) => {
        assert.ok(labels.get(key), '缺失文案 ' + key);
        return labels.get(key);
      }
    });
  const tool = args => ({ ...makeItem('t', 'tool', 0), toolName: 'Bash', toolState: 'success', toolArgs: args });
  for (const [args, title] of [
    ['pwd', 'pwd'], ['{"command":"echo \\"ok\\"","extra":true}', 'echo "ok"'],
    ['{"cmd":"first\\nsecond"}', 'first second'], ['{"line":"git status"}', 'git status'],
    ['{"command":["git","status"]}', 'git status'], ['{"other":"hidden"}', 'Bash'],
    ['   {"command":', 'Bash'], ['["raw"]', 'Bash'], ['{"cmd":"' + 'x'.repeat(9000) + '"}', 'Bash']
  ]) {
    assert.equal(activitySummary(tool(args)), '已运行 ' + title);
  }
  const long = activitySummary(tool('a'.repeat(127) + '🌈' + 'b'.repeat(1000)));
  assert.ok(long.length <= 134 && long.endsWith('…') && long.isWellFormed());
  for (const [state, command, call, status] of [
    ['pending', '等待运行', '等待调用', '等待'], ['running', '正在运行', '正在调用', '运行中'],
    ['success', '已运行', '已调用', '成功'], ['failed', '运行失败', '调用失败', '失败'],
    ['rejected', '已拒绝运行', '已拒绝调用', '被拒']
  ]) {
    const item = { ...tool('{"cmd":"pwd"}'), toolName: 'run_command', toolState: state };
    assert.ok(isCommandTool(item));
    assert.equal(activitySummary(item), command + ' pwd');
    assert.ok(activityDetail(item).includes(status));
    item.toolName = 'read_file';
    assert.ok(!isCommandTool(item));
    assert.equal(activitySummary(item), call + ' read_file');
  }
  const raw = '{"command":"echo test","args":[1,2]}';
  const output = 'x\n'.repeat(240) + '末行';
  const item = { ...tool(raw), toolOutput: output, body: output, elapsedMs: 1500 };
  const detail = activityDetail(item);
  assert.ok(detail.includes('参数\n' + raw) && detail.includes('输出\n' + output));
  assert.equal(detail.split(output).length, 2, '重复投影的输出只出现一次');
  assert.ok(detail.includes('1.5 s'));
  const collapsed = { ...item };
  for (const field of ['body', 'toolOutput']) {
    Object.defineProperty(collapsed, field, { get() { assert.fail('折叠摘要读取了 ' + field); } });
  }
  assert.equal(activitySummary(collapsed), '已运行 echo test');
  const agent = { ...makeItem('1', 'subagent', 0), title: '调查', subagentName: '分析员', progress: '完成' };
  assert.equal(activitySummary(agent), '智能体已更新 · 调查');
  assert.equal(activityDetail(agent), '调查\n\n分析员\n\n完成');
  const job = { ...makeItem('2', 'job', 0), title: '任务清单', progress: '任务清单', body: '甲\n乙', percent: 50 };
  assert.equal(activitySummary(job), '任务清单');
  assert.equal(activitySummary({ ...job, title: '[完成] 校验' }), '[完成] 校验');
  assert.equal(activityDetail(job), '任务清单\n\n甲\n乙\n\n50%');
  const file = { ...makeItem('3', 'deliverable', 0), fileName: '/test/file', fileSize: 2048, progress: '说明' };
  assert.equal(activitySummary(file), '/test/file');
  assert.equal(activityDetail(file), '/test/file\n\n说明\n\n2.0 KB');
  const goal = { ...makeItem('4', 'goal', 0), title: '目标\n名称', progress: '执行中' };
  assert.equal(activitySummary(goal), '目标已更新 · 目标 名称');
  assert.ok(activityDetail(goal).includes('目标\n名称'));
}
verify(helpers);
if (process.argv.includes('--self-test')) {
  for (const [from, replacement] of [
    ["'cmd', 'line'", "'cmd'"], ['args.length > 8192', 'false'],
    ['state === ToolState.REJECTED', 'false'], ['item.toolOutput.length > 0', 'false'],
    ['item.toolArgs.length > 0', 'false'], ['item.subagentName, item.fileName', 'item.subagentName'],
    ['item.percent >= 0', 'false'], ['activityVerb(item.toolState, command)', 'activityVerb(item.toolState, false)']
  ]) {
    const mutant = helpers.replace(from, replacement);
    assert.notEqual(mutant, helpers);
    assert.throws(() => verify(mutant), assert.AssertionError, '漏检回归 ' + from);
  }
}
console.log('PASS 手机活动摘要、五种执行状态、原始参数和完整输出、智能体、任务、交付物及目标');
