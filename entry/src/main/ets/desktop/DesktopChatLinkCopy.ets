/**
 * Visible copy of the Chat "link opening" general setting, taken verbatim from
 * the bundled WebUI dictionary `@deepseek-ai/dsh-client-ui-chat/src/client/locale.ts`
 * (`settings.links.*`, eight locales).
 *
 * Why a table instead of `$r('app.string.…')`: app resources resolve against the
 * system/app language configuration, never against the in-app `locale.preference`
 * the host projects. Switching the interface language in the settings window would
 * leave this row in the resource language. The caller passes the already resolved
 * locale (SettingsGeneral, same resolver as the language row), so the copy follows
 * the live preference at runtime.
 *
 * Key order follows the zh dictionary (the Web key-set source of truth).
 */
export interface DesktopChatLinkCopy {
  title: string;
  description: string;
  sidebar: string;
  newTab: string;
}

const COPY: Record<string, DesktopChatLinkCopy> = {
  'zh': {
    title: '网页链接默认打开方式',
    description: '对话中网页链接的打开位置',
    sidebar: '应用内侧边栏',
    newTab: '默认浏览器'
  },
  'en': {
    title: 'Open chat links in',
    description: 'Choose where to open web links',
    sidebar: 'In-App Sidebar',
    newTab: 'Default Browser'
  },
  'ja': {
    title: 'チャットリンクを開く場所',
    description: 'Web リンクを開く場所を選択',
    sidebar: 'アプリ内サイドバー',
    newTab: '既定のブラウザー'
  },
  'es': {
    title: 'Abrir enlaces de chat en',
    description: 'Elija dónde abrir enlaces web',
    sidebar: 'Barra lateral en la aplicación',
    newTab: 'Navegador predeterminado'
  },
  'fr': {
    title: 'Ouvrir les liens de discussion dans',
    description: 'Choisissez où ouvrir les liens Web',
    sidebar: "Barre latérale dans l'application",
    newTab: 'Navigateur par défaut'
  },
  'de': {
    title: 'Öffnen Sie Chat-Links in',
    description: 'Wählen Sie aus, wo Weblinks geöffnet werden sollen',
    sidebar: 'In-App-Seitenleiste',
    newTab: 'Standardbrowser'
  },
  'ru': {
    title: 'Открыть ссылки на чат в',
    description: 'Выберите, где открывать веб-ссылки',
    sidebar: 'Боковая панель в приложении',
    newTab: 'Браузер по умолчанию'
  },
  'pt': {
    title: 'Abra links de bate-papo em',
    description: 'Escolha onde abrir links da web',
    sidebar: 'Barra lateral no aplicativo',
    newTab: 'Navegador padrão'
  }
};

/**
 * Same resolution as the other native label tables: the eight bundled ids hit
 * directly (case-insensitive, `_` normalized), a regional tag falls back to its
 * primary subtag, and anything else falls back to English.
 */
export function desktopChatLinkCopy(locale: string): DesktopChatLinkCopy {
  const normalized: string = locale.toLowerCase().replaceAll('_', '-');
  const direct: DesktopChatLinkCopy | undefined = COPY[normalized];
  if (direct !== undefined) { return direct; }
  const primary: DesktopChatLinkCopy | undefined = COPY[normalized.split('-')[0]];
  return primary ?? COPY['en'];
}

/** Locale copy for one durable value (`sidebar` / `new-tab`); unknown values return ''. */
export function desktopChatLinkValueLabel(locale: string, value: string): string {
  const copy: DesktopChatLinkCopy = desktopChatLinkCopy(locale);
  if (value === 'sidebar') { return copy.sidebar; }
  if (value === 'new-tab') { return copy.newTab; }
  return '';
}
