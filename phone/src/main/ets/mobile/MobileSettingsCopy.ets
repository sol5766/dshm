/**
 * 手机端通用设置：可见性过滤、中文文案与原生字号换算（零依赖，供 fixture 直接执行）。
 *
 * 文案取自官方 WebUI 各包的 zh 字典：
 *   dsh-client-ui-theme/src/client/locales.ts
 *   dsh-client-ui-conversation/src/client/locales.ts
 *   dsh-client-ui-chat/src/client/locale.ts
 * 只保留 ArkUI 原生界面实际能生效的设置项；仅 WebUI 支持的项在手机端隐藏。
 */

/** 该通用设置项是否在手机原生界面展示。 */
export function generalSettingVisible(key: string): boolean {
  if (key === 'ui-settings.enabled') {
    return false;
  }
  if (key.startsWith('ui-theme.')) {
    return key === 'ui-theme.fontSize' || key === 'ui-theme.codeFontSize';
  }
  if (key.startsWith('locale.')) {
    return false;
  }
  if (key.startsWith('ui-conversation.')) {
    return key === 'ui-conversation.busyEnter';
  }
  if (key.startsWith('ui-chat.')) {
    return false;
  }
  return !key.startsWith('agent-default-model.') && !key.startsWith('permission.')
    && !key.startsWith('ui-settings-account.') && !key.startsWith('ui-onboarding.');
}

export function generalGroupIconKind(title: string): string {
  if (title === 'ui-theme') {
    return 'general:ui-theme';
  }
  if (title === 'ui-conversation') {
    return 'general:ui-conversation';
  }
  return 'general';
}

export function generalGroupLabel(title: string): string {
  if (title === 'ui-theme') {
    return '字体与显示';
  }
  if (title === 'ui-conversation') {
    return '会话交互';
  }
  return title;
}

export function generalGroupSummary(title: string): string {
  if (title === 'ui-theme') {
    return '会话内容与代码字号';
  }
  if (title === 'ui-conversation') {
    return '繁忙时的发送行为';
  }
  if (title === '其他已修改项') {
    return '用户改过的其它 Host 设置';
  }
  return 'Host 通用设置分组';
}

export function generalItemLabel(key: string, fallback: string): string {
  if (key === 'ui-theme.fontSize') {
    return '字号大小';
  }
  if (key === 'ui-theme.codeFontSize') {
    return '代码字号';
  }
  if (key === 'ui-conversation.busyEnter') {
    return '繁忙时的发送行为';
  }
  return fallback;
}

export function generalItemHint(key: string, rawHint: string): string {
  if (key === 'ui-theme.fontSize') {
    return '仅影响会话内容的字号';
  }
  if (key === 'ui-theme.codeFontSize') {
    return '用于代码块、行内代码与工具输出';
  }
  if (key === 'ui-conversation.busyEnter') {
    return '智能体运行时 Enter 键和发送按钮的行为；Cmd/Ctrl+Enter 使用另一行为';
  }
  let hint: string = rawHint.replace(`Host 设置项 ${key}`, '').trim();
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

/** 选择项的显示文案（参照 WebUI zh 字典）；无译文时退回 fallback 或原值。 */
export function generalChoiceText(key: string, value: string, fallback: string): string {
  if (key === 'ui-conversation.busyEnter') {
    if (value === 'queue') {
      return '排队发送';
    }
    if (value === 'steer') {
      return '插话发送';
    }
  }
  return fallback.length > 0 ? fallback : value;
}

/** 纯文本值的显示文案：字号类补上 WebUI 的 px 单位。 */
export function generalSettingValueText(key: string, textValue: string): string {
  if ((key === 'ui-theme.fontSize' || key === 'ui-theme.codeFontSize') && textValue.length > 0) {
    return `${textValue} px`;
  }
  return textValue;
}

/** 把 Host 字号设置（默认 14 px）换算为原生会话正文基准字号（默认 15）。 */
export function conversationBodyFontSize(settingText: string): number {
  let hostPx: number = 14;
  const trimmed: string = settingText.trim();
  if (trimmed.length > 0) {
    const parsed: number = Number(trimmed);
    if (parsed === parsed && parsed > 0) {
      hostPx = parsed;
    }
  }
  let nativeSize: number = 15 + (hostPx - 14);
  if (nativeSize < 11) {
    nativeSize = 11;
  }
  if (nativeSize > 23) {
    nativeSize = 23;
  }
  return Math.round(nativeSize);
}

/** 把 Host 代码字号设置（默认 11 px）换算为原生代码块字号（默认 13）。 */
export function conversationCodeFontSize(settingText: string): number {
  let hostPx: number = 11;
  const trimmed: string = settingText.trim();
  if (trimmed.length > 0) {
    const parsed: number = Number(trimmed);
    if (parsed === parsed && parsed > 0) {
      hostPx = parsed;
    }
  }
  let nativeSize: number = 13 + (hostPx - 11);
  if (nativeSize < 12) {
    nativeSize = 12;
  }
  if (nativeSize > 18) {
    nativeSize = 18;
  }
  return Math.round(nativeSize);
}

/** 繁忙时是否采用插话发送（ui-conversation.busyEnter = steer）。 */
export function busyEnterSteers(settingText: string): boolean {
  return settingText === 'steer';
}
