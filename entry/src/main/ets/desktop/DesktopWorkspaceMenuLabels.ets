/** Sidebar commands and button labels from the bundled WebUI workspace dictionary. */
export interface DesktopWorkspaceMenuLabels {
  pin: string;
  unpin: string;
  rename: string;
  markRead: string;
  markUnread: string;
  fork: string;
  copyId: string;
  archive: string;
  unarchive: string;
  deleteWorkspace: string;
  workspaceActions: string;
  sessionActions: string;
  createInWorkspace: string;
  restoreAction: string;
  openAside: string;
  reveal: string;
  revealInFinder: string;
  revealFailed: string;
  archiveNoticeStopped: string;
  archiveNoticeArchived: string;
  archiveNoticeCanRestore: string;
  archiveUndo: string;
  archiveNoticeOr: string;
  archiveNoticeFilter: string;
  archiveFailed: string;
  archiveConfirmFailed: string;
  archivedUnavailable: string;
  archivedSessionsFilter: string;
  archivedSessionsEmpty: string;
  viewOtherSessions: string;
  ossNotices: string;
}

const LABELS: Record<string, DesktopWorkspaceMenuLabels> = {
  'zh': {
    pin: '置顶会话',
    unpin: '取消置顶',
    rename: '重命名',
    markRead: '标为已读',
    markUnread: '标为未读',
    fork: '分叉会话',
    copyId: '复制 Session ID',
    archive: '归档会话',
    unarchive: '取消归档',
    deleteWorkspace: '删除工作区',
    workspaceActions: '工作区“{name}”的操作',
    sessionActions: '会话“{name}”的操作',
    createInWorkspace: '在“{name}”中新建会话',
    restoreAction: '取消归档',
    openAside: '在右侧打开',
    reveal: '在文件夹显示',
    revealInFinder: '在 Finder 中显示',
    revealFailed: '无法显示文件位置，请重试',
    archiveNoticeStopped: '已停止并归档',
    archiveNoticeArchived: '会话已归档',
    archiveNoticeCanRestore: '，可',
    archiveUndo: '撤销',
    archiveNoticeOr: '或',
    archiveNoticeFilter: '筛选已归档会话',
    archiveFailed: '无法归档会话，请重试',
    archiveConfirmFailed: '无法打开归档确认，请重试',
    archivedUnavailable: '已归档对话暂时无法查看，请取消归档后查看',
    archivedSessionsFilter: '已归档会话',
    archivedSessionsEmpty: '暂无已归档会话',
    viewOtherSessions: '查看其他会话',
    ossNotices: '开源组件声明'
  },
  'en': {
    pin: 'Pin session',
    unpin: 'Unpin session',
    rename: 'Rename',
    markRead: 'Mark as read',
    markUnread: 'Mark as unread',
    fork: 'Fork session',
    copyId: 'Copy Session ID',
    archive: 'Archive session',
    unarchive: 'Unarchive session',
    deleteWorkspace: 'Delete workspace',
    workspaceActions: 'Workspace actions for {name}',
    sessionActions: 'Session actions for {name}',
    createInWorkspace: 'New session in {name}',
    restoreAction: 'Unarchive',
    openAside: 'Open on the right',
    reveal: 'Show in folder',
    revealInFinder: 'Show in Finder',
    revealFailed: 'Could not show the file location. Try again.',
    archiveNoticeStopped: 'Stopped and archived',
    archiveNoticeArchived: 'Session archived',
    archiveNoticeCanRestore: ', you can',
    archiveUndo: 'Undo',
    archiveNoticeOr: 'or',
    archiveNoticeFilter: 'Filter archived sessions',
    archiveFailed: 'Could not archive the session. Try again.',
    archiveConfirmFailed: 'Could not open the archive confirmation. Try again.',
    archivedUnavailable: 'Archived conversations cannot be viewed right now. Unarchive the session to view it.',
    archivedSessionsFilter: 'Archived sessions',
    archivedSessionsEmpty: 'No archived sessions',
    viewOtherSessions: 'View other sessions',
    ossNotices: 'Open source notices'
  },
  'ja': {
    pin: 'セッションをピン留め',
    unpin: 'セッションのピン留めを解除',
    rename: '名前を変更',
    markRead: '既読にする',
    markUnread: '未読にする',
    fork: 'セッションをフォーク',
    copyId: 'セッションIDをコピー',
    archive: 'セッションをアーカイブ',
    unarchive: 'セッションのアーカイブを解除',
    deleteWorkspace: 'ワークスペースを削除',
    workspaceActions: '{name} のワークスペース操作',
    sessionActions: '{name} のセッション操作',
    createInWorkspace: '{name} で新しいセッション',
    restoreAction: 'アーカイブを解除',
    openAside: '右側に開く',
    reveal: 'フォルダーに表示',
    revealInFinder: 'Finder に表示',
    revealFailed: 'ファイルの場所を表示できませんでした。もう一度お試しください。',
    archiveNoticeStopped: '停止してアーカイブしました',
    archiveNoticeArchived: 'セッションをアーカイブしました',
    archiveNoticeCanRestore: '、',
    archiveUndo: '元に戻す',
    archiveNoticeOr: 'または',
    archiveNoticeFilter: 'アーカイブ済みセッションを表示',
    archiveFailed: 'セッションをアーカイブできませんでした。もう一度お試しください。',
    archiveConfirmFailed: 'アーカイブの確認を開けませんでした。もう一度お試しください。',
    archivedUnavailable: 'アーカイブ済みの会話は表示できません。表示するにはアーカイブを解除してください。',
    archivedSessionsFilter: 'アーカイブ済みセッション',
    archivedSessionsEmpty: 'アーカイブ済みセッションはありません',
    viewOtherSessions: '他のセッションを表示',
    ossNotices: 'オープンソースライセンス'
  },
  'es': {
    pin: 'Fijar sesión',
    unpin: 'Desfijar sesión',
    rename: 'Cambiar nombre',
    markRead: 'Marcar como leído',
    markUnread: 'Marcar como no leído',
    fork: 'Crear una bifurcación de la sesión',
    copyId: 'Copiar ID de sesión',
    archive: 'Sesión de archivo',
    unarchive: 'Desarchivar sesión',
    deleteWorkspace: 'Eliminar espacio de trabajo',
    workspaceActions: 'Acciones del espacio de trabajo para {name}',
    sessionActions: 'Acciones de sesión para {name}',
    createInWorkspace: 'Nueva sesión en {name}',
    restoreAction: 'Desarchivar',
    openAside: 'Abrir a la derecha',
    reveal: 'Mostrar en la carpeta',
    revealInFinder: 'Mostrar en Finder',
    revealFailed: 'No se pudo mostrar la ubicación del archivo. Intentar otra vez.',
    archiveNoticeStopped: 'Detenida y archivada',
    archiveNoticeArchived: 'Sesión archivada',
    archiveNoticeCanRestore: ', puedes',
    archiveUndo: 'Deshacer',
    archiveNoticeOr: 'o',
    archiveNoticeFilter: 'Filtrar sesiones archivadas',
    archiveFailed: 'No se pudo archivar la sesión. Inténtalo de nuevo.',
    archiveConfirmFailed: 'No se pudo abrir la confirmación de archivado. Inténtalo de nuevo.',
    archivedUnavailable: 'Las conversaciones archivadas no se pueden ver ahora. Desarchiva la sesión para verla.',
    archivedSessionsFilter: 'Sesiones archivadas',
    archivedSessionsEmpty: 'No hay sesiones archivadas',
    viewOtherSessions: 'Ver otras sesiones',
    ossNotices: 'Avisos de código abierto'
  },
  'fr': {
    pin: 'Épingler la session',
    unpin: 'Désépingler la session',
    rename: 'Renommer',
    markRead: 'Marquer comme lu',
    markUnread: 'Marquer comme non lu',
    fork: 'Créer une branche de la session',
    copyId: 'Copier l\'ID de session',
    archive: 'Séance d\'archivage',
    unarchive: 'Session de désarchivage',
    deleteWorkspace: 'Supprimer l\'espace de travail',
    workspaceActions: 'Actions de l\'espace de travail pour {name}',
    sessionActions: 'Actions de session pour {name}',
    createInWorkspace: 'Nouvelle séance dans {name}',
    restoreAction: 'Désarchiver',
    openAside: 'Ouvrir à droite',
    reveal: 'Afficher dans le dossier',
    revealInFinder: 'Afficher dans le Finder',
    revealFailed: "Impossible d'afficher l'emplacement du fichier. Essayer à nouveau.",
    archiveNoticeStopped: 'Arrêtée et archivée',
    archiveNoticeArchived: 'Séance archivée',
    archiveNoticeCanRestore: ', vous pouvez',
    archiveUndo: 'Annuler',
    archiveNoticeOr: 'ou',
    archiveNoticeFilter: 'Filtrer les séances archivées',
    archiveFailed: 'Impossible d\'archiver la séance. Réessayez.',
    archiveConfirmFailed: 'Impossible d\'ouvrir la confirmation d\'archivage. Réessayez.',
    archivedUnavailable: 'Les conversations archivées ne peuvent pas être affichées pour le moment. Désarchivez la séance pour la consulter.',
    archivedSessionsFilter: 'Séances archivées',
    archivedSessionsEmpty: 'Aucune séance archivée',
    viewOtherSessions: 'Voir les autres séances',
    ossNotices: 'Mentions des logiciels libres'
  },
  'de': {
    pin: 'Sitzung anheften',
    unpin: 'Sitzung lösen',
    rename: 'Umbenennen',
    markRead: 'Als gelesen markieren',
    markUnread: 'Als ungelesen markieren',
    fork: 'Sitzung abzweigen',
    copyId: 'Sitzungs-ID kopieren',
    archive: 'Archivsitzung',
    unarchive: 'Sitzung dearchivieren',
    deleteWorkspace: 'Arbeitsbereich löschen',
    workspaceActions: 'Arbeitsbereichsaktionen für {name}',
    sessionActions: 'Sitzungsaktionen für {name}',
    createInWorkspace: 'Neue Sitzung in {name}',
    restoreAction: 'Dearchivieren',
    openAside: 'Rechts öffnen',
    reveal: 'Im Ordner anzeigen',
    revealInFinder: 'Im Finder anzeigen',
    revealFailed: 'Der Dateispeicherort konnte nicht angezeigt werden. Versuchen Sie es erneut.',
    archiveNoticeStopped: 'Beendet und archiviert',
    archiveNoticeArchived: 'Sitzung archiviert',
    archiveNoticeCanRestore: ', Sie können',
    archiveUndo: 'Rückgängig',
    archiveNoticeOr: 'oder',
    archiveNoticeFilter: 'Archivierte Sitzungen filtern',
    archiveFailed: 'Die Sitzung konnte nicht archiviert werden. Versuchen Sie es erneut.',
    archiveConfirmFailed: 'Die Archivierungsbestätigung konnte nicht geöffnet werden. Versuchen Sie es erneut.',
    archivedUnavailable: 'Archivierte Unterhaltungen können derzeit nicht angezeigt werden. Dearchivieren Sie die Sitzung, um sie anzuzeigen.',
    archivedSessionsFilter: 'Archivierte Sitzungen',
    archivedSessionsEmpty: 'Keine archivierten Sitzungen',
    viewOtherSessions: 'Andere Sitzungen anzeigen',
    ossNotices: 'Open-Source-Hinweise'
  },
  'ru': {
    pin: 'Закрепить сеанс',
    unpin: 'Открепить сеанс',
    rename: 'Переименовать',
    markRead: 'Отметить как прочитанное',
    markUnread: 'Отметить как непрочитанное',
    fork: 'Создать ответвление сеанса',
    copyId: 'Копировать идентификатор сеанса',
    archive: 'Архив сеанса',
    unarchive: 'Разархивировать сеанс',
    deleteWorkspace: 'Удалить рабочую область',
    workspaceActions: 'Действия рабочей области для {name}',
    sessionActions: 'Действия сеанса для {name}',
    createInWorkspace: 'Новая сессия в {name}',
    restoreAction: 'Разархивировать',
    openAside: 'Открыть справа',
    reveal: 'Показать в папке',
    revealInFinder: 'Показать в Finder',
    revealFailed: 'Не удалось показать местоположение файла. Попробуйте еще раз.',
    archiveNoticeStopped: 'Остановлен и перемещён в архив',
    archiveNoticeArchived: 'Сеанс перемещён в архив',
    archiveNoticeCanRestore: ', можно',
    archiveUndo: 'Отменить',
    archiveNoticeOr: 'или',
    archiveNoticeFilter: 'Показать архивированные сеансы',
    archiveFailed: 'Не удалось архивировать сеанс. Попробуйте ещё раз.',
    archiveConfirmFailed: 'Не удалось открыть подтверждение архивирования. Попробуйте ещё раз.',
    archivedUnavailable: 'Архивированные беседы сейчас недоступны. Разархивируйте сеанс, чтобы просмотреть его.',
    archivedSessionsFilter: 'Архивированные сеансы',
    archivedSessionsEmpty: 'Нет архивированных сеансов',
    viewOtherSessions: 'Показать другие сеансы',
    ossNotices: 'Уведомления об открытом ПО'
  },
  'pt': {
    pin: 'Fixar sessão',
    unpin: 'Desafixar sessão',
    rename: 'Renomear',
    markRead: 'Marcar como lido',
    markUnread: 'Marcar como não lido',
    fork: 'Bifurcar sessão',
    copyId: 'Copiar ID da sessão',
    archive: 'Sessão de arquivamento',
    unarchive: 'Desarquivar sessão',
    deleteWorkspace: 'Excluir espaço de trabalho',
    workspaceActions: 'Ações do espaço de trabalho para {name}',
    sessionActions: 'Ações de sessão para {name}',
    createInWorkspace: 'Nova sessão em {name}',
    restoreAction: 'Desarquivar',
    openAside: 'Abrir à direita',
    reveal: 'Mostrar na pasta',
    revealInFinder: 'Mostrar no Finder',
    revealFailed: 'Não foi possível mostrar o local do arquivo. Tente novamente.',
    archiveNoticeStopped: 'Interrompida e arquivada',
    archiveNoticeArchived: 'Sessão arquivada',
    archiveNoticeCanRestore: ', você pode',
    archiveUndo: 'Desfazer',
    archiveNoticeOr: 'ou',
    archiveNoticeFilter: 'Filtrar sessões arquivadas',
    archiveFailed: 'Não foi possível arquivar a sessão. Tente novamente.',
    archiveConfirmFailed: 'Não foi possível abrir a confirmação de arquivamento. Tente novamente.',
    archivedUnavailable: 'As conversas arquivadas não podem ser exibidas agora. Desarquive a sessão para visualizá-la.',
    archivedSessionsFilter: 'Sessões arquivadas',
    archivedSessionsEmpty: 'Nenhuma sessão arquivada',
    viewOtherSessions: 'Ver outras sessões',
    ossNotices: 'Avisos de código aberto'
  }
};

export function desktopWorkspaceMenuLabels(locale: string): DesktopWorkspaceMenuLabels {
  return LABELS[locale] ?? LABELS['en'];
}

export function desktopWorkspaceActionName(template: string, title: string): string {
  return template.split('{name}').join(title);
}
