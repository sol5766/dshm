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
import { desktopFocusBox, outlineFocusBox } from './DesktopFocus';
import { desktopGeneralSwitchStyle } from './DesktopGeneralSwitch';
import { DESKTOP_HAIRLINE_BORDER } from './DesktopSurfaceTokens';
import {
  DesktopSettingsChoiceItem,
  desktopFieldMenuOptions,
  desktopSettingsChoiceMenu
} from './DesktopMenuOptions';
import {
  CompatControl,
  CompatNode,
  CompatNodeOption,
  CompatRenderRow,
  CompatVisual,
  compatSameVisual,
  compatControlIsField,
  compatDefaultAction,
  compatNodeHasState,
  compatSliderValue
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
  parentId: string = '';
  control: CompatControl = CompatControl.Unsupported;
  label: string = '';
  /** 独立读屏名称（协议可选 a11yLabel；空串时回退 label/description，仅读屏消费）。 */
  a11yName: string = '';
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
  visual?: CompatVisual;
  semantic: string = 'secondary';
  action: string = 'click';
  secret: boolean = false;
  integerInput: boolean = false;
  min: number = 0;
  max: number = 100;
  step: number = 1;
  depth: number = 0;
  inCard: boolean = false;
  cardFirst: boolean = false;
  cardLast: boolean = false;
  cardId: string = '';
  /** 仅 radio：协议不透明组 id（来自 node.radioGroup）。 */
  radioGroup: string = '';
  /** 仅 radio：surface 实例 + 绑定世代命名空间（不透传 DOM name）。 */
  radioScope: string = '';
  /** 本地交互态（仅渲染本地 hover/按压，不属于协议）。 */
  hoveredControl: string = '';
  linkPressed: boolean = false;

  inlineItem(): boolean {
    if (this.visual?.row === undefined) { return false; }
    const kind: CompatControl = this.control;
    return kind === CompatControl.Text || kind === CompatControl.Heading ||
      kind === CompatControl.Button || kind === CompatControl.Link;
  }

  /** 是否可交互（disabled / readOnly / loading 任一为真即冻结控件，但不冻结布局）。 */
  isEditable(): boolean {
    return !this.disabled && !this.readOnly && !this.loading;
  }

  /** 读屏文本：独立名称优先，否则 label + 说明（不包含 secret 的值）。 */
  a11yLabel(): string {
    if (this.a11yName.length > 0) {
      return this.a11yName;
    }
    if (this.label.length > 0 && this.description.length > 0) {
      return `${this.label}。${this.description}`;
    }
    if (this.label.length > 0) {
      return this.label;
    }
    return this.description;
  }

  /** 单字段读屏文本：独立名称优先，否则保留原控件回退文本。 */
  a11yLabelOr(fallback: string): string {
    return this.a11yName.length > 0 ? this.a11yName : fallback;
  }

  /** 用新的渲染行原地更新槽位（只赋值发生变化的字段，减少无谓重绘）。 */
  applyRow(row: CompatRenderRow): void {
    const node: CompatNode = row.node;
    const nextAction: string = compatDefaultAction(node);
    const nextDisabled: boolean = compatNodeHasState(node, 'disabled');
    const nextReadOnly: boolean = compatNodeHasState(node, 'readOnly');
    const nextLoading: boolean = compatNodeHasState(node, 'loading');
    const nextMin: number = node.min ?? 0;
    const nextMax: number = node.max ?? 100;
    const nextStep: number = node.step ?? 1;
    if (row.control === CompatControl.Select && (nextDisabled || nextReadOnly || nextLoading) && this.isEditable()) {
      this.editRevision++;
    }
    if (row.control === CompatControl.Slider &&
      (this.min !== nextMin || this.max !== nextMax || this.step !== nextStep ||
        ((nextDisabled || nextReadOnly || nextLoading) && this.isEditable()))) {
      this.editRevision++;
    }
    if (this.hoveredControl !== '' || this.linkPressed) {
      const changed: boolean = this.id !== node.id || this.kind !== node.kind ||
        this.control !== row.control || this.action !== nextAction ||
        this.visual?.tone !== node.visual?.tone ||
        nextDisabled || nextReadOnly || nextLoading ||
        (row.control === CompatControl.Select && (node.options?.length ?? 0) === 0);
      if (changed) {
        if (this.hoveredControl !== '') { this.hoveredControl = ''; }
        if (this.linkPressed) { this.linkPressed = false; }
      }
    }
    if (this.id !== node.id) { this.id = node.id; }
    if (this.parentId !== node.parentId) { this.parentId = node.parentId; }
    if (this.kind !== node.kind) { this.kind = node.kind; }
    if (this.control !== row.control) { this.control = row.control; }
    if (this.label !== row.label) { this.label = row.label; }
    const nextA11yName: string = node.a11yLabel ?? '';
    if (this.a11yName !== nextA11yName) { this.a11yName = nextA11yName; }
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
    const nextGroup: string = row.control === CompatControl.Radio ? (node.radioGroup ?? '') : '';
    if (this.radioGroup !== nextGroup) { this.radioGroup = nextGroup; }
    if (this.textValue !== nextText) { this.textValue = nextText; this.editRevision++; }
    if (this.numberValue !== nextNumber) { this.numberValue = nextNumber; this.editRevision++; }
    if (!compatSameOptions(this.options, node.options)) {
      this.options = compatCloneOptions(node.options);
    }
    const nextPlaceholder: string = node.placeholder ?? '';
    if (this.placeholder !== nextPlaceholder) { this.placeholder = nextPlaceholder; }
    const nextInvalid: boolean = compatNodeHasState(node, 'invalid');
    const nextRequired: boolean = compatNodeHasState(node, 'required');
    if (this.disabled !== nextDisabled) { this.disabled = nextDisabled; }
    if (this.readOnly !== nextReadOnly) { this.readOnly = nextReadOnly; }
    if (this.invalid !== nextInvalid) { this.invalid = nextInvalid; }
    if (this.loading !== nextLoading) { this.loading = nextLoading; }
    if (this.required !== nextRequired) { this.required = nextRequired; }
    if (!compatSameVisual(this.visual, node.visual)) { this.visual = node.visual; }
    const nextSemantic: string = node.semantic ?? 'secondary';
    if (this.semantic !== nextSemantic) { this.semantic = nextSemantic; }
    if (this.action !== nextAction) { this.action = nextAction; }
    const nextSecret: boolean = node.secret === true;
    if (this.secret !== nextSecret) { this.secret = nextSecret; }
    const nextIntegerInput: boolean = row.control === CompatControl.TextInput && !nextSecret && node.integerInput === true;
    if (this.integerInput !== nextIntegerInput) { this.integerInput = nextIntegerInput; }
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
  @Prop inlineOffset: number = 0;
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
  /** 聚焦编辑会话的初始显示草稿（非 State）；失焦/提交后清空，非聚焦路径不设置。 */
  private editBaseline?: string;
  /** R54-1：已提交但尚未被树回执确认的草稿（等待树值时保持显示，避免提交后回跳/丢字）。 */
  @State private pending: boolean = false;
  private pendingBase: string = '';
  private pendingRevision: number = -1;
  private sliderDraft: number = 0;
  @State private focused: boolean = false;
  /** 下拉触发器实测宽度（vp），仅变化时更新，供菜单选项按实际宽度展开。 */
  @State private selectWidth: number = 0;
  /** R271：outline Button 实测尺寸（vp），仅 outline 分支回写；未测量前不绘制描边 overlay。 */
  @State private measuredButtonOutlineWidth: number = 0;
  @State private measuredButtonOutlineHeight: number = 0;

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
      this.editBaseline = this.draft;
    }
    this.emit('edit', undefined, 'focus');
  }

  private onDraftChange(value: string, preview?: PreviewText): void {
    if (!this.slot.isEditable()) { return; }
    // 候选词由输入法管理。保留最后一次已确认的粘贴或编辑，取消预编辑时也不会丢失。
    this.composing = (preview?.value.length ?? 0) > 0;
    if (this.composing) { return; }
    if (this.editing && this.editBaseline !== undefined) {
      this.draftChanged = value !== this.editBaseline;
    } else if (this.draft !== value) {
      this.draftChanged = true;
    }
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
    this.editBaseline = undefined;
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
    // 打开时快照槽位、当前值、可编辑性与选项数组，迟到点击不能覆盖新选中或重复写回。
    const slot: CompatNodeSlot = this.slot;
    const options: CompatNodeOption[] = slot.options;
    const selectedValue: string = slot.textValue;
    const editable: boolean = slot.isEditable();
    const revision: number = slot.editRevision;
    for (let i = 0; i < options.length; i++) {
      const option: CompatNodeOption = options[i];
      items.push({
        key: `${slot.id}:${option.value}`,
        label: option.label,
        selected: option.value === selectedValue,
        enabled: option.disabled !== true && editable,
        action: (): void => {
          // R109：槽位实例、可编辑性与 options 数组任一更新即视为菜单过期；数组变更会整组替换。
          if (this.slot !== slot || this.slot.options !== options || this.slot.textValue !== selectedValue ||
            this.slot.editRevision !== revision ||
            !editable || !this.slot.isEditable() || option.disabled === true) {
            return;
          }
          // 同值不再派发；按字符串精确比较，保留非空选中回到空字符串选项的复位能力。
          if (option.value === selectedValue) {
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
      this.slot.linkPressed = type === TouchType.Down && this.slot.isEditable();
    }
  }

  private visualSize(fallback: number): number {
    return this.slot.visual?.size ?? fallback;
  }

  private visualHeight(fallback: number): number {
    return this.slot.visual?.height ?? fallback;
  }

  private visualRadius(fallback: number): number {
    return this.slot.visual?.radius ?? fallback;
  }

  private visualPadding(fallback: number): Padding {
    const pad: number = this.slot.visual?.pad ?? fallback;
    return { left: pad, right: pad };
  }

  private textSize(): number {
    return this.visualSize(this.slot.control === CompatControl.Heading ? Fs.TITLE_S : Fs.SECONDARY);
  }

  private visualInk(): ResourceColor {
    const tone: string = this.slot.visual?.tone ?? '';
    if (tone === 'danger') { return $r('app.color.desktop_state_error_primary'); }
    if (tone === 'brand') { return $r('app.color.desktop_state_business_primary'); }
    if (this.slot.disabled || tone === 'muted' || tone === 'badge') {
      return $r('app.color.desktop_surface_label_tertiary');
    }
    if (tone === 'secondary' || tone === 'ghost') {
      return $r('app.color.desktop_surface_label_secondary');
    }
    return $r('app.color.desktop_surface_label_primary');
  }

  private fieldLimit(fallback: number): number {
    const hinted: number | undefined = this.slot.visual?.maxWidth;
    if (hinted !== undefined) { return hinted; }
    return this.slot.visual?.stack === true ? 720 : fallback;
  }

  private textFieldMaxWidth(): number {
    const fixedWidth: number | undefined = this.slot.visual?.fieldWidth;
    if (fixedWidth === undefined) { return this.fieldLimit(200); }
    return Math.min(fixedWidth, this.slot.visual?.maxWidth ?? fixedWidth);
  }

  private textFieldMinWidth(): number {
    if (this.slot.visual?.fieldWidth !== undefined) { return 0; }
    return this.slot.visual?.stack === true ? 0 : Math.min(120, this.slot.visual?.maxWidth ?? 120);
  }

  /** SettingsForm 输入边框：校验错误优先，其次可编辑获焦（提交未失焦仍保持），普通态 hairline l4。 */
  private fieldBorderColor(): ResourceColor {
    if (this.slot.invalid) {
      return $r('app.color.desktop_state_error_primary');
    }
    if (this.slot.isEditable() && this.focused) {
      return $r('app.color.desktop_state_business_primary');
    }
    return $r('app.color.desktop_hairline_l4');
  }

  private buttonFontColor(): ResourceColor {
    if (this.slot.visual?.tone === 'toolbar' || this.slot.visual?.tone === 'outline') {
      return $r('app.color.desktop_surface_label_primary');
    }
    if (this.slot.visual?.tone === 'ghost') {
      if (this.slot.isEditable() &&
        (this.slot.hoveredControl === 'button' || this.slot.hoveredControl === 'link')) {
        return $r('app.color.desktop_surface_label_primary');
      }
      return $r('app.color.desktop_surface_label_secondary');
    }
    if (this.slot.visual?.tone === 'primary') {
      if (this.slot.visual.lightInk !== undefined) {
        return this.slot.visual.lightInk ? $r('app.color.desktop_plugin_ink_light') : $r('app.color.desktop_plugin_ink_dark');
      }
      return $r('app.color.desktop_surface_label_primary_foreground');
    }
    if (this.slot.visual !== undefined) { return this.visualInk(); }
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
      this.slot.hoveredControl = control;
    } else if (this.slot.hoveredControl === control) {
      this.slot.hoveredControl = '';
      this.slot.linkPressed = false;
    }
  }

  // Button.module.css 和 WebSearchCard.module.css 使用各自的悬停底色。仅 ghost 有独立按下态。
  private controlFill(control: string): ResourceColor {
    const enabled: boolean = this.slot.isEditable();
    const hover: boolean = enabled && this.slot.hoveredControl === control;
    const tone: string | undefined = this.slot.visual?.tone;
    if ((control === 'button' || control === 'link') && tone !== undefined) {
      if (tone === 'toolbar' && control === 'button') {
        return hover ? $r('app.color.desktop_plugin_toolbar_hover') : $r('app.color.desktop_plugin_toolbar_fill');
      }
      if (tone === 'primary') {
        return hover ? $r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_state_business_primary');
      }
      if (tone === 'danger') { return hover ? $r('app.color.desktop_surface_hover_danger') : Color.Transparent; }
      if (tone === 'filled') {
        if (this.slot.visual?.neutralTint === true) {
          return hover ? $r('app.color.desktop_plugin_neutral_hover') : $r('app.color.desktop_plugin_neutral_fill');
        }
        return hover ? $r('app.color.desktop_surface_active') : $r('app.color.desktop_surface_layer3');
      }
      if (tone === 'badge') {
        return hover ? $r('app.color.desktop_surface_hover_solid') : $r('app.color.desktop_surface_active');
      }
      if (tone === 'outline' && control === 'button') {
        return hover ? $r('app.color.desktop_surface_hover') : Color.Transparent;
      }
      if (tone === 'ghost' && enabled && this.slot.linkPressed) { return $r('app.color.desktop_surface_active'); }
    }
    if (control === 'button' && this.slot.semantic === 'primary') {
      return hover ? $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill');
    }
    if (control === 'link' && enabled && this.slot.linkPressed) {
      return $r('app.color.desktop_surface_active');
    }
    if (hover) {
      if (control === 'select' && this.slot.visual?.neutralTint === true) {
        return $r('app.color.desktop_plugin_neutral_fill');
      }
      return $r('app.color.desktop_surface_hover');
    }
    if (control === 'select') {
      return this.slot.visual?.neutralTint === true ?
        $r('app.color.desktop_plugin_neutral_fill') : $r('app.color.desktop_surface_layer3');
    }
    return Color.Transparent;
  }

  private buttonBorderColor(): ResourceColor {
    const tone: string | undefined = this.slot.visual?.tone;
    if (tone === 'primary' || tone === 'brand' || tone === 'ghost' || tone === 'badge' || tone === 'toolbar') {
      return Color.Transparent;
    }
    if (tone === 'outline') {
      // R271：外框只留 0.5vp 透明占位；可见描边由 overlay 在留边内侧按 1 设备像素绘制。
      return Color.Transparent;
    }
    if (tone === 'filled' && this.slot.hoveredControl === 'button' && this.slot.isEditable() &&
      this.slot.visual?.neutralTint !== true) {
      return $r('app.color.desktop_state_business_primary');
    }
    if (tone === 'danger') { return $r('app.color.desktop_state_error_primary'); }
    if (this.slot.semantic === 'primary') {
      return Color.Transparent;
    }
    if (this.slot.semantic === 'danger') {
      return $r('app.color.desktop_state_error_primary');
    }
    return $r('app.color.desktop_hairline_l3');
  }

  /** R271：outline 的受控描边色；省略按 L3，none 透明，其余仅 L2/错误主色/错误 30% shade。 */
  private outlineBorderColor(): ResourceColor {
    switch (this.slot.visual?.outlineBorder) {
      case 'none':
        return Color.Transparent;
      case 'l2':
        return $r('app.color.desktop_hairline_l2');
      case 'danger':
        return $r('app.color.desktop_state_error_primary');
      case 'danger-soft':
        // 上游 color-mix(error-primary 30%, transparent)；既有 remove 描边令牌即该受控 shade。
        return $r('app.color.desktop_plugin_remove_border');
      default:
        return $r('app.color.desktop_hairline_l3');
    }
  }

  /**
   * R271：只缓存 outline 真实 Button 经 onSizeChange 量到的 vp 宽高（SizeOptions 宽高为 vp）。
   * 仅尺寸变化时由布局回调；先判控制/ tone，非 outline 不读尺寸、不写状态。
   */
  private measureOutlineButton(size: SizeOptions): void {
    if (this.slot.control !== CompatControl.Button || this.slot.visual?.tone !== 'outline') { return; }
    const width: number = Number(size.width);
    const height: number = Number(size.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) { return; }
    if (width !== this.measuredButtonOutlineWidth || height !== this.measuredButtonOutlineHeight) {
      this.measuredButtonOutlineWidth = width;
      this.measuredButtonOutlineHeight = height;
    }
  }

  private rowPadding(): Padding {
    if (this.slot.visual !== undefined) {
      return { top: 0, bottom: 0, left: 0, right: 0 };
    }
    if (this.slot.control === CompatControl.Section || this.slot.control === CompatControl.Card) {
      return { top: Sp.L, bottom: Sp.S, left: 0, right: 0 };
    }
    const field: boolean = compatControlIsField(this.slot.control) || this.slot.control === CompatControl.Error;
    const vertical: number = this.slot.control === CompatControl.Divider ? 0 : (field ? Sp.M : Sp.S);
    return { top: vertical, bottom: vertical, left: this.slot.inCard || this.slot.depth > 0 ? Sp.L : 0,
      right: this.slot.inCard ? Sp.L : 0 };
  }

  private cardCorner(boundary: boolean): number {
    return this.slot.visual === undefined && this.slot.inCard && boundary ? Radius.XL : 0;
  }

  build() {
    Column() {
      if (this.slot.control === CompatControl.Section) {
        this.SectionContent()
      } else if (this.slot.control === CompatControl.Card) {
        this.CardHeaderContent()
      } else if (compatControlIsField(this.slot.control)) {
        if (this.slot.visual?.stack === true) {
          this.StackedField()
        } else {
          this.FieldContent()
        }
      } else if (this.slot.control === CompatControl.Text || this.slot.control === CompatControl.Heading) {
        this.TextContent()
      } else if (this.slot.control === CompatControl.Divider) {
        Divider().color($r('app.color.desktop_hairline_l2')).strokeWidth(DESKTOP_HAIRLINE_BORDER)
      } else if (this.slot.control === CompatControl.Button) {
        // R271：outline / 非 outline 两处都调用同一 ButtonContent，保留条件分支只为 tone 首次切入 outline 时
        // 换分支重挂按钮，让新节点首次布局重新触发 onSizeChange（同一分支内改属性不会重挂事件）。
        if (this.slot.visual?.tone === 'outline') {
          this.ButtonContent()
        } else {
          this.ButtonContent()
        }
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
    .width(this.slot.inlineItem() ? LayoutPolicy.wrapContent : '100%')
    .margin({ left: this.inlineOffset })
    .constraintSize({ maxWidth: '100%' })
    .alignItems(HorizontalAlign.Start)
    .padding(this.rowPadding())
    .backgroundColor(this.slot.visual === undefined && this.slot.inCard ?
      $r('app.color.desktop_surface_layer2') : Color.Transparent)
    .borderRadius({ topLeft: this.cardCorner(this.slot.cardFirst), topRight: this.cardCorner(this.slot.cardFirst),
      bottomLeft: this.cardCorner(this.slot.cardLast), bottomRight: this.cardCorner(this.slot.cardLast) })
    .border({ width: { bottom: this.slot.visual === undefined && compatControlIsField(this.slot.control) &&
      !this.slot.cardLast ? DESKTOP_HAIRLINE_BORDER : 0 },
      color: $r('app.color.desktop_hairline_l2') })
    .accessibilityGroup(true)
    .accessibilityText(this.slot.a11yLabel())
    .onDisAppear((): void => {
      this.slot.hoveredControl = '';
      this.slot.linkPressed = false;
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

  @Builder
  private StackedField() {
    Column({ space: this.slot.visual?.row === undefined ? (this.slot.visual?.gap ?? 3) : 3 }) {
      if (this.slot.label.length > 0 && this.slot.visual?.placeholderOnly !== true) {
        Text(this.slot.label).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
      }
      this.FieldControl()
      if (this.slot.description.length > 0 && this.slot.visual?.titleOnly !== true) {
        Text(this.slot.description).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor(this.slot.invalid ? $r('app.color.desktop_state_error_primary') :
            $r('app.color.desktop_surface_label_tertiary')).width('100%')
      }
    }.alignItems(HorizontalAlign.Start).width('100%')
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
    } else if (this.slot.control === CompatControl.Radio) {
      this.RadioControl()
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
      .width(36)
      .height(20)
      .selectedColor($r('app.color.desktop_action_fill'))
      .switchStyle(desktopGeneralSwitchStyle(this.slot.boolValue))
      .hoverEffect(HoverEffect.None)
      .enabled(this.slot.isEditable())
      .accessibilityText(this.slot.a11yLabel())
      .accessibilityDescription(this.slot.a11yName.length > 0 ? this.slot.description : '')
      .focusBox(desktopFocusBox()).focusOnTouch(false)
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

  private radioGroupName(): string {
    return `${this.slot.radioScope}|${this.slot.radioGroup}`;
  }

  @Builder
  private RadioControl() {
    Radio({ value: this.slot.id, group: this.radioGroupName() })
      .checked(this.slot.boolValue)
      .radioStyle({
        checkedBackgroundColor: $r('app.color.desktop_action_fill'),
        uncheckedBorderColor: $r('app.color.desktop_hairline_l4'),
        indicatorColor: $r('app.color.desktop_surface_label_primary_foreground')
      })
      .enabled(this.slot.isEditable())
      .accessibilityText(this.slot.a11yLabel())
      .accessibilityDescription(this.slot.a11yName.length > 0 ? this.slot.description : '')
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onChange((on: boolean): void => {
        if (!on || this.slot.boolValue) {
          return;
        }
        if (!this.slot.isEditable()) {
          return;
        }
        this.emit('change', true);
      })
  }

  @Builder
  private SelectControl() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: Sp.M }) {
        Text(this.selectedLabel())
          .fontSize(this.visualSize(Fs.COMPACT))
          .lineHeight(this.visualSize(Fs.COMPACT) * Lh.BODY)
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
    .width(this.slot.visual?.stack === true ? '100%' : '50%')
    .height(this.visualHeight(34))
    .fontSize(this.visualSize(Fs.COMPACT))
    .constraintSize({ minWidth: this.slot.visual?.stack === true ? 0 : 96, maxWidth: this.fieldLimit(240) })
    .padding(this.visualPadding(Sp.M))
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
    .backgroundColor(this.controlFill('select'))
    .borderRadius(this.visualRadius(Radius.M))
    .opacity(this.slot.visual !== undefined && this.slot.disabled ? 0.5 : 1)
    .enabled(this.slot.isEditable() && this.slot.options.length > 0)
    .accessibilityText(this.slot.a11yLabelOr(this.slot.label))
    .accessibilityDescription(this.selectedLabel())
    .stateEffect(false).hoverEffect(HoverEffect.None)
    .onHover((inside: boolean): void => { this.hoverControl('select', inside && this.slot.options.length > 0); })
    .focusBox(desktopFocusBox()).focusOnTouch(false)
    .onAreaChange((_previous: Area, area: Area): void => {
      const width: number = Number(area.width);
      if (Number.isFinite(width) && width >= 0 && width !== this.selectWidth) {
        this.selectWidth = width;
      }
    })
    .bindMenu(desktopSettingsChoiceMenu(this.choiceItems(), this.slot.visual?.stack === true ? this.selectWidth : undefined),
      desktopFieldMenuOptions(this.slot.visual?.stack === true, this.visualHeight(34)))
  }

  @Builder
  private TextInputControl() {
    TextInput({ text: this.displayText(), placeholder: this.slot.placeholder })
      .type(this.slot.secret ? InputType.Password : (this.slot.integerInput ? InputType.Number : InputType.Normal))
      .showPasswordIcon(false)
      .enableAutoFill(false)
      .width('100%').height(this.visualHeight(34))
      .fontSize(this.visualSize(Fs.COMPACT))
      .fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
      .placeholderFont({ size: this.visualSize(Fs.COMPACT) })
      .placeholderColor($r('app.color.desktop_surface_label_tertiary'))
      .backgroundColor(this.slot.visual?.neutralTint === true ?
        $r('app.color.desktop_plugin_neutral_fill') : $r('app.color.desktop_surface_layer3'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.fieldBorderColor() })
      .borderRadius(this.visualRadius(Radius.M))
      .constraintSize({ minWidth: this.textFieldMinWidth(), maxWidth: this.textFieldMaxWidth() })
      .padding({ left: this.slot.visual?.pad ?? Sp.M, right: this.slot.visual?.pad ?? Sp.M, top: 0, bottom: 0 })
      .enabled(this.slot.isEditable())
      .focusBox(desktopFocusBox()).focusOnTouch(true)
      .accessibilityText(this.slot.a11yLabelOr(this.slot.label))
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
      .width('100%').height(this.visualHeight(64))
      .fontSize(this.visualSize(Fs.COMPACT))
      .fontColor(this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
      .placeholderFont({ size: this.visualSize(Fs.COMPACT) })
      .placeholderColor($r('app.color.desktop_surface_label_tertiary'))
      .backgroundColor(this.slot.visual?.neutralTint === true ?
        $r('app.color.desktop_plugin_neutral_fill') : $r('app.color.desktop_surface_layer3'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.fieldBorderColor() })
      .borderRadius(this.visualRadius(Radius.M))
      .constraintSize({ minWidth: this.slot.visual?.stack === true ? 0 : Math.min(160, this.slot.visual?.maxWidth ?? 160), maxWidth: this.fieldLimit(240) })
      .padding({ left: this.slot.visual?.pad ?? Sp.M, right: this.slot.visual?.pad ?? Sp.M, top: Sp.S, bottom: Sp.S })
      .enabled(this.slot.isEditable())
      .opacity(this.slot.visual !== undefined && this.slot.disabled ? 0.5 : 1)
      .focusBox(desktopFocusBox()).focusOnTouch(true)
      .accessibilityText(this.slot.a11yLabelOr(this.slot.label))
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

  private sliderValue(value: number): number | undefined {
    return compatSliderValue(this.slot.min, this.slot.max, this.slot.step, value);
  }

  @Builder
  private SliderControl() {
    Slider({ value: this.displayedSliderValue(), min: this.slot.min, max: this.slot.max, step: this.slot.step })
      .width(this.slot.visual?.stack === true ? '100%' : 160)
      .enabled(this.slot.isEditable())
      .accessibilityText(this.slot.a11yLabelOr(this.slot.label))
      .accessibilityDescription(this.slot.description)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onChange((value: number, mode: SliderChangeMode): void => {
        if (!this.slot.isEditable()) {
          return;
        }
        if (mode === SliderChangeMode.End || mode === SliderChangeMode.Click) {
          // 单次点按可能依次报告 Click 和 End。只提交一次，拒绝后仍可重试。
          const next: number | undefined = this.sliderValue(value);
          if (next === undefined) { return; }
          if (next === this.displayedSliderValue()) { return; }
          this.sliderDraft = next;
          this.pendingRevision = ++this.slot.editRevision;
          this.pending = true;
          this.emit('edit', next);
        }
      })
  }

  @Builder
  private TextContent() {
    Column({ space: 2 }) {
      if (this.slot.label.length > 0) {
        Text(this.slot.label)
          .fontSize(this.textSize())
          .lineHeight(this.textSize() * (this.slot.control === CompatControl.Heading ? Lh.TIGHT : Lh.BODY))
          .fontWeight(this.slot.visual?.weight ??
            (this.slot.control === CompatControl.Heading ? FontWeight.Medium : FontWeight.Normal))
          .fontColor(this.slot.visual !== undefined ? this.visualInk() :
            (this.slot.disabled ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary')))
          .width(this.slot.inlineItem() ? LayoutPolicy.wrapContent : '100%')
          .constraintSize({ maxWidth: '100%', minHeight: this.visualHeight(0) })
          .padding(this.visualPadding(0))
          .borderRadius(this.visualRadius(0))
          .backgroundColor(this.slot.visual?.tone === 'badge' ? $r('app.color.desktop_surface_active') : Color.Transparent)
      }
      if (this.slot.description.length > 0) {
        Text(this.slot.description)
          .fontSize(Fs.CAPTION)
          .lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('sys.color.font_tertiary'))
          .width(this.slot.inlineItem() ? LayoutPolicy.wrapContent : '100%')
      }
    }.width(this.slot.inlineItem() ? LayoutPolicy.wrapContent : '100%').alignItems(HorizontalAlign.Start)
  }

  /** 协议白名单仅允许 close/plus/search；未知图标不映射默认资源。 */
  private buttonIconMedia(): Resource | undefined {
    const icon: string = this.slot.visual?.icon ?? '';
    switch (icon) {
      case 'close-outline': return $r('app.media.dsh_dock_close');
      case 'plus-outline': return $r('app.media.dsh_reference_menu_plus');
      case 'search-outline': return $r('app.media.dsh_workspace_search_outline');
      default: return undefined;
    }
  }

  /** R187：仅真 HTML summary button 且带受控展开态时，使用尾随折叠图标。 */
  private disclosureChevron(): boolean {
    const visual: CompatVisual | undefined = this.slot.visual;
    if (visual === undefined) { return false; }
    return visual.disclosureChevron === true && visual.disclosureOpen !== undefined;
  }

  /** 旧消费者仍依赖 label 的 ▸/▾ 前缀；原生绘制去掉前缀箭头及其后空格。 */
  private disclosureLabel(): string {
    const raw: string = this.slot.label.length > 0 ? this.slot.label : this.slot.description;
    return raw.startsWith('▸ ') || raw.startsWith('▾ ') ? raw.slice(2) : raw;
  }

  /** 折叠图标常态 tertiary，悬停 primary；禁用保持 tertiary。 */
  private disclosureChevronColor(): ResourceColor {
    if (this.slot.isEditable() && this.slot.hoveredControl === 'button') {
      return $r('app.color.desktop_surface_label_primary');
    }
    return $r('app.color.desktop_surface_label_tertiary');
  }

  @Builder
  private ButtonFace() {
    if (this.disclosureChevron()) {
      Row({ space: 16 }) {
        Text(this.disclosureLabel())
          .fontSize(this.visualSize(Fs.SECONDARY))
          .fontWeight(this.slot.visual?.weight ?? FontWeight.Normal)
          .fontColor(this.buttonFontColor())
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .textAlign(TextAlign.Start)
          .accessibilityLevel('no')
        Image($r('app.media.dsh_plugin_disclosure_chevron'))
          .width(20)
          .height(20)
          .supportSvg2(true)
          .colorFilter(this.disclosureChevronColor())
          .rotate({ angle: this.slot.visual?.disclosureOpen === true ? 180 : 0 })
          .draggable(false)
          .accessibilityLevel('no')
      }.alignItems(VerticalAlign.Center)
    } else if (this.slot.label.length === 0 && this.buttonIconMedia() !== undefined) {
      Image(this.buttonIconMedia() ?? '')
        .width(16)
        .height(16)
        .supportSvg2(true)
        .colorFilter(this.buttonFontColor())
        .draggable(false)
        .accessibilityLevel('no')
    } else {
      Text(this.slot.label.length > 0 ? this.slot.label : this.slot.description)
        .fontSize(this.visualSize(Fs.SECONDARY))
        .fontWeight(this.slot.visual?.weight ?? FontWeight.Normal)
        .fontColor(this.buttonFontColor())
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .textAlign(TextAlign.Center)
        .accessibilityLevel('no')
    }
  }

  /** R271：ArkUI outline 无内缩 offset、shadow 无 spread，用不拦截命中/不参与读屏的 overlay 画内嵌描边。 */
  @Builder
  private ButtonOutlineStroke() {
    if (this.slot.control === CompatControl.Button && this.slot.visual?.tone === 'outline' &&
      this.measuredButtonOutlineWidth > 0 && this.measuredButtonOutlineHeight > 0) {
      Row() {
        Row()
          .width('100%')
          .height('100%')
          .borderRadius(this.visualRadius(Radius.M))
          .border({ width: this.getUIContext().px2vp(1), color: this.outlineBorderColor() })
      }
      .width(this.measuredButtonOutlineWidth)
      .height(this.measuredButtonOutlineHeight)
      .padding(DESKTOP_HAIRLINE_BORDER)
      .hitTestBehavior(HitTestMode.None)
      .accessibilityLevel('no')
    }
  }

  @Builder
  private ButtonContent() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
      this.ButtonFace()
    }
    .height(this.visualHeight(36))
    .fontSize(this.visualSize(Fs.SECONDARY))
    .fontWeight(this.slot.visual?.weight ?? FontWeight.Normal)
    .fontColor(this.buttonFontColor())
    .backgroundColor(this.controlFill('button'))
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.buttonBorderColor() })
    .overlay(this.ButtonOutlineStroke())
    .padding(this.visualPadding(14))
    .borderRadius(this.visualRadius(Radius.M))
    .enabled(this.slot.isEditable())
    .opacity(this.slot.disabled === true && this.slot.visual?.disabledOpacity !== undefined ?
      this.slot.visual.disabledOpacity / 100 : (this.slot.isEditable() ? 1 : 0.4))
    .stateEffect(false).hoverEffect(HoverEffect.None)
    .onHover((inside: boolean): void => { this.hoverControl('button', inside); })
    .onTouch((event: TouchEvent): void => {
      if (this.slot.visual?.tone === 'ghost') { this.onLinkTouch(event.type); }
    })
    // R271：单一按钮行为；只监听布局尺寸变化（不随滚动位置触发）。回调第一行先判 outline：
    // 非 outline 直接返回，不量取也不写缓存；outline 才缓存真实 Button 的 vp 宽高供内嵌描边 overlay 使用。
    // 首次布局与 tone 切入 outline 后的新节点布局都会以尺寸变化触发一次，未测量前 overlay 不绘制。
    .onSizeChange((_previous: SizeOptions, size: SizeOptions): void => {
      if (this.slot.control !== CompatControl.Button || this.slot.visual?.tone !== 'outline') { return; }
      this.measureOutlineButton(size);
    })
    // 卸载即清实测缓存，避免复用到另一尺寸按钮时沿用旧描边；非 outline 缓存本为 0，不写状态。
    .onDisAppear((): void => {
      if (this.measuredButtonOutlineWidth !== 0) { this.measuredButtonOutlineWidth = 0; }
      if (this.measuredButtonOutlineHeight !== 0) { this.measuredButtonOutlineHeight = 0; }
    })
    .focusBox(this.slot.visual?.tone === 'outline' ? outlineFocusBox() : desktopFocusBox()).focusOnTouch(false)
    .accessibilityText(this.slot.a11yLabelOr(this.slot.visual?.disclosureOpen !== undefined ? this.disclosureLabel() :
      (this.slot.label.length > 0 ? this.slot.label : this.slot.description)))
    .accessibilityDescription(this.slot.description)
    .accessibilityStateDescription(this.slot.visual?.disclosureOpen !== undefined ?
      (this.slot.visual?.disclosureOpen === true ? $r('app.string.desktop_a11y_section_expanded') :
        $r('app.string.desktop_a11y_section_collapsed')) : undefined)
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
      .height(this.visualHeight(28))
      .fontSize(this.visualSize(Fs.CAPTION))
      .fontWeight(this.slot.visual?.weight ?? FontWeight.Normal)
      .fontColor(this.slot.visual !== undefined ? this.buttonFontColor() : $r('app.color.desktop_state_business_primary'))
      .padding(this.visualPadding(10))
      .backgroundColor(this.controlFill('link'))
      .borderRadius(this.visualRadius(Radius.S))
      .enabled(this.slot.isEditable())
      .opacity(this.slot.disabled === true && this.slot.visual?.disabledOpacity !== undefined ?
        this.slot.visual.disabledOpacity / 100 : (this.slot.isEditable() ? 1 : 0.4))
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
    if (this.slot.visual?.tone !== undefined) {
      Column({ space: 2 }) {
        if (this.slot.label.length > 0) {
          Text(this.slot.label)
            .fontSize(this.visualSize(Fs.CAPTION))
            .lineHeight(Fs.CAPTION * Lh.BODY)
            .fontWeight(this.slot.visual?.weight ?? FontWeight.Medium)
            .fontColor(this.visualInk())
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
      .alignItems(HorizontalAlign.Start)
    } else {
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
