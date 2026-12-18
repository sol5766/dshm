import { checkPiAiModelReasoning, emptyModelRow, piAiReasoningWireValid, readPiAiReasoningEntries, Fs, Radius } from 'appstate';
import type { PiAiModelRow, PiAiReasoningEntry, PiAiReasoningProtocol } from 'appstate';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from '../desktop/DesktopMenuOptions';
import { desktopPiAiAddReasoningLevel, desktopPiAiChangeReasoningLevel, desktopPiAiChangeReasoningWire,
  desktopPiAiReasoningChoices, desktopPiAiReasoningEnabled, desktopPiAiReasoningLabel, desktopPiAiReasoningModel }
  from '../desktop/DesktopPiAiReasoning';
import { controlMaterial } from 'platform';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import { desktopFocusBox } from '../desktop/DesktopFocus';

@Component
export struct PiAiModelReasoning {
  @Prop model: PiAiModelRow = emptyModelRow();
  @Prop rowIndex: number = 0;
  @Prop protocol: PiAiReasoningProtocol = { levels: [], levelsOnly: false };
  @Prop editingEnabled: boolean = true;
  onChange: (model: PiAiModelRow) => void = (_model: PiAiModelRow): void => {};
  @State private typingLevel: string = '';
  @State private typingText: string = '';
  @State private helpVisible: boolean = false;
  @State private addHovered: boolean = false;
  @State private helpHovered: boolean = false;
  @State private helpFocused: boolean = false;
  @State private focusedWireKey: string = '';

  private entries(): PiAiReasoningEntry[] { return readPiAiReasoningEntries(this.model) ?? []; }

  private reasoningOn(): boolean { return readPiAiReasoningEntries(this.model) !== undefined; }

  private levelAt(index: number): string { return this.entries()[index]?.level ?? ''; }

  private wireAt(index: number): string {
    const entry = this.entries()[index];
    if (entry === undefined) { return ''; }
    if (!this.protocol.levelsOnly && this.typingLevel === entry.level) { return this.typingText; }
    return typeof entry.wire === 'string' ? entry.wire : '';
  }

  private changeOn(enabled: boolean): void {
    if (!this.editingEnabled || enabled === this.reasoningOn()) { return; }
    this.typingLevel = '';
    this.onChange(desktopPiAiReasoningEnabled(this.model, enabled, this.protocol.levels));
  }

  private levelMenu(index: number): DesktopSettingsChoiceItem[] {
    const selected = this.levelAt(index);
    return desktopPiAiReasoningChoices(this.entries(), selected, this.protocol.levels).map((level: string): DesktopSettingsChoiceItem => ({
      key: 'desktopReasoningLevel-' + level, label: level, selected: level === selected,
      action: (): void => {
        if (!this.editingEnabled) { return; }
        this.typingLevel = '';
        this.onChange(desktopPiAiChangeReasoningLevel(this.model, index, level, this.protocol));
      }
    }));
  }

  private canEditWire(index: number): boolean {
    return this.editingEnabled && !this.protocol.levelsOnly && this.levelAt(index) !== 'off';
  }

  private editWire(index: number, value: string): void {
    if (!this.canEditWire(index)) { return; }
    this.typingLevel = this.levelAt(index);
    this.typingText = value;
    this.onChange(desktopPiAiChangeReasoningWire(this.model, index, value));
  }

  private leaveWire(index: number): void {
    this.typingLevel = '';
    const entry = this.entries()[index];
    if (this.canEditWire(index) && entry !== undefined && !piAiReasoningWireValid(entry)) {
      this.onChange(desktopPiAiChangeReasoningWire(this.model, index, ''));
    }
  }

  private removeLevel(index: number): void {
    if (!this.editingEnabled) { return; }
    this.typingLevel = '';
    this.onChange(desktopPiAiReasoningModel(this.model, this.entries()
      .filter((_entry: PiAiReasoningEntry, at: number): boolean => at !== index)));
  }

  private canAddLevel(): boolean {
    const used = new Set<string>(this.entries().map((entry: PiAiReasoningEntry): string => entry.level));
    return this.editingEnabled && this.protocol.levels.some((level: string): boolean => !used.has(level));
  }

  private keyFor(action: string, index: number): string { return 'desktopPiAiReasoning-' + action + '-' + this.rowIndex + '-' + index; }

  @Builder
  private Help() {
    Column() {
      Text($r('app.string.desktop_model_reasoning_help_text')).fontSize(Fs.COMPACT).lineHeight(20)
        .fontColor($r('sys.color.font_primary')).width('100%')
    }.key('desktopPiAiReasoningHelp-' + this.rowIndex).width(300).padding(12)
  }

  @Builder
  private EffortRow(index: number) {
    Row({ space: 6 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Row({ space: 6 }) {
          // WebUI `.selectInput` 文本档 14/22（`.modelReasoningRow .selectInput` 仅放宽 max-width）。
          Text(this.levelAt(index)).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 选择器文本 14/22（W:ModelsSection.module.css:1031）
            .layoutWeight(1).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true).accessibilityLevel('no')
        }.width('100%')
      }.key(this.keyFor('level', index)).layoutWeight(1).height(32).borderRadius(Radius.M)
        .systemMaterial(controlMaterial())
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_model_reasoning_level_at', (index + 1).toString()))
        .enabled(this.editingEnabled).bindMenu(desktopSettingsChoiceMenu(this.levelMenu(index)), desktopMenuOptions(Placement.BottomLeft)).fontSize(Fs.COMPACT)
      // WebUI `.input`（ModelsSection.module.css:1065-1078）+ `.modelReasoningValueInput`（:1035-1038）：
      // 32 高 / radius-md(12) / 0.5 l4 发丝 / bg-layer-1 / 0 10 内距 / 13 号等宽。
      TextInput({ text: this.wireAt(index), placeholder: this.levelAt(index) === 'off' ?
        $r('app.string.desktop_model_reasoning_off') : this.levelAt(index) })
        .key(this.keyFor('wire', index)).fontSize(Fs.COMPACT).height(32).layoutWeight(1)
        .fontFamily('monospace').borderRadius(Radius.M)
        .backgroundColor($r('app.color.desktop_surface_layer1'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.focusedWireKey === this.keyFor('wire', index) ?
          $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
        .padding({ left: 10, right: 10 }).placeholderColor($r('sys.color.font_tertiary'))
        .opacity(this.canEditWire(index) ? 1 : 0.6)
        .accessibilityText($r('app.string.desktop_model_reasoning_wire_for', this.levelAt(index)))
        .enabled(this.canEditWire(index)).onChange((value: string): void => { this.editWire(index, value); })
        .onFocus((): void => { this.focusedWireKey = this.keyFor('wire', index); })
        .onBlur((): void => {
          if (this.focusedWireKey === this.keyFor('wire', index)) { this.focusedWireKey = ''; }
          this.leaveWire(index);
        })
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_trash')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
      }.key(this.keyFor('remove', index)).width(28).height(28).padding(0).borderRadius(Radius.S)
        .accessibilityText($r('app.string.desktop_model_reasoning_remove', this.levelAt(index)))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .enabled(this.editingEnabled).onClick((): void => { this.removeLevel(index); })
    }.width('100%')
  }

  build() {
    Column({ space: 6 }) {
      // WebUI `.modelReasoningHead`（ModelsSection.module.css:1016-1021）：gap 8。
      Row({ space: 8 }) {
        // `.modelReasoningLabel` 复用 `.modelFieldLabel`（:996-1000）：12/18 label-tertiary。
        Text($r('app.string.desktop_model_reasoning_title')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI .modelFieldLabel 12/18（W:ModelsSection.module.css:996）
          .fontColor($r('sys.color.font_tertiary'))
        // WebUI `.helpButton`（ModelsSection.module.css:326-340）：16×16、0.5 border-l3、50%、
        // 透明底、11/15 label-tertiary。
        Button('?', { type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.MICRO).padding(0)
          .key('desktopPiAiReasoningHelpButton-' + this.rowIndex).width(16).height(16)
          .fontColor(this.helpHovered || this.helpFocused ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
          .borderRadius(Radius.PILL)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.helpHovered || this.helpFocused ?
            $r('sys.color.font_tertiary') : $r('app.color.desktop_hairline_l3') })
          .backgroundColor(Color.Transparent)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_model_reasoning_help'))
          .onHover((hovered: boolean): void => { this.helpHovered = hovered; })
          .onFocus((): void => { this.helpFocused = true; })
          .onBlur((): void => { this.helpFocused = false; })
          .onClick((): void => { this.helpVisible = !this.helpVisible; })
          .bindPopup(this.helpVisible, { builder: this.Help(), placement: Placement.Right, enableArrow: false,
            systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
            onStateChange: (event): void => { if (!event.isVisible) { this.helpVisible = false; } } })
        Blank()
        Toggle({ type: ToggleType.Switch, isOn: this.reasoningOn() }).systemMaterial(controlMaterial())
          .key('desktopPiAiReasoningToggle-' + this.rowIndex)
          .accessibilityText($r('app.string.desktop_model_reasoning_title_at', (this.rowIndex + 1).toString()))
          .enabled(this.editingEnabled).onChange((enabled: boolean): void => { this.changeOn(enabled); })
      }.width('100%').alignItems(VerticalAlign.Center)
      if (this.reasoningOn()) {
        if (this.entries().length > 0) {
          Row({ space: 6 }) {
            Text($r('app.string.desktop_model_reasoning_level')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.modelFieldLabel` 12/18（W:ModelsSection.module.css:996）
              .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
            Text($r('app.string.desktop_model_reasoning_wire')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.modelFieldLabel` 12/18（W:ModelsSection.module.css:996）
              .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
            Blank().width(28)
          }.width('100%')
        }
        ForEach(this.entries(), (_entry: PiAiReasoningEntry, index: number): void => {
          this.EffortRow(index)
        }, (_entry: PiAiReasoningEntry, index: number): string => index.toString())
        if (checkPiAiModelReasoning(this.model, this.protocol) !== '') {
          Text(desktopPiAiReasoningLabel(checkPiAiModelReasoning(this.model, this.protocol)))
            .key('desktopPiAiReasoningError-' + this.rowIndex).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1186）
            .width('100%').fontColor($r('app.color.desktop_state_error_primary'))
        }
        // WebUI `.addModelButton`（ModelsSection.module.css:1040-1063）：32 高、padding 0 10、
        // 0.5 border-l3、radius-md(12)、透明底、12/18 label-primary、gap 6、margin-top 4、按内容宽。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            Image($r('app.media.dsh_reference_menu_plus')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            Text($r('app.string.desktop_model_reasoning_add')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.addModelButton` 12/18（W:ModelsSection.module.css:1053）
              .fontColor($r('sys.color.font_primary'))
          }
        }.key('desktopPiAiReasoningAdd-' + this.rowIndex).height(32).padding({ left: 10, right: 10 }).margin({ top: 4 })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .borderRadius(Radius.M).hoverEffect(HoverEffect.None)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
          .backgroundColor(this.addHovered && this.canAddLevel() ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => { this.addHovered = hovered; })
          .enabled(this.canAddLevel()).onClick((): void => {
            if (this.canAddLevel()) { this.onChange(desktopPiAiAddReasoningLevel(this.model, this.protocol.levels)); }
          }).fontSize(Fs.COMPACT)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
