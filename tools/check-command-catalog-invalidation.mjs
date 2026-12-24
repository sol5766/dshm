#!/usr/bin/env node
/**
 * 聚焦门禁：预设切换只废弃该会话的命令目录，不重拉全局。
 *
 * 上游依据（dist/core/work/dsh-core-<recipe>，WebUI 原版）：
 *   · `agent-preset/selected` -> `directory.resetSession(sessionId)`（单会话组合变化）；
 *   · `commands/change`       -> `directory.invalidateAll()`（全局注册表变化）。
 * 原生侧必须同构：单会话事件带 sessionId 过滤，全局事件才无参全量失效。
 *
 * 退出码：0 通过；1 有缺失。
 *
 * 用法：
 *   node tools/check-command-catalog-invalidation.mjs
 *   node tools/check-command-catalog-invalidation.mjs --self-test
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

const CONVERSATION = 'entry/src/main/ets/desktop/DesktopConversation.ets';
const WORKSPACE = 'entry/src/main/ets/desktop/DesktopWorkspaceData.ets';

/** 取出方法体（从签名后的 `{` 到配平的 `}`），供变异自检复用。 */
function methodBody(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) { return ''; }
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') { depth += 1; }
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) { return source.slice(open + 1, i); }
    }
  }
  return '';
}

/** 纯判据：入参是原生源码文本，返回缺失项。自检靠变异这些文本。 */
export function analyzeCommandCatalogInvalidation(input) {
  const problems = [];
  const conversation = input.conversation ?? '';
  const workspace = input.workspace ?? '';

  // 1) 会话级失效：先按 sessionId 过滤，再递增代次并清空缓存/错误、重拉。
  const invalidate = methodBody(conversation, 'invalidateCommands(sessionId?: string): void {');
  if (invalidate.length === 0) {
    problems.push(`${CONVERSATION}: 缺 invalidateCommands(sessionId?: string)`);
  } else {
    if (!/if \(sessionId !== undefined && sessionId !== this\.sessionId\) \{ return; \}/.test(invalidate)) {
      problems.push(`${CONVERSATION}: 单会话命令失效缺少 sessionId 过滤（会误清其他会话）`);
    }
    if (!/this\.commandVersion\+\+;/.test(invalidate)) {
      problems.push(`${CONVERSATION}: 单会话命令失效缺少代次递增（在途响应会回填旧目录）`);
    }
    if (!/this\.commands = undefined;/.test(invalidate) ||
        !/this\.commandTask = undefined;/.test(invalidate) ||
        !/this\.commandError = '';/.test(invalidate) ||
        !/this\.loadCommands\(this\.sessionId\);/.test(invalidate)) {
      problems.push(`${CONVERSATION}: 单会话命令失效缺少缓存/错误清理或重拉`);
    }
    const filterAt = invalidate.indexOf('if (sessionId !== undefined && sessionId !== this.sessionId)');
    const versionAt = invalidate.indexOf('this.commandVersion++');
    if (filterAt >= 0 && versionAt >= 0 && filterAt > versionAt) {
      problems.push(`${CONVERSATION}: sessionId 过滤必须在代次递增之前（否则会误伤其他会话）`);
    }
  }

  // 2) 预设事件只走会话级目录失效（命令 + 技能），不碰其他会话。
  const presetDispatch = workspace.match(
    /event === 'agent-preset\/selected'[\s\S]{0,160}if \(typeof session === 'string'\) \{ ([^}]*)\}/,
  )?.[1] ?? '';
  if (!presetDispatch.includes('this.invalidateSessionCatalogs(session)')) {
    problems.push(`${WORKSPACE}: agent-preset/selected 没有走会话级目录失效（只清技能会漏掉命令）`);
  }
  const sessionCatalogs = methodBody(workspace, 'invalidateSessionCatalogs(sessionId: string): void {');
  if (sessionCatalogs.length === 0) {
    problems.push(`${WORKSPACE}: 缺 invalidateSessionCatalogs(sessionId: string)`);
  } else {
    if (!/this\.invalidateSkills\(sessionId\)/.test(sessionCatalogs)) {
      problems.push(`${WORKSPACE}: 会话级目录失效没有清理本会话技能缓存`);
    }
    if (!/this\.conversation\.invalidateCommands\(sessionId\)/.test(sessionCatalogs)) {
      problems.push(`${WORKSPACE}: 会话级目录失效没有清理主会话命令缓存`);
    }
    if (!/binding\.conversation\.invalidateCommands\(sessionId\)\)/.test(sessionCatalogs)) {
      problems.push(`${WORKSPACE}: 会话级目录失效没有清理 dock 会话命令缓存`);
    }
  }

  // 3) 全局命令注册表事件仍保持无参全量失效。
  if (!/event === EVENT_COMMANDS_CHANGE[\s\S]{0,220}this\.conversation\.invalidateCommands\(\);[\s\S]{0,220}binding\.conversation\.invalidateCommands\(\)\);/.test(workspace)) {
    problems.push(`${WORKSPACE}: commands/change 不再全量失效主会话与 dock 会话`);
  }

  return problems;
}

function collect() {
  return {
    conversation: read(CONVERSATION),
    workspace: read(WORKSPACE),
  };
}

function selfTest(base) {
  const baseline = analyzeCommandCatalogInvalidation(base);
  if (baseline.length > 0) {
    console.error('自检失败：未变异基线就没过：' + baseline.join('；'));
    return 1;
  }
  const cases = [
    ['退回全局全量失效（去掉 sessionId 过滤）', (s) => {
      s.conversation = s.conversation.replace(
        'if (sessionId !== undefined && sessionId !== this.sessionId) { return; }', '',
      );
    }, 'sessionId 过滤'],
    ['恢复预设只清技能', (s) => {
      s.workspace = s.workspace.replace('this.invalidateSessionCatalogs(session);', 'this.invalidateSkills(session);');
    }, '会话级目录失效'],
    ['删掉 dock 会话命令失效', (s) => {
      s.workspace = s.workspace.replace('binding.conversation.invalidateCommands(sessionId));', '');
    }, 'dock 会话命令缓存'],
    ['删掉代次递增', (s) => {
      s.conversation = s.conversation.replace(
        /(if \(this\.commands === undefined && this\.commandTask === undefined && this\.commandError\.length === 0\) \{ return; \}\s*)this\.commandVersion\+\+;/,
        '$1',
      );
    }, '代次递增'],
  ];
  let passed = 0;
  for (const [label, mutate, expect] of cases) {
    const copy = { ...base };
    mutate(copy);
    const problems = analyzeCommandCatalogInvalidation(copy);
    if (!problems.some((problem) => problem.includes(expect))) {
      console.error(`自检失败：${label} 没有判红（期望命中「${expect}」）`);
      return 1;
    }
    passed += 1;
  }
  console.log(`✅ 自检通过：${passed}/${cases.length} 个变异体全部判红，未变异基线通过。`);
  return 0;
}

/** 可选：有钉死核心树时复核上游仍是两条信号、两种粒度。 */
function checkPinnedCore() {
  const recipe = JSON.parse(read('hostcore/core-recipe.json'));
  const serviceFile = `dist/core/work/dsh-core-${recipe.coreVersion}/node_modules/@deepseek-ai/dsh-client-ui-commands/src/client/service.ts`;
  const remoteFile = `dist/core/work/dsh-core-${recipe.coreVersion}/node_modules/@deepseek-ai/dsh-api-remotes/src/remote-events.ts`;
  if (!fs.existsSync(path.join(ROOT, serviceFile))) {
    console.log('SKIP upstream: pinned core tree not materialized (native contract still checked)');
    return;
  }
  const service = read(serviceFile);
  assert.match(service, /ctx\.remote\.\$on\('commands\/change', \(\) => \{ this\.directory\.invalidateAll\(\) \}\)/);
  assert.match(service, /ctx\.remote\.\$on\('agent-preset\/selected', \(sessionId\) => \{ this\.directory\.resetSession\(sessionId\) \}\)/);
  const remote = read(remoteFile);
  assert.match(remote, /\{ event: 'commands\/change', mode: 'emit' \}/);
  assert.match(remote, /\{ event: 'agent-preset\/selected', mode: 'emit' \}/);
  console.log(`PASS upstream ${recipe.coreVersion}: global commands/change + per-session agent-preset/selected`);
}

function main() {
  const input = collect();
  if (process.argv.slice(2).includes('--self-test')) {
    process.exit(selfTest(input));
  }
  const problems = analyzeCommandCatalogInvalidation(input);
  if (problems.length > 0) {
    console.error('❌ 命令目录失效范围缺失：');
    for (const problem of problems) { console.error('  · ' + problem); }
    process.exit(1);
  }
  checkPinnedCore();
  console.log('PASS native command catalog invalidation scope');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
