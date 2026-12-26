/**
 * 手机原生界面纯工具函数：时间/标题格式化、设置项文案、对话条目哈希与会话辅助逻辑。
 * 从 MobileShell.ets 拆出，均不依赖页面 @State 状态。
 */
import { curves } from '@kit.ArkUI';
import { vibrator } from '@kit.SensorServiceKit';
import { SettingKind, formatAccountBalance } from 'appstate';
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
import { HeadsetVoiceController, KEY_ACCOUNT_BROWSER_LOGIN } from 'platform';
import type { CachedPermissionOption, PickedFile } from 'platform';
import { Light } from './MobileTheme';
import {
  LOCAL_HOST_ID,
  TAB_HOME,
  TAB_ME,
  TAB_SESSIONS,
  TAB_TASKS
} from './MobileModels';
import type { ConversationEntry } from './MobileModels';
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
  if (next.length === 0 || previous === next) {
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
    || a.streaming !== b.streaming || a.tools.length !== b.tools.length
    || a.body !== b.body || a.reasoning !== b.reasoning || a.errors !== b.errors) {
    return false;
  }
  if (a.role === 'item') {
    return sameConversationItem(a.item, b.item);
  }
  for (let i = 0; i < a.tools.length; i++) {
    if (!sameConversationItem(a.tools[i], b.tools[i])) {
      return false;
    }
  }
  return true;
}

export function conversationEntryHasContent(entry: ConversationEntry): boolean {
  return entry.body.length > 0 || entry.reasoning.length > 0
    || entry.tools.length > 0 || entry.errors.length > 0 || entry.streaming;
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
