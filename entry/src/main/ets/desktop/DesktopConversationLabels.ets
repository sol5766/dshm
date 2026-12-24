/**
 * Native chat copy for the standard main and dock conversation. The locale id
 * comes from the same resolved session language as DesktopSessionMenu; the
 * bundled WebUI does not ship these strings as locatable source, so the
 * translations below are natural and sized for the existing controls.
 */
export interface DesktopConversationLabels {
  // Command / team status
  teamCollaboration: string;
  running: string;
  failed: string;
  failedPrefix: string;
  completed: string;
  done: string;
  failedShort: string;
  // Plan card
  planDocument: string;
  open: string;
  // Team disable dialog
  confirmDisableTeam: string;
  disableTeamEffect: string;
  disableTeamCost: string;
  close: string;
  cancel: string;
  confirmClose: string;
  // Transcript
  inheritedHistory: string;
  // Composer
  accessMode: string;
  // 访问模式的名字（Host 只回 value，名字按 permission-presets 的官方译名在此给出）
  permissionReadOnly: string;
  permissionWorkspaceWrite: string;
  permissionFullAccess: string;
  parentSession: string;
  backToParent: string;
  removeAttachment: string;
  preparing: string;
  cancelSend: string;
  // Main header / dock toolbar
  mainArea: string;
  openInMainArea: string;
  workspaceFiles: string;
  terminal: string;
  collapseRightDock: string;
  expandRightDock: string;
  // Transcript footer
  continueReview: string;
  waitingForInput: string;
  // Read-only subagent session
  oneShotSubagent: string;
  readOnlySubagent: string;
  oneShotSubagentHint: string;
  readOnlySubagentHint: string;
}

const LABELS: Record<string, DesktopConversationLabels> = {
  'zh': {
    teamCollaboration: '智能体团队协作',
    running: '执行中',
    failed: '执行失败',
    failedPrefix: '执行失败：',
    completed: '已完成',
    done: '完成',
    failedShort: '失败',
    planDocument: '计划文档',
    open: '打开',
    confirmDisableTeam: '确认关闭智能体团队协作？',
    disableTeamEffect: '对话过程中关闭智能体团队协作，将停止共享任务工具和团队协调指令。',
    disableTeamCost: '关闭后可能影响缓存复用、增加后续 token 用量与开销，并影响当前任务的协作效果。',
    close: '关闭',
    cancel: '取消',
    confirmClose: '确认关闭',
    inheritedHistory: '以上为继承的历史消息',
    accessMode: '访问模式',
    permissionReadOnly: '仅可查看',
    permissionWorkspaceWrite: '工作区内修改',
    permissionFullAccess: '完全权限',
    parentSession: '父会话',
    backToParent: '返回父会话 {value}',
    removeAttachment: '移除附件 {value}',
    preparing: '正在准备 {value}',
    cancelSend: '取消发送',
    mainArea: '主区域',
    openInMainArea: '在主区域打开',
    workspaceFiles: '工作区文件',
    terminal: '终端',
    collapseRightDock: '收起右侧栏',
    expandRightDock: '展开右侧栏',
    continueReview: '继续审阅计划',
    waitingForInput: '正在读取待处理请求…',
    oneShotSubagent: '一次性子智能体会话',
    readOnlySubagent: '子智能体会话为只读',
    oneShotSubagentHint: '可以阅读此会话的记录。一次性子智能体无法继续对话。',
    readOnlySubagentHint: '读取子会话记录后可确定是否能继续对话。'
  },
  'en': {
    teamCollaboration: 'Agent team',
    running: 'Running',
    failed: 'Failed',
    failedPrefix: 'Failed: ',
    completed: 'Completed',
    done: 'Done',
    failedShort: 'Failed',
    planDocument: 'Plan document',
    open: 'Open',
    confirmDisableTeam: 'Turn off agent team?',
    disableTeamEffect: 'Turning this off during a chat stops the shared task tools and team coordination commands.',
    disableTeamCost: 'It may reduce cache reuse, raise token usage and cost, and affect collaboration on this task.',
    close: 'Close',
    cancel: 'Cancel',
    confirmClose: 'Confirm close',
    inheritedHistory: 'Messages above are inherited history',
    accessMode: 'Access mode',
    permissionReadOnly: 'Read Only',
    permissionWorkspaceWrite: 'Workspace Write',
    permissionFullAccess: 'Full access',
    parentSession: 'Parent session',
    backToParent: 'Back to parent session {value}',
    removeAttachment: 'Remove attachment {value}',
    preparing: 'Preparing {value}',
    cancelSend: 'Cancel send',
    mainArea: 'Main',
    openInMainArea: 'Open in main area',
    workspaceFiles: 'Workspace files',
    terminal: 'Terminal',
    collapseRightDock: 'Hide right panel',
    expandRightDock: 'Show right panel',
    continueReview: 'Resume plan review',
    waitingForInput: 'Reading pending requests…',
    oneShotSubagent: 'One-shot subagent session',
    readOnlySubagent: 'This subagent session is read-only',
    oneShotSubagentHint: 'You can read this session\'s transcript. A one-shot subagent cannot continue the chat.',
    readOnlySubagentHint: 'Read the subagent transcript to see whether the chat can continue.'
  },
  'ja': {
    teamCollaboration: 'エージェントチーム',
    running: '実行中',
    failed: '失敗',
    failedPrefix: '失敗：',
    completed: '完了',
    done: '完了',
    failedShort: '失敗',
    planDocument: 'プラン文書',
    open: '開く',
    confirmDisableTeam: 'エージェントチームを無効にしますか？',
    disableTeamEffect: '会話中に無効にすると、共有タスクツールとチーム調整コマンドが停止します。',
    disableTeamCost: '無効にするとキャッシュの再利用が減り、トークン使用量とコストが増え、このタスクの連携にも影響します。',
    close: '閉じる',
    cancel: 'キャンセル',
    confirmClose: '無効にする',
    inheritedHistory: '上は継承された履歴メッセージです',
    accessMode: 'アクセスモード',
    permissionReadOnly: '読み取り専用',
    permissionWorkspaceWrite: 'ワークスペース書き込み',
    permissionFullAccess: 'フルアクセス',
    parentSession: '親セッション',
    backToParent: '親セッション {value} に戻る',
    removeAttachment: '添付ファイル {value} を削除',
    preparing: '{value} を準備中',
    cancelSend: '送信をキャンセル',
    mainArea: 'メイン領域',
    openInMainArea: 'メイン領域で開く',
    workspaceFiles: 'ワークスペースのファイル',
    terminal: 'ターミナル',
    collapseRightDock: '右パネルを閉じる',
    expandRightDock: '右パネルを開く',
    continueReview: 'プランのレビューを再開',
    waitingForInput: '保留中のリクエストを読み取り中…',
    oneShotSubagent: '単発サブエージェントセッション',
    readOnlySubagent: 'このサブエージェントセッションは読み取り専用です',
    oneShotSubagentHint: 'このセッションの記録は閲覧できます。単発サブエージェントは会話を再開できません。',
    readOnlySubagentHint: 'サブセッションの記録を読むと、会話を再開できるかどうか確認できます。'
  },
  'es': {
    teamCollaboration: 'Equipo de agentes',
    running: 'En curso',
    failed: 'Falló',
    failedPrefix: 'Falló: ',
    completed: 'Completado',
    done: 'Listo',
    failedShort: 'Falló',
    planDocument: 'Documento del plan',
    open: 'Abrir',
    confirmDisableTeam: '¿Desactivar el equipo de agentes?',
    disableTeamEffect: 'Al desactivarlo durante una conversación, se detienen las herramientas de tareas compartidas y los comandos de coordinación.',
    disableTeamCost: 'Puede reducir la reutilización de la caché, aumentar el uso y coste de tokens y afectar la colaboración en esta tarea.',
    close: 'Cerrar',
    cancel: 'Cancelar',
    confirmClose: 'Confirmar',
    inheritedHistory: 'Los mensajes anteriores son historial heredado',
    accessMode: 'Modo de acceso',
    permissionReadOnly: 'Sólo lectura',
    permissionWorkspaceWrite: 'Escritura en el espacio de trabajo',
    permissionFullAccess: 'Acceso completo',
    parentSession: 'Sesión principal',
    backToParent: 'Volver a la sesión principal {value}',
    removeAttachment: 'Quitar adjunto {value}',
    preparing: 'Preparando {value}',
    cancelSend: 'Cancelar envío',
    mainArea: 'Área principal',
    openInMainArea: 'Abrir en el área principal',
    workspaceFiles: 'Archivos del espacio de trabajo',
    terminal: 'Terminal',
    collapseRightDock: 'Ocultar panel derecho',
    expandRightDock: 'Mostrar panel derecho',
    continueReview: 'Reanudar revisión del plan',
    waitingForInput: 'Leyendo solicitudes pendientes…',
    oneShotSubagent: 'Sesión de subagente de un solo uso',
    readOnlySubagent: 'Esta sesión de subagente es de solo lectura',
    oneShotSubagentHint: 'Puedes leer el historial de esta sesión. Un subagente de un solo uso no puede continuar la conversación.',
    readOnlySubagentHint: 'Lee el historial de la subsección para ver si se puede continuar la conversación.'
  },
  'fr': {
    teamCollaboration: 'Équipe d\'agents',
    running: 'En cours',
    failed: 'Échec',
    failedPrefix: 'Échec : ',
    completed: 'Terminé',
    done: 'Terminé',
    failedShort: 'Échec',
    planDocument: 'Document du plan',
    open: 'Ouvrir',
    confirmDisableTeam: 'Désactiver l\'équipe d\'agents ?',
    disableTeamEffect: 'Le désactiver pendant une conversation arrête les outils de tâches partagées et les commandes de coordination.',
    disableTeamCost: 'Cela peut réduire la réutilisation du cache, augmenter l\'utilisation et le coût des jetons et nuire à la collaboration sur cette tâche.',
    close: 'Fermer',
    cancel: 'Annuler',
    confirmClose: 'Confirmer',
    inheritedHistory: 'Les messages ci-dessus sont un historique hérité',
    accessMode: 'Mode d\'accès',
    permissionReadOnly: 'Lecture seule',
    permissionWorkspaceWrite: 'Écriture dans l\'espace de travail',
    permissionFullAccess: 'Accès complet',
    parentSession: 'Session parente',
    backToParent: 'Retour à la session parente {value}',
    removeAttachment: 'Supprimer la pièce jointe {value}',
    preparing: 'Préparation de {value}',
    cancelSend: 'Annuler l\'envoi',
    mainArea: 'Zone principale',
    openInMainArea: 'Ouvrir dans la zone principale',
    workspaceFiles: 'Fichiers de l\'espace de travail',
    terminal: 'Terminal',
    collapseRightDock: 'Masquer le panneau droit',
    expandRightDock: 'Afficher le panneau droit',
    continueReview: 'Reprendre la revue du plan',
    waitingForInput: 'Lecture des demandes en attente…',
    oneShotSubagent: 'Session sous-agent unique',
    readOnlySubagent: 'Cette session sous-agent est en lecture seule',
    oneShotSubagentHint: 'Vous pouvez lire l\'historique de cette session. Un sous-agent unique ne peut pas poursuivre la conversation.',
    readOnlySubagentHint: 'Lisez l\'historique de la sous-session pour savoir si la conversation peut continuer.'
  },
  'de': {
    teamCollaboration: 'Agenten-Team',
    running: 'Läuft',
    failed: 'Fehlgeschlagen',
    failedPrefix: 'Fehlgeschlagen: ',
    completed: 'Abgeschlossen',
    done: 'Fertig',
    failedShort: 'Fehler',
    planDocument: 'Plandokument',
    open: 'Öffnen',
    confirmDisableTeam: 'Agenten-Team deaktivieren?',
    disableTeamEffect: 'Wenn Sie dies während eines Gesprächs deaktivieren, werden freigegebene Aufgabentools und Team-Koordinierungsbefehle gestoppt.',
    disableTeamCost: 'Dies kann die Cache-Wiederverwendung verringern, den Token-Verbrauch und die Kosten erhöhen und die Zusammenarbeit bei dieser Aufgabe beeinträchtigen.',
    close: 'Schließen',
    cancel: 'Abbrechen',
    confirmClose: 'Bestätigen',
    inheritedHistory: 'Obige Nachrichten sind übernommener Verlauf',
    accessMode: 'Zugriffsmodus',
    permissionReadOnly: 'Nur lesen',
    permissionWorkspaceWrite: 'Arbeitsbereich schreiben',
    permissionFullAccess: 'Voller Zugriff',
    parentSession: 'Übergeordnete Sitzung',
    backToParent: 'Zur übergeordneten Sitzung {value}',
    removeAttachment: 'Anhang {value} entfernen',
    preparing: 'Bereite {value} vor',
    cancelSend: 'Senden abbrechen',
    mainArea: 'Hauptbereich',
    openInMainArea: 'Im Hauptbereich öffnen',
    workspaceFiles: 'Arbeitsbereichsdateien',
    terminal: 'Terminal',
    collapseRightDock: 'Rechtes Panel ausblenden',
    expandRightDock: 'Rechtes Panel einblenden',
    continueReview: 'Planprüfung fortsetzen',
    waitingForInput: 'Ausstehende Anfragen werden gelesen…',
    oneShotSubagent: 'Einmal-Subagenten-Sitzung',
    readOnlySubagent: 'Diese Subagenten-Sitzung ist schreibgeschützt',
    oneShotSubagentHint: 'Sie können den Verlauf dieser Sitzung lesen. Ein Einmal-Subagent kann das Gespräch nicht fortsetzen.',
    readOnlySubagentHint: 'Lesen Sie den Verlauf der Untersitzung, um zu sehen, ob das Gespräch fortgesetzt werden kann.'
  },
  'ru': {
    teamCollaboration: 'Команда агентов',
    running: 'Выполняется',
    failed: 'Ошибка',
    failedPrefix: 'Ошибка: ',
    completed: 'Завершено',
    done: 'Готово',
    failedShort: 'Ошибка',
    planDocument: 'Документ плана',
    open: 'Открыть',
    confirmDisableTeam: 'Отключить команду агентов?',
    disableTeamEffect: 'При отключении во время чата общие инструменты задач и команды координации будут остановлены.',
    disableTeamCost: 'Это может снизить повторное использование кэша, увеличить расход и стоимость токенов и ухудшить совместную работу по задаче.',
    close: 'Закрыть',
    cancel: 'Отмена',
    confirmClose: 'Подтвердить',
    inheritedHistory: 'Выше — сообщения из унаследованной истории',
    accessMode: 'Режим доступа',
    permissionReadOnly: 'Только чтение',
    permissionWorkspaceWrite: 'Запись в рабочей области',
    permissionFullAccess: 'Полный доступ',
    parentSession: 'Родительский сеанс',
    backToParent: 'К родительскому сеансу {value}',
    removeAttachment: 'Удалить вложение {value}',
    preparing: 'Подготовка: {value}',
    cancelSend: 'Отменить отправку',
    mainArea: 'Основная область',
    openInMainArea: 'Открыть в основной области',
    workspaceFiles: 'Файлы рабочей области',
    terminal: 'Терминал',
    collapseRightDock: 'Скрыть правую панель',
    expandRightDock: 'Показать правую панель',
    continueReview: 'Продолжить проверку плана',
    waitingForInput: 'Чтение ожидающих запросов…',
    oneShotSubagent: 'Сеанс одноразового субагента',
    readOnlySubagent: 'Этот сеанс субагента доступен только для чтения',
    oneShotSubagentHint: 'Вы можете прочитать историю этого сеанса. Одноразовый субагент не может продолжить чат.',
    readOnlySubagentHint: 'Прочитайте историю дочернего сеанса, чтобы узнать, можно ли продолжить чат.'
  },
  'pt': {
    teamCollaboration: 'Equipe de agentes',
    running: 'Em execução',
    failed: 'Falhou',
    failedPrefix: 'Falhou: ',
    completed: 'Concluído',
    done: 'Concluído',
    failedShort: 'Falhou',
    planDocument: 'Documento do plano',
    open: 'Abrir',
    confirmDisableTeam: 'Desativar a equipe de agentes?',
    disableTeamEffect: 'Desativar durante a conversação interrompe as ferramentas de tarefas compartilhadas e os comandos de coordenação da equipe.',
    disableTeamCost: 'Isso pode reduzir o reaproveitamento de cache, aumentar o uso e o custo de tokens e afetar a colaboração nesta tarefa.',
    close: 'Fechar',
    cancel: 'Cancelar',
    confirmClose: 'Confirmar',
    inheritedHistory: 'As mensagens acima são histórico herdado',
    accessMode: 'Modo de acesso',
    permissionReadOnly: 'Somente leitura',
    permissionWorkspaceWrite: 'Gravação no espaço de trabalho',
    permissionFullAccess: 'Acesso total',
    parentSession: 'Sessão pai',
    backToParent: 'Voltar à sessão pai {value}',
    removeAttachment: 'Remover anexo {value}',
    preparing: 'Preparando {value}',
    cancelSend: 'Cancelar envio',
    mainArea: 'Área principal',
    openInMainArea: 'Abrir na área principal',
    workspaceFiles: 'Arquivos do espaço de trabalho',
    terminal: 'Terminal',
    collapseRightDock: 'Ocultar painel direito',
    expandRightDock: 'Mostrar painel direito',
    continueReview: 'Retomar revisão do plano',
    waitingForInput: 'Lendo solicitações pendentes…',
    oneShotSubagent: 'Sessão de subagente única',
    readOnlySubagent: 'Esta sessão de subagente é somente leitura',
    oneShotSubagentHint: 'Você pode ler o histórico desta sessão. Um subagente único não pode continuar a conversa.',
    readOnlySubagentHint: 'Leia o histórico da subsessão para ver se a conversa pode continuar.'
  }
};

export function desktopConversationLabels(locale: string): DesktopConversationLabels {
  return LABELS[locale] ?? LABELS['en'];
}

/**
 * 访问模式的名字。Host 的权限目录只给 value（`read-only` / `workspace-write` / `danger-full-access`），
 * 随包 WebUI 用 permission-presets 的 `preset.*` 译名渲染；原生原先直接把 value 当标题显示，
 * 于是页头/菜单里出现 `danger-full-access` 这种原始 id。未知值仍回落到 Host 给的标题。
 */
export function desktopPermissionLabel(labels: DesktopConversationLabels, value: string): string {
  if (value === 'read-only') { return labels.permissionReadOnly; }
  if (value === 'workspace-write') { return labels.permissionWorkspaceWrite; }
  if (value === 'danger-full-access') { return labels.permissionFullAccess; }
  return '';
}

/**
 * 非内置预设的显示名，与随包 WebUI 的 `displayPresetName` 同规则：
 * 纯小写 kebab-case（如 `custom`、`accept-edits`）转成词首大写（`Custom`、`Accept Edits`），
 * 其余原样返回。Host 目前会给一个不在目录里的 `custom` 当前值，WebUI 在输入卡上就显示 `Custom`。
 */
export function desktopPermissionPresetName(name: string): string {
  if (name.length === 0) { return ''; }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) { return name; }
  return name.split('-').map((word: string): string => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

/** Substitutes the single value token so no raw placeholder ever reaches the UI. */
export function desktopConversationTemplate(template: string, value: string): string {
  return template.split('{value}').join(value);
}
