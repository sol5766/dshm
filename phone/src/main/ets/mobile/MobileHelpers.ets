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
  SubagentCatalogEntry,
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

/** 子智能体目录项的显示标题：优先 label，其次名称，最后退回子会话 id。 */
export function subagentCatalogTitle(entry: SubagentCatalogEntry): string {
  if (entry.label.length > 0) {
    return entry.label;
  }
  if (entry.name.length > 0) {
    return entry.name;
  }
  return entry.id;
}

/** 子智能体委派模式的中文短标签（未知模式保留原值）。 */
export function subagentModeLabel(mode: string): string {
  if (mode === 'one-shot') {
    return '一次性任务';
  }
  if (mode === 'continuable') {
    return '可持续会话';
  }
  if (mode === 'external') {
    return '外部任务';
  }
  if (mode === 'unknown') {
    return '子智能体';
  }
  return mode.length > 0 ? mode : '子智能体';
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
  if (key === 'ui-theme.preference' || key === 'ui-settings.enabled') {
    return false;
  }
  return !key.startsWith('agent-default-model.') && !key.startsWith('permission.')
    && !key.startsWith('ui-settings-account.') && !key.startsWith('ui-onboarding.');
}

export function generalGroupIconKind(title: string): string {
  if (title === 'ui-theme') {
    return 'general:ui-theme';
  }
  if (title === 'locale') {
    return 'general:locale';
  }
  if (title === 'ui-conversation') {
    return 'general:ui-conversation';
  }
  if (title === 'ui-chat') {
    return 'general:ui-chat';
  }
  return 'general';
}

export function generalGroupLabel(title: string): string {
  if (title === 'ui-theme') {
    return '字体与显示';
  }
  if (title === 'locale') {
    return '区域格式';
  }
  if (title === 'ui-conversation') {
    return '会话交互';
  }
  if (title === 'ui-chat') {
    return '聊天显示';
  }
  return title;
}

export function generalGroupSummary(title: string): string {
  if (title === 'ui-theme') {
    return '字号、代码与终端字体';
  }
  if (title === 'locale') {
    return '区域与语言偏好';
  }
  if (title === 'ui-conversation') {
    return '忙碌发送与上传并发';
  }
  if (title === 'ui-chat') {
    return '消息展示、折叠与链接打开';
  }
  if (title === '其他已修改项') {
    return '用户改过的其它 Host 设置';
  }
  return 'Host 通用设置分组';
}

export function generalItemLabel(item: SettingItem): string {
  if (item.key === 'ui-theme.fontSize') {
    return '界面字号';
  }
  if (item.key === 'ui-theme.codeFontSize') {
    return '代码字号';
  }
  if (item.key === 'ui-theme.terminalFontSize') {
    return '终端字号';
  }
  if (item.key === 'ui-theme.textFontFamily') {
    return '正文字体';
  }
  if (item.key === 'ui-theme.codeFontFamily') {
    return '代码字体';
  }
  if (item.key === 'ui-theme.terminalFontFamily') {
    return '终端字体';
  }
  if (item.key === 'locale.preference') {
    return '区域偏好';
  }
  if (item.key === 'ui-conversation.busyEnter') {
    return '忙碌时发送方式';
  }
  if (item.key === 'ui-conversation.maxConcurrentFileUploads') {
    return '并发上传文件数';
  }
  if (item.key === 'ui-chat.transcriptView') {
    return '对话显示密度';
  }
  if (item.key === 'ui-chat.collapseTiming') {
    return '自动折叠工具输出';
  }
  if (item.key === 'ui-chat.foldedReplies') {
    return '回复折叠方式';
  }
  if (item.key === 'ui-chat.performanceUsage') {
    return '运行用量显示';
  }
  if (item.key === 'ui-chat.linkOpening') {
    return '链接打开方式';
  }
  return item.label;
}

export function generalItemHint(item: SettingItem): string {
  if (item.key === 'locale.preference') {
    return '语言区域代码，例如 zh-CN';
  }
  let hint: string = item.hint.replace(`Host 设置项 ${item.key}`, '').trim();
  while (hint.length > 0) {
    const tail: string = hint.substring(hint.length - 1);
    if (tail === ';' || tail === '；' || tail === ',' || tail === '，' || tail === ' ') {
      hint = hint.substring(0, hint.length - 1).trim();
    } else {
      break;
    }
  }
  return hint;
}

export function generalItemSummary(item: SettingItem): string {
  if (item.kind === SettingKind.TOGGLE) {
    return item.boolValue ? '已开启' : '已关闭';
  }
  if (item.kind === SettingKind.CHOICE) {
    for (let i = 0; i < item.choices.length; i++) {
      const choice: SettingChoice = item.choices[i];
      if (choice.value === item.textValue) {
        return choice.label.length > 0 ? choice.label : choice.value;
      }
    }
    for (let i = 0; i < item.options.length; i++) {
      if (item.options[i] === item.textValue) {
        return item.options[i];
      }
    }
    return item.textValue.length > 0 ? item.textValue : '未设置';
  }
  return item.textValue.length > 0 ? item.textValue : '未设置';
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

export function conversationEntryHash(entry: ConversationEntry): string {
  let raw: string = entry.role + '|' + entry.body + '|' + entry.reasoning + '|' + entry.errors
    + '|' + (entry.streaming ? '1' : '0');
  for (let i = 0; i < entry.tools.length; i++) {
    const tool: TrajectoryItem = entry.tools[i];
    raw += '|' + tool.id + ':' + tool.toolState + ':' + tool.toolArgs + ':' + tool.toolOutput;
  }
  if (entry.item !== undefined) {
    raw += '|' + entry.item.id + ':' + entry.item.title + ':' + entry.item.progress + ':' + entry.item.body;
  }
  let hash: number = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = (hash * 16777619) >>> 0;
  }
  return entry.id + '#' + hash.toString(16);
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

export function homeComposerTopY(height: number): number {
  const h: number = height > 0 ? height : 805.037;
  const pad: number = Math.max(0, Math.min(110, (h - 491) * 0.35));
  return Math.max(0, (h - 340 - pad) / 2);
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
