import { emptyModelRow, Fs, invalidPiAiCapacity, Radius } from 'appstate';
import type { PiAiModelRow, PiAiReasoningProtocol } from 'appstate';
import { PiAiModelReasoning } from './PiAiModelReasoning';
import { desktopDeepSeekEditedInput, desktopDeepSeekModelInput } from '../desktop/DesktopDeepSeekCatalog';
import { DesktopPiAiReorderHandle } from '../desktop/DesktopPiAiReorderHandle';
import { cloneDesktopPiAiModel, desktopPiAiCapacityText, desktopPiAiEditedCapacity, desktopPiAiEditedInput,
  desktopPiAiInputModes, formatDesktopPiAiCapacity } from '../desktop/DesktopPiAiModelFields';
import type { DesktopPiAiCapacityField } from '../desktop/DesktopPiAiModelFields';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import { desktopFocusBox } from '../desktop/DesktopFocus';

@Component
export struct PiAiModelSettingsRow {
  @Prop @Watch('modelChanged') initialModel: PiAiModelRow = emptyModelRow();
  @Prop rowIndex: number = 0;
  @Prop reorderHandleId: string = '';
  @Prop removable: boolean = false;
  @Prop editingEnabled: boolean = true;
  @Prop deepSeekMode: boolean = false;
  @Prop defaultContextWindow: number = 0;
  @Prop defaultMaxTokens: number = 0;
  @Prop defaultInput?: string[] = undefined;
  @Prop inputLoading: boolean = false;
  @Prop reasoning: PiAiReasoningProtocol = { levels: [], levelsOnly: false };
  onChange: (row: PiAiModelRow) => void = (_row: PiAiModelRow): void => {};
  onRemove: () => void = (): void => {};
  onOrderStep: (direction: number) => void = (): void => {};
  onOrderHold: (pressed: boolean) => void = (): void => {};
  onOrderBegin: (event: GestureEvent, handle: Area) => void = (): void => {};
  onOrderUpdate: (event: GestureEvent) => void = (): void => {};
  onOrderEnd: (event: GestureEvent) => void = (): void => {};
  onOrderCancel: () => void = (): void => {};
  @State private model: PiAiModelRow = emptyModelRow();
  @State private expanded: boolean = false;
  @State private focusedField: string = '';

  aboutToAppear(): void { this.model = this.initialModel; }

  private modelChanged(): void { this.model = this.initialModel; }

  private update(next: PiAiModelRow): void {
    if (!this.editingEnabled || next === this.model) { return; }
    this.model = next;
    this.onChange(next);
  }

  private fieldLabel(field: DesktopPiAiCapacityField): Resource {
    return field === 'contextWindow' ? $r('app.string.desktop_model_option_context') : $r('app.string.desktop_model_option_output');
  }

  private invalidCapacity(field: DesktopPiAiCapacityField): boolean {
    return invalidPiAiCapacity(field === 'contextWindow' ? this.model.contextWindow : this.model.maxTokens);
  }

  private fieldKey(deepSeek: string, piAi: string): string {
    return (this.deepSeekMode ? 'desktopDeepSeekModel' + deepSeek : 'desktopPiAi' + piAi) + '-' + this.rowIndex;
  }

  private capacityPlaceholder(field: DesktopPiAiCapacityField): ResourceStr {
    if (!this.deepSeekMode) { return field === 'contextWindow' ? '1M' : '128K'; }
    const fallback = field === 'contextWindow' ? this.defaultContextWindow : this.defaultMaxTokens;
    return fallback > 0 ? formatDesktopPiAiCapacity(fallback) : $r('app.string.desktop_deepseek_catalog_capacity_inherited');
  }

  private updateCapacity(field: DesktopPiAiCapacityField, text: string): void {
    if (text !== desktopPiAiCapacityText(this.model, field)) {
      this.update(desktopPiAiEditedCapacity(this.model, field, text));
    }
  }

  private settleCapacity(field: DesktopPiAiCapacityField): void {
    if (!this.deepSeekMode) { return; }
    const count = field === 'contextWindow' ? this.model.contextWindow : this.model.maxTokens;
    const typed = field === 'contextWindow' ? this.model.contextWindowText : this.model.maxTokensText;
    if (typed === undefined || Number.isNaN(count)) { return; }
    const next = cloneDesktopPiAiModel(this.model);
    if (field === 'contextWindow') { next.contextWindowText = undefined; }
    else { next.maxTokensText = undefined; }
    this.model = next;
  }

  private updateIdentity(field: 'id' | 'name', value: string): void {
    if (value === (field === 'id' ? this.model.id : this.model.name)) { return; }
    const next = cloneDesktopPiAiModel(this.model);
    if (field === 'id') { next.id = value; }
    else { next.name = value; }
    this.update(next);
  }

  private inputModes(): string[] {
    return this.deepSeekMode ? desktopDeepSeekModelInput(this.model) : desktopPiAiInputModes(this.model, this.defaultInput);
  }

  private inputSelected(modality: string): boolean { return this.inputModes().includes(modality); }

  private updateInput(modality: string, checked: boolean): void {
    if (this.inputLoading) { return; }
    this.update(this.deepSeekMode ? desktopDeepSeekEditedInput(this.model, modality, checked) :
      desktopPiAiEditedInput(this.model, this.defaultInput, modality, checked));
  }

  private canToggleInput(modality: string): boolean {
    const selected = this.inputModes();
    return !this.inputLoading && this.editingEnabled && (selected.length > 1 || !selected.includes(modality));
  }

  @Builder
  private CapacityField(field: DesktopPiAiCapacityField) {
    // WebUI `.modelField`（ModelsSection.module.css:978-981）：gap 6；`.modelFieldLabel`（:986-997）：
    // 12/18 tertiary。
    Column({ space: 6 }) {
      Text(this.fieldLabel(field)).fontSize(Fs.CAPTION).lineHeight(18).width('100%')
        .fontColor($r('sys.color.font_tertiary'))
      TextInput({ text: desktopPiAiCapacityText(this.model, field), placeholder: this.capacityPlaceholder(field) })
        .key(this.fieldKey('Capacity-' + field, 'ModelCapacity-' + field))
        .accessibilityText(this.fieldLabel(field)).fontSize(Fs.SECONDARY).height(32).width('100%')
        // WebUI ModelRow.tsx:78-82：错误经 aria-invalid + aria-describedby 关联到对应输入。
        .accessibilityDescription(!this.deepSeekMode && this.invalidCapacity(field) ?
          (field === 'contextWindow' ?
            this.getUIContext().getHostContext()?.resourceManager
              .getStringSync($r('app.string.desktop_model_option_context_invalid').id) ?? '' :
            this.getUIContext().getHostContext()?.resourceManager
              .getStringSync($r('app.string.desktop_model_option_output_invalid').id) ?? '') : '')
        // WebUI `.input`（ModelsSection.module.css:1065-1103）：32 高、radius-md(12)、0.5 l4 发丝、
        // bg-layer-1、padding 0 10、placeholder tertiary；`[aria-invalid='true']`（:1092-1094）描边
        // state-error-primary（聚焦时仍保留）；`:focus`（:1086-1089）描边 state-business-primary；
        // `:disabled`（:1100-1103）opacity 0.6。
        .borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_layer1'))
        .fontColor($r('sys.color.font_primary'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: !this.deepSeekMode && this.invalidCapacity(field) ?
          $r('app.color.desktop_state_error_primary') :
          this.focusedField === this.fieldKey('Capacity-' + field, 'ModelCapacity-' + field) ?
            $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
        .padding({ left: 10, right: 10 }).placeholderColor($r('sys.color.font_tertiary'))
        .opacity(this.editingEnabled ? 1 : 0.6)
        .enabled(this.editingEnabled).onChange((text: string): void => { this.updateCapacity(field, text); })
        .onFocus((): void => { this.focusedField = this.fieldKey('Capacity-' + field, 'ModelCapacity-' + field); })
        .onBlur((): void => { this.focusedField = ''; this.settleCapacity(field); })
      if (!this.deepSeekMode && this.invalidCapacity(field)) {
        Text(field === 'contextWindow' ? $r('app.string.desktop_model_option_context_invalid') :
          $r('app.string.desktop_model_option_output_invalid'))
          .key('desktopPiAiModelCapacityError-' + field + '-' + this.rowIndex)
          .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1186）
          .width('100%').fontColor($r('app.color.desktop_state_error_primary'))
      }
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private InputChoice(modality: string, label: Resource) {
    // WebUI Checkbox（dsh-client-ui-primitives/src/client/Checkbox.module.css:1-9）：gap 8、14/20。
    Row({ space: 8 }) {
      Checkbox({ name: modality, group: this.fieldKey('Input', 'ModelInput') })
        .key(this.fieldKey('Input-' + modality, 'ModelInput-' + modality)).accessibilityText(label)
        .select(this.inputSelected(modality)).enabled(this.canToggleInput(modality))
        .onChange((checked: boolean): void => { this.updateInput(modality, checked); })
      Text(label).fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: WebUI Checkbox 标签 14/20（W:Checkbox.module.css:5-6）
        .onClick((): void => {
          if (this.canToggleInput(modality)) {
            this.updateInput(modality, !this.inputSelected(modality));
          }
        })
    }
  }

  build() {
    // WebUI `.modelEntry`（ModelsSection.module.css:678-687）：`padding:6px 6px 6px 12px`、
    // 0.5 border-l4 发丝、radius-lg(16)；`.modelRow`（:739-745）gap 6。
    Column({ space: 6 }) {
      Row({ space: 6 }) {
        DesktopPiAiReorderHandle({ handleId: this.reorderHandleId, rowPosition: this.rowIndex + 1,
          enabledForEdit: this.editingEnabled, onStep: this.onOrderStep, onDragBegin: this.onOrderBegin,
          onPointerHold: this.onOrderHold,
          onDragUpdate: this.onOrderUpdate, onPanFinished: this.onOrderEnd, onDragCancel: this.onOrderCancel })
        TextInput({ text: this.model.id, placeholder: $r('app.string.desktop_model_option_id') })
          .key(this.fieldKey('Id', 'ProviderModel')).fontSize(Fs.SECONDARY).height(32).layoutWeight(1)
          // WebUI ModelRow.tsx:96：`${modelId} ${position}`。
          .accessibilityText($r('app.string.desktop_a11y_model_id_position', (this.rowIndex + 1).toString()))
          .borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_layer1'))
          .fontColor($r('sys.color.font_primary'))
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.focusedField === this.fieldKey('Id', 'ProviderModel') ?
            $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
          .padding({ left: 10, right: 10 }).placeholderColor($r('sys.color.font_tertiary'))
          .opacity(this.editingEnabled ? 1 : 0.6)
          .enabled(this.editingEnabled).onChange((value: string): void => { this.updateIdentity('id', value); })
          .onFocus((): void => { this.focusedField = this.fieldKey('Id', 'ProviderModel'); })
          .onBlur((): void => {
            this.focusedField = '';
            if (this.deepSeekMode) { this.updateIdentity('id', this.model.id.trim()); }
          })
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image(this.expanded ? $r('app.media.dsh_queue_chevron_down_outline') :
            $r('app.media.dsh_browser_chevron_right_outline')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
        }.key(this.fieldKey('Options', 'ModelOptions')).width(28).height(28).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_model_option_title', (this.rowIndex + 1).toString()))
          .accessibilitySelected(this.expanded).onClick((): void => { this.expanded = !this.expanded; })
        if (this.removable) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_trash')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          }.key(this.fieldKey('Remove', 'ModelRemove')).width(28).height(28).padding(0).borderRadius(Radius.S)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText($r('app.string.desktop_model_option_remove', (this.rowIndex + 1).toString()))
            .opacity(this.editingEnabled ? 1 : 0.4)
            .enabled(this.editingEnabled).onClick(this.onRemove)
        }
      }.width('100%').alignItems(VerticalAlign.Center)
      TextInput({ text: this.model.name, placeholder: $r('app.string.desktop_model_option_name') })
        .key(this.fieldKey('Name', 'ModelName')).fontSize(Fs.SECONDARY).height(32).width('100%')
        // WebUI ModelRow.tsx:96：`${modelName} ${position}`。
        .accessibilityText($r('app.string.desktop_a11y_model_name_position', (this.rowIndex + 1).toString()))
        .borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_layer1'))
        .fontColor($r('sys.color.font_primary'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.focusedField === this.fieldKey('Name', 'ModelName') ?
          $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
        .padding({ left: 10, right: 10 }).placeholderColor($r('sys.color.font_tertiary'))
        .opacity(this.editingEnabled ? 1 : 0.6)
        .enabled(this.editingEnabled).onChange((value: string): void => { this.updateIdentity('name', value); })
        .onFocus((): void => { this.focusedField = this.fieldKey('Name', 'ModelName'); })
        .onBlur((): void => { this.focusedField = ''; })
      if (this.expanded) {
        // WebUI `.modelAdvanced`（ModelsSection.module.css:948-956）：row-gap 16、padding 16 0 6。
        Column({ space: 16 }) {
          Row({ space: 6 }) {
            this.CapacityField('contextWindow')
            this.CapacityField('maxTokens')
          }.width('100%').alignItems(VerticalAlign.Top)
          Text($r('app.string.desktop_model_option_input')).fontSize(Fs.CAPTION).lineHeight(18)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
          // WebUI `.modelInputChoices`（ModelsSection.module.css:927-934）：gap 16、min-height 32。
          Row({ space: 16 }) {
            this.InputChoice('text', $r('app.string.desktop_model_option_text'))
            this.InputChoice('image', $r('app.string.desktop_model_option_image'))
          }.width('100%').constraintSize({ minHeight: 32 }).alignItems(VerticalAlign.Center)
          if (this.reasoning.levels.length > 0) {
            PiAiModelReasoning({ model: this.model, rowIndex: this.rowIndex, protocol: this.reasoning,
              editingEnabled: this.editingEnabled, onChange: (model: PiAiModelRow): void => { this.update(model); } })
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 16, bottom: 6 })
      }
    }.width('100%').padding({ left: 12, right: 6, top: 6, bottom: 6 }).borderRadius(Radius.L)
      .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l4'))
  }
}
