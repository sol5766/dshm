import { DiffLineKind, formatClock, formatDuration, Fs, Radius } from 'appstate';
import type { DiffLine } from 'appstate';
import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import { getBoolean, getField, getNumber } from 'connection';
import { copyText } from 'platform';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopHostActions } from './DesktopHostActions';
import type { DesktopTraceRequest } from './DesktopTraceRequests';
import type { DesktopTraceRow } from './DesktopTrajectoryLog';
import { desktopTracePromptDiff } from './DesktopTracePromptDiff';
import type { DesktopPromptDiffSection, DesktopPromptHunk } from './DesktopTracePromptDiff';
import { desktopTraceUsageLines } from './DesktopTraceUsage';
import type { DesktopTraceUsageLine } from './DesktopTraceUsage';

const RESULT_ENDPOINT: string = 'toolResults/watch';

@Component
export struct DesktopTrajectoryInspector {
  host?: DesktopHostActions;
  @Prop @Watch('updateSelection') row: DesktopTraceRow | undefined = undefined;
  @Prop @Watch('updateSelection') sessionId: string = '';
  @Prop historyIncomplete: boolean = false;
  @Prop codeFamily: string = '';
  @Prop codeSize: number = 12;
  onClose: () => void = (): void => {};
  onRecord: (id: string) => void = (_id: string): void => {};
  @State private active: string = 'overview';
  @State private copyFeedback: Resource | undefined = undefined;
  @State private startedAsUnix: boolean = false;
  @State private liveOutput: string | undefined = undefined;
  @State private diff: DesktopPromptDiffSection[] = [];
  private diffRevision: number = 0;
  private selectedId: string = '';
  private selectedSession: string = '';
  private announcedProblem: string = '';
  private watchingSeq: number = -1;
  private generation: number = 0;
  private copyTimer: number = -1;
  private retry: number = -1;
  private stopResult?: () => void;
  private mounted: boolean = false;

  aboutToAppear(): void { this.mounted = true; this.updateSelection(); }
  aboutToDisappear(): void {
    this.mounted = false;
    clearTimeout(this.copyTimer);
    this.releaseResult();
  }

  private tool(): boolean { return this.row?.kind === 'tool' || this.row?.kind === 'subtool'; }

  private tabs(): string[] {
    const row = this.row;
    if (row?.request !== undefined) {
      return row.request.options !== undefined ? ['overview', 'options', 'usage', 'timing'] : ['overview', 'usage', 'timing'];
    }
    if (this.tool()) {
      const tabs: string[] = ['overview'];
      if (row?.argumentsText) { tabs.push('input'); }
      if (row?.content || (row?.resultSequence ?? -1) >= 0) { tabs.push('output'); }
      return [...tabs, 'schema', 'timing'];
    }
    if (row?.kind === 'system') {
      const tabs: string[] = row.prompt?.previous !== undefined ? ['diff', 'system'] : ['system'];
      if (row.prompt?.current.tools !== undefined) { tabs.push('tools'); }
      if (row.detail !== undefined) { tabs.push('raw'); }
      return tabs;
    }
    if (row?.kind === 'compaction') { return ['overview', 'raw']; }
    // WebUI 的普通记录也有计时页（TrajectoryTable.tsx:1661-1677），原生此前只给请求/工具。
    return row?.usage !== undefined ? ['overview', 'preview', 'raw', 'source', 'usage', 'timing'] :
      ['overview', 'preview', 'raw', 'source', 'timing'];
  }

  private updateSelection(): void {
    const id = this.row?.id ?? '';
    if (this.selectedId !== id || this.selectedSession !== this.sessionId) {
      this.releaseResult();
      this.selectedId = id;
      this.selectedSession = this.sessionId;
      this.active = this.tabs()[0];
    } else if (!this.tabs().includes(this.active)) {
      this.active = this.tabs()[0];
    }
    this.syncTab();
    this.announceProblem();
  }

  private choose(tab: string): void {
    this.active = tab;
    this.syncTab();
    if (this.isTabEmpty(tab)) {
      this.announce(tab === 'usage' ? $r('app.string.desktop_trace_usage_unreported') :
        $r('app.string.desktop_trace_unavailable'));
    }
  }

  /** 空态补齐：页签内容为空时按 WebUI 空态文案播报（仅显式切换页签触发）。 */
  private isTabEmpty(tab: string): boolean {
    switch (tab) {
      case 'overview':
        return false;
      case 'options':
        return this.raw(this.row?.request?.options).length === 0 && this.row?.request?.defaults === undefined;
      case 'usage':
        return this.usage(false).length === 0 && (this.row?.request === undefined || this.usage(true).length === 0);
      case 'timing': {
        if ((this.row?.started ?? 0) > 0 || (this.row?.duration ?? 0) > 0) { return false; }
        const request = this.row?.request;
        return request === undefined || (request.firstToken <= 0 && request.status !== 'running');
      }
      case 'input':
        return (this.row?.argumentsText ?? '').length === 0;
      case 'output':
        return this.resultText().length === 0;
      case 'schema':
        return this.raw(this.row?.schema).length === 0;
      case 'diff':
        return this.diff.length === 0;
      case 'system':
        return (this.row?.prompt?.current.system ?? this.row?.content ?? '').length === 0;
      case 'tools':
        return this.raw(this.row?.prompt?.current.tools).length === 0;
      case 'preview':
        return (this.row?.reasoning ?? '').length === 0 && (this.row?.content ?? '').length === 0;
      case 'source':
        return this.raw(getField(this.row?.detail, 'source') ??
          getField(getField(this.row?.detail, 'message'), 'source')).length === 0;
      default:
        return this.raw(this.row?.detail).length === 0;
    }
  }

  private announce(message: Resource): void {
    if (!this.mounted) { return; }
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    event.textResourceAnnouncedForAccessibility = message;
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private announceProblem(): void {
    const problem = this.row?.request?.problem ?? '';
    if (problem === this.announcedProblem) { return; }
    this.announcedProblem = problem;
    if (problem.length === 0) { return; }
    this.announce($r('app.string.message_error_a11y', problem));
  }

  private syncTab(): void {
    this.diffRevision++;
    this.diff = this.active === 'diff' ? desktopTracePromptDiff(this.row?.prompt) : [];
    this.syncResult();
  }

  private syncResult(): void {
    const sequence = this.mounted && this.active === 'output' ? this.row?.resultSequence ?? -1 : -1;
    if (sequence === this.watchingSeq) { return; }
    this.releaseResult();
    if (sequence >= 0 && this.sessionId && this.host !== undefined) {
      this.watchingSeq = sequence;
      this.connect();
    }
  }

  private releaseResult(): void {
    this.generation++;
    clearTimeout(this.retry);
    this.retry = -1;
    this.watchingSeq = -1;
    this.stopResult?.();
    this.stopResult = undefined;
    this.liveOutput = undefined;
  }

  private connect(): void {
    const generation = ++this.generation;
    this.stopResult = this.host?.watch(RESULT_ENDPOINT, { 'sessionId': this.sessionId, 'seq': this.watchingSeq }, {
      onItem: (frame: Object): void => {
        if (this.generation !== generation) { return; }
        const value = getField(frame, 'value');
        this.liveOutput = getBoolean(frame, 'available') === true && value !== undefined ? this.raw(value) : undefined;
      },
      onError: (code: string, _message: string): void => { this.streamClosed(generation, code === 'carrier/closed'); },
      onEnd: (): void => { this.streamClosed(generation, true); }
    });
    if (this.stopResult === undefined) { this.streamClosed(generation, true); }
  }

  private streamClosed(generation: number, mayRetry: boolean): void {
    if (generation !== this.generation) { return; }
    this.stopResult = undefined;
    this.liveOutput = undefined;
    if (mayRetry) {
      clearTimeout(this.retry);
      this.retry = setTimeout((): void => {
        if (this.mounted && this.generation === generation && this.watchingSeq >= 0) { this.connect(); }
      }, 1500);
    }
  }

  private raw(value?: Object): string { return value === undefined ? '' : (JSON.stringify(value, undefined, 2) ?? ''); }

  private resultText(): string { return this.liveOutput ?? this.row?.content ?? ''; }

  private tabLabel(tab: string): Resource {
    switch (tab) {
      case 'overview': return $r('app.string.desktop_trace_overview');
      case 'options': return $r('app.string.desktop_trace_options');
      case 'usage': return $r('app.string.desktop_trace_usage');
      case 'timing': return $r('app.string.desktop_trace_timing');
      case 'input': return $r('app.string.desktop_trace_args');
      case 'output': return $r('app.string.desktop_trace_result');
      case 'schema': return $r('app.string.desktop_trace_schema');
      case 'diff': return $r('app.string.desktop_trace_diff');
      case 'system': return $r('app.string.desktop_trace_system_prompt');
      case 'tools': return $r('app.string.desktop_trace_tool_definitions');
      case 'preview': return $r('app.string.desktop_trace_preview');
      case 'source': return $r('app.string.desktop_trace_source');
      default: return $r('app.string.desktop_trace_raw');
    }
  }

  private status(): Resource {
    const status = this.row?.request?.status;
    if (this.row?.failed || status === 'failed') { return $r('app.string.desktop_trace_failed'); }
    if (status === 'interrupted') { return $r('app.string.desktop_trace_interrupted'); }
    if (status === 'running' || (this.tool() && (this.row?.resultSequence ?? -1) < 0)) {
      return $r('app.string.desktop_trace_running');
    }
    return $r('app.string.desktop_trace_completed');
  }

  private usageLabel(field: string): Resource {
    switch (field) {
      case 'input': return $r('app.string.desktop_trace_input_tokens');
      case 'cacheRead': return $r('app.string.desktop_trace_cache_read');
      case 'cacheWrite': return $r('app.string.desktop_trace_cache_write');
      case 'uncached': return $r('app.string.desktop_trace_input_other');
      case 'output': return $r('app.string.desktop_trace_output_tokens');
      case 'content': return $r('app.string.desktop_trace_output_content');
      default: return $r('app.string.desktop_trace_reasoning');
    }
  }

  private usage(cumulative: boolean): DesktopTraceUsageLine[] {
    const request = this.row?.request;
    return desktopTraceUsageLines(cumulative ? request?.cumulativeUsage : request?.usage ?? this.row?.usage);
  }

  private diffColor(kind: DiffLineKind): ResourceColor {
    if (kind === DiffLineKind.ADDED) { return $r('app.color.desktop_diff_added'); }
    if (kind === DiffLineKind.REMOVED) { return $r('app.color.desktop_diff_deleted'); }
    return Color.Transparent;
  }

  private diffText(line: DiffLine): string {
    return (line.kind === DiffLineKind.ADDED ? '+' : line.kind === DiffLineKind.REMOVED ? '-' : ' ') + line.text;
  }

  @Builder
  private Fact(label: Resource, value: ResourceStr) {
    Row({ space: 8 }) {
      Text(label).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
      Text(value).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).layoutWeight(1)
    }.width('100%')
  }

  private markCopied(ok: boolean): void {
    if (!this.mounted) { return; }
    const message: Resource = ok ? $r('app.string.desktop_trace_copied') : $r('app.string.desktop_trace_copy_failed');
    this.copyFeedback = message;
    this.announce(message);
    clearTimeout(this.copyTimer);
    // WebUI TrajectoryTable.tsx:2071-2095 的复制回执 1.5 秒后复位。
    this.copyTimer = setTimeout((): void => {
      this.copyTimer = -1;
      if (this.mounted) { this.copyFeedback = undefined; }
    }, 1500);
  }

  private copyAccessibility(): Resource {
    return this.copyFeedback ?? $r('app.string.desktop_trace_copy');
  }

  @Builder
  private CopyButton(copy: () => Promise<boolean>) {
    Row({ space: 6 }) {
      Blank()
      if (this.copyFeedback !== undefined) {
        Text(this.copyFeedback).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
          .accessibilityLevel('no')
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_session_copy')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
      }.width(30).height(28).padding(0)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .accessibilityText(this.copyAccessibility())
        .onClick((): void => {
          void copy().then((ok: boolean): void => { this.markCopied(ok); },
            (): void => { this.markCopied(false); });
        }).hoverEffect(HoverEffect.Auto)
    }.width('100%')
  }

  @Builder
  private Code(content: string, key: string) {
    if (content.length > 0) {
      this.CopyButton((): Promise<boolean> => copyText(content))
      Text(content).key(key).fontSize(this.codeSize).fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice)
        .fontColor($r('sys.color.font_primary')).width('100%').padding(8).borderRadius(Radius.S)
        .backgroundColor($r('app.color.workspace_panel'))
    } else {
      Text($r('app.string.desktop_trace_unavailable')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
    }
  }

  @Builder
  private Result() {
    if (this.resultText().length > 0) {
      this.CopyButton((): Promise<boolean> => copyText(this.resultText()))
      Text(this.resultText()).key('desktopTraceToolOutput').fontSize(this.codeSize).fontFamily(this.codeFamily)
        .copyOption(CopyOptions.LocalDevice).fontColor($r('sys.color.font_primary'))
        .width('100%').padding(8).borderRadius(Radius.S).backgroundColor($r('app.color.workspace_panel'))
    } else {
      Text($r('app.string.desktop_trace_unavailable')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
    }
  }

  @Builder
  private Overview(request?: DesktopTraceRequest) {
    this.Fact($r('app.string.desktop_trace_status'), this.status())
    if (request !== undefined) {
      if (request.provider) { this.Fact($r('app.string.desktop_trace_provider'), request.provider) }
      if (request.model) { this.Fact($r('app.string.desktop_trace_model'), request.model) }
      this.Fact($r('app.string.desktop_trace_calls'), String(request.toolCalls))
      if (request.subCalls > 0) { this.Fact($r('app.string.desktop_trace_subcalls'), String(request.subCalls)) }
      if (request.retry !== undefined) {
        this.Code(this.raw(request.retry), 'desktopTraceRetryInfo')
      }
      if (request.problem) {
        Text(request.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
          .accessibilityText($r('app.string.message_error_a11y', request.problem))
      }
      if (request.result) {
        Button(request.purpose === 'compaction' ? $r('app.string.desktop_trace_compaction') :
          $r('app.string.desktop_trace_assistant'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopTraceRequestAssistant').height(32).fontSize(Fs.CAPTION)
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.onRecord(request.result ?? ''); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      }
    } else if (this.row?.title) {
      Text(this.row?.title ?? '').fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
    }
    if (this.row?.content) {
      Text(this.row?.content ?? '').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary')).maxLines(5)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
  }

  @Builder
  private Usage(cumulative: boolean) {
    if (this.usage(cumulative).length > 0) {
      ForEach(this.usage(cumulative), (line: DesktopTraceUsageLine): void => {
        Row({ space: 8 }) {
          Text(this.usageLabel(line.metric)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
          Text($r('app.string.desktop_trace_tokens', line.amount)).fontSize(Fs.CAPTION)
            .key('desktopTraceUsage-' + (cumulative ? 'cumulative-' : 'request-') + line.metric)
            .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        }.width('100%').padding({ left: line.detail ? 12 : 0 })
      }, (line: DesktopTraceUsageLine): string => line.metric + ':' + line.amount)
    } else {
      Text($r('app.string.desktop_trace_usage_unreported')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
    }
  }

  @Builder
  private UsagePanel() {
    if (this.row?.request !== undefined) {
      Text($r('app.string.desktop_trace_this_request')).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
    }
    this.Usage(false)
    if (this.row?.request !== undefined) {
      Text(this.historyIncomplete ? $r('app.string.desktop_trace_loaded_cumulative') :
        $r('app.string.desktop_trace_session_cumulative')).key('desktopTraceCumulativeHeading')
        .fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium).padding({ top: 8 })
      this.Usage(true)
    }
  }

  @Builder
  private PromptDiff() {
    ForEach(this.diff, (section: DesktopPromptDiffSection): void => {
      Column({ space: 4 }) {
        Text(this.tabLabel(section.id)).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
        ForEach(section.hunks, (hunk: DesktopPromptHunk, index: number): void => {
          Column() {
            Text(hunk.header).fontSize(this.codeSize).fontFamily(this.codeFamily).width('100%')
              .fontColor($r('sys.color.font_tertiary')).padding({ left: 6, top: 4, bottom: 4 })
            ForEach(hunk.lines, (line: DiffLine): void => {
              Text(this.diffText(line)).fontSize(this.codeSize).fontFamily(this.codeFamily).width('100%')
                .copyOption(CopyOptions.LocalDevice).padding({ left: 6, right: 6 })
                .backgroundColor(this.diffColor(line.kind))
            }, (_line: DiffLine, offset: number): string => String(offset))
          }.width('100%').borderRadius(Radius.S).clip(true).backgroundColor($r('app.color.workspace_panel'))
        }, (hunk: DesktopPromptHunk, index: number): string => hunk.header + ':' + index)
      }.key('desktopTracePromptDiff-' + section.id).width('100%').alignItems(HorizontalAlign.Start)
    }, (section: DesktopPromptDiffSection): string => section.id + ':' + this.diffRevision)
  }

  private throughputText(request?: DesktopTraceRequest): string {
    if (request === undefined || request.firstToken <= 0 || request.completed <= request.firstToken) { return ''; }
    const output: number | undefined = getNumber(request.usage, 'outputTokens');
    if (output === undefined || output <= 0) { return ''; }
    return (output / ((request.completed - request.firstToken) / 1000)).toFixed(1) + ' tokens/s';
  }

  private startedText(): string {
    const started: number = this.row?.started ?? 0;
    if (this.startedAsUnix) { return ((started / 1000).toFixed(3) + 's'); }
    return formatClock(started);
  }

  @Builder
  private Timing(request?: DesktopTraceRequest) {
    if ((this.row?.started ?? 0) > 0) {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_trace_started')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        Text(this.startedText()).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).layoutWeight(1)
          .focusable(true).focusOnTouch(false).focusBox(desktopFocusBox())
          .accessibilityText(this.startedAsUnix ? $r('app.string.desktop_trace_unix_time') :
            $r('app.string.desktop_trace_started'))
          .onKeyEvent((event: KeyEvent): boolean => {
            if (event.type !== KeyType.Down ||
              (event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_SPACE)) { return false; }
            this.startedAsUnix = !this.startedAsUnix;
            return true;
          })
          .onClick((): void => { this.startedAsUnix = !this.startedAsUnix; })
      }.width('100%')
    }
    if ((this.row?.duration ?? 0) > 0) {
      this.Fact($r('app.string.desktop_trace_duration'), formatDuration(this.row?.duration ?? 0))
    }
    if (request !== undefined && request.firstToken > 0) {
      this.Fact($r('app.string.desktop_trace_ttft'), formatDuration(request.firstToken - request.started))
      if (request.completed > 0) {
        this.Fact($r('app.string.desktop_trace_generation'), formatDuration(request.completed - request.firstToken))
        if (this.throughputText(request) !== '') {
          this.Fact($r('app.string.desktop_trace_throughput'), this.throughputText(request));
        }
      }
    }
    if ((this.row?.duration ?? 0) <= 0 && request?.status !== 'running') {
      Text($r('app.string.desktop_trace_unavailable')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
    }
  }

  @Builder
  private Body() {
    if (this.active === 'overview') { this.Overview(this.row?.request) }
    else if (this.active === 'options') {
      this.Code(this.raw(this.row?.request?.options), 'desktopTraceRequestOptions')
      if (this.row?.request?.defaults !== undefined) {
        Text($r('app.string.desktop_trace_adapter_defaults')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        this.Code(this.raw(this.row?.request?.defaults), 'desktopTraceAdapterDefaults')
      }
    } else if (this.active === 'usage') { this.UsagePanel() }
    else if (this.active === 'timing') { this.Timing(this.row?.request) }
    else if (this.active === 'input') { this.Code(this.row?.argumentsText ?? '', 'desktopTraceToolInput') }
    else if (this.active === 'output') { this.Result() }
    else if (this.active === 'schema') { this.Code(this.raw(this.row?.schema), 'desktopTraceToolSchema') }
    else if (this.active === 'diff') { this.PromptDiff() }
    else if (this.active === 'system') {
      this.Code(this.row?.prompt?.current.system ?? this.row?.content ?? '', 'desktopTraceSystemPrompt')
    } else if (this.active === 'tools') {
      this.Code(this.raw(this.row?.prompt?.current.tools), 'desktopTraceSystemTools')
    }
    else if (this.active === 'preview') {
      if (this.row?.reasoning) {
        Text($r('app.string.desktop_trace_reasoning')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        MarkdownRenderer({ text: this.row?.reasoning ?? '' })
      }
      MarkdownRenderer({ text: this.row?.content ?? '' })
    } else if (this.active === 'source') {
      this.Code(this.raw(getField(this.row?.detail, 'source') ??
        getField(getField(this.row?.detail, 'message'), 'source')), 'desktopTraceEventSource')
    } else {
      this.Code(this.raw(this.row?.detail), 'desktopTraceEventRaw')
    }
  }

  build() {
    Column() {
      Row({ space: 7 }) {
        if (this.row?.request !== undefined) {
          Text($r('app.string.desktop_trace_request_number', this.row?.request?.number ?? 0))
            .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).layoutWeight(1)
        } else {
          Text(this.row?.title || $r('app.string.desktop_trace_event')).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }.key('desktopTraceInspectorClose').width(32).height(32).padding(0)
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .accessibilityText($r('app.string.desktop_trace_close_details')).onClick(this.onClose).hoverEffect(HoverEffect.Auto)
      }.width('100%').height(38)
      Scroll() {
        Row({ space: 4 }) {
          ForEach(this.tabs(), (tab: string): void => {
            Button(this.tabLabel(tab), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopTraceInspectorTab-' + tab).height(28).fontSize(Fs.CAPTION)
              .focusOnTouch(false).focusBox(desktopFocusBox())
              .accessibilitySelected(this.active === tab)
              .backgroundColor(this.active === tab ? $r('app.color.workspace_selection') : Color.Transparent)
              .onClick((): void => { this.choose(tab); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)
          }, (tab: string): string => tab)
        }
        .accessibilityRole(AccessibilityRoleType.TAB_BAR)
        .accessibilityText($r('app.string.desktop_trace_event_details'))
      }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).align(Alignment.Start)
      .fadingEdge(true)
      Scroll() {
        Column({ space: 6 }) {
          this.Body()
        }.key('desktopTraceInspectorBody').alignItems(HorizontalAlign.Start).width('100%').padding({ top: 6, bottom: 10 })
      }.layoutWeight(1).width('100%').scrollBar(BarState.Auto).align(Alignment.TopStart)
      .fadingEdge(true)
    }.key('desktopTraceInspector').width('100%').height('100%').padding({ left: 10, right: 10 })
      .accessibilityText($r('app.string.desktop_trace_event_details'))
      .border({ width: { left: 0.5 }, color: $r('app.color.workspace_border') })
  }
}
