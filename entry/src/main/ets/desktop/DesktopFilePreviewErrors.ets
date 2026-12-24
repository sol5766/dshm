/** Empty file preview error copy follows the bundled sidebar document preview. */
interface DesktopFilePreviewErrorCopy {
  notFound: string;
  tooLarge: string;
  notText: string;
  notRegularFile: string;
  unavailable: string;
  retry: string;
}

export interface DesktopFilePreviewFailure {
  code: string;
  message: string;
  limit?: number;
}

export type DesktopFilePreviewRecourse = 'open' | 'retry' | 'none';

const ZH: DesktopFilePreviewErrorCopy = {
  notFound: '文件不存在，可能已被移动或删除',
  tooLarge: '单页内容超过 {limit} 上限，无法读取',
  notText: '该格式文件暂时无法预览',
  notRegularFile: '该路径不是普通文件，没有可显示的内容',
  unavailable: '读取失败：{message}',
  retry: '重试'
};

const EN: DesktopFilePreviewErrorCopy = {
  notFound: 'File not found. It may have been moved or deleted.',
  tooLarge: 'This page exceeds the {limit} limit and cannot be read.',
  notText: 'Preview is not available for this file type yet.',
  notRegularFile: 'Not a regular file, nothing to display.',
  unavailable: 'Read failed: {message}',
  retry: 'Retry'
};

const JA: DesktopFilePreviewErrorCopy = {
  notFound: 'ファイルが見つかりません。移動または削除された可能性があります。',
  tooLarge: 'このページは {limit} の上限を超えているため読み込めません。',
  notText: 'このファイル形式のプレビューはまだ利用できません。',
  notRegularFile: '通常のファイルではないため、表示する内容がありません。',
  unavailable: '読み込みに失敗しました: {message}',
  retry: '再試行'
};

const ES: DesktopFilePreviewErrorCopy = {
  notFound: 'Archivo no encontrado. Es posible que se haya movido o eliminado.',
  tooLarge: 'Esta página excede el límite {limit} y no se puede leer.',
  notText: 'La vista previa aún no está disponible para este tipo de archivo.',
  notRegularFile: 'No es un archivo normal, no hay nada que mostrar.',
  unavailable: 'Error de lectura: {message}',
  retry: 'Reintentar'
};

const FR: DesktopFilePreviewErrorCopy = {
  notFound: 'Fichier introuvable. Il a peut-être été déplacé ou supprimé.',
  tooLarge: 'Cette page dépasse la limite {limit} et ne peut pas être lue.',
  notText: "L'aperçu n'est pas encore disponible pour ce type de fichier.",
  notRegularFile: "Ce n'est pas un fichier normal, rien à afficher.",
  unavailable: 'Échec de lecture : {message}',
  retry: 'Réessayer'
};

const DE: DesktopFilePreviewErrorCopy = {
  notFound: 'Datei nicht gefunden. Möglicherweise wurde es verschoben oder gelöscht.',
  tooLarge: 'Diese Seite überschreitet das {limit}-Limit und kann nicht gelesen werden.',
  notText: 'Für diesen Dateityp ist noch keine Vorschau verfügbar.',
  notRegularFile: 'Keine normale Datei, nichts zum Anzeigen.',
  unavailable: 'Lesen fehlgeschlagen: {message}',
  retry: 'Erneut versuchen'
};

const RU: DesktopFilePreviewErrorCopy = {
  notFound: 'Файл не найден. Возможно, оно было перемещено или удалено.',
  tooLarge: 'Эта страница превышает лимит {limit} и не может быть прочитана.',
  notText: 'Предварительный просмотр для этого типа файлов пока недоступен.',
  notRegularFile: 'Не обычный файл, отображать нечего.',
  unavailable: 'Не удалось прочитать: {message}.',
  retry: 'Повторить'
};

const PT: DesktopFilePreviewErrorCopy = {
  notFound: 'Arquivo não encontrado. Pode ter sido movido ou excluído.',
  tooLarge: 'Esta página excede o limite de {limit} e não pode ser lida.',
  notText: 'A visualização ainda não está disponível para este tipo de arquivo.',
  notRegularFile: 'Não é um arquivo normal, nada para exibir.',
  unavailable: 'Falha na leitura: {message}',
  retry: 'Tentar novamente'
};

const PREVIEW_ERROR_COPY: Record<string, DesktopFilePreviewErrorCopy> = {
  'zh': ZH, 'en': EN, 'ja': JA, 'es': ES, 'fr': FR, 'de': DE, 'ru': RU, 'pt': PT
};

function previewErrorCopy(locale: string): DesktopFilePreviewErrorCopy {
  return PREVIEW_ERROR_COPY[locale.toLowerCase().split('-')[0]] ?? EN;
}

function humanBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) { return String(Math.round(bytes / (1024 * 1024))) + ' MB'; }
  if (bytes >= 1024) { return String(Math.round(bytes / 1024)) + ' KB'; }
  return String(bytes) + ' B';
}

export function desktopFilePreviewFailureText(failure: DesktopFilePreviewFailure | undefined, locale: string): string {
  if (failure === undefined) { return ''; }
  const copy = previewErrorCopy(locale);
  switch (failure.code) {
    case 'workspace-file/not-found': return copy.notFound;
    case 'workspace-file/not-text': return copy.notText;
    case 'workspace-file/not-regular-file': return copy.notRegularFile;
    case 'workspace-file/too-large': {
      const limit = failure.limit;
      if (limit !== undefined && Number.isFinite(limit) && limit >= 0) {
        return copy.tooLarge.replace('{limit}', humanBytes(limit));
      }
      break;
    }
  }
  return copy.unavailable.replace('{message}', (): string => failure.message);
}

export function desktopFilePreviewFailureRecourse(code: string | undefined): DesktopFilePreviewRecourse {
  switch (code) {
    case 'workspace-file/not-text':
    case 'workspace-file/too-large': return 'open';
    case 'workspace-file/not-found':
    case 'workspace-file/not-regular-file': return 'none';
    default: return 'retry';
  }
}

export function desktopFilePreviewRetryLabel(locale: string): string {
  return previewErrorCopy(locale).retry;
}
