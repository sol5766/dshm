import { i18n } from '@kit.LocalizationKit';
import type { DesktopChatImportOutcome, DesktopChatImportProgress } from './DesktopChatImportModel';
import { desktopQueueFileSize } from './DesktopPromptQueue';

/** rc.4 的导入与附件共用 fileSizeText，按 1024 换算并紧跟 B/KB/MB/GB。 */
export function desktopChatImportSize(bytes: number): string {
  return desktopQueueFileSize(bytes);
}

function progressPercent(progress: DesktopChatImportProgress): string {
  const fraction = progress.total > 0 ? progress.done / progress.total : 0;
  return String(Math.floor(Math.max(0, Math.min(1, fraction)) * 100)) + '%';
}

export function desktopChatImportProgressText(progress: DesktopChatImportProgress): ResourceStr {
  switch (progress.phase) {
    case 'uploading': return $r('app.string.desktop_chat_import_uploading', progressPercent(progress));
    case 'requesting': return $r('app.string.desktop_chat_import_requesting_export');
    case 'waiting': return $r('app.string.desktop_chat_import_waiting_export');
    case 'downloading':
      return progress.total === 0 ?
        $r('app.string.desktop_chat_import_downloading_size', desktopChatImportSize(progress.done)) :
        $r('app.string.desktop_chat_import_downloading', progressPercent(progress));
    case 'importing':
      return $r('app.string.desktop_chat_import_importing_count', String(progress.done), String(progress.total));
    default: return $r('app.string.desktop_chat_import_importing');
  }
}

/** 只按固定分类选择本地资源。断线时 Host 可能已写入部分会话，不能提示直接重试。 */
export function desktopChatImportError(reason: string, maxBytes: number): ResourceStr {
  switch (reason) {
    case 'too-large': return $r('app.string.desktop_chat_import_error_too_large', desktopChatImportSize(maxBytes));
    case 'not-zip':
    case 'unreadable-archive': return $r('app.string.desktop_chat_import_error_unreadable_archive');
    case 'missing-manifest': return $r('app.string.desktop_chat_import_error_missing_manifest');
    case 'missing-index': return $r('app.string.desktop_chat_import_error_missing_index');
    case 'unsupported-version': return $r('app.string.desktop_chat_import_error_unsupported_version');
    case 'no-conversations': return $r('app.string.desktop_chat_import_error_no_conversations');
    case 'workspace-not-found': return $r('app.string.desktop_chat_import_error_workspace_not_found');
    case 'busy': return $r('app.string.desktop_chat_import_error_busy');
    case 'signed-out': return $r('app.string.desktop_chat_import_error_signed_out');
    case 'no-chat-account': return $r('app.string.desktop_chat_import_error_no_chat_account');
    case 'account-request-failed': return $r('app.string.desktop_chat_import_error_account_request_failed');
    case 'export-failed': return $r('app.string.desktop_chat_import_error_export_failed');
    case 'export-timeout': return $r('app.string.desktop_chat_import_error_export_timeout');
    case 'download-failed': return $r('app.string.desktop_chat_import_error_download_failed');
    case 'staging-failed': return $r('app.string.desktop_chat_import_error_staging_failed');
    case 'file-read': return $r('app.string.desktop_chat_import_error_file_read');
    case 'preflight': return $r('app.string.desktop_chat_import_error_preflight');
    default: return $r('app.string.desktop_chat_import_error_transport');
  }
}

function exportTime(stamp: number): string {
  const date = new Date(stamp);
  try {
    const locale = i18n.System.getAppPreferredLanguage() || i18n.System.getSystemLanguage();
    return date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  } catch (_) {
    return date.toLocaleString();
  }
}

export function desktopChatImportSummary(result: DesktopChatImportOutcome, title: string): ResourceStr[] {
  const lines: ResourceStr[] = [];
  if (!result.ok) { return lines; }
  const count = String(result.imported);
  lines.push(result.imported === 1 ?
    $r('app.string.desktop_chat_import_result_imported_one', count, title) :
    $r('app.string.desktop_chat_import_result_imported_other', count, title));
  if (result.skipped > 0) {
    lines.push(result.skipped === 1 ?
      $r('app.string.desktop_chat_import_result_skipped_one', String(result.skipped)) :
      $r('app.string.desktop_chat_import_result_skipped_other', String(result.skipped)));
  }
  if (result.reusedExportAt !== undefined) {
    lines.push($r('app.string.desktop_chat_import_result_reused_export', exportTime(result.reusedExportAt)));
  }
  if (result.omittedByLimit > 0) {
    lines.push(result.omittedByLimit === 1 ?
      $r('app.string.desktop_chat_import_result_omitted_one', String(result.omittedByLimit)) :
      $r('app.string.desktop_chat_import_result_omitted_other', String(result.omittedByLimit)));
  }
  return lines;
}
