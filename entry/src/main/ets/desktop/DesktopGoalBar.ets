// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import { KeyCode } from '@kit.InputKit';
import { composerMaterial } from 'platform';
import { DesktopGoal, DesktopGoalAction, DesktopGoalRef } from './DesktopGoal';
import { DESKTOP_TYPE_BODY_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopGoalBar {
  private readonly dockMaterial = composerMaterial();
  @Prop contentMaxWidth: number = 688;
  @Prop @Watch('goalChanged') goal: DesktopGoal = {
    id: '', revision: 0, objective: '', phase: '', blocker: '', activation: ''
  };
  @Prop busy: boolean = false;
  onAction: (action: DesktopGoalAction, ref: DesktopGoalRef, objective: string) => Promise<string> =
    (_action: DesktopGoalAction, _ref: DesktopGoalRef, _objective: string): Promise<string> => Promise.resolve('');
  @State private editing: boolean = false;
  @State private composing: boolean = false;
  @State private draft: string = '';
  @State private notice: string = '';
  @State private hoveredButton: string = '';
  private editingRef?: DesktopGoalRef;
  private seenId: string = '';
  private inFlight: boolean = false;
  private preeditEnterKey: number = 0;

  aboutToAppear(): void {
    this.seenId = this.goal.id;
  }

  private goalChanged(): void {
    if (this.goal.id !== this.seenId) {
      this.seenId = this.goal.id;
      this.cancel();
    }
  }

  private cancel(): void {
    this.editing = false;
    this.composing = false;
    this.preeditEnterKey = 0;
    this.editingRef = undefined;
    this.notice = '';
  }

  private edit(): void {
    this.editingRef = { id: this.goal.id, revision: this.goal.revision };
    this.draft = this.goal.objective;
    this.notice = '';
    this.editing = true;
  }

  private goalDraftChanged(value: string, preview?: PreviewText): void {
    if (!this.editing) { return; }
    this.composing = (preview?.value.length ?? 0) > 0;
    if (!this.composing) { this.draft = value; }
  }

  private editKey(event: KeyEvent): boolean {
    if (event.type === KeyType.Up && event.keyCode === this.preeditEnterKey) { this.preeditEnterKey = 0; }
    if (event.type !== KeyType.Down || !this.editing || this.busy || this.inFlight) { return false; }
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE) { this.cancel(); return true; }
    if (event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_NUMPAD_ENTER) { return false; }
    if (this.composing) { this.preeditEnterKey = event.keyCode; }
    if (this.preeditEnterKey === event.keyCode || event.getModifierKeyState?.(['Shift']) === true) { return false; }
    this.run(DesktopGoalAction.EDIT);
    return true;
  }

  /** accessibilityText takes string or Resource, not the ResourceStr union a ternary produces. */
  private continuationLabel(): Resource {
    return this.canResume() ? $r('app.string.desktop_goal_resume') : $r('app.string.desktop_goal_pause');
  }

  private canResume(): boolean {
    return this.goal.phase !== 'active' || this.goal.activation === 'disarmed';
  }

  private phaseLabel(): ResourceStr {
    if (this.goal.phase === 'paused') { return $r('app.string.desktop_goal_state_paused'); }
    if (this.goal.phase === 'blocked') { return $r('app.string.desktop_goal_state_blocked'); }
    return this.goal.activation === 'disarmed' ? $r('app.string.desktop_goal_state_waiting') :
      $r('app.string.desktop_goal_state_active');
  }

  private async run(action: DesktopGoalAction): Promise<void> {
    const edit = action === DesktopGoalAction.EDIT;
    if (this.busy || this.inFlight || (edit && (!this.editing || this.composing || !this.draft.trim()))) { return; }
    const ref: DesktopGoalRef = edit && this.editingRef !== undefined ? this.editingRef :
      { id: this.goal.id, revision: this.goal.revision };
    this.inFlight = true;
    this.notice = '';
    try {
      const error = await this.onAction(action, ref, edit ? this.draft : '');
      if (ref.id === this.goal.id) {
        if (!error && edit) { this.cancel(); }
        this.notice = error;
      }
    } finally {
      this.inFlight = false;
    }
  }

  /** GoalBar.module.css:56-62 `.goalGlyph`：label-tertiary；按钮内 hover 升到 label-secondary（:121-126）。 */
  @Builder
  private Glyph(resource: Resource) {
    Image(resource).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
      .colorFilter($r('app.color.desktop_surface_label_tertiary'))
  }

  @Builder
  private IconButton(resource: Resource, label: Resource, id: string, active: boolean, action: () => void) {
    Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(resource).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
        .colorFilter(this.hoveredButton === id && active && !this.busy ?
          $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_tertiary'))
    }
      .key(id).width(28).height(28).padding(0).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(active && !this.busy)
      // GoalBar.module.css:107-127 `.iconBtn`：hover 底 interactive-bg-hover、字色 label-secondary，disabled opacity 0.4。
      .opacity(active && !this.busy ? 1 : 0.4)
      .backgroundColor(this.hoveredButton === id && active && !this.busy ?
        $r('app.color.desktop_surface_hover') : Color.Transparent)
      .accessibilityText(label).onClick(action)
      .onHover((hovered: boolean): void => {
        if (hovered && active && !this.busy) { this.hoveredButton = id; }
        else if (this.hoveredButton === id) { this.hoveredButton = ''; }
      }).hoverEffect(HoverEffect.None)
  }

  build() {
    Column({ space: 3 }) {
      if (this.editing) {
        Row({ space: 10 }) {
          TextArea({ text: this.draft, placeholder: $r('app.string.desktop_goal_content') }).key('desktopGoalDraft')
            .accessibilityText($r('app.string.desktop_goal_content')).layoutWeight(1).fontSize(Fs.COMPACT).lineHeight(20)
            .constraintSize({ minHeight: 36, maxHeight: 116 }).padding({ left: 4, right: 4, top: 8, bottom: 4 })
            .backgroundColor(Color.Transparent).enabled(!this.busy).defaultFocus(true)
            .enterKeyType(EnterKeyType.NEW_LINE)
            .onChange((value: string, preview?: PreviewText): void => { this.goalDraftChanged(value, preview); })
            .onKeyPreIme((event: KeyEvent): boolean => this.editKey(event))
          Row({ space: 8 }) {
            this.IconButton($r('app.media.dsh_dock_check'), $r('app.string.desktop_goal_save'), 'desktopGoalSave',
              !this.composing && this.draft.trim().length > 0,
              (): void => { this.run(DesktopGoalAction.EDIT); })
            this.IconButton($r('app.media.dsh_dock_close'), $r('app.string.desktop_goal_cancel_edit'), 'desktopGoalCancel', true,
              (): void => { this.cancel(); })
          }.alignItems(VerticalAlign.Center)
        }.width('100%').alignItems(VerticalAlign.Bottom)
      } else {
        // GoalBar.module.css:56-73,100-105：bar gap 10；label 13/24/500 primary，objective 13/20 label-primary-dimmed，
        // 右侧 .actions 的图标钮之间 gap 8。
        Row({ space: 10 }) {
          Row({ space: 10 }) {
            this.Glyph($r('app.media.dsh_dock_goal'))
            Text(this.phaseLabel()).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BODY_LINE).fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_primary'))
            Text(this.goal.objective).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
              .fontColor($r('app.color.desktop_surface_label_primary_dimmed')).layoutWeight(1)
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).key('desktopGoalObjective')
          }.layoutWeight(1).alignItems(VerticalAlign.Center)
          Row({ space: 8 }) {
            this.IconButton($r('app.media.dsh_dock_edit'), $r('app.string.desktop_goal_edit'), 'desktopGoalEdit', true,
              (): void => { this.edit(); })
            this.IconButton($r('app.media.dsh_dock_trash'), $r('app.string.desktop_goal_clear'), 'desktopGoalClear', true,
              (): void => { this.run(DesktopGoalAction.CLEAR); })
            this.IconButton(this.canResume() ? $r('app.media.dsh_dock_play') : $r('app.media.dsh_dock_pause'),
              this.continuationLabel(), 'desktopGoalContinuation',
              this.canResume() || this.goal.activation === 'armed',
              (): void => { this.run(this.canResume() ? DesktopGoalAction.RESUME : DesktopGoalAction.PAUSE); })
          }.alignItems(VerticalAlign.Center)
        // WebUI 的 .bar 是 border-box 高 36、上下内距各 4，内容区即 28（= 两个 28×28 的图标按钮）。
        }.width('100%').height(28).alignItems(VerticalAlign.Center)
      }
      if (this.notice || this.goal.blocker) {
        Text(this.notice || this.goal.blocker).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .fontColor($r('app.color.desktop_state_error_primary')).width('100%')
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
    }
    .width('100%').constraintSize({ maxWidth: this.contentMaxWidth }).alignItems(HorizontalAlign.Start)
    // WebUI 的 .bar 是 padding: 4px 5px 4px 12px + border:0 + box-shadow: --dsw-elevation-panel（GoalBar.module.css）。
    // 原生此前是 4/4/3/3 + 1px 描边；仓库暂无阴影 token，按现有面板浮层的统一做法取系统 elevation。
    .padding({ left: 12, right: 5, top: 4, bottom: 4 }).borderRadius(Radius.M)
    .backgroundColor(this.dockMaterial === undefined ? $r('app.color.workspace_panel') : Color.Transparent)
    .shadow(this.dockMaterial === undefined ? ShadowStyle.OUTER_DEFAULT_MD : undefined)
    .systemMaterial(this.dockMaterial).clip(this.dockMaterial !== undefined)
  }
}
