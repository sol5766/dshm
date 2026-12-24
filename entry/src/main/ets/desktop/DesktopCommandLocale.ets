/**
 * 输入卡菜单里六个内置 Host 命令的标题/描述，逐条取自随包 WebUI
 * dsh-client-ui-commands/src/client/locales.ts，与 presentation.ts 的 builtinRowFace
 * 覆盖同一组命令。语言 id 来自 DesktopSessionMenu 解析出的会话语言。
 * file/model 是原生自有条目，自定义命令仍用 Host 文案，因此这里不收录。
 */
export interface DesktopCommandFace {
  label: string;
  description: string;
}

interface DesktopCommandMenuCopy {
  goal: DesktopCommandFace;
  plan: DesktopCommandFace;
  feedback: DesktopCommandFace;
  compact: DesktopCommandFace;
  permission: DesktopCommandFace;
  export: DesktopCommandFace;
}

const COMMAND_MENU_COPY: Record<string, DesktopCommandMenuCopy> = {
  'zh': {
    goal: { label: '目标', description: '设置或查看长期任务目标' },
    plan: { label: '计划', description: '进入或退出计划模式' },
    feedback: { label: '反馈', description: '发送关于当前会话的反馈' },
    compact: { label: '压缩', description: '压缩以上对话内容' },
    permission: { label: '权限', description: '切换权限预设（沙箱模式与审批策略）' },
    export: { label: '下载日志', description: '将当前会话内容导出为 ZIP' }
  },
  'en': {
    goal: { label: 'Goal', description: 'Set or view the goal for a long-running task' },
    plan: { label: 'Plan', description: 'Enter or leave plan mode' },
    feedback: { label: 'Feedback', description: 'Record feedback about this session' },
    compact: { label: 'Compact', description: 'Compact older conversation history' },
    permission: { label: 'Permission', description: 'Switch the permission preset (sandbox mode + approval policy)' },
    export: { label: 'Export', description: 'Download this Session log as a ZIP archive' }
  },
  'ja': {
    goal: { label: '目標', description: '長時間実行するタスクの目標を設定または表示' },
    plan: { label: '計画', description: '計画モードに入るまたは終了する' },
    feedback: { label: 'フィードバック', description: 'このセッションに関するフィードバックを記録' },
    compact: { label: '圧縮', description: '古い会話履歴を圧縮' },
    permission: { label: '権限', description: '権限プリセットを切り替える (サンドボックスモード + 承認ポリシー)' },
    export: { label: 'エクスポート', description: 'このセッションログを ZIP アーカイブとしてダウンロード' }
  },
  'es': {
    goal: { label: 'Objetivo', description: 'Establecer o ver el objetivo de una tarea de larga duración' },
    plan: { label: 'Planificar', description: 'Entrar o salir del modo plan' },
    feedback: { label: 'Comentarios', description: 'Registrar comentarios sobre esta sesión' },
    compact: { label: 'Compacto', description: 'Historial de conversaciones antiguo compacto' },
    permission: { label: 'Permiso', description: 'Cambiar el ajuste preestablecido de permisos (modo sandbox + política de aprobación)' },
    export: { label: 'Exportar', description: 'Descargue este registro de sesión como un archivo ZIP' }
  },
  'fr': {
    goal: { label: 'Objectif', description: "Définir ou afficher l'objectif d'une tâche de longue durée" },
    plan: { label: 'Planifier', description: 'Entrer ou quitter le mode Plan' },
    feedback: { label: 'Commentaires', description: 'Enregistrer les commentaires sur cette session' },
    compact: { label: 'Compacte', description: 'Compacter l’historique des conversations anciennes' },
    permission: { label: 'Autorisation', description: "Changer le préréglage d'autorisation (mode sandbox + politique d'approbation)" },
    export: { label: 'Exporter', description: "Téléchargez ce journal de session sous forme d'archive ZIP" }
  },
  'de': {
    goal: { label: 'Ziel', description: 'Legen Sie das Ziel für eine Aufgabe mit langer Laufzeit fest oder zeigen Sie es an' },
    plan: { label: 'Planen', description: 'Aktivieren oder verlassen Sie den Planmodus' },
    feedback: { label: 'Rückmeldung', description: 'Zeichnen Sie Feedback zu dieser Sitzung auf' },
    compact: { label: 'Kompakt', description: 'Kompakter älterer Gesprächsverlauf' },
    permission: { label: 'Erlaubnis', description: 'Ändern Sie die Berechtigungsvoreinstellung (Sandbox-Modus + Genehmigungsrichtlinie).' },
    export: { label: 'Exportieren', description: 'Laden Sie dieses Sitzungsprotokoll als ZIP-Archiv herunter' }
  },
  'ru': {
    goal: { label: 'Цель', description: 'Установите или просмотрите цель для долгосрочной задачи' },
    plan: { label: 'План', description: 'Войти в режим плана или выйти из него' },
    feedback: { label: 'Обратная связь', description: 'Запишите отзыв об этом сеансе' },
    compact: { label: 'Компактный', description: 'Сжать старую историю разговоров' },
    permission: { label: 'Разрешение', description: 'Переключение настроек разрешений (режим песочницы + политика утверждения)' },
    export: { label: 'Экспорт', description: 'Загрузите этот журнал сеанса в виде ZIP-архива.' }
  },
  'pt': {
    goal: { label: 'Objetivo', description: 'Defina ou visualize a meta para uma tarefa de longa duração' },
    plan: { label: 'Plano', description: 'Entrar ou sair do modo de plano' },
    feedback: { label: 'Comentários', description: 'Registre feedback sobre esta sessão' },
    compact: { label: 'Compacto', description: 'Histórico compacto de conversas antigas' },
    permission: { label: 'Permissão', description: 'Alterar a predefinição de permissão (modo sandbox + política de aprovação)' },
    export: { label: 'Exportar', description: 'Baixe este log de sessão como um arquivo ZIP' }
  }
};

function commandFace(copy: DesktopCommandMenuCopy, kind: string): DesktopCommandFace | undefined {
  switch (kind) {
    case 'goal': return copy.goal;
    case 'plan': return copy.plan;
    case 'feedback': return copy.feedback;
    case 'compact': return copy.compact;
    case 'permission': return copy.permission;
    case 'export': return copy.export;
    default: return undefined;
  }
}

/** 六个内置命令的菜单文案；其他 kind（file/model/自定义）返回 undefined 交回原逻辑。 */
export function desktopCommandFace(locale: string, kind: string): DesktopCommandFace | undefined {
  const copy = COMMAND_MENU_COPY[locale] ?? COMMAND_MENU_COPY['en'];
  return commandFace(copy, kind);
}
