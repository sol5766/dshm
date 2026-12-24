import { desktopUserMessageClockParts } from './DesktopUserMessageActionsModel';

/**
 * Message action-bar chrome shared by the user and assistant rows. Mirrors the
 * bundled WebUI `chat/message-chrome.ts` clock and the `dsh-client-locale`
 * common `copy`/`copied` labels for the eight bundled interface locales.
 *
 * The clock templates are the WebUI `clock.md` / `clock.ymd` values: only `zh`
 * uses the CJK forms, the other seven share `{m}/{d}` and `{y}-{m}-{d}`.
 * Month, day and year are interpolated without zero padding, exactly like the
 * WebUI template parameters; only the `HH:mm` share is zero padded.
 *
 * The pane resolves the locale preference once (DesktopSessionMenu) and passes
 * the resulting id down, so no Host request and no per-bar system lookup runs.
 */
export interface DesktopMessageChromeCopy {
  copy: string;
  copied: string;
  clockMd: string;
  clockYmd: string;
}

const DESKTOP_MESSAGE_CHROME_LOCALES: string[] = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];

const DESKTOP_MESSAGE_CHROME_COPY: Record<string, DesktopMessageChromeCopy> = {
  'zh': {
    copy: '复制',
    copied: '复制成功',
    clockMd: '{m}月{d}日',
    clockYmd: '{y}年{m}月{d}日'
  },
  'en': {
    copy: 'Copy',
    copied: 'Copied',
    clockMd: '{m}/{d}',
    clockYmd: '{y}-{m}-{d}'
  },
  'ja': {
    copy: 'コピー',
    copied: 'コピーしました',
    clockMd: '{m}/{d}',
    clockYmd: '{y}-{m}-{d}'
  },
  'es': {
    copy: 'Copiar',
    copied: 'Copiado',
    clockMd: '{m}/{d}',
    clockYmd: '{y}-{m}-{d}'
  },
  'fr': {
    copy: 'Copier',
    copied: 'Copié',
    clockMd: '{m}/{d}',
    clockYmd: '{y}-{m}-{d}'
  },
  'de': {
    copy: 'Kopieren',
    copied: 'Kopiert',
    clockMd: '{m}/{d}',
    clockYmd: '{y}-{m}-{d}'
  },
  'ru': {
    copy: 'Копировать',
    copied: 'Скопировано',
    clockMd: '{m}/{d}',
    clockYmd: '{y}-{m}-{d}'
  },
  'pt': {
    copy: 'Copiar',
    copied: 'Copiado',
    clockMd: '{m}/{d}',
    clockYmd: '{y}-{m}-{d}'
  }
};

export function desktopMessageChromeCopy(locale: string): DesktopMessageChromeCopy {
  const key = locale.toLowerCase();
  if (DESKTOP_MESSAGE_CHROME_LOCALES.includes(key)) { return DESKTOP_MESSAGE_CHROME_COPY[key]; }
  return DESKTOP_MESSAGE_CHROME_COPY['en'];
}

/**
 * Same interpretation as the WebUI `formatMessageClock`: same local day keeps
 * only `HH:mm`; earlier this year prepends `clock.md`; another year prepends
 * `clock.ymd`. Missing or invalid timestamps render nothing. `clockOnly` keeps
 * the compact reply-history form used by DesktopQuestionHistoryView.
 */
export function desktopMessageClockText(timestamp: number, now: number, locale: string, clockOnly: boolean): string {
  const parts = desktopUserMessageClockParts(timestamp, now);
  if (parts === undefined) { return ''; }
  if (clockOnly || parts.sameDay) { return parts.hourMinute; }
  const copy = desktopMessageChromeCopy(locale);
  const template = parts.sameYear ? copy.clockMd : copy.clockYmd;
  const date = template.replaceAll('{y}', parts.year).replaceAll('{m}', parts.month).replaceAll('{d}', parts.day);
  return date + ' ' + parts.hourMinute;
}

const clockListeners: Set<(now: number) => void> = new Set<(now: number) => void>();
let clockTimer: number = -1;

// Every mounted message clock shares one process-wide local-midnight refresh.
function scheduleClockRefresh(): void {
  const midnight: Date = new Date();
  midnight.setHours(24, 0, 0, 0);
  clockTimer = setTimeout((): void => {
    clockTimer = -1;
    const now: number = Date.now();
    clockListeners.forEach((listener: (now: number) => void): void => { listener(now); });
    if (clockListeners.size > 0 && clockTimer === -1) { scheduleClockRefresh(); }
  }, Math.max(1, midnight.getTime() - Date.now()));
}

export function observeDesktopMessageClock(listener: (now: number) => void): void {
  clockListeners.add(listener);
  if (clockTimer === -1) { scheduleClockRefresh(); }
}

export function releaseDesktopMessageClock(listener: (now: number) => void): void {
  clockListeners.delete(listener);
  if (clockListeners.size === 0 && clockTimer !== -1) {
    clearTimeout(clockTimer);
    clockTimer = -1;
  }
}
