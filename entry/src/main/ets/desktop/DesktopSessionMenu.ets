/**
 * Session "more" menu copy and language resolution, mirroring the core WebUI.
 * The three action labels come from dsh-session-log-export (menu.*); the button
 * accessibility label comes from dsh-client-ui-conversation (header.more).
 */
export interface DesktopSessionMenuCopy {
  copyMarkdown: string;
  download: string;
  feedback: string;
  more: string;
}

/** Locale ids registered by the bundled core; the only ids with built-in copy. */
const DESKTOP_SESSION_MENU_LOCALES: string[] = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];

const DESKTOP_SESSION_MENU_COPY: Record<string, DesktopSessionMenuCopy> = {
  'zh': {
    copyMarkdown: '复制会话为 Markdown',
    download: '下载 Session 日志',
    feedback: '反馈',
    more: '更多操作'
  },
  'en': {
    copyMarkdown: 'Copy Session as Markdown',
    download: 'Download session log',
    feedback: 'Feedback',
    more: 'More actions'
  },
  'ja': {
    copyMarkdown: 'セッションを Markdown としてコピー',
    download: 'セッションログをダウンロード',
    feedback: 'フィードバック',
    more: 'その他の操作'
  },
  'es': {
    copyMarkdown: 'Copiar sesión como Markdown',
    download: 'Descargar registro de sesión',
    feedback: 'Comentarios',
    more: 'Más acciones'
  },
  'fr': {
    copyMarkdown: 'Copier la session sous Markdown',
    download: 'Télécharger le journal de session',
    feedback: 'Commentaires',
    more: 'Autres actions'
  },
  'de': {
    copyMarkdown: 'Kopieren Sie die Sitzung als Markdown',
    download: 'Sitzungsprotokoll herunterladen',
    feedback: 'Rückmeldung',
    more: 'Weitere Aktionen'
  },
  'ru': {
    copyMarkdown: 'Скопировать сеанс как Markdown',
    download: 'Скачать журнал сеанса',
    feedback: 'Обратная связь',
    more: 'Другие действия'
  },
  'pt': {
    copyMarkdown: 'Copiar sessão como Markdown',
    download: 'Baixar registro da sessão',
    feedback: 'Comentários',
    more: 'Mais ações'
  }
};

/** True when the preference names a registered locale, so no system lookup is needed. */
export function desktopSessionMenuExplicit(preference: string): boolean {
  return DESKTOP_SESSION_MENU_LOCALES.includes(preference.toLowerCase());
}

/**
 * Resolves an interface locale the same way the WebUI does: a registered explicit
 * preference wins, otherwise the system's preferred-language order is scanned with
 * an exact full-tag match followed by a primary-subtag match, ending at `en`.
 */
export function desktopSessionMenuLocale(preference: string, systemLanguages: string[]): string {
  const configured = preference.toLowerCase();
  if (DESKTOP_SESSION_MENU_LOCALES.includes(configured)) { return configured; }
  for (const tag of systemLanguages) {
    const normalized = tag.toLowerCase().replaceAll('_', '-');
    if (DESKTOP_SESSION_MENU_LOCALES.includes(normalized)) { return normalized; }
    const primary = normalized.split('-')[0];
    if (DESKTOP_SESSION_MENU_LOCALES.includes(primary)) { return primary; }
  }
  return 'en';
}

export function desktopSessionMenuCopy(locale: string): DesktopSessionMenuCopy {
  const key = locale.toLowerCase();
  if (DESKTOP_SESSION_MENU_LOCALES.includes(key)) { return DESKTOP_SESSION_MENU_COPY[key]; }
  return DESKTOP_SESSION_MENU_COPY['en'];
}
