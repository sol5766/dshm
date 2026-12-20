#!/usr/bin/env node
/**
 * ProcessPane 组头字符串 / 状态语义 / liveToolDetail 归一化门禁（2026-12-16 第 3 轮任务 3）。
 *
 * WebUI 真源：
 *   · dsh-client-ui-chat/src/client/locale.ts:8-54（中） / :237-283（英） / :183,412（separator）
 *   · dsh-client-ui-chat/src/client/chat/step-process.ts:28-60（processTitle / thinkingTitle）
 *   · dsh-client-ui-chat/src/client/conversation-nodes/process-activity.ts:25-128（160 字素 liveToolDetail）
 *   · dsh-client-ui-chat/src/client/chat/ChatGroupSeat.tsx:106-119（closed / running / thinking / preparing）
 *   · ChatGroupSeat.module.css:70-96（focus-visible 切箭头）、:102-107（组体 max-height 400 / 滚动）
 *
 * 用法：
 *   node tools/check-process-strings.mjs              # 检查
 *   node tools/check-process-strings.mjs --self-test  # 注入式自检（每条断言均有会判红的变异体）
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROCESS = 'entry/src/main/ets/desktop/DesktopProcessPane.ets';
const BASE = 'entry/src/main/resources/base/element/string.json';
const EN = 'entry/src/main/resources/en_US/element/string.json';

// key, 中文（locale.ts:8-54）, 英文（locale.ts:237-283）, WebUI 源键
const PROCESS_STRINGS = [
  ['desktop_process_thinking', '正在分析请求', 'Analyzing the request', 'message.stepProcess.thinking'],
  ['desktop_process_thinking_next', '%1$s，正在思考下一步', '%1$s, thinking about the next step', 'message.stepProcess.thinkingNext'],
  ['desktop_process_live_read', '正在读取文件', 'Reading files', 'message.stepProcess.read'],
  ['desktop_process_live_read_image', '正在读取图片', 'Reading images', 'message.stepProcess.readImage'],
  ['desktop_process_live_write', '正在写入文件', 'Writing files', 'message.stepProcess.write'],
  ['desktop_process_live_search', '正在搜索代码', 'Searching code', 'message.stepProcess.search'],
  ['desktop_process_live_edit', '正在编辑文件', 'Editing files', 'message.stepProcess.edit'],
  ['desktop_process_live_commands', '正在运行命令', 'Running commands', 'message.stepProcess.commands'],
  ['desktop_process_live_code', '正在运行代码', 'Running code', 'message.stepProcess.code'],
  ['desktop_process_live_web_search', '正在搜索网页', 'Searching the web', 'message.stepProcess.webSearch'],
  ['desktop_process_live_web_fetch', '正在访问网页', 'Visiting web pages', 'message.stepProcess.webFetch'],
  ['desktop_process_live_subagents', '正在协调子智能体', 'Coordinating subagents', 'message.stepProcess.subagents'],
  ['desktop_process_live_plan', '正在更新计划', 'Updating the plan', 'message.stepProcess.plan'],
  ['desktop_process_live_questions', '等待你的操作', 'Waiting for your action', 'message.stepProcess.questions'],
  ['desktop_process_live_tools', '正在调用工具', 'Calling tools', 'message.stepProcess.tools'],
  ['desktop_process_prepare_read', '准备读取文件', 'Preparing to read files', 'message.stepProcess.prepare.read'],
  ['desktop_process_prepare_read_image', '准备读取图片', 'Preparing to read images', 'message.stepProcess.prepare.readImage'],
  ['desktop_process_prepare_write', '准备写入文件', 'Preparing to write files', 'message.stepProcess.prepare.write'],
  ['desktop_process_prepare_search', '准备搜索代码', 'Preparing to search code', 'message.stepProcess.prepare.search'],
  ['desktop_process_prepare_edit', '准备编辑文件', 'Preparing to edit files', 'message.stepProcess.prepare.edit'],
  ['desktop_process_prepare_commands', '准备运行命令', 'Preparing to run commands', 'message.stepProcess.prepare.commands'],
  ['desktop_process_prepare_code', '准备运行代码', 'Preparing to run code', 'message.stepProcess.prepare.code'],
  ['desktop_process_prepare_web_search', '准备搜索网页', 'Preparing to search the web', 'message.stepProcess.prepare.webSearch'],
  ['desktop_process_prepare_web_fetch', '准备访问网页', 'Preparing to visit web pages', 'message.stepProcess.prepare.webFetch'],
  ['desktop_process_prepare_subagents', '准备协调子智能体', 'Preparing to coordinate subagents', 'message.stepProcess.prepare.subagents'],
  ['desktop_process_prepare_plan', '准备更新计划', 'Preparing to update the plan', 'message.stepProcess.prepare.plan'],
  ['desktop_process_prepare_questions', '准备提问', 'Preparing questions', 'message.stepProcess.prepare.questions'],
  ['desktop_process_prepare_tools', '准备调用工具', 'Preparing tool calls', 'message.stepProcess.prepare.tools'],
  ['desktop_process_done_thinking', '已完成分析', 'Analysis completed', 'message.stepProcess.done.thinking'],
  ['desktop_process_done_read', '已读取文件', 'Read files', 'message.stepProcess.done.read'],
  ['desktop_process_done_read_image', '已读取图片', 'Read images', 'message.stepProcess.done.readImage'],
  ['desktop_process_done_write', '已写入文件', 'Wrote files', 'message.stepProcess.done.write'],
  ['desktop_process_done_search', '已搜索代码', 'Searched code', 'message.stepProcess.done.search'],
  ['desktop_process_done_edit', '修改了文件', 'Edited files', 'message.stepProcess.done.edit'],
  ['desktop_process_done_commands', '执行了命令', 'Ran commands', 'message.stepProcess.done.commands'],
  ['desktop_process_done_code', '运行了代码', 'Ran code', 'message.stepProcess.done.code'],
  ['desktop_process_done_web_search', '已搜索网页', 'Searched the web', 'message.stepProcess.done.webSearch'],
  ['desktop_process_done_web_fetch', '已访问网页', 'Visited web pages', 'message.stepProcess.done.webFetch'],
  ['desktop_process_done_subagents', '已协调子智能体', 'Coordinated subagents', 'message.stepProcess.done.subagents'],
  ['desktop_process_done_plan', '更新了计划', 'Updated the plan', 'message.stepProcess.done.plan'],
  ['desktop_process_done_questions', '向用户提出了问题', 'Asked questions', 'message.stepProcess.done.questions'],
  ['desktop_process_done_tools', '已调用工具', 'Called tools', 'message.stepProcess.done.tools'],
  ['desktop_process_done_context', '已注入上下文', 'Injected context', 'message.stepProcess.done.context'],
  ['desktop_process_join_two', '%1$s并%2$s', '%1$s and %2$s', 'message.stepProcess.joinTwo'],
  ['desktop_process_comma', '，', ', ', 'message.stepProcess.comma'],
  ['desktop_process_shared_prefix', '已', '', 'message.stepProcess.sharedPrefix'],
  ['desktop_process_more', '%1$s等', '%1$s, etc.', 'message.stepProcess.more'],
  ['desktop_process_separator', ' · ', ' · ', 'message.turnProcess.separator']
];

const PRESERVED_STRINGS = [
  ['desktop_process_arguments', '参数', 'Arguments'],
  ['desktop_process_result', '结果', 'Result'],
  ['desktop_process_truncated', '内容较长，已截断', 'Output is long and has been truncated'],
  ['desktop_process_open_file', '在侧边栏打开文件', 'Open the file in the sidebar'],
  ['desktop_process_group_edited', '修改了文件', 'Edited files']
];

const LIVE_KINDS = ['read', 'read_image', 'write', 'search', 'edit', 'commands', 'code', 'web_search', 'web_fetch',
  'subagents', 'plan', 'questions', 'tools'];
const DONE_KINDS = ['thinking', 'read', 'read_image', 'write', 'search', 'edit', 'commands', 'code', 'web_search',
  'web_fetch', 'subagents', 'plan', 'questions', 'tools', 'context'];

function sliceFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) { return ''; }
  const end = source.indexOf('\n}\n', start);
  return end < 0 ? '' : source.slice(start, end + 3);
}

/** 把纯函数源码里的简单 ArkTS 类型标注剥掉，在 Node 中直接验证行为。 */
function stripTypes(code) {
  return code
    .replace(/:\s*Map<string,\s*number>/g, '')
    .replace(/:\s*Object\s*\|\s*undefined/g, '')
    .replace(/:\s*Array<\[ResourceColor,\s*number\]>/g, '')
    .replace(/:\s*(?:string|boolean|number|Object)(?:\[\])?/g, '')
    .replace(/\s+as\s+(?:Object\[\]|Object|string|number|boolean)(?![A-Za-z0-9_$\[])/g, '');
}

function resourceDirectoryNames(directory) {
  const names = new Set();
  for (const file of readdirSync(directory)) {
    if (!file.endsWith('.json')) { continue; }
    const data = JSON.parse(readFileSync(join(directory, file), 'utf8'));
    if (!Array.isArray(data.string)) { continue; }
    for (const item of data.string) { names.add(item.name); }
  }
  return names;
}

function extractBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  if (start < 0) { return ''; }
  const end = source.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? '' : source.slice(start, end);
}

function loadPureFunctions(process) {
  const constants = extractBlock(process, 'const DESKTOP_PROCESS_LIVE_DETAIL_MAX_CHARS',
    'const PROCESS_SHIMMER_STEPS');
  const names = ['desktopProcessLiveText', 'desktopProcessNormalizeDetail', 'desktopProcessQuestionDetail',
    'desktopProcessLiveDetail', 'desktopProcessRank', 'desktopProcessLowerFirst', 'desktopProcessFill',
    'desktopProcessComposeTitle'];
  let chunks = '';
  for (const name of names) {
    const body = sliceFunction(process, name);
    if (body === '') { return undefined; }
    chunks += '\n' + body;
  }
  const code = stripTypes(constants.replace(/\s*\/\*\*[\s\S]*?\*\/\s*/g, '\n') + chunks);
  try {
    const factory = new Function('desktopGraphemes', 'parseJson', 'getField', 'getString',
      `${code}\nreturn { ${names.join(', ')} };`);
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const graphemes = (text) => Array.from(segmenter.segment(text), (item) => item.segment);
    const parseJson = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
    const getField = (source, key) => (source !== null && typeof source === 'object' && !Array.isArray(source))
      ? source[key] : undefined;
    const getString = (source, key) => {
      const value = getField(source, key);
      return typeof value === 'string' ? value : undefined;
    };
    return factory(graphemes, parseJson, getField, getString);
  } catch {
    return undefined;
  }
}

function placeholderList(value) {
  const list = String(value).match(/%\d+\$[sd]/g);
  return list === null ? [] : list;
}

function judge(texts) {
  const process = texts.process;
  const baseList = JSON.parse(texts.base).string;
  const enList = JSON.parse(texts.en).string;
  const problems = [];

  const baseMap = new Map();
  const enMap = new Map();
  const collect = (list, map, label) => {
    for (const item of list) {
      if (map.has(item.name)) {
        problems.push(`✗ ${label} 字符串资源重复：${item.name}`);
      }
      map.set(item.name, item.value);
    }
  };
  collect(baseList, baseMap, 'base');
  collect(enList, enMap, 'en');

  // 1. 新增键两档同名同存，文案逐字对齐 WebUI locale.ts。
  for (const [key, zh, en, webui] of PROCESS_STRINGS) {
    if (!baseMap.has(key) || !enMap.has(key)) {
      problems.push(`✗ 字符串资源缺少键：${key}（${webui} 需 base/en 双档）`);
      continue;
    }
    const baseValue = baseMap.get(key);
    const enValue = enMap.get(key);
    if (baseValue !== zh) {
      problems.push(`✗ base 文案不符：${key} 期望 ${JSON.stringify(zh)}，实际 ${JSON.stringify(baseValue)}（locale.ts ${webui}）`);
    }
    if (/[\u3400-\u9fff\uf900-\ufaff]/.test(String(enValue))) {
      problems.push(`✗ en 资源残留中文：${key} = ${JSON.stringify(enValue)}`);
    }
    if (enValue !== en) {
      problems.push(`✗ en 文案不符：${key} 期望 ${JSON.stringify(en)}，实际 ${JSON.stringify(enValue)}`);
    }
    const basePh = placeholderList(baseValue).sort().join(',');
    const enPh = placeholderList(enValue).sort().join(',');
    if (basePh !== enPh) {
      problems.push(`✗ 占位符不一致：${key} base=${JSON.stringify(baseValue)} en=${JSON.stringify(enValue)}`);
    }
  }
  // 占位符形态（%1$s / %2$s）与 locale.ts 对齐。
  const phExpect = {
    desktop_process_thinking_next: ['%1$s'],
    desktop_process_join_two: ['%1$s', '%2$s'],
    desktop_process_more: ['%1$s']
  };
  for (const [key, expected] of Object.entries(phExpect)) {
    if (baseMap.has(key) && placeholderList(baseMap.get(key)).join(',') !== expected.join(',')) {
      problems.push(`✗ 占位符形态不符：${key} 期望 ${expected.join(',')}`);
    }
    if (enMap.has(key) && placeholderList(enMap.get(key)).join(',') !== expected.join(',')) {
      problems.push(`✗ 占位符形态不符：${key} 期望 ${expected.join(',')}`);
    }
  }
  // 已有键值不得顺手改动。
  for (const [key, zh, en] of PRESERVED_STRINGS) {
    if (baseMap.get(key) !== zh || enMap.get(key) !== en) {
      problems.push(`✗ 既有字符串键值被改动：${key}`);
    }
  }
  // desktop_process_* 两档键集合一致（防止只补一档）。
  const baseProcessKeys = [...baseMap.keys()].filter((k) => k.startsWith('desktop_process_')).sort();
  const enProcessKeys = [...enMap.keys()].filter((k) => k.startsWith('desktop_process_')).sort();
  if (baseProcessKeys.join(',') !== enProcessKeys.join(',')) {
    problems.push('✗ desktop_process 键集在 base/en 不一致');
  }

  // 2. 源码引用的 app.string.desktop_process_* 全部存在（含 desktop_process_diff.json 等其它资源文件），
  // 且没有旧硬编码文案。
  const baseAllNames = resourceDirectoryNames('entry/src/main/resources/base/element');
  const enAllNames = resourceDirectoryNames('entry/src/main/resources/en_US/element');
  const referenced = new Set([...process.matchAll(/\$r\('app\.string\.(desktop_process_[a-z0-9_]+)'/g)].map((m) => m[1]));
  for (const name of referenced) {
    if (!baseAllNames.has(name) || !enAllNames.has(name)) {
      problems.push(`✗ 源码引用的字符串不存在：app.string.${name}`);
    }
  }
  if (process.includes('工具执行中') || /执行了 \$\{steps\.length\} 个工具/.test(process) ||
    process.includes('desktop_process_group_edited')) {
    problems.push('✗ 组头仍含旧硬编码文案（工具执行中 / 执行了 N 个工具 / desktop_process_group_edited）');
  }
  // 类别 → 字符串映射完整（live 13 类、done 15 类含 context）。
  const liveBlock = extractBlock(process, 'private activityResource(', 'private resourceText(');
  for (const kind of LIVE_KINDS) {
    if (!liveBlock.includes(`$r('app.string.desktop_process_live_${kind}')`)) {
      problems.push(`✗ 类别字符串映射缺失：live.${kind}`);
    }
  }
  const doneBlock = extractBlock(process, 'private doneResource(', 'private activityResource(');
  for (const kind of DONE_KINDS) {
    if (!doneBlock.includes(`$r('app.string.desktop_process_done_${kind}')`)) {
      problems.push(`✗ 类别字符串映射缺失：done.${kind}`);
    }
  }

  // 3. 状态语义：closed → processTitle；running → 活动标题 + liveToolDetail；无 running → thinkingTitle。
  const headerBlock = extractBlock(process, 'private processHeader(', 'private processTitle(');
  if (!headerBlock.includes('const ranked: string[] = desktopProcessRank(order, counts);') ||
    !headerBlock.includes('if (closed) {') ||
    !headerBlock.includes('label = this.processTitle(ranked);') ||
    !headerBlock.includes('label = this.resourceText(this.activityResource(activity));') ||
    !headerBlock.includes('label = this.thinkingTitle(ranked);') ||
    !headerBlock.includes('const detail: string = this.liveProcessDetail ?') ||
    !headerBlock.includes("desktopProcessLiveDetail(running.item.toolName, running.item.toolArgs) : '';") ||
    !headerBlock.includes("if (detail.length > 0) { label = label + this.resourceText($r('app.string.desktop_process_separator')) + detail; }")) {
    problems.push('✗ 组头状态语义未对齐（closed → processTitle / running → 活动标题+detail / 无运行 → thinkingTitle）');
  }
  const titleBlock = extractBlock(process, 'private processTitle(', 'private thinkingTitle(');
  if (!titleBlock.includes('if (ranked.length === 0) { return this.resourceText($r(\'app.string.desktop_process_done_thinking\')); }') ||
    !titleBlock.includes('const top: number = ranked.length < 3 ? ranked.length : 3;') ||
    !titleBlock.includes('desktopProcessComposeTitle(labels, ranked.length > 3,')) {
    problems.push('✗ processTitle 语义未对齐（空 → done.thinking / top 3 / >3 追加 more）');
  }
  const thinkingBlock = extractBlock(process, 'private thinkingTitle(', 'private doneResource(');
  if (!thinkingBlock.includes("if (ranked.length === 0 || ranked[0] === 'context') {") ||
    !thinkingBlock.includes("return this.resourceText($r('app.string.desktop_process_thinking'));") ||
    !thinkingBlock.includes("return this.formatResource($r('app.string.desktop_process_thinking_next'), this.processTitle(ranked));")) {
    problems.push('✗ thinkingTitle 语义未对齐（无类别或 context → thinking，否则 thinkingNext(processTitle)）');
  }

  // 4. 纯函数行为：排名归并、processTitle 拼接、liveToolDetail 归一化。
  const fn = loadPureFunctions(process);
  if (fn === undefined) {
    problems.push('✗ 无法加载 ProcessPane 纯函数（排名/拼接/liveToolDetail）');
  } else {
    const rankCases = [
      [[['read', 'edit', 'bash'], { read: 2, edit: 2, bash: 1 }], ['read', 'edit', 'bash'], '并列保留首次出现'],
      [[['read', 'search', 'edit'], { read: 1, search: 3, edit: 2 }], ['search', 'edit', 'read'], '次数降序'],
      [[['read', 'search', 'edit', 'commands'], { read: 2, search: 2, edit: 1, commands: 1 }], ['read', 'search', 'edit', 'commands'], '多类排名']
    ];
    for (const [[order, countsObj, note], expected] of rankCases) {
      const counts = new Map(Object.entries(countsObj));
      const actual = fn.desktopProcessRank(order, counts).join(',');
      if (actual !== expected.join(',')) {
        problems.push(`✗ 排名归并行为不符：${note} 期望 ${expected.join(',')}，实际 ${actual}`);
      }
    }
    const compose = (labels, hasMore, base) => fn.desktopProcessComposeTitle(labels, hasMore,
      base.get('desktop_process_shared_prefix') ?? '', base.get('desktop_process_join_two') ?? '',
      base.get('desktop_process_comma') ?? '', base.get('desktop_process_more') ?? '');
    const readZh = baseMap.get('desktop_process_done_read') ?? '';
    const searchZh = baseMap.get('desktop_process_done_search') ?? '';
    const editZh = baseMap.get('desktop_process_done_edit') ?? '';
    const composeCases = [
      ['单类别', [readZh], false, baseMap, readZh],
      ['两类共享前缀', [readZh, searchZh], false, baseMap, '已读取文件并搜索代码'],
      ['两类无共享前缀', [editZh, readZh], false, baseMap, '修改了文件并已读取文件'],
      ['三类', [readZh, searchZh, editZh], false, baseMap, '已读取文件，已搜索代码，修改了文件'],
      ['超过三类', [readZh, searchZh, editZh], true, baseMap, '已读取文件，已搜索代码，修改了文件等'],
      ['英文单类', ['Read files'], false, enMap, 'Read files'],
      ['英文两类', ['Read files', 'Searched code'], false, enMap, 'Read files and searched code'],
      ['英文三类', ['Read files', 'Searched code', 'Edited files'], false, enMap, 'Read files, searched code, edited files'],
      ['英文超过三类', ['Read files', 'Searched code', 'Edited files'], true, enMap, 'Read files, searched code, edited files, etc.'],
      ['英文首字母小写', ['Edited files', 'Read files'], false, enMap, 'Edited files and read files']
    ];
    for (const [label, labels, hasMore, table, expected] of composeCases) {
      const actual = compose(labels, hasMore, table);
      if (actual !== expected) {
        problems.push(`✗ processTitle 拼接行为不符：${label} 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
      }
    }
    // 排名 + top3 + 拼接联动（4 类计数：edit 2 / read 2 / search 1 / commands 1）。
    const counts = new Map([['edit', 2], ['read', 2], ['search', 1], ['commands', 1]]);
    const ranked = fn.desktopProcessRank(['edit', 'read', 'search', 'commands'], counts);
    const top3 = ranked.slice(0, 3).map((kind) => baseMap.get(`desktop_process_done_${kind}`) ?? '');
    const mergedZh = compose(top3, ranked.length > 3, baseMap);
    if (mergedZh !== '修改了文件，已读取文件，已搜索代码等') {
      problems.push(`✗ 排名归并/processTitle 联动不符：期望 修改了文件，已读取文件，已搜索代码等，实际 ${mergedZh}`);
    }
    if (ranked.join(',') !== 'edit,read,search,commands') {
      problems.push(`✗ 排名归并/processTitle 联动不符：top3 排名 ${ranked.join(',')}`);
    }

    // liveToolDetail 行为：键序、数组、questions、空白归一、160 字素截断、回退工具名。
    const detailCases = [
      ['空白归一', 'x', JSON.stringify({ command: '  ls\n\t -la  ' }), 'ls -la'],
      ['title 优先', 'x', JSON.stringify({ command: 'ls', title: '  My   Task ' }), 'My Task'],
      ['title 先于 description', 'x', JSON.stringify({ description: 'desc', title: 'My Task' }), 'My Task'],
      ['description 先于 command', 'x', JSON.stringify({ command: 'ls', description: 'desc' }), 'desc'],
      ['空值继续下一键', 'x', JSON.stringify({ title: '   ', command: 'ls' }), 'ls'],
      ['数组用逗号空格连接', 'x', JSON.stringify({ queries: ['a', 'b'] }), 'a, b'],
      ['非全字符串数组跳过', 'x', JSON.stringify({ queries: [1, 2], command: 'fallback' }), 'fallback'],
      ['questions 取首个 question', 'x', JSON.stringify({ questions: [null, { question: '  Q1 ' }, { question: 'Q2' }] }), 'Q1'],
      ['questions 非对象数组继续', 'x', JSON.stringify({ questions: ['bad'], command: 'c' }), 'c'],
      ['无键回退工具名', ' my_tool\nname ', '{}', 'my_tool name'],
      ['坏 JSON 回退工具名', 'tool_x', 'not-json', 'tool_x'],
      ['160 字符不截断', 'x', JSON.stringify({ command: 'a'.repeat(160) }), 'a'.repeat(160)],
      ['161 字符截断为 159+…', 'x', JSON.stringify({ command: 'a'.repeat(161) }), 'a'.repeat(159) + '…'],
      ['截断前 trimEnd', 'x', JSON.stringify({ command: 'a'.repeat(158) + ' ' + 'b'.repeat(5) }), 'a'.repeat(158) + '…'],
      ['160 字素 emoji 不截断', 'x', JSON.stringify({ command: '😀'.repeat(160) }), '😀'.repeat(160)],
      ['161 字素 emoji 截断', 'x', JSON.stringify({ command: '😀'.repeat(161) }), '😀'.repeat(159) + '…']
    ];
    for (const [label, toolName, rawArgs, expected] of detailCases) {
      const actual = fn.desktopProcessLiveDetail(toolName, rawArgs);
      if (actual !== expected) {
        problems.push(`✗ liveToolDetail 行为不符：${label} 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
      }
    }
  }

  // 5. focus-visible：focusOnTouch(false) + onFocus/onBlur 驱动 groupFocused 切箭头。
  const buildBlock = extractBlock(process, 'build() {', '\n}\n');
  if (!buildBlock.includes('.focusOnTouch(false)') ||
    !buildBlock.includes('onFocus((): void => { if (!this.groupFocused) { this.groupFocused = true; } })') ||
    !buildBlock.includes('onBlur((): void => { if (this.groupFocused) { this.groupFocused = false; } })')) {
    problems.push('✗ focus-visible 未切箭头（focusOnTouch(false)/onFocus/onBlur 驱动 groupFocused）');
  }
  const headerView = extractBlock(process, 'private GroupHeader(', 'private GroupSteps(');
  const revealCount = (headerView.match(/this\.groupHovered \|\| this\.expanded \|\| this\.groupFocused/g) || []).length;
  if (revealCount < 2) {
    problems.push('✗ focus-visible 未切箭头（活动图标/chevron opacity 需包含 groupHovered/expanded/groupFocused）');
  }

  // 6. 组体 max-height 400 + 滚动 + 渐隐（分组态）；flat 展开态不限高。
  if (!process.includes('const DESKTOP_PROCESS_BODY_MAX_HEIGHT: number = 400;')) {
    problems.push('✗ 组体滚动/限高未对齐（max-height 400，ChatGroupSeat.module.css:102-107）');
  }
  if (!buildBlock.includes('if (this.grouped) {') || !buildBlock.includes('Scroll(this.bodyScroller) {') ||
    !buildBlock.includes('this.GroupSteps()') ||
    !buildBlock.includes('.constraintSize({ maxHeight: DESKTOP_PROCESS_BODY_MAX_HEIGHT })') ||
    !buildBlock.includes('.fadingEdge(true)')) {
    problems.push('✗ 组体滚动/限高未对齐（分组态 Scroll 限高 400 + fadingEdge）');
  }
  const stepsBlock = extractBlock(process, 'private GroupSteps(', 'build() {');
  if (!stepsBlock.includes('Column({ space: 4 }) {')) {
    problems.push('✗ 组体滚动/限高未对齐（组内成员间距 4 需保留在 GroupSteps）');
  }

  // 7. shimmer：仅在未关闭且可见/允许动效时运行，关闭与离屏立即停表。
  if (!process.includes('const PROCESS_SHIMMER_DURATION: number = 1500;') ||
    !process.includes('const PROCESS_SHIMMER_DELAY: number = 300;') ||
    !process.includes('const PROCESS_SHIMMER_STEPS: number = 48;') ||
    !process.includes('const PROCESS_SHIMMER_TRAVEL_STEPS: number = 32;') ||
    !process.includes('this.getUIContext().createAnimator(options)') ||
    !process.includes('return this.group !== undefined && this.group.closed !== true;') ||
    !process.includes('if (!this.shimmerMounted || !this.shimmerVisible || !this.groupShimmerActive()) {') ||
    !process.includes('|| !this.shimmerMotionAllowed()') ||
    !process.includes('.shaderStyle(this.groupShimmer())') ||
    !process.includes('.onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {')) {
    problems.push('✗ shimmer 未对齐/未限于未关闭可见态（Animator 1500/300/48/32 + closed 停表 + shaderStyle）');
  }
  return problems;
}

function replaceOnce(text, target, replacement) {
  if (!text.includes(target)) { throw new Error(`replaceOnce missing target: ${target}`); }
  return text.split(target).join(replacement);
}

function mutateString(raw, key, value) {
  const data = JSON.parse(raw);
  const item = data.string.find((entry) => entry.name === key);
  if (item === undefined) { throw new Error(`mutateString missing key: ${key}`); }
  item.value = value;
  return JSON.stringify(data, null, 2) + '\n';
}

function removeString(raw, key) {
  const data = JSON.parse(raw);
  const index = data.string.findIndex((entry) => entry.name === key);
  if (index < 0) { throw new Error(`removeString missing key: ${key}`); }
  data.string.splice(index, 1);
  return JSON.stringify(data, null, 2) + '\n';
}

const MUTANTS = [
  ['closed 不取 processTitle', (t) => ({ ...t, process: replaceOnce(t.process, 'label = this.processTitle(ranked);', "label = '';") }), /状态语义/],
  ['running 回退旧中文', (t) => ({ ...t, process: replaceOnce(t.process, 'label = this.resourceText(this.activityResource(activity));', "label = '工具执行中';") }), /旧硬编码|状态语义/],
  ['无运行不走 thinkingTitle', (t) => ({ ...t, process: replaceOnce(t.process, 'label = this.thinkingTitle(ranked);', "label = '';") }), /状态语义/],
  ['processHeader 未用排名函数', (t) => ({ ...t, process: replaceOnce(t.process, 'const ranked: string[] = desktopProcessRank(order, counts);', 'const ranked: string[] = order;') }), /状态语义/],
  ['thinkingTitle 去掉 context 分支', (t) => ({ ...t, process: replaceOnce(t.process, "if (ranked.length === 0 || ranked[0] === 'context') {", 'if (ranked.length === 0) {') }), /thinkingTitle/],
  ['processTitle top 上限改 2', (t) => ({ ...t, process: replaceOnce(t.process, 'const top: number = ranked.length < 3 ? ranked.length : 3;', 'const top: number = ranked.length < 2 ? ranked.length : 2;') }), /processTitle 语义/],
  ['processTitle 空类别回退错', (t) => ({ ...t, process: replaceOnce(t.process, "if (ranked.length === 0) { return this.resourceText($r('app.string.desktop_process_done_thinking')); }", "if (ranked.length === 0) { return ''; }") }), /processTitle 语义/],
  ['processTitle more 条件漂移', (t) => ({ ...t, process: replaceOnce(t.process, 'desktopProcessComposeTitle(labels, ranked.length > 3,', 'desktopProcessComposeTitle(labels, ranked.length > 4,') }), /processTitle 语义/],
  ['排名并列吞首次顺序', (t) => ({ ...t, process: replaceOnce(t.process, 'if ((counts.get(remaining[i]) ?? 0) > (counts.get(remaining[best]) ?? 0)) { best = i; }', 'if ((counts.get(remaining[i]) ?? 0) >= (counts.get(remaining[best]) ?? 0)) { best = i; }') }), /排名归并/],
  ['拼接不剥共享前缀', (t) => ({ ...t, process: replaceOnce(t.process, 'shared ? second.slice(sharedPrefix.length) : second', 'second') }), /processTitle 拼接/],
  ['拼接首字母不降位', (t) => ({ ...t, process: replaceOnce(t.process, 'label.charAt(0).toLowerCase() + label.slice(1)', 'label.charAt(0).toUpperCase() + label.slice(1)') }), /processTitle 拼接/],
  ['拼接丢弃 more', (t) => ({ ...t, process: replaceOnce(t.process, "return hasMore ? desktopProcessFill(more, title, '') : title;", 'return title;') }), /processTitle 拼接/],
  ['live 键序颠倒', (t) => ({ ...t, process: replaceOnce(t.process, "'title', 'description', 'objective'", "'description', 'title', 'objective'") }), /liveToolDetail/],
  ['live 截断上限漂移', (t) => ({ ...t, process: replaceOnce(t.process, 'const DESKTOP_PROCESS_LIVE_DETAIL_MAX_CHARS: number = 160;', 'const DESKTOP_PROCESS_LIVE_DETAIL_MAX_CHARS: number = 150;') }), /liveToolDetail/],
  ['live 数组拼接符漂移', (t) => ({ ...t, process: replaceOnce(t.process, "return desktopProcessLiveText(parts.join(', '));", "return desktopProcessLiveText(parts.join(','));") }), /liveToolDetail/],
  ['live questions 字段错', (t) => ({ ...t, process: replaceOnce(t.process, "getString(item, 'question')", "getString(item, 'prompt')") }), /liveToolDetail/],
  ['live 无键不回退工具名', (t) => ({ ...t, process: replaceOnce(t.process, 'return desktopProcessLiveText(toolName);', "return '';") }), /liveToolDetail/],
  ['live 空白未折叠', (t) => ({ ...t, process: replaceOnce(t.process, 'value.replace(/\\s+/g, \' \').trim()', 'value.replace(/ /g, \' \').trim()') }), /liveToolDetail/],
  ['focusOnTouch 未关', (t) => ({ ...t, process: replaceOnce(t.process, '.focusOnTouch(false)\n', '') }), /focus-visible/],
  ['onFocus 不置位', (t) => ({ ...t, process: replaceOnce(t.process, 'if (!this.groupFocused) { this.groupFocused = true; }', '') }), /focus-visible/],
  ['箭头条件漏 focus', (t) => ({ ...t, process: replaceOnce(t.process, 'this.groupHovered || this.expanded || this.groupFocused', 'this.groupHovered || this.expanded') }), /focus-visible/],
  ['组体 maxHeight 去除', (t) => ({ ...t, process: replaceOnce(t.process, '.constraintSize({ maxHeight: DESKTOP_PROCESS_BODY_MAX_HEIGHT })', '.constraintSize({})') }), /组体滚动/],
  ['组体 fade 去除', (t) => ({ ...t, process: replaceOnce(t.process, '.edgeEffect(EdgeEffect.None).align(Alignment.TopStart).fadingEdge(true)', '.edgeEffect(EdgeEffect.None).align(Alignment.TopStart)') }), /组体滚动/],
  ['组体限高数值漂移', (t) => ({ ...t, process: replaceOnce(t.process, 'const DESKTOP_PROCESS_BODY_MAX_HEIGHT: number = 400;', 'const DESKTOP_PROCESS_BODY_MAX_HEIGHT: number = 360;') }), /组体滚动/],
  ['组体成员间距漂移', (t) => ({ ...t, process: replaceOnce(t.process, 'Column({ space: 4 }) {', 'Column({ space: 2 }) {') }), /组体滚动/],
  ['shimmer closed 条件反转', (t) => ({ ...t, process: replaceOnce(t.process, 'return this.group !== undefined && this.group.closed !== true;', 'return this.group !== undefined && this.group.closed === true;') }), /shimmer/],
  ['shimmer 时长漂移', (t) => ({ ...t, process: replaceOnce(t.process, 'const PROCESS_SHIMMER_DURATION: number = 1500;', 'const PROCESS_SHIMMER_DURATION: number = 1000;') }), /shimmer/],
  ['shimmer 未检查动效开关', (t) => ({ ...t, process: replaceOnce(t.process, ' || !this.shimmerMotionAllowed()', '') }), /shimmer/],
  ['shimmer 未挂 shaderStyle', (t) => ({ ...t, process: replaceOnce(t.process, '.shaderStyle(this.groupShimmer())', '') }), /shimmer/],
  ['base 文案漂移', (t) => ({ ...t, base: mutateString(t.base, 'desktop_process_done_edit', '改了文件') }), /base 文案/],
  ['en 残留中文', (t) => ({ ...t, en: mutateString(t.en, 'desktop_process_live_read', '正在读取文件') }), /残留中文|en 文案/],
  ['en 缺键', (t) => ({ ...t, en: removeString(t.en, 'desktop_process_more') }), /资源|键集/],
  ['占位符不一致', (t) => ({ ...t, en: mutateString(t.en, 'desktop_process_thinking_next', 'thinking about the next step') }), /占位符/],
  ['en sharedPrefix 非空', (t) => ({ ...t, en: mutateString(t.en, 'desktop_process_shared_prefix', 'Done') }), /en 文案/],
  ['源码引用缺键', (t) => ({ ...t, process: replaceOnce(t.process, "$r('app.string.desktop_process_separator')", "$r('app.string.desktop_process_separator_missing')") }), /源码引用/],
  ['done 映射缺 context', (t) => ({ ...t, process: replaceOnce(t.process, "if (kind === 'context') { return $r('app.string.desktop_process_done_context'); }\n", '') }), /类别字符串映射/],
  ['live 映射缺 tools', (t) => ({ ...t, process: replaceOnce(t.process, "if (activity === 'tools') { return $r('app.string.desktop_process_live_tools'); }\n", '') }), /类别字符串映射/],
  ['回退旧中文计数', (t) => ({ ...t, process: replaceOnce(t.process, 'label = this.processTitle(ranked);', 'label = `执行了 ${steps.length} 个工具`;') }), /旧硬编码/],
  ['既有键值被改', (t) => ({ ...t, base: mutateString(t.base, 'desktop_process_group_edited', '已改动文件') }), /既有字符串/]
];

function main() {
  const texts = {
    process: readFileSync(PROCESS, 'utf8'),
    base: readFileSync(BASE, 'utf8'),
    en: readFileSync(EN, 'utf8')
  };
  if (process.argv.includes('--self-test')) {
    const baseline = judge(texts);
    if (baseline.length > 0) {
      console.error('self-test 基线应为绿，实际：');
      for (const p of baseline) { console.error('  ' + p); }
      process.exit(1);
    }
    let failures = 0;
    for (const [name, mutate, expected] of MUTANTS) {
      let mutated;
      try {
        mutated = mutate(texts);
      } catch (error) {
        console.error(`self-test 变异体【${name}】构造失败：${error.message}`);
        failures++;
        continue;
      }
      let problems;
      try {
        problems = judge(mutated);
      } catch (error) {
        console.error(`self-test 变异体【${name}】判定异常：${error.stack}`);
        failures++;
        continue;
      }
      if (problems.length === 0 || !problems.some((p) => expected.test(p))) {
        console.error(`self-test 变异体【${name}】未被判红或未命中期望 ${expected}：`);
        for (const p of problems) { console.error('  ' + p); }
        failures++;
      }
    }
    if (failures > 0) {
      console.error(`self-test 失败：${failures}/${MUTANTS.length}`);
      process.exit(1);
    }
    console.log(`check-process-strings self-test OK（${MUTANTS.length} 个变异体全部判红）`);
    return;
  }
  const problems = judge(texts);
  if (problems.length > 0) {
    for (const p of problems) { console.error(p); }
    process.exit(1);
  }
  console.log('check-process-strings OK');
}

main();