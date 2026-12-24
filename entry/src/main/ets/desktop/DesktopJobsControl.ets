import { accessibility } from '@kit.AccessibilityKit';
import { JobDot, jobDotState, jobElapsedMs, jobIsLive, orderedJobs, SessionJob, Fs, Radius } from 'appstate';
import { getArray, getBoolean, getNumber, getRecord, getString } from 'connection';
import { JOB_FOLLOW_ENDPOINT, JOB_KILL_ENDPOINT, JOB_LIST_ENDPOINT } from 'dshcompat';
import { copyText, dialogMaterial } from 'platform';
import { DesktopHostActions } from './DesktopHostActions';
import { formatDesktopJobOutput } from './DesktopJobOutputText';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

interface DesktopJob extends SessionJob {
  outputTotal: number;
  exitCode?: number;
}

interface DesktopJobsSectionState {
  cleared: string[];
  settledFold: number;
  liveMore: boolean;
  settledMore: boolean;
}

// 停止确认态底色：WebUI JobsSection.module.css:214-221 `.stopArmed`
// `color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent)`
// → desktop_state_error_background_armed（亮 #1FEC1313 / 暗 #1FF25A5A）。
const OUTPUT_LIMIT: number = 65536;
const FOLD_ROWS: number = 5;

function readJob(raw: Object): DesktopJob | undefined {
  const id = getString(raw, 'id') ?? '';
  const status = getString(raw, 'status') ?? '';
  if (!id || !['running', 'stopping', 'completed', 'killed', 'failed'].includes(status)) {
    return undefined;
  }
  return { id: id, kind: getString(raw, 'kind') ?? '', label: getString(raw, 'label') || id, status: status,
    detail: getString(raw, 'progress') ?? getString(raw, 'detail'), exitCode: getNumber(raw, 'exitCode'),
    startedAt: getNumber(raw, 'startedAt') ?? 0, finishedAt: getNumber(raw, 'finishedAt'),
    outputTotal: getNumber(getRecord(raw, 'output'), 'total') ?? 0 };
}

@Component
export struct DesktopJobsControl {
  host?: DesktopHostActions;
  @Prop @Watch('resetSession') sessionId: string = '';
  @Prop @Watch('panelChanged') panelVisible: boolean = false;
  @Prop appearance: string = 'system';
  @Prop codeFamily: string = 'monospace';
  onRunningCount: (count: number) => void = (_count: number): void => {};
  onRowsChanged: (hasRows: boolean) => void = (_hasRows: boolean): void => {};
  @State private jobs: DesktopJob[] = [];
  @State @Watch('onRosterErrorChanged') private rosterError: string = '';
  @State private observed: string = '';
  @State private output: string = '';
  @State private outputGap: boolean = false;
  @State private outputError: string = '';
  @State private outputEnded: boolean = false;
  @State private now: number = Date.now();
  @State private cleared: string[] = [];
  @State private settledFold: number = -1;
  @State private liveMore: boolean = false;
  @State private settledMore: boolean = false;
  @State private killId: string = '';
  @State private killPhase: string = '';
  @State private mayKill: boolean = false;
  private mounted: boolean = false;
  private sourceHost?: DesktopHostActions;
  private sourceSession: string = '';
  private readonly sectionState = new Map<string, DesktopJobsSectionState>();
  private runningReported: number = -1;
  private rowsReported?: boolean;
  private rosterVersion: number = 0;
  private rosterFailures: number = 0;
  private rosterTimer: number = -1;
  private observeVersion: number = 0;
  private observeTimer: number = -1;
  private tickTimer: number = -1;
  private killTimer: number = -1;
  private killVersion: number = 0;
  private outputCursor: number = -1;
  private expandedJob: string = '';
  private accessVersion: number = 0;
  private accessTimer: number = -1;
  private accessBaseline: boolean = false;
  private ownerAccess: boolean = false;
  private stopRoster?: () => void;
  private stopOutput?: () => void;
  private stopAccess?: () => void;
  private announcedRosterError: string = '';

  private textOf(key: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(key.id) ?? '';
  }

  private announce(message: ResourceStr): void {
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
      else { event.textResourceAnnouncedForAccessibility = message; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private onRosterErrorChanged(): void {
    const text = this.rosterError;
    if (!text) { this.announcedRosterError = ''; return; }
    if (!this.panelVisible || text === this.announcedRosterError) { return; }
    this.announcedRosterError = text;
    this.announce(text);
  }

  aboutToAppear(): void { this.mounted = true; this.resetSession(); }
  aboutToDisappear(): void { this.mounted = false; this.resetSession(); }

  private resetSession(): void {
    const host = this.mounted ? this.host : undefined;
    const changedHost = host !== this.sourceHost;
    if (changedHost) {
      this.sourceHost = host;
      this.sectionState.clear();
    }
    this.resetAccess();
    this.sourceSession = this.mounted ? this.sessionId : '';
    this.rosterVersion++;
    this.stopRoster?.();
    this.stopRoster = undefined;
    clearTimeout(this.rosterTimer);
    this.rosterFailures = 0;
    this.announcedRosterError = '';
    this.jobs = [];
    this.rosterError = '';
    const state = this.sectionState.get(this.sourceSession);
    this.cleared = state?.cleared ?? [];
    this.settledFold = state?.settledFold ?? -1;
    this.liveMore = state?.liveMore ?? false;
    this.settledMore = state?.settledMore ?? false;
    this.clearKill();
    this.closeOutput();
    this.updateClock();
    this.reportRows();
    if (host !== undefined && this.sourceSession) {
      this.watchRoster();
    }
  }

  private rememberSection(): void {
    if (this.sourceSession) {
      this.sectionState.set(this.sourceSession, {
        cleared: this.cleared, settledFold: this.settledFold, liveMore: this.liveMore, settledMore: this.settledMore
      });
    }
  }

  private reportRows(): void {
    const count = this.live().length;
    const hasRows = count > 0 || this.settled().length > 0;
    if (count !== this.runningReported) {
      this.runningReported = count;
      this.onRunningCount(count);
    }
    if (hasRows !== this.rowsReported) {
      this.rowsReported = hasRows;
      this.onRowsChanged(hasRows);
    }
  }

  private resetAccess(): void {
    this.accessVersion++;
    this.stopAccess?.();
    this.stopAccess = undefined;
    clearTimeout(this.accessTimer);
    this.accessTimer = -1;
    this.accessBaseline = false;
    this.ownerAccess = false;
    this.mayKill = false;
  }

  private setKillAccess(allowed: boolean): void {
    this.mayKill = allowed;
    if (!allowed) { this.clearKill(); }
  }

  private acceptAccess(frame: Object): void {
    const type = getString(frame, 'type');
    if (type === 'baseline') {
      const owner = getBoolean(frame, 'owner');
      if (owner === undefined) { return; }
      this.accessBaseline = true;
      this.ownerAccess = owner;
      const global = getArray(frame, 'grants')?.find((grant: Object): boolean =>
        getString(getRecord(grant, 'resource'), 'kind') === 'global');
      this.setKillAccess(owner || getArray(global, 'actions')?.includes(JOB_KILL_ENDPOINT) === true);
    } else if (this.accessBaseline && !this.ownerAccess) {
      const grant = getRecord(frame, 'grant');
      if (type === 'upsert' && getString(getRecord(grant, 'resource'), 'kind') === 'global') {
        this.setKillAccess(getArray(grant, 'actions')?.includes(JOB_KILL_ENDPOINT) === true);
      } else if (type === 'remove' && getString(getRecord(frame, 'resource'), 'kind') === 'global') {
        this.setKillAccess(false);
      }
    }
  }

  private needsKillAccess(): boolean {
    return this.mounted && this.panelVisible && this.sourceSession.length > 0 &&
      this.jobs.some((job: DesktopJob): boolean => job.status === 'running');
  }

  private syncAccess(): void {
    if (!this.needsKillAccess()) {
      this.resetAccess();
    } else if (this.stopAccess === undefined && this.accessTimer < 0) {
      this.watchAccess();
    }
  }

  private watchAccess(): void {
    const host = this.sourceHost;
    if (host === undefined || !this.needsKillAccess() || this.stopAccess !== undefined) { return; }
    const version = ++this.accessVersion;
    this.accessBaseline = false;
    const ended = (): void => {
      if (version !== this.accessVersion) { return; }
      this.accessVersion++;
      this.stopAccess = undefined;
      this.accessBaseline = false;
      if (!this.ownerAccess) { this.setKillAccess(false); }
      this.accessTimer = setTimeout((): void => {
        this.accessTimer = -1;
        this.watchAccess();
      }, 2000);
    };
    const stop = host.watchRemoteAccess({
      onItem: (frame: Object): void => { if (version === this.accessVersion) { this.acceptAccess(frame); } },
      onError: ended, onEnd: ended
    });
    if (version !== this.accessVersion) { stop?.(); return; }
    this.stopAccess = stop;
    if (stop === undefined) { ended(); }
  }

  private watchRoster(): void {
    const host = this.sourceHost;
    if (!this.mounted || host === undefined || !this.sourceSession || this.stopRoster !== undefined) { return; }
    const version = ++this.rosterVersion;
    clearTimeout(this.rosterTimer);
    const stop = host.watch(JOB_LIST_ENDPOINT, { 'sessionId': this.sourceSession }, {
      onItem: (value: Object): void => {
        if (version !== this.rosterVersion || getString(value, 'type') !== 'rows') { return; }
        const rows: DesktopJob[] = [];
        for (const entry of getArray(value, 'jobs') ?? []) {
          const job = readJob(entry);
          if (job !== undefined) { rows.push(job); }
        }
        // Keep the projection from the shared sorter while retaining the observation fields.
        const byId: Map<string, DesktopJob> = new Map();
        rows.forEach((job: DesktopJob): void => { byId.set(job.id, job); });
        const ordered: DesktopJob[] = [];
        orderedJobs(rows).forEach((item: SessionJob): void => {
          const job = byId.get(item.id);
          if (job !== undefined) { ordered.push(job); }
        });
        this.jobs = ordered;
        this.rosterError = '';
        this.rosterFailures = 0;
        if (this.killId && !this.jobs.some((job: DesktopJob): boolean => job.id === this.killId && job.status === 'running')) {
          this.clearKill();
        }
        if (this.expandedJob && !this.jobs.some((job: DesktopJob): boolean => job.id === this.expandedJob)) {
          this.closeOutput();
        }
        this.syncAccess();
        this.syncOutput();
        this.updateClock();
        this.reportRows();
      },
      onError: (code: string, message: string): void => { this.rosterEnded(version, message || code); },
      onEnd: (): void => { this.rosterEnded(version, this.textOf($r('app.string.desktop_chat_r14_jobs_roster_disconnected'))); }
    });
    if (version !== this.rosterVersion) { stop?.(); return; }
    this.stopRoster = stop;
    if (stop === undefined) {
      this.rosterEnded(version, this.textOf($r('app.string.desktop_chat_r14_jobs_roster_unavailable')));
    }
  }

  private rosterEnded(version: number, message: string): void {
    if (version !== this.rosterVersion || !this.mounted) { return; }
    this.rosterVersion++;
    this.stopRoster = undefined;
    this.rosterError = message;
    this.rosterFailures++;
    this.rosterTimer = setTimeout((): void => { this.watchRoster(); }, Math.min(10000, this.rosterFailures * 1700));
  }

  private updateClock(): void {
    const needsClock = this.mounted && this.panelVisible && this.jobs.some((job: DesktopJob): boolean => jobIsLive(job));
    if (needsClock && this.tickTimer < 0) {
      this.now = Date.now();
      this.tickTimer = setInterval((): void => { this.now = Date.now(); }, 1000);
    } else if (!needsClock && this.tickTimer >= 0) {
      clearInterval(this.tickTimer);
      this.tickTimer = -1;
    }
  }

  private panelChanged(): void {
    this.syncAccess();
    this.updateClock();
    if (this.panelVisible) { this.onRosterErrorChanged(); }
    if (!this.panelVisible) {
      if (this.killPhase !== 'pending') { this.clearKill(); }
      this.closeOutput();
    }
  }

  private suspendOutput(): void {
    this.observeVersion++;
    this.stopOutput?.();
    this.stopOutput = undefined;
    clearTimeout(this.observeTimer);
    this.observed = '';
  }

  private closeOutput(): void {
    this.suspendOutput();
    this.expandedJob = '';
    this.output = '';
    this.outputGap = false;
    this.outputError = '';
    this.outputEnded = false;
    this.outputCursor = -1;
  }

  private toggleOutput(job: DesktopJob): void {
    if (!this.panelVisible || !this.observable(job)) { return; }
    const open = this.expandedJob !== job.id;
    this.closeOutput();
    if (open) { this.expandedJob = job.id; }
    this.syncOutput();
  }

  private observable(job: DesktopJob): boolean { return jobIsLive(job) || job.outputTotal > 0; }

  private syncOutput(): void {
    const selected = this.expandedJob;
    if (!this.mounted || !this.panelVisible || !selected) { return; }
    const visible = this.visible(true).some((job: DesktopJob): boolean => job.id === selected && this.observable(job)) ||
      (this.settledExpanded() &&
        this.visible(false).some((job: DesktopJob): boolean => job.id === selected && this.observable(job)));
    if (!visible) {
      if (this.observed) { this.suspendOutput(); }
      return;
    }
    if (this.observed !== selected) {
      this.observed = selected;
      if (!this.outputEnded) { this.followOutput(selected); }
    }
  }

  private followOutput(id: string): void {
    const host = this.sourceHost;
    if (!this.mounted || !this.panelVisible || this.observed !== id || host === undefined) { return; }
    const version = ++this.observeVersion;
    const body: Record<string, Object> = { 'sessionId': this.sourceSession, 'jobId': id };
    if (this.outputCursor >= 0) { body['from'] = this.outputCursor; }
    const stop = host.watch(JOB_FOLLOW_ENDPOINT, body, {
      onItem: (frame: Object): void => {
        if (version !== this.observeVersion) { return; }
        const type = getString(frame, 'type');
        if (type === 'opened') {
          const from = getNumber(frame, 'from');
          if (from === undefined || !Number.isSafeInteger(from) || from < 0) { return; }
          this.outputGap = this.outputGap || (this.output.length === 0 && from > 0) ||
            from > this.outputCursor && this.outputCursor >= 0;
          this.outputCursor = from;
          this.outputError = '';
        } else if (type === 'output') {
          this.appendOutput(frame);
        } else if (type === 'status') {
          this.outputEnded = true;
          this.outputError = '';
        }
      },
      onError: (code: string, message: string): void => { this.outputInterrupted(version, id, message || code); },
      onEnd: (): void => {
        this.outputInterrupted(version, id, this.textOf($r('app.string.desktop_chat_r14_jobs_output_disconnected')));
      }
    });
    if (version !== this.observeVersion) { stop?.(); return; }
    this.stopOutput = stop;
    if (stop === undefined) {
      this.outputInterrupted(version, id, this.textOf($r('app.string.desktop_chat_r14_jobs_output_unavailable')));
    }
  }

  private appendOutput(frame: Object): void {
    const next = getNumber(frame, 'next');
    if (next === undefined || !Number.isSafeInteger(next) || next < 0 || next <= this.outputCursor) { return; }
    let text = this.output;
    this.outputGap = this.outputGap || getBoolean(frame, 'lossy') === true;
    for (const chunk of getArray(frame, 'chunks') ?? []) {
      text += getString(chunk, 'text') ?? '';
      this.outputGap = this.outputGap || getBoolean(chunk, 'gapBefore') === true;
    }
    if (text.length > OUTPUT_LIMIT) {
      let cut = text.length - OUTPUT_LIMIT;
      const unit = text.charCodeAt(cut);
      if (unit >= 0xDC00 && unit <= 0xDFFF) { cut++; }
      text = text.substring(cut);
      this.outputGap = true;
    }
    this.output = text;
    this.outputCursor = next;
  }

  private outputInterrupted(version: number, id: string, message: string): void {
    if (version !== this.observeVersion) { return; }
    this.observeVersion++;
    this.stopOutput = undefined;
    if (this.outputEnded) { return; }
    this.outputError = message;
    this.observeTimer = setTimeout((): void => { this.followOutput(id); }, 2000);
  }

  private clearKill(): void {
    this.killVersion++;
    clearTimeout(this.killTimer);
    this.killId = '';
    this.killPhase = '';
  }

  private canKill(job: DesktopJob): boolean {
    return this.mayKill && job.status === 'running';
  }

  private async kill(job: DesktopJob): Promise<void> {
    const host = this.sourceHost;
    if (!this.mounted || !this.panelVisible || host === undefined || !this.sourceSession || !this.canKill(job) ||
      !this.jobs.some((candidate: DesktopJob): boolean => candidate.id === job.id && candidate.status === 'running')) {
      return;
    }
    if (this.killId === job.id && this.killPhase === 'pending') { return; }
    if (this.killId !== job.id || this.killPhase !== 'armed') {
      this.clearKill();
      this.killId = job.id;
      this.killPhase = 'armed';
      this.killTimer = setTimeout((): void => { this.clearKill(); }, 3000);
      return;
    }
    clearTimeout(this.killTimer);
    this.killPhase = 'pending';
    const version = ++this.killVersion;
    try {
      const result = await host.call(JOB_KILL_ENDPOINT, { 'sessionId': this.sourceSession, 'jobId': job.id });
      const outcome = getString(result.value, 'outcome');
      if (result.ok && (outcome === 'requested' || outcome === 'already-finished')) {
        // The roster can arrive before or after the unary reply. Keep pending until it changes.
        return;
      }
    } catch (_) {
    }
    if (version === this.killVersion && this.killId === job.id && this.killPhase === 'pending') {
      this.killPhase = 'failed';
      this.killTimer = setTimeout((): void => { this.clearKill(); }, 4000);
    }
  }

  private live(): DesktopJob[] { return this.jobs.filter((job: DesktopJob): boolean => jobIsLive(job)); }
  private settled(): DesktopJob[] {
    return this.jobs.filter((job: DesktopJob): boolean => !jobIsLive(job) && !this.cleared.includes(job.id));
  }

  private visible(inProgress: boolean): DesktopJob[] {
    const rows = inProgress ? this.live() : this.settled();
    const expanded = inProgress ? this.liveMore : this.settledMore;
    return !expanded && rows.length > FOLD_ROWS + 1 ? rows.slice(0, FOLD_ROWS) : rows;
  }

  private settledExpanded(): boolean {
    return this.settledFold === 1 || (this.settledFold < 0 && this.live().length === 0);
  }

  private toggleSettled(): void {
    this.settledFold = this.settledExpanded() ? 0 : 1;
    this.rememberSection();
    this.syncOutput();
  }

  private toggleJobGroup(active: boolean): void {
    if (active) { this.liveMore = !this.liveMore; }
    else { this.settledMore = !this.settledMore; }
    this.rememberSection();
    this.syncOutput();
  }

  private clearSettled(): void {
    this.cleared = [...this.cleared, ...this.settled().map((job: DesktopJob): string => job.id)];
    this.settledMore = false;
    if (this.cleared.includes(this.expandedJob)) { this.closeOutput(); }
    this.rememberSection();
    this.reportRows();
  }

  private dot(job: DesktopJob): ResourceColor {
    const state = jobDotState(job.status);
    if (state === JobDot.ONGOING) { return $r('sys.color.font_tertiary'); }
    // JobActivityViews.tsx:19-30：failed 与非零 exitCode 的 completed 均为 failed，
    // ActivityStatusIcon.module.css:15-17 取 --dsw-alias-state-error-primary。
    if (state === JobDot.ERROR || (job.exitCode ?? 0) !== 0) { return $r('app.color.desktop_state_error_primary'); }
    if (state === JobDot.WARNING) { return $r('app.color.desktop_state_warn_primary'); }
    return $r('app.color.desktop_diff_add_count');
  }

  @Builder
  private JobRow(job: DesktopJob) {
    DesktopJobPanelRow({
      job: job,
      durationMs: jobElapsedMs(job, this.now),
      dotColor: this.dot(job),
      appearance: this.appearance,
      expanded: this.observed === job.id,
      killable: this.canKill(job),
      stopState: this.killId === job.id ? this.killPhase : '',
      output: this.observed === job.id ? this.output : '',
      outputGap: this.observed === job.id && this.outputGap,
      outputError: this.observed === job.id ? this.outputError : '',
      codeFamily: this.codeFamily,
      onToggle: (): void => { this.toggleOutput(job); },
      onStop: (): void => { this.kill(job); }
    })
  }

  private foldText(count: number, expanded: boolean, active: boolean): Resource {
    if (expanded) { return $r('app.string.desktop_jobs_fold_less'); }
    return active ? $r('app.string.desktop_jobs_live_more', String(count - FOLD_ROWS)) :
      $r('app.string.desktop_jobs_settled_more', String(count - FOLD_ROWS));
  }

  private foldName(count: number, expanded: boolean, active: boolean): Resource {
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    const label = this.foldText(count, expanded, active);
    const copy = (expanded ? resources?.getStringSync(label.id) : resources?.getStringSync(label.id, String(count - FOLD_ROWS))) ?? '';
    return active ? $r('app.string.desktop_jobs_live_fold_name', copy) : $r('app.string.desktop_jobs_settled_fold_name', copy);
  }

  @Builder
  private FoldJobs(count: number, expanded: boolean, active: boolean) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 8 }) {
        Row() {
          Image(expanded ? $r('app.media.dsh_queue_chevron_up_outline') :
            $r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.width(16)
        Text(this.foldText(count, expanded, active)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        Blank().layoutWeight(1)
      }.width('100%')
    }.key(active ? 'desktopJobsFoldLive' : 'desktopJobsFoldSettled').width('100%').height(28).borderRadius(Radius.S)
      .padding({ left: 6, right: 6 }).accessibilityText(this.foldName(count, expanded, active))
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilitySelected(expanded).onClick((): void => { this.toggleJobGroup(active); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
  }

  @Builder
  private SettledHeader() {
    if (this.live().length > 0) {
      Divider().strokeWidth(0.5).color($r('app.color.workspace_border')).margin({ top: 4 })
    }
    Row() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 2 }) {
          Text($r('app.string.desktop_jobs_settled_count', String(this.settled().length))).fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
          Image(this.settledExpanded() ? $r('app.media.dsh_queue_chevron_down_outline') :
            $r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }
      }.key('desktopJobsSettledToggle').height(24).padding(0).borderRadius(Radius.XS)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilitySelected(this.settledExpanded()).onClick((): void => { this.toggleSettled(); }).hoverEffect(HoverEffect.Auto)
      Blank().layoutWeight(1)
      Button($r('app.string.desktop_jobs_settled_clear'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopJobsSettledClear').height(24).padding(0).borderRadius(Radius.XS)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary')).onClick((): void => { this.clearSettled(); }).hoverEffect(HoverEffect.Auto)
    }.width('100%').height(24).padding({ left: 6, right: 6 })
  }

  build() {
    if (this.panelVisible && this.live().length + this.settled().length > 0) {
      Column() {
        // 任务表流断开提示属错误态文本，取 state-error-primary（同 JobActivityViews.module.css:31-33）。
        if (this.rosterError) {
          Text(this.rosterError).fontSize(Fs.MICRO).fontColor($r('app.color.desktop_state_error_primary'))
            .width('100%').padding({ left: 6, right: 6 })
        }
        ForEach(this.visible(true), (job: DesktopJob): void => { this.JobRow(job) },
          (job: DesktopJob): string => `${job.id}:${job.status}:${job.outputTotal > 0}:${job.detail ?? ''}`)
        if (this.live().length > FOLD_ROWS + 1) { this.FoldJobs(this.live().length, this.liveMore, true) }
        if (this.settled().length > 0) {
          this.SettledHeader()
          if (this.settledExpanded()) {
            ForEach(this.visible(false), (job: DesktopJob): void => { this.JobRow(job) },
              (job: DesktopJob): string => `${job.id}:${job.status}:${job.outputTotal > 0}:${job.detail ?? ''}`)
            if (this.settled().length > FOLD_ROWS + 1) { this.FoldJobs(this.settled().length, this.settledMore, false) }
          }
        }
      }.key('desktopJobsSection').width('100%').alignItems(HorizontalAlign.Start)
        .accessibilityGroup(true)
        .accessibilityText($r('app.string.model_job_list_a11y_live', this.live().length))
    }
  }
}

@Component
struct DesktopJobPanelRow {
  @Prop job: DesktopJob;
  @Prop durationMs: number = 0;
  @Prop dotColor: ResourceColor = Color.Transparent;
  @Prop @Watch('scheduleOutputRender') appearance: string = 'system';
  @Prop @Watch('scheduleOutputRender') expanded: boolean = false;
  @Prop killable: boolean = false;
  @Prop @Watch('onStopStateChanged') stopState: string = '';
  @Prop @Watch('scheduleOutputRender') output: string = '';
  @Prop outputGap: boolean = false;
  @Prop @Watch('onOutputErrorChanged') outputError: string = '';
  @Prop codeFamily: string = 'monospace';
  onToggle: () => void = (): void => {};
  onStop: () => void = (): void => {};
  @State private hover: boolean = false;
  @State private pressing: boolean = false;
  @State private stopHover: boolean = false;
  @State private showDetails: boolean = false;
  @State private showStopTip: boolean = false;
  @State private copied: boolean = false;
  @State private outputHasText: boolean = false;
  @State private outputReady: boolean = false;
  private detailTimer: number = -1;
  private stopTipTimer: number = -1;
  private copyTimer: number = -1;
  private outputTimer: number = -1;
  private outputGeneration: number = 0;
  private formattedOutput: StyledString = new StyledString('');
  private announcedStopState: string = '';
  private announcedOutputError: string = '';

  private announce(message: ResourceStr): void {
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
      else { event.textResourceAnnouncedForAccessibility = message; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private onStopStateChanged(): void {
    if (this.stopState === this.announcedStopState) { return; }
    this.announcedStopState = this.stopState;
    if (this.stopState === 'failed') { this.announce(this.stopTitle()); }
  }

  private onOutputErrorChanged(): void {
    const text = this.outputError;
    if (!text) { this.announcedOutputError = ''; return; }
    if (text === this.announcedOutputError) { return; }
    this.announcedOutputError = text;
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    const copy = resources?.getStringSync($r('app.string.desktop_jobs_output_error').id, text) ?? text;
    this.announce(copy);
  }
  private readonly outputController: TextController = new TextController();
  private mounted: boolean = false;

  aboutToAppear(): void { this.mounted = true; this.scheduleOutputRender(); }

  aboutToDisappear(): void {
    this.mounted = false;
    clearTimeout(this.detailTimer);
    clearTimeout(this.stopTipTimer);
    clearTimeout(this.copyTimer);
    this.resetOutputRender();
  }

  private resetOutputRender(): void {
    clearTimeout(this.outputTimer);
    this.outputTimer = -1;
    this.outputGeneration++;
    this.outputReady = false;
    this.outputHasText = false;
    this.formattedOutput = new StyledString('');
  }

  private scheduleOutputRender(): void {
    if (!this.mounted || !this.expanded) { this.resetOutputRender(); return; }
    if (this.outputTimer >= 0) { return; }
    this.outputTimer = setTimeout((): void => {
      this.outputTimer = -1;
      this.renderOutput();
    }, 40);
  }

  private presentOutput(text: string, styles: StyleOptions[] = []): void {
    this.formattedOutput = new StyledString(text, styles);
    this.outputHasText = text.trim().length > 0;
    this.outputReady = true;
    this.outputController.setStyledString(this.formattedOutput);
  }

  private async renderOutput(): Promise<void> {
    if (!this.mounted || !this.expanded) { return; }
    const generation = ++this.outputGeneration;
    if (!this.output) { this.presentOutput(''); return; }
    try {
      const parser = await import('./terminal/DesktopJobAnsiOutput');
      if (!this.mounted || !this.expanded || generation !== this.outputGeneration) { return; }
      const view = formatDesktopJobOutput(this.getUIContext(), parser.desktopJobAnsiLines(this.output),
        parser.desktopJobAnsiHiddenText, this.codeFamily);
      this.presentOutput(view.text, view.styles);
    } catch (_) {
      if (this.mounted && this.expanded && generation === this.outputGeneration) { this.presentOutput(''); }
    }
  }

  private outputCommand(): string {
    const command = this.job.label.endsWith('\n') ? this.job.label.slice(0, -1) : this.job.label;
    return '$ ' + command.replace(new RegExp('\n', 'g'), '\n$ ');
  }

  private observable(): boolean { return jobIsLive(this.job) || this.job.outputTotal > 0; }

  private status(): Resource {
    switch (this.job.status) {
      case 'running': return $r('app.string.desktop_jobs_status_running');
      case 'stopping': return $r('app.string.desktop_jobs_status_stopping');
      case 'completed': return $r('app.string.desktop_jobs_status_completed');
      case 'killed': return $r('app.string.desktop_jobs_status_killed');
      default: return $r('app.string.desktop_jobs_status_failed');
    }
  }

  private summary(): string {
    const status = this.job.detail || this.getUIContext().getHostContext()?.resourceManager.getStringSync(this.status().id) || '';
    return [this.job.kind, status].filter((part: string): boolean => part.length > 0).join(' · ');
  }

  private duration(): Resource {
    const total = Math.max(0, Math.floor(this.durationMs / 1000));
    const seconds = total % 60;
    const minutes = Math.floor(total / 60) % 60;
    const hours = Math.floor(total / 3600);
    if (hours > 0) { return $r('app.string.desktop_jobs_hours', String(hours), String(minutes)); }
    if (minutes > 0) { return $r('app.string.desktop_jobs_minutes', String(minutes), String(seconds)); }
    return $r('app.string.desktop_jobs_seconds', String(seconds));
  }

  private stopTitle(): Resource {
    if (this.stopState === 'armed') { return $r('app.string.desktop_jobs_kill_confirm'); }
    if (this.stopState === 'failed') { return $r('app.string.desktop_jobs_kill_failed'); }
    return $r('app.string.desktop_jobs_kill_stop');
  }

  private updateTips(): void {
    clearTimeout(this.detailTimer);
    clearTimeout(this.stopTipTimer);
    this.showDetails = false;
    this.showStopTip = false;
    if (this.stopHover) {
      this.stopTipTimer = setTimeout((): void => { this.showStopTip = true; }, 500);
    } else if (this.hover) {
      this.detailTimer = setTimeout((): void => { this.showDetails = true; }, 500);
    }
  }

  private async copyCommand(): Promise<void> {
    const copied = await copyText(this.job.label);
    if (!this.mounted || !copied) { return; }
    this.copied = true;
    clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout((): void => { this.copied = false; }, 2000);
  }

  // WebUI PanelDetails.tsx:37 + PanelDetails.module.css:12-49：HoverCard `.surfaceTheme`
  // 随主题（HoverCard.module.css:66-72 bg-layer-1 / label-primary / secondary / tertiary；R12 D12D-02）。
  @Builder
  private CardDetails() {
    Column({ space: 8 }) {
      Text(this.job.kind).fontSize(Fs.CAPTION).lineHeight(16).fontColor($r('sys.color.font_primary')).maxLines(6)
      Row({ space: 8 }) {
        Circle().width(7).height(7).fill(this.dotColor).accessibilityLevel('no')
        // 状态行（dot + statusLabel）取 label-tertiary（PanelDetails.module.css:42-49）。
        Text(this.job.detail || this.status()).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
      }
      Row({ space: 4 }) {
        Image($r('app.media.dsh_trace_duration_outline')).width(14).height(14).supportSvg2(true).draggable(false)
          .colorFilter($r('sys.color.font_tertiary')).accessibilityLevel('no')
        Text(this.duration()).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
      }
    }.alignItems(HorizontalAlign.Start).padding(10).constraintSize({ maxWidth: 240 })
  }

  @Builder
  private StopTip() {
    // tooltip-label = neutral-bluish-00 #FFFFFF 两档（design-platform.css:307,464）。
    Text(this.stopTitle()).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_toast_label'))
      .padding({ left: 8, right: 8, top: 4, bottom: 4 })
  }

  @Builder
  private Body() {
    Row({ space: 8 }) {
      Row() { Circle().width(7).height(7).fill(this.dotColor).accessibilityLevel('no') }
        .width(16).height(20).justifyContent(FlexAlign.Center)
      Text(this.job.label).fontSize(Fs.COMPACT).lineHeight(20).layoutWeight(1).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_primary'))
      Text(this.duration()).fontSize(Fs.CAPTION).lineHeight(20).fontColor($r('sys.color.font_tertiary'))
    }.width('100%')
  }

  @Builder
  private StopButton() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 4 }) {
        // ActivitySection.module.css:128-139,157-165：停止图标 hover/armed/failed 取 state-error-primary。
        Image($r('app.media.dsh_cordis_stop_fill')).width(12).height(12).supportSvg2(true).draggable(false)
          .colorFilter(this.stopState === 'armed' || this.stopState === 'failed' || this.stopHover ?
            $r('app.color.desktop_state_error_primary') : $r('sys.color.font_tertiary')).accessibilityLevel('no')
        if (this.stopState === 'armed') {
          Text($r('app.string.desktop_jobs_kill_confirm_action')).fontSize(Fs.MICRO).lineHeight(18)
            .fontColor($r('app.color.desktop_state_error_primary'))
        }
      }
    }.key('desktopJobsStop-' + this.job.id).height(this.stopState === 'armed' ? 20 : 24)
      .constraintSize({ minWidth: 24 }).borderRadius(this.stopState === 'armed' ? 8 : 4)
      .padding({ left: this.stopState === 'armed' ? 6 : 0, right: this.stopState === 'armed' ? 6 : 0 })
      .backgroundColor(this.stopState === 'armed' ?
        $r('app.color.desktop_state_error_background_armed') : Color.Transparent)
      .enabled(this.stopState !== 'pending')
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText(this.stopState === 'armed' || this.stopState === 'failed' ? this.stopTitle() :
        $r('app.string.desktop_jobs_kill_stop_aria', this.job.label))
      .onClick((): void => { if (this.killable && this.stopState !== 'pending') { this.onStop(); } })
      .onHover((hover: boolean): void => { this.stopHover = hover; this.updateTips(); })
      .bindPopup(this.showStopTip, { builder: this.StopTip(), placement: Placement.BottomRight, targetSpace: 4,
        // design-platform.css:305,462 tooltip-bg：亮 #2C2C2E / 暗 #43454A（desktop_tooltip_fill）。
        popupColor: $r('app.color.desktop_tooltip_fill'), enableArrow: false, focusable: false, mask: false, autoCancel: false,
        systemMaterial: dialogMaterial(),
        onStateChange: (event): void => { if (!event.isVisible) { this.showStopTip = false; } } }).hoverEffect(HoverEffect.None)
  }

  @Builder
  private OutputPanel() {
    Column({ space: 6 }) {
      if (this.outputGap) {
        Text($r('app.string.desktop_jobs_output_gap')).fontSize(Fs.MICRO).lineHeight(16).width('100%')
          .fontColor($r('sys.color.font_tertiary')).padding({ left: 8, right: 8 })
      }
      // JobActivityViews.module.css:31-33 / tsx:219-221：输出流错误提示取 state-error-primary。
      if (this.outputError) {
        Text($r('app.string.desktop_jobs_output_error', this.outputError)).fontSize(Fs.MICRO).lineHeight(16).width('100%')
          .fontColor($r('app.color.desktop_state_error_primary')).padding({ left: 8, right: 8 })
      }
      Column() {
        Row({ space: 4 }) {
          Text(this.outputCommand()).fontFamily(this.codeFamily).fontSize(Fs.CAPTION).lineHeight(18).layoutWeight(1)
            .copyOption(CopyOptions.LocalDevice)
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image(this.copied ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_session_copy'))
              .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
          }.key('desktopJobsOutputCopy-' + this.job.id).width(24).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText(this.copied ? $r('app.string.desktop_jobs_copied') : $r('app.string.desktop_jobs_copy'))
            .onClick((): void => { this.copyCommand(); }).hoverEffect(HoverEffect.Auto)
        }.width('100%').padding({ left: 12, right: 6, top: 4, bottom: 4 }).alignItems(VerticalAlign.Top)
        if (this.outputReady && (this.outputHasText || !jobIsLive(this.job))) {
          Divider().strokeWidth(0.5).color($r('app.color.workspace_border'))
          Scroll() {
            if (this.outputHasText) {
              Text(undefined, { controller: this.outputController }).key('desktopJobsOutputText-' + this.job.id)
                .fontFamily(this.codeFamily).fontSize(Fs.CAPTION).lineHeight(18).width('100%')
                .copyOption(CopyOptions.LocalDevice).padding(12)
                .onAppear((): void => { this.outputController.setStyledString(this.formattedOutput); })
            } else {
              Text($r('app.string.desktop_jobs_output_empty')).fontFamily(this.codeFamily)
                .fontSize(Fs.CAPTION).lineHeight(18).width('100%').padding(12)
            }
          }.width('100%').constraintSize({ maxHeight: 288 }).align(Alignment.TopStart).scrollBar(BarState.Auto)
          .fadingEdge(true)
        }
      }.width('100%').borderRadius(Radius.S).border({ width: 0.5, color: $r('app.color.workspace_border') })
        .backgroundColor($r('app.color.workspace_panel')).clip(true)
    }.key('desktopJobsOutput-' + this.job.id).width('100%').padding({ left: 6, right: 6, top: 2, bottom: 6 })
  }

  build() {
    Column() {
      Row({ space: 8 }) {
        if (this.observable()) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            this.Body()
          }.key('desktopJobsRow-' + this.job.id).height(28).padding(0).borderRadius(Radius.S).layoutWeight(1)
            .stateEffect(false).focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilitySelected(this.expanded).accessibilityDescription(this.summary())
            .accessibilityText(this.expanded ? $r('app.string.desktop_jobs_row_collapse', this.job.label) :
              $r('app.string.desktop_jobs_row_expand', this.job.label))
            .onClick(this.onToggle).hoverEffect(HoverEffect.Auto)
        } else {
          Row() { this.Body() }.key('desktopJobsRow-' + this.job.id).height(28).layoutWeight(1).accessibilityGroup(true)
            .accessibilityDescription(this.summary())
        }
        if (this.killable) { this.StopButton() }
        Row() {
          if (this.observable()) {
            Image(this.expanded ? $r('app.media.dsh_queue_chevron_up_outline') : $r('app.media.dsh_queue_chevron_down_outline'))
              .width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
          }
        }.width(16).height(28).justifyContent(FlexAlign.Center).accessibilityLevel('no')
          .onClick((): void => { if (this.observable()) { this.onToggle(); } })
      }.width('100%').height(28).borderRadius(Radius.S).padding({ left: 6, right: 6 })
        .backgroundColor((this.hover || this.pressing) && this.observable() ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .onHover((hover: boolean): void => { this.hover = hover; this.updateTips(); })
        .onTouch((event: TouchEvent): void => {
          this.pressing = event.type === TouchType.Down || event.type === TouchType.Move;
        })
        .bindPopup(this.showDetails, { builder: this.CardDetails(), placement: Placement.Left, targetSpace: 8,
          // HoverCard `.surfaceTheme` background = bg-layer-1（亮 #FFFFFF / 暗 #232324）。
          popupColor: $r('app.color.desktop_surface_layer1'), enableArrow: false, focusable: false, mask: false, autoCancel: false,
          systemMaterial: dialogMaterial(),
          onStateChange: (event): void => { if (!event.isVisible) { this.showDetails = false; } } }).hoverEffect(HoverEffect.None)
      if (this.expanded) { this.OutputPanel() }
    }.width('100%')
  }
}
