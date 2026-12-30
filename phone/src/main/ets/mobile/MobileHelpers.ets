/**
 * 手机原生界面纯工具函数：时间/标题格式化、设置项文案、对话条目哈希与会话辅助逻辑。
 * 从 MobileShell.ets 拆出，均不依赖页面 @State 状态。
 */
import { common } from '@kit.AbilityKit';
import { curves } from '@kit.ArkUI';
import { vibrator } from '@kit.SensorServiceKit';
import {
  SettingKind, ToolKind, ToolState, TrajectoryKind, formatAccountBalance, formatBytes, formatDuration,
  toolKindOf, toolStateLabel
} from 'appstate';
import type {
  AccountWallet,
  ActionNotice,
  HubSnapshot,
  PermissionOption,
  SessionListItem,
  SettingChoice,
  SettingItem,
  TrajectoryItem
} from 'appstate';
import { getArray, getBoolean, getRecord, getString, isStringArray, parseJson, toStringArray } from 'connection';
import { HeadsetVoiceController, KEY_ACCOUNT_BROWSER_LOGIN, localized } from 'platform';
import type { CachedPermissionOption, PickedFile } from 'platform';
import { Light } from './MobileTheme';
import {
  LOCAL_HOST_ID,
  TAB_HOME,
  TAB_ME,
  TAB_SESSIONS,
  TAB_TASKS
} from './MobileModels';
import type { ConversationEntry, ConversationPart, SessionGroupPage } from './MobileModels';
import {
  busyEnterSteers as pureBusyEnterSteers,
  conversationBodyFontSize as pureConversationBodyFontSize,
  conversationCodeFontSize as pureConversationCodeFontSize,
  generalChoiceText as pureGeneralChoiceText,
  generalGroupIconKind as pureGeneralGroupIconKind,
  generalGroupLabel as pureGeneralGroupLabel,
  generalGroupSummary as pureGeneralGroupSummary,
  generalItemHint as pureGeneralItemHint,
  generalItemLabel as pureGeneralItemLabel,
  generalSettingValueText as pureGeneralSettingValueText,
  generalSettingVisible as pureGeneralSettingVisible
} from './MobileSettingsCopy';

export function tabBarIconColor(selected: boolean, dark: boolean): string {
  if (selected) {
    return dark ? '#317AF7' : '#0A59F7';
  }
  return dark ? '#99FFFFFF' : '#99000000';
}

export function themePreferenceInSnapshot(snapshot: HubSnapshot): string {
  for (let i: number = 0; i < snapshot.settings.length; i++) {
    const items: SettingItem[] = snapshot.settings[i].items;
    for (let j: number = 0; j < items.length; j++) {
      if (items[j].key === 'ui-theme.preference') {
        return items[j].textValue;
      }
    }
  }
  return '';
}

export function clockLabel(ms: number): string {
  if (ms <= 0) {
    return '';
  }
  const d: Date = new Date(ms);
  const hh: string = d.getHours() < 10 ? `0${d.getHours()}` : `${d.getHours()}`;
  const mm: string = d.getMinutes() < 10 ? `0${d.getMinutes()}` : `${d.getMinutes()}`;
  return `${hh}:${mm}`;
}

export function setAccountBrowserLogin(active: boolean): void {
  const current: boolean = AppStorage.get<boolean>(KEY_ACCOUNT_BROWSER_LOGIN) ?? false;
  if (current !== active) {
    AppStorage.setOrCreate<boolean>(KEY_ACCOUNT_BROWSER_LOGIN, active);
  }
}

export function walletListText(wallets: AccountWallet[]): string {
  const parts: string[] = [];
  for (let i = 0; i < wallets.length; i++) {
    const wallet: AccountWallet = wallets[i];
    parts.push(formatAccountBalance(wallet.balance, wallet.currency));
  }
  return parts.join(' · ');
}

export function headsetVoiceEnabled(json: string): boolean {
  if (json.length === 0) {
    return false;
  }
  try {
    const parsed: Record<string, Object> = JSON.parse(json) as Record<string, Object>;
    return parsed['enabled'] === true;
  } catch (_e) {
    return false;
  }
}

export function headsetVoiceText(json: string): string {
  if (json.length === 0) {
    return '状态：已关闭';
  }
  try {
    const parsed: Record<string, Object> = JSON.parse(json) as Record<string, Object>;
    const error: string = typeof parsed['error'] === 'string' ? parsed['error'] as string : '';
    if (error.length > 0) {
      return error;
    }
    const phase: string = typeof parsed['phase'] === 'string' ? parsed['phase'] as string : '';
    const phaseLabels: Record<string, string> = {
      'disabled': '已关闭',
      'idle': '等待耳机键',
      'listening': '正在听写',
      'transcribing': '正在识别',
      'thinking': '正在执行',
      'speaking': '正在播报',
      'error': '异常'
    };
    const label: string = phaseLabels[phase] !== undefined ? phaseLabels[phase] : '已关闭';
    const title: string = typeof parsed['sessionTitle'] === 'string' ? parsed['sessionTitle'] as string : '';
    return title.length > 0 ? `${label} · 当前会话：${title}` : label;
  } catch (_e) {
    return '状态：已关闭';
  }
}

export function toggleHeadsetVoice(on: boolean): void {
  try {
    HeadsetVoiceController.sharedInstance().toggle(on ? '1' : '0');
  } catch (_e) { /* ignore */ }
}

export function permissionOptionsFromCache(list: CachedPermissionOption[] | undefined): PermissionOption[] {
  const result: PermissionOption[] = [];
  if (list === undefined) {
    return result;
  }
  for (let i: number = 0; i < list.length; i++) {
    const one: CachedPermissionOption = list[i];
    result.push({ value: one.value, name: one.name, description: one.description });
  }
  return result;
}

export function cachedPermissionOptionsForDisk(list: PermissionOption[]): CachedPermissionOption[] {
  const result: CachedPermissionOption[] = [];
  for (let i: number = 0; i < list.length; i++) {
    const one: PermissionOption = list[i];
    result.push({ value: one.value, name: one.name, description: one.description });
  }
  return result;
}

export function samePermissionOptionList(a: PermissionOption[], b: PermissionOption[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i: number = 0; i < a.length; i++) {
    if (a[i].value !== b[i].value || a[i].name !== b[i].name
      || a[i].description !== b[i].description) {
      return false;
    }
  }
  return true;
}

export function isSubagentSession(item: SessionListItem): boolean {
  return item.origin === 'subagent' || item.parentSessionId.length > 0;
}

/**
 * 读取 Host 会话列表投影里的「空白/未开始」显式标记。
 *
 * 协议线形（hostcore/thirdparty/ds-harness-remote 的 sessionSummary）：
 * 顶层 `blank` 与 `projections.values.sessionListMetadata.blank` 同源；
 * 新会话在未发出首条提示词前为 true，首条提示词进入后置 false（失败回滚才恢复）。
 * 字段缺失/类型不符返回 undefined（未知状态，不能当空白隐藏）；
 * 任一显式 false 都是「已有消息/活动」证据，优先于另一处的 true，避免误伤真实会话。
 * 绝不读取标题判断空白——真实会话标题也可能为空、回退为工作区名或「新会话」。
 */
function sessionListBlankFlag(item: SessionListItem): boolean | undefined {
  const topLevel: boolean | undefined = getBoolean(item.raw, 'blank');
  let metadata: boolean | undefined = undefined;
  const projections: Object | undefined = getRecord(item.raw, 'projections');
  if (projections !== undefined) {
    const values: Object | undefined = getRecord(projections, 'values');
    if (values !== undefined) {
      const listMetadata: Object | undefined = getRecord(values, 'sessionListMetadata');
      if (listMetadata !== undefined) {
        metadata = getBoolean(listMetadata, 'blank');
      }
    }
  }
  if (topLevel === false || metadata === false) {
    return false;
  }
  if (topLevel === true || metadata === true) {
    return true;
  }
  return undefined;
}

/** Host 是否给出可靠的「已开始」证据：显式非空白、或运行中的活动状态。 */
export function sessionHasStartedEvidence(item: SessionListItem): boolean {
  if (item.running) {
    return true;
  }
  if (sessionListBlankFlag(item) === false) {
    return true;
  }
  if (getBoolean(item.raw, 'running') === true) {
    return true;
  }
  return false;
}

/**
 * 是否为可靠的「未开始空白会话」：
 * 仅在 Host 显式空白且无活动证据时成立；未知状态（字段缺失）或投影为 false 一律不隐藏。
 */
export function sessionIsBlankNotStarted(item: SessionListItem): boolean {
  if (sessionHasStartedEvidence(item)) {
    return false;
  }
  const flag: boolean | undefined = sessionListBlankFlag(item);
  if (flag !== undefined) {
    return flag;
  }
  return item.blank === true;
}

/**
 * 手机端会话列表行是否展示：
 * · 真会话与未知状态始终保留；
 * · 明确未开始的空白会话隐藏，但本地仍有草稿、刚发出首条消息或处于选中运行态时保留，
 *   确保草稿可达、创建进入不受影响、首发后立即出现在列表且不丢会话；
 * · 不以标题作为过滤依据，搜索/分组统一消费同一份可见列表。
 */
export function sessionVisibleInMobileList(item: SessionListItem, locallyStarted: boolean,
  hasLocalDraft: boolean, selectedRunning: boolean): boolean {
  if (locallyStarted || hasLocalDraft || selectedRunning) {
    return true;
  }
  return !sessionIsBlankNotStarted(item);
}

export function pathKey(path: string): string {
  let out: string = path;
  while (out.length > 1 && (out.charAt(out.length - 1) === '/' || out.charAt(out.length - 1) === '\\')) {
    out = out.substring(0, out.length - 1);
  }
  return out;
}

export function hostIdValue(id: string): string {
  return id === LOCAL_HOST_ID ? '' : id;
}

export function workspaceTail(path: string): string {
  if (path.length === 0) {
    return '';
  }
  let end: number = path.length;
  while (end > 0 && (path.charAt(end - 1) === '/' || path.charAt(end - 1) === '\\')) {
    end--;
  }
  let start: number = end;
  while (start > 0) {
    const ch: string = path.charAt(start - 1);
    if (ch === '/' || ch === '\\') {
      break;
    }
    start--;
  }
  return path.substring(start, end);
}

export function actionError(note: ActionNotice, okCodes: string[]): string {
  for (let i = 0; i < okCodes.length; i++) {
    if (note.code === okCodes[i]) {
      return '';
    }
  }
  const reason: string = note.params['reason'] ?? '';
  if (reason.length > 0) {
    return reason;
  }
  return note.code;
}

export function effortDisplayName(effort: string): string {
  const key: string = effort.trim().toLowerCase();
  if (key === 'off' || key === 'none') {
    return 'Off';
  }
  if (key === 'minimal') {
    return 'Minimal';
  }
  if (key === 'low' || key === 'light') {
    return 'Light';
  }
  if (key === 'medium') {
    return 'Medium';
  }
  if (key === 'high') {
    return 'High';
  }
  if (key === 'xhigh' || key === 'extra-high' || key === 'extra_high' || key === 'extrahigh') {
    return 'Extra High';
  }
  if (key === 'max') {
    return 'Max';
  }
  if (key === 'ultra') {
    return 'Ultra';
  }
  return effort.length > 0 ? effort.charAt(0).toUpperCase() + effort.substring(1) : '—';
}

export function effortTimeHaptic(): void {
  try {
    const effect: vibrator.VibrateTime = { type: 'time', duration: 40 };
    vibrator.startVibration(effect, { usage: 'touch' }).catch((_err: Object): void => {});
  } catch (err) { /* 无马达或触感关闭时静默 */ }
}

export function tabTimeHaptic(): void {
  try {
    const effect: vibrator.VibrateTime = { type: 'time', duration: 30 };
    vibrator.startVibration(effect, { usage: 'touch' }).catch((_err: Object): void => {});
  } catch (err) { /* 无马达或触感关闭时静默 */ }
}

export function generalSettingVisible(key: string): boolean {
  return pureGeneralSettingVisible(key);
}

export function generalGroupIconKind(title: string): string {
  return pureGeneralGroupIconKind(title);
}

export function generalGroupLabel(title: string): string {
  return pureGeneralGroupLabel(title);
}

export function generalGroupSummary(title: string): string {
  return pureGeneralGroupSummary(title);
}

export function generalChoiceText(key: string, value: string, fallback: string): string {
  return pureGeneralChoiceText(key, value, fallback);
}

export function conversationBodyFontSize(settingText: string): number {
  return pureConversationBodyFontSize(settingText);
}

export function conversationCodeFontSize(settingText: string): number {
  return pureConversationCodeFontSize(settingText);
}

export function busyEnterSteers(settingText: string): boolean {
  return pureBusyEnterSteers(settingText);
}

export function generalItemLabel(item: SettingItem): string {
  return pureGeneralItemLabel(item.key, item.label);
}

export function generalItemHint(item: SettingItem): string {
  return pureGeneralItemHint(item.key, item.hint);
}

export function generalItemSummary(item: SettingItem): string {
  if (item.kind === SettingKind.TOGGLE) {
    return item.boolValue ? '已开启' : '已关闭';
  }
  if (item.kind === SettingKind.CHOICE) {
    for (let i = 0; i < item.choices.length; i++) {
      const choice: SettingChoice = item.choices[i];
      if (choice.value === item.textValue) {
        return pureGeneralChoiceText(item.key, choice.value, choice.label);
      }
    }
    for (let i = 0; i < item.options.length; i++) {
      if (item.options[i] === item.textValue) {
        return pureGeneralChoiceText(item.key, item.options[i], item.options[i]);
      }
    }
    return item.textValue.length > 0
      ? pureGeneralChoiceText(item.key, item.textValue, item.textValue) : '未设置';
  }
  return item.textValue.length > 0
    ? pureGeneralSettingValueText(item.key, item.textValue) : '未设置';
}

export function homeStagedMeta(file: PickedFile): string {
  const kind: string = file.mediaType.indexOf('image/') === 0 ? '图片' : '文件';
  if (file.bytes < 1024) {
    return `${kind} · ${file.bytes} B`;
  }
  if (file.bytes < 1024 * 1024) {
    return `${kind} · ${Math.round(file.bytes / 1024)} KB`;
  }
  return `${kind} · ${(file.bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageStaged(file: PickedFile): boolean {
  return file.mediaType.indexOf('image/') === 0;
}

export function newConversationEntry(id: string, role: string, at: number, item: TrajectoryItem): ConversationEntry {
  return {
    id: id,
    role: role,
    at: at,
    model: '',
    body: '',
    reasoning: '',
    streaming: false,
    parts: [],
    tools: [],
    errors: '',
    item: item,
    key: ''
  };
}

export function joinConversationText(previous: string, next: string): string {
  if (previous.length === 0) {
    return next;
  }
  // 轨迹按事件 ID 合并。两个不同事件的正文即使相同也必须各保留一次。
  if (next.length === 0) {
    return previous;
  }
  return previous + '\n\n' + next;
}

/** 轨迹全量重投影会替换对象，工具和独立事件只有实际字段变化才需要更新。 */
function sameConversationItem(a: TrajectoryItem, b: TrajectoryItem): boolean {
  return a === b || (a.id === b.id && a.kind === b.kind && a.at === b.at && a.speaker === b.speaker
    && a.model === b.model && a.elapsedMs === b.elapsedMs && a.streaming === b.streaming
    && a.internal === b.internal && a.expanded === b.expanded && a.callId === b.callId
    && a.toolName === b.toolName && a.toolState === b.toolState && a.subagentName === b.subagentName
    && a.fileName === b.fileName && a.fileSize === b.fileSize && a.title === b.title
    && a.progress === b.progress && a.percent === b.percent && a.body === b.body
    && a.reasoning === b.reasoning && a.toolArgs === b.toolArgs && a.toolOutput === b.toolOutput);
}

export function sameConversationEntry(a: ConversationEntry, b: ConversationEntry): boolean {
  if (a.id !== b.id || a.role !== b.role || a.at !== b.at || a.model !== b.model
    || a.streaming !== b.streaming || a.parts.length !== b.parts.length || a.reasoning !== b.reasoning) {
    return false;
  }
  if (a.role === 'user') {
    return a.body === b.body;
  }
  if (a.role === 'item') {
    return sameConversationItem(a.item, b.item);
  }
  // 只比较按序片段的来源，不重复扫描拼接后的全文。工具与正文换位也要让旧行失效。
  for (let i = 0; i < a.parts.length; i++) {
    const left: ConversationPart = a.parts[i];
    const right: ConversationPart = b.parts[i];
    if (left.id !== right.id || left.kind !== right.kind || !sameConversationItem(left.item, right.item)) {
      return false;
    }
  }
  return true;
}

export function conversationEntryHasContent(entry: ConversationEntry): boolean {
  return entry.parts.length > 0 || entry.reasoning.length > 0 || entry.streaming;
}

/** 折叠时只检查短名称和命令参数。大段输出、正文及原始参数留到展开时读取。 */
export function isCommandTool(item: TrajectoryItem): boolean {
  if (item.kind !== TrajectoryKind.TOOL) {
    return false;
  }
  const name: string = item.toolName.substring(0, 128).trim().toLowerCase();
  return toolKindOf(name) === ToolKind.TERMINAL || /(^|[._:/-])(run_?command|command|cmd|sh|zsh)$/.test(name);
}

function activityLine(text: string, hideJson: boolean = false): string {
  const line: string = text.substring(0, 128).replace(/\s+/g, ' ').trim();
  if (line.length === 0 || (hideJson && (line.startsWith('{') || line.startsWith('[')))) {
    return '';
  }
  if (text.length <= 128) {
    return line;
  }
  return line.replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function commandLine(args: string): string {
  const head: string = args.substring(0, 128).trimStart();
  if (!head.startsWith('{')) {
    return activityLine(args, true);
  }
  // 不在列表构建期间解析大参数包，也不把解析失败的 JSON 作为命令展示。
  if (args.length > 8192) {
    return '';
  }
  const parsed: Object | undefined = parseJson(args);
  const keys: string[] = ['command', 'cmd', 'line', 'script'];
  for (let i = 0; i < keys.length; i++) {
    const key: string = keys[i];
    const value: string = activityLine(getString(parsed, key) ?? '', true);
    if (value.length > 0) {
      return value;
    }
    const argv: Object[] | undefined = getArray(parsed, key);
    if (argv !== undefined && argv.length > 0 && isStringArray(argv)) {
      return activityLine(toStringArray(argv).join(' '), true);
    }
  }
  return '';
}

function activityVerb(state: ToolState, command: boolean): Resource {
  if (state === ToolState.SUCCESS) {
    return command ? $r('app.string.chat_activity_ran') : $r('app.string.chat_activity_called');
  }
  if (state === ToolState.RUNNING) {
    return command ? $r('app.string.chat_activity_running') : $r('app.string.chat_activity_calling');
  }
  if (state === ToolState.FAILED) {
    return command ? $r('app.string.chat_activity_run_failed') : $r('app.string.chat_activity_call_failed');
  }
  if (state === ToolState.REJECTED) {
    return command ? $r('app.string.chat_activity_run_rejected') : $r('app.string.chat_activity_call_rejected');
  }
  return command ? $r('app.string.chat_activity_wait_run') : $r('app.string.chat_activity_wait_call');
}

export function activitySummary(item: TrajectoryItem, context: common.Context): string {
  if (item.kind === TrajectoryKind.TOOL) {
    const command: boolean = isCommandTool(item);
    const subject: string = (command ? commandLine(item.toolArgs) : '') || activityLine(item.toolName, true)
      || localized(context, $r('app.string.chat_activity_tool'));
    return localized(context, activityVerb(item.toolState, command)) + ' ' + subject;
  }
  const title: string = activityLine(item.title) || activityLine(item.subagentName) || activityLine(item.fileName);
  if (item.kind === TrajectoryKind.SUBAGENT || item.kind === TrajectoryKind.GOAL) {
    const label: string = localized(context, item.kind === TrajectoryKind.SUBAGENT
      ? $r('app.string.chat_activity_agent') : $r('app.string.chat_activity_goal'));
    return title.length > 0 && title !== label ? label + ' · ' + title : label;
  }
  if (title.length > 0) {
    return title;
  }
  if (item.kind === TrajectoryKind.JOB) {
    return localized(context, $r('app.string.chat_activity_tasks'));
  }
  if (item.kind === TrajectoryKind.DELIVERABLE) {
    return localized(context, $r('app.string.chat_activity_file'));
  }
  return localized(context, $r('app.string.chat_activity_event'));
}

/** 详情保留原始多行内容。投影有时将同一字段写到标题、进度和正文，避免重复呈现。 */
export function activityDetail(item: TrajectoryItem, context: common.Context): string {
  const lines: string[] = [];
  if (item.kind === TrajectoryKind.TOOL) {
    const name: string = item.toolName || localized(context, $r('app.string.chat_activity_tool'));
    lines.push(name + ' · ' + toolStateLabel(item.toolState));
    if (item.toolArgs.length > 0) {
      lines.push(localized(context, $r('app.string.chat_activity_args')) + '\n' + item.toolArgs);
    }
    if (item.toolOutput.length > 0) {
      lines.push(localized(context, $r('app.string.chat_activity_output')) + '\n' + item.toolOutput);
    }
  }
  const fields: string[] = [item.title, item.subagentName, item.fileName, item.progress, item.body];
  for (let i = 0; i < fields.length; i++) {
    const field: string = fields[i];
    if (field.length > 0 && field !== item.toolOutput && lines.indexOf(field) < 0) {
      lines.push(field);
    }
  }
  if (item.percent >= 0) {
    lines.push(`${item.percent}%`);
  }
  if (item.fileSize > 0) {
    lines.push(formatBytes(item.fileSize));
  }
  if (item.elapsedMs > 0) {
    lines.push(formatDuration(item.elapsedMs));
  }
  return lines.length > 0 ? lines.join('\n\n') : activitySummary(item, context);
}

export function sessionTitle(item: SessionListItem): string {
  if (item.blank) {
    return '新会话';
  }
  return item.title.length > 0 ? item.title : '未命名会话';
}

export function sessionCwdLabel(cwd: string): string {
  if (cwd.length === 0) {
    return '默认工作区';
  }
  const parts: string[] = cwd.split('/');
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i].length > 0) {
      return parts[i];
    }
  }
  return cwd;
}

export function timeLabel(ms: number): string {
  if (ms <= 0) {
    return '';
  }
  const diff: number = Date.now() - ms;
  if (diff < 60000) {
    return '刚刚';
  }
  if (diff < 3600000) {
    return `${Math.floor(diff / 60000)} 分钟前`;
  }
  if (diff < 86400000) {
    return `${Math.floor(diff / 3600000)} 小时前`;
  }
  const days: number = Math.floor(diff / 86400000);
  if (days < 30) {
    return `${days} 天前`;
  }
  const d: Date = new Date(ms);
  const month: number = d.getMonth() + 1;
  const day: number = d.getDate();
  return `${month}/${day}`;
}

export function greeting(): string {
  const hour: number = new Date().getHours();
  if (hour < 6) {
    return '夜深了';
  }
  if (hour < 12) {
    return '上午好';
  }
  if (hour < 18) {
    return '下午好';
  }
  return '晚上好';
}

export function hostStatusLabel(status: string): string {
  if (status === 'online') {
    return '在线';
  }
  if (status === 'reauth') {
    return '需重新授权';
  }
  if (status === 'incompatible') {
    return '版本不兼容';
  }
  if (status === 'connecting') {
    return '连接中';
  }
  return '离线';
}

export function hostStatusColor(status: string): string {
  if (status === 'online') {
    return Light.SUCCESS;
  }
  if (status === 'reauth' || status === 'incompatible') {
    return Light.WARNING;
  }
  return Light.TEXT_TERTIARY;
}

export function tabFromIndex(index: number): string {
  if (index === 1) {
    return TAB_SESSIONS;
  }
  if (index === 2) {
    return TAB_TASKS;
  }
  if (index === 3) {
    return TAB_ME;
  }
  return TAB_HOME;
}

export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 11) {
    return '早上好';
  }
  if (hour >= 11 && hour < 13) {
    return '中午好';
  }
  if (hour >= 13 && hour < 18) {
    return '下午好';
  }
  return '晚上好';
}

/** 紧凑模式下隐藏问候区，优先给输入卡与附件留出可滚动空间。 */
export function compactHomeViewport(height: number, keyboardOpen: boolean): boolean {
  return keyboardOpen || (height > 0 && height < 480);
}

/** 材质承载层上下各留 15vp 阴影，实际卡片对齐内容流中的占位。 */
export function homeComposerTopY(placeholderTop: number): number {
  return Math.max(0, placeholderTop - 15);
}

export function messageTime(at: number): string {
  if (at <= 0) {
    return '';
  }
  const d: Date = new Date(at);
  const hh: string = d.getHours() < 10 ? `0${d.getHours()}` : `${d.getHours()}`;
  const mm: string = d.getMinutes() < 10 ? `0${d.getMinutes()}` : `${d.getMinutes()}`;
  const now: Date = new Date();
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
    && d.getDate() === now.getDate()) {
    return `今天 ${hh}:${mm}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function speechText(markdown: string): string {
  const clean: string = markdown
    .replace(/```[\s\S]*?```/g, ' 代码块 ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_>~|#]/g, ' ')
    .replace(/\s+/g, ' ');
  return clean.trim();
}

export function subagentItemTitle(item: TrajectoryItem): string {
  return item.subagentName.length > 0 ? item.subagentName : (item.title.length > 0 ? item.title : '未命名子代理');
}

export function experimentalPluginModules(): string[] {
  // 与内置核心 cordis.patch.yml 的实验性插件条目一一对应（按实际模块名，不是 bundle 别名）。
  return [
    '@deepseek-ai/dsh-client-ui-connectors',
    '@deepseek-ai/dsh-client-ui-exec-host',
    '@deepseek-ai/dsh-client-ui-office-frame-forwarding',
    '@deepseek-ai/dsh-client-ui-plugin-market',
    '@deepseek-ai/dsh-client-ui-read-aloud',
    '@deepseek-ai/dsh-client-ui-slot-inspector',
    '@deepseek-ai/dsh-exec-host',
    '@deepseek-ai/dsh-exec-host-ssh-config',
    '@deepseek-ai/dsh-experimental-api-speech-to-text',
    '@deepseek-ai/dsh-experimental-auto-review',
    '@deepseek-ai/dsh-experimental-client-ui-cot-translation',
    '@deepseek-ai/dsh-experimental-client-ui-forge',
    '@deepseek-ai/dsh-experimental-client-ui-stats',
    '@deepseek-ai/dsh-experimental-client-ui-voice-input',
    '@deepseek-ai/dsh-experimental-forge',
    '@deepseek-ai/dsh-experimental-forge-github',
    '@deepseek-ai/dsh-experimental-forge-session',
    '@deepseek-ai/dsh-experimental-inspector',
    '@deepseek-ai/dsh-experimental-liveshare',
    '@deepseek-ai/dsh-experimental-session-inspector',
    '@deepseek-ai/dsh-experimental-speech-to-text',
    '@deepseek-ai/dsh-experimental-speech-to-text-sensevoice',
    '@deepseek-ai/dsh-experimental-tool-worktree',
    '@deepseek-ai/dsh-experimental-translator',
    '@deepseek-ai/dsh-experimental-worktree',
    '@deepseek-ai/dsh-forge-gitlab',
    '@deepseek-ai/dsh-plugin-market',
    '@deepseek-ai/dsh-read-aloud',
    '@deepseek-ai/dsh-session-auto-resume',
    '@deepseek-ai/dsh-session-query-sqlite',
    '@deepseek-ai/dsh-session-title-all-prompts-llm',
    '@deepseek-ai/dsh-skill-badge',
    '@deepseek-ai/dsh-speech-to-text-deepseek',
    '@deepseek-ai/dsh-terminal',
    '@deepseek-ai/dsh-terminal-panel',
    '@deepseek-ai/dsh-text-to-speech',
    '@deepseek-ai/dsh-text-to-speech-deepseek',
    '@deepseek-ai/dsh-timeline',
    '@deepseek-ai/dsh-tool-exec-host',
    '@deepseek-ai/dsh-tool-ralph',
    '@deepseek-ai/dsh-tool-session-query',
    '@deepseek-ai/dsh-tool-terminal',
    '@deepseek-ai/dsh-workflow-ptc'
  ];
}

export function timeText(ms: number): string {
  if (ms <= 0) {
    return '—';
  }
  if (ms < 1000) {
    return `${ms} 毫秒`;
  }
  return `${(ms / 1000).toFixed(1)} 秒`;
}

export function bottomActionTransition(): TransitionEffect {
  return TransitionEffect.OPACITY.animation({ duration: 260, curve: Curve.EaseOut })
    .combine(TransitionEffect.translate({ x: 64, y: 12 }).animation({
      duration: 320,
      curve: curves.springMotion(0.34, 0.86)
    }));
}

/** 文件夹每次默认展示 / 增减的会话条数（对齐随行鸭侧边栏）。 */
export const SESSION_PAGE_SIZE: number = 5;
export const SESSION_SHOW_ALL: number = -1;

/** 计算当前文件夹展开的可见条数与剩余条数。 */
export function sessionGroupPage(total: number, limit: number = SESSION_PAGE_SIZE): SessionGroupPage {
  if (total <= 0) {
    return { visible: 0, remaining: 0 };
  }
  const visible: number = limit === SESSION_SHOW_ALL ? total : Math.min(total, Math.max(SESSION_PAGE_SIZE, limit));
  return { visible: visible, remaining: Math.max(0, total - visible) };
}

/** 是否显示底部“再显示 / 少显示 / 展开全部 / 收起”操作栏。 */
export function sessionGroupHasFooter(page: SessionGroupPage): boolean {
  return page.remaining > 0 || page.visible > SESSION_PAGE_SIZE;
}

/** 是否显示“少显示 N 条”按钮（避免与“收起”效果重复时同时出现）。 */
export function sessionGroupCanShowLess(page: SessionGroupPage): boolean {
  const removable: number = page.visible - SESSION_PAGE_SIZE;
  return removable > 0 && (page.remaining > 0 || removable > SESSION_PAGE_SIZE);
}

/** “再显示 N 条”文案。 */
export function sessionGroupMoreLabel(remaining: number): string {
  return `再显示 ${Math.min(SESSION_PAGE_SIZE, Math.max(0, remaining))} 条`;
}

/** “少显示 N 条”文案。 */
export function sessionGroupLessLabel(visible: number): string {
  const removable: number = Math.max(0, visible - SESSION_PAGE_SIZE);
  return `少显示 ${Math.min(SESSION_PAGE_SIZE, removable)} 条`;
}

/** 根据分页动作计算文件夹下一次的展示上限。 */
export function sessionGroupNextLimit(total: number, current: number, action: string): number {
  if (action === 'all') {
    return SESSION_SHOW_ALL;
  }
  if (action === 'reset') {
    return SESSION_PAGE_SIZE;
  }
  const page: SessionGroupPage = sessionGroupPage(total, current);
  if (action === 'more') {
    const next: number = page.visible + SESSION_PAGE_SIZE;
    return next >= total ? SESSION_SHOW_ALL : next;
  }
  const reduced: number = page.visible - SESSION_PAGE_SIZE;
  return Math.max(SESSION_PAGE_SIZE, reduced);
}

/** 文件夹子行与底部展开条的非对称弹簧进出场动效（对齐随行鸭）。 */
export function sessionFolderChildTransition(): TransitionEffect {
  return TransitionEffect.asymmetric(
    TransitionEffect.OPACITY
      .combine(TransitionEffect.translate({ y: -6 }))
      .animation({ curve: curves.springMotion(0.34, 0.90) }),
    TransitionEffect.OPACITY
      .combine(TransitionEffect.translate({ y: -6 }))
      .animation({ duration: 180, curve: Curve.FastOutSlowIn })
  );
}
