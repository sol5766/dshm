/**
 * 会话输入框左下角加号菜单的内置命令图标映射。
 * 对照随包 WebUI：file→paperclip-outline、goal→goal-outline、
 * plan→plan-outline（沿用原版字形并按菜单色着色）、feedback→paper-plane-outline、compact→compact-outline、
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
      return $r('app.media.dsh_plan_mode_icon');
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

/** MenuView 的字符串图标键只接受 ReferenceIconKind（session/file/folder）；其他字符串上游同样不出图标。 */
export function desktopLauncherIconKey(iconKey: string): Resource | undefined {
  switch (iconKey) {
    case 'session':
      return $r('app.media.dsh_reference_session');
    case 'file':
      return $r('app.media.dsh_reference_file');
    case 'folder':
      return $r('app.media.dsh_reference_folder');
    default:
      return undefined;
  }
}
