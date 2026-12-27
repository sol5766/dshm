import { getArray, getBoolean, getNumber, getRecord, getString } from 'connection';
import type { DesktopPluginComponentSearchFactory, DesktopPluginComponentSearchKeys } from './DesktopPluginComponentSearch';

export interface DesktopCommand {
  name: string;
  alias: string;
  label: string;
  description: string;
  kind: string;
  hint?: string;
  attachments: boolean;
  /** R205 P1.1：第三方 commandUi 贡献行透传的禁用态（Host / 内置行为不变）。 */
  disabled?: boolean;
  /** R205 P1.1：贡献行选中态（单选高亮由命令菜单表面既有通道承载）。 */
  checked?: boolean;
  /** 贡献行上游图标键；本地映射未收录时回退 undefined（不显示图标）。 */
  iconKey?: string;
  /** Host 已着色的原版 SVG 数据 URI（固定前缀 base64，≤12 KiB）；不信任任意路径。 */
  iconData?: string;
  /** 贡献行在原版命令控制器候选里的稳定 id（`cmd:source:index`），用于点选路由回既有桥。 */
  rowId?: string;
  /** 贡献行所属原版控制器来源（`controller.pick` 的 source 参数）。 */
  source?: string;
}

/**
 * R205 P1.1：第三方 commandUi.register / decorate 贡献行，取自既有命令菜单表面
 * 已校验的快照（不新增未登记桥方法）。字段口径对齐上游 `InputTriggerCandidate`：
 * 名称 `label ?? name`、图标键、选中 / 禁用态与点选路由 id。
 */
export interface DesktopCommandContribution {
  rowId: string;
  source: string;
  name: string;
  label: string;
  description: string;
  iconKey: string;
  iconData?: string;
  disabled: boolean;
  checked: boolean;
}

/** command 插件行原图镜像协议：与 file-actions 同口径，仅接受有界 SVG base64 data URI。 */
export const DESKTOP_COMMAND_ICON_DATA_PREFIX: string = 'data:image/svg+xml;base64,';
export const DESKTOP_COMMAND_ICON_DATA_MAX_CHARS: number = 12 * 1024;

export function desktopCommandIconData(value?: string): string {
  if (value === undefined || value.length <= DESKTOP_COMMAND_ICON_DATA_PREFIX.length ||
    value.length > DESKTOP_COMMAND_ICON_DATA_MAX_CHARS || !value.startsWith(DESKTOP_COMMAND_ICON_DATA_PREFIX)) {
    return '';
  }
  const payload: string = value.slice(DESKTOP_COMMAND_ICON_DATA_PREFIX.length);
  if (payload.length % 4 !== 0 || !new RegExp('^[A-Za-z0-9+/]+={0,2}$').test(payload)) { return ''; }
  return value;
}

export interface DesktopSlashToken {
  start: number;
  end: number;
  leading: boolean;
  query: string;
}

export interface DesktopCommandInvocation {
  token: string;
  suffix: string;
}

export interface DesktopCommandRecord {
  id: string;
  sequence: number;
  completed: number;
  name: string;
  args: string;
  outcome: string;
  text: string;
  sourceSequence: number;
}

export function desktopCommandCatalog(value?: Object): DesktopCommand[] | undefined {
  const wrapper: Record<string, Object> = { 'items': value ?? '' };
  const items = getArray(value, 'items') ?? getArray(wrapper, 'items');
  if (items === undefined) { return undefined; }
  const result: DesktopCommand[] = [];
  for (const row of items) {
    const name = getString(row, 'name') ?? '';
    if (!new RegExp('^[a-z][a-z0-9_-]*$').test(name)) { continue; }
    const input = getRecord(row, 'input');
    const command: DesktopCommand = { name: name, alias: name, label: name,
      description: getString(row, 'description') ?? '', kind: 'host', hint: getString(input, 'hint'),
      attachments: getBoolean(input, 'attachments') === true };
    // 展示文案不落中文：六个内置命令的 label/description 由 DesktopCommandLocale.desktopCommandFace(locale, kind)
// 按会话语言在展示层给出（8 语言，随包 WebUI 真源）；file/model 在展示层走 desktop_command_* 资源键。
    // alias 保留中文作为历史斜杠输入别名（findDesktopCommand 按 kind 校验解析，与展示语言解耦）。
    switch (getString(row, 'definitionId')) {
      case '@deepseek-ai/dsh-command-goal':
        command.alias = '目标'; command.label = name; command.description = ''; command.kind = 'goal'; break;
      case '@deepseek-ai/dsh-plan-mode':
        command.alias = '计划'; command.label = name; command.description = ''; command.kind = 'plan'; break;
      case '@deepseek-ai/dsh-command-feedback':
        command.alias = '反馈'; command.label = name; command.description = ''; command.kind = 'feedback'; break;
      case '@deepseek-ai/dsh-command-compact':
        command.alias = '压缩'; command.label = name; command.description = ''; command.kind = 'compact'; break;
      case '@deepseek-ai/dsh-permission-presets':
        command.alias = '权限'; command.label = name; command.description = ''; command.kind = 'permission'; break;
      case '@deepseek-ai/dsh-session-log-export':
        command.alias = '导出'; command.label = name; command.description = ''; command.kind = 'export'; break;
      default: break;
    }
    result.push(command);
  }
  return result;
}

export function commandInvocation(text: string): DesktopCommandInvocation | undefined {
  const line = text.trim();
  const match = new RegExp('^/(\\S+)').exec(line);
  return match === null ? undefined : { token: match[1], suffix: line.slice(match[0].length) };
}

// 内置/原生命令的斜杠别名 → kind。kind 在 desktopCommandCatalog 中只按 definitionId 判定，
// 因此第三方普通命令（kind 为 host）不会因自身 name/alias 被当成内置命令解析。
const COMMAND_ALIAS_KINDS: Record<string, string> = {
  'goal': 'goal', '目标': 'goal', '目標': 'goal', 'Objetivo': 'goal', 'Objectif': 'goal',
  'Ziel': 'goal', 'Цель': 'goal',
  'plan': 'plan', '计划': 'plan', '計画': 'plan', 'Planificar': 'plan', 'Planifier': 'plan',
  'Planen': 'plan', 'План': 'plan', 'Plano': 'plan',
  'feedback': 'feedback', '反馈': 'feedback',
  'compact': 'compact', '压缩': 'compact',
  'permission': 'permission', '权限': 'permission',
  'export': 'export', '导出': 'export',
  'file': 'file', '文件': 'file',
  'model': 'model', '模型': 'model'
};

/**
 * 解析斜杠命令：先精确匹配 canonical name（大小写敏感，与上游 resolveCommand 一致），
 * 未命中时仅按内置/原生 kind 解析约定的本地化别名；普通第三方命令不参与别名解析。
 */
export function findDesktopCommand(commands: DesktopCommand[], token: string): DesktopCommand | undefined {
  const trimmed = token.trim();
  const name = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
  const byName = commands.find((item: DesktopCommand): boolean => item.name === name);
  if (byName !== undefined) { return byName; }
  const kind = COMMAND_ALIAS_KINDS[name];
  if (kind === undefined) { return undefined; }
  return commands.find((item: DesktopCommand): boolean => item.kind === kind);
}

export function resolveDesktopCommand(commands: DesktopCommand[], token: string): DesktopCommand | undefined {
  return findDesktopCommand(commands, token);
}

export function desktopComposerArgumentToken(draft: string): string {
  if (!draft.startsWith('/') || draft.includes('\n') || draft.includes('\r')) { return ''; }
  const text = draft.trimEnd();
  if (text === draft) { return ''; }
  const invocation = commandInvocation(text);
  return invocation !== undefined && !invocation.suffix ? invocation.token : '';
}

export function activeDesktopSlash(text: string, caret: number): DesktopSlashToken | undefined {
  const word = new RegExp('[\\p{L}\\p{N}_]', 'u');
  const space = new RegExp('\\s');
  for (let index = Math.min(caret, text.length) - 1; index >= 0; index--) {
    const char = text.charAt(index);
    if (space.test(char)) { return undefined; }
    if (char !== '/') { continue; }
    const previous = text.charAt(index - 1);
    if (previous === '/' || word.test(previous) ||
      (previous === ':' && index > 1 && !space.test(text.charAt(index - 2)))) { continue; }
    const query = text.slice(index + 1, caret);
    if (query.includes('/')) { return undefined; }
    return { start: index, end: caret, leading: text.search(new RegExp('\\S')) === index, query: query };
  }
  return undefined;
}

/**
 * 加号一级菜单的分组与顺序规则，对齐随包 WebUI
 * dsh-client-ui-commands/src/client/presentation.ts 的 sectionRows：
 *
 * - Add 区：file → goal → plan → feedback（使用频次序，缺行跳过）；
 * - Commands 区：compact → permission → model → export；名单之外的目录行与客户端贡献行
 *   按输入顺序收尾在 Commands 区；
 * - 空查询按此分组；有查询走共享名称/别名排序，不再分组。
 *
 * 候选合成顺序（service.ts candidates）：Host 目录行在前，客户端贡献行在后；
 * 贡献与 Host 同名在原版 fail-loud，原生侧保留目录行、不重复挂载贡献行。
 * 贡献行自身的 popup/action 仍由原版插件命令通道承载（回退入口不删）。
 */

/** Add 区固定顺序（presentation.ts SECTION_ROWS.add）。 */
export const PLUS_MENU_ADD_ROWS: string[] = ['file', 'goal', 'plan', 'feedback'];

/** Commands 区固定顺序（presentation.ts SECTION_ROWS.commands）。 */
export const PLUS_MENU_COMMAND_ROWS: string[] = ['compact', 'permission', 'model', 'export'];

/** 一行归属的菜单分组；两份名单之外的命令收尾在 Commands 区。 */
export function desktopPlusMenuSection(command: string): 'add' | 'command' {
  return PLUS_MENU_ADD_ROWS.indexOf(command) >= 0 ? 'add' : 'command';
}

/** 空查询排序位次：Add 区固定序 → Commands 区固定序 → 未列名行保持输入序（位次取名单总长）。 */
export function desktopPlusMenuOrderIndex(command: string): number {
  const addIndex: number = PLUS_MENU_ADD_ROWS.indexOf(command);
  if (addIndex >= 0) {
    return addIndex;
  }
  const commandIndex: number = PLUS_MENU_COMMAND_ROWS.indexOf(command);
  if (commandIndex >= 0) {
    return PLUS_MENU_ADD_ROWS.length + commandIndex;
  }
  return PLUS_MENU_ADD_ROWS.length + PLUS_MENU_COMMAND_ROWS.length;
}

export function commandCandidates(commands: DesktopCommand[], query: string, leading: boolean,
  search?: DesktopPluginComponentSearchFactory,
  contributions?: DesktopCommandContribution[]): DesktopCommand[] {
  // 原生候选只保留稳定 name/alias（中文别名用于输入命中）与 kind；展示层 commandTitle/commandDetail
// 对 file/model 走资源键，不再在此写中文 label/description。
  const native: DesktopCommand[] = [
    { name: 'file', alias: '文件', label: 'file', description: '', kind: 'file', attachments: true },
    { name: 'model', alias: '模型', label: 'model', description: '', kind: 'model', attachments: false }
  ];
  const catalog: DesktopCommand[] = [...commands, ...native.filter((choice: DesktopCommand): boolean =>
    !commands.some((command: DesktopCommand): boolean => command.name === choice.name))];
  // R205 P1.1：Host 目录行 + 内置行在前，第三方贡献行收尾 Commands 区；同名（忽略大小写）
  // 保留目录行，贡献行不重复挂载。贡献名称取 label ?? name，图标键 / 选中 / 禁用态透传。
  const catalogNames: Set<string> = new Set(catalog.map((item: DesktopCommand): string => item.name.toLowerCase()));
  const contributionCommands: DesktopCommand[] = (contributions ?? [])
    .filter((contribution: DesktopCommandContribution): boolean => !catalogNames.has(contribution.name.toLowerCase()))
    .map((contribution: DesktopCommandContribution): DesktopCommand => ({
      name: contribution.name,
      alias: contribution.name,
      label: contribution.label.length > 0 ? contribution.label : contribution.name,
      description: contribution.description,
      kind: 'contribution',
      hint: undefined,
      attachments: false,
      disabled: contribution.disabled,
      checked: contribution.checked,
      iconKey: contribution.iconKey,
      iconData: contribution.iconData,
      rowId: contribution.rowId,
      source: contribution.source
    }));
  const all = [...catalog, ...contributionCommands];
  const eligible = all.filter((item: DesktopCommand): boolean => leading || item.hint === undefined || item.kind === 'feedback');
  if (query && search !== undefined) {
    const keys = eligible.map((item: DesktopCommand): DesktopPluginComponentSearchKeys =>
      ({ fuzzy: [item.name, item.alias, item.label], substring: [] }));
    return search(keys)(query).map((index: number): DesktopCommand => eligible[index]);
  }
  const needle = query.toLowerCase();
  return eligible.filter((item: DesktopCommand): boolean =>
    !needle || [item.name, item.alias, item.label].some((term: string): boolean => term.toLowerCase().includes(needle)))
    .sort((left: DesktopCommand, right: DesktopCommand): number => {
      if (needle && (left.name === needle || left.alias === needle) !== (right.name === needle || right.alias === needle)) {
        return left.name === needle || left.alias === needle ? -1 : 1;
      }
      return desktopPlusMenuOrderIndex(left.name) - desktopPlusMenuOrderIndex(right.name);
    });
}

export function observeDesktopCommand(records: Map<string, DesktopCommandRecord>, event?: Object): void {
  const type = getString(event, 'type');
  if (type !== 'command/run' && type !== 'command/done') { return; }
  const body = getRecord(event, 'data');
  const id = getString(body, 'commandId') ?? '';
  const sequence = getNumber(event, 'seq') ?? -1;
  if (!id || sequence < 0) { return; }
  const row: DesktopCommandRecord = records.get(id) ?? { id: id, sequence: -1, completed: -1,
    name: '', args: '', outcome: '', text: '', sourceSequence: -1 };
  if (type === 'command/run' && (row.sequence < 0 || sequence <= row.sequence)) {
    row.sequence = sequence;
    row.name = getString(body, 'name') ?? '';
    row.args = getString(body, 'args') ?? '';
  } else if (type === 'command/done' && sequence >= row.completed) {
    row.completed = sequence;
    row.outcome = getString(body, 'kind') ?? '';
    row.text = getString(body, 'text') ?? '';
    row.sourceSequence = getNumber(body, 'sourceEventSeq') ?? -1;
  }
  records.set(id, row);
}
