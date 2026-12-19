/**
 * R51-2 / T2：`CompatUI v1` 通用 ArkUI 节点渲染器。
 *
 * 只做「按节点 kind 画原生控件」，不认识 hostcore / DOM / WebView：
 *  - 每个渲染行是一个 `CompatNodeSlot`（`@Observed`），`CompatNodeView` 用 `@ObjectLink`
 *    订阅它；树/patch 更新时上层**原地**改槽位字段，组件与输入焦点不重建（键包含表面、世代、id 和 kind）。
 *  - 行视觉复用 SettingRow 的 row shell 度量：label 13/19.5 Medium、说明 12/18 tertiary、
 *    行内 gap 12、上下 12、底部 0.5 hairline；卡片分段用 Radius.XL(20) + layer2 背景，
 *    与 `DesktopSurfaceTokens` / `Radius` / `Fs` / `Sp` 一致。
 *  - 按钮一律 `ButtonType.Normal` + 显式 height / fontSize / borderRadius，
 *    md=36/14/Radius.M、sm=28/12/Radius.S，带 `desktopFocusBox()`。
 *  - 事件只经 `onNodeAction(nodeId, type, value?)` 回调向上层返回 typed action 意图；
 *    不直接调用任何插件/RPC/DOM。
 *  - 未知节点/不支持类别渲染为 `Msg.Unsupported` 占位（正常情况下协议解析端已把整面
 *    标成 `unsupported` 并触发上层回退 WebView）。
 */

import { Fs, Lh, Radius, Sp } from 'appstate';
import { controlMaterial } from 'platform';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_HAIRLINE_BORDER } from './DesktopSurfaceTokens';
import {
  DesktopSettingsChoiceItem,
  desktopMenuOptions,
  desktopSettingsChoiceMenu
} from './DesktopMenuOptions';
import {
  CompatControl,
  CompatNode,
  CompatNodeOption,
  CompatRenderRow,
  compatControlIsField,
  compatDefaultAction,
  compatNodeHasState
} from './CompatUiProtocol';

/**
 * 一行节点的可观察槽位。
 *
 * 由 `CompatMirrorSurface` 按 `id|kind` 常驻；patch/树刷新只调用 `applyRow` 原地改字段，
 * `CompatNodeView` 的 `@ObjectLink` 订阅到变化后只重画本行，输入焦点与同类控件实例保持。
 */
@Observed
export class CompatNodeSlot {
  /** 同一 surface 世代内按 id 和 kind 复用行组件。 */
  key: string = '';
  id: string = '';
  kind: string = '';
  control: CompatControl = CompatControl.Unsupported;
  label: string = '';
  description: string = '';
  boolValue: boolean = false;
  textValue: string = '';
  // 每次提交、拒绝和权威值变化都使旧草稿失效，防止 A → B → A 时旧值重现。
  editRevision: number = 0;
  numberValue: number = 0;
  options: CompatNodeOption[] = [];
  placeholder: string = '';
  disabled: boolean = false;
  readOnly: boolean = false;
  invalid: boolean = false;
  loading: boolean = false;
  required: boolean = false;
  semantic: string = 'secondary';
  action: string = 'click';
  secret: boolean = false;
  min: number = 0;
  max: number = 100;
  step: number = 1;
  depth: number = 0;
  inCard: boolean = false;
  cardFirst: boolean = false;
  cardLast: boolean = false;
  cardId: string = '';

  /** 是否可交互（disabled / readOnly / loading 任一为真即冻结控件，但不冻结布局）。 */
  isEditable(): boolean {
    return !this.disabled && !this.readOnly && !this.loading;
  }

  /** 读屏文本：label + 说明（不包含 secret 的值）。 */
  a11yLabel(): string {
    if (this.label.length > 0 && this.description.length > 0) {
      return `${this.label}。${this.description}`;
    }
    if (this.label.length > 0) {
      return this.label;
    }
    return this.description;
  }

  /** 用新的渲染行原地更新槽位（只赋值发生变化的字段，减少无谓重绘）。 */
  applyRow(row: CompatRenderRow): void {
    const node: CompatNode = row.node;
    if (this.id !== node.id) { this.id = node.id; }
    if (this.kind !== node.kind) { this.kind = node.kind; }
    if (this.control !== row.control) { this.control = row.control; }
    if (this.label !== row.label) { this.label = row.label; }
    if (this.description !== row.description) { this.description = row.description; }
    let nextBool: boolean = false;
    let nextText: string = '';
    let nextNumber: number = 0;
    const value: boolean | string | number | undefined = node.value;
    if (typeof value === 'boolean') {
      nextBool = value;
    } else if (typeof value === 'string') {
      nextText = value;
    } else if (typeof value === 'number') {
      nextNumber = value;
    }
    if (this.boolValue !== nextBool) { this.boolValue = nextBool; }
    if (this.textValue !== nextText) { this.textValue = nextText; this.editRevision++; }
    if (this.numberValue !== nextNumber) { this.numberValue = nextNumber; this.editRevision++; }
    if (!compatSameOptions(this.options, node.options)) {
      this.options = compatCloneOptions(node.options);
    }
    const nextPlaceholder: string = node.placeholder ?? '';
    if (this.placeholder !== nextPlaceholder) { this.placeholder = nextPlaceholder; }
    const nextDisabled: boolean = compatNodeHasState(node, 'disabled');
    const nextReadOnly: boolean = compatNodeHasState(node, 'readOnly');
    const nextInvalid: boolean = compatNodeHasState(node, 'invalid');
    const nextLoading: boolean = compatNodeHasState(node, 'loading');
    const nextRequired: boolean = compatNodeHasState(node, 'required');
    if (this.disabled !== nextDisabled) { this.disabled = nextDisabled; }
    if (this.readOnly !== nextReadOnly) { this.readOnly = nextReadOnly; }
    if (this.invalid !== nextInvalid) { this.invalid = nextInvalid; }
    if (this.loading !== nextLoading) { this.loading = nextLoading; }
    if (this.required !== nextRequired) { this.required = nextRequired; }
    const nextSemantic: string = node.semantic ?? 'secondary';
    if (this.semantic !== nextSemantic) { this.semantic = nextSemantic; }
    const nextAction: string = compatDefaultAction(node);
    if (this.action !== nextAction) { this.action = nextAction; }
    const nextSecret: boolean = node.secret === true;
    if (this.secret !== nextSecret) { this.secret = nextSecret; }
    const nextMin: number = node.min ?? 0;
    const nextMax: number = node.max ?? 100;
    const nextStep: number = node.step ?? 1;
    if (this.min !== nextMin) { this.min = nextMin; }
    if (this.max !== nextMax) { this.max = nextMax; }
    if (this.step !== nextStep) { this.step = nextStep; }
    if (this.depth !== row.depth) { this.depth = row.depth; }
    if (this.inCard !== row.inCard) { this.inCard = row.inCard; }
    if (this.cardFirst !== row.cardFirst) { this.cardFirst = row.cardFirst; }
    if (this.cardLast !== row.cardLast) { this.cardLast = row.cardLast; }
    if (this.cardId !== row.cardId) { this.cardId = row.cardId; }
  }
}

function compatCloneOptions(options: CompatNodeOption[] | undefined): CompatNodeOption[] {
  const out: CompatNodeOption[] = [];
  if (options === undefined) {
    return out;
  }
  for (let i = 0; i < options.length; i++) {
    const option: CompatNodeOption = { value: options[i].value, label: options[i].label };
    if (options[i].disabled === true) {
      option.disabled = true;
    }
    out.push(option);
  }
  return out;
}

function compatSameOptions(current: CompatNodeOption[], next: CompatNodeOption[] | undefined): boolean {
  const other: CompatNodeOption[] = next ?? [];
  if (current.length !== other.length) {
    return false;
  }
  for (let i = 0; i < current.length; i++) {
    if (current[i].value !== other[i].value || current[i].label !== other[i].label ||
      (current[i].disabled === true) !== (other[i].disabled === true)) {
      return false;
    }
  }
  return true;
}

/** 未知/不支持的节点类别占位（诊断用；正常路径由协议解析端先回退）。 */
const UNSUPPORTED_TEXT: string = 'Unsupported';

@Component
export struct CompatNodeView {
  /** 常驻槽位（由 surface 按 id|kind 复用；原地更新，不重建本组件）。 */
  @ObjectLink slot: CompatNodeSlot;
  /** 向上层返回 typed action 意图；由 surface 组装 `CompatAction` 后注入回调。 */
  onNodeAction: (nodeId: string, type: string, value?: boolean | string | number, phase?: string) => void =
    () => {
    };
  /** 文本编辑本地草稿：只在聚焦编辑期间显示，提交/失焦时经 edit action 回送。 */
  @State private editing: boolean = false;
  /**
   * R54-1：文本编辑本地草稿（普通字段，不参与逐键状态刷新）：录入只在首键切 `editing=true` 触发
   * 一次重绘，后续连续输入 / 中文 IME 组合 / 粘贴 / 清空不再重建 TextInput 的 text 属性，避免
   * 光标回跳与组合中断；提交 / 失焦时由 `commitEdit` 一次性回送 edit input+commit。
   */
  private draft: string = '';
  private composing: boolean = false;
  private draftChanged: boolean = false;
  /** R54-1：已提交但尚未被树回执确认的草稿（等待树值时保持显示，避免提交后回跳/丢字）。 */
  @State private pending: boolean = false;
  private pendingBase: string = '';
  private pendingRevision: number = -1;
  private sliderDraft: number = 0;
  private focused: boolean = false;
  @State private hoveredControl: string = '';
  @State private linkPressed: boolean = false;

  private emit(type: string, value?: boolean | string | number, phase?: string): void {
    this.onNodeAction(this.slot.id, type, value, phase);
  }

  private displayText(): string {
    if (this.editing) {
      return this.draft;
    }
    if (this.pending && this.slot.textValue === this.pendingBase && this.pendingRevision === this.slot.editRevision) {
      return this.draft;
    }
    return this.slot.textValue;
  }

  private beginEdit(): void {
    if (!this.slot.isEditable()) {
      return;
    }
    this.focused = true;
    if (this.pending && (this.slot.textValue !== this.pendingBase || this.pendingRevision !== this.slot.editRevision)) {
      this.pending = false;
      this.pendingBase = '';
    }
    if (!this.editing) {
      this.draft = this.pending ? this.draft : this.slot.textValue;
      this.editing = true;
    }
    this.emit('edit', undefined, 'focus');
  }

  private onDraftChange(value: string, preview?: PreviewText): void {
    // 候选词由输入法管理。保留最后一次已确认的粘贴或编辑，取消预编辑时也不会丢失。
    this.composing = (preview?.value.length ?? 0) > 0;
    if (this.composing) { return; }
    if (this.draft !== value) { this.draftChanged = true; }
    this.draft = value;
    if (!this.editing) {
      this.editing = true;
    }
    if (this.pending && this.slot.textValue === this.pendingBase && value === this.slot.textValue) {
      this.pending = false;
      this.pendingBase = '';
    }
  }

  private commitEdit(blur: boolean): void {
    if (this.composing && !blur) { return; }
    this.composing = false;
    // 仅获焦未修改时，不能把聚焦前的值写回已经刷新的受控字段。
    const changed: boolean = this.editing && this.draftChanged && this.slot.isEditable() &&
      this.draft !== this.slot.textValue;
    this.draftChanged = false;
    if (changed) {
      this.pending = true;
      this.pendingBase = this.slot.textValue;
      this.slot.editRevision++;
      this.pendingRevision = this.slot.editRevision;
      this.emit('edit', this.draft, blur ? 'blur' : 'commit');
    } else if (blur && this.focused && this.slot.isEditable()) {
      // 值未变化仍需把原生失焦同步给页面（页面可能依赖 onBlur 校验/收起浮层）。
      this.emit('edit', undefined, 'blur');
    }
    if (blur) {
      this.focused = false;
    }
    this.editing = false;
  }

  private selectedLabel(): string {
    const options: CompatNodeOption[] = this.slot.options;
    for (let i = 0; i < options.length; i++) {
      if (options[i].value === this.slot.textValue) {
        return options[i].label;
      }
    }
    return this.slot.textValue;
  }

  private choiceItems(): DesktopSettingsChoiceItem[] {
    const items: DesktopSettingsChoiceItem[] = [];
    const options: CompatNodeOption[] = this.slot.options;
    for (let i = 0; i < options.length; i++) {
      const option: CompatNodeOption = options[i];
      items.push({
        key: `${this.slot.id}:${option.value}`,
        label: option.label,
        selected: option.value === this.slot.textValue,
        enabled: option.disabled !== true && this.slot.isEditable(),
        action: (): void => {
          // Patch replaces the entire options array when a label, value or disabled state changes.
          if (this.slot.options !== options || option.disabled === true || !this.slot.isEditable()) {
            return;
          }
          this.emit('select', option.value);
        }
      });
    }
    return items;
  }

  private onLinkTouch(type: TouchType): void {
    if (type !== TouchType.Move) {
      this.linkPressed = type === TouchType.Down && this.slot.isEditable();
    }
  }

  private buttonFontColor(): ResourceColor {
    if (this.slot.semantic === 'primary') {
      return $r('app.color.desktop_surface_label_primary_foreground');
    }
    if (this.slot.semantic === 'danger') {
      return $r('app.color.desktop_state_error_primary');
    }
    return $r('sys.color.font_primary');
  }

  private hoverControl(control: string, inside: boolean): void {
    if (inside && this.slot.isEditable()) {
      this.hoveredControl = control;
    } else if (this.hoveredControl === control) {
      this.hoveredControl = '';
    }
  }

  // Button.module.css 和 WebSearchCard.module.css 使用各自的悬停底色。仅 ghost 有独立按下态。
  private controlFill(control: string): ResourceColor {
    const enabled: boolean = this.slot.isEditable();
    const hover: boolean = enabled && this.hoveredControl === control;
    if (control === 'button' && this.slot.semantic === 'primary') {
      return hover ? $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill');
    }
    if (control === 'link' && enabled && this.linkPressed) {
      return $r('app.color.desktop_surface_active');
    }
    if (hover) {
      return $r('app.color.desktop_surface_hover');
    }
    return control === 'select' ? $r('app.color.desktop_surface_layer3') : Color.Transparent;
  }

  private buttonBorderColor(): ResourceColor {
    if (this.slot.semantic === 'primary') {
      return Color.Transparent;
    }
    if (this.slot.semantic === 'danger') {
      return $r('app.color.desktop_state_error_primary');
    }
    return $r('app.color.desktop_hairline_l3');
  }

  private padTop(): number {
    if (this.slot.control === CompatControl.Section || this.slot.control === CompatControl.Card) {
      return Sp.L;
    }
    if (compatControlIsField(this.slot.control) || this.slot.control === CompatControl.Error) {
      return Sp.M;
    }
    if (this.slot.control === CompatControl.Divider) {
      return 0;
    }
    return Sp.S;
  }

  private padBottom(): number {
    if (this.slot.control === CompatControl.Section || this.slot.control === CompatControl.Card) {
      return Sp.S;
    }
    if (compatControlIsField(this.slot.control) || this.slot.control === CompatControl.Error) {
      return Sp.M;
    }
    if (this.slot.control === CompatControl.Divider) {
      return 0;
    }
    return Sp.S;
  }

  private padLeft(): number {
    if (this.slot.control === CompatControl.Section || this.slot.control === CompatControl.Card) {
      return 0;
    }
    if (this.slot.inCard) {
      return Sp.L;
    }
    return this.slot.depth > 0 ? Sp.L : 0;
  }

  private padRight(): number {
    if (this.slot.control === CompatControl.Section || this.slot.control === CompatControl.Card) {
      return 0;
    }
    return this.slot.inCard ? Sp.L : 0;
  }

  private cornerTop(): number {
    return this.slot.inCard && this.slot.cardFirst ? Radius.XL : 0;
  }

  private cornerBottom(): number {
    return this.slot.inCard && this.slot.cardLast ? Radius.XL : 0;
  }

  private bottomHairline(): boolean {
    return compatControlIsField(this.slot.control) && !this.slot.cardLast;
  }

  build() {
    Column() {
      if (this.slot.control === CompatControl.Section) {
        this.SectionContent()
      } else if (this.slot.control === CompatControl.Card) {
        this.CardHeaderContent()
      } else if (compatControlIsField(this.slot.control)) {
        this.FieldContent()
      } else if (this.slot.control === CompatControl.Text || this.slot.control === CompatControl.Heading) {
        this.TextContent()
      } else if (this.slot.control === CompatControl.Divider) {
        Divider().color($r('app.color.desktop_hairline_l2')).strokeWidth(DESKTOP_HAIRLINE_BORDER)
      } else if (this.slot.control === CompatControl.Button) {
        this.ButtonContent()
      } else if (this.slot.control === CompatControl.Link) {
        this.LinkContent()
      } else if (this.slot.control === CompatControl.Notice) {
        this.NoticeContent()
      } else if (this.slot.control === CompatControl.Loading) {
        this.LoadingContent()
      } else if (this.slot.control === CompatControl.Error) {
        this.ErrorContent()
      } else if (this.slot.control === CompatControl.Empty) {
        this.EmptyContent()
      } else {
        this.UnsupportedContent()
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ top: this.padTop(), bottom: this.padBottom(), left: this.padLeft(), right: this.padRight() })
    .backgroundColor(this.slot.inCard ? $r('app.color.desktop_surface_layer2') : Color.Transparent)
    .borderRadius({ topLeft: this.cornerTop(), topRight: this.cornerTop(),
      bottomLeft: this.cornerBottom(), bottomRight: this.cornerBottom() })
    .border({ width: { bottom: this.bottomHairline() ? DESKTOP_HAIRLINE_BORDER : 0 },
      color: $r('app.color.desktop_hairline_l2') })
    .accessibilityGroup(true)
    .accessibilityText(this.slot.a11yLabel())
    .onDisAppear((): void => {
      this.hoveredControl = '';
      this.linkPressed = false;
    })
  }

  @Builder
  private SectionContent() {
    Column({ space: 2 }) {
      if (this.slot.label.length > 0) {
        Text(this.slot.label)
          .fontSize(Fs.SECONDARY)
          .lineHeight(Fs.SECONDARY * Lh.BODY)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')
      }
      if (this.slot.description.length > 0) {
        Text(this.slot.description)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private CardHeaderContent() {
    Column({ space: 2 }) {
      if (this.slot.label.length > 0) {
        Text(this.slot.label)
          .fontSize(Fs.SECONDARY)
          .lineHeight(Fs.SECONDARY * Lh.BODY)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary'))
          .width('100%')
      }
      if (this.slot.description.length > 0) {
        Text(this.slot.description)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  /** SettingRow 的 row shell：左 label/说明，右控件。 */
  @Builder
  private FieldContent() {
    Row({ space: Sp.M }) {
      if (this.slot.label.length > 0 || this.slot.description.length > 0) {
        Column({ space: 6 }) {
          if (this.slot.label.length > 0) {
            Text(this.slot.label)
              .fontSize(Fs.COMPACT)
              .lineHeight(Fs.COMPACT * Lh.BODY)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
              .width('100%')
          }
          if (this.slot.description.length > 0) {
            Text(this.slot.description)
              .fontSize(Fs.CAPTION)
              .lineHeight(Fs.CAPTION * Lh.BODY)
              .fontColor(this.slot.invalid ? $r('app.color.desktop_state_error_primary') :
                $r('sys.color.font_tertiary'))
              .width('100%')
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      } else {
        Column() {}.layoutWeight(1)
      }
      this.FieldControl()
    }.width('100%').alignItems(VerticalAlign.Center)
  }

  @Builder
  private FieldControl() {
    if (this.slot.control === CompatControl.Switch) {
      this.SwitchControl()
    } else if (this.slot.control === CompatControl.Select) {
      this.SelectControl()
    } else if (this.slot.control === CompatControl.TextInput) {
      this.TextInputControl()
    } else if (this.slot.control === CompatControl.Textarea) {
      this.TextareaControl()
    } else if (this.slot.control === CompatControl.Slider) {
      this.SliderControl()
    }
  }

  @Builder
  private SwitchControl() {
    Toggle({ type: ToggleType.Switch, isOn: this.slot.boolValue })
      .systemMaterial(controlMaterial())
      .enabled(this.slot.isEditable())
      .accessibilityText(this.slot.a11yLabel())
      .onChange((on: boolean): void => {
        if (on === this.slot.boolValue) {
          return;
        }
        if (!this.slot.isEditable()) {
          return;
        }
        this.emit('toggle', on);
      })
  }

  @Builder
  private SelectControl() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: Sp.M }) {
        Text(this.selectedLabel())
          .fontSize(Fs.COMPACT)
          .lineHeight(Fs.COMPACT * Lh.BODY)
          .fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('sys.color.font_tertiary')).draggable(false)
          .accessibilityLevel('no')
      }.width('100%')
    }
    .systemMaterial(controlMaterial())
    .width('50%')
    .height(34)
    .fontSize(Fs.COMPACT)
    .constraintSize({ minWidth: 96, maxWidth: 240 })
    .padding({ left: Sp.M, right: Sp.M })
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
    .backgroundColor(this.controlFill('select'))
    .borderRadius(Radius.M)
    .opacity(1)
    .enabled(this.slot.isEditable() && this.slot.options.length > 0)
    .accessibilityText(this.slot.label)
    .accessibilityDescription(this.selectedLabel())
    .stateEffect(false).hoverEffect(HoverEffect.None)
    .onHover((inside: boolean): void => { this.hoverControl('select', inside); })
    .focusBox(desktopFocusBox()).focusOnTouch(false)
    .bindMenu(desktopSettingsChoiceMenu(this.choiceItems()), desktopMenuOptions(Placement.BottomLeft))
  }

  @Builder
  private TextInputControl() {
    TextInput({ text: this.displayText(), placeholder: this.slot.placeholder })
      .type(this.slot.secret ? InputType.Password : InputType.Normal)
      .showPasswordIcon(false)
      .enableAutoFill(false)
      .height(34)
      .fontSize(Fs.COMPACT)
      .fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
      .placeholderColor($r('sys.color.font_tertiary'))
      .borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_surface_layer3'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.slot.invalid ?
        $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4') })
      .constraintSize({ minWidth: 120, maxWidth: 200 })
      .padding({ left: Sp.M, right: Sp.M })
      .enabled(this.slot.isEditable())
      .opacity(1)
      .focusBox(desktopFocusBox()).focusOnTouch(true)
      .accessibilityText(this.slot.label)
      .accessibilityDescription(this.slot.description)
      .onFocus((): void => {
        this.beginEdit();
      })
      .onChange((value: string, preview?: PreviewText): void => {
        this.onDraftChange(value, preview);
      })
      .onSubmit((): void => {
        this.commitEdit(false);
      })
      .onBlur((): void => {
        this.commitEdit(true);
      })
  }

  @Builder
  private TextareaControl() {
    TextArea({ text: this.displayText(), placeholder: this.slot.placeholder })
      .height(64)
      .fontSize(Fs.COMPACT)
      .fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
      .placeholderColor($r('sys.color.font_tertiary'))
      .borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_surface_layer3'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.slot.invalid ?
        $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4') })
      .constraintSize({ minWidth: 160, maxWidth: 240 })
      .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
      .enabled(this.slot.isEditable())
      .opacity(1)
      .focusBox(desktopFocusBox()).focusOnTouch(true)
      .accessibilityText(this.slot.label)
      .accessibilityDescription(this.slot.description)
      .onFocus((): void => {
        this.beginEdit();
      })
      .onChange((value: string, preview?: PreviewText): void => {
        this.onDraftChange(value, preview);
      })
      .onBlur((): void => {
        this.commitEdit(true);
      })
  }

  private displayedSliderValue(): number {
    return this.pending && this.pendingRevision === this.slot.editRevision ? this.sliderDraft : this.slot.numberValue;
  }

  @Builder
  private SliderControl() {
    Slider({ value: this.displayedSliderValue(), min: this.slot.min, max: this.slot.max, step: this.slot.step })
      .width(160)
      .enabled(this.slot.isEditable())
      .accessibilityText(this.slot.label)
      .accessibilityDescription(this.slot.description)
      .onChange((value: number, mode: SliderChangeMode): void => {
        if (!this.slot.isEditable()) {
          return;
        }
        if (mode === SliderChangeMode.End || mode === SliderChangeMode.Click) {
          // 单次点按可能依次报告 Click 和 End。只提交一次，拒绝后仍可重试。
          if (value === this.displayedSliderValue()) { return; }
          this.sliderDraft = value;
          this.pendingRevision = ++this.slot.editRevision;
          this.pending = true;
          this.emit('edit', value);
        }
      })
  }

  @Builder
  private TextContent() {
    Column({ space: 2 }) {
      if (this.slot.label.length > 0) {
        Text(this.slot.label)
          .fontSize(this.slot.control === CompatControl.Heading ? Fs.TITLE_S : Fs.SECONDARY)
          .lineHeight(this.slot.control === CompatControl.Heading ? Fs.TITLE_S * Lh.TIGHT :
            Fs.SECONDARY * Lh.BODY)
          .fontWeight(this.slot.control === CompatControl.Heading ? FontWeight.Medium : FontWeight.Normal)
          .fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
          .width('100%')
      }
      if (this.slot.description.length > 0) {
        Text(this.slot.description)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private ButtonContent() {
    Button(this.slot.label.length > 0 ? this.slot.label : this.slot.description,
      { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
      .height(36)
      .fontSize(Fs.SECONDARY)
      .fontWeight(FontWeight.Normal)
      .fontColor(this.buttonFontColor())
      .backgroundColor(this.controlFill('button'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.buttonBorderColor() })
      .padding({ left: 14, right: 14 })
      .borderRadius(Radius.M)
      .enabled(this.slot.isEditable())
      .opacity(this.slot.isEditable() ? 1 : 0.4)
      .stateEffect(false).hoverEffect(HoverEffect.None)
      .onHover((inside: boolean): void => { this.hoverControl('button', inside); })
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText(this.slot.label.length > 0 ? this.slot.label : this.slot.description)
      .accessibilityDescription(this.slot.description)
      .onClick((): void => {
        if (!this.slot.isEditable()) {
          return;
        }
        this.emit(this.slot.action, undefined);
      })
  }

  @Builder
  private LinkContent() {
    Button(this.slot.label.length > 0 ? this.slot.label : this.slot.description,
      { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .height(28)
      .fontSize(Fs.CAPTION)
      .fontColor($r('app.color.desktop_state_business_primary'))
      .padding({ left: 10, right: 10 })
      .backgroundColor(this.controlFill('link'))
      .borderRadius(Radius.S)
      .enabled(this.slot.isEditable())
      .opacity(this.slot.isEditable() ? 1 : 0.4)
      .stateEffect(false).hoverEffect(HoverEffect.None)
      .onHover((inside: boolean): void => { this.hoverControl('link', inside); })
      .onTouch((event: TouchEvent): void => { this.onLinkTouch(event.type); })
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText(this.slot.a11yLabel())
      .onClick((): void => {
        if (!this.slot.isEditable()) {
          return;
        }
        this.emit(this.slot.action, undefined);
      })
  }

  @Builder
  private NoticeContent() {
    Column({ space: 2 }) {
      if (this.slot.label.length > 0) {
        Text(this.slot.label)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.slot.semantic === 'danger' ? $r('app.color.desktop_state_error_primary') :
            $r('app.color.desktop_state_warn_label'))
          .width('100%')
      }
      if (this.slot.description.length > 0) {
        Text(this.slot.description)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')
      }
    }
    .width('100%')
    .padding({ left: Sp.M, right: Sp.M, top: 10, bottom: 10 })
    .borderRadius(Radius.M)
    .backgroundColor(this.slot.semantic === 'danger' ? $r('app.color.desktop_state_error_background') :
      $r('app.color.desktop_surface_warn_tertiary'))
  }

  @Builder
  private LoadingContent() {
    Row({ space: Sp.S }) {
      LoadingProgress()
        .width(16)
        .height(16)
        .color($r('app.color.desktop_state_business_primary'))
        .accessibilityLevel('no')
      if (this.slot.label.length > 0) {
        Text(this.slot.label)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_secondary'))
      }
    }.width('100%').alignItems(VerticalAlign.Center)
  }

  @Builder
  private ErrorContent() {
    Column({ space: Sp.S }) {
      if (this.slot.label.length > 0) {
        Text(this.slot.label)
          .fontSize(Fs.SECONDARY)
          .lineHeight(Fs.SECONDARY * Lh.BODY)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_state_error_primary'))
          .width('100%')
      }
      if (this.slot.description.length > 0) {
        Text(this.slot.description)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')
      }
      Row({ space: Sp.S }) {
        Button($r('app.string.desktop_common_retry'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .height(36)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.controlFill('retry'))
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
          .padding({ left: 14, right: 14 })
          .borderRadius(Radius.M)
          .enabled(this.slot.isEditable())
          .opacity(this.slot.isEditable() ? 1 : 0.4)
          .stateEffect(false).hoverEffect(HoverEffect.None)
          .onHover((inside: boolean): void => { this.hoverControl('retry', inside); })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_common_retry'))
          .onClick((): void => {
            if (this.slot.isEditable()) {
              this.emit('retry', undefined);
            }
          })
        Button($r('app.string.desktop_settings_open_web_label'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .height(36)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('app.color.desktop_state_business_primary'))
          .backgroundColor(this.controlFill('openOriginal'))
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
          .padding({ left: 14, right: 14 })
          .borderRadius(Radius.M)
          .enabled(this.slot.isEditable())
          .opacity(this.slot.isEditable() ? 1 : 0.4)
          .stateEffect(false).hoverEffect(HoverEffect.None)
          .onHover((inside: boolean): void => { this.hoverControl('openOriginal', inside); })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_settings_open_web_label'))
          .onClick((): void => {
            if (this.slot.isEditable()) {
              this.emit('openOriginal', undefined);
            }
          })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private EmptyContent() {
    Text(this.slot.label.length > 0 ? this.slot.label : this.slot.description)
      .fontSize(Fs.CAPTION)
      .lineHeight(Fs.CAPTION * Lh.BODY)
      .fontColor($r('sys.color.font_tertiary'))
      .width('100%')
  }

  @Builder
  private UnsupportedContent() {
    Text(UNSUPPORTED_TEXT)
      .fontSize(Fs.CAPTION)
      .lineHeight(Fs.CAPTION * Lh.BODY)
      .fontColor($r('sys.color.font_tertiary'))
  }
}
