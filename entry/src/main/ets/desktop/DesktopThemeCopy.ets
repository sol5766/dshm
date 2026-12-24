/**
 * Visible copy of the Appearance / font settings block, taken verbatim from the
 * bundled WebUI dictionaries `@deepseek-ai/dsh-client-ui-theme/src/client/locales.ts`
 * (`settings.theme` namespace). Eight locales match the other native label tables.
 *
 * Why a table instead of `$r('app.string.desktop_theme_*')`: app resources resolve
 * against the system/app language configuration, never against the in-app
 * `locale.preference` the host projects. Switching the interface language in the
 * settings window would leave this block in the resource language. The caller
 * passes the already resolved locale (SettingsGeneral, same resolver as the
 * language row / shortcut entry), so the copy follows the live preference.
 *
 * Key order follows the zh dictionary (the Web key-set source of truth).
 */
export interface DesktopThemeCopy {
  appearanceTitle: string;
  appearanceLight: string;
  appearanceDark: string;
  appearanceSystem: string;
  textSizeTitle: string;
  textSizeDescription: string;
  textSizeIncrease: string;
  textSizeDecrease: string;
  codeSizeTitle: string;
  codeSizeDescription: string;
  codeSizeIncrease: string;
  codeSizeDecrease: string;
  terminalSizeTitle: string;
  terminalSizeDescription: string;
  terminalSizeIncrease: string;
  terminalSizeDecrease: string;
  sizeUnit: string;
  textFamilyTitle: string;
  textFamilyDescription: string;
  codeFamilyTitle: string;
  codeFamilyDescription: string;
  terminalFamilyTitle: string;
  terminalFamilyDescription: string;
  familyPlaceholder: string;
  moreFonts: string;
}

const COPY: Record<string, DesktopThemeCopy> = {
  'zh': {
    appearanceTitle: '外观',
    appearanceLight: '浅色',
    appearanceDark: '深色',
    appearanceSystem: '跟随系统',
    textSizeTitle: '字号大小',
    textSizeDescription: '仅影响会话内容的字号',
    textSizeIncrease: '增大字号',
    textSizeDecrease: '减小字号',
    codeSizeTitle: '代码字号',
    codeSizeDescription: '用于代码块、行内代码与工具输出',
    codeSizeIncrease: '增大代码字号',
    codeSizeDecrease: '减小代码字号',
    terminalSizeTitle: '终端字号',
    terminalSizeDescription: '用于侧栏终端',
    terminalSizeIncrease: '增大终端字号',
    terminalSizeDecrease: '减小终端字号',
    sizeUnit: 'px',
    textFamilyTitle: '正文字体',
    textFamilyDescription: '用于界面与会话正文。多个字体用逗号分隔，留空使用默认字体',
    codeFamilyTitle: '代码字体',
    codeFamilyDescription: '用于代码块、行内代码与工具输出。多个字体用逗号分隔，留空使用默认字体',
    terminalFamilyTitle: '终端字体',
    terminalFamilyDescription: '用于侧栏终端。多个字体用逗号分隔，留空使用默认字体',
    familyPlaceholder: '默认',
    moreFonts: '更多字体设置'
  },
  'en': {
    appearanceTitle: 'Appearance',
    appearanceLight: 'Light',
    appearanceDark: 'Dark',
    appearanceSystem: 'System',
    textSizeTitle: 'Font size',
    textSizeDescription: 'Only affects conversation content',
    textSizeIncrease: 'Increase font size',
    textSizeDecrease: 'Decrease font size',
    codeSizeTitle: 'Code font size',
    codeSizeDescription: 'Used for code blocks, inline code, and tool output',
    codeSizeIncrease: 'Increase code font size',
    codeSizeDecrease: 'Decrease code font size',
    terminalSizeTitle: 'Terminal font size',
    terminalSizeDescription: 'Used for the sidebar terminal',
    terminalSizeIncrease: 'Increase terminal font size',
    terminalSizeDecrease: 'Decrease terminal font size',
    sizeUnit: 'px',
    textFamilyTitle: 'Text font',
    textFamilyDescription: 'Used for the interface and conversation text. Separate fonts with commas; leave empty for the default',
    codeFamilyTitle: 'Code font',
    codeFamilyDescription: 'Used for code blocks, inline code, and tool output. Separate fonts with commas; leave empty for the default',
    terminalFamilyTitle: 'Terminal font',
    terminalFamilyDescription: 'Used for the sidebar terminal. Separate fonts with commas; leave empty for the default',
    familyPlaceholder: 'Default',
    moreFonts: 'More font settings'
  },
  'ja': {
    appearanceTitle: '外観',
    appearanceLight: 'ライト',
    appearanceDark: 'ダーク',
    appearanceSystem: 'システム',
    textSizeTitle: 'フォントサイズ',
    textSizeDescription: '会話コンテンツにのみ適用',
    textSizeIncrease: 'フォントサイズを大きくする',
    textSizeDecrease: 'フォントサイズを小さくする',
    codeSizeTitle: 'コードのフォントサイズ',
    codeSizeDescription: 'コードブロック、インラインコード、ツール出力に使用',
    codeSizeIncrease: 'コードのフォントサイズを大きくする',
    codeSizeDecrease: 'コードのフォントサイズを小さくする',
    terminalSizeTitle: 'ターミナルのフォントサイズ',
    terminalSizeDescription: 'サイドバーのターミナルに使用',
    terminalSizeIncrease: 'ターミナルのフォントサイズを大きくする',
    terminalSizeDecrease: 'ターミナルのフォントサイズを小さくする',
    sizeUnit: 'px',
    textFamilyTitle: 'テキストフォント',
    textFamilyDescription: 'インターフェースと会話テキストに使用します。フォントはカンマで区切ります。空欄の場合はデフォルトを使用',
    codeFamilyTitle: 'コードフォント',
    codeFamilyDescription: 'コードブロック、インラインコード、ツール出力に使用します。フォントはカンマで区切ります。空欄の場合はデフォルトを使用',
    terminalFamilyTitle: 'ターミナルフォント',
    terminalFamilyDescription: 'サイドバーのターミナルに使用します。フォントはカンマで区切ります。空欄の場合はデフォルトを使用',
    familyPlaceholder: 'デフォルト',
    moreFonts: 'その他のフォント設定'
  },
  'es': {
    appearanceTitle: 'Apariencia',
    appearanceLight: 'Claro',
    appearanceDark: 'Oscuro',
    appearanceSystem: 'Sistema',
    textSizeTitle: 'Tamaño de fuente',
    textSizeDescription: 'Sólo afecta al contenido de la conversación.',
    textSizeIncrease: 'Aumentar el tamaño de fuente',
    textSizeDecrease: 'Disminuir el tamaño de fuente',
    codeSizeTitle: 'Tamaño de fuente del código',
    codeSizeDescription: 'Se utiliza para bloques de código, código en línea y salida de herramientas.',
    codeSizeIncrease: 'Aumentar el tamaño de fuente del código',
    codeSizeDecrease: 'Disminuir el tamaño de fuente del código',
    terminalSizeTitle: 'Tamaño de fuente del terminal',
    terminalSizeDescription: 'Utilizado para el terminal de la barra lateral.',
    terminalSizeIncrease: 'Aumentar el tamaño de fuente del terminal',
    terminalSizeDecrease: 'Disminuir el tamaño de fuente del terminal',
    sizeUnit: 'píxeles',
    textFamilyTitle: 'Fuente de texto',
    textFamilyDescription: 'Se utiliza para la interfaz y el texto de la conversación. Separe las fuentes con comas; dejar vacío por defecto',
    codeFamilyTitle: 'Fuente de código',
    codeFamilyDescription: 'Se utiliza para bloques de código, código en línea y salida de herramientas. Separe las fuentes con comas; dejar vacío por defecto',
    terminalFamilyTitle: 'Fuente terminal',
    terminalFamilyDescription: 'Se utiliza para el terminal de la barra lateral. Separe las fuentes con comas; dejar vacío por defecto',
    familyPlaceholder: 'Predeterminado',
    moreFonts: 'Más configuraciones de fuente'
  },
  'fr': {
    appearanceTitle: 'Apparence',
    appearanceLight: 'Clair',
    appearanceDark: 'Sombre',
    appearanceSystem: 'Système',
    textSizeTitle: 'Taille de la police',
    textSizeDescription: 'Affecte uniquement le contenu de la conversation',
    textSizeIncrease: 'Augmenter la taille de la police',
    textSizeDecrease: 'Diminuer la taille de la police',
    codeSizeTitle: 'Taille de la police du code',
    codeSizeDescription: "Utilisé pour les blocs de code, le code en ligne et la sortie de l'outil",
    codeSizeIncrease: 'Augmenter la taille de la police du code',
    codeSizeDecrease: 'Diminuer la taille de la police du code',
    terminalSizeTitle: 'Taille de la police du terminal',
    terminalSizeDescription: 'Utilisé pour le terminal de la barre latérale',
    terminalSizeIncrease: 'Augmenter la taille de la police du terminal',
    terminalSizeDecrease: 'Diminuer la taille de la police du terminal',
    sizeUnit: 'px',
    textFamilyTitle: 'Police du texte',
    textFamilyDescription: "Utilisé pour l'interface et le texte de la conversation. Séparez les polices par des virgules ; laisser vide pour la valeur par défaut",
    codeFamilyTitle: 'Police de code',
    codeFamilyDescription: "Utilisé pour les blocs de code, le code en ligne et la sortie de l'outil. Séparez les polices par des virgules ; laisser vide pour la valeur par défaut",
    terminalFamilyTitle: 'Police du terminal',
    terminalFamilyDescription: 'Utilisé pour le terminal de la barre latérale. Séparez les polices par des virgules ; laisser vide pour la valeur par défaut',
    familyPlaceholder: 'Par défaut',
    moreFonts: 'Plus de paramètres de police'
  },
  'de': {
    appearanceTitle: 'Aussehen',
    appearanceLight: 'Hell',
    appearanceDark: 'Dunkel',
    appearanceSystem: 'System',
    textSizeTitle: 'Schriftgröße',
    textSizeDescription: 'Betrifft nur Konversationsinhalte',
    textSizeIncrease: 'Schriftgröße erhöhen',
    textSizeDecrease: 'Schriftgröße verringern',
    codeSizeTitle: 'Code-Schriftgröße',
    codeSizeDescription: 'Wird für Codeblöcke, Inline-Code und Tool-Ausgabe verwendet',
    codeSizeIncrease: 'Erhöhen Sie die Schriftgröße des Codes',
    codeSizeDecrease: 'Verringern Sie die Schriftgröße des Codes',
    terminalSizeTitle: 'Terminal-Schriftgröße',
    terminalSizeDescription: 'Wird für das Sidebar-Terminal verwendet',
    terminalSizeIncrease: 'Erhöhen Sie die Schriftgröße des Terminals',
    terminalSizeDecrease: 'Verringern Sie die Schriftgröße des Terminals',
    sizeUnit: 'px',
    textFamilyTitle: 'Textschriftart',
    textFamilyDescription: 'Wird für die Benutzeroberfläche und den Konversationstext verwendet. Trennen Sie Schriftarten durch Kommas. Für die Standardeinstellung leer lassen',
    codeFamilyTitle: 'Codeschriftart',
    codeFamilyDescription: 'Wird für Codeblöcke, Inline-Code und Tool-Ausgabe verwendet. Trennen Sie Schriftarten durch Kommas. Für die Standardeinstellung leer lassen',
    terminalFamilyTitle: 'Terminal-Schriftart',
    terminalFamilyDescription: 'Wird für das Sidebar-Terminal verwendet. Trennen Sie Schriftarten durch Kommas. Für die Standardeinstellung leer lassen',
    familyPlaceholder: 'Standard',
    moreFonts: 'Weitere Schriftarteinstellungen'
  },
  'ru': {
    appearanceTitle: 'Внешний вид',
    appearanceLight: 'Светлая',
    appearanceDark: 'Тёмная',
    appearanceSystem: 'Система',
    textSizeTitle: 'Размер шрифта',
    textSizeDescription: 'Влияет только на содержание разговора',
    textSizeIncrease: 'Увеличить размер шрифта',
    textSizeDecrease: 'Уменьшить размер шрифта',
    codeSizeTitle: 'Размер шрифта кода',
    codeSizeDescription: 'Используется для блоков кода, встроенного кода и выходных данных инструмента.',
    codeSizeIncrease: 'Увеличить размер шрифта кода',
    codeSizeDecrease: 'Уменьшить размер шрифта кода',
    terminalSizeTitle: 'Размер шрифта терминала',
    terminalSizeDescription: 'Используется для терминала боковой панели',
    terminalSizeIncrease: 'Увеличьте размер шрифта терминала',
    terminalSizeDecrease: 'Уменьшить размер шрифта терминала',
    sizeUnit: 'пикселей',
    textFamilyTitle: 'Текстовый шрифт',
    textFamilyDescription: 'Используется для интерфейса и текста разговора. Разделяйте шрифты запятыми; оставьте пустым по умолчанию',
    codeFamilyTitle: 'Шрифт кода',
    codeFamilyDescription: 'Используется для блоков кода, встроенного кода и выходных данных инструмента. Разделяйте шрифты запятыми; оставьте пустым по умолчанию',
    terminalFamilyTitle: 'Шрифт терминала',
    terminalFamilyDescription: 'Используется для терминала боковой панели. Разделяйте шрифты запятыми; оставьте пустым по умолчанию',
    familyPlaceholder: 'По умолчанию',
    moreFonts: 'Дополнительные настройки шрифта'
  },
  'pt': {
    appearanceTitle: 'Aparência',
    appearanceLight: 'Claro',
    appearanceDark: 'Escuro',
    appearanceSystem: 'Sistema',
    textSizeTitle: 'Tamanho da fonte',
    textSizeDescription: 'Afeta apenas o conteúdo da conversa',
    textSizeIncrease: 'Aumentar o tamanho da fonte',
    textSizeDecrease: 'Diminuir o tamanho da fonte',
    codeSizeTitle: 'Tamanho da fonte do código',
    codeSizeDescription: 'Usado para blocos de código, código embutido e saída de ferramenta',
    codeSizeIncrease: 'Aumentar o tamanho da fonte do código',
    codeSizeDecrease: 'Diminuir o tamanho da fonte do código',
    terminalSizeTitle: 'Tamanho da fonte do terminal',
    terminalSizeDescription: 'Usado para o terminal da barra lateral',
    terminalSizeIncrease: 'Aumentar o tamanho da fonte do terminal',
    terminalSizeDecrease: 'Diminuir o tamanho da fonte do terminal',
    sizeUnit: 'pixels',
    textFamilyTitle: 'Fonte do texto',
    textFamilyDescription: 'Usado para interface e texto de conversa. Separe as fontes com vírgulas; deixe em branco para o padrão',
    codeFamilyTitle: 'Fonte do código',
    codeFamilyDescription: 'Usado para blocos de código, código embutido e saída de ferramenta. Separe as fontes com vírgulas; deixe em branco para o padrão',
    terminalFamilyTitle: 'Fonte terminal',
    terminalFamilyDescription: 'Usado para o terminal da barra lateral. Separe as fontes com vírgulas; deixe em branco para o padrão',
    familyPlaceholder: 'Padrão',
    moreFonts: 'Mais configurações de fonte'
  }
};

/**
 * Native-only runtime notice: the host/account generation changed while the
 * font field still had focus. Not part of the bundled Web `settings.theme`
 * dictionary, but resolved through the same live in-app locale.
 */
export interface DesktopThemeHostChangeCopy {
  refocusAfterHostChange: string;
}

const HOST_CHANGE_COPY: Record<string, DesktopThemeHostChangeCopy> = {
  'zh': { refocusAfterHostChange: '宿主或账号已切换，当前输入已失效。请重新点击输入框后继续编辑。' },
  'en': { refocusAfterHostChange: 'The host or account changed, so this input was reset. Click the field again to continue editing.' },
  'ja': { refocusAfterHostChange: 'ホストまたはアカウントが切り替わったため、現在の入力はリセットされました。入力欄をもう一度クリックして編集を続けてください。' },
  'es': { refocusAfterHostChange: 'El host o la cuenta ha cambiado, así que esta entrada se ha restablecido. Vuelva a hacer clic en el campo para seguir editando.' },
  'fr': { refocusAfterHostChange: 'L’hôte ou le compte a changé ; cette saisie a été réinitialisée. Cliquez à nouveau sur le champ pour continuer.' },
  'de': { refocusAfterHostChange: 'Host oder Konto wurde gewechselt. Diese Eingabe wurde zurückgesetzt. Klicken Sie erneut in das Feld, um weiterzubearbeiten.' },
  'ru': { refocusAfterHostChange: 'Узел или учётная запись изменены, поэтому ввод сброшен. Нажмите на поле ещё раз, чтобы продолжить.' },
  'pt': { refocusAfterHostChange: 'O host ou a conta mudou, então esta entrada foi redefinida. Clique novamente no campo para continuar editando.' }
};

/** Same locale resolution as `desktopThemeCopy`: primary subtag, then English. */
export function desktopThemeHostChangeCopy(locale: string): DesktopThemeHostChangeCopy {
  const normalized: string = locale.toLowerCase().replaceAll('_', '-');
  const direct: DesktopThemeHostChangeCopy | undefined = HOST_CHANGE_COPY[normalized];
  if (direct !== undefined) { return direct; }
  const primary: DesktopThemeHostChangeCopy | undefined = HOST_CHANGE_COPY[normalized.split('-')[0]];
  return primary ?? HOST_CHANGE_COPY['en'];
}

/**
 * Same resolution as the other native label tables: the eight bundled ids hit
 * directly (case-insensitive, `_` normalized), a regional tag falls back to its
 * primary subtag, and anything else falls back to English.
 */
export function desktopThemeCopy(locale: string): DesktopThemeCopy {
  const normalized: string = locale.toLowerCase().replaceAll('_', '-');
  const direct: DesktopThemeCopy | undefined = COPY[normalized];
  if (direct !== undefined) { return direct; }
  const primary: DesktopThemeCopy | undefined = COPY[normalized.split('-')[0]];
  return primary ?? COPY['en'];
}
