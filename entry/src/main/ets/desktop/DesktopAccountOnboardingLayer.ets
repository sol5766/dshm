import { dialogMaterial } from 'platform';
import { DesktopAccountOnboarding } from './DesktopAccountOnboarding';
import { emptyDesktopOnboardingView } from './DesktopAccountOnboardingState';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { accessibility } from '@kit.AccessibilityKit';
import type { DesktopAccountOnboardingState, DesktopOnboardingView, DesktopOnboardingProcess,
  DesktopOnboardingPurpose } from './DesktopAccountOnboardingState';

const ONBOARDING_LOADING_RADIUS: number = 18;

type OnboardingConfirmation = 'credit' | 'credit-skip' | 'skip';

@Component
export struct DesktopAccountOnboardingLayer {
  @Prop @Watch('announceView') view: DesktopOnboardingView = emptyDesktopOnboardingView();
  @Prop contentWidth: number = 0;
  @Prop retainPreview: boolean = false;
  @Prop localePreference: string = 'system';
  controller?: DesktopAccountOnboardingState;
  onTopUp: (href: string) => void = (_href: string): void => {};
  private active: boolean = false;
  private confirmationId: number = -1;
  private confirmationEpoch: number = 0;
  private opening: boolean = false;
  @State private closeHovered: boolean = false;
  @State private secondaryHovered: boolean = false;
  @State private primaryHovered: boolean = false;
  private lastViewAnnouncement: string = '';

  /**
   * DesktopOnboarding.tsx:127/141：加载 `role="status"`、保存失败 `role="alert"`；
   * SDK 无 live region，状态变化时单次动态播报。
   */
  private announce(message: Resource): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textResourceAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private announceView(): void {
    const loading = this.view.loading;
    const error = this.view.error;
    const key: string = loading ? (error ? 'error' : 'loading') : 'idle';
    if (key === this.lastViewAnnouncement) { return; }
    if (key === 'idle') { this.lastViewAnnouncement = ''; return; }
    this.lastViewAnnouncement = key;
    this.announce(error ? $r('app.string.desktop_account_onboarding_save_failed') :
      $r('app.string.desktop_account_onboarding_loading'));
  }

  aboutToAppear(): void { this.active = true; this.announceView(); }

  aboutToDisappear(): void {
    this.active = false;
    this.closeConfirmation();
  }

  private later(): void {
    if (this.view.zeroBalance) { this.confirm('credit'); }
    else { this.controller?.next(); }
  }

  private closeConfirmation(): void {
    this.confirmationEpoch++;
    if (this.confirmationId >= 0) {
      this.getUIContext().getPromptAction().closeCustomDialog(this.confirmationId);
      this.confirmationId = -1;
    }
  }

  private async confirm(kind: OnboardingConfirmation): Promise<void> {
    if (!this.active || this.view.busy || this.confirmationId >= 0 || this.opening) { return; }
    this.opening = true;
    const epoch = ++this.confirmationEpoch;
    const prompt = this.getUIContext().getPromptAction();
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.Confirmation(kind); },
        width: Math.max(220, Math.min(420, this.contentWidth - 32)), alignment: DialogAlignment.Center,
        autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (epoch === this.confirmationEpoch) { this.confirmationId = -1; }
        }
      });
      if (this.active && epoch === this.confirmationEpoch) { this.confirmationId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.active) { prompt.showToast({ message: $r('app.string.desktop_account_onboarding_confirm_failed') }); }
    } finally { this.opening = false; }
  }

  @Builder
  private Confirmation(kind: OnboardingConfirmation) {
    Column() {
      // WebUI `DesktopOnboarding.module.css` `.confirmation` 22/24/0、`.confirmationHeading` 12、`.confirmationClose`
      // 28×28 圆形 label-secondary + hover interactive-bg-hover、`.confirmationActions` 右对齐 gap 8 margin-top 20。
      Row({ space: 8 }) {
        Text(kind === 'skip' ? $r('app.string.desktop_account_onboarding_skip_title') :
          $r('app.string.desktop_account_onboarding_no_credit_title')).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: WebUI 标题 16/24（DesktopOnboarding.module.css）
          .fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }.key('desktopAccountOnboardingConfirmClose').width(28).height(28).padding(0).borderRadius(Radius.PILL)
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_account_onboarding_confirm_close'))
          .onClick((): void => { this.closeConfirmation(); })
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; })
          // WebUI `DesktopOnboarding.module.css:207,245,319` 纽扣/关闭钮 focus-visible + `focus.css:2-13` 2px 环。
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Text(kind === 'skip' ? $r('app.string.desktop_account_onboarding_skip_description') :
        $r('app.string.desktop_account_onboarding_no_credit_description')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 正文 14/22（DesktopOnboarding.module.css）
        .fontColor($r('app.color.desktop_surface_label_primary')).width('100%')
        .padding({ left: 24, right: 24 })
      Row({ space: 8 }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text(kind === 'skip' ? $r('app.string.desktop_account_onboarding_keep_setting') :
            $r('app.string.desktop_account_onboarding_understood')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI Button 14/22（Button.module.css）
            .fontWeight(FontWeight.Regular).fontColor($r('app.color.desktop_surface_label_primary'))
        }.key('desktopAccountOnboardingConfirmSecondary').height(36)
          .padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
          .backgroundColor(this.secondaryHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .onHover((hovered: boolean): void => { this.secondaryHovered = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => {
            this.closeConfirmation();
            if (kind === 'credit') { this.controller?.next(); }
            else if (kind === 'credit-skip') { this.controller?.skip(); }
          }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text(kind === 'skip' ? $r('app.string.desktop_account_onboarding_confirm_enter') :
            $r('app.string.desktop_account_onboarding_go_top_up')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI Button 14/22（Button.module.css）
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        }.key('desktopAccountOnboardingConfirmPrimary')
          .height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
          .backgroundColor(this.primaryHovered && (kind === 'skip' || this.view.topUpUrl.length > 0) ?
            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary'))
          .enabled(kind === 'skip' || this.view.topUpUrl.length > 0)
          .opacity(kind === 'skip' || this.view.topUpUrl.length > 0 ? 1 : 0.4)
          .onHover((hovered: boolean): void => { this.primaryHovered = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => {
            this.closeConfirmation();
            if (kind === 'skip') { this.controller?.skip(); }
            else { this.onTopUp(this.view.topUpUrl); }
          }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24 })
        .margin({ top: 20, bottom: 24 })
    }.key('desktopAccountOnboardingConfirm').width('100%').alignItems(HorizontalAlign.Start)
      // Modal.tsx:67-69：role=dialog + aria-modal + aria-label=title（退出/跳过确认层，保留现有流程）。
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText(kind === 'skip' ? $r('app.string.desktop_account_onboarding_skip_title') :
        $r('app.string.desktop_account_onboarding_no_credit_title'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }

  /** WebUI OnboardingConfirmation.tsx:23-34 `Modal onClose={onClose}`：Escape 仅关闭确认层，不继续/跳过引导。 */
  private dialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => { this.closeConfirmation(); });
  }

  @Builder
  private FullOnboarding() {
    Column() {
      Blank().height(38)
      if (this.view.loading) {
        Column({ space: 12 }) {
          if (this.view.error) {
            Text($r('app.string.desktop_account_onboarding_save_failed')).fontColor($r('sys.color.font_secondary'))
            Button($r('app.string.desktop_account_onboarding_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopAccountOnboardingRetry').enabled(!this.view.busy).focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.controller?.retry(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          } else {
            LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))
            Text($r('app.string.desktop_account_onboarding_loading')).fontColor($r('sys.color.font_secondary'))
          }
        }.key('desktopAccountOnboardingLoading').width('100%').layoutWeight(1).justifyContent(FlexAlign.Center)
      } else if (this.view.step !== 'done') {
        Column() {
          DesktopAccountOnboarding({ step: this.view.step, purpose: this.view.purpose, process: this.view.process,
            finishing: this.view.busy, error: this.view.error, funded: this.view.funded,
            canTopUp: this.view.topUpUrl.length > 0, localePreference: this.localePreference,
            onContinue: (): void => { this.controller?.next(); },
            onBack: (): void => { this.controller?.back(); },
            onSkip: (): void => { this.confirm(this.view.step === 'credit' ? 'credit-skip' : 'skip'); },
            onLater: (): void => { this.later(); },
            onTopUp: (): void => { this.onTopUp(this.view.topUpUrl); },
            onPurpose: (value: DesktopOnboardingPurpose): void => { this.controller?.choosePurpose(value); },
            onProcess: (value: DesktopOnboardingProcess): void => { this.controller?.chooseProcess(value); },
            onRetry: (): void => { this.controller?.retry(); }
          })
        }.width('100%').layoutWeight(1)
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.workspace_canvas'))
  }

  build() {
    if (this.retainPreview && this.view.visible && this.view.loading && !this.view.error && !this.view.busy) {
      // 可见的工作台只作背景。加载提示避开中央正文，整窗仍阻断操作。
      Column() {
        Row({ space: 8 }) {
          LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
          Text($r('app.string.desktop_account_onboarding_loading')).fontSize(Fs.SECONDARY)
            .fontColor($r('sys.color.font_primary'))
        }.key('desktopAccountOnboardingLoading').padding({ left: 14, right: 14, top: 9, bottom: 9 })
          .backgroundColor($r('app.color.workspace_panel')).borderRadius(ONBOARDING_LOADING_RADIUS)
          .border({ width: 1, color: $r('app.color.workspace_border') })
      }.width('100%').height('100%').padding({ top: 52, left: 12, right: 12 })
        .backgroundColor(Color.Transparent)
        .hitTestBehavior(HitTestMode.Block).focusable(true).defaultFocus(true)
        .onKeyPreIme((event: KeyEvent): boolean => { event.stopPropagation(); return true; })
    } else {
      this.FullOnboarding()
    }
  }
}
