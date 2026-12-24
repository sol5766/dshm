import { accessibility } from '@kit.AccessibilityKit';
import { followSessionAddress, followSubagentAddress, Fs, Radius } from 'appstate';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { DESKTOP_PLAN_INVALID_ADDRESS, DESKTOP_PLAN_NOT_FOUND, desktopSubmittedPlanTitle, readDesktopPlan } from './DesktopPlan';
import { desktopFocusBox } from './DesktopFocus';
import { RemoteFailure } from 'connection';
import type { DesktopPlanDocument } from './DesktopPlan';
import type { DesktopSubagentEntry } from './DesktopSubagents';
import type { DesktopHostActions } from './DesktopHostActions';

@Component
export struct DesktopPlanPreviewPane {
  host?: DesktopHostActions;
  @Prop @Watch('loadPlan') sessionId: string = '';
  @Prop @Watch('loadPlan') child?: DesktopSubagentEntry = undefined;
  @Prop @Watch('loadPlan') document: DesktopPlanDocument | undefined = undefined;
  @Prop @Watch('loadPlan') shown: boolean = false;
  @Prop compact: boolean = false;
  @Prop keyboardLinkScope: string = '';
  onRecoveredTitle: (owner: string, document: DesktopPlanDocument, title: string) => void = () => {};

  @State private markdown: string = '';
  @State private loading: boolean = false;
  @State private failure?: RemoteFailure = undefined;
  private loadedKey: string = '';
  private loadedHost?: DesktopHostActions;
  private revision: number = 0;
  /** 最近一次已播报的预览状态文案，避免同一文案重复播报。 */
  private announcedState: string = '';

  private resString(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  private failureMessage(): string {
    let message = this.resString($r('app.string.desktop_plan_preview_failed'));
    if (this.failure?.message || !this.canRetry()) {
      const line = this.failureLine();
      const detail = typeof line === 'string' ? line : this.resString(line);
      if (detail.length > 0) { message = message + ' ' + detail; }
    }
    return message;
  }

  /** PlanPreview.tsx:29 `<div role="status">`：失败 / 失效 / 不可用进入时播报一次（不打断当前播报）。 */
  private syncPlanAnnouncement(): void {
    let message = '';
    if (this.failure !== undefined) {
      message = this.failureMessage();
    } else if (!this.loading && this.markdown === '' && this.shown) {
      message = this.resString(this.document?.reviewKey && !this.document?.callId ?
        $r('app.string.desktop_plan_preview_expired') : $r('app.string.desktop_plan_preview_unavailable'));
    }
    if (message === this.announcedState) { return; }
    this.announcedState = message;
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  aboutToAppear(): void { this.loadPlan(); }
  aboutToDisappear(): void { this.revision++; }

  private documentKey(): string {
    const document = this.document;
    const sessionId = this.sessionId;
    if (document === undefined || !sessionId) { return ''; }
    const child = this.child?.id === sessionId ? this.child : undefined;
    if (document.callId) {
      return JSON.stringify([sessionId, child?.parentId, child?.mode, document.callId, document.sequence,
        !!document.markdown]);
    }
    return JSON.stringify([sessionId, child?.parentId, child?.mode, document.reviewKey, document.markdown]);
  }

  private async loadPlan(): Promise<void> {
    const key = this.documentKey();
    const host = this.host;
    if (this.loadedKey === key && this.loadedHost === host) { return; }
    const revision = ++this.revision;
    this.loadedKey = '';
    this.loadedHost = undefined;
    const document = this.document;
    if (!this.shown) { return; }
    this.markdown = key ? (document?.markdown ?? '') : '';
    this.loading = false;
    this.failure = undefined;
    if (document === undefined || !key) {
      this.syncPlanAnnouncement();
      return;
    }
    this.loadedKey = key;
    this.loadedHost = host;
    this.loading = !document.markdown && !!document.callId && host !== undefined;
    if (this.loading) { this.announcedState = ''; }
    this.syncPlanAnnouncement();
    if (!this.loading || host === undefined) { return; }
    const sessionId = this.sessionId;
    const child = this.child?.id === sessionId ? this.child : undefined;
    const address = child === undefined ? followSessionAddress(sessionId) : followSubagentAddress(child.parentId, child.id, child.mode);
    const isCurrent = (): boolean => revision === this.revision && this.host === host && this.documentKey() === key;
    const result = await readDesktopPlan(host, address, document, isCurrent);
    if (!isCurrent()) { return; }
    this.loading = false;
    const value = result.value;
    if (!result.ok || typeof value !== 'string') {
      this.failure = result.error ?? RemoteFailure.parse('');
      this.syncPlanAnnouncement();
      return;
    }
    this.markdown = value;
    this.syncPlanAnnouncement();
    const title = desktopSubmittedPlanTitle(value);
    if (title !== undefined) { this.onRecoveredTitle(sessionId, document, title); }
  }

  private failureLine(): ResourceStr {
    const failure = this.failure;
    if (failure?.code === DESKTOP_PLAN_INVALID_ADDRESS) { return $r('app.string.desktop_plan_preview_invalid_address'); }
    if (failure?.code === DESKTOP_PLAN_NOT_FOUND) { return $r('app.string.desktop_plan_preview_not_found'); }
    return failure?.message ?? '';
  }

  private canRetry(): boolean {
    const failure = this.failure;
    return failure !== undefined && failure.code !== DESKTOP_PLAN_INVALID_ADDRESS && failure.code !== DESKTOP_PLAN_NOT_FOUND;
  }

  private retry(): void {
    if (!this.canRetry()) { return; }
    this.loadedKey = '';
    this.loadPlan();
  }

  build() {
    Column() {
      if (this.loading) {
        LoadingProgress().width(24).height(24).margin(12).color($r('sys.color.font_tertiary'))
          .key('desktopPlanPreviewLoading').id('desktopPlanPreviewLoading')
          .accessibilityText($r('app.string.desktop_plan_preview_loading'))
      } else if (this.failure !== undefined) {
        Column({ space: 6 }) {
          Text($r('app.string.desktop_plan_preview_failed')).fontSize(Fs.COMPACT)
            .key('desktopPlanPreviewFailure').id('desktopPlanPreviewFailure')
          if (this.failure?.message || !this.canRetry()) {
            Text(this.failureLine()).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
              .key('desktopPlanPreviewFailureDetail').id('desktopPlanPreviewFailureDetail')
          }
          if (this.canRetry()) {
            Button($r('app.string.desktop_plan_preview_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopPlanPreviewRetry').id('desktopPlanPreviewRetry')
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.retry(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(12)
      } else if (!this.markdown) {
        Text(this.document?.reviewKey && !this.document?.callId ? $r('app.string.desktop_plan_preview_expired') :
          $r('app.string.desktop_plan_preview_unavailable')).fontSize(Fs.COMPACT).padding(12)
          .key('desktopPlanPreviewUnavailable').id('desktopPlanPreviewUnavailable')
      } else {
        Scroll() {
          Column() {
            MarkdownRenderer({ text: this.markdown, previewLinkFocusScope: this.shown ? this.keyboardLinkScope : '' })
          }
          .width('100%').padding({ top: this.compact ? 16 : 20, bottom: this.compact ? 32 : 40,
            left: this.compact ? 18 : 24, right: this.compact ? 18 : 24 }).alignItems(HorizontalAlign.Start)
        }
        .fadingEdge(true)
        .key('desktopPlanPreviewDocument').width('100%').layoutWeight(1).align(Alignment.TopStart)
      }
    }
    .width('100%').height('100%').backgroundColor($r('app.color.workspace_canvas'))
  }
}
