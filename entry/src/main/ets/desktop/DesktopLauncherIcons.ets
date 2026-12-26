/**
 * 会话输入框左下角加号菜单的内置命令图标映射。
 * 对照随包 WebUI：file→paperclip-outline、goal→goal-outline、
 * plan→plan-outline（独立单色描线资产，按菜单浅/深色 colorFilter 着色，
 * 不复用计划状态图标）、feedback→paper-plane-outline、compact→compact-outline、
 * permission→permission full-access regular、model→data-outline、export→download-outline。
 * 参数为真实 ASCII 命令名（row.name，不带前导斜杠）；未知命令返回 undefined，
 * 由父层按上游规则不显示图标，不改变真实执行参数。
 */
export function desktopLauncherIcon(command: string): Resource | undefined {
  switch (command) {
    case 'file':
      return $r('app.media.dsh_launcher_paperclip');
    case 'goal':
      return $r('app.media.dsh_dock_goal');
    case 'plan':
      return $r('app.media.dsh_launcher_plan');
    case 'feedback':
      return $r('app.media.dsh_feedback_paper_plane_outline');
    case 'compact':
      return $r('app.media.dsh_launcher_compact');
    case 'permission':
      return $r('app.media.dsh_launcher_permission');
    case 'model':
      return $r('app.media.dsh_model_data_outline');
    case 'export':
      return $r('app.media.dsh_session_download');
    default:
      return undefined;
  }
}
