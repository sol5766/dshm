import { getArray, getBoolean, getString } from 'connection';

// Application names and failure copy from the bundled open-in-app client.
export interface DesktopOpenInAppOption {
  id: string;
  label: string;
  icon?: string;
  systemDefault?: boolean;
}

export interface DesktopOpenInAppMenu {
  label: string;
  options: DesktopOpenInAppOption[];
  enabled: boolean;
  choose: (id: string) => void;
  prepare?: () => void;
}
export interface DesktopDirectoryOpenTarget {
  origin: string;
  path: string;
  apps: DesktopOpenInAppOption[];
  preferredId: string;
  locale: string;
  shortcut: string;
  disabled: boolean;
  onOpen: (id: string, remember: boolean) => void;
  onPrepare: () => void;
  onReveal?: () => void;
  loading?: boolean;
  failed?: boolean;
}

/** Single catalogue of nameable app ids and their stock label keys. */
const NAME_LABEL_KEYS: Record<string, string> = {
  'finder': 'app.finder',
  'explorer': 'app.explorer',
  'filemanager': 'app.filemanager',
  'cursor': 'app.cursor',
  'vscode': 'app.vscode',
  'vscodeinsiders': 'app.vscodeinsiders',
  'windsurf': 'app.windsurf',
  'zed': 'app.zed',
  'sublimetext': 'app.sublimetext',
  'xcode': 'app.xcode',
  'androidstudio': 'app.androidstudio',
  'intellij': 'app.intellij',
  'pycharm': 'app.pycharm',
  'webstorm': 'app.webstorm',
  'phpstorm': 'app.phpstorm',
  'goland': 'app.goland',
  'rider': 'app.rider',
  'rustrover': 'app.rustrover',
  'fork': 'app.fork',
  'sourcetree': 'app.sourcetree',
  'github': 'app.github',
  'tower': 'app.tower',
  'gitkraken': 'app.gitkraken',
  'smartgit': 'app.smartgit',
  'sublimemerge': 'app.sublimemerge',
  'ghostty': 'app.ghostty',
  'warp': 'app.warp',
  'iterm': 'app.iterm',
  'kitty': 'app.kitty',
  'terminal': 'app.terminal',
  'windowsterminal': 'app.windowsterminal',
  'gitbash': 'app.gitbash',
  'gnometerminal': 'app.gnometerminal',
  'konsole': 'app.konsole',
};

/** Product names shared verbatim by every stock dictionary. */
const PRODUCT_NAMES: Record<string, string> = {
  'app.cursor': 'Cursor',
  'app.vscode': 'VS Code',
  'app.vscodeinsiders': 'VS Code Insiders',
  'app.windsurf': 'Windsurf',
  'app.zed': 'Zed',
  'app.sublimetext': 'Sublime Text',
  'app.xcode': 'Xcode',
  'app.androidstudio': 'Android Studio',
  'app.intellij': 'IntelliJ IDEA',
  'app.pycharm': 'PyCharm',
  'app.webstorm': 'WebStorm',
  'app.phpstorm': 'PhpStorm',
  'app.goland': 'GoLand',
  'app.rider': 'Rider',
  'app.rustrover': 'RustRover',
  'app.fork': 'Fork',
  'app.sourcetree': 'Sourcetree',
  'app.github': 'GitHub Desktop',
  'app.tower': 'Tower',
  'app.gitkraken': 'GitKraken',
  'app.smartgit': 'SmartGit',
  'app.sublimemerge': 'Sublime Merge',
  'app.ghostty': 'Ghostty',
  'app.warp': 'Warp',
  'app.iterm': 'iTerm2',
  'app.kitty': 'kitty',
  'app.windowsterminal': 'Windows Terminal',
  'app.gitbash': 'Git Bash',
  'app.gnometerminal': 'GNOME Terminal',
  'app.konsole': 'Konsole',
};

/** The four stock labels that are localized rather than product names. */
const LOCALIZED_NAMES: Record<string, Record<string, string>> = {
  'zh': {
    'app.finder': '访达',
    'app.explorer': '文件资源管理器',
    'app.filemanager': '文件管理器',
    'app.terminal': '终端',
  },
  'en': {
    'app.finder': 'Finder',
    'app.explorer': 'File Explorer',
    'app.filemanager': 'Files',
    'app.terminal': 'Terminal',
  },
  'ja': {
    'app.finder': 'Finder',
    'app.explorer': 'エクスプローラー',
    'app.filemanager': 'ファイル',
    'app.terminal': 'ターミナル',
  },
  'es': {
    'app.finder': 'Finder',
    'app.explorer': 'Explorador de archivos',
    'app.filemanager': 'Archivos',
    'app.terminal': 'terminales',
  },
  'fr': {
    'app.finder': 'Finder',
    'app.explorer': 'Explorateur de fichiers',
    'app.filemanager': 'Fichiers',
    'app.terminal': 'Borne',
  },
  'de': {
    'app.finder': 'Finder',
    'app.explorer': 'Datei-Explorer',
    'app.filemanager': 'Dateien',
    'app.terminal': 'Terminal',
  },
  'ru': {
    'app.finder': 'Finder',
    'app.explorer': 'Проводник файлов',
    'app.filemanager': 'Файлы',
    'app.terminal': 'Терминал',
  },
  'pt': {
    'app.finder': 'Finder',
    'app.explorer': 'Explorador de arquivos',
    'app.filemanager': 'Arquivos',
    'app.terminal': 'Terminais',
  },
};

/** The eight stock 'menu.openIn' labels. */
const MENU_OPEN_IN: Record<string, string> = {
  'zh': '在应用中打开',
  'en': 'Open in',
  'ja': 'アプリケーションで開く',
  'es': 'Abrir con',
  'fr': 'Ouvrir avec',
  'de': 'Öffnen mit',
  'ru': 'Открыть с помощью',
  'pt': 'Abrir com',
};

/** The eight stock 'menu.defaultApp' labels. */
const MENU_DEFAULT_APP: Record<string, string> = {
  'zh': '使用默认应用打开',
  'en': 'Open in default application',
  'ja': '既定のアプリで開く',
  'es': 'Abrir en la aplicación predeterminada',
  'fr': 'Ouvrir dans l’application par défaut',
  'de': 'In der Standardanwendung öffnen',
  'ru': 'Открыть в приложении по умолчанию',
  'pt': 'Abrir no aplicativo padrão',
};

export function desktopFileContextDefaultLabel(locale: string): string {
  return localizedText(MENU_DEFAULT_APP, locale);
}

const OPEN_ERRORS: Record<string, string> = {
  'zh': '打开失败，请重试',
  'en': 'Could not open. Try again.',
  'ja': '開けませんでした。もう一度お試しください。',
  'es': 'No se pudo abrir. Intentar otra vez.',
  'fr': "Impossible d'ouvrir. Essayer à nouveau.",
  'de': 'Konnte nicht geöffnet werden. Versuchen Sie es erneut.',
  'ru': 'Не удалось открыть. Попробуйте еще раз.',
  'pt': 'Não foi possível abrir. Tente novamente.',
};

/** The eight 'open.title' strings; {app} is replaced with the resolved app name. */
const OPEN_TITLE: Record<string, string> = {
  'zh': '用 {app} 打开',
  'en': 'Open in {app}',
  'ja': '{app}で開く',
  'es': 'Abrir en {app}',
  'fr': 'Ouvrir dans {app}',
  'de': 'In {app} öffnen',
  'ru': 'Открыть в {app}',
  'pt': 'Abrir em {app}',
};

/** The eight 'path.appDefault' strings; {app} is replaced with the resolved app name. */
const PATH_APP_DEFAULT: Record<string, string> = {
  'zh': '{app}（默认）',
  'en': '{app} (default)',
  'ja': '{app}（デフォルト）',
  'es': '{app} (predeterminado)',
  'fr': '{app} (par défaut)',
  'de': '{app} (Standard)',
  'ru': '{app} (по умолчанию)',
  'pt': '{app} (padrão)',
};

/** The eight 'path.more' strings. */
const PATH_MORE: Record<string, string> = {
  'zh': '更多打开方式',
  'en': 'More ways to open',
  'ja': 'その他の開き方',
  'es': 'Más formas de abrir',
  'fr': "Plus de façons d'ouvrir",
  'de': 'Mehr Möglichkeiten zum Öffnen',
  'ru': 'Больше способов открыть',
  'pt': 'Mais maneiras de abrir',
};

function knowsApplication(id: string): boolean {
  return typeof NAME_LABEL_KEYS[id] === 'string';
}

function localizedNames(locale: string): Record<string, string> {
  const exact = LOCALIZED_NAMES[locale];
  if (exact !== undefined) { return exact; }
  const base = LOCALIZED_NAMES[locale.split('-')[0]];
  if (base !== undefined) { return base; }
  return LOCALIZED_NAMES['en'];
}

function localizedText(dictionary: Record<string, string>, locale: string): string {
  const exact = dictionary[locale];
  if (exact !== undefined) { return exact; }
  const base = dictionary[locale.split('-')[0]];
  if (base !== undefined) { return base; }
  return dictionary['en'];
}

function applicationName(id: string, locale: string): string {
  const labelKey = NAME_LABEL_KEYS[id];
  const localized = localizedNames(locale)[labelKey];
  if (localized !== undefined) { return localized; }
  return PRODUCT_NAMES[labelKey] ?? '';
}

export function desktopOpenInAppOptions(apps: string[], locale: string): DesktopOpenInAppOption[] {
  const options: DesktopOpenInAppOption[] = [];
  for (const id of apps) {
    if (!knowsApplication(id)) { continue; }
    options.push({ id: id, label: applicationName(id, locale) });
  }
  return options;
}

export function desktopOpenInAppMenuLabel(locale: string): string {
  return localizedText(MENU_OPEN_IN, locale);
}

export function desktopOpenInAppFirst(apps: string[], preferred: string = ''): string {
  if (preferred !== '' && knowsApplication(preferred) && apps.includes(preferred)) { return preferred; }
  for (const id of apps) {
    if (knowsApplication(id)) { return id; }
  }
  return '';
}

export function desktopFileAssociationKey(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? 'extension:' + name.slice(dot) : 'path:' + path;
}
export function desktopOpenInAppError(locale: string): string {
  return OPEN_ERRORS[locale] ?? OPEN_ERRORS['en'];
}

export function desktopOpenInAppTitle(locale: string, appName: string): string {
  return localizedText(OPEN_TITLE, locale).replace('{app}', appName);
}

export function desktopOpenInAppDefaultLabel(locale: string, appName: string): string {
  return localizedText(PATH_APP_DEFAULT, locale).replace('{app}', appName);
}

export function desktopOpenInAppMoreLabel(locale: string): string {
  return localizedText(PATH_MORE, locale);
}

const FILE_OPEN: Record<string, string> = {
  'zh': '打开',
  'en': 'Open',
  'ja': '開く',
  'es': 'Abrir',
  'fr': 'Ouvrir',
  'de': 'Öffnen',
  'ru': 'Открыть',
  'pt': 'Abrir',
};

export function desktopFileOpenLabel(locale: string): string {
  return localizedText(FILE_OPEN, locale);
}

const FILE_REVEAL: Record<string, string> = {
  'zh': '显示文件位置',
  'en': 'Show file location',
  'ja': 'ファイルの場所を表示',
  'es': 'Mostrar ubicación del archivo',
  'fr': "Afficher l'emplacement du fichier",
  'de': 'Dateispeicherort anzeigen',
  'ru': 'Показать местоположение файла',
  'pt': 'Mostrar localização do arquivo',
};

export function desktopFileRevealLabel(locale: string): string {
  return localizedText(FILE_REVEAL, locale);
}

const FILE_APPS_ERROR: Record<string, string> = {
  'zh': '无法获取应用列表',
  'en': 'Could not load applications',
  'ja': 'アプリケーションを読み込めませんでした',
  'es': 'No se pudieron cargar aplicaciones',
  'fr': 'Impossible de charger les applications',
  'de': 'Anwendungen konnten nicht geladen werden',
  'ru': 'Не удалось загрузить приложения',
  'pt': 'Não foi possível carregar aplicativos',
};

export function desktopFileAppsError(locale: string): string {
  return localizedText(FILE_APPS_ERROR, locale);
}

const FILE_REVEAL_ERROR: Record<string, string> = {
  'zh': '无法显示文件位置，请重试',
  'en': 'Could not show the file location. Try again.',
  'ja': 'ファイルの場所を表示できませんでした。もう一度お試しください。',
  'es': 'No se pudo mostrar la ubicación del archivo. Intentar otra vez.',
  'fr': "Impossible d'afficher l'emplacement du fichier. Essayer à nouveau.",
  'de': 'Der Dateispeicherort konnte nicht angezeigt werden. Versuchen Sie es erneut.',
  'ru': 'Не удалось показать местоположение файла. Попробуйте еще раз.',
  'pt': 'Não foi possível mostrar o local do arquivo. Tente novamente.',
};

export function desktopFileRevealError(locale: string): string {
  return localizedText(FILE_REVEAL_ERROR, locale);
}

const BASE64_ICON = new RegExp('^[A-Za-z0-9+/]+={0,2}$');

function fileApplicationIcon(icon: string | undefined): string | undefined {
  if (icon === undefined || icon.length > 256 * 1024) { return undefined; }
  const comma = icon.indexOf(',');
  const format = icon.slice(0, comma);
  if (format !== 'data:image/png;base64' && format !== 'data:image/svg+xml;base64') { return undefined; }
  return BASE64_ICON.test(icon.slice(comma + 1)) ? icon : undefined;
}

/** OS associations have their own Host-provided IDs, labels and default marker. */
export function desktopFileOpenApplications(value: Object | undefined): DesktopOpenInAppOption[] | undefined {
  if (value === undefined || !Array.isArray(value)) { return undefined; }
  const wrapped: Record<string, Object> = { 'apps': value };
  const apps: DesktopOpenInAppOption[] = [];
  const ids = new Set<string>();
  for (const row of getArray(wrapped, 'apps') ?? []) {
    const id = getString(row, 'id') ?? '';
    const name = getString(row, 'name') ?? '';
    if (!id.trim() || id.length > 4096 || id.includes('\0') || !name.trim() || name.length > 256 || ids.has(id)) { continue; }
    apps.push({ id: id, label: name, systemDefault: getBoolean(row, 'default') === true,
      icon: fileApplicationIcon(getString(row, 'icon')) });
    ids.add(id);
  }
  return apps;
}
