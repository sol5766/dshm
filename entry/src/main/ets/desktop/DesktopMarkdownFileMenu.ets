import { desktopFileName } from './DesktopArtifacts';
import { DesktopFileContextAction } from './DesktopFileContextModel';
import { desktopFileType } from './DesktopFileType';
import { DesktopReferenceAction } from './DesktopReferenceActions';

const CODE_EXTENSIONS: Set<string> = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'cts', 'mts', 'css', 'scss', 'sass', 'less', 'html', 'htm',
  'vue', 'svelte', 'astro', 'json', 'jsonc', 'json5', 'yaml', 'yml', 'toml', 'xml', 'ini', 'env',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'py', 'pyi', 'rb', 'rs', 'go', 'java', 'kt',
  'kts', 'c', 'cc', 'cpp', 'cxx', 'h', 'hh', 'hpp', 'cs', 'php', 'swift', 'sql', 'proto', 'graphql',
  'gql', 'lua', 'r', 'pl', 'scala', 'clj', 'cljs', 'ex', 'exs', 'erl', 'hs', 'dart'
]);

export function desktopMarkdownFileGlyph(path: string): Resource {
  const name = desktopFileName(path).toLowerCase();
  const dot = name.lastIndexOf('.');
  const extension = dot < 0 ? '' : name.slice(dot + 1);
  if (extension) {
    const type = desktopFileType(path);
    if (type === 'image') { return $r('app.media.dsh_markdown_file_glyph_image'); }
    if (type === 'excel' || type === 'pdf' || type === 'ppt' || type === 'word') {
      return $r('app.media.dsh_markdown_file_glyph_document');
    }
    if (type === 'code' || type === 'html' || CODE_EXTENSIONS.has(extension)) {
      return $r('app.media.dsh_markdown_file_glyph_code');
    }
  }
  return $r('app.media.dsh_markdown_file_glyph_other');
}

export function desktopMarkdownReferenceAction(action: DesktopFileContextAction): DesktopReferenceAction {
  switch (action) {
    case DesktopFileContextAction.SIDEBAR: return DesktopReferenceAction.SIDEBAR;
    case DesktopFileContextAction.FLOAT: return DesktopReferenceAction.FLOAT;
    case DesktopFileContextAction.REVEAL: return DesktopReferenceAction.REVEAL;
    case DesktopFileContextAction.OPEN: return DesktopReferenceAction.OPEN;
    case DesktopFileContextAction.COPY_PATH: return DesktopReferenceAction.COPY_PATH;
    case DesktopFileContextAction.COPY_IMAGE: return DesktopReferenceAction.COPY_IMAGE;
    case DesktopFileContextAction.DOWNLOAD: return DesktopReferenceAction.DOWNLOAD;
    case DesktopFileContextAction.ADD_TO_CHAT: return DesktopReferenceAction.ADD_TO_CHAT;
  }
}

export function desktopMarkdownFileMenuTitle(action: DesktopFileContextAction): Resource {
  switch (action) {
    case DesktopFileContextAction.SIDEBAR: return $r('app.string.desktop_file_context_sidebar');
    case DesktopFileContextAction.FLOAT: return $r('app.string.desktop_file_context_float');
    case DesktopFileContextAction.REVEAL: return $r('app.string.desktop_file_context_reveal');
    case DesktopFileContextAction.OPEN: return $r('app.string.desktop_file_context_open');
    case DesktopFileContextAction.COPY_PATH: return $r('app.string.desktop_file_context_copy_file');
    case DesktopFileContextAction.COPY_IMAGE: return $r('app.string.desktop_file_preview_copy_image');
    case DesktopFileContextAction.DOWNLOAD: return $r('app.string.desktop_file_context_download');
    case DesktopFileContextAction.ADD_TO_CHAT: return $r('app.string.desktop_file_context_reference');
  }
}

export function desktopMarkdownFileMenuIcon(action: DesktopFileContextAction): Resource {
  switch (action) {
    case DesktopFileContextAction.SIDEBAR: return $r('app.media.dsh_file_context_sidebar');
    case DesktopFileContextAction.FLOAT:
    case DesktopFileContextAction.OPEN: return $r('app.media.dsh_reference_menu_right_up');
    case DesktopFileContextAction.REVEAL: return $r('app.media.dsh_reference_menu_folder_open');
    case DesktopFileContextAction.DOWNLOAD: return $r('app.media.dsh_session_download');
    case DesktopFileContextAction.ADD_TO_CHAT: return $r('app.media.dsh_reference_menu_plus');
    default: return $r('app.media.dsh_session_copy');
  }
}
