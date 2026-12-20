import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

export function checkCommandIdentity(root) {
  const problems = [];
  const fail = (text) => problems.push(text);
  const dir = join(root, 'entry/src/main/ets/desktop/');
  const commandsSrc = readFileSync(join(dir, 'DesktopCommands.ets'), 'utf8').replace(/\r\n/g, '\n');
  const paneSrc = readFileSync(join(dir, 'DesktopConversationPane.ets'), 'utf8').replace(/\r\n/g, '\n');

  const mapStart = commandsSrc.indexOf('const COMMAND_ALIAS_KINDS');
  const mapEnd = mapStart < 0 ? -1 : commandsSrc.indexOf('};', mapStart);
  const fnStart = commandsSrc.indexOf('export function findDesktopCommand(');
  const fnEnd = fnStart < 0 ? -1 : commandsSrc.indexOf('\n}', fnStart);
  if (mapStart < 0 || mapEnd < 0 || fnStart < 0 || fnEnd < 0) {
    fail('DesktopCommands 缺少 COMMAND_ALIAS_KINDS 或 findDesktopCommand 锚点');
    return problems;
  }
  const code = commandsSrc.slice(mapStart, mapEnd + 2) + '\n'
    + commandsSrc.slice(fnStart, fnEnd + 2).replace(/^export\s+/, '');
  const { COMMAND_ALIAS_KINDS: kinds, findDesktopCommand } =
    runInNewContext(stripTypeScriptTypes(code) + '\n;({ COMMAND_ALIAS_KINDS, findDesktopCommand })');

  const tokenStart = paneSrc.indexOf('  private commandToken(');
  const tokenEnd = tokenStart < 0 ? -1 : paneSrc.indexOf('\n  }', tokenStart);
  const entry = (name) => {
    const match = new RegExp(`const\\s+${name}\\s*:\\s*string\\s*=\\s*'([^']+)'`).exec(paneSrc);
    return match ? match[1] : '';
  };
  const commandEntry = entry('DESKTOP_ORIGINAL_COMMAND_ENTRY');
  const dockEntry = entry('DESKTOP_ORIGINAL_DOCK_ENTRY');
  if (tokenStart < 0 || tokenEnd < 0) {
    fail('DesktopConversationPane 缺少 commandToken 锚点');
    return problems;
  }
  const tokenFn = paneSrc.slice(tokenStart, tokenEnd + 4)
    .replace(/^\s*private\s+commandToken\([^)]*\)\s*:\s*string\s*\{/, 'function commandToken(row) {');
  const { commandToken } = runInNewContext(stripTypeScriptTypes(tokenFn) + '\n;({ commandToken })');

  const by = (name, alias, kind) => ({ name, alias, label: name, description: '', kind, attachments: false });
  const nameCommand = by('目标', 'shadow', 'host');
  const goal = by('goal', '目标', 'goal');
  if (findDesktopCommand([goal, nameCommand], '目标') !== nameCommand ||
      findDesktopCommand([goal, nameCommand], '/目标') !== nameCommand) {
    fail('精确 name 未优先于内置别名解析');
  }
  const legacyName = by('plan', 'custom', 'host');
  const builtinPlan = by('official-plan', '计划', 'plan');
  if (findDesktopCommand([builtinPlan, legacyName], 'plan') !== legacyName ||
      findDesktopCommand([builtinPlan, legacyName], '/plan') !== legacyName) {
    fail('旧入口同名合法命令不可达或未走精确 name');
  }

  const allowed = new Set(['goal', 'plan', 'feedback', 'compact', 'permission', 'export', 'file', 'model']);
  const expected = { '目标': 'goal', '计划': 'plan', '反馈': 'feedback', '压缩': 'compact',
    '权限': 'permission', '导出': 'export', '文件': 'file', '模型': 'model' };
  for (const [alias, kind] of Object.entries(expected)) {
    if (kinds[alias] !== kind) fail(`内置中文别名 ${alias} 未指向 ${kind}`);
  }
  for (const [alias, kind] of Object.entries(kinds)) {
    if (!allowed.has(kind)) { fail(`别名 ${alias} 指向未授权 kind ${kind}`); continue; }
    const builtin = by(kind + '-cmd', alias, kind);
    const thirdParty = by('third-' + kind, alias, 'host');
    if (findDesktopCommand([thirdParty, builtin], alias) !== builtin ||
        findDesktopCommand([thirdParty, builtin], '/' + alias) !== builtin) {
      fail(`本地别名 ${alias} 未仅解析到授权内置 kind ${kind}`);
    }
    if (findDesktopCommand([thirdParty], alias) !== undefined) {
      fail(`同名第三方命令借别名 ${alias} 越权解析`);
    }
  }
  for (const token of ['/GOAL', 'GOAL', '/Goal', '/PLAN', 'Plan']) {
    if (findDesktopCommand([goal, builtinPlan], token) !== undefined) fail(`大写输入 ${token} 不应触发解析`);
  }

  const thirdToken = by('my_tool-2', '我的工具', 'host');
  if (commandToken(thirdToken) !== '/my_tool-2') fail('非内置 name≠alias 未走 canonical name');
  if (commandToken(goal) !== '/goal') fail('内置命令 token 未走 canonical name');
  if (!commandEntry || !dockEntry) fail('缺少固定入口 ID');
  if (commandEntry && commandEntry === dockEntry) fail('固定入口 ID 重复');
  const legalName = /^[a-z][a-z0-9_-]*$/;
  for (const [label, id] of [['command', commandEntry], ['dock', dockEntry]]) {
    if (!id) continue;
    if (legalName.test(id) || commandToken(by(id, 'entry-alias', 'host')) === '/' + id) {
      fail(`固定入口 ${label} ID 与合法命令名冲突`);
    }
  }
  return problems;
}
