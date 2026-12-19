import { getArray, getBoolean, getField, getString } from 'connection';
import { accessibility } from '@kit.AccessibilityKit';
import { controlMaterial } from 'platform';
import { SETTINGS_CONFLICT, SETTINGS_DESCRIBE_ENDPOINT, SETTINGS_MUTATE_ENDPOINT } from 'dshcompat';
import { DesktopHostActions, desktopHostProblem } from './DesktopHostActions';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from './DesktopMenuOptions';
import { desktopPluginInteger, desktopPluginPathOps, readDesktopPluginDocument } from './DesktopPluginSettingsModel';
import type { DesktopPluginDocument, DesktopPluginEdit } from './DesktopPluginSettingsModel';
import { DESKTOP_TIMELINE_NS, desktopTimelineMilliseconds, desktopTimelinePeriod, desktopTimelinePeriodEdits,
  desktopTimelinePeriods, desktopTimelineSummary, desktopTimelineTask, desktopTimelineValidPeriods, TIMELINE_DEFAULT_SUMMARY,
  TIMELINE_DEFAULT_TASK, TIMELINE_HISTORY_MS, TIMELINE_LANGUAGES, TIMELINE_MAX_LEVELS,
  TIMELINE_PROMPT_LIMIT } from './DesktopTimelineSettingsModel';
import type { DesktopTimelinePeriod } from './DesktopTimelineSettingsModel';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopTimelineSettings {
  host?: DesktopHostActions;
  @State private document?: DesktopPluginDocument = undefined;
  @State private writable: boolean = false;
  @State private reading: boolean = false;
  @State private saving: boolean = false;
  @State @Watch('feedbackChanged') private conflict: boolean = false;
  @State @Watch('feedbackChanged') private saved: boolean = false;
  @State @Watch('feedbackChanged') private error: string = '';
  @State private edits: DesktopPluginEdit[] = [];
  @State private periods: DesktopTimelinePeriod[] = [];
  @State private level: number = -1;
  @State private hoveredSave: boolean = false;
  @State private hoveredDiscard: boolean = false;
  @State private hoveredAddPeriod: boolean = false;
  private active: boolean = false;
  private nextId: number = 0;
  private lastFeedback: string = '';

  aboutToAppear(): void { this.active = true; this.load(); }
  aboutToDisappear(): void { this.active = false; this.lastFeedback = ''; }

  /** 错误/冲突/保存态单次动态播报（SDK 无 live region，用官方 announce 事件）。 */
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

  private feedbackKey(message: ResourceStr): string {
    return typeof message === 'string' ? 's:' + message : 'r:' + String(message.id);
  }

  private feedbackChanged(): void {
    let message: ResourceStr = '';
    if (this.conflict) { message = $r('app.string.desktop_timeline_conflict'); }
    else if (this.error !== '') { message = this.error; }
    else if (this.saved) { message = $r('app.string.desktop_timeline_saved'); }
    if (message === '') { this.lastFeedback = ''; return; }
    const key = this.feedbackKey(message);
    if (key === this.lastFeedback) { return; }
    this.lastFeedback = key;
    this.announce(message);
  }

  private async load(): Promise<void> {
    if (this.reading || !this.active) { return; }
    this.reading = true;
    this.error = '';
    this.saved = false;
    const result = await this.host?.call(SETTINGS_DESCRIBE_ENDPOINT);
    if (!this.active) { return; }
    this.reading = false;
    if (!result?.ok) {
      this.error = result === undefined ? '' : desktopHostProblem(result);
      this.writable = false;
      return;
    }
    this.writable = getBoolean(result.value, 'writable') === true;
    const raw = (getArray(result.value, 'namespaces') ?? []).find((item: Object): boolean =>
      getString(item, 'ns') === DESKTOP_TIMELINE_NS);
    this.accept(readDesktopPluginDocument(raw));
  }

  private accept(document?: DesktopPluginDocument): void {
    this.document = document;
    this.edits = [];
    this.periods = desktopTimelinePeriods(document?.value).map((row: DesktopTimelinePeriod): DesktopTimelinePeriod => {
      return { id: this.nextId++, text: row.text, hour: row.hour, prompt: row.prompt };
    });
    this.level = -1;
    this.conflict = false;
  }

  private canEdit(): boolean { return this.document !== undefined && this.writable && !this.reading && !this.saving; }

  private baseline(field: string): Object {
    const value = getField(this.document?.value, field);
    if (value !== undefined) { return value; }
    switch (field) {
      case 'language': return 'ui';
      case 'progressDecimals': return 2;
      case 'reminderIterations': return 24;
      case 'allowTodo': return false;
      case 'taskPrompt': return desktopTimelineTask(this.document?.value);
      case 'summaryPrompt': return desktopTimelineSummary(this.document?.value);
      default: return true;
    }
  }

  private value(field: string): Object {
    return this.edits.find((edit: DesktopPluginEdit): boolean => edit.field === field)?.value ?? this.baseline(field);
  }

  private markEdited(): void {
    this.saved = false;
    if (!this.conflict) { this.error = ''; }
  }

  private stage(field: string, value: Object): void {
    if (!this.canEdit()) { return; }
    const next = this.edits.filter((edit: DesktopPluginEdit): boolean => edit.field !== field);
    if (String(value) !== String(this.baseline(field))) {
      next.push({ namespace: DESKTOP_TIMELINE_NS, field: field, value: value });
    }
    this.edits = next;
    this.markEdited();
  }

  private replacePeriod(id: number, text: string, hour: boolean, prompt: string): void {
    if (!this.canEdit()) { return; }
    const next: DesktopTimelinePeriod = { id: id, text: text, hour: hour, prompt: prompt };
    this.periods = this.periods.map((row: DesktopTimelinePeriod): DesktopTimelinePeriod => row.id === id ? next : row);
    this.markEdited();
  }

  private onPeriodText(id: number, text: string): void {
    const row = this.periods.find((item: DesktopTimelinePeriod): boolean => item.id === id);
    if (row !== undefined && text !== row.text) { this.replacePeriod(id, text, row.hour, row.prompt); }
  }

  private changeUnit(id: number, hour: boolean): void {
    const row = this.periods.find((item: DesktopTimelinePeriod): boolean => item.id === id);
    if (row === undefined || row.hour === hour) { return; }
    const ms = desktopTimelineMilliseconds(row);
    const text = Number.isFinite(ms) ? desktopTimelinePeriod(id, ms, row.prompt, hour).text : row.text;
    this.replacePeriod(id, text, hour, row.prompt);
  }

  private addPeriod(): void {
    if (!this.canEdit() || !this.canAddPeriod()) { return; }
    const last = desktopTimelineMilliseconds(this.periods[this.periods.length - 1]);
    const id = this.nextId++;
    const next = desktopTimelinePeriod(id, Math.min(last * 2, TIMELINE_HISTORY_MS), '');
    this.periods = [...this.periods, next];
    this.level = id;
    this.markEdited();
  }

  private canAddPeriod(): boolean {
    return this.periods.length < TIMELINE_MAX_LEVELS && this.valid() &&
      desktopTimelineMilliseconds(this.periods[this.periods.length - 1]) < TIMELINE_HISTORY_MS;
  }

  private removePeriod(id: number): void {
    if (!this.canEdit() || this.periods.length < 2) { return; }
    this.periods = this.periods.filter((row: DesktopTimelinePeriod): boolean => row.id !== id);
    if (this.level === id) { this.level = -1; }
    this.markEdited();
  }

  private selectedPrompt(): string {
    return this.periods.find((row: DesktopTimelinePeriod): boolean => row.id === this.level)?.prompt ??
      String(this.value('summaryPrompt'));
  }

  private setSelectedPrompt(prompt: string): void {
    const row = this.periods.find((entry: DesktopTimelinePeriod): boolean => entry.id === this.level);
    if (row === undefined) { this.stage('summaryPrompt', prompt); }
    else { this.replacePeriod(row.id, row.text, row.hour, prompt); }
  }

  private valid(): boolean {
    const summary = String(this.value('summaryPrompt'));
    const decimals = Number(this.value('progressDecimals'));
    return desktopTimelineValidPeriods(this.periods) && TIMELINE_LANGUAGES.includes(String(this.value('language'))) &&
      Number.isInteger(decimals) && decimals >= 0 && decimals <= 3 &&
      desktopPluginInteger(String(this.value('reminderIterations'))) !== undefined &&
      !!summary.trim() && summary.length <= TIMELINE_PROMPT_LIMIT &&
      String(this.value('taskPrompt')).length <= TIMELINE_PROMPT_LIMIT;
  }

  private dirty(): boolean {
    return this.edits.length > 0 || desktopTimelinePeriodEdits(this.document?.value, this.periods).length > 0;
  }

  private saveEnabled(): boolean {
    return this.canEdit() && this.dirty() && this.valid() && !this.conflict;
  }

  private async save(): Promise<void> {
    const host = this.host;
    const document = this.document;
    if (host === undefined || document === undefined || !this.canEdit() || this.conflict || !this.dirty() || !this.valid()) {
      return;
    }
    const changes = this.edits.map((edit: DesktopPluginEdit): DesktopPluginEdit => ({
      namespace: DESKTOP_TIMELINE_NS, field: edit.field,
      value: edit.field === 'reminderIterations' ? Number(edit.value) : edit.value
    })).concat(desktopTimelinePeriodEdits(document.value, this.periods));
    this.saving = true;
    this.error = '';
    const result = await host.call(SETTINGS_MUTATE_ENDPOINT, { 'ns': DESKTOP_TIMELINE_NS,
      'expectedRevision': document.revision, 'ops': desktopPluginPathOps(changes, DESKTOP_TIMELINE_NS) });
    if (!this.active) { return; }
    this.saving = false;
    if (!result.ok) {
      this.conflict = result.error?.code === SETTINGS_CONFLICT;
      this.error = this.conflict ? '' : desktopHostProblem(result);
      return;
    }
    const updated = readDesktopPluginDocument(result.value);
    if (updated?.id === DESKTOP_TIMELINE_NS) { this.accept(updated); }
    else { await this.load(); }
    if (this.active && !this.error) { this.saved = true; }
  }

  private discard(): void {
    if (this.conflict) { this.load(); }
    else {
      this.accept(this.document);
      this.error = '';
      this.saved = false;
    }
  }

  private languageLabel(id: string): ResourceStr {
    switch (id) {
      case 'ui': return $r('app.string.desktop_timeline_language_ui');
      case 'chat': return $r('app.string.desktop_timeline_language_chat');
      case 'zh-CN': return '简体中文';
      case 'ja': return '日本語';
      case 'es': return 'Español';
      case 'fr': return 'Français';
      case 'de': return 'Deutsch';
      case 'ru': return 'Русский';
      case 'pt': return 'Português';
      default: return 'English';
    }
  }

  private languageOptions(): DesktopSettingsChoiceItem[] {
    return TIMELINE_LANGUAGES.map((id: string): DesktopSettingsChoiceItem => ({
      key: 'desktopTimelineLanguage-' + id, label: this.languageLabel(id),
      selected: this.value('language') === id,
      action: (): void => { this.stage('language', id); }
    }));
  }

  private decimalOptions(): DesktopSettingsChoiceItem[] {
    return [0, 1, 2, 3].map((value: number): DesktopSettingsChoiceItem => ({
      key: 'desktopTimelineDecimals-' + value.toString(), label: String(value),
      selected: this.value('progressDecimals') === value,
      action: (): void => { this.stage('progressDecimals', value); }
    }));
  }

  @Builder
  private SwitchField(field: string, title: Resource, invert: boolean = false) {
    Row({ space: 10 }) {
      Text(title).layoutWeight(1).fontSize(Fs.SECONDARY)
      Toggle({ type: ToggleType.Switch, isOn: this.value(field) === !invert }).systemMaterial(controlMaterial()).enabled(this.canEdit())
        .key('desktopTimelineSetting-' + field).accessibilityText(title)
        .onChange((value: boolean): void => { this.stage(field, invert ? !value : value); })
    }.width('100%')
  }

  @Builder
  private Period(row: DesktopTimelinePeriod, index: number) {
    Row({ space: 6 }) {
      Button($r('app.string.desktop_timeline_level', index + 1),
        { type: ButtonType.Normal, buttonStyle: this.level === row.id ? ButtonStyleMode.NORMAL : ButtonStyleMode.TEXTUAL })
        .key('desktopTimelineSelectLevel-' + index).accessibilitySelected(this.level === row.id)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.level = row.id; }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      TextInput({ text: row.text }).type(InputType.NUMBER_DECIMAL).layoutWeight(1).height(36)
        .key('desktopTimelinePeriod-' + index).enabled(this.canEdit())
        .accessibilityText($r('app.string.desktop_timeline_period', index + 1))
        // R51 F18：input[type=number] r12 / 0.5 border-l1 / bg-base；周期输入用 CSS padding 6 4 的左右侧。
        .fontSize(Fs.COMPACT).padding({ left: 4, right: 4 }).borderRadius(Radius.M)
        .backgroundColor($r('app.color.workspace_canvas'))
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
        .onChange((text: string): void => { this.onPeriodText(row.id, text); })
      Button(row.hour ? $r('app.string.desktop_timeline_hours') : $r('app.string.desktop_timeline_minutes'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .enabled(this.canEdit()).key('desktopTimelinePeriodUnit-' + index).focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityDescription(row.hour ? $r('app.string.desktop_timeline_hours') : $r('app.string.desktop_timeline_minutes'))
        .bindMenu(desktopSettingsChoiceMenu([
          { key: 'desktopTimelineUnit-' + index + '-minutes', label: $r('app.string.desktop_timeline_minutes'),
            selected: !row.hour, action: (): void => { this.changeUnit(row.id, false); } },
          { key: 'desktopTimelineUnit-' + index + '-hours', label: $r('app.string.desktop_timeline_hours'),
            selected: row.hour, action: (): void => { this.changeUnit(row.id, true); } }
        ]), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      // timeline.css:74,319 `.timeline-delete` 取 --dsw-alias-state-error-primary。
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_trash')).width(16).height(16).supportSvg2(true)
          .colorFilter($r('app.color.desktop_state_error_primary')).accessibilityLevel('no')
      }.width(32).padding(0).enabled(this.canEdit() && this.periods.length > 1)
        .key('desktopTimelineRemovePeriod-' + index)
        .accessibilityText($r('app.string.desktop_timeline_remove_level', index + 1))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.removePeriod(row.id); }).hoverEffect(HoverEffect.Auto)
    }.width('100%')
  }

  @Builder
  private Prompts() {
    Row({ space: 8 }) {
      Text(this.level < 0 ? $r('app.string.desktop_timeline_global_prompt') : $r('app.string.desktop_timeline_level_prompt'))
        .fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium).layoutWeight(1)
      Button($r('app.string.desktop_timeline_reset_prompt'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopTimelineResetSummaryPrompt').enabled(this.canEdit())
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_timeline_reset_prompt'))
        .accessibilityDescription(this.level < 0 ? $r('app.string.desktop_timeline_global_prompt') :
          $r('app.string.desktop_timeline_level_prompt'))
        .onClick((): void => { this.setSelectedPrompt(this.level < 0 ? TIMELINE_DEFAULT_SUMMARY : ''); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
    }.width('100%').margin({ bottom: 2 })
    TextArea({ text: this.selectedPrompt(), placeholder: $r('app.string.desktop_timeline_level_prompt_placeholder') })
      .height(112).width('100%').maxLength(TIMELINE_PROMPT_LIMIT).enabled(this.canEdit()).key('desktopTimelineSummaryPrompt')
      .accessibilityText(this.level < 0 ? $r('app.string.desktop_timeline_global_prompt') :
        $r('app.string.desktop_timeline_level_prompt'))
      // R51 F18：textarea r12 / 0.5 border-l1 / bg-base / padding16（保持原生高度 112）。
      .fontSize(Fs.COMPACT).padding(16).borderRadius(Radius.M)
      .backgroundColor($r('app.color.workspace_canvas'))
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .onChange((text: string): void => { if (text !== this.selectedPrompt()) { this.setSelectedPrompt(text); } })
    Text($r('app.string.desktop_timeline_count', this.selectedPrompt().length, TIMELINE_PROMPT_LIMIT))
      .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%').textAlign(TextAlign.End)
    Row({ space: 8 }) {
      Text($r('app.string.desktop_timeline_task_prompt')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).layoutWeight(1)
      Button($r('app.string.desktop_timeline_reset_prompt'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).enabled(this.canEdit())
        .key('desktopTimelineResetTaskPrompt')
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_timeline_reset_prompt'))
        .accessibilityDescription($r('app.string.desktop_timeline_task_prompt'))
        .onClick((): void => { this.stage('taskPrompt', TIMELINE_DEFAULT_TASK); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
    }.width('100%').padding({ top: 20 }).margin({ top: 10, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })
    TextArea({ text: String(this.value('taskPrompt')) }).height(112).width('100%').maxLength(TIMELINE_PROMPT_LIMIT)
      .enabled(this.canEdit()).key('desktopTimelineTaskPrompt')
      .accessibilityText($r('app.string.desktop_timeline_task_prompt'))
      // R51 F18：textarea r12 / 0.5 border-l1 / bg-base / padding16（保持原生高度 112）。
      .fontSize(Fs.COMPACT).padding(16).borderRadius(Radius.M)
      .backgroundColor($r('app.color.workspace_canvas'))
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .onChange((text: string): void => { if (text !== this.value('taskPrompt')) { this.stage('taskPrompt', text); } })
    Text($r('app.string.desktop_timeline_count', String(this.value('taskPrompt')).length, TIMELINE_PROMPT_LIMIT))
      .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%').textAlign(TextAlign.End)
  }

  build() {
    Column({ space: 10 }) {
      // R15 V15-03：timeline.css:288 `.timeline-save-actions{gap:10px}`；R59-2：timeline.css:284 `.timeline-settings h2{font-size:16px;font-weight:500}`。
      Row({ space: 10 }) {
        Text($r('app.string.desktop_timeline_settings')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).layoutWeight(1)
        if (this.document !== undefined && this.dirty()) {
          // R14 V-04：ghost md（Button.module.css .button.md h36 / pad 0 14 / r12 / 14px / label-primary）。
          // R15 V15-03：.ghost:hover:not(:disabled) → interactive-bg-hover（desktop_surface_hover）受控 hover 覆层。
          Button($r('app.string.desktop_timeline_discard'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopTimelineDiscard').enabled(!this.saving && !this.reading)
            .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
            .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary'))
            .backgroundColor(this.hoveredDiscard ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .onHover((hovered: boolean): void => { this.hoveredDiscard = hovered; })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.discard(); }).hoverEffect(HoverEffect.None)
        }
        if (this.document !== undefined) {
          // R14 V-04：.timeline-primary（pad 8 14、label-primary 底、bg-base 字、r12、disabled .4、hover primary-hover）。
          // R15 V15-03：timeline.css:290 pad 8px 14px + 13px×1.5 行高 ≈ 36。
          Button(this.saving ? $r('app.string.desktop_timeline_saving') : $r('app.string.desktop_timeline_save'), {
            type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL
          }).key('desktopTimelineSave').enabled(this.saveEnabled())
            .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
            .fontSize(Fs.SECONDARY)
            .backgroundColor(this.hoveredSave && this.saveEnabled() ? $r('app.color.desktop_approval_primary_hover') :
              $r('app.color.desktop_action_fill'))
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
            .opacity(this.saveEnabled() ? 1 : 0.4)
            .onHover((hovered: boolean): void => { this.hoveredSave = hovered && this.saveEnabled(); })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.save(); }).hoverEffect(HoverEffect.None)
        }
      }.width('100%')
      if (this.reading) { LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')) }
      // timeline.css:68-70 `.timeline-error` 取 --dsw-alias-state-error-primary；:67 `.timeline-muted` 为 label-secondary。
      if (this.conflict) {
        Text($r('app.string.desktop_timeline_conflict')).fontSize(Fs.COMPACT).key('desktopTimelineConflict')
          .fontColor($r('app.color.desktop_state_error_primary'))
      } else if (this.error) {
        Text(this.error).fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_state_error_primary'))
      } else if (this.saved) {
        Text($r('app.string.desktop_timeline_saved')).fontSize(Fs.COMPACT).key('desktopTimelineSaved')
          .fontColor($r('sys.color.font_secondary'))
      }
      if (this.document === undefined && !this.reading) {
        Text($r('app.string.desktop_timeline_unavailable')).fontSize(Fs.COMPACT)
        Button($r('app.string.desktop_experiment_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.load(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }
      if (this.document !== undefined) {
        Text($r('app.string.desktop_timeline_general')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).width('100%').padding({ top: 20 }).margin({ top: 6, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })
        Row({ space: 8 }) {
          Text($r('app.string.desktop_timeline_language')).fontSize(Fs.SECONDARY).layoutWeight(1)
          Button(this.languageLabel(String(this.value('language'))), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopTimelineLanguage').enabled(this.canEdit())
            .accessibilityDescription($r('app.string.desktop_timeline_language'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            // R51 F18：timeline.css select r12 / 0.5 border-l1 / bg-base / padding 5 8，去 systemMaterial 覆盖。
            .height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.workspace_canvas'))
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
            .bindMenu(desktopSettingsChoiceMenu(this.languageOptions()), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
        }.width('100%')
        Row({ space: 8 }) {
          Text($r('app.string.desktop_timeline_decimals')).fontSize(Fs.SECONDARY).layoutWeight(1)
          Button(String(this.value('progressDecimals')), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopTimelineDecimals').enabled(this.canEdit())
            .accessibilityDescription($r('app.string.desktop_timeline_decimals'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            // R51 F18：同上（select r12 / 0.5 border-l1 / bg-base / padding 8）。
            .height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.workspace_canvas'))
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
            .bindMenu(desktopSettingsChoiceMenu(this.decimalOptions()), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
        }.width('100%')
        this.SwitchField('segmentedProgress', $r('app.string.desktop_timeline_segmented'))
        Text($r('app.string.desktop_timeline_task_tracking')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).width('100%').padding({ top: 20 }).margin({ top: 10, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })
        this.SwitchField('allowTodo', $r('app.string.desktop_timeline_replace_todo'), true)
        this.SwitchField('autoOpenSidebar', $r('app.string.desktop_timeline_open_sidebar'))
        Row({ space: 8 }) {
          Text($r('app.string.desktop_timeline_reminder')).fontSize(Fs.SECONDARY).layoutWeight(1)
          TextInput({ text: String(this.value('reminderIterations')) }).type(InputType.Number)
            .width(88).height(34).key('desktopTimelineReminder').enabled(this.canEdit())
            .accessibilityText($r('app.string.desktop_timeline_reminder'))
            // R51 F18：input[type=number] 宽88 / r12 / 0.5 border-l1 / bg-base / padding 7 8。
            .fontSize(Fs.COMPACT).padding({ top: 7, bottom: 7, left: 8, right: 8 })
            .borderRadius(Radius.M).backgroundColor($r('app.color.workspace_canvas'))
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
            .onChange((text: string): void => {
              if (text !== String(this.value('reminderIterations'))) { this.stage('reminderIterations', text); }
            })
        }.width('100%')
        Text($r('app.string.desktop_timeline_reports')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium).width('100%').padding({ top: 20 }).margin({ top: 10, bottom: 6 }).border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })
        this.SwitchField('reportsEnabled', $r('app.string.desktop_timeline_enable_reports'))
        Button($r('app.string.desktop_timeline_global_prompt'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopTimelineSelectGlobal').accessibilitySelected(this.level < 0)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.level = -1; }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        ForEach(this.periods, (row: DesktopTimelinePeriod, index: number): void => {
          this.Period(row, index)
        }, (row: DesktopTimelinePeriod, index: number): string => String(row.id) + ':' + index + ':' + row.hour)
        // R14 V-19：.timeline-add-level（全宽 min-height 52、1.5 dashed hairline-l2、r12、label-secondary；
        // hover 描边/字 business、底 bg-layer-1，timeline.css:320,352）。
        Button($r('app.string.desktop_timeline_add_level'), {
          type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL
        }).key('desktopTimelineAddPeriod').enabled(this.canEdit() && this.canAddPeriod())
          .width('100%').constraintSize({ minHeight: 52 }).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
          .fontSize(Fs.COMPACT)
          .fontColor(this.hoveredAddPeriod ? $r('app.color.desktop_state_business_primary') :
            $r('app.color.desktop_surface_label_secondary'))
          .backgroundColor(this.hoveredAddPeriod ? $r('app.color.desktop_surface_layer1') : Color.Transparent)
          .border({
            width: 1.5, style: BorderStyle.Dashed,
            color: this.hoveredAddPeriod ? $r('app.color.desktop_state_business_primary') :
              $r('app.color.desktop_hairline_l2')
          })
          .onHover((hovered: boolean): void => {
            this.hoveredAddPeriod = hovered && this.canEdit() && this.canAddPeriod();
          }).hoverEffect(HoverEffect.None)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.addPeriod(); })
        if (!this.valid() && this.dirty()) {
          Text($r('app.string.desktop_timeline_invalid')).fontSize(Fs.COMPACT)
            .fontColor($r('app.color.desktop_state_error_primary'))
        }
        if (!this.writable) { Text($r('app.string.desktop_timeline_readonly')).fontSize(Fs.COMPACT) }
        this.Prompts()
      }
    // R59-2：WebUI `timeline.css:281` `.timeline-settings{padding:0 0 24px}` 无外卡、无底色、无圆角。
    }.key('desktopTimelineSettings').width('100%').padding({ top: 0, right: 0, bottom: 24, left: 0 })
      .alignItems(HorizontalAlign.Start)
  }
}
