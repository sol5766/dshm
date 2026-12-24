/**
 * Shortcut reference copy for the native desktop surface.
 *
 * Source of truth: the bundled WebUI dictionaries
 * (dsh-client-ui-shortcuts locales, dsh-client-ui-conversation apply.ts fixed
 * commands, dsh-client-ui-approval allow/reject) plus the locales owned by the
 * modules that register each native command. Generated offline by
 * copy-test/generate.mjs; do not hand-edit.
 */

function shortcutTextTable(locale: string): Record<string, string> {
  const language = locale.toLowerCase();
  if (language.startsWith('zh')) { return TEXT_ZH; }
  if (language.startsWith('ja')) { return TEXT_JA; }
  if (language.startsWith('es')) { return TEXT_ES; }
  if (language.startsWith('fr')) { return TEXT_FR; }
  if (language.startsWith('de')) { return TEXT_DE; }
  if (language.startsWith('ru')) { return TEXT_RU; }
  if (language.startsWith('pt')) { return TEXT_PT; }
  return TEXT_EN;
}

function shortcutCommandTable(locale: string): Record<string, string> {
  const language = locale.toLowerCase();
  if (language.startsWith('zh')) { return COMMAND_ZH; }
  if (language.startsWith('ja')) { return COMMAND_JA; }
  if (language.startsWith('es')) { return COMMAND_ES; }
  if (language.startsWith('fr')) { return COMMAND_FR; }
  if (language.startsWith('de')) { return COMMAND_DE; }
  if (language.startsWith('ru')) { return COMMAND_RU; }
  if (language.startsWith('pt')) { return COMMAND_PT; }
  return COMMAND_EN;
}

/** Shortcut reference, fixed input, and approval copy — zh. */
const TEXT_ZH: Record<string, string> = {
  'title': '快捷键',
  'open': '快捷键速查',
  'settings': '快捷键',
  'view': '编辑快捷键',
  'description': '查看和编辑当前可用的快捷键和输入操作',
  'search': '搜索快捷键',
  'close': '关闭快捷键',
  'clear-search': '清空搜索',
  'application': '应用操作',
  'input': '消息输入',
  'menus': '菜单与弹层',
  'approval': '审批区域',
  'unbound': '暂无快捷键',
  'empty': '没有匹配的快捷键',
  'move': '移动菜单选择',
  'select': '选择菜单项',
  'dismiss': '关闭菜单或顶层弹窗',
  'edit-label': '修改{command}快捷键',
  'record': '按下快捷键',
  'record-help': '松开组合键即保存。Tab 切换操作，Esc 退出录键。',
  'conflict': '已被「{commands}」占用',
  'saved': '已修改',
  'clear': '移除',
  'retry-save': '重试保存',
  'reset': '恢复默认',
  'reset-all': '恢复全部默认',
  'modified-count': '{count} 项已自定义',
  'reset-title': '恢复全部默认快捷键？',
  'reset-description': '将恢复当前平台的默认快捷键。你修改或移除的快捷键都会恢复，其他平台不受影响。',
  'cancel': '取消',
  'reset-saved': '已恢复默认快捷键',
  'close-confirmation': '关闭确认',
  'reset-failed': '恢复默认失败。原快捷键已保留，请重试。',
  'review': '已核对最新配置',
  'stale': '快捷键配置或可用命令已更新。请核对最新键位后再保存。',
  'write-failed': '保存失败。原快捷键和当前草稿已保留，请重试。',
  'fixed.send': '发送消息',
  'fixed.newline': '换行',
  'fixed.complementary': '使用互补的 Queue／Steer 方式',
  'fixed.slash': '打开命令菜单',
  'fixed.mention': '打开引用菜单',
  'response.stop': '停止生成',
  'approval.allow': '允许',
  'approval.reject': '拒绝',
};

/** Shortcut reference, fixed input, and approval copy — en. */
const TEXT_EN: Record<string, string> = {
  'title': 'Keyboard shortcuts',
  'open': 'Open keyboard shortcuts',
  'settings': 'Keyboard shortcuts',
  'view': 'Edit shortcuts',
  'description': 'View and edit available shortcuts and input actions',
  'search': 'Search shortcuts',
  'close': 'Close keyboard shortcuts',
  'clear-search': 'Clear search',
  'application': 'Application',
  'input': 'Message input',
  'menus': 'Menus and dialogs',
  'approval': 'Approval area',
  'unbound': 'No shortcut',
  'empty': 'No matching shortcuts',
  'move': 'Move menu selection',
  'select': 'Select menu item',
  'dismiss': 'Close menu or top dialog',
  'edit-label': 'Edit shortcut for {command}',
  'record': 'Press a shortcut',
  'record-help': 'Release the keys to save. Tab moves between actions; Esc cancels.',
  'conflict': 'Already used by “{commands}”',
  'saved': 'Modified',
  'clear': 'Remove',
  'retry-save': 'Retry save',
  'reset': 'Restore default',
  'reset-all': 'Restore all defaults',
  'modified-count': '{count} customized',
  'reset-title': 'Restore all default shortcuts?',
  'reset-description': 'Restore the default shortcuts for this platform. All modified or removed shortcuts will be restored. Other platforms are unaffected.',
  'cancel': 'Cancel',
  'reset-saved': 'Default shortcuts restored',
  'close-confirmation': 'Close confirmation',
  'reset-failed': 'Could not restore defaults. Your shortcuts are unchanged. Please retry.',
  'review': 'I have reviewed the latest configuration',
  'stale': 'Shortcut configuration or available commands changed. Review the latest bindings before saving.',
  'write-failed': 'Could not save. Your previous shortcuts and current draft are preserved. Please retry.',
  'fixed.send': 'Send message',
  'fixed.newline': 'New line',
  'fixed.complementary': 'Use the complementary Queue / Steer action',
  'fixed.slash': 'Open command menu',
  'fixed.mention': 'Open reference menu',
  'response.stop': 'Stop generating',
  'approval.allow': 'Allow',
  'approval.reject': 'Reject',
};

/** Shortcut reference, fixed input, and approval copy — ja. */
const TEXT_JA: Record<string, string> = {
  'title': 'キーボードショートカット',
  'open': 'キーボードショートカットを開く',
  'settings': 'キーボードショートカット',
  'view': 'ショートカットを編集',
  'description': '利用可能なショートカットと入力アクションを表示・編集',
  'search': 'ショートカットを検索',
  'close': 'キーボードショートカットを閉じる',
  'clear-search': '検索をクリア',
  'application': 'アプリケーション',
  'input': 'メッセージ入力',
  'menus': 'メニューとダイアログ',
  'approval': '承認エリア',
  'unbound': 'ショートカットなし',
  'empty': '一致するショートカットがありません',
  'move': 'メニュー選択を移動',
  'select': 'メニュー項目を選択',
  'dismiss': 'メニューまたは最上位ダイアログを閉じる',
  'edit-label': '{command}のショートカットを編集',
  'record': 'ショートカットを押してください',
  'record-help': 'キーを離すと保存されます。Tab でアクション間を移動、Esc でキャンセルします。',
  'conflict': '「{commands}」で既に使用されています',
  'saved': '変更済み',
  'clear': '削除',
  'retry-save': '保存を再試行',
  'reset': 'デフォルトに戻す',
  'reset-all': 'すべてデフォルトに戻す',
  'modified-count': '{count} 件がカスタマイズ済み',
  'reset-title': 'すべてのショートカットをデフォルトに戻しますか？',
  'reset-description': 'このプラットフォームのショートカットをデフォルトに戻します。変更または削除されたすべてのショートカットが復元されます。他のプラットフォームには影響しません。',
  'cancel': 'キャンセル',
  'reset-saved': 'デフォルトのショートカットを復元しました',
  'close-confirmation': '確認を閉じる',
  'reset-failed': 'デフォルトを復元できませんでした。ショートカットは変更されていません。再試行してください。',
  'review': '最新の構成を確認しました',
  'stale': 'ショートカット構成または利用可能なコマンドが変更されました。保存する前に最新のバインドを確認してください。',
  'write-failed': '保存できませんでした。以前のショートカットと現在の下書きは保持されています。再試行してください。',
  'fixed.send': 'メッセージを送信',
  'fixed.newline': '改行',
  'fixed.complementary': '補助のキュー / 実行中の指示変更を使用',
  'fixed.slash': 'コマンドメニューを開く',
  'fixed.mention': '参照メニューを開く',
  'response.stop': '生成を停止',
  'approval.allow': '許可',
  'approval.reject': '拒否',
};

/** Shortcut reference, fixed input, and approval copy — es. */
const TEXT_ES: Record<string, string> = {
  'title': 'Atajos de teclado',
  'open': 'Abrir atajos de teclado',
  'settings': 'Atajos de teclado',
  'view': 'Editar atajos',
  'description': 'Ver y editar atajos disponibles y acciones de entrada',
  'search': 'Buscar atajos',
  'close': 'Cerrar atajos de teclado',
  'clear-search': 'Borrar búsqueda',
  'application': 'Solicitud',
  'input': 'Entrada de mensaje',
  'menus': 'Menús y cuadros de diálogo',
  'approval': 'Área de aprobación',
  'unbound': 'Sin atajos',
  'empty': 'No hay atajos coincidentes',
  'move': 'Mover selección de menú',
  'select': 'Seleccionar elemento del menú',
  'dismiss': 'Cerrar menú o cuadro de diálogo superior',
  'edit-label': 'Editar acceso directo para {command}',
  'record': 'Presione un atajo',
  'record-help': 'Suelta las teclas para guardar. La pestaña se mueve entre acciones; Esc se cancela.',
  'conflict': 'Ya utilizado por “{commands}”',
  'saved': 'Modificado',
  'clear': 'Quitar',
  'retry-save': 'Reintentar guardar',
  'reset': 'Restaurar valor predeterminado',
  'reset-all': 'Restaurar todos los valores predeterminados',
  'modified-count': '{count} personalizado',
  'reset-title': '¿Restaurar todos los atajos predeterminados?',
  'reset-description': 'Restaure los accesos directos predeterminados para esta plataforma. Se restaurarán todos los accesos directos modificados o eliminados. Otras plataformas no se ven afectadas.',
  'cancel': 'Cancelar',
  'reset-saved': 'Accesos directos predeterminados restaurados',
  'close-confirmation': 'Cerrar confirmación',
  'reset-failed': 'No se pudieron restaurar los valores predeterminados. Tus atajos no han cambiado. Vuelva a intentarlo.',
  'review': 'He revisado la última configuración.',
  'stale': 'La configuración de accesos directos o los comandos disponibles cambiaron. Revise los enlaces más recientes antes de guardar.',
  'write-failed': 'No se pudo guardar. Se conservan sus atajos anteriores y el borrador actual. Vuelva a intentarlo.',
  'fixed.send': 'Enviar mensaje',
  'fixed.newline': 'Nueva linea',
  'fixed.complementary': 'Usar la acción alternativa de poner en cola o redirigir',
  'fixed.slash': 'Abrir menú de comandos',
  'fixed.mention': 'Abrir menú de referencia',
  'response.stop': 'Detener generación',
  'approval.allow': 'Permitir',
  'approval.reject': 'Rechazar',
};

/** Shortcut reference, fixed input, and approval copy — fr. */
const TEXT_FR: Record<string, string> = {
  'title': 'Raccourcis clavier',
  'open': 'Ouvrir les raccourcis clavier',
  'settings': 'Raccourcis clavier',
  'view': 'Modifier les raccourcis',
  'description': 'Afficher et modifier les raccourcis et les actions de saisie disponibles',
  'search': 'Raccourcis de recherche',
  'close': 'Fermer les raccourcis clavier',
  'clear-search': 'Effacer la recherche',
  'application': 'Demande',
  'input': 'Saisie des messages',
  'menus': 'Menus et boîtes de dialogue',
  'approval': 'Zone d\'approbation',
  'unbound': 'Pas de raccourci',
  'empty': 'Aucun raccourci correspondant',
  'move': 'Déplacer la sélection du menu',
  'select': 'Sélectionner un élément de menu',
  'dismiss': 'Fermer le menu ou la boîte de dialogue supérieure',
  'edit-label': 'Modifier le raccourci pour {command}',
  'record': 'Appuyez sur un raccourci',
  'record-help': 'Relâchez les touches pour enregistrer. L\'onglet se déplace entre les actions ; Esc annule.',
  'conflict': 'Déjà utilisé par « {commands} »',
  'saved': 'Modifié',
  'clear': 'Supprimer',
  'retry-save': 'Réessayez d\'enregistrer',
  'reset': 'Restaurer les valeurs par défaut',
  'reset-all': 'Restaurer tous les paramètres par défaut',
  'modified-count': '{count} personnalisé',
  'reset-title': 'Restaurer tous les raccourcis par défaut ?',
  'reset-description': 'Restaurez les raccourcis par défaut pour cette plateforme. Tous les raccourcis modifiés ou supprimés seront restaurés. Les autres plateformes ne sont pas affectées.',
  'cancel': 'Annuler',
  'reset-saved': 'Raccourcis par défaut restaurés',
  'close-confirmation': 'Fermer la confirmation',
  'reset-failed': 'Impossible de restaurer les valeurs par défaut. Vos raccourcis restent inchangés. Veuillez réessayer.',
  'review': 'J\'ai examiné la dernière configuration',
  'stale': 'La configuration des raccourcis ou les commandes disponibles ont été modifiées. Vérifiez les dernières liaisons avant de les enregistrer.',
  'write-failed': 'Impossible d\'enregistrer. Vos raccourcis précédents et votre brouillon actuel sont conservés. Veuillez réessayer.',
  'fixed.send': 'Envoyer le message',
  'fixed.newline': 'Nouvelle ligne',
  'fixed.complementary': 'Utiliser l’action alternative de mise en attente ou de guidage',
  'fixed.slash': 'Ouvrir le menu des commandes',
  'fixed.mention': 'Ouvrir le menu de référence',
  'response.stop': 'Arrêter la génération',
  'approval.allow': 'Autoriser',
  'approval.reject': 'Rejeter',
};

/** Shortcut reference, fixed input, and approval copy — de. */
const TEXT_DE: Record<string, string> = {
  'title': 'Tastaturkürzel',
  'open': 'Öffnen Sie Tastaturkürzel',
  'settings': 'Tastaturkürzel',
  'view': 'Verknüpfungen bearbeiten',
  'description': 'Verfügbare Verknüpfungen und Eingabeaktionen anzeigen und bearbeiten',
  'search': 'Suchverknüpfungen',
  'close': 'Tastaturkürzel schließen',
  'clear-search': 'Suche löschen',
  'application': 'Anwendung',
  'input': 'Nachrichteneingabe',
  'menus': 'Menüs und Dialoge',
  'approval': 'Genehmigungsbereich',
  'unbound': 'Keine Abkürzung',
  'empty': 'Keine passenden Verknüpfungen',
  'move': 'Menüauswahl verschieben',
  'select': 'Menüpunkt auswählen',
  'dismiss': 'Menü oder oberen Dialog schließen',
  'edit-label': 'Verknüpfung für {command} bearbeiten',
  'record': 'Drücken Sie eine Verknüpfung',
  'record-help': 'Lassen Sie die Tasten los, um zu speichern. Tab bewegt sich zwischen Aktionen; Esc bricht ab.',
  'conflict': 'Bereits verwendet von „{commands}“',
  'saved': 'Geändert',
  'clear': 'Entfernen',
  'retry-save': 'Speichern Sie erneut',
  'reset': 'Standard wiederherstellen',
  'reset-all': 'Alle Standardeinstellungen wiederherstellen',
  'modified-count': '{count} angepasst',
  'reset-title': 'Alle Standardverknüpfungen wiederherstellen?',
  'reset-description': 'Stellen Sie die Standardverknüpfungen für diese Plattform wieder her. Alle geänderten oder entfernten Verknüpfungen werden wiederhergestellt. Andere Plattformen sind davon nicht betroffen.',
  'cancel': 'Abbrechen',
  'reset-saved': 'Standardverknüpfungen wiederhergestellt',
  'close-confirmation': 'Bestätigung schließen',
  'reset-failed': 'Die Standardeinstellungen konnten nicht wiederhergestellt werden. Ihre Verknüpfungen bleiben unverändert. Bitte versuchen Sie es erneut.',
  'review': 'Ich habe die neueste Konfiguration überprüft',
  'stale': 'Verknüpfungskonfiguration oder verfügbare Befehle geändert. Überprüfen Sie vor dem Speichern die neuesten Bindungen.',
  'write-failed': 'Konnte nicht gespeichert werden. Ihre vorherigen Verknüpfungen und Ihr aktueller Entwurf bleiben erhalten. Bitte versuchen Sie es erneut.',
  'fixed.send': 'Nachricht senden',
  'fixed.newline': 'Neue Zeile',
  'fixed.complementary': 'Die alternative Aktion zum Vormerken oder Lenken verwenden',
  'fixed.slash': 'Befehlsmenü öffnen',
  'fixed.mention': 'Referenzmenü öffnen',
  'response.stop': 'Generierung stoppen',
  'approval.allow': 'Erlauben',
  'approval.reject': 'Ablehnen',
};

/** Shortcut reference, fixed input, and approval copy — ru. */
const TEXT_RU: Record<string, string> = {
  'title': 'Сочетания клавиш',
  'open': 'Открытие сочетаний клавиш',
  'settings': 'Сочетания клавиш',
  'view': 'Редактировать ярлыки',
  'description': 'Просмотр и редактирование доступных ярлыков и действий ввода',
  'search': 'Поиск ярлыков',
  'close': 'Закрыть сочетания клавиш',
  'clear-search': 'Очистить поиск',
  'application': 'Приложение',
  'input': 'Ввод сообщения',
  'menus': 'Меню и диалоги',
  'approval': 'Область утверждения',
  'unbound': 'Нет ярлыка',
  'empty': 'Нет подходящих ярлыков',
  'move': 'Переместить выбор меню',
  'select': 'Выберите пункт меню',
  'dismiss': 'Закрыть меню или верхний диалог',
  'edit-label': 'Изменить ярлык для {command}',
  'record': 'Нажмите ярлык',
  'record-help': 'Отпустите клавиши для сохранения. Tab перемещается между действиями; Esc отменяет.',
  'conflict': 'Уже используется «{commands}»',
  'saved': 'Модифицированный',
  'clear': 'Удалить',
  'retry-save': 'Повторить попытку сохранения',
  'reset': 'Восстановить настройки по умолчанию',
  'reset-all': 'Восстановить все настройки по умолчанию',
  'modified-count': '{count} по индивидуальному заказу',
  'reset-title': 'Восстановить все ярлыки по умолчанию?',
  'reset-description': 'Восстановите ярлыки по умолчанию для этой платформы. Все измененные или удаленные ярлыки будут восстановлены. Другие платформы не затронуты.',
  'cancel': 'Отмена',
  'reset-saved': 'Ярлыки по умолчанию восстановлены.',
  'close-confirmation': 'Закрыть подтверждение',
  'reset-failed': 'Не удалось восстановить настройки по умолчанию. Ваши ярлыки не изменились. Пожалуйста, повторите попытку.',
  'review': 'Я рассмотрел последнюю конфигурацию',
  'stale': 'Конфигурация ярлыка или доступные команды изменены. Перед сохранением просмотрите последние привязки.',
  'write-failed': 'Не удалось сохранить. Ваши предыдущие ярлыки и текущий черновик сохраняются. Пожалуйста, повторите попытку.',
  'fixed.send': 'Отправить сообщение',
  'fixed.newline': 'Новая линия',
  'fixed.complementary': 'Использовать альтернативное действие: поставить в очередь или направить',
  'fixed.slash': 'Открыть командное меню',
  'fixed.mention': 'Открыть справочное меню',
  'response.stop': 'Остановить генерацию',
  'approval.allow': 'Разрешить',
  'approval.reject': 'Отклонить',
};

/** Shortcut reference, fixed input, and approval copy — pt. */
const TEXT_PT: Record<string, string> = {
  'title': 'Atalhos de teclado',
  'open': 'Abra atalhos de teclado',
  'settings': 'Atalhos de teclado',
  'view': 'Editar atalhos',
  'description': 'Visualize e edite atalhos e ações de entrada disponíveis',
  'search': 'Atalhos de pesquisa',
  'close': 'Fechar atalhos de teclado',
  'clear-search': 'Limpar pesquisa',
  'application': 'Aplicação',
  'input': 'Entrada de mensagem',
  'menus': 'Menus e caixas de diálogo',
  'approval': 'Área de aprovação',
  'unbound': 'Sem atalho',
  'empty': 'Nenhum atalho correspondente',
  'move': 'Mover seleção de menu',
  'select': 'Selecione o item do menu',
  'dismiss': 'Fechar menu ou caixa de diálogo superior',
  'edit-label': 'Editar atalho para {command}',
  'record': 'Pressione um atalho',
  'record-help': 'Solte as teclas para salvar. A guia se move entre as ações; Esc cancela.',
  'conflict': 'Já usado por “{commands}”',
  'saved': 'Modificado',
  'clear': 'Remover',
  'retry-save': 'Tentar salvar novamente',
  'reset': 'Restaurar padrão',
  'reset-all': 'Restaurar todos os padrões',
  'modified-count': '{count} personalizado',
  'reset-title': 'Restaurar todos os atalhos padrão?',
  'reset-description': 'Restaure os atalhos padrão desta plataforma. Todos os atalhos modificados ou removidos serão restaurados. Outras plataformas não são afetadas.',
  'cancel': 'Cancelar',
  'reset-saved': 'Atalhos padrão restaurados',
  'close-confirmation': 'Fechar confirmação',
  'reset-failed': 'Não foi possível restaurar os padrões. Seus atalhos permanecem inalterados. Por favor, tente novamente.',
  'review': 'Eu revisei a configuração mais recente',
  'stale': 'Configuração de atalhos ou comandos disponíveis alterados. Revise as ligações mais recentes antes de salvar.',
  'write-failed': 'Não foi possível salvar. Seus atalhos anteriores e o rascunho atual serão preservados. Por favor, tente novamente.',
  'fixed.send': 'Enviar mensagem',
  'fixed.newline': 'Nova linha',
  'fixed.complementary': 'Usar a ação alternativa de enfileirar ou orientar',
  'fixed.slash': 'Abrir menu de comando',
  'fixed.mention': 'Abrir menu de referência',
  'response.stop': 'Parar geração',
  'approval.allow': 'Permitir',
  'approval.reject': 'Rejeitar',
};

/** Native command labels from upstream registrations — zh. */
const COMMAND_ZH: Record<string, string> = {
  'shortcuts.open': '快捷键速查',
  'session.new': '新会话',
  'sidebar.left.toggle': '展开／收起左侧栏',
  'session.search': '搜索会话',
  'workspace.add': '添加工作区',
  'session.rename': '重命名会话',
  'session.fork': '分叉会话',
  'session.archive': '归档会话',
  'settings.open': '打开设置',
  'workspace.files': '工作区文件',
  'terminal.new': '新建终端',
  'workspace.openLocal': '在本地打开',
  'session.toggleRead': '切换已读/未读',
  'sidebar.right.toggle': '展开／收起右侧栏',
  'pane.split': '分栏',
  'pane.fullscreen.toggle': '面板全屏／退出全屏',
  'page.close': '关闭',
  'page.refresh': '刷新当前页面',
  'browser.new': '浏览器',
};

/** Native command labels from upstream registrations — en. */
const COMMAND_EN: Record<string, string> = {
  'shortcuts.open': 'Open keyboard shortcuts',
  'session.new': 'New Session',
  'sidebar.left.toggle': 'Toggle left sidebar',
  'session.search': 'Search sessions',
  'workspace.add': 'Add workspace',
  'session.rename': 'Rename session',
  'session.fork': 'Fork session',
  'session.archive': 'Archive session',
  'settings.open': 'Open settings',
  'workspace.files': 'Workspace files',
  'terminal.new': 'New terminal',
  'workspace.openLocal': 'Open locally',
  'session.toggleRead': 'Toggle read/unread',
  'sidebar.right.toggle': 'Toggle right sidebar',
  'pane.split': 'Split',
  'pane.fullscreen.toggle': 'Toggle panel fullscreen',
  'page.close': 'Close',
  'page.refresh': 'Refresh current page',
  'browser.new': 'Browser',
};

/** Native command labels from upstream registrations — ja. */
const COMMAND_JA: Record<string, string> = {
  'shortcuts.open': 'キーボードショートカットを開く',
  'session.new': '新しいセッション',
  'sidebar.left.toggle': '左サイドバーを切り替え',
  'session.search': 'セッションを検索',
  'workspace.add': 'ワークスペースを追加',
  'session.rename': 'セッション名を変更',
  'session.fork': 'セッションをフォーク',
  'session.archive': 'セッションをアーカイブ',
  'settings.open': '設定を開く',
  'workspace.files': 'ワークスペースのファイル',
  'terminal.new': '新しいターミナル',
  'workspace.openLocal': 'ローカルで開く',
  'session.toggleRead': '既読・未読を切り替え',
  'sidebar.right.toggle': '右サイドバーを切り替え',
  'pane.split': '分割',
  'pane.fullscreen.toggle': 'パネルの全画面表示を切り替え',
  'page.close': '閉じる',
  'page.refresh': '現在のページを更新',
  'browser.new': 'ブラウザ',
};

/** Native command labels from upstream registrations — es. */
const COMMAND_ES: Record<string, string> = {
  'shortcuts.open': 'Abrir atajos de teclado',
  'session.new': 'Nueva sesión',
  'sidebar.left.toggle': 'Alternar barra lateral izquierda',
  'session.search': 'Buscar sesiones',
  'workspace.add': 'Agregar espacio de trabajo',
  'session.rename': 'Cambiar nombre de sesión',
  'session.fork': 'Crear una bifurcación de la sesión',
  'session.archive': 'Sesión de archivo',
  'settings.open': 'Abrir configuración',
  'workspace.files': 'Archivos de espacio de trabajo',
  'terminal.new': 'Nueva terminal',
  'workspace.openLocal': 'Abierto localmente',
  'session.toggleRead': 'Alternar leído/no leído',
  'sidebar.right.toggle': 'Alternar barra lateral derecha',
  'pane.split': 'dividir',
  'pane.fullscreen.toggle': 'Alternar panel de pantalla completa',
  'page.close': 'Cerrar',
  'page.refresh': 'Actualizar la página actual',
  'browser.new': 'Navegador',
};

/** Native command labels from upstream registrations — fr. */
const COMMAND_FR: Record<string, string> = {
  'shortcuts.open': 'Ouvrir les raccourcis clavier',
  'session.new': 'Nouvelle séance',
  'sidebar.left.toggle': 'Basculer la barre latérale gauche',
  'session.search': 'Rechercher des sessions',
  'workspace.add': 'Ajouter un espace de travail',
  'session.rename': 'Renommer la session',
  'session.fork': 'Créer une branche de la session',
  'session.archive': 'Séance d\'archivage',
  'settings.open': 'Ouvrir les paramètres',
  'workspace.files': 'Fichiers de l\'espace de travail',
  'terminal.new': 'Nouvelle borne',
  'workspace.openLocal': 'Ouvrir localement',
  'session.toggleRead': 'Basculer lu/non lu',
  'sidebar.right.toggle': 'Basculer la barre latérale droite',
  'pane.split': 'Diviser',
  'pane.fullscreen.toggle': 'Basculer le panneau en plein écran',
  'page.close': 'Fermer',
  'page.refresh': 'Actualiser la page actuelle',
  'browser.new': 'Navigateur',
};

/** Native command labels from upstream registrations — de. */
const COMMAND_DE: Record<string, string> = {
  'shortcuts.open': 'Öffnen Sie Tastaturkürzel',
  'session.new': 'Neue Sitzung',
  'sidebar.left.toggle': 'Linke Seitenleiste umschalten',
  'session.search': 'Sitzungen suchen',
  'workspace.add': 'Arbeitsbereich hinzufügen',
  'session.rename': 'Sitzung umbenennen',
  'session.fork': 'Sitzung abzweigen',
  'session.archive': 'Archivsitzung',
  'settings.open': 'Einstellungen öffnen',
  'workspace.files': 'Arbeitsbereichsdateien',
  'terminal.new': 'Neues Terminal',
  'workspace.openLocal': 'Vor Ort geöffnet',
  'session.toggleRead': 'Gelesen/ungelesen umschalten',
  'sidebar.right.toggle': 'Rechte Seitenleiste umschalten',
  'pane.split': 'Geteilt',
  'pane.fullscreen.toggle': 'Panel-Vollbild umschalten',
  'page.close': 'Schließen',
  'page.refresh': 'Aktuelle Seite aktualisieren',
  'browser.new': 'Browser',
};

/** Native command labels from upstream registrations — ru. */
const COMMAND_RU: Record<string, string> = {
  'shortcuts.open': 'Открытие сочетаний клавиш',
  'session.new': 'Новая сессия',
  'sidebar.left.toggle': 'Переключить левую боковую панель',
  'session.search': 'Поиск сеансов',
  'workspace.add': 'Добавить рабочую область',
  'session.rename': 'Переименовать сеанс',
  'session.fork': 'Создать ответвление сеанса',
  'session.archive': 'Архив сеанса',
  'settings.open': 'Открыть настройки',
  'workspace.files': 'Файлы рабочей области',
  'terminal.new': 'Новый терминал',
  'workspace.openLocal': 'Открыть локально',
  'session.toggleRead': 'Переключить прочитано/не прочитано',
  'sidebar.right.toggle': 'Переключить правую боковую панель',
  'pane.split': 'Сплит',
  'pane.fullscreen.toggle': 'Переключить панель в полноэкранный режим',
  'page.close': 'Закрыть',
  'page.refresh': 'Обновить текущую страницу',
  'browser.new': 'Браузер',
};

/** Native command labels from upstream registrations — pt. */
const COMMAND_PT: Record<string, string> = {
  'shortcuts.open': 'Abra atalhos de teclado',
  'session.new': 'Nova sessão',
  'sidebar.left.toggle': 'Alternar barra lateral esquerda',
  'session.search': 'Buscar sessões',
  'workspace.add': 'Adicionar espaço de trabalho',
  'session.rename': 'Renomear sessão',
  'session.fork': 'Bifurcar sessão',
  'session.archive': 'Sessão de arquivamento',
  'settings.open': 'Abrir configurações',
  'workspace.files': 'Arquivos do espaço de trabalho',
  'terminal.new': 'Novo terminal',
  'workspace.openLocal': 'Abrir localmente',
  'session.toggleRead': 'Alternar lido/não lido',
  'sidebar.right.toggle': 'Alternar barra lateral direita',
  'pane.split': 'Dividir',
  'pane.fullscreen.toggle': 'Alternar painel para tela cheia',
  'page.close': 'Fechar',
  'page.refresh': 'Atualizar página atual',
  'browser.new': 'Navegador',
};

/**
 * Copy for one shortcut-reference key, with its single placeholder filled in.
 * @param locale requested locale tag (zh, en, ja, es, fr, de, ru, pt; region ignored)
 * @param key shortcut-reference key, fixed command id, or approval verb id
 * @param argument value for {command}, {count}, or {commands}
 * @returns localized copy; the key itself when no entry exists
 */
export function desktopShortcutText(locale: string, key: string, argument: string = ''): string {
  const table: Record<string, string> = shortcutTextTable(locale);
  const value: string | undefined = table[key];
  if (value === undefined) { return key; }
  return value.split('{command}').join(argument).split('{count}').join(argument)
    .split('{commands}').join(argument);
}

/**
 * Label for a native shortcut command id.
 * @param locale requested locale tag
 * @param id upstream command id (for example session.new)
 * @param fallback label to keep when the id has no upstream copy
 * @returns localized command label, or fallback for an unmapped id
 */
export function desktopShortcutDisplayLabel(locale: string, id: string, fallback: string): string {
  const table: Record<string, string> = shortcutCommandTable(locale);
  const value: string | undefined = table[id];
  return value === undefined ? fallback : value;
}
// These names come from the matching WebUI command registrations.
const SHORTCUT_ALIASES: Record<string, string[]> = {
  'shortcuts.open': ['shortcuts', 'keyboard shortcuts'],
  'session.new': ['new session', 'new chat'],
  'sidebar.left.toggle': ['sidebar', 'toggle left sidebar'],
  'session.search': ['search sessions'],
  'workspace.add': ['add workspace', 'open folder'],
  'workspace.openLocal': ['open workspace locally', 'open in app'],
  'session.rename': ['rename session'],
  'session.fork': ['fork session'],
  'session.archive': ['archive session'],
  'settings.open': ['settings', 'preferences'],
  'sidebar.right.toggle': ['right sidebar', 'toggle right panel'],
  'workspace.files': ['workspace files', 'files'],
  'browser.new': ['browser', 'new browser tab'],
  'terminal.new': ['new terminal', 'shell'],
  'pane.split': ['split', 'panel'],
  'pane.fullscreen.toggle': ['fullscreen', 'panel'],
  'page.refresh': ['refresh', 'page'],
  'page.close': ['close', 'page'],
  'session.toggleRead': ['mark as read', 'mark as unread', 'toggle unread']
};

export function desktopShortcutReferenceAliases(id: string, fallback: string): string[] {
  return SHORTCUT_ALIASES[id]?.slice() ?? [fallback];
}
