import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { window } from '@kit.ArkUI';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { DesktopApprovalCard } from './DesktopApprovalCard';
import { DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD, DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS,
  DesktopNativePluginSurface } from './DesktopNativePluginSurface';
import { desktopMenuOptions } from './DesktopMenuOptions';
import type { DesktopApplicationApproval, DesktopInteraction, DesktopQuestion, DesktopQuestionAnswer,
  DesktopQuestionOption } from './DesktopInteractions';
import type { DesktopQuestionDraft, DesktopQuestionProgress } from './DesktopQuestionDrafts';
import type { DesktopPlanDocument } from './DesktopPlan';
import type { DesktopTypography } from './DesktopTheme';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS, DESKTOP_TYPE_BODY_LINE, DESKTOP_TYPE_SMALL_LINE, DESKTOP_TYPE_TABLE_LINE } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

let nextQuestionFocusInstance: number = 0;
const QUESTION_PROMPT_DETAIL: number = -1;
const QUESTION_COPY_TOGGLE_WIDTH: number = 24;
const QUESTION_COPY_INSET: number = 28;
const QUESTION_CARD_PADDING: number = 0;
const QUESTION_CARD_GAP: number = 10;
const QUESTION_CARD_BORDER: number = 0.5;
/** PlanReview 页脚错误提示行高（PlanReviewPanel.module.css:50-54 `.feedback` 11/16）。 */
const QUESTION_REVIEW_FEEDBACK_LINE: number = 16;
// 卡片自身零内距，各段自带 inset（QuestionComposer.module.css:12-36）：
// 头 20·20·0·24、选项 4·12、脚 0·24·0·19 + 上距 12，卡底 10。
const QUESTION_CARD_BOTTOM: number = 10;
const QUESTION_HEADER_TOP: number = 20;
const QUESTION_HEADER_LEFT: number = 24;
const QUESTION_HEADER_RIGHT: number = 20;
const QUESTION_HEADER_COLLAPSED_BOTTOM: number = 14;
const QUESTION_COPY_INSET_SIDE: number = 24;
const QUESTION_COPY_TOP: number = 5;
const QUESTION_DETAIL_BOTTOM: number = 8;
const QUESTION_OPTIONS_TOP: number = 8;
const QUESTION_OPTIONS_SIDE: number = 12;
const QUESTION_OPTIONS_PAD: number = 4;
const QUESTION_OPTIONS_GAP: number = 1;
const QUESTION_FOOTER_TOP: number = 12;
const QUESTION_FOOTER_LEFT: number = 19;
const QUESTION_FOOTER_RIGHT: number = 24;
type DesktopQuestionValidation = '' | 'unanswered' | 'incomplete' | 'unavailable';

@Component
export struct DesktopInteractionPane {
  @Prop contentMaxWidth: number = 712;
  @Prop @Watch('onRequestChanged') request?: DesktopInteraction = undefined;
  @Prop approvalCommand: string = '';
  @Prop typography: DesktopTypography | undefined = undefined;
  /** 宿主启动链接：空串时审批 / 计划评审的原版插件面不出现，原生自绘面保持原样。 */
  @Prop pluginLaunchUrl: string = '';
  /**
   * R25-7 零第三方硬门禁（由 DesktopConversationPane 透传真实 bundle 清单结论）。
   * 已知没有可贡献插件时两块原版审批 / 计划评审宿主都不挂载；原生审批 / 计划审阅照常可用。
   */
  @Prop @Watch('pluginCompatibleChanged') pluginCompatible: boolean = true;
  /** 原版审批卡是否已按精确请求在屏（就绪或过期都算"占位"，过期由页面自身禁用点击）。 */
  @State private pluginApprovalReady: boolean = false;
  @State private pluginApprovalExpired: boolean = false;
  @State private pluginApprovalRegistered: boolean = false;
  @State private pluginApprovalHeight: number = 0;
  /** 原版计划评审动作条的实测高度；0 = 没有第三方动作，保留原生动作。 */
  @State private pluginPlanActionsHeight: number = 0;
  @State private pluginPlanActionsRegistered: boolean = false;
  onDecision: (id: string, allow: boolean) => void = (_id: string, _allow: boolean): void => {};
  onAnswer: (id: string, answers: DesktopQuestionAnswer[]) => void =
    (_id: string, _answers: DesktopQuestionAnswer[]): void => {};
  onPlanDecision: (id: string, approve: boolean) => void = (_id: string, _approve: boolean): void => {};
  onPlanPreview: (plan: DesktopPlanDocument) => void = (_plan: DesktopPlanDocument): void => {};
  onPlanReviewMounted?: (sessionId: string, plan: DesktopPlanDocument) => void;
  onQuestionProgress: (id: string, progress: DesktopQuestionProgress, engage: boolean) => void =
    (_id: string, _progress: DesktopQuestionProgress, _engage: boolean): void => {};
  onQuestionHold: (id: string) => void = (_id: string): void => {};
  onQuestionFocus: (id: string, focused: boolean) => void = (_id: string, _focused: boolean): void => {};
  onQuestionClose: (id: string) => void = (_id: string): void => {};
  onLink: (url: string) => void = (_url: string): void => {};
  @State private drafts: DesktopQuestionDraft[] = [];
  @State private questionIndex: number = 0;
  @State @Watch('syncQuestionFeedback') private collapsed: boolean = false;
  @State private expanded: number[] = [];
  @State private clippedCopy: number[] = [];
  @State @Watch('syncQuestionFeedback') private validation: DesktopQuestionValidation = '';
  @State private customFocused: boolean = false;
  @State private now: number = 0;
  @State private questionViewportHeight: number = 0;
  @State private questionHeaderHeight: number = 24;
  @State private questionFooterHeight: number = 36;
  @State private planApprovalHovered: boolean = false;
  @State private planDiscussHovered: boolean = false;
  @State private questionHoldHovered: boolean = false;
  @State private questionSkipHovered: boolean = false;
  @State private questionContinueHovered: boolean = false;
  private clock: number = -1;
  private mounted: boolean = false;
  private lastQuestionFeedback: string = '';
  private planReviewFramePending: boolean = false;
  private composingCustom: boolean = false;
  private readonly customEnterPresses: Set<string> = new Set<string>();
  private optionKeyCode: number = -1;
  private optionKeyDevice: number = -1;
  private optionKeyTarget: string = '';
  private readonly focusInstance: number = nextQuestionFocusInstance++;
  private readonly focusedQuestions: Set<number> = new Set<number>();
  private readonly customController: TextAreaController = new TextAreaController();
  private focusedAnswer: string = '';
  private answerWindow?: window.Window;
  private questionViewportWindow?: window.Window;
  private readonly questionViewportChanged = (): void => { this.readQuestionViewport(); };
  private readonly answerWindowEvent = (event: window.WindowEventType): void => {
    if (!this.focusedAnswer) { return; }
    if (event === window.WindowEventType.WINDOW_INACTIVE || event === window.WindowEventType.WINDOW_HIDDEN ||
      event === window.WindowEventType.WINDOW_DESTROYED) {
      this.onQuestionFocus(this.focusedAnswer, false);
    } else if (this.answerWindow?.isFocused() && this.answerWindow.isWindowShowing()) {
      this.onQuestionFocus(this.focusedAnswer, true);
    }
  };

  /** R25-7：门禁翻假时撤掉原版宿主占位，原生审批卡 / 原生动作条立即接管。 */
  private pluginCompatibleChanged(): void {
    if (this.pluginCompatible) { return; }
    if (this.pluginApprovalReady) { this.pluginApprovalReady = false; }
    if (this.pluginApprovalExpired) { this.pluginApprovalExpired = false; }
    if (this.pluginApprovalRegistered) { this.pluginApprovalRegistered = false; }
    if (this.pluginApprovalHeight !== 0) { this.pluginApprovalHeight = 0; }
    if (this.pluginPlanActionsRegistered) { this.pluginPlanActionsRegistered = false; }
    if (this.pluginPlanActionsHeight !== 0) { this.pluginPlanActionsHeight = 0; }
  }

  aboutToAppear(): void {
    this.mounted = true;
    this.schedulePlanReview();
    const request = this.request;
    if (request?.kind !== 'question' || request.planReview !== undefined) { return; }
    if (request.applicationApproval === undefined) { this.watchQuestionViewport(); }
    const savedProgress = request.questionProgress;
    const progress = savedProgress?.drafts.length === request.questions.length &&
      request.questions.every((question: DesktopQuestion, index: number): boolean =>
        savedProgress.drafts[index].id === question.id) ? savedProgress : undefined;
    this.drafts = request.questions.map((question: DesktopQuestion, index: number): DesktopQuestionDraft => {
      const saved = progress?.drafts[index];
      if (saved !== undefined) {
        const selected = saved.selected.filter((label: string): boolean =>
          question.options.some((option: DesktopQuestionOption): boolean => option.label === label));
        return { id: question.id, selected: question.multi ? selected : selected.slice(0, 1),
          custom: question.custom ? saved.custom : '', skipped: saved.skipped };
      }
      const candidates = question.multi ? question.options : question.options.slice(0, 1);
      return { id: question.id, selected: candidates.filter((option: DesktopQuestionOption): boolean => option.recommended)
        .map((option: DesktopQuestionOption): string => option.label), custom: '', skipped: false };
    });
    this.questionIndex = Math.min(progress?.index ?? 0, Math.max(0, request.questions.length - 1));
    this.syncClock();
    this.syncQuestionFeedback();
  }

  private onRequestChanged(): void {
    // 换请求 = 换绑定：上一张原版卡 / 动作条的高度与结论一律作废，避免旧面接到新请求上。
    this.pluginApprovalReady = false;
    this.pluginApprovalExpired = false;
    this.pluginApprovalRegistered = false;
    this.pluginApprovalHeight = 0;
    this.pluginPlanActionsHeight = 0;
    this.pluginPlanActionsRegistered = false;
    this.syncClock();
    this.schedulePlanReview();
    if (this.validation === 'unavailable' && this.questionCanSubmit()) { this.validation = ''; }
    this.syncQuestionFeedback();
  }

  private validationAnnouncement(): Resource | undefined {
    switch (this.validation) {
      case 'unanswered': return $r('app.string.desktop_question_unanswered');
      case 'incomplete': return $r('app.string.desktop_question_incomplete');
      case 'unavailable': return $r('app.string.desktop_question_unavailable');
      default: return undefined;
    }
  }

  private syncQuestionFeedback(): void {
    const request = this.request;
    if (!this.mounted || this.collapsed || request?.kind !== 'question' || request.questionHidden ||
      request.planReview !== undefined || request.applicationApproval !== undefined) { return; }
    const questionProblem: ResourceStr = request.questionError ?? '';
    const error = typeof questionProblem === 'string' ? questionProblem.trim() :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(questionProblem.id) ?? '';
    const resource = this.validationAnnouncement() ??
      (!error && request.questionReceipt === 'resubmit' ? $r('app.string.desktop_question_receipt_resubmit') : undefined);
    if (resource === undefined && !error) {
      this.lastQuestionFeedback = '';
      return;
    }
    const key = request.sessionId + '\u0000' + request.id + '\u0000' +
      (resource === undefined ? 'text:' + error : 'resource:' + resource.id);
    const bundle = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (key === this.lastQuestionFeedback || bundle === undefined) { return; }
    this.lastQuestionFeedback = key;
    const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    if (resource === undefined) { event.textAnnouncedForAccessibility = error; }
    else { event.textResourceAnnouncedForAccessibility = resource; }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private schedulePlanReview(): void {
    if (!this.mounted || this.planReviewFramePending || this.request?.planReview === undefined ||
      this.onPlanReviewMounted === undefined) { return; }
    this.planReviewFramePending = true;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      this.planReviewFramePending = false;
      const request = this.request;
      if (this.mounted && request?.planReview !== undefined && !request.reviewHidden && !request.questionHidden) {
        this.onPlanReviewMounted?.(request.sessionId, request.planReview.document);
      }
    }));
  }

  private syncClock(): void {
    if ((this.request?.waitDeadline ?? 0) <= 0) {
      clearInterval(this.clock);
      this.clock = -1;
      return;
    }
    this.now = Date.now();
    if (this.clock === -1) { this.clock = setInterval((): void => { this.now = Date.now(); }, 1000); }
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.lastQuestionFeedback = '';
    this.releaseAnswerFocus();
    try { this.questionViewportWindow?.off('windowSizeChange', this.questionViewportChanged); } catch (_) {}
    this.questionViewportWindow = undefined;
    clearInterval(this.clock);
  }

  private watchQuestionViewport(): void {
    try {
      const name = this.getUIContext().getWindowName();
      if (name === undefined) { return; }
      const owner = window.findWindow(name);
      this.questionViewportWindow = owner;
      this.readQuestionViewport();
      owner.on('windowSizeChange', this.questionViewportChanged);
    } catch (_) {}
  }

  private readQuestionViewport(): void {
    try {
      const rect = this.questionViewportWindow?.getWindowProperties().windowRect;
      if (rect === undefined) { return; }
      const height = this.getUIContext().px2vp(rect.height);
      if (height > 0 && Number.isFinite(height)) { this.questionViewportHeight = height; }
    } catch (_) {}
  }

  private questionBodyMaxHeight(): number {
    if (this.questionViewportHeight <= 0) { return 260; }
    const card = Math.min(this.questionViewportHeight * 0.6, 520);
    // questionHeaderHeight 是带 20 上距的实测行高；页脚列只量内容，上距 12 与卡底 10 另行计入。
    const controls = this.questionHeaderHeight + this.questionFooterHeight +
      QUESTION_FOOTER_TOP + QUESTION_CARD_BOTTOM + QUESTION_OPTIONS_TOP +
      2 * (QUESTION_CARD_PADDING + QUESTION_CARD_GAP + QUESTION_CARD_BORDER);
    return Math.max(1, card - controls);
  }

  private enterAnswerFocus(): void {
    const request = this.request;
    if (!this.mounted || this.collapsed || !request?.timed || !request.callId || request.questionTimedOut ||
      request.questionHeld || this.focusedAnswer) {
      return;
    }
    this.focusedAnswer = request.id;
    try {
      const name = this.getUIContext().getWindowName();
      if (name !== undefined) {
        const owner = window.findWindow(name);
        owner.on('windowEvent', this.answerWindowEvent);
        this.answerWindow = owner;
      }
    } catch (_) {}
    if (this.answerWindow === undefined || (this.answerWindow.isFocused() && this.answerWindow.isWindowShowing())) {
      this.onQuestionFocus(request.id, true);
    }
  }

  private releaseAnswerFocus(): void {
    const focused = this.focusedAnswer;
    this.focusedAnswer = '';
    try { this.answerWindow?.off('windowEvent', this.answerWindowEvent); } catch (_) {}
    this.answerWindow = undefined;
    if (focused) { this.onQuestionFocus(focused, false); }
  }

  @Builder
  private PlanApprovalTooltip() {
    Text(this.request?.planReview?.approveDescription ?? '').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))
      .constraintSize({ maxWidth: 320 }).padding({ left: 8, right: 8, top: 5, bottom: 5 })
      .key('desktopPlanApprovalConsequence').accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  private decidePlanReview(approve: boolean): void {
    const request = this.request;
    if (request?.planReview === undefined || this.questionLocked()) { return; }
    this.planApprovalHovered = false;
    this.onPlanDecision(request.id, approve);
  }

  @Builder
  private PlanReview() {
    Column() {
      // 对齐 PlanReviewPanel.module.css:29-39 的 .strip：全宽警示带、12/16 内距、gap 8、
      // state-warn-tertiary 底 + state-warn-primary 字（14/20），前置 10px StateDot 槽内 6px 圆点。
      Row({ space: 8 }) {
        Stack({ alignContent: Alignment.Center }) {
          // WebUI PlanReviewPanel.module.css:29-39 `.strip` 恒为 state-warn-tertiary 底 + state-warn-primary
          // 字/点，无独立 locked 色；锁定态圆点用随包语义 font_tertiary 弱化（不用 OpenHarmony 内部色）。
          Circle().width(6).height(6).fill(this.questionLocked() ? $r('sys.color.font_tertiary') :
            $r('app.color.desktop_state_warn_primary'))
        }.width(10).height(10).accessibilityLevel('no')
        Text($r('app.string.desktop_plan_review_heading')).fontSize(Fs.SECONDARY)
          .lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('app.color.desktop_state_warn_primary'))
        Blank()
        Button($r('app.string.desktop_plan_review_preview'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPlanReviewPreview').focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => {
            const review = this.request?.planReview;
            if (review !== undefined) { this.onPlanPreview(review.document); }
          }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        // 原版 `conversation.plan-review.actions`：只有第三方真实注册且有实测高度时才占位；
        // 没有注册时本支不构建，原生「讨论 / 批准」按钮保持原样（不降级、不遮挡）。
        if (this.pluginCompatible && this.pluginLaunchUrl.length > 0 && (this.request?.sessionId ?? '').length > 0) {
          DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_PLAN_REVIEW_ACTIONS,
            sessionId: this.request?.sessionId ?? '', pluginRequestKey: this.request?.id ?? '',
            pluginCallId: this.request?.callId ?? '', compact: true,
            onPluginContentHeight: (height: number): void => {
              if (this.pluginPlanActionsHeight !== height) { this.pluginPlanActionsHeight = height; }
            },
            onPluginBinding: (ready: boolean, _expired: boolean, registered: boolean): void => {
              if (this.pluginPlanActionsRegistered !== registered) { this.pluginPlanActionsRegistered = registered; }
              if (!ready && this.pluginPlanActionsHeight !== 0) { this.pluginPlanActionsHeight = 0; }
            } })
            // 探测期宽度 1vp：不占布局；注册命中后按原版动作条宽度展开，高度仍取实测值。
            .width(this.pluginPlanActionsRegistered ? 320 : 1)
            .height(this.pluginPlanActionsHeight > 0 ? this.pluginPlanActionsHeight : 1)
        }
      }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 }).alignItems(VerticalAlign.Center)
        .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
      // 对齐 PlanReviewPanel.module.css:64-88 的 .summary：14/16/12 内距；
      // 标题 15/22/500 单行省略，摘要 14/24 两行、上距 8。
      Column({ space: 8 }) {
        Text(this.request?.planReview?.document.title ?? '').fontSize(Fs.SUBHEAD).lineHeight(DESKTOP_TYPE_TABLE_LINE)
          .fontWeight(FontWeight.Medium).key('desktopPlanReviewTitle')
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        if (this.request?.planReview?.summary) {
          Text(this.request?.planReview?.summary ?? '').fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_BODY_LINE)
            .fontColor($r('sys.color.font_secondary')).key('desktopPlanReviewSummary')
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 16, right: 16, top: 14, bottom: 12 })
      // 对齐 PlanReviewPanel.module.css:41-48 的 .footer：8/16/12 内距、gap 12、动作组 gap 8。
      Row({ space: 12 }) {
        if (this.request?.questionError) {
          Text(this.request?.questionError ?? '').key('desktopPlanReviewError').layoutWeight(1)
            .fontSize(Fs.MICRO).lineHeight(QUESTION_REVIEW_FEEDBACK_LINE)
            .fontColor($r('app.color.desktop_state_error_primary'))
        } else { Blank() }
        Row({ space: 8 }) {
          // PlanReviewPanel.tsx:76-87 `Button variant="outline"` md：Button.module.css `.button`(14/22、pad 0 14、r12)
          // + `.md`(h36) + `.outline`(0.5 border-l3、hover interactive-bg-hover、disabled .4)。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
            Text($r('app.string.desktop_plan_review_discuss')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
              .fontColor($r('app.color.desktop_surface_label_primary'))
          }.key('desktopPlanReviewDiscuss').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 })
            .borderRadius(Radius.M)
            .backgroundColor(this.planDiscussHovered && !this.questionLocked() ?
              $r('app.color.desktop_surface_hover') : Color.Transparent)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
            .enabled(!this.questionLocked()).opacity(this.questionLocked() ? 0.4 : 1)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onHover((hovered: boolean): void => { this.planDiscussHovered = hovered; })
            .onClick((): void => { this.decidePlanReview(false); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
          // PlanReviewPanel.tsx:82-87 `Button variant="primary"` md：label-primary 底、foreground 字、hover button-primary-hover、disabled .4。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
            Text($r('app.string.desktop_plan_review_approve')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
              .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          }.key('desktopPlanReviewApprove').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 })
            .borderRadius(Radius.M)
            .backgroundColor(this.planApprovalHovered && !this.questionLocked() ?
              $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
            .enabled(!this.questionLocked()).opacity(this.questionLocked() ? 0.4 : 1)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityDescription(this.request?.planReview?.approveDescription ?? '')
            .onHover((hovered: boolean): void => { this.planApprovalHovered = hovered; })
            .onClick((): void => { this.decidePlanReview(true); })
            .bindPopup(this.planApprovalHovered && !this.questionLocked() && !!this.request?.planReview?.approveDescription,
              { builder: this.PlanApprovalTooltip(), placement: Placement.Top, targetSpace: 6, enableArrow: false,
                focusable: false, mask: false, autoCancel: false,
                systemMaterial: desktopMenuOptions(Placement.Top).systemMaterial }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
        }.alignItems(VerticalAlign.Center)
      }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 12 }).alignItems(VerticalAlign.Center)
      if (this.request?.questionReceipt !== undefined) {
        Column() { this.QuestionReceipt() }.width('100%').padding({ left: 16, right: 16, bottom: 12 })
      }
    }.width('100%').alignItems(HorizontalAlign.Start).key('desktopPlanReviewCard')
      .accessibilityDescription(this.request?.planReview?.question ?? '')
  }

  private questionLocked(): boolean {
    const phase = this.request?.questionReceipt;
    return phase !== undefined && phase !== 'resubmit';
  }

  private questionCanSubmit(): boolean {
    const request = this.request;
    return request !== undefined && !request.questionTimedOut &&
      (!request.timed || !request.callId || request.waitReady === true);
  }

  private decideApplication(id: string, label: string): void {
    const request = this.request;
    const approval = request?.applicationApproval;
    if (request?.id !== id || approval === undefined || request.approvalSubmitting || this.applicationLocked() || !label) {
      return;
    }
    this.onAnswer(id, [{ id: approval.questionId, selected: [label] }]);
  }

  private applicationLocked(): boolean {
    return !this.questionCanSubmit() || this.questionLocked();
  }

  @Builder
  private ApplicationApproval(approval: DesktopApplicationApproval) {
    DesktopApprovalCard({
      contentMaxWidth: this.contentMaxWidth,
      requestId: this.request?.id ?? '',
      reason: this.request?.applicationApprovalCopy?.title ?? approval.title,
      application: approval,
      applicationDetail: this.request?.applicationApprovalCopy?.detail ?? approval.detail,
      applicationAllowLabel: this.request?.applicationApprovalCopy?.allowLabel ?? approval.approve,
      applicationError: this.request?.approvalError ?? '',
      submitting: this.request?.approvalSubmitting === true || this.applicationLocked(),
      onDecision: (id: string, allow: boolean): void => { this.decideApplication(id, allow ? approval.approve : approval.reject); },
      onAlways: (id: string): void => { this.decideApplication(id, approval.always); }
    })
  }

  private isLast(): boolean { return this.questionIndex >= this.drafts.length - 1; }

  private questionContinueEnabled(): boolean {
    return !this.questionLocked() && this.answered(this.drafts[this.questionIndex]) &&
      (!this.isLast() || this.questionCanSubmit());
  }

  private answered(draft?: DesktopQuestionDraft): boolean {
    return draft !== undefined && (draft.selected.length > 0 || draft.custom.trim().length > 0);
  }

  private save(index: number, engage: boolean = false): void {
    if (this.questionIndex !== index) {
      this.releaseAnswerFocus();
      this.expanded = [];
      this.clippedCopy = [];
      this.composingCustom = false;
      this.customFocused = false;
      this.resetOptionKey();
    }
    this.questionIndex = index;
    this.validation = '';
    this.onQuestionProgress(this.request?.id ?? '', { index: index, drafts: this.drafts }, engage);
  }

  private update(draft: DesktopQuestionDraft, next: number): void {
    this.drafts = this.drafts.map((item: DesktopQuestionDraft, index: number): DesktopQuestionDraft =>
      index === this.questionIndex ? draft : item);
    this.save(next, true);
  }

  private select(question: DesktopQuestion, label: string): void {
    if (this.questionLocked()) { return; }
    const current = this.drafts[this.questionIndex];
    const selected = current?.selected ?? [];
    const next = question.multi || this.isLast() ? this.questionIndex : this.questionIndex + 1;
    this.update({
      id: question.id,
      selected: !question.multi ? [label] : selected.includes(label) ?
        selected.filter((item: string): boolean => item !== label) : [...selected, label],
      custom: question.multi ? current?.custom ?? '' : '', skipped: false
    }, next);
  }

  private updateText(question: DesktopQuestion, text: string): void {
    if (this.questionLocked()) { return; }
    const draft = this.drafts[this.questionIndex];
    if (draft?.id !== question.id || draft.custom === text) { return; }
    this.update({ id: question.id, selected: question.multi ? this.drafts[this.questionIndex]?.selected ?? [] : [],
      custom: text, skipped: false }, this.questionIndex);
  }

  private customFocusId(): string {
    return `desktopQuestionCustom:${this.focusInstance}:${this.questionIndex}`;
  }

  private canFocusCustom(question: DesktopQuestion): boolean {
    const request = this.request;
    return this.mounted && !this.collapsed && !this.questionLocked() && request?.kind === 'question' &&
      request.planReview === undefined && !request.timed && question.custom && question.options.length === 0 &&
      question.id === request.questions[this.questionIndex]?.id && !this.focusedQuestions.has(this.questionIndex);
  }

  private focusCustom(question: DesktopQuestion): void {
    if (!this.canFocusCustom(question)) { return; }
    const target = this.customFocusId();
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (target !== this.customFocusId() || !this.canFocusCustom(question)) { return; }
      try { this.getUIContext().getFocusController().requestFocus(target); } catch (_) {}
    }));
  }

  private customKey(question: DesktopQuestion, event: KeyEvent): boolean {
    const code = event.keyCode;
    if (code !== KeyCode.KEYCODE_ENTER && code !== KeyCode.KEYCODE_NUMPAD_ENTER) { return false; }
    const identity = `${event.deviceId}:${code}`;
    if (event.type === KeyType.Up || event.type === KeyType.CANCEL) {
      this.customEnterPresses.delete(identity);
      return false;
    }
    if (event.type !== KeyType.Down) { return false; }
    if (this.composingCustom) {
      // Let the IME commit, then keep repeats of this physical key local until release.
      this.customEnterPresses.add(identity);
      return false;
    }
    if (this.customEnterPresses.has(identity)) { return true; }
    this.customEnterPresses.add(identity);
    if (!this.canEditCustom(question)) { return true; }
    if (event.getModifierKeyState?.(['Shift']) === true) { this.insertLineBreak(question); }
    else { this.continueCustom(question); }
    return true;
  }

  private canEditCustom(question: DesktopQuestion): boolean {
    return !this.questionLocked() && !this.collapsed && question.custom &&
      this.request?.questions[this.questionIndex]?.id === question.id;
  }

  private continueCustom(question: DesktopQuestion): void {
    if (!this.canEditCustom(question)) { return; }
    if (this.answered(this.drafts[this.questionIndex])) { this.nextQuestion(); }
    else { this.validation = 'unanswered'; }
  }

  private customSubmitted(question: DesktopQuestion, event?: SubmitEvent): void {
    event?.keepEditableState();
    if (!this.composingCustom && this.customEnterPresses.size === 0) { this.continueCustom(question); }
  }

  private insertLineBreak(question: DesktopQuestion): void {
    const text = this.drafts[this.questionIndex]?.custom ?? '';
    const range = this.customController.getSelection();
    const caret = this.customController.getCaretOffset()?.index ?? text.length;
    const first = range?.start ?? caret;
    const last = range?.end ?? caret;
    const start = Math.max(0, Math.min(text.length, first, last));
    const end = Math.max(start, Math.min(text.length, Math.max(first, last)));
    if (start < end) { this.customController.deleteText({ start: start, end: end }); }
    const offset = this.customController.addText('\n', { offset: start });
    if (offset >= 0) {
      this.customController.caretPosition(offset);
      this.updateText(question, text.slice(0, start) + '\n' + text.slice(end));
    }
  }

  private nextQuestion(): void {
    if (this.questionLocked()) { return; }
    if (this.isLast()) { this.submit(); }
    else { this.save(this.questionIndex + 1); }
  }

  private resetOptionKey(): void {
    this.optionKeyCode = -1;
    this.optionKeyDevice = -1;
    this.optionKeyTarget = '';
  }

  private optionKey(question: DesktopQuestion, option: DesktopQuestionOption, index: number,
    code: number, type: KeyType, deviceId: number): boolean {
    const enter = code === KeyCode.KEYCODE_ENTER || code === KeyCode.KEYCODE_NUMPAD_ENTER;
    if (!enter && code !== KeyCode.KEYCODE_SPACE) { return false; }
    const samePress = this.optionKeyCode === code && this.optionKeyDevice === deviceId;
    if (type === KeyType.CANCEL) {
      if (samePress) { this.resetOptionKey(); }
      return true;
    }
    const target = `${this.request?.id ?? ''}:${this.questionIndex}:${question.id}:${index}`;
    if (type === KeyType.Down && this.optionKeyCode === -1 && !this.questionLocked()) {
      this.optionKeyCode = code;
      this.optionKeyDevice = deviceId;
      this.optionKeyTarget = target;
    } else if (type === KeyType.Up && samePress) {
      const active = this.optionKeyTarget === target && !this.questionLocked();
      this.resetOptionKey();
      if (active) {
        if (enter) { this.submit(); }
        else { this.select(question, option.label); }
      }
    }
    return true;
  }

  private skip(question: DesktopQuestion): void {
    if (this.questionLocked()) { return; }
    const last = this.isLast();
    this.update({ id: question.id, selected: [], custom: '', skipped: true },
      last ? this.questionIndex : this.questionIndex + 1);
    if (last) { this.submit(); }
  }

  private submit(): void {
    if (this.questionLocked()) { return; }
    const missing = this.drafts.findIndex((draft: DesktopQuestionDraft): boolean => !draft.skipped && !this.answered(draft));
    if (missing !== -1) {
      this.save(missing);
      this.validation = 'incomplete';
      return;
    }
    if (!this.questionCanSubmit()) {
      this.validation = 'unavailable';
      return;
    }
    this.validation = '';
    this.onAnswer(this.request?.id ?? '', this.drafts.map((draft: DesktopQuestionDraft): DesktopQuestionAnswer => ({
      id: draft.id, selected: draft.selected, custom: draft.custom.trim() || undefined
    })));
  }

  private toggleDetail(questionId: string, index: number): void {
    if (this.request?.questions[this.questionIndex]?.id !== questionId) { return; }
    this.expanded = this.expanded.includes(index) ? this.expanded.filter((item: number): boolean => item !== index) :
      [...this.expanded, index];
  }

  private copyToggleVisible(index: number): boolean {
    return this.clippedCopy.includes(index) || this.expanded.includes(index);
  }

  private measureCopy(questionId: string, index: number, text: string, width: number): void {
    if (this.request?.questions[this.questionIndex]?.id !== questionId || !Number.isFinite(width) || width <= 0) { return; }
    const prompt = index === QUESTION_PROMPT_DETAIL;
    const fontSize = prompt ? 16 : 12;
    const fontWeight = prompt ? FontWeight.Medium : FontWeight.Normal;
    const lines = prompt ? 3 : 2;
    let clipped = true;
    try {
      const measure = this.getUIContext().getMeasureUtils();
      const limited = measure.measureTextSize({ textContent: text, fontSize: fontSize, fontWeight: fontWeight,
        constraintWidth: width, maxLines: lines });
      const nextLine = measure.measureTextSize({ textContent: text, fontSize: fontSize, fontWeight: fontWeight,
        constraintWidth: width, maxLines: lines + 1 });
      const limitedHeight = Number(limited.height);
      const nextHeight = Number(nextLine.height);
      clipped = !Number.isFinite(limitedHeight) || !Number.isFinite(nextHeight) || nextHeight - limitedHeight > 1;
    } catch (_) {}
    if (this.clippedCopy.includes(index) === clipped) { return; }
    this.clippedCopy = clipped ? [...this.clippedCopy, index] :
      this.clippedCopy.filter((value: number): boolean => value !== index);
  }

  private waitSeconds(): number {
    const remaining = this.request?.waitPausedMs ?? ((this.request?.waitDeadline ?? 0) - this.now);
    return Math.max(0, Math.ceil(remaining / 1000));
  }

  private selected(label: string): boolean {
    return this.drafts[this.questionIndex]?.selected.includes(label) === true;
  }


  @Builder
  private IconButton(icon: Resource, size: number, label: Resource, id: string, enabled: boolean, lockWithQuestion: boolean,
    action: () => void, description: string = '') {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image(icon).width(size).height(size).supportSvg2(true).draggable(false).accessibilityLevel('no')
        .colorFilter($r('sys.color.font_secondary'))
    }.width(24).height(24).borderRadius(Radius.S).padding(0).key(id)
    .focusBox(desktopFocusBox()).focusOnTouch(false)
    .accessibilityText(label).accessibilityDescription(description)
    .enabled(enabled && (!lockWithQuestion || !this.questionLocked()))
    .onClick((): void => {
      if (!lockWithQuestion || !this.questionLocked()) { action(); }
    }).hoverEffect(HoverEffect.Auto)
  }

  @Builder
  private QuestionHeader(question: DesktopQuestion) {
    Row({ space: 6 }) {
      Column({ space: 5 }) {
        if (question.header) {
          Text(question.header).fontSize(Fs.MICRO).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontColor($r('sys.color.font_tertiary'))
        }
        if (this.collapsed) {
          Text(question.prompt).key('desktopQuestionCollapsedPrompt').fontSize(Fs.TITLE_S).lineHeight(22)
            .fontWeight(FontWeight.Medium).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (this.request?.continued) {
        Text($r('app.string.desktop_question_continued')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      } else if (this.request?.questionTimedOut) {
        Text($r('app.string.desktop_question_waiting_to_continue')).key('desktopQuestionWaitingToContinue')
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      } else if (this.request?.timed && this.request?.waitReady && this.request?.questionHeld) {
        Text($r('app.string.desktop_question_held')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      } else if (this.request?.waitPausedMs !== undefined || this.waitSeconds() > 0) {
        Text(this.request?.waitPausedMs !== undefined ? $r('app.string.desktop_question_paused', this.waitSeconds()) :
          $r('app.string.desktop_question_countdown', this.waitSeconds())).key('desktopQuestionCountdown').fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
        // QuestionComposer.tsx:658 `Button variant="outline"` md（wait.takeTime）：h36/r12/pad 0 14/0.5 border-l3/hover/disabled .4。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text($r('app.string.desktop_question_hold')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
            .fontColor($r('app.color.desktop_surface_label_primary'))
        }.key('desktopQuestionHold').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
          .backgroundColor(this.questionHoldHovered && !this.questionLocked() ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .enabled(!this.questionLocked()).opacity(this.questionLocked() ? 0.4 : 1)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((hovered: boolean): void => { this.questionHoldHovered = hovered; })
          .onClick((): void => { this.onQuestionHold(this.request?.id ?? ''); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      }
      this.IconButton(this.collapsed ? $r('app.media.dsh_queue_chevron_up_outline') :
        $r('app.media.dsh_queue_chevron_down_outline'), 18, this.collapsed ? $r('app.string.desktop_question_expand_card') :
        $r('app.string.desktop_question_collapse_card'), 'desktopQuestionCollapse', true, true,
        (): void => {
          if (!this.collapsed) {
            this.releaseAnswerFocus();
            this.customFocused = false;
            this.resetOptionKey();
          }
          this.collapsed = !this.collapsed;
        })
      this.IconButton($r('app.media.dsh_dock_close'), 15, this.request?.callId ? $r('app.string.desktop_question_hide') :
        $r('app.string.desktop_question_cancel'), 'desktopQuestionClose', true, true,
        (): void => { this.onQuestionClose(this.request?.id ?? ''); })
    }.width('100%').alignItems(VerticalAlign.Top)
    .padding({ left: QUESTION_HEADER_LEFT, right: QUESTION_HEADER_RIGHT, top: QUESTION_HEADER_TOP,
      bottom: this.collapsed ? QUESTION_HEADER_COLLAPSED_BOTTOM : 0 })
    .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
      const height = Number(size.height);
      if (Number.isFinite(height) && height > 0) { this.questionHeaderHeight = height; }
    })
  }

  @Builder
  private ChoiceCheckbox(checked: boolean) {
    Stack({ alignContent: Alignment.Center }) {
      Stack() {}
        .width(14).height(14).borderRadius(DESKTOP_RADIUS_XS)
        .backgroundColor(checked ? $r('sys.color.font_primary') : Color.Transparent)
        .border({ width: 0.5, color: checked ? $r('sys.color.font_primary') : $r('app.color.workspace_border') })
      if (checked) {
        Image($r('app.media.dsh_dock_check_inverse')).width(12).height(12).supportSvg2(true).draggable(false)
      }
    }.width(20).height(20).margin({ top: 2 }).accessibilityLevel('no')
  }

  @Builder
  private Choice(question: DesktopQuestion, option: DesktopQuestionOption, index: number) {
    Stack({ alignContent: Alignment.BottomEnd }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 8 }) {
          if (question.multi) {
            this.ChoiceCheckbox(this.selected(option.label))
          } else {
            Text(String(index + 1)).key('desktopQuestionOptionNumber-' + index)
              .width(20).height(20).margin({ top: 2 }).textAlign(TextAlign.Center)
              .fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium).lineHeight(18).fontColor($r('sys.color.font_secondary'))
              .borderRadius(DESKTOP_RADIUS_XS).backgroundColor($r('app.color.composer_selector_fill')).accessibilityLevel('no')
          }
          Column({ space: 2 }) {
            Row({ space: 6 }) {
              Text(option.caption).fontSize(Fs.SECONDARY).lineHeight(24).fontWeight(FontWeight.Medium)
                .fontColor($r('sys.color.font_primary'))
              if (option.recommended) {
                // 「推荐」是 11/18·600 的小徽标：0 4 内距、r4（--dsw-radius-xs = 4）、浅蓝底、品牌字（QuestionComposer.module.css:366-374）。
                Text($r('app.string.desktop_question_recommended')).fontSize(Fs.MICRO).lineHeight(18)
                  .fontWeight(600).fontColor($r('app.color.desktop_reference_text'))
                  .padding({ left: 4, right: 4 }).borderRadius(Radius.XS)
                  .backgroundColor($r('app.color.desktop_question_recommend_fill'))
              }
            }
            if (option.detail.trim()) {
              Text(option.detail).fontSize(Fs.CAPTION).width('100%').fontColor($r('sys.color.font_secondary'))
                .maxLines(this.expanded.includes(index) ? 1000 : 2).textOverflow({ overflow: TextOverflow.Ellipsis })
                .padding({ right: this.clippedCopy.includes(index) && !this.expanded.includes(index) ? QUESTION_COPY_INSET : 0,
                  bottom: this.expanded.includes(index) ? QUESTION_COPY_TOGGLE_WIDTH : 0 })
                .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
                  this.measureCopy(question.id, index, option.detail, Number(size.width));
                })
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }.width('100%').alignItems(VerticalAlign.Top)
      }
      .width('100%').padding({ left: 8, right: 12, top: 8, bottom: 8 }).borderRadius(Radius.M)
      .key('desktopQuestionOption-' + index)
      .backgroundColor(!question.multi && this.selected(option.label) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .border({ width: 0.5, color: !question.multi && this.selected(option.label) ?
        $r('app.color.desktop_hairline_l2') : Color.Transparent })
      .accessibilityText(option.caption).accessibilityDescription(option.detail.trim() ? option.detail : '')
      .accessibilityRole(question.multi ? AccessibilityRoleType.CHECKBOX : AccessibilityRoleType.RADIO)
      .accessibilityChecked(this.selected(option.label)).enabled(!this.questionLocked())
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onBlur((): void => { this.resetOptionKey(); })
      .onKeyEvent((event: KeyEvent): boolean =>
        this.optionKey(question, option, index, event.keyCode, event.type, event.deviceId))
      .onClick((event: ClickEvent): void => {
        if (event.source !== SourceType.KEY) { this.select(question, option.label); }
      }).hoverEffect(HoverEffect.Auto)
      if (option.detail.trim() && this.copyToggleVisible(index)) {
        this.DetailToggle(question.id, index, 'desktopQuestionOptionDetail-' + index, option.detail)
      }
    }.width('100%')
  }

  @Builder
  private DetailToggle(questionId: string, index: number, keyName: string, description: string) {
    this.IconButton(this.expanded.includes(index) ? $r('app.media.dsh_queue_chevron_up_outline') :
      $r('app.media.dsh_queue_chevron_down_outline'), 14, this.expanded.includes(index) ?
      $r('app.string.desktop_question_collapse') : $r('app.string.desktop_question_expand'), keyName,
      true, false, (): void => { this.toggleDetail(questionId, index); }, description)
  }

  private customHighlighted(question: DesktopQuestion): boolean {
    const draft = this.drafts[this.questionIndex];
    return (draft?.custom ?? '').length > 0 ||
      (this.customFocused && (question.multi || (draft?.selected.length ?? 0) === 0));
  }

  private customBorder(question: DesktopQuestion): ResourceColor {
    if (question.options.length === 0) {
      return this.customFocused ? $r('app.color.desktop_reference_text') : $r('app.color.workspace_border');
    }
    return this.customHighlighted(question) ? $r('app.color.workspace_border') : Color.Transparent;
  }

  @Builder
  private CustomAnswer(question: DesktopQuestion) {
    Row({ space: 8 }) {
      if (question.options.length > 0) {
        if (question.multi) {
          this.ChoiceCheckbox((this.drafts[this.questionIndex]?.custom ?? '').length > 0)
        } else {
          Stack({ alignContent: Alignment.Center }) {
            Image($r('app.media.dsh_dock_edit')).width(12).height(12).supportSvg2(true).draggable(false)
          }.key('desktopQuestionCustomEdit').width(20).height(20).margin({ top: 2 })
            .borderRadius(DESKTOP_RADIUS_XS).backgroundColor($r('app.color.workspace_action')).accessibilityLevel('no')
        }
      }
      TextArea({ text: this.drafts[this.questionIndex]?.custom ?? '',
        placeholder: $r('app.string.desktop_question_input'), controller: this.customController })
        .layoutWeight(1).constraintSize({ minHeight: question.options.length > 0 ? 24 : 48, maxHeight: 144 })
        .padding(0).backgroundColor(Color.Transparent).fontSize(Fs.SECONDARY).lineHeight(24)
        .key('desktopQuestionCustom').id(this.customFocusId()).enabled(!this.questionLocked())
        // QuestionComposer.tsx:176-185,636：textarea 属于问题标题 aria-labelledby 组。
        .accessibilityText($r('app.string.desktop_question_input'))
        .accessibilityDescription(this.request?.questions[this.questionIndex]?.prompt ?? question.prompt)
        .enterKeyType(this.isLast() ? EnterKeyType.Send : EnterKeyType.Next)
        .onAppear((): void => { this.focusCustom(question); })
        .onFocus((): void => {
          this.customFocused = true;
          if (question.options.length === 0) { this.focusedQuestions.add(this.questionIndex); }
        })
        .onChange((value: string, preview?: PreviewText): void => {
          this.composingCustom = (preview?.value ?? '').length > 0;
          if (!this.composingCustom) { this.updateText(question, value); }
        })
        .onBlur((): void => {
          this.customFocused = false;
          this.composingCustom = false;
          this.customEnterPresses.clear();
        })
        .onKeyPreIme((event: KeyEvent): boolean => this.customKey(question, event))
        .onSubmit((_key: EnterKeyType, event?: SubmitEvent): void => this.customSubmitted(question, event))
    }.key(question.options.length > 0 ? 'desktopQuestionCustomInline' : 'desktopQuestionCustomBlock')
      .width('100%').alignItems(VerticalAlign.Top).padding({ left: 8, right: 12, top: 8, bottom: 8 })
      .borderRadius(Radius.M).backgroundColor(question.options.length === 0 ? $r('app.color.workspace_canvas') :
        this.customHighlighted(question) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .border({ width: 0.5, color: this.customBorder(question) })
  }

  @Builder
  private Question(question: DesktopQuestion) {
    this.QuestionHeader(question)
    if (!this.collapsed) {
      Scroll() {
        Column() {
          // 标题块 24 侧距 + 5 上距，与头部的 24 左 inset 对齐（QuestionComposer.module.css:116-121）。
          Stack({ alignContent: Alignment.BottomEnd }) {
            Text(question.prompt).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).width('100%')
              .key('desktopQuestionPromptCopy')
              .maxLines(this.expanded.includes(QUESTION_PROMPT_DETAIL) ? 1000 : 3)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .padding({ right: this.clippedCopy.includes(QUESTION_PROMPT_DETAIL) &&
                !this.expanded.includes(QUESTION_PROMPT_DETAIL) ? QUESTION_COPY_INSET : 0,
                bottom: this.expanded.includes(QUESTION_PROMPT_DETAIL) ? QUESTION_COPY_TOGGLE_WIDTH : 0 })
              .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
                this.measureCopy(question.id, QUESTION_PROMPT_DETAIL, question.prompt, Number(size.width));
              })
              .copyOption(CopyOptions.InApp)
            if (this.copyToggleVisible(QUESTION_PROMPT_DETAIL)) {
              this.DetailToggle(question.id, QUESTION_PROMPT_DETAIL, 'desktopQuestionPromptDetail', question.prompt)
            }
          }.width('100%')
          .padding({ left: QUESTION_COPY_INSET_SIDE, right: QUESTION_COPY_INSET_SIDE, top: QUESTION_COPY_TOP })
          if (question.detail) {
            Column() {
              MarkdownRenderer({ text: question.detail, onLink: this.onLink, typography: this.typography })
            }.width('100%')
            .padding({ left: QUESTION_COPY_INSET_SIDE, right: QUESTION_COPY_INSET_SIDE, bottom: QUESTION_DETAIL_BOTTOM })
          }
          // 选项区 gap 1、padding 4·12、上距 8；自定义行随选项同宽收口（QuestionComposer.module.css:233-239）。
          Column({ space: QUESTION_OPTIONS_GAP }) {
            ForEach(question.options, (option: DesktopQuestionOption, index: number) => {
              this.Choice(question, option, index)
            }, (option: DesktopQuestionOption, index: number): string => question.id + ':' + option.label + ':' + index)
            if (question.custom) {
              this.CustomAnswer(question)
            }
          }.width('100%')
          .padding({ left: QUESTION_OPTIONS_SIDE, right: QUESTION_OPTIONS_SIDE,
            top: QUESTION_OPTIONS_PAD, bottom: QUESTION_OPTIONS_PAD })
          .margin({ top: QUESTION_OPTIONS_TOP })
        }.width('100%').alignItems(HorizontalAlign.Start)
      }.key('desktopQuestionAnswerSurface').initialOffset({ xOffset: 0, yOffset: 0 })
      .fadingEdge(true)
      .width('100%').constraintSize({ maxHeight: this.questionBodyMaxHeight() }).align(Alignment.TopStart)
      .onFocus((): void => { this.enterAnswerFocus(); }).onBlur((): void => { this.releaseAnswerFocus(); })
      Column({ space: QUESTION_CARD_GAP }) {
        if (this.validation === 'unanswered') {
          Text($r('app.string.desktop_question_unanswered')).key('desktopQuestionUnanswered')
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
        } else if (this.validation === 'incomplete') {
          Text($r('app.string.desktop_question_incomplete')).key('desktopQuestionIncomplete')
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
        } else if (this.validation === 'unavailable') {
          Text($r('app.string.desktop_question_unavailable')).key('desktopQuestionUnavailable')
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
        } else if (this.request?.questionError) {
          Text(this.request?.questionError ?? '').key('desktopQuestionError')
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
        }
        this.QuestionReceipt()
        this.QuestionFooter(question)
      }.width('100%').alignItems(HorizontalAlign.Start)
      .padding({ left: QUESTION_FOOTER_LEFT, right: QUESTION_FOOTER_RIGHT }).margin({ top: QUESTION_FOOTER_TOP })
      .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
        const height = Number(size.height);
        if (Number.isFinite(height) && height > 0) { this.questionFooterHeight = height; }
      })
    }
  }

  @Builder
  private QuestionReceipt() {
    if (this.request?.questionReceipt === 'resubmit') {
      Text($r('app.string.desktop_question_receipt_resubmit')).key('desktopQuestionResubmit')
        .width('100%').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
    } else if (this.request?.questionReceipt !== undefined) {
      Text(this.request?.questionReceipt === 'sending' ? $r('app.string.desktop_question_receipt_sending') :
        this.request?.questionReceipt === 'sent' ? $r('app.string.desktop_question_receipt_sent') :
        $r('app.string.desktop_question_receipt_confirming')).key('desktopQuestionReceipt')
        .width('100%').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
    }
  }

  @Builder
  private QuestionFooter(question: DesktopQuestion) {
    Row({ space: 6 }) {
      this.IconButton($r('app.media.dsh_browser_chevron_left_outline'), 14, $r('app.string.desktop_question_previous'),
        'desktopQuestionPrevious', this.questionIndex > 0, true,
        (): void => { this.save(this.questionIndex - 1); })
      Text(`${this.questionIndex + 1} / ${this.drafts.length}`).key('desktopQuestionPage')
        .fontSize(Fs.SECONDARY).lineHeight(24).fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
      this.IconButton($r('app.media.dsh_browser_chevron_right_outline'), 14, $r('app.string.desktop_question_next'),
        'desktopQuestionNext', !this.isLast(), true, (): void => { this.save(this.questionIndex + 1); })
      Blank()
      // QuestionComposer.tsx:850-852 `Button variant="outline"` md（skip）：h36/r12/pad 0 14/0.5 border-l3/hover/disabled .4。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Text($r('app.string.desktop_question_skip')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
          .fontColor($r('app.color.desktop_surface_label_primary'))
      }.key('desktopQuestionSkip').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
        .backgroundColor(this.questionSkipHovered && !this.questionLocked() ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        .enabled(!this.questionLocked()).opacity(this.questionLocked() ? 0.4 : 1)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onHover((hovered: boolean): void => { this.questionSkipHovered = hovered; })
        .onClick((): void => { this.skip(question); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      // QuestionComposer.tsx:853-861 `Button variant="primary"` md（next/submit）：label-primary 底、foreground 字、hover primary-hover、disabled .4。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Text(this.isLast() ? $r('app.string.desktop_question_submit') : $r('app.string.desktop_question_next'))
          .fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
      }.key('desktopQuestionContinue').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
        .backgroundColor(this.questionContinueHovered && this.questionContinueEnabled() ?
          $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
        .enabled(this.questionContinueEnabled()).opacity(this.questionContinueEnabled() ? 1 : 0.4)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onHover((hovered: boolean): void => { this.questionContinueHovered = hovered; })
        .onClick((): void => { this.nextQuestion(); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
    }.width('100%')
  }

  build() {
    Column() {
      if (this.request?.kind === 'approval') {
        // 原版审批卡（工厂 + detail 子槽）：只在第三方真实注册且精确绑定成立时占位。
        // 高度 0 / 未绑定时不占位、不吃命中，原生自绘卡继续承担（不降级、不遮挡）。
        if (this.pluginCompatible && this.pluginLaunchUrl.length > 0 && this.request.sessionId.length > 0) {
          DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_APPROVAL_CARD,
            sessionId: this.request.sessionId, pluginRequestKey: this.request.id, pluginCallId: this.request.callId,
            compact: true,
            onPluginContentHeight: (height: number): void => {
              if (this.pluginApprovalHeight !== height) { this.pluginApprovalHeight = height; }
            },
            onPluginBinding: (ready: boolean, expired: boolean, registered: boolean): void => {
              if (this.pluginApprovalReady !== ready) { this.pluginApprovalReady = ready; }
              if (this.pluginApprovalExpired !== expired) { this.pluginApprovalExpired = expired; }
              if (this.pluginApprovalRegistered !== registered) { this.pluginApprovalRegistered = registered; }
              if (!ready && this.pluginApprovalHeight !== 0) { this.pluginApprovalHeight = 0; }
            } })
            .width('100%').height(this.pluginApprovalHeight > 0 ? this.pluginApprovalHeight : 1)
            .accessibilityLevel(this.pluginApprovalReady ? 'auto' : 'no-hide-descendants')
        }
        if (!this.pluginApprovalReady) {
          DesktopApprovalCard({
            contentMaxWidth: this.contentMaxWidth,
            requestId: this.request.id, tool: this.request.tool, reason: this.request.reason,
            commandText: this.approvalCommand, codeFamily: this.typography?.codeFamily ?? 'monospace',
            submitting: this.request.approvalSubmitting === true, onDecision: this.onDecision
          })
        }
        if (this.request.approvalError) {
          Text(this.request.approvalError ?? '').key('desktopApprovalError')
            .width('100%').padding({ left: 12, right: 12, top: 6 }).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
        }
      } else if (this.request?.applicationApproval !== undefined) {
        this.ApplicationApproval(this.request.applicationApproval)
      } else {
        Column({ space: QUESTION_CARD_GAP }) {
          if (this.request?.planReview !== undefined) {
            this.PlanReview()
          } else {
            ForEach(this.request?.questions.slice(this.questionIndex, this.questionIndex + 1) ?? [],
              (question: DesktopQuestion) => { this.Question(question) },
              (question: DesktopQuestion): string => `${this.questionIndex}:${question.id}`)
          }
        }.key(this.request?.planReview === undefined ? 'desktopQuestionCard' : 'desktopPlanReviewFrame')
          // QuestionComposer.module.css:24-26 / PlanReviewPanel.module.css:16-20：卡片零内距、border:0，
          // 底色 specific-input-major（= desktop_surface_layer2，亮 #FFFFFF / 暗 #2C2C2E），
          // 描边由 elevation-panel 阴影承担；Question 卡底 10 由自身保留，PlanReview 由 footer 底距承担。
          .padding({ bottom: this.request?.planReview === undefined ? QUESTION_CARD_BOTTOM : 0 })
          .width('100%').alignItems(HorizontalAlign.Start)
          .borderRadius(Radius.XL).backgroundColor($r('app.color.desktop_surface_layer2'))
          .shadow(ShadowStyle.OUTER_DEFAULT_MD).clip(true)
      }
    }.width('100%').constraintSize({ maxWidth: this.contentMaxWidth })
  }
}
