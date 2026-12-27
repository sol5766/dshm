import { composerMaterial } from 'platform';
import { DesktopTodoItem, DesktopTodoStatus, desktopTodoCounts } from './DesktopTodoModel';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopTodoDock {
  private readonly dockMaterial = composerMaterial();
  @Prop todos: DesktopTodoItem[] = [];
  @Prop @Watch('sessionChanged') sessionId: string = '';
  @Prop contentMaxWidth: number = 688;
  @Prop panelVisible: boolean = true;
  @State private expanded: boolean = false;

  private sessionChanged(): void { this.expanded = false; }

  private progressLabel(): string {
    const counts = desktopTodoCounts(this.todos);
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    const parts: string[] = [];
    if (counts.completed > 0) {
      parts.push(resources?.getStringSync($r('app.string.desktop_todo_progress_done').id, counts.completed) ??
        String(counts.completed));
    }
    if (counts.active > 0) {
      parts.push(resources?.getStringSync($r('app.string.desktop_todo_progress_active').id, counts.active) ??
        String(counts.active));
    }
    if (counts.pending > 0) {
      parts.push(resources?.getStringSync($r('app.string.desktop_todo_progress_pending').id, counts.pending) ??
        String(counts.pending));
    }
    return parts.join('\u2002·\u2002');
  }

  private statusLabel(status: DesktopTodoStatus): Resource {
    if (status === 'completed') { return $r('app.string.desktop_todo_status_done'); }
    if (status === 'in_progress') { return $r('app.string.desktop_todo_status_active'); }
    return $r('app.string.desktop_todo_status_pending');
  }

  @Builder
  private Header() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 10 }) {
        Stack({ alignContent: Alignment.Center }) {
          Image($r('app.media.dsh_todo_checklist')).width(14).height(14).supportSvg2(true)
            .colorFilter($r('app.color.desktop_surface_label_tertiary'))
            .accessibilityLevel('no')
        }.width(16).height(16)
        Text($r('app.string.desktop_todo_title'))
          .fontSize(Fs.COMPACT).lineHeight(24).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_surface_label_primary'))
        Text(this.progressLabel()).key('desktopTodoSummary').layoutWeight(1)
          .fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('app.color.desktop_surface_label_tertiary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Image(this.expanded ? $r('app.media.dsh_queue_chevron_down_outline') :
          $r('app.media.dsh_queue_chevron_up_outline')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_tertiary'))
          .accessibilityLevel('no')
      }.width('100%')
    }.key('desktopTodoToggle').width('100%').height(24).padding(0).focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilitySelected(this.expanded).onClick((): void => { this.expanded = !this.expanded; })
      .hoverEffect(HoverEffect.None).borderRadius(Radius.S)
  }

  @Builder
  private Status(item: DesktopTodoItem, index: number) {
    Stack({ alignContent: Alignment.Center }) {
      if (item.status === 'in_progress') {
        LoadingProgress().width(14).height(14).color($r('app.color.desktop_surface_label_tertiary'))
          .accessibilityLevel('no')
      } else {
        // StateDot.module.css:8-19：10 框内 6 可见核心；完成绿 #22C55E，待办 idle #D4D4D4/#545557。
        Circle({ width: 6, height: 6 }).fill(item.status === 'completed' ?
          $r('app.color.desktop_todo_done') : $r('app.color.desktop_todo_idle')).accessibilityLevel('no')
      }
    }.key('desktopTodoStatus-' + index).width(16).height(16)
      .accessibilityText(this.statusLabel(item.status)).accessibilityLevel('yes')
  }

  @Builder
  private Rows() {
    Scroll() {
      Column({ space: 8 }) {
        ForEach(this.todos, (item: DesktopTodoItem, index: number): void => {
          Row({ space: 10 }) {
            this.Status(item, index)
            Text(item.content).layoutWeight(1).fontSize(Fs.COMPACT).lineHeight(20)
              .fontColor($r('app.color.desktop_surface_label_secondary'))
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          }.key('desktopTodoRow-' + index).width('100%').alignItems(VerticalAlign.Center)
        }, (item: DesktopTodoItem, index: number): string => index + ':' + item.status + ':' + item.content)
      }.width('100%')
    }.key('desktopTodoRows').width('100%').constraintSize({ maxHeight: 180 })
      .scrollBar(BarState.Auto).align(Alignment.TopStart)
  }

  build() {
    Column() {
      if (this.panelVisible && this.todos.length > 0) {
        Column({ space: 8 }) {
          this.Header()
          if (this.expanded) { this.Rows() }
        }.key('desktopTodoDock').width('100%').constraintSize({ maxWidth: this.contentMaxWidth })
          // WebUI 的 TodoPanel .root 是 border:0 + --dsw-radius-lg(16) + --dsw-elevation-panel
          // （TodoPanel.module.css）。原生此前用 12 圆角 + 0.5 发丝描边替代阴影。
          .padding({ top: 6, bottom: 6, left: 12, right: 12 }).borderRadius(Radius.L)
          // 仓库暂无阴影 token 资源，按现有面板浮层的统一做法取系统 elevation（ShadowStyle.OUTER_DEFAULT_MD），
          // 与 DesktopQuotaNotice / DesktopSessionFeedbackToast 的卡片阴影一致；写在 clip 之前（同 AboutPanel 的顺序）。
          .shadow(this.dockMaterial === undefined ? ShadowStyle.OUTER_DEFAULT_MD : undefined).clip(true)
          .backgroundColor(this.dockMaterial === undefined ?
            $r('app.color.desktop_surface_menu_fill') : Color.Transparent)
          .systemMaterial(this.dockMaterial)
      }
    }.width('100%').visibility(this.panelVisible && this.todos.length > 0 ? Visibility.Visible : Visibility.None)
  }
}