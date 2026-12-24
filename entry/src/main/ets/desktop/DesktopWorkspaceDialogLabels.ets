/** Rename and remove dialog copy from the bundled WebUI workspace dictionary. */
export interface DesktopWorkspaceDialogLabels {
  close: string;
  cancel: string;
  renameSessionTitle: string;
  renameWorkspaceTitle: string;
  sessionName: string;
  workspaceName: string;
  duplicate: string;
  removeDescription: string;
  removePending: string;
}

const LABELS: Record<string, DesktopWorkspaceDialogLabels> = {
  'zh': {
    close: '关闭',
    cancel: '取消',
    renameSessionTitle: '重命名会话',
    renameWorkspaceTitle: '重命名工作区',
    sessionName: '会话名称',
    workspaceName: '工作区名称',
    duplicate: '已存在名为“{name}”的工作区。',
    removeDescription: '将把“{name}”从工作区列表中移除。文件夹与会话记录会保留，其会话将显示在“未分组”下。',
    removePending: '正在删除工作区…'
  },
  'en': {
    close: 'Close',
    cancel: 'Cancel',
    renameSessionTitle: 'Rename session',
    renameWorkspaceTitle: 'Rename workspace',
    sessionName: 'Session name',
    workspaceName: 'Workspace name',
    duplicate: 'A workspace named “{name}” already exists.',
    removeDescription: 'This removes “{name}” from the workspace list. The folder and session logs will be kept. Its sessions will appear under Ungrouped.',
    removePending: 'Deleting workspace…'
  },
  'ja': {
    close: '閉じる',
    cancel: 'キャンセル',
    renameSessionTitle: 'セッション名を変更',
    renameWorkspaceTitle: 'ワークスペース名を変更',
    sessionName: 'セッション名',
    workspaceName: 'ワークスペース名',
    duplicate: '「{name}」という名前のワークスペースは既に存在します。',
    removeDescription: '「{name}」をワークスペース一覧から削除します。フォルダとセッションログは保持されます。このワークスペースのセッションは「未分類」に表示されます。',
    removePending: 'ワークスペースを削除中…'
  },
  'es': {
    close: 'Cerrar',
    cancel: 'Cancelar',
    renameSessionTitle: 'Cambiar nombre de sesión',
    renameWorkspaceTitle: 'Cambiar nombre del espacio de trabajo',
    sessionName: 'Nombre de la sesión',
    workspaceName: 'Nombre del espacio de trabajo',
    duplicate: 'Ya existe un espacio de trabajo denominado "{name}".',
    removeDescription: 'Esto elimina "{name}" de la lista de espacios de trabajo. Se conservarán los registros de carpetas y sesiones. Sus sesiones aparecerán en Desagrupadas.',
    removePending: 'Eliminando espacio de trabajo…'
  },
  'fr': {
    close: 'Fermer',
    cancel: 'Annuler',
    renameSessionTitle: 'Renommer la session',
    renameWorkspaceTitle: 'Renommer l\'espace de travail',
    sessionName: 'Nom de la séance',
    workspaceName: 'Nom de l\'espace de travail',
    duplicate: 'Un espace de travail nommé « {name} » existe déjà.',
    removeDescription: 'Cela supprime « {name} » de la liste des espaces de travail. Les journaux de dossiers et de sessions seront conservés. Ses sessions apparaîtront sous Non groupées.',
    removePending: 'Suppression de l\'espace de travail…'
  },
  'de': {
    close: 'Schließen',
    cancel: 'Abbrechen',
    renameSessionTitle: 'Sitzung umbenennen',
    renameWorkspaceTitle: 'Arbeitsbereich umbenennen',
    sessionName: 'Sitzungsname',
    workspaceName: 'Name des Arbeitsbereichs',
    duplicate: 'Ein Arbeitsbereich mit dem Namen „{name}“ ist bereits vorhanden.',
    removeDescription: 'Dadurch wird „{name}“ aus der Arbeitsbereichsliste entfernt. Die Ordner- und Sitzungsprotokolle werden aufbewahrt. Seine Sitzungen werden unter „Nicht gruppiert“ angezeigt.',
    removePending: 'Arbeitsbereich wird gelöscht…'
  },
  'ru': {
    close: 'Закрыть',
    cancel: 'Отмена',
    renameSessionTitle: 'Переименовать сеанс',
    renameWorkspaceTitle: 'Переименовать рабочую область',
    sessionName: 'Имя сеанса',
    workspaceName: 'Имя рабочей области',
    duplicate: 'Рабочая область с именем «{name}» уже существует.',
    removeDescription: 'Это удалит «{name}» из списка рабочей области. Журналы папок и сеансов будут сохранены. Его сеансы появятся в разделе «Разгруппировано».',
    removePending: 'Удаление рабочей области…'
  },
  'pt': {
    close: 'Fechar',
    cancel: 'Cancelar',
    renameSessionTitle: 'Renomear sessão',
    renameWorkspaceTitle: 'Renomear espaço de trabalho',
    sessionName: 'Nome da sessão',
    workspaceName: 'Nome do espaço de trabalho',
    duplicate: 'Já existe um espaço de trabalho chamado “{name}”.',
    removeDescription: 'Isso remove “{name}” da lista de espaços de trabalho. A pasta e os logs de sessão serão mantidos. Suas sessões aparecerão em Desagrupado.',
    removePending: 'Excluindo espaço de trabalho…'
  }
};

export function desktopWorkspaceDialogLabels(locale: string): DesktopWorkspaceDialogLabels {
  return LABELS[locale] ?? LABELS['en'];
}
