/** Copy for the review comparison body follows the bundled deliverables locale. */
export interface DesktopChangesDiffCopy {
  loading: string;
  missing: string;
  error: string;
  retry: string;
  binary: string;
  oversized: string;
  created: string;
  deleted: string;
  unchanged: string;
  coarse: string;
  truncated: string;
}

const ZH: DesktopChangesDiffCopy = {
  loading: '正在读取改动…',
  missing: '这轮改动的内容已不可用',
  error: '无法读取改动',
  retry: '重试',
  binary: '二进制文件，无法显示改动',
  oversized: '文件过大，无法显示改动',
  created: '本轮新建的文件',
  deleted: '本轮删除的文件',
  unchanged: '两侧内容相同',
  coarse: '逐行对比超时，按整个文件替换显示',
  truncated: '改动过大，只显示前 5000 行'
};

const EN: DesktopChangesDiffCopy = {
  loading: 'Reading changes…',
  missing: 'The contents of this turn’s changes are no longer available',
  error: 'Could not read the changes',
  retry: 'Retry',
  binary: 'Binary file; changes cannot be shown',
  oversized: 'File too large; changes cannot be shown',
  created: 'Created in this turn',
  deleted: 'Deleted in this turn',
  unchanged: 'Both sides hold the same lines',
  coarse: 'Line comparison timed out; shown as a whole-file replacement',
  truncated: 'Large change; only the first 5000 lines are shown'
};

const JA: DesktopChangesDiffCopy = {
  loading: '変更を読み込んでいます…',
  missing: 'このターンの変更内容は利用できなくなりました',
  error: '変更を読み取れませんでした',
  retry: '再試行',
  truncated: '変更が大きいため、先頭の 5000 行のみ表示しています',
  binary: 'バイナリファイルのため、変更を表示できません',
  oversized: 'ファイルが大きすぎるため、変更を表示できません',
  created: 'このターンで作成',
  deleted: 'このターンで削除',
  unchanged: '両方の行内容が同一です',
  coarse: '行比較がタイムアウトしたため、ファイル全体の置換として表示しています'
};

const ES: DesktopChangesDiffCopy = {
  loading: 'Cambios de lectura…',
  missing: 'El contenido de los cambios de este turno ya no está disponible.',
  error: 'No se pudieron leer los cambios.',
  retry: 'Reintentar',
  truncated: 'Cambio grande; solo se muestran las primeras 5000 líneas',
  binary: 'Archivo binario; los cambios no se pueden mostrar',
  oversized: 'Archivo demasiado grande; los cambios no se pueden mostrar',
  created: 'Creado en este turno',
  deleted: 'Eliminado en este turno',
  unchanged: 'Ambos lados mantienen las mismas líneas.',
  coarse: 'Se agotó el tiempo de espera para la comparación de líneas; se muestra como un reemplazo de archivo completo'
};

const FR: DesktopChangesDiffCopy = {
  loading: 'La lecture change…',
  missing: "Le contenu des modifications de ce tour n'est plus disponible",
  error: 'Impossible de lire les modifications',
  retry: 'Réessayer',
  truncated: 'Modification volumineuse ; seules les 5000 premières lignes sont affichées',
  binary: 'Fichier binaire ; les modifications ne peuvent pas être affichées',
  oversized: 'Fichier trop volumineux ; les modifications ne peuvent pas être affichées',
  created: 'Créé à ce tour',
  deleted: 'Supprimé à ce tour',
  unchanged: 'Les deux côtés tiennent les mêmes lignes',
  coarse: "La comparaison de lignes a expiré ; affiché en remplacement de l'ensemble du fichier"
};

const DE: DesktopChangesDiffCopy = {
  loading: 'Änderungen lesen…',
  missing: 'Der Inhalt der Änderungen dieser Runde ist nicht mehr verfügbar',
  error: 'Die Änderungen konnten nicht gelesen werden',
  retry: 'Erneut versuchen',
  truncated: 'Große Änderung; nur die ersten 5000 Zeilen werden angezeigt',
  binary: 'Binärdatei; Änderungen können nicht angezeigt werden',
  oversized: 'Datei zu groß; Änderungen können nicht angezeigt werden',
  created: 'In dieser Runde erstellt',
  deleted: 'In dieser Runde gelöscht',
  unchanged: 'Beide Seiten vertreten die gleichen Linien',
  coarse: 'Zeitüberschreitung beim Leitungsvergleich; wird als vollständige Dateiersetzung angezeigt'
};

const RU: DesktopChangesDiffCopy = {
  loading: 'Чтение изменений…',
  missing: 'Содержимое изменений этого хода больше не доступно.',
  error: 'Не удалось прочитать изменения',
  retry: 'Повторить',
  truncated: 'Изменение большое; показаны только первые 5000 строк',
  binary: 'Бинарный файл; изменения не могут быть показаны',
  oversized: 'Файл слишком большой; изменения не могут быть показаны',
  created: 'Создано в этом ходу',
  deleted: 'Удален на этом ходу',
  unchanged: 'Обе стороны держат одни и те же линии',
  coarse: 'Время сравнения строк истекло; отображается как замена всего файла'
};

const PT: DesktopChangesDiffCopy = {
  loading: 'A leitura muda…',
  missing: 'O conteúdo das alterações deste turno não está mais disponível',
  error: 'Não foi possível ler as alterações',
  retry: 'Tentar novamente',
  truncated: 'Alteração grande; apenas as primeiras 5000 linhas são mostradas',
  binary: 'Arquivo binário; as alterações não podem ser mostradas',
  oversized: 'Arquivo muito grande; as alterações não podem ser mostradas',
  created: 'Criado neste turno',
  deleted: 'Excluído neste turno',
  unchanged: 'Ambos os lados mantêm as mesmas linhas',
  coarse: 'A comparação de linha expirou; mostrado como uma substituição de arquivo inteiro'
};

const DIFF_COPY: Record<string, DesktopChangesDiffCopy> = {
  'zh': ZH, 'en': EN, 'ja': JA, 'es': ES, 'fr': FR, 'de': DE, 'ru': RU, 'pt': PT
};

export function desktopChangesDiffCopy(locale: string): DesktopChangesDiffCopy {
  return DIFF_COPY[locale.toLowerCase().split('-')[0]] ?? EN;
}
