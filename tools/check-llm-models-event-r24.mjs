#!/usr/bin/env node
// R24 门禁（任务 12 hotfix）：登录 DevEco Code 后模型选择器不刷新（llm/models-updated 未转发）。
// 只读 dshcompat RemoteEvents.ets / Index.ets、DesktopWorkspaceData.ets 与模型目录缓存链；
// --self-test 判红旧无 llm/models-updated 白名单 / 缺导出常量 / 旧事件分支不调用 modelCatalogChanged /
// 上层写死字面量 / 凭据刷新与缓存失效链回退。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REMOTE_EVENTS = 'dshcompat/src/main/ets/RemoteEvents.ets';
const DSHCOMPAT_INDEX = 'dshcompat/src/main/ets/Index.ets';
const WORKSPACE_DATA = 'entry/src/main/ets/desktop/DesktopWorkspaceData.ets';
const HOST_ACTIONS = 'entry/src/main/ets/desktop/DesktopHostActions.ets';
const CONVERSATION = 'entry/src/main/ets/desktop/DesktopConversation.ets';

function sliceBetween(text, start, end) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  const to = text.indexOf(end, at + start.length);
  return text.slice(at, to < 0 ? undefined : to);
}

export function judge(files) {
  const re = (files.remoteEvents ?? '').replace(/\r\n/g, '\n');
  const idx = (files.index ?? '').replace(/\r\n/g, '\n');
  const data = (files.workspaceData ?? '').replace(/\r\n/g, '\n');
  const host = (files.hostActions ?? '').replace(/\r\n/g, '\n');
  const conv = (files.conversation ?? '').replace(/\r\n/g, '\n');
  const problems = [];
  const need = (ok, msg) => { if (!ok) problems.push(msg); };

  // ---------- A. dshcompat 事实表：转发白名单 + 导出常量 ----------
  need(/^\s*\{ event: 'llm\/models-updated', mode: ForwardedEventMode\.EMIT, purpose: '[^']+' \},?$/m.test(re),
    'RemoteEvents：FORWARDED_EVENTS 必须新增 llm/models-updated（EMIT，provider-specific models changed）');
  need(/^\s*\{ event: 'llm\/adapters-updated', mode: ForwardedEventMode\.EMIT, purpose: '[^']+' \},?$/m.test(re),
    'RemoteEvents：既有 llm/adapters-updated 白名单条目不得丢失');
  need(/export const EVENT_LLM_MODELS_UPDATED: string = 'llm\/models-updated';/.test(re),
    'RemoteEvents：必须导出 EVENT_LLM_MODELS_UPDATED: string = \'llm/models-updated\'');
  need(/export const EVENT_LLM_ADAPTERS_UPDATED: string = 'llm\/adapters-updated';/.test(re),
    'RemoteEvents：既有 EVENT_LLM_ADAPTERS_UPDATED 导出不得丢失');

  // ---------- B. Index.ets 导出面 ----------
  const remoteExportAt = idx.indexOf("} from './RemoteEvents';");
  const exportOpen = remoteExportAt < 0 ? -1 : idx.lastIndexOf('export {', remoteExportAt);
  const remoteExportBlock = exportOpen < 0 ? '' : idx.slice(exportOpen, remoteExportAt);
  need(remoteExportBlock.length > 0, 'Index.ets：找不到 ./RemoteEvents 的导出块');
  need(/^\s*EVENT_LLM_MODELS_UPDATED,\s*$/m.test(remoteExportBlock),
    'Index.ets：./RemoteEvents 导出块必须包含 EVENT_LLM_MODELS_UPDATED');
  need(/^\s*EVENT_LLM_ADAPTERS_UPDATED,\s*$/m.test(remoteExportBlock),
    'Index.ets：./RemoteEvents 导出块必须保留 EVENT_LLM_ADAPTERS_UPDATED');

  // ---------- C. DesktopWorkspaceData 导入与事件分支 ----------
  const compatAt = data.indexOf("} from 'dshcompat';");
  const compatOpen = compatAt < 0 ? -1 : data.lastIndexOf('import {', compatAt);
  const compatImport = compatOpen < 0 ? '' : data.slice(compatOpen, compatAt);
  need(/\bEVENT_LLM_MODELS_UPDATED\b/.test(compatImport),
    'DesktopWorkspaceData：必须从 dshcompat 导入 EVENT_LLM_MODELS_UPDATED');
  need(/\bEVENT_LLM_ADAPTERS_UPDATED\b/.test(compatImport),
    'DesktopWorkspaceData：必须保留 EVENT_LLM_ADAPTERS_UPDATED 导入');
  need(/^\s*EVENT_LLM_MODELS_UPDATED,\s*$/m.test(compatImport), 'DesktopWorkspaceData：EVENT_LLM_MODELS_UPDATED 需为独立导入项');
  const onEvent = sliceBetween(data, 'onEvent: (frame: Object): void => {', 'onEnd:');
  need(onEvent.length > 0, 'DesktopWorkspaceData：找不到 onEvent 分发');
  need(/if \([^)]*event === EVENT_LLM_MODELS_UPDATED[^)]*\)\s*\{\s*this\.actions\.modelCatalogChanged\(\);\s*\}/.test(onEvent),
    'DesktopWorkspaceData：收到 EVENT_LLM_MODELS_UPDATED 必须调用 this.actions.modelCatalogChanged()');
  need(/if \([^)]*event === EVENT_LLM_ADAPTERS_UPDATED[^)]*\)\s*\{\s*this\.actions\.modelCatalogChanged\(\);\s*\}/.test(onEvent),
    'DesktopWorkspaceData：既有 EVENT_LLM_ADAPTERS_UPDATED → modelCatalogChanged() 分支不得丢失');
  need(/if \(event === EVENT_CREDENTIALS_RECORD_UPDATED \|\| event === EVENT_CREDENTIALS_REFERENCE_UPDATED\)\s*\{\s*this\.actions\.modelProvidersChanged\(\);\s*\}/.test(onEvent),
    'DesktopWorkspaceData：凭据事件 → modelProvidersChanged() 刷新链路不得丢失');
  need(/EVENT_LLM_ADAPTERS_UPDATED \|\| event === EVENT_CREDENTIALS_REFERENCE_UPDATED\)\s*\{\s*this\.onboarding\.credentialsChanged\(\);/.test(onEvent),
    'DesktopWorkspaceData：onboarding.credentialsChanged() 既有触发条件不得丢失');
  need(!data.includes("'llm/models-updated'") && !data.includes('"llm/models-updated"'),
    'DesktopWorkspaceData：不得写死上游事件字面量 llm/models-updated（应使用 dshcompat 导出常量）');

  // ---------- D. 模型目录缓存失效与 watcher 刷新链 ----------
  const changed = sliceBetween(host, 'modelCatalogChanged(): void {', '\n  }');
  need(changed.includes('this.modelCatalogRequest = undefined;') && changed.includes('this.modelCatalogSettled = false;'),
    'DesktopHostActions.modelCatalogChanged 必须清空 modelCatalogRequest/modelCatalogSettled（否则返回缓存旧空目录）');
  need(changed.includes('this.modelCatalogWatchers?.forEach(') && changed.includes('this.modelProvidersChanged();'),
    'DesktopHostActions.modelCatalogChanged 必须广播 modelCatalog watchers 并刷新 modelProviders');
  need(/host\.watchModelCatalog\(\(\): void => \{\s*if \(this\.sessionId && !this\.closed\) \{ this\.loadModels\(\); \}\s*\}\);/.test(conv),
    'DesktopConversation：watchModelCatalog 需触发 loadModels()（会话模型选择器刷新）');

  return problems;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const entries = [
    [REMOTE_EVENTS, 'remoteEvents'], [DSHCOMPAT_INDEX, 'index'], [WORKSPACE_DATA, 'workspaceData'],
    [HOST_ACTIONS, 'hostActions'], [CONVERSATION, 'conversation']
  ];
  const texts = {};
  for (const [rel, key] of entries) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) {
      console.error(`✗ 缺少受检文件：${rel}`);
      process.exit(1);
    }
    texts[key] = readFileSync(abs, 'utf8');
  }
  const problems = judge(texts);
  if (problems.length) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    console.error(`✗ llm-models-event-r24 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS R24 任务12：llm/models-updated 已加入转发白名单并导出，DesktopWorkspaceData 已接入 modelCatalogChanged 刷新模型目录');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['旧：RemoteEvents 未加入 llm/models-updated 白名单', 'remoteEvents', (t) => t.replace(
        /^\s*\{ event: 'llm\/models-updated',[^\n]*\n/m, ''), /llm\/models-updated|白名单/],
      ['旧：RemoteEvents 缺少 EVENT_LLM_MODELS_UPDATED 导出', 'remoteEvents', (t) => t.replace(
        "export const EVENT_LLM_MODELS_UPDATED: string = 'llm/models-updated';\n", ''),
        /EVENT_LLM_MODELS_UPDATED/],
      ['旧：Index.ets 未导出 EVENT_LLM_MODELS_UPDATED', 'index', (t) => t.replace('  EVENT_LLM_MODELS_UPDATED,\n', ''),
        /EVENT_LLM_MODELS_UPDATED/],
      ['旧：Index.ets 丢失 EVENT_LLM_ADAPTERS_UPDATED 导出', 'index', (t) => t.replace('  EVENT_LLM_ADAPTERS_UPDATED,\n', ''),
        /EVENT_LLM_ADAPTERS_UPDATED/],
      ['旧：DesktopWorkspaceData 未导入 EVENT_LLM_MODELS_UPDATED', 'workspaceData', (t) => t.replace(
        '  EVENT_LLM_MODELS_UPDATED,\n', ''), /EVENT_LLM_MODELS_UPDATED/],
      ['旧：DesktopWorkspaceData 只认 adapters-updated（旧事件不调用 modelCatalogChanged）', 'workspaceData', (t) => t.replace(
        'if (event === EVENT_LLM_ADAPTERS_UPDATED || event === EVENT_LLM_MODELS_UPDATED) {\n          this.actions.modelCatalogChanged();\n        }',
        'if (event === EVENT_LLM_ADAPTERS_UPDATED) { this.actions.modelCatalogChanged(); }'),
        /EVENT_LLM_MODELS_UPDATED/],
      ['旧：adapters-updated → modelCatalogChanged 分支被移除', 'workspaceData', (t) => t.replace(
        'if (event === EVENT_LLM_ADAPTERS_UPDATED || event === EVENT_LLM_MODELS_UPDATED) {\n          this.actions.modelCatalogChanged();\n        }',
        'if (event === EVENT_LLM_MODELS_UPDATED) { this.actions.modelCatalogChanged(); }'),
        /EVENT_LLM_ADAPTERS_UPDATED/],
      ['回归：凭据事件不再刷新 modelProviders', 'workspaceData', (t) => t.replace(
        'if (event === EVENT_CREDENTIALS_RECORD_UPDATED || event === EVENT_CREDENTIALS_REFERENCE_UPDATED) {\n          this.actions.modelProvidersChanged();\n        }', ''),
        /凭据事件/],
      ['回归：onboarding.credentialsChanged 触发条件丢失', 'workspaceData', (t) => t.replace(
        'if (event === EVENT_LLM_ADAPTERS_UPDATED || event === EVENT_CREDENTIALS_REFERENCE_UPDATED) {\n          this.onboarding.credentialsChanged();\n        }', ''),
        /credentialsChanged/],
      ['回归：上层写死 llm/models-updated 字面量', 'workspaceData', (t) => t.replace(
        'event === EVENT_LLM_MODELS_UPDATED', "event === 'llm/models-updated'"),
        /字面量/],
      ['旧：modelCatalogChanged 不清空 modelCatalogRequest（返回旧空缓存）', 'hostActions', (t) => t.replace(
        'this.modelCatalogRequest = undefined;\n    this.modelCatalogSettled = false;\n', ''),
        /modelCatalogRequest|旧空缓存/],
      ['回归：modelCatalogChanged 不广播 modelProvidersChanged', 'hostActions', (t) => t.replace(
        'this.modelCatalogWatchers?.forEach((listener: () => void): void => { listener(); });\n    this.modelProvidersChanged();',
        'this.modelCatalogWatchers?.forEach((listener: () => void): void => { listener(); });'),
        /modelProviders/],
      ['旧：DesktopConversation watchModelCatalog 不触发 loadModels', 'conversation', (t) => t.replace(
        'if (this.sessionId && !this.closed) { this.loadModels(); }', ''),
        /watchModelCatalog|loadModels/],
    ];
    let missed = 0;
    for (const [label, key, mutate, expect] of mutations) {
      const next = mutate(texts[key]);
      if (next === texts[key]) {
        console.error(`✗ 自检：变异锚点未命中（${label}）`);
        missed += 1;
        continue;
      }
      if (!judge({ ...texts, [key]: next }).some((problem) => expect.test(problem))) {
        console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红（旧无白名单/缺导出/旧事件不刷新/写死字面量/缓存与 watcher 回退）。`);
  }
}