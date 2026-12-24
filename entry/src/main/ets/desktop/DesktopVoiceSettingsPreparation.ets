import { controlMaterial } from 'platform';
import { accessibility } from '@kit.AccessibilityKit';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from './DesktopMenuOptions';
import type { DesktopVoicePreparationFailure, DesktopVoicePreparationStep, DesktopVoiceProvider } from './DesktopVoiceSettingsModel';
import type { DesktopHostActions } from './DesktopHostActions';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

function stepLabel(kind: string, name: string): ResourceStr {
  switch (kind) {
    case 'check': return $r('app.string.desktop_voice_step_check');
    case 'model': return $r('app.string.desktop_voice_step_model');
    case 'vad': return $r('app.string.desktop_voice_step_vad');
    case 'verify': return $r('app.string.desktop_voice_step_verify');
    case 'load': return $r('app.string.desktop_voice_step_load', name);
    default: return kind;
  }
}

function stepStatus(status: string): ResourceStr {
  switch (status) {
    case 'pending': return $r('app.string.desktop_voice_step_pending');
    case 'running': return $r('app.string.desktop_voice_step_running');
    case 'complete': return $r('app.string.desktop_voice_step_complete');
    case 'failed': return $r('app.string.desktop_voice_preparation_failed');
    case 'cancelled': return $r('app.string.desktop_voice_step_cancelled');
    default: return status;
  }
}

function downloadFailure(download: DesktopVoicePreparationFailure): Resource {
  switch (download.reason) {
    case 'network': return $r('app.string.desktop_voice_download_network', download.resource);
    case 'dns': return $r('app.string.desktop_voice_download_dns', download.resource);
    case 'timeout': return $r('app.string.desktop_voice_download_timeout', download.resource);
    case 'certificate': return $r('app.string.desktop_voice_download_certificate', download.resource);
    case 'http': return $r('app.string.desktop_voice_download_http', download.resource, download.status.toString());
    case 'integrity': return $r('app.string.desktop_voice_download_integrity', download.resource);
    case 'storage': return $r('app.string.desktop_voice_download_storage', download.resource);
    default: return $r('app.string.desktop_voice_download_unknown', download.resource);
  }
}

function sourceLabel(source: string): ResourceStr {
  if (source === 'https://huggingface.co') { return 'Hugging Face'; }
  if (source === 'https://hf-mirror.com') { return $r('app.string.desktop_voice_source_mirror'); }
  return source || $r('app.string.desktop_voice_source_auto');
}

@Component
export struct DesktopVoiceSettingsPreparation {
  host?: DesktopHostActions;
  @Prop @Watch('updateClock') provider?: DesktopVoiceProvider = undefined;
  @Prop connected: boolean = false;
  onChange: () => void = (): void => {};
  @State private showSteps: boolean = false;
  @State private source: string = '';
  @State private working: boolean = false;
  @State @Watch('problemChanged') private problem: ResourceStr = '';
  @State private clock: number = 0;
  private clockTimer: number = -1;
  private mounted: boolean = false;
  private lastProblem: string = '';

  aboutToAppear(): void {
    this.mounted = true;
    this.updateClock();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    clearInterval(this.clockTimer);
    this.clockTimer = -1;
    this.lastProblem = '';
  }

  /** 准备失败错误单次动态播报（SDK 无 live region，用官方 announce 事件）。 */
  private problemChanged(): void {
    if (this.problem === '') { this.lastProblem = ''; return; }
    const key = typeof this.problem === 'string' ? 's:' + this.problem : 'r:' + String(this.problem.id);
    if (key === this.lastProblem) { return; }
    this.lastProblem = key;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof this.problem === 'string') { event.textAnnouncedForAccessibility = this.problem; }
      else { event.textResourceAnnouncedForAccessibility = this.problem; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private phase(): string { return this.provider?.preparation.phase ?? ''; }

  private canPrepare(): boolean { return ['unprepared', 'failed', 'cancelled'].includes(this.phase()); }

  private canCancel(): boolean { return ['checking', 'downloading', 'loading', 'cancelling'].includes(this.phase()); }

  private startedAt(): number {
    const state = this.provider?.preparation;
    return state?.steps.find((step: DesktopVoicePreparationStep): boolean => step.status === 'running')?.startedAt ||
      state?.startedAt || 0;
  }

  private updateClock(): void {
    const running = this.mounted && (this.canCancel() || this.phase() === 'waking') && this.startedAt() > 0;
    if (running && this.clockTimer < 0) {
      this.clock = Date.now();
      this.clockTimer = setInterval((): void => { this.clock = Date.now(); }, 1000);
    } else if (!running && this.clockTimer >= 0) {
      clearInterval(this.clockTimer);
      this.clockTimer = -1;
    }
  }

  private selectedSource(): string {
    const sources = this.provider?.downloadSources ?? [];
    if (sources.includes(this.source)) { return this.source; }
    return sources.length === 1 ? sources[0] : '';
  }

  private sourceChoices(): DesktopSettingsChoiceItem[] {
    const source = this.selectedSource();
    const choices: DesktopSettingsChoiceItem[] = [{
      key: 'desktopVoiceSource-auto', label: sourceLabel(''), selected: !source,
      action: (): void => { this.source = ''; }
    }];
    for (const url of this.provider?.downloadSources ?? []) {
      choices.push({ key: 'desktopVoiceSource-' + url, label: sourceLabel(url), selected: url === source,
        action: (): void => { this.source = url; } });
    }
    return choices;
  }

  private summary(): ResourceStr {
    if (!this.connected) { return $r('app.string.desktop_voice_reconnecting'); }
    const runningStep = this.provider?.preparation.steps.find((step: DesktopVoicePreparationStep): boolean =>
      step.status === 'running');
    if (runningStep !== undefined) { return stepLabel(runningStep.kind, this.provider?.name ?? ''); }
    switch (this.phase()) {
      case 'unprepared': return $r('app.string.desktop_voice_unprepared');
      case 'checking': return $r('app.string.desktop_voice_step_check');
      case 'downloading': return $r('app.string.desktop_voice_downloading');
      case 'loading': return stepLabel('load', this.provider?.name ?? '');
      case 'waking': return $r('app.string.desktop_voice_waking');
      case 'ready': return this.provider?.location === 'cloud' ? $r('app.string.desktop_voice_cloud_ready') :
        $r('app.string.desktop_voice_local_ready');
      case 'standby': return $r('app.string.desktop_voice_standby');
      case 'failed': return $r('app.string.desktop_voice_preparation_failed');
      case 'cancelled': return $r('app.string.desktop_voice_preparation_cancelled');
      case 'cancelling': return $r('app.string.desktop_voice_cancelling');
      default: return $r('app.string.desktop_voice_catalog_failed');
    }
  }

  private async run(cancel: boolean): Promise<void> {
    const provider = this.provider;
    if (!this.connected || this.working || provider === undefined || this.host === undefined) { return; }
    if (cancel ? !this.canCancel() || this.phase() === 'cancelling' : !this.canPrepare()) { return; }
    this.working = true;
    this.problem = '';
    const source = this.selectedSource();
    const arguments_: Record<string, Object> = { 'providerId': provider.id };
    if (!cancel && source) {
      const options: Record<string, Object> = { 'downloadSource': source };
      arguments_['options'] = options;
    }
    try {
      const result = await this.host.call(cancel ? 'speech/cancelPreparation' : 'speech/prepare', arguments_);
      if (this.mounted) {
        if (result.ok) { this.onChange(); }
        else { this.problem = result.error?.message || $r('app.string.desktop_voice_preparation_failed'); }
      }
    } catch (_) {
      if (this.mounted) { this.problem = $r('app.string.desktop_voice_preparation_failed'); }
    } finally {
      if (this.mounted) { this.working = false; }
    }
  }

  @Builder
  private SourcePicker() {
    Row({ space: 12 }) {
      Text($r('app.string.desktop_voice_download_source')).fontSize(Fs.COMPACT).layoutWeight(1)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Row({ space: 8 }) {
          Text(sourceLabel(this.selectedSource())).fontSize(Fs.COMPACT).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
            .supportSvg2(true).accessibilityLevel('no')
        }
      }.height(34).constraintSize({ maxWidth: 250 }).borderRadius(Radius.S).systemMaterial(controlMaterial())
        .key('desktopVoicePreparationSource-' + (this.provider?.id ?? ''))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityDescription($r('app.string.desktop_voice_download_source'))
        .enabled(this.connected && !this.working && (this.provider?.downloadSources.length ?? 0) > 1)
        .bindMenu(desktopSettingsChoiceMenu(this.sourceChoices()), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
    }.width('100%')
    Text(this.selectedSource() ? $r('app.string.desktop_voice_source_manual_help') :
      $r('app.string.desktop_voice_source_auto_help')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
  }

  @Builder
  private Steps() {
    ForEach(this.provider?.preparation.steps ?? [], (step: DesktopVoicePreparationStep): void => {
      Row({ space: 8 }) {
        Text(stepLabel(step.kind, this.provider?.name ?? '')).fontSize(Fs.COMPACT).layoutWeight(1)
        Text(stepStatus(step.status)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }.width('100%').padding({ left: 14 })
        .key('desktopVoicePreparationStep-' + (this.provider?.id ?? '') + '-' + step.kind)
    }, (step: DesktopVoicePreparationStep): string => step.kind + ':' + step.status + ':' + step.startedAt)
  }

  @Builder
  private DownloadDetails() {
    if (this.phase() === 'downloading') {
      if ((this.provider?.preparation.totalBytes ?? 0) > 0) {
        Progress({ value: Math.min(this.provider?.preparation.completedBytes ?? 0, this.provider?.preparation.totalBytes ?? 0),
          total: this.provider?.preparation.totalBytes ?? 1, type: ProgressType.Linear })
          .width('100%').color($r('app.color.desktop_state_business_primary')).key('desktopVoiceDownloadProgress-' + (this.provider?.id ?? ''))
        Text($r('app.string.desktop_voice_download_bytes',
          ((this.provider?.preparation.completedBytes ?? 0) / 1000000).toFixed(1),
          ((this.provider?.preparation.totalBytes ?? 0) / 1000000).toFixed(1)))
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      } else {
        Text($r('app.string.desktop_voice_download_received',
          ((this.provider?.preparation.completedBytes ?? 0) / 1000000).toFixed(1)))
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
      if (this.provider?.preparation.resource) {
        Text(this.provider?.preparation.resource ?? '').fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
    } else if ((this.canCancel() || this.phase() === 'waking') && this.startedAt() > 0) {
      Text($r('app.string.desktop_voice_elapsed', Math.max(0, Math.floor((this.clock - this.startedAt()) / 1000))))
        .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
    }
  }

  @Builder
  private Estimates(provider: DesktopVoiceProvider) {
    Text($r('app.string.desktop_voice_setup_estimate',
      ((provider.estimate?.diskBytes ?? 0) / 1000000000).toString(),
      ((provider.estimate?.memoryBytes ?? 0) / 1000000000).toString(),
      (provider.estimate?.minimumMinutes ?? 0).toString(), (provider.estimate?.maximumMinutes ?? 0).toString()))
      .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
  }

  @Builder
  private Failure(download?: DesktopVoicePreparationFailure) {
    if (download !== undefined) {
      Text(downloadFailure(download)).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))
      if (download.source) {
        Text($r('app.string.desktop_voice_source_detail', download.source)).fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
      }
      if (download.code) {
        Text($r('app.string.desktop_voice_download_code', download.code)).fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
      }
    } else if (this.provider?.preparation.message) {
      Text(this.provider?.preparation.message ?? '').fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))
    }
  }

  build() {
    // R56 R2-06：WebUI VoiceInput.module.css:12 `.preparation` gap10 / padding14 / margin12 0 / r10 / 0.5 border-l1。
    Column({ space: 10 }) {
      Text(this.provider?.name ?? '').fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
      if (this.phase() === 'unprepared' && this.provider !== undefined && this.provider.estimate !== undefined) {
        this.Estimates(this.provider)
      }
      Row({ space: 8 }) {
        Text(this.summary()).key('desktopVoiceProviderStatus-' + (this.provider?.id ?? '')).fontSize(Fs.COMPACT)
          .fontColor($r('sys.color.font_secondary')).layoutWeight(1)
        if ((this.provider?.preparation.steps.length ?? 0) > 0) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image(this.showSteps ? $r('app.media.dsh_queue_chevron_up_outline') :
              $r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
              .accessibilityLevel('no')
          }.width(34).height(30).borderRadius(Radius.S).accessibilityText($r('app.string.desktop_voice_preparation_steps'))
            .accessibilityDescription(this.showSteps ? $r('app.string.desktop_voice_preparation_steps_collapse') :
              $r('app.string.desktop_voice_preparation_steps_expand'))
            .accessibilitySelected(this.showSteps)
            .key('desktopVoicePreparationSteps-' + (this.provider?.id ?? ''))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.showSteps = !this.showSteps; }).hoverEffect(HoverEffect.Auto)
        }
      }.width('100%')
      if (this.showSteps) { this.Steps() }
      this.DownloadDetails()
      if (this.phase() === 'failed') { this.Failure(this.provider?.preparation.download) }
      if (this.canPrepare()) {
        if ((this.provider?.downloadSources.length ?? 0) > 0) { this.SourcePicker() }
        Button(this.phase() === 'unprepared' ? $r('app.string.desktop_voice_prepare') :
          $r('app.string.desktop_voice_prepare_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopVoicePrepare-' + (this.provider?.id ?? '')).height(34).enabled(this.connected && !this.working)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.run(false); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.SECONDARY)
      } else if (this.canCancel()) {
        Button($r('app.string.desktop_voice_prepare_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopVoiceCancelPreparation-' + (this.provider?.id ?? '')).height(34)
          .enabled(this.connected && !this.working && this.phase() !== 'cancelling')
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.run(true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.SECONDARY)
      }
      if (this.problem !== '') {
        Text(this.problem).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(10) // token-exempt: WebUI .preparation r10，Radius 无 10 档
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
  }
}
