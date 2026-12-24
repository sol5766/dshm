import { LengthMetrics } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import { DesktopConnectorAccounts } from './DesktopConnectorAccounts';
import { Fs, Radius } from 'appstate';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import type { DesktopConnectorAccount, DesktopConnectorAction, DesktopConnectorNote,
  DesktopConnectorPrompt } from './DesktopConnectorAccounts';

function stateColor(phase: string): Resource {
  switch (phase) {
    case 'checking':
    case 'connecting': return $r('app.color.desktop_state_business_primary');
    case 'connected': return $r('app.color.desktop_state_success_primary');
    case 'unavailable': return $r('app.color.desktop_state_warn_primary');
    default: return $r('sys.color.font_tertiary');
  }
}

/** WebUI components.tsx:24-26 BADGE_TONE + Tag.module.css:16-52：outline / info / success / warning 四档。 */
function toneFill(phase: string): ResourceColor {
  switch (phase) {
    case 'connecting': return $r('app.color.desktop_state_business_background');
    case 'connected': return $r('app.color.desktop_state_success_background');
    case 'unavailable': return $r('app.color.desktop_surface_warn_tint');
    default: return Color.Transparent;
  }
}

function toneOutline(phase: string): boolean {
  return phase !== 'connecting' && phase !== 'connected' && phase !== 'unavailable';
}

function toneInk(phase: string): Resource {
  if (phase === 'connecting' || phase === 'connected' || phase === 'unavailable') {
    return stateColor(phase);
  }
  return $r('sys.color.font_tertiary');
}

@Component
export struct DesktopConnectorBadge {
  @Prop text: string = '';
  @Prop phase: string = '';

  build() {
    // WebUI ConnectorAccountBadgeEntry 用 Tag（Tag.module.css:4-14：999px 药丸 / 1px 8px / 11/17/500）；
    // tone 按 BADGE_TONE（components.tsx:24-26）：checking/disconnected=outline，connecting=info，
    // connected=success，unavailable=warning。
    Text(this.text).key('desktopConnectorBadge').fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17
      .fontWeight(FontWeight.Medium).maxLines(1).fontColor(toneInk(this.phase))
      .padding({ top: 1, bottom: 1, left: 8, right: 8 })
      .backgroundColor(toneFill(this.phase)).borderRadius(Radius.PILL)
      .borderWidth(DESKTOP_HAIRLINE_BORDER)
      .borderColor(toneOutline(this.phase) ? $r('app.color.desktop_hairline_l4') : Color.Transparent)
  }
}

@Component
export struct DesktopConnectorAccountView {
  @Prop @Watch('accountChanged') account?: DesktopConnectorAccount = undefined;
  @Prop actionsEnabled: boolean = false;
  onAction: (account: DesktopConnectorAccount, action: DesktopConnectorAction) => void =
    (_account: DesktopConnectorAccount, _action: DesktopConnectorAction): void => {};
  private announcedFailure: string = '';
  @State private hoveredAction: string = '';

  private actionKey(action: DesktopConnectorAction): string {
    return 'desktopConnectorAction-' + action.kind + (action.operation ? '-' + action.operation : '');
  }

  /** components.tsx:187 `<p className={css.failure} role="alert">`：失败文本出现/变化单次动态播报。 */
  private accountChanged(): void {
    const failure: string = this.account?.failure ?? '';
    if (!failure) { this.announcedFailure = ''; return; }
    if (failure === this.announcedFailure) { return; }
    this.announcedFailure = failure;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = failure;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  @Builder
  private Action(action: DesktopConnectorAction) {
    // 动作钮：components.tsx:124 `variant={item.variant ?? 'outline'} size="sm"` → Button.module.css:2-25,28-44,56-66：
  // sm 28/r8/0 10/12/18；primary = label-primary 实底 + label-primary-foreground 字 + hover button-primary-hover；
  // outline = 透明底 + 0.5 border-l3 + label-primary 字 + hover interactive-bg-hover；禁用 opacity .4；关系统高亮。
  Button(action.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
      .key('desktopConnectorAction-' + action.kind + (action.operation ? '-' + action.operation : ''))
      .height(28).borderRadius(Radius.S).fontSize(Fs.CAPTION) // token-exempt: Button.module.css .sm 12/18
      .padding({ left: 10, right: 10 })
      .backgroundColor(action.variant === 'primary' ?
        (this.hoveredAction === this.actionKey(action) && this.actionsEnabled ?
          $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary')) :
        // R13 V-15：ghost 同样吃 interactive-bg-hover（Button.module.css:63-65 `.ghost:hover`），此前把 ghost 排除在外。
        (this.hoveredAction === this.actionKey(action) && this.actionsEnabled ?
          $r('app.color.desktop_surface_hover') : Color.Transparent))
      .fontColor(action.variant === 'primary' ? $r('app.color.desktop_surface_label_primary_foreground') :
        $r('sys.color.font_primary'))
      .borderWidth(action.variant === 'primary' || action.variant === 'ghost' ? 0 : 0.5)
      .borderColor($r('app.color.desktop_hairline_l3'))
      .enabled(this.actionsEnabled).opacity(this.actionsEnabled ? 1 : 0.4)
      .onHover((hovered: boolean): void => {
        if (hovered && this.actionsEnabled) { this.hoveredAction = this.actionKey(action); }
        else if (this.hoveredAction === this.actionKey(action)) { this.hoveredAction = ''; }
      })
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityDescription(this.account?.failure ?? '')
      .onClick((): void => {
        const account = this.account;
        if (account !== undefined) { this.onAction(account, action); }
      }).hoverEffect(HoverEffect.None)
  }

  build() {
    if (this.account !== undefined) {
      Column({ space: 8 }) {
        // 标题：ConnectorAccount.module.css:7-12（14/20/500 + margin-bottom 4）；Column gap 8 由 margin -4 压到 4。
        Text(this.account.title).fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium).margin({ bottom: -4 })
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
          space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(6) } }) {
          Row({ space: 8 }) {
            Blank().width(8).height(8).borderRadius(DESKTOP_RADIUS_XS).backgroundColor(stateColor(this.account.phase)).accessibilityLevel('no')
            Text(this.account.status).key('desktopConnectorStatus').fontSize(Fs.COMPACT).layoutWeight(1)
              .fontColor($r('sys.color.font_primary'))
          // 状态行最小高 28（ConnectorAccount.module.css:14-20）。
          }.layoutWeight(1).constraintSize({ minHeight: 28 })
          ForEach(this.account.actions, (action: DesktopConnectorAction): void => {
            this.Action(action)
          }, (action: DesktopConnectorAction): string => JSON.stringify(action))
        }.width('100%')
        if (this.account.detail) {
          Text(this.account.detail).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        }
        ForEach(this.account.notes, (note: DesktopConnectorNote) => {
          Row({ space: 8 }) {
            Text(note.text).fontSize(Fs.COMPACT).layoutWeight(1).fontColor($r('sys.color.font_secondary'))
            if (note.action !== undefined) { this.Action(note.action) }
          }.width('100%')
        }, (note: DesktopConnectorNote): string => JSON.stringify(note))
        if (this.account.failure) {
          Text(this.account.failure).key('desktopConnectorFailure').fontSize(Fs.COMPACT)
            .fontColor($r('app.color.desktop_state_error_primary'))
        }
        if (this.account.diagnostics.length > 0) {
          Text($r('app.string.desktop_connector_diagnostic', this.account.diagnostics.join(' · ')))
            .fontSize(Fs.COMPACT).copyOption(CopyOptions.LocalDevice).fontColor($r('app.color.desktop_state_error_primary'))
        }
        if (this.account.hint) {
          Text(this.account.hint).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_tertiary'))
        }
      }.key('desktopConnectorSection').width('100%').padding({ top: 6, bottom: 6 })
      .alignItems(HorizontalAlign.Start)
    }
  }
}

@Component
export struct DesktopConnectorDialog {
  @ObjectLink accounts: DesktopConnectorAccounts;
  @Prop accountKey: string = '';
  @Prop activation: boolean = false;
  prompt: DesktopConnectorPrompt = { title: '', body: '', label: '' };
  onDismiss: () => void = (): void => {};
  onConfirm: () => void = (): void => {};
  /** R13 V-09：ghost/primary md 两个对话框钮的 hover 泳道。 */
  @State private hoveredDialog: string = '';

  /** WebUI connector-account components.tsx:98,266 `Modal onClose={onDismiss}`：无修饰 Escape 仅关闭，不触发确认动作。 */
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => { this.onDismiss(); });
  }

  build() {
    Column({ space: 14 }) {
      Row({ space: 8 }) {
        Text(this.prompt.title).fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600).layoutWeight(1)
        Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(16).height(16).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }.key('desktopConnectorDialogClose').width(32).height(32).padding(0)
        .accessibilityText($r('app.string.a11y_close_connector_account')).focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick(this.onDismiss).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      if (this.prompt.body) {
        Text(this.prompt.body).width('100%').fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_secondary'))
      }
      // R13 V-09：components.tsx:99-101（cancel=ghost md、confirm=primary md）与 :266-270（activation 层同规格）。
      // Button.module.css：md = h36/r12/14-22/pad 0 14；ghost = 透明底 + hover interactive-bg-hover（desktop_surface_hover）；
      // primary = button-primary-fill（desktop_action_fill）+ foreground + hover primary-hover；禁用 opacity .4 由 Button 承担。
      Row({ space: 8 }) {
        Blank()
        Button(this.activation ? $r('app.string.desktop_connector_later') : $r('app.string.desktop_connector_cancel'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopConnectorDialogDismiss')
          .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal).fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.hoveredDialog === 'dismiss' ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => {
            if (hovered) { this.hoveredDialog = 'dismiss'; } else if (this.hoveredDialog === 'dismiss') { this.hoveredDialog = ''; }
          })
          .focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onDismiss)
        Button(this.prompt.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopConnectorDialogConfirm').defaultFocus(true)
          .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal)
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .backgroundColor(this.hoveredDialog === 'confirm' && this.accounts.linked &&
            !this.accounts.pending.includes(this.accountKey) ?
            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => {
            if (hovered) { this.hoveredDialog = 'confirm'; } else if (this.hoveredDialog === 'confirm') { this.hoveredDialog = ''; }
          })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(this.accounts.linked && !this.accounts.pending.includes(this.accountKey)).onClick(this.onConfirm)
      }.width('100%')
    }.key('desktopConnectorDialog').width('100%').padding(20).alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText(this.prompt.title)
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
