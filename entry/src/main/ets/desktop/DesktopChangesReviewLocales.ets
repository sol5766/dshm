/** Review toolbar labels follow the bundled deliverables locale. */
export interface DesktopChangesReviewCopy {
  title: string;
  turnTitle: string;
  selectFile: string;
  splitHint: string;
  unifiedHint: string;
  splitName: string;
  wrapHint: string;
  nowrapHint: string;
  wrapName: string;
  openFileHint: string;
  openFileName: string;
  binary: string;
  oversized: string;
  close: string;
}

const ZH: DesktopChangesReviewCopy = {
  title: "改动审阅",
  turnTitle: '第 {turn} 轮改动',
  selectFile: '选择要查看的文件',
  splitHint: '切换为左右对比',
  unifiedHint: '切换为单栏对比',
  splitName: '左右对比',
  wrapHint: '开启自动换行',
  nowrapHint: '关闭自动换行',
  wrapName: '自动换行',
  openFileHint: '在侧边栏打开整个文件',
  openFileName: '在侧边栏打开 {name}',
  binary: '二进制',
  oversized: '过大',
  close: "关闭改动审阅"
};

const EN: DesktopChangesReviewCopy = {
  title: "Review changes",
  turnTitle: 'Review · turn {turn}',
  selectFile: 'Choose the file to review',
  splitHint: 'Switch to split view',
  unifiedHint: 'Switch to unified view',
  splitName: 'Split view',
  wrapHint: 'Enable line wrap',
  nowrapHint: 'Disable line wrap',
  wrapName: 'Line wrap',
  openFileHint: 'Open the whole file in the sidebar',
  openFileName: 'Open {name} in sidebar',
  binary: 'binary',
  oversized: 'too large',
  close: "Close change review"
};

const JA: DesktopChangesReviewCopy = {
  title: "変更のレビュー",
  turnTitle: 'レビュー · ターン{turn}',
  selectFile: 'レビューするファイルを選択',
  splitHint: '分割ビューに切り替え',
  unifiedHint: '統合ビューに切り替え',
  splitName: '分割ビュー',
  wrapHint: '行の折り返しを有効化',
  nowrapHint: '行の折り返しを無効化',
  wrapName: '行の折り返し',
  openFileHint: 'ファイル全体をサイドバーで開く',
  openFileName: '{name}をサイドバーで開く',
  binary: 'バイナリ',
  oversized: 'サイズが大きすぎます',
  close: "変更のレビューを閉じる"
};

const ES: DesktopChangesReviewCopy = {
  title: "Revisar cambios",
  turnTitle: 'Revisión · turno {turn}',
  selectFile: 'Elija el archivo para revisar',
  splitHint: 'Cambiar a vista dividida',
  unifiedHint: 'Cambiar a vista unificada',
  splitName: 'Vista dividida',
  wrapHint: 'Habilitar ajuste de línea',
  nowrapHint: 'Desactivar ajuste de línea',
  wrapName: 'Ajuste de línea',
  openFileHint: 'Abra el archivo completo en la barra lateral.',
  openFileName: 'Abra {name} en la barra lateral',
  binary: 'binario',
  oversized: 'demasiado grande',
  close: "Cerrar la revisión de cambios"
};

const FR: DesktopChangesReviewCopy = {
  title: "Révision des modifications",
  turnTitle: 'Révision · tour {turn}',
  selectFile: 'Choisissez le fichier à examiner',
  splitHint: 'Passer à la vue fractionnée',
  unifiedHint: 'Passer à la vue unifiée',
  splitName: 'Vue fractionnée',
  wrapHint: 'Activer le retour à la ligne',
  nowrapHint: 'Désactiver le retour à la ligne',
  wrapName: 'Retour à la ligne',
  openFileHint: "Ouvrez l'intégralité du fichier dans la barre latérale",
  openFileName: 'Ouvrir {name} dans la barre latérale',
  binary: 'binaire',
  oversized: 'trop grand',
  close: "Fermer la révision des modifications"
};

const DE: DesktopChangesReviewCopy = {
  title: "Änderungen überprüfen",
  turnTitle: 'Überprüfung · Runde {turn}',
  selectFile: 'Wählen Sie die zu überprüfende Datei aus',
  splitHint: 'Wechseln Sie zur geteilten Ansicht',
  unifiedHint: 'Wechseln Sie zur einheitlichen Ansicht',
  splitName: 'Geteilte Ansicht',
  wrapHint: 'Zeilenumbruch aktivieren',
  nowrapHint: 'Zeilenumbruch deaktivieren',
  wrapName: 'Zeilenumbruch',
  openFileHint: 'Öffnen Sie die gesamte Datei in der Seitenleiste',
  openFileName: 'Öffnen Sie {name} in der Seitenleiste',
  binary: 'binär',
  oversized: 'zu groß',
  close: "Änderungsprüfung schließen"
};

const RU: DesktopChangesReviewCopy = {
  title: "Просмотр изменений",
  turnTitle: 'Проверка · ход {turn}',
  selectFile: 'Выберите файл для просмотра',
  splitHint: 'Переключиться на разделенный вид',
  unifiedHint: 'Переключиться на единый вид',
  splitName: 'Разделенный вид',
  wrapHint: 'Включить перенос строк',
  nowrapHint: 'Отключить перенос строк',
  wrapName: 'Перенос строки',
  openFileHint: 'Открыть весь файл на боковой панели',
  openFileName: 'Откройте {name} на боковой панели.',
  binary: 'двоичный',
  oversized: 'слишком большой',
  close: "Закрыть просмотр изменений"
};

const PT: DesktopChangesReviewCopy = {
  title: "Revisar alterações",
  turnTitle: 'Revisão · turno {turn}',
  selectFile: 'Escolha o arquivo para revisar',
  splitHint: 'Mudar para visualização dividida',
  unifiedHint: 'Mudar para visualização unificada',
  splitName: 'Visualização dividida',
  wrapHint: 'Ativar quebra de linha',
  nowrapHint: 'Desativar quebra de linha',
  wrapName: 'Quebra de linha',
  openFileHint: 'Abra o arquivo inteiro na barra lateral',
  openFileName: 'Abra {name} na barra lateral',
  binary: 'binário',
  oversized: 'muito grande',
  close: "Fechar a revisão de alterações"
};

const REVIEW_COPY: Record<string, DesktopChangesReviewCopy> = {
  'zh': ZH, 'en': EN, 'ja': JA, 'es': ES, 'fr': FR, 'de': DE, 'ru': RU, 'pt': PT
};

const COUNT_GROUPS: RegExp = new RegExp('\\B(?=(\\d{3})+(?!\\d))', 'g');

export function desktopChangesReviewCopy(locale: string): DesktopChangesReviewCopy {
  return REVIEW_COPY[locale.toLowerCase().split('-')[0]] ?? EN;
}

/** Review counts use the WebUI fixed en-US digit grouping. */
export function desktopChangesReviewCount(count: number, added: boolean): string {
  return (added ? '+' : '-') + String(count).replace(COUNT_GROUPS, ',');
}
